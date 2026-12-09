// Your player in the level: moving, doors, lava, power-up effects, stomps and shoves, and drawing
// everyone.

import type { Level, Point } from "../shared/level.ts";
import { type Body, knock, newBody, step, TUNING, touches } from "../shared/physics.ts";
import type { Powerup } from "../shared/protocol.ts";
import {
  type ActiveEffect,
  applyEffects,
  CARRY_SPEED,
  doorAt,
  EFFECTS,
  type EffectKind,
  GIVE_UP_HOLD,
  landsOn,
  type PowerupKind,
  RESPAWN_DELAY,
  SHOVE,
  STOMP,
  throughDoor,
  touchesPowerup,
} from "../shared/rules.ts";
import type { Keyboard } from "./input.ts";
import { drawSprite, type Sprites } from "./sprites.ts";
import type { View } from "./view.ts";

// Each player's colour, matching their sprite.
export const SLOT_COLOURS = ["#7cc4b0", "#2fb52f", "#f29cc0", "#f2c81e"] as const;
export const slotColour = (slot: number) => SLOT_COLOURS[slot % SLOT_COLOURS.length] ?? "#fff";

const POWERUP_SPRITES: Record<PowerupKind, string> = {
  slow: "red",
  fast: "green",
  heavy: "darkBlue",
  light: "yellow",
  freeze: "lightBlue",
  flagMove: "purple",
};

export type Figure = Point & {
  id?: number;
  slot: number;
  name: string;
  left: boolean;
  dead: boolean;
  stunned: boolean;
};

// What happened in a step that the server needs to hear about.
export type StepResult = { grabbed: number[]; stomped: number[]; shoved: boolean };
const NOTHING: StepResult = { grabbed: [], stomped: [], shoved: false };

// Seconds before you can stomp on the same player again, so one landing counts once.
const STOMP_AGAIN_AFTER = 0.5;

export class Game {
  readonly me: Body;
  deadFor: number | null = null; // seconds since dying, or null when alive
  givingUp = 0; // seconds the respawn key has been held
  carrying = false; // you have the flag, which slows you down
  readonly effects: ActiveEffect[] = [];
  private grabbed = new Set<number>(); // power-ups already reported, so each is sent once
  private stompedAt = new Map<number, number>(); // player id to the time you last landed on them
  private time = 0;
  private shoveIn = 0; // seconds until you can shove again
  private shovingFor = 0; // seconds left of drawing your shove

  constructor(
    readonly level: Level,
    readonly view: View,
    readonly sprites: Sprites,
    readonly keyboard: Keyboard,
    public slot = 0,
  ) {
    this.me = newBody(this.startPoint());
  }

  get dead() {
    return this.deadFor !== null;
  }

  startPoint() {
    return this.level.spawns[this.slot % this.level.spawns.length] ?? { x: 0, y: 0 };
  }

  // Back to your start point with no effects, as at the start of a game.
  reset() {
    Object.assign(this.me, newBody(this.startPoint()));
    this.deadFor = null;
    this.givingUp = 0;
    this.effects.length = 0;
    this.grabbed.clear();
    this.stompedAt.clear();
    this.shoveIn = 0;
    this.shovingFor = 0;
    this.keyboard.takeDoorPress();
    this.keyboard.takeShovePress();
  }

  // What to tell the player about dying and coming back, if anything.
  get status() {
    if (this.deadFor !== null) return "Respawning…";
    if (this.givingUp > 0) return "Keep holding R to respawn";
    return "";
  }

  // Someone stomped on or shoved you.
  hit(vx: number, vy: number, stun: number) {
    if (!this.dead) knock(this.me, vx, vy, stun);
  }

  addEffect(kind: EffectKind) {
    this.effects.push({ kind, secondsLeft: EFFECTS[kind].seconds });
  }

  // One step, given where the other players are.
  update(
    dt: number,
    canMove: boolean,
    powerups: Powerup[] = [],
    others: Figure[] = [],
  ): StepResult {
    this.time += dt;
    this.shoveIn -= dt;
    this.shovingFor -= dt;
    applyEffects(this.me, this.effects, dt, TUNING.speed * (this.carrying ? CARRY_SPEED : 1));
    if (this.deadFor !== null) {
      this.deadFor += dt;
      if (this.deadFor >= RESPAWN_DELAY) this.respawn();
      return NOTHING;
    }
    const input = canMove ? this.keyboard.input : { left: false, right: false, jump: false };
    const door = doorAt(this.level, this.me);
    if (this.keyboard.takeDoorPress() && canMove && door && this.me.stun <= 0) {
      Object.assign(this.me, throughDoor(this.level, door, this.me), { vx: 0, vy: 0 });
    }
    const wantsShove = this.keyboard.takeShovePress();
    step(this.me, input, this.level, dt);
    // Holding the respawn key for a moment is a way out of anywhere you're stuck.
    this.givingUp = canMove && this.keyboard.respawn ? this.givingUp + dt : 0;
    if (touches(this.me, this.level.lava, this.level) || this.givingUp >= GIVE_UP_HOLD) {
      this.deadFor = 0;
      this.givingUp = 0;
      return NOTHING;
    }

    const result: StepResult = { grabbed: [], stomped: [], shoved: false };
    for (const p of powerups) {
      if (!this.grabbed.has(p.id) && touchesPowerup(this.me, p)) {
        this.grabbed.add(p.id);
        result.grabbed.push(p.id);
      }
    }
    if (!canMove || this.me.stun > 0 || this.me.frozen) return result;

    for (const other of others) {
      if (other.id === undefined || other.dead || other.stunned || !landsOn(this.me, other))
        continue;
      if (this.time - (this.stompedAt.get(other.id) ?? -1) < STOMP_AGAIN_AFTER) continue;
      this.stompedAt.set(other.id, this.time);
      this.me.vy = STOMP.bounce;
      result.stomped.push(other.id);
    }
    if (wantsShove && this.shoveIn <= 0) {
      this.shoveIn = SHOVE.cooldown;
      this.shovingFor = 0.15;
      result.shoved = true;
    }
    return result;
  }

