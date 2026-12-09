// One room: its players, and the game they play. The server owns the rules: the flag, the
// scores, the power-ups and who wins. Each browser moves its own player and reports where it is.

import type { Level, Point } from "../shared/level.ts";
import { PLAYER_SIZE } from "../shared/physics.ts";
import type {
  ClientMessage,
  Phase,
  PlayerInfo,
  Position,
  Powerup,
  RoomState,
  RoomSummary,
  ServerMessage,
} from "../shared/protocol.ts";
import {
  atFlag,
  COUNTDOWN,
  FLAG_MOVE_EVERY,
  type HitKind,
  MAX_PLAYERS,
  MAX_POWERUPS,
  POWERUP_DELAY,
  POWERUP_DRAW,
  POWERUP_SIZE,
  SHOVE,
  STOMP,
  shoveReaches,
} from "../shared/rules.ts";

export type Connection = { send(msg: ServerMessage): void };

type Player = PlayerInfo & {
  conn: Connection;
  at: Point | null; // null until they first report where they are
  left: boolean;
  dead: boolean;
  stunned: boolean; // as the player last reported
  stunnedUntil: number; // game clock time of the last hit's stun wearing off
  shoveAt: number; // game clock time of the last shove
};

// Positions come from the browsers and are a moment old, so allow some slack when checking a
// grab, a stomp or a shove.
const GRAB_SLACK = 12;
const HIT_SLACK = 10;

export class Room {
  private players = new Map<number, Player>();
  private nextPlayerId = 1;
  private nextPowerupId = 1;
  private phase: Phase = "waiting";
  private host = 0;
  private countdown = 0;
  private flag: Point;
  private powerups: Powerup[] = [];
  private winner: number | null = null;
  // Timers, in seconds.
  private countdownLeft = 0;
  private scoreClock = 0;
  private flagMoveIn = 0;
  private powerupIn = 0;
  private time = 0; // seconds of play, for stuns and cooldowns
  emptyFor = 0;

  constructor(
    readonly id: string,
    readonly name: string,
    readonly target: number,
    private readonly level: Level,
    private readonly random: () => number = Math.random,
    // Called when anything the lobby shows changes.
    private readonly onSummaryChange: () => void = () => {},
  ) {
    this.flag = level.flagSpots[0] ?? { x: 0, y: 0 };
  }

  get summary(): RoomSummary {
    return {
      id: this.id,
      name: this.name,
      target: this.target,
      phase: this.phase,
      players: this.players.size,
    };
  }

  get state(): RoomState {
    return {
      id: this.id,
      name: this.name,
      target: this.target,
      phase: this.phase,
      host: this.host,
      players: [...this.players.values()].map(({ id, name, slot, score }) => ({
        id,
        name,
        slot,
        score,
      })),
      countdown: this.countdown,
      flag: this.flag,
      powerups: this.powerups,
      winner: this.winner,
    };
  }

  get isEmpty() {
    return this.players.size === 0;
  }

  // Whether players' positions should be sent out.
  get isLive() {
    return this.phase !== "waiting" && this.players.size > 0;
  }

  join(name: string, conn: Connection): { id: number } | { error: string } {
    if (this.players.size >= MAX_PLAYERS) return { error: "That room is full." };
    if (this.phase === "countdown" || this.phase === "playing") {
      return { error: "That room's game has already started. Join when it ends." };
    }
    const taken = new Set([...this.players.values()].map((p) => p.slot));
    const slot = [0, 1, 2, 3].find((s) => !taken.has(s)) ?? 0;
    const player: Player = {
      id: this.nextPlayerId++,
      name,
      slot,
      score: 0,
      conn,
      at: null,
      left: false,
      dead: false,
      stunned: false,
      stunnedUntil: 0,
      shoveAt: Number.NEGATIVE_INFINITY,
    };
    this.players.set(player.id, player);
    if (!this.players.has(this.host)) this.host = player.id;
    this.emptyFor = 0;
    player.conn.send({ t: "welcome", you: player.id, room: this.state });
    this.broadcast({ t: "room", room: this.state }, player.id);
    this.onSummaryChange();
    return { id: player.id };
  }

