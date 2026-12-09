// Platformer movement. It started as a port of the Quintus engine the 2016 game used (its "2d"
// and "platformerControls" components), and adds a faster pace, wall jumps, a jump buffer and
// knockback.

import { type Level, type Point, type Shape, shapeAt } from "./level.ts";

export const STEP = 1 / 60; // seconds per physics step
export const PLAYER_SIZE = { w: 17, h: 21 };

export const GRAVITY = 980; // pixels per second squared
export const SPEED = 170; // pixels per second; 100 in 2016
export const JUMP_SPEED = -360; // about three tiles high; -300 (two tiles) in 2016

// The numbers that decide how movement feels. The practice page can change them while you
// play, to try out new values; everywhere else they stay as they are.
export const TUNING = {
  gravity: GRAVITY,
  speed: SPEED,
  jumpSpeed: JUMP_SPEED,
  maxFall: 600, // fastest you fall, so long drops stay controllable
  coyote: 1 / 5, // seconds you can still jump after running off a ledge
  jumpBuffer: 0.12, // seconds a jump pressed just before landing is remembered
  wallSlide: 80, // fastest you slide down a wall you're pushing against
  wallJumpLock: 0.18, // seconds after a wall jump before steering works again
};

export type Input = { left: boolean; right: boolean; jump: boolean };

// Which way to push a body out of what it hit, and how far.
export type Collision = { nx: number; ny: number; depth: number };

export type Body = Point & {
  vx: number;
  vy: number;
  w: number;
  h: number;
  speed: number;
  gravity: number; // multiplier, changed by the Heavy and Light power-ups
  frozen: boolean; // the Freeze power-up: no moving, no falling
  // Seconds left in which the body still counts as standing: a little grace after leaving a ledge.
  landed: number;
  jumping: boolean; // rising from a jump with the button held, so letting go can cut it short
  jumpHeld: boolean; // the jump button was down last step, so a new press can be told apart
  jumpBuffer: number; // seconds left on a jump pressed in mid air
  wall: -1 | 0 | 1; // the side of the last wall touched: -1 left, 1 right
  wallTime: number; // seconds left in which that wall still counts as touching
  lockTime: number; // seconds left of no steering after a wall jump
  stun: number; // seconds left of being knocked about, with no control
  collisions: Collision[];
  facing: "left" | "right";
};

export function newBody(at: Point): Body {
  return {
    x: at.x,
    y: at.y,
    vx: 0,
    vy: 0,
    ...PLAYER_SIZE,
    speed: TUNING.speed,
    gravity: 1,
    frozen: false,
    landed: 0,
    jumping: false,
    jumpHeld: false,
    jumpBuffer: 0,
    wall: 0,
    wallTime: 0,
    lockTime: 0,
    stun: 0,
    collisions: [],
    facing: "right",
  };
}

// One step: move and collide, then read the controls for the next step.
export function step(body: Body, input: Input, level: Level, dt = STEP) {
  // Frozen players stay put, even in mid air.
  if (body.frozen) {
    body.vx = 0;
    body.vy = 0;
    body.collisions = [];
    return;
  }
  move(body, level, dt);
  if (body.stun > 0) knockedAbout(body, input, dt);
  else controls(body, input, dt);
  body.collisions = [];
}

// Knock a body away, as when it's stomped on or shoved. It can't steer until the stun wears off.
export function knock(body: Body, vx: number, vy: number, stun: number) {
  if (body.frozen) return;
  body.vx = vx;
  body.vy = vy;
  body.stun = Math.max(body.stun, stun);
  body.landed = 0;
  body.jumping = false;
  body.lockTime = 0;
}

function knockedAbout(body: Body, input: Input, dt: number) {
  // Skid to a stop on the ground, keep flying in the air.
  if (body.landed > 0) body.vx *= Math.max(0, 1 - 10 * dt);
  body.stun -= dt;
  body.jumpHeld = input.jump;
  body.jumpBuffer = 0;
  body.landed -= dt;
  body.wallTime -= dt;
}

function move(body: Body, level: Level, dt: number) {
  // Small steps, so fast bodies don't pass through thin walls.
  for (let left = dt; left > 1e-9; left -= 1 / 60) {
    const t = Math.min(1 / 60, left);
    body.vy = Math.min(body.vy + TUNING.gravity * t * body.gravity, TUNING.maxFall);
    body.x += body.vx * t;
    body.y += body.vy * t;
    // Push out of the deepest overlap, up to three times.
    for (let i = 0; i < 3; i++) {
      const hit = deepestHit(body, level.solid, level);
      if (!hit) break;
      bump(body, hit);
    }
  }
}

function bump(body: Body, hit: Collision) {
  if (hit.ny < -0.3) {
    // Standing on something: push straight up, so slopes don't slide you downhill.
    body.y -= hit.depth / -hit.ny;
  } else {
    body.x += hit.nx * hit.depth;
    body.y += hit.ny * hit.depth;
  }
  if (hit.ny < -0.3) {
    if (body.vy > 0) body.vy = 0;
    body.landed = TUNING.coyote;
  }
  // Steep enough to be a wall, not a slope.
  if (Math.abs(hit.nx) > 0.9) {
    body.wall = hit.nx > 0 ? -1 : 1;
    body.wallTime = 0.1;
  }
  if (hit.ny > 0.3 && body.vy < 0) body.vy = 0;
  if (hit.nx < -0.3 && body.vx > 0) body.vx = 0;
  if (hit.nx > 0.3 && body.vx < 0) body.vx = 0;
  body.collisions.push(hit);
}

