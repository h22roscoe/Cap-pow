// Game rules from the 2016 game that aren't movement.

import type { Door, Level, Point } from "./level.ts";
import { type Body, PLAYER_SIZE } from "./physics.ts";

// You're at the flag when your centre is within this far of the flag's centre.
export const FLAG_REACH = { x: 45, y: 15 };
// Seconds after dying before you come back; 3 in 2016.
export const RESPAWN_DELAY = 1.5;
// How long to hold the respawn key to give up and start again.
export const GIVE_UP_HOLD = 1;

export function atFlag(player: Point, flag: Point) {
  return (
    player.x >= flag.x - FLAG_REACH.x &&
    player.x < flag.x + FLAG_REACH.x &&
    player.y >= flag.y - FLAG_REACH.y &&
    player.y < flag.y + FLAG_REACH.y
  );
}

// The door a body is standing in, if any.
export function doorAt(level: Level, body: Body): Door | undefined {
  const half = level.tileSize / 2;
  return level.doors.find(
    (d) => Math.abs(body.x - d.x) < half + body.w / 2 && Math.abs(body.y - d.y) < half + body.h / 2,
  );
}

// Where going through a door takes you: the door it links to, standing on its floor.
export function throughDoor(level: Level, door: Door, body: Body): Point {
  const other = level.doors.find((d) => d.id === door.link) ?? door;
  return { x: other.x, y: other.y + level.tileSize / 2 - body.h / 2 };
}

// ----- Power-ups -----

export type PowerupKind = "slow" | "fast" | "heavy" | "light" | "freeze" | "flagMove";

// What each power-up does to everyone except the player who grabbed it, and for how long.
// Flag move has no effect on players: it moves the flag.
export const EFFECTS = {
  slow: { seconds: 10, speed: 1 / 2, gravity: 1 },
  // Four times in 2016, when walking was slower. This keeps it near the same top speed.
  fast: { seconds: 5, speed: 2.5, gravity: 1 },
  heavy: { seconds: 10, speed: 1, gravity: 2 },
  light: { seconds: 5, speed: 1, gravity: 1 / 3 },
  freeze: { seconds: 5, speed: 1, gravity: 1 },
} as const;
export type EffectKind = keyof typeof EFFECTS;

// Flag move is three times as likely as each of the others, as in 2016.
export const POWERUP_DRAW: readonly PowerupKind[] = [
  "fast",
  "slow",
  "freeze",
  "light",
  "heavy",
  "flagMove",
  "flagMove",
  "flagMove",
];
export const MAX_POWERUPS = 5;
// A new power-up appears between 5 and 20 seconds after the last.
export const POWERUP_DELAY = { min: 5, max: 20 };
// The flag moves on its own this often, in seconds.
export const FLAG_MOVE_EVERY = 15;
// Power-ups are 20 pixels square.
export const POWERUP_SIZE = 20;

export function touchesPowerup(body: Body, powerup: Point) {
  return (
    Math.abs(body.x - powerup.x) < (POWERUP_SIZE + body.w) / 2 &&
    Math.abs(body.y - powerup.y) < (POWERUP_SIZE + body.h) / 2
  );
}

export type ActiveEffect = { kind: EffectKind; secondsLeft: number };

// Count down the effects on a player and set their speed, gravity and freeze from what's left.
// Effects stack: two Slows make you a quarter of the speed.
export function applyEffects(body: Body, effects: ActiveEffect[], dt: number, baseSpeed: number) {
  for (const e of effects) e.secondsLeft -= dt;
  const live = effects.filter((e) => e.secondsLeft > 0);
  effects.splice(0, effects.length, ...live);
  body.speed = baseSpeed;
  body.gravity = 1;
  body.frozen = false;
  for (const e of live) {
    body.speed *= EFFECTS[e.kind].speed;
    body.gravity *= EFFECTS[e.kind].gravity;
    if (e.kind === "freeze") body.frozen = true;
  }
}

// ----- Stomps and shoves -----

// Landing on someone's head bounces you up and knocks them away, stunned.
export const STOMP = { stun: 1, vx: 120, vy: -200, bounce: -250 };
// A shove pushes anyone just in front of you. It can't be used again straight away.
export const SHOVE = { reach: 30, stun: 0.4, vx: 380, vy: -180, cooldown: 0.8 };
export type HitKind = "stomp" | "shove";

// Whether a falling body is landing on the head of a player standing at a point.
export function landsOn(body: Body, target: Point) {
  const below = target.y - body.y; // how far the target's centre is under yours
  return (
    body.vy > 0 &&
    Math.abs(target.x - body.x) < PLAYER_SIZE.w * 0.9 &&
    below > PLAYER_SIZE.h - 10 &&
    below < PLAYER_SIZE.h + 4
  );
}

// Whether a shove from a player at one point, facing left or right, reaches a player at another.
export function shoveReaches(from: Point, facingLeft: boolean, target: Point, slack = 0) {
  const ahead = (target.x - from.x) * (facingLeft ? -1 : 1);
  return (
    ahead > -4 - slack && ahead < SHOVE.reach + slack && Math.abs(target.y - from.y) < 16 + slack
  );
}

// ----- Matches -----

export const MAX_PLAYERS = 4;
export const TARGETS = [30, 60, 100] as const;
export const DEFAULT_TARGET = 60;

// How you score. Each room picks one.
export const MODES = {
  carry: {
    name: "Carry the flag",
    rule: "Grab the flag and score a point a second while you carry it. Stomp on or shove whoever has it to take it.",
  },
  hill: {
    name: "King of the hill",
    rule: "Score at the flag, sharing points with anyone else there. A ghost flag shows where it's going next.",
  },
  classic: {
    name: "Classic",
    rule: "Score a point a second while you're at the flag on your own, as in 2016.",
  },
} as const;
export type Mode = keyof typeof MODES;
export const DEFAULT_MODE: Mode = "carry";
export const isMode = (m: unknown): m is Mode => typeof m === "string" && Object.hasOwn(MODES, m);

// The maps a room can be played on. Each is assets/levels/<id>.tmj.
export const MAPS = {
  castle: {
    name: "Castle",
    about: "The big one we played in 2016, with doors between its floors.",
  },
  mountain: {
    name: "Mountain",
    about: "Snowy slopes and an igloo. Started in 2016, finished now.",
  },
  courtyard: { name: "Courtyard", about: "Small and quick to cross, with lava in the middle." },
} as const;
export type MapId = keyof typeof MAPS;
export const DEFAULT_MAP: MapId = "castle";
export const isMapId = (m: unknown): m is MapId => typeof m === "string" && Object.hasOwn(MAPS, m);
export const levelUrl = (map: MapId) => `/assets/levels/${map}.tmj`;

// Carrying the flag slows you down a little, so others can catch you.
export const CARRY_SPEED = 0.85;
// In king of the hill, the next flag spot shows this many seconds before the flag moves.
export const HILL_WARNING = 4;
export const COUNTDOWN = 5;