  leave(id: number) {
    if (!this.players.delete(id)) return;
    if (this.host === id) {
      // The longest-standing player takes over.
      const ids = [...this.players.keys()];
      this.host = ids.length > 0 ? Math.min(...ids) : 0;
    }
    if (this.isEmpty) this.reset("waiting");
    this.broadcastState();
    this.onSummaryChange();
  }

  receive(id: number, msg: ClientMessage) {
    const player = this.players.get(id);
    if (!player) return;
    switch (msg.t) {
      case "start":
        if (id === this.host && (this.phase === "waiting" || this.phase === "over")) this.start();
        break;
      case "move":
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        player.at = {
          x: clamp(msg.x, 0, this.level.width * this.level.tileSize),
          y: clamp(msg.y, 0, this.level.height * this.level.tileSize),
        };
        player.left = Boolean(msg.left);
        player.dead = Boolean(msg.dead);
        player.stunned = Boolean(msg.stunned);
        break;
      case "grab":
        this.grab(player, msg.id);
        break;
      case "stomp":
        this.stomp(player, msg.target);
        break;
      case "shove":
        this.shove(player);
        break;
    }
  }

  positions(): Position[] {
    const out: Position[] = [];
    for (const p of this.players.values()) {
      if (p.at) {
        out.push([p.id, Math.round(p.at.x), Math.round(p.at.y), p.left, p.dead, p.stunned]);
      }
    }
    return out;
  }

  tick(dt: number) {
    if (this.isEmpty) {
      this.emptyFor += dt;
      return;
    }
    if (this.phase === "countdown") {
      this.countdownLeft -= dt;
      const shown = Math.ceil(this.countdownLeft);
      if (this.countdownLeft <= 0) {
        this.phase = "playing";
        this.countdown = 0;
        this.broadcastState();
        this.onSummaryChange();
      } else if (shown !== this.countdown) {
        this.countdown = shown;
        this.broadcastState();
      }
      return;
    }
    if (this.phase !== "playing") return;

    this.time += dt;
    this.flagMoveIn -= dt;
    if (this.flagMoveIn <= 0) this.moveFlag();

    this.powerupIn -= dt;
    if (this.powerupIn <= 0) {
      this.spawnPowerup();
      this.powerupIn = this.powerupDelay();
    }

    // A point a second to whoever is at the flag on their own.
    this.scoreClock += dt;
    while (this.scoreClock >= 1 && this.phase === "playing") {
      this.scoreClock -= 1;
      this.scoreFlag();
    }
  }

  private start() {
    this.reset("countdown");
    this.countdownLeft = COUNTDOWN;
    this.countdown = COUNTDOWN;
    this.broadcastState();
    this.onSummaryChange();
  }

  private reset(phase: Phase) {
    this.phase = phase;
    this.winner = null;
    this.powerups = [];
    this.flag = this.level.flagSpots[0] ?? this.flag;
    this.scoreClock = 0;
    this.flagMoveIn = FLAG_MOVE_EVERY;
    this.powerupIn = this.powerupDelay();
    this.time = 0;
    for (const p of this.players.values()) {
      p.score = 0;
      p.at = null;
      p.dead = false;
      p.stunned = false;
      p.stunnedUntil = 0;
      p.shoveAt = Number.NEGATIVE_INFINITY;
    }
  }

  private scoreFlag() {
    const there = [...this.players.values()].filter(
      (p) => p.at && !p.dead && atFlag(p.at, this.flag),
    );
    const [scorer] = there;
    if (!scorer || there.length > 1) return;
    scorer.score++;
    if (scorer.score >= this.target) {
      this.phase = "over";
      this.winner = scorer.id;
      this.powerups = [];
      this.onSummaryChange();
    }
    this.broadcastState();
  }