function controls(body: Body, input: Input, dt: number) {
  // A new press is remembered for a moment, so pressing just before you land still jumps.
  if (input.jump && !body.jumpHeld) body.jumpBuffer = TUNING.jumpBuffer;
  body.jumpHeld = input.jump;

  // Follow the slope underfoot, if there is one, but not up walls.
  let slope: Collision | null = null;
  if (body.collisions.length > 0 && (input.left || input.right || body.landed > 0)) {
    slope =
      body.collisions.length === 1
        ? (body.collisions[0] ?? null)
        : (body.collisions.findLast((c) => c.ny < 0) ?? null);
    if (slope && Math.abs(slope.ny) < 0.3) slope = null;
  }

  if (body.lockTime > 0) {
    // Just jumped off a wall: keep flying away from it for a moment.
    body.lockTime -= dt;
  } else if (input.left || input.right) {
    const dir = input.left ? -1 : 1;
    body.facing = input.left ? "left" : "right";
    if (slope && body.landed > 0) {
      // Along the surface: the normal turned a quarter.
      body.vx = -dir * body.speed * slope.ny;
      body.vy = dir * body.speed * slope.nx;
    } else {
      body.vx = dir * body.speed;
    }
  } else {
    body.vx = 0;
    if (slope && body.landed > 0) body.vy = 0;
  }

  const grounded = body.landed > 0;
  const onWall = !grounded && body.wallTime > 0;
  const intoWall = (body.wall < 0 && input.left) || (body.wall > 0 && input.right);
  // Pushing against a wall in the air slows your fall.
  if (onWall && intoWall && body.vy > TUNING.wallSlide) body.vy = TUNING.wallSlide;

  if (body.jumpBuffer > 0 && grounded) {
    body.vy = TUNING.jumpSpeed;
    body.landed = -dt;
    body.jumping = true;
    body.jumpBuffer = 0;
  } else if (body.jumpBuffer > 0 && onWall) {
    // Off the wall, up and away from it.
    body.vy = TUNING.jumpSpeed;
    body.vx = -body.wall * body.speed;
    body.facing = body.wall > 0 ? "left" : "right";
    body.lockTime = TUNING.wallJumpLock;
    body.wallTime = 0;
    body.jumping = true;
    body.jumpBuffer = 0;
  }
  // Letting go early cuts the jump short.
  if (body.jumping && !input.jump) {
    body.jumping = false;
    if (body.vy < TUNING.jumpSpeed / 3) body.vy = TUNING.jumpSpeed / 3;
  }
  if (body.vy >= 0) body.jumping = false;
  body.jumpBuffer -= dt;
  body.landed -= dt;
  body.wallTime -= dt;
}

// The cells a body's box covers.
function* cellsUnder(body: Body, size: number) {
  const left = Math.floor((body.x - body.w / 2) / size);
  const right = Math.floor((body.x + body.w / 2) / size);
  const top = Math.floor((body.y - body.h / 2) / size);
  const bottom = Math.floor((body.y + body.h / 2) / size);
  for (let row = top; row <= bottom; row++) {
    for (let col = left; col <= right; col++) yield [col, row] as const;
  }
}

function deepestHit(body: Body, cells: (Shape | null)[], level: Level): Collision | null {
  let deepest: Collision | null = null;
  for (const [col, row] of cellsUnder(body, level.tileSize)) {
    const shape = shapeAt(cells, level, col, row);
    if (!shape) continue;
    const hit = overlap(body, tilePolygon(shape, col, row, level.tileSize));
    if (hit && hit.depth > 0 && (!deepest || hit.depth > deepest.depth)) deepest = hit;
  }
  return deepest;
}

// Whether a body touches any cell in a layer, such as the lava.
export function touches(body: Body, cells: (Shape | null)[], level: Level) {
  for (const [col, row] of cellsUnder(body, level.tileSize)) {
    const shape = shapeAt(cells, level, col, row);
    if (shape && overlap(body, tilePolygon(shape, col, row, level.tileSize))) return true;
  }
  return false;
}

function tilePolygon(shape: Shape, col: number, row: number, size: number): Point[] {
  return shape.map((p) => ({ x: (col + p.x) * size, y: (row + p.y) * size }));
}

function boxPolygon(body: Body): Point[] {
  const l = body.x - body.w / 2;
  const r = body.x + body.w / 2;
  const t = body.y - body.h / 2;
  const b = body.y + body.h / 2;
  return [
    { x: l, y: t },
    { x: r, y: t },
    { x: r, y: b },
    { x: l, y: b },
  ];
}

// Separating axis test between a body's box and a convex polygon. Returns the shortest push
// that moves the body out, or null if they don't overlap.
export function overlap(body: Body, polygon: Point[]): Collision | null {
  const box = boxPolygon(body);
  const axes: Point[] = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i] as Point;
    const b = polygon[(i + 1) % polygon.length] as Point;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0) axes.push({ x: -(b.y - a.y) / len, y: (b.x - a.x) / len });
  }

  const centre = average(polygon);
  let best: Collision | null = null;
  for (const axis of axes) {
    const [minA, maxA] = project(box, axis);
    const [minB, maxB] = project(polygon, axis);
    const depth = Math.min(maxA, maxB) - Math.max(minA, minB);
    if (depth <= 0) return null;
    if (!best || depth < best.depth) {
      // Point the push from the polygon towards the body.
      const away = (body.x - centre.x) * axis.x + (body.y - centre.y) * axis.y;
      const sign = away < 0 ? -1 : 1;
      best = { nx: axis.x * sign, ny: axis.y * sign, depth };
    }
  }
  return best;
}

function project(points: Point[], axis: Point): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    const d = p.x * axis.x + p.y * axis.y;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

function average(points: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}
