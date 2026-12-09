// Your player in the level: moving, doors, lava, power-up effects, and drawing everyone.

import type { Level, Point } from "../shared/level.ts";
import { type Body, newBody, step, TUNING, touches } from "../shared/physics.ts";
import type { Powerup } from "../shared/protocol.ts";
import {
  type ActiveEffect,
  applyEffects,
  doorAt,
  EFFECTS,
  type EffectKind,
  GIVE_UP_HOLD,
  type PowerupKind,
  RESPAWN_DELAY,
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

export type Figure = Point & { slot: number; name: string; left: boolean; dead: boolean };

export class Game {
  readonly me: Body;
  deadFor: number | null = null; // seconds since dying, or null when alive
  givingUp = 0; // seconds the respawn key has been held
  readonly effects: ActiveEffect[] = [];
  private grabbed = new Set<number>(); // power-ups already reported, so each is sent once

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
    this.keyboard.takeDoorPress();
  }

  // What to tell the player about dying and coming back, if anything.
  get status() {
    if (this.deadFor !== null) return "Respawning…";
    if (this.givingUp > 0) return "Keep holding R to respawn";
    return "";
  }

  addEffect(kind: EffectKind) {
    this.effects.push({ kind, secondsLeft: EFFECTS[kind].seconds });
  }

  // One step. Returns the ids of power-ups you just touched.
  update(dt: number, canMove: boolean, powerups: Powerup[] = []): number[] {
    applyEffects(this.me, this.effects, dt, TUNING.speed);
    if (this.deadFor !== null) {
      this.deadFor += dt;
      if (this.deadFor >= RESPAWN_DELAY) this.respawn();
      return [];
    }
    const input = canMove ? this.keyboard.input : { left: false, right: false, jump: false };
    const door = doorAt(this.level, this.me);
    if (this.keyboard.takeDoorPress() && canMove && door) {
      Object.assign(this.me, throughDoor(this.level, door, this.me), { vx: 0, vy: 0 });
    }
    step(this.me, input, this.level, dt);
    // Holding the respawn key for a moment is a way out of anywhere you're stuck.
    this.givingUp = canMove && this.keyboard.respawn ? this.givingUp + dt : 0;
    if (touches(this.me, this.level.lava, this.level) || this.givingUp >= GIVE_UP_HOLD) {
      this.deadFor = 0;
      this.givingUp = 0;
      return [];
    }
    const touched = powerups.filter((p) => !this.grabbed.has(p.id) && touchesPowerup(this.me, p));
    for (const p of touched) this.grabbed.add(p.id);
    return touched.map((p) => p.id);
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

  draw(flag: Point, powerups: Powerup[], others: Figure[], myName?: string) {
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
    if (sprites.flag) drawSprite(ctx, sprites.flag, flag.x, flag.y);
    for (const other of others) this.drawFigure(other);
    if (!this.dead) {
      this.drawFigure({
        ...this.me,
        slot: this.slot,
        name: myName ?? "",
        left: this.me.facing === "left",
        dead: false,
      });
    }
  }

  private drawFigure(f: Figure) {
    if (f.dead) return;
    const { ctx } = this.view;
    const sprite = this.sprites[`player${f.slot % 4}`];
    if (sprite) drawSprite(ctx, sprite, f.x, f.y, f.left);
    if (this.frozenLook(f)) {
      ctx.fillStyle = "rgba(160, 220, 255, 0.45)";
      ctx.fillRect(Math.round(f.x - 10), Math.round(f.y - 12), 20, 24);
    }
    if (!f.name) return;
    ctx.font = "600 7px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
    ctx.strokeText(f.name, f.x, f.y - 13);
    ctx.fillStyle = slotColour(f.slot);
    ctx.fillText(f.name, f.x, f.y - 13);
  }

  // Only your own freeze is known here.
  private frozenLook(f: Figure) {
    return f.slot === this.slot && this.me.frozen && f.x === this.me.x && f.y === this.me.y;
  }
}
