// Platformer movement, ported from the Quintus engine the 2016 game used
// (its "2d" and "platformerControls" components), so it should feel the same.

import { type Level, type Point, type Shape, shapeAt } from "./level.ts";

export const GRAVITY = 980; // pixels per second squared
export const STEP = 1 / 60; // seconds per physics step
export const PLAYER_SIZE = { w: 17, h: 21 };
export const SPEED = 100;
export const JUMP_SPEED = -300;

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
  jumping: boolean;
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
    speed: SPEED,
    gravity: 1,
    frozen: false,
    landed: 0,
    jumping: false,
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
  controls(body, input, dt);
  body.collisions = [];
}

function move(body: Body, level: Level, dt: number) {
  for (let left = dt; left > 0; left -= 1 / 30) {
    const t = Math.min(1 / 30, left);
    body.vy += GRAVITY * t * body.gravity;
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
    body.landed = 1 / 5;
  }
  if (hit.ny > 0.3 && body.vy < 0) body.vy = 0;
  if (hit.nx < -0.3 && body.vx > 0) body.vx = 0;
  if (hit.nx > 0.3 && body.vx < 0) body.vx = 0;
  body.collisions.push(hit);
}

function controls(body: Body, input: Input, dt: number) {
  // Follow the slope underfoot, if there is one, but not up walls.
  let slope: Collision | null = null;
  if (body.collisions.length > 0 && (input.left || input.right || body.landed > 0)) {
    slope =
      body.collisions.length === 1
        ? (body.collisions[0] ?? null)
        : (body.collisions.findLast((c) => c.ny < 0) ?? null);
    if (slope && Math.abs(slope.ny) < 0.3) slope = null;
  }

  if (input.left || input.right) {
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

  if (input.jump && body.landed > 0 && !body.jumping) {
    body.vy = JUMP_SPEED;
    body.landed = -dt;
    body.jumping = true;
  } else if (input.jump) {
    body.jumping = true;
  }
  // Letting go early cuts the jump short.
  if (body.jumping && !input.jump) {
    body.jumping = false;
    if (body.vy < JUMP_SPEED / 3) body.vy = JUMP_SPEED / 3;
  }
  body.landed -= dt;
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
