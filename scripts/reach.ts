// Where can a player get to on a map? This tries walking, jumping and wall jumps from every
// place a player can stand, using the game's own physics, and builds a map of where each
// move lands. Tests use it to check every map lets you get from anywhere to every flag spot.
//
// Run it on a map to list the places you can get stuck, short of holding R to respawn:
//
//   bun scripts/reach.ts castle

import { type Level, type Point, parseLevel, type TiledMap } from "../src/shared/level.ts";
import { type Body, type Input, newBody, STEP, step, touches } from "../src/shared/physics.ts";
import { doorAt, throughDoor } from "../src/shared/rules.ts";

export type Reach = {
  // Where a player standing in each cell can get to in one move, by cell key.
  moves: Map<string, Set<string>>;
  // The cell key a player ends up standing in, from a point in the level.
  standAt(p: Point): string | null;
};

const MAX_FRAMES = 240;
const key = (b: Point, level: Level) =>
  `${Math.floor(b.x / level.tileSize)},${Math.floor(b.y / level.tileSize)}`;

// Let a body fall and stop. Null if it dies or never comes to rest.
function settle(body: Body, level: Level): Body | null {
  const still = { left: false, right: false, jump: false };
  for (let i = 0; i < MAX_FRAMES; i++) {
    step(body, still, level, STEP);
    if (touches(body, level.lava, level) || body.y > level.height * level.tileSize) return null;
    if (body.landed > 0 && Math.abs(body.vy) < 1 && Math.abs(body.vx) < 1) return body;
  }
  return null;
}

// Run inputs, one per frame, until the body lands again; then settle.
function run(from: Body, level: Level, input: (frame: number, body: Body) => Input) {
  const body = structuredClone(from);
  let left = false;
  for (let i = 0; i < MAX_FRAMES; i++) {
    step(body, input(i, body), level, STEP);
    if (touches(body, level.lava, level)) return null;
    if (body.landed <= 0) left = true;
    else if (left && body.vy >= 0) return settle(body, level);
  }
  return null;
}

function* moves(from: Body, level: Level): Generator<Body | null> {
  // Take a step or two either way.
  for (const dir of [-1, 1]) {
    for (const frames of [5, 12]) {
      const body = structuredClone(from);
      for (let i = 0; i < frames; i++) {
        step(body, { left: dir < 0, right: dir > 0, jump: false }, level, STEP);
      }
      yield settle(body, level);
    }
  }
  // Jumps: straight up or to either side, short or full, steering all the way or only at first.
  for (const dir of [-1, 0, 1]) {
    for (const hold of [6, 60]) {
      for (const steer of [Number.POSITIVE_INFINITY, 10, 25]) {
        if (dir === 0 && steer !== Number.POSITIVE_INFINITY) continue;
        yield run(from, level, (i) => ({
          left: dir < 0 && i < steer,
          right: dir > 0 && i < steer,
          jump: i < hold,
        }));
      }
    }
  }
  // Climbing: jump at a wall and keep jumping off walls, either back and forth between two or
  // up the same one.
  for (const dir of [-1, 1]) {
    for (const flip of [true, false]) {
      let towards = dir;
      let jumps = 0;
      let pressed = 0; // frames left of holding jump
      yield run(from, level, (i, body) => {
        if (i === 0) pressed = 30;
        else if (
          jumps < 6 &&
          pressed <= -2 &&
          body.wallTime > 0 &&
          body.landed <= 0 &&
          body.vy > 0
        ) {
          jumps++;
          pressed = 30;
          if (flip) towards = -towards;
        }
        pressed--;
        // Back towards the wall once the push off it is over, to climb the same one.
        const steer = !flip && body.lockTime <= 0 && pressed < 20 ? dir : towards;
        return { left: steer < 0, right: steer > 0, jump: pressed > 0 };
      });
    }
  }
  // Doors.
  const door = doorAt(level, from);
  if (door)
    yield settle(Object.assign(structuredClone(from), throughDoor(level, door, from)), level);
}

export function explore(level: Level): Reach {
  const bodies = new Map<string, Body>();
  const moveMap = new Map<string, Set<string>>();
  const queue: string[] = [];
  const visit = (body: Body | null) => {
    if (!body) return null;
    const k = key(body, level);
    if (!bodies.has(k)) {
      bodies.set(k, body);
      queue.push(k);
    }
    return k;
  };
  const standAt = (p: Point) => {
    const body = settle(newBody(p), level);
    return body ? key(body, level) : null;
  };
  for (const p of [...level.spawns, ...level.flagSpots, ...level.powerupSpots]) {
    visit(settle(newBody(p), level));
  }
  while (queue.length > 0) {
    const k = queue.shift() as string;
    const from = bodies.get(k) as Body;
    const to = new Set<string>();
    for (const landed of moves(from, level)) {
      const next = visit(landed);
      if (next && next !== k) to.add(next);
    }
    moveMap.set(k, to);
  }
  return { moves: moveMap, standAt };
}

// Every cell reachable from a starting cell.
export function reachable(reach: Reach, from: string) {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length > 0) {
    for (const next of reach.moves.get(queue.shift() as string) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

if (import.meta.main) {
  const name = process.argv[2] ?? "castle";
  const map = (await Bun.file(`assets/levels/${name}.tmj`).json()) as TiledMap;
  const level = parseLevel(map);
  const started = performance.now();
  const reach = explore(level);
  const flags = level.flagSpots.map((f) => reach.standAt(f));
  console.log(
    `${name}: ${reach.moves.size} places to stand, explored in ${Math.round(performance.now() - started)}ms`,
  );
  // Places from which some flag spot can't be reached.
  const stuck = [...reach.moves.keys()].filter((k) => {
    const seen = reachable(reach, k);
    return flags.some((f) => f && !seen.has(f));
  });
  const px = (k: string) =>
    k
      .split(",")
      .map((n) => Math.round((Number(n) + 0.5) * level.tileSize))
      .join(", ");
  console.log(`Unreachable flag spots: ${flags.filter((f) => !f).length}`);
  console.log(`Places you can get stuck (${stuck.length}):`);
  for (const k of stuck) {
    const seen = reachable(reach, k);
    const missing = flags.filter((f) => f && !seen.has(f)).length;
    console.log(
      `  cell ${k} (about ${px(k)}): can't reach ${missing} of ${flags.length} flag spots`,
    );
  }
}