  private respawn() {
    const spawns = this.level.spawns;
    const at = spawns[Math.floor(Math.random() * spawns.length)] ?? this.startPoint();
    Object.assign(this.me, newBody(at), {
      speed: this.me.speed,
      gravity: this.me.gravity,
      frozen: this.me.frozen,
    });
    this.deadFor = null;
  }

  // Draw everything. The flag is drawn where it is, or over its carrier; ghost is where it's
  // going next, if known.
  draw(
    flag: Point | null,
    powerups: Powerup[],
    others: Figure[],
    myName?: string,
    ghost: Point | null = null,
  ) {
    const { view, sprites, level } = this;
    view.follow(this.me);
    view.begin();
    view.drawLevel();
    const { ctx } = view;
    for (const door of level.doors) {
      if (sprites.original) drawSprite(ctx, sprites.original, door.x, door.y);
    }
    for (const p of powerups) {
      const sprite = sprites[POWERUP_SPRITES[p.kind]];
      if (sprite) drawSprite(ctx, sprite, p.x, p.y);
    }
    if (ghost && sprites.flag) {
      ctx.globalAlpha = 0.6 + 0.25 * Math.sin(performance.now() / 120);
      drawSprite(ctx, sprites.flag, ghost.x, ghost.y);
      ctx.globalAlpha = 1;
      this.label("next", ghost.x, ghost.y - 16, "#fff");
    }
    if (flag && sprites.flag) drawSprite(ctx, sprites.flag, flag.x, flag.y);
    for (const other of others) this.drawFigure(other);
    if (!this.dead) {
      this.drawFigure({
        ...this.me,
        slot: this.slot,
        name: myName ?? "",
        left: this.me.facing === "left",
        dead: false,
        stunned: this.me.stun > 0,
      });
      if (this.shovingFor > 0) this.drawShove();
    }
  }

  // A puff of air in front of you.
  private drawShove() {
    const { ctx } = this.view;
    const dir = this.me.facing === "left" ? -1 : 1;
    const x = this.me.x + dir * (this.me.w / 2 + SHOVE.reach / 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 1.5;
    for (const r of [4, 8, 12]) {
      ctx.beginPath();
      ctx.arc(x - dir * 10, this.me.y, r, -Math.PI / 3, Math.PI / 3, dir < 0);
      if (dir < 0) ctx.arc(x + 10, this.me.y, r, (2 * Math.PI) / 3, (4 * Math.PI) / 3);
      ctx.stroke();
    }
  }

  // Stars circling the head of a stunned player.
  private drawStars(f: Figure) {
    const { ctx } = this.view;
    const t = performance.now() / 200;
    ctx.fillStyle = "#ffe14d";
    for (let i = 0; i < 3; i++) {
      const a = t + (i * 2 * Math.PI) / 3;
      ctx.fillRect(
        Math.round(f.x + Math.cos(a) * 8) - 1,
        Math.round(f.y - 14 + Math.sin(a) * 2) - 1,
        3,
        3,
      );
    }
  }

  private drawFigure(f: Figure) {
    if (f.dead) return;
    const { ctx } = this.view;
    const sprite = this.sprites[`player${f.slot % 4}`];
    if (sprite) drawSprite(ctx, sprite, f.x, f.y, f.left);
    if (f.stunned) this.drawStars(f);
    if (this.frozenLook(f)) {
      ctx.fillStyle = "rgba(160, 220, 255, 0.45)";
      ctx.fillRect(Math.round(f.x - 10), Math.round(f.y - 12), 20, 24);
    }
    if (f.name) this.label(f.name, f.x, f.y - 13, slotColour(f.slot));
  }

  private label(text: string, x: number, y: number, colour: string) {
    const { ctx } = this.view;
    ctx.font = "600 7px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(text, x, y);
  }

  // Only your own freeze is known here.
  private frozenLook(f: Figure) {
    return f.slot === this.slot && this.me.frozen && f.x === this.me.x && f.y === this.me.y;
  }
}
