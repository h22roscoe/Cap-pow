// One room: its players, and the game they play. The server owns the rules: the flag, the
// scores, the power-ups and who wins. Each browser moves its own player and reports where it is.
//
// There are three ways to score (see MODES): classic, as in 2016; carrying the flag; and king
// of the hill, where the flag's next spot shows in advance and players at it share the points.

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
  HILL_WARNING,
  type HitKind,
  MAX_PLAYERS,
  MAX_POWERUPS,
  type MapId,
  type Mode,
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
  share: number; // part of a point earned so far, in king of the hill
};

export type RoomSettings = { name: string; target: number; mode: Mode; map: MapId };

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
  private carrier: number | null = null;
  private nextFlag: Point | null = null;
  private powerups: Powerup[] = [];
  private winner: number | null = null;
  // Timers, in seconds.
  private countdownLeft = 0;
  private scoreClock = 0;
  private flagMoveIn = 0; // the flag moves on its own when this runs out
  private powerupIn = 0;
  private time = 0; // seconds of play, for stuns and cooldowns
  emptyFor = 0;

  readonly name: string;
  readonly target: number;
  readonly mode: Mode;
  readonly map: MapId;

  constructor(
    readonly id: string,
    settings: RoomSettings,
    private readonly level: Level,
    private readonly random: () => number = Math.random,
    // Called when anything the lobby shows changes.
    private readonly onSummaryChange: () => void = () => {},
  ) {
    ({ name: this.name, target: this.target, mode: this.mode, map: this.map } = settings);
    this.flag = level.flagSpots[0] ?? { x: 0, y: 0 };
  }

  get summary(): RoomSummary {
    return {
      id: this.id,
      name: this.name,
      target: this.target,
      mode: this.mode,
      map: this.map,
      phase: this.phase,
      players: this.players.size,
    };
  }

  get state(): RoomState {
    return {
      id: this.id,
      name: this.name,
      target: this.target,
      mode: this.mode,
      map: this.map,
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
      carrier: this.carrier,
      nextFlag: this.nextFlag,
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
      share: 0,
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
    if (this.carrier === id) this.dropFlag();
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
    if (this.mode === "carry") this.carryRules(dt);
    else this.flagRules(dt);

    this.powerupIn -= dt;
    if (this.powerupIn <= 0) {
      this.spawnPowerup();
      this.powerupIn = this.powerupDelay();
    }

    // Points come once a second.
    this.scoreClock += dt;
    while (this.scoreClock >= 1 && this.phase === "playing") {
      this.scoreClock -= 1;
      this.scoreSecond();
    }
  }

  // Classic and king of the hill: the flag stands still and moves every so often.
  private flagRules(dt: number) {
    this.flagMoveIn -= dt;
    if (this.mode === "hill" && !this.nextFlag && this.flagMoveIn <= HILL_WARNING) {
      this.nextFlag = this.farFromLeader() ?? null;
      this.broadcastState();
    }
    if (this.flagMoveIn <= 0) this.moveFlag(this.nextFlag ?? undefined);
  }

  // Carrying the flag: the first player to reach it picks it up. Dying or leaving drops it,
  // and it moves on its own only if nobody picks it up.
  private carryRules(dt: number) {
    const carrier = this.carrier === null ? undefined : this.players.get(this.carrier);
    if (carrier?.dead) this.dropFlag();
    if (this.carrier !== null) return;
    const taker = [...this.players.values()].find((p) => this.canHit(p) && atFlag(p.at, this.flag));
    if (taker) {
      this.carrier = taker.id;
      this.broadcastState();
      return;
    }
    this.flagMoveIn -= dt;
    if (this.flagMoveIn <= 0) this.moveFlag();
  }

  private dropFlag() {
    this.carrier = null;
    this.moveFlag();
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
    this.carrier = null;
    this.nextFlag = null;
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
      p.share = 0;
    }
  }

  private scoreSecond() {
    const alive = [...this.players.values()].filter((p) => p.at && !p.dead);
    if (this.mode === "carry") {
      const carrier = alive.find((p) => p.id === this.carrier);
      if (carrier) this.award(carrier, 1);
      return;
    }
    const there = alive.filter((p) => p.at && atFlag(p.at, this.flag));
    if (this.mode === "classic") {
      // Only on your own.
      const [scorer] = there;
      if (scorer && there.length === 1) this.award(scorer, 1);
      return;
    }
    // King of the hill: everyone there shares the point.
    for (const p of there) this.award(p, 1 / there.length);
  }

  private award(player: Player, points: number) {
    if (this.phase !== "playing") return;
    player.share += points;
    if (player.share < 1 - 1e-9) return;
    player.share = 0;
    player.score++;
    if (player.score >= this.target) {
      this.phase = "over";
      this.winner = player.id;
      this.powerups = [];
      this.onSummaryChange();
    }
    this.broadcastState();
  }

  // Move the flag: to the spot given, or a random spot that isn't where it is now.
  private moveFlag(to?: Point) {
    const spots = this.level.flagSpots.filter((s) => s.x !== this.flag.x || s.y !== this.flag.y);
    this.flag = to ?? this.pick(spots) ?? this.flag;
    this.nextFlag = null;
    this.flagMoveIn = FLAG_MOVE_EVERY;
    this.broadcastState();
  }

  // For king of the hill: a flag spot in the half furthest from whoever is winning, so the
  // leader has to work for the next one. Any spot when nobody has scored yet.
  private farFromLeader(): Point | undefined {
    const spots = this.level.flagSpots.filter((s) => s.x !== this.flag.x || s.y !== this.flag.y);
    const leader = [...this.players.values()]
      .filter((p) => p.at && p.score > 0)
      .sort((a, b) => b.score - a.score)[0];
    if (!leader?.at) return this.pick(spots);
    const { x, y } = leader.at;
    const far = spots
      .map((s) => ({ s, d: Math.hypot(s.x - x, s.y - y) }))
      .sort((a, b) => b.d - a.d)
      .slice(0, Math.max(1, Math.ceil(spots.length / 2)))
      .map(({ s }) => s);
    return this.pick(far);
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
      // Knocks the flag out of the carrier's hands, too.
      this.carrier = null;
      this.moveFlag(this.mode === "hill" ? this.farFromLeader() : undefined);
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
    // Hitting whoever has the flag takes it off them.
    if (this.carrier === target.id) {
      this.carrier = by.id;
      this.broadcastState();
    }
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