  private moveFlag() {
    const spots = this.level.flagSpots.filter((s) => s.x !== this.flag.x || s.y !== this.flag.y);
    this.flag = this.pick(spots) ?? this.flag;
    this.flagMoveIn = FLAG_MOVE_EVERY;
    this.broadcastState();
  }

  private spawnPowerup() {
    if (this.powerups.length >= MAX_POWERUPS) return;
    const free = this.level.powerupSpots.filter(
      (s) => !this.powerups.some((p) => p.x === s.x && p.y === s.y),
    );
    const spot = this.pick(free);
    const kind = this.pick(POWERUP_DRAW);
    if (!spot || !kind) return;
    this.powerups.push({ id: this.nextPowerupId++, kind, x: spot.x, y: spot.y });
    this.broadcastState();
  }

  private grab(player: Player, powerupId: number) {
    if (this.phase !== "playing" || !player.at || player.dead) return;
    const powerup = this.powerups.find((p) => p.id === powerupId);
    if (!powerup) return;
    const reachX = (POWERUP_SIZE + PLAYER_SIZE.w) / 2 + GRAB_SLACK;
    const reachY = (POWERUP_SIZE + PLAYER_SIZE.h) / 2 + GRAB_SLACK;
    if (Math.abs(player.at.x - powerup.x) > reachX || Math.abs(player.at.y - powerup.y) > reachY) {
      return;
    }
    this.powerups = this.powerups.filter((p) => p !== powerup);
    if (powerup.kind === "flagMove") {
      this.moveFlag();
      return;
    }
    this.broadcastState();
    this.broadcast({ t: "effect", kind: powerup.kind, by: player.id }, player.id);
  }

  // Whether a player can hit others, or be hit: playing, alive and not reeling from a hit.
  private canHit(p: Player): p is Player & { at: Point } {
    return this.phase === "playing" && p.at !== null && !p.dead && this.time >= p.stunnedUntil;
  }

  private stomp(player: Player, targetId: number) {
    const target = this.players.get(targetId);
    if (!target || target === player || !this.canHit(player) || !this.canHit(target)) return;
    // The stomper's centre should be about a player's height above the target's.
    const below = target.at.y - player.at.y;
    if (
      Math.abs(target.at.x - player.at.x) > PLAYER_SIZE.w + HIT_SLACK ||
      below < PLAYER_SIZE.h - 10 - HIT_SLACK ||
      below > PLAYER_SIZE.h + 4 + HIT_SLACK
    ) {
      return;
    }
    const away = target.at.x < player.at.x ? -1 : 1;
    this.hit(target, player, "stomp", away * STOMP.vx, STOMP.vy, STOMP.stun);
  }

  private shove(player: Player) {
    if (!this.canHit(player) || this.time - player.shoveAt < SHOVE.cooldown) return;
    player.shoveAt = this.time;
    const dir = player.left ? -1 : 1;
    for (const target of this.players.values()) {
      if (target === player || !this.canHit(target)) continue;
      if (!shoveReaches(player.at, player.left, target.at, HIT_SLACK)) continue;
      this.hit(target, player, "shove", dir * SHOVE.vx, SHOVE.vy, SHOVE.stun);
    }
  }

  private hit(target: Player, by: Player, kind: HitKind, vx: number, vy: number, stun: number) {
    target.stunnedUntil = this.time + stun;
    target.conn.send({ t: "hit", kind, by: by.id, vx, vy, stun });
  }

  private powerupDelay() {
    return POWERUP_DELAY.min + this.random() * (POWERUP_DELAY.max - POWERUP_DELAY.min);
  }

  private pick<T>(items: readonly T[]): T | undefined {
    return items[Math.floor(this.random() * items.length)];
  }

  broadcast(msg: ServerMessage, except?: number) {
    for (const p of this.players.values()) if (p.id !== except) p.conn.send(msg);
  }

  private broadcastState() {
    this.broadcast({ t: "room", room: this.state });
  }
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max);
}
