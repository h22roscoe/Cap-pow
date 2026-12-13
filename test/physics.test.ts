import { describe, expect, test } from "bun:test";
import {
  FULL_TILE,
  type Level,
  parseLevel,
  type Shape,
  type TiledMap,
} from "../src/shared/level.ts";
import {
  type Body,
  type Input,
  JUMP_SPEED,
  knock,
  newBody,
  STEP,
  step,
  TUNING,
  touches,
} from "../src/shared/physics.ts";

const SIZE = 21;
const RISING_RIGHT: Shape = [
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: 1, y: 0 },
];
const LAVA: Shape = [
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: 0, y: 0.5 },
  { x: 1, y: 0.5 },
];

// A level from a picture: # is a wall, / a slope rising to the right, ~ lava.
function draw(...rows: string[]): Level {
  const width = rows[0]?.length ?? 0;
  const cells = rows.join("").split("");
  return {
    width,
    height: rows.length,
    tileSize: SIZE,
    tileset: { image: "", columns: 1, spacing: 0, margin: 0 },
    layers: [],
    solid: cells.map((c) => (c === "#" ? FULL_TILE : c === "/" ? RISING_RIGHT : null)),
    lava: cells.map((c) => (c === "~" ? LAVA : null)),
    doors: [],
    spawns: [],
    flagSpots: [],
    powerupSpots: [],
  };
}

const at = (col: number, row: number) => ({ x: (col + 0.5) * SIZE, y: (row + 0.5) * SIZE });
const still: Input = { left: false, right: false, jump: false };

function run(body: Body, level: Level, input: Input, steps: number) {
  for (let i = 0; i < steps; i++) step(body, input, level);
}

const room = draw(
  "##########", //
  "#........#",
  "#........#",
  "#........#",
  "#........#",
  "##########",
);
const floorTop = 5 * SIZE;

describe("falling and landing", () => {
  test("a body falls and comes to rest on the floor", () => {
    const body = newBody(at(4, 1));
    run(body, room, still, 120);
    expect(body.y + body.h / 2).toBeCloseTo(floorTop, 0);
    expect(body.vy).toBeLessThan(GRAVITY_STEP * 2);
    expect(body.landed).toBeGreaterThan(0);
  });

  test("walls stop it", () => {
    const body = newBody(at(4, 4));
    run(body, room, { ...still, right: true }, 300);
    expect(body.x + body.w / 2).toBeCloseTo(9 * SIZE, 0);
    run(body, room, { ...still, left: true }, 300);
    expect(body.x - body.w / 2).toBeCloseTo(SIZE, 0);
  });
});

// How much velocity one step of gravity adds.
const GRAVITY_STEP = 980 * STEP;

describe("jumping", () => {
  function peak(holdFor: number) {
    const body = newBody(at(4, 4));
    run(body, room, still, 60);
    const ground = body.y;
    let top = ground;
    for (let i = 0; i < 120; i++) {
      step(body, { ...still, jump: i < holdFor }, room);
      top = Math.min(top, body.y);
    }
    return ground - top;
  }

  test("a full jump goes about three tiles high", () => {
    const full = peak(60);
    // v^2 / 2g, give or take a step.
    expect(full).toBeGreaterThan(2.8 * SIZE);
    expect(full).toBeLessThan((JUMP_SPEED * JUMP_SPEED) / (2 * 980) + 5);
  });

  test("letting go early makes a smaller jump", () => {
    expect(peak(3)).toBeLessThan(peak(60) / 2);
  });

  test("a jump pressed just before landing still happens", () => {
    const body = newBody(at(4, 3));
    // Fall until a few steps from the floor, press jump, then land.
    while (body.y + body.h / 2 < floorTop - 6) step(body, still, room);
    step(body, { ...still, jump: true }, room);
    let rose = false;
    for (let i = 0; i < 20; i++) {
      step(body, { ...still, jump: true }, room);
      if (body.vy < 0) rose = true;
    }
    expect(rose).toBe(true);
  });

  test("holding jump doesn't keep jumping", () => {
    const body = newBody(at(4, 4));
    run(body, room, still, 60);
    run(body, room, { ...still, jump: true }, 120);
    expect(body.landed).toBeGreaterThan(0);
    expect(body.vy).toBeGreaterThanOrEqual(0);
  });

  test("you can't jump in mid air", () => {
    const body = newBody(at(4, 1));
    run(body, room, still, 2);
    run(body, room, { ...still, jump: true }, 1);
    expect(body.vy).toBeGreaterThan(0);
  });
});

describe("walls", () => {
  const shaft = draw(
    "#######", //
    "#.....#",
    "#.....#",
    "#.....#",
    "#.....#",
    "#.....#",
    "#.....#",
    "#.....#",
    "#.....#",
    "#.....#",
    "#######",
  );

  test("pushing against a wall in the air slows your fall", () => {
    const body = newBody(at(2, 1));
    run(body, shaft, { ...still, left: true }, 30);
    expect(body.vy).toBeLessThanOrEqual(TUNING.wallSlide);
    const free = newBody(at(3, 1));
    run(free, shaft, still, 30);
    expect(free.vy).toBeGreaterThan(TUNING.wallSlide * 2);
  });

  test("jumping off a wall sends you up and away from it", () => {
    const body = newBody(at(1, 1));
    run(body, shaft, { ...still, left: true }, 20);
    step(body, { ...still, left: true, jump: true }, shaft);
    expect(body.vy).toBeLessThan(0);
    expect(body.vx).toBeGreaterThan(0);
    expect(body.facing).toBe("right");
  });

  test("you can climb out of a shaft by jumping between its walls", () => {
    const narrow = draw(
      "#....#", //
      "#....#",
      "##..##",
      "##..##",
      "##..##",
      "##..##",
      "##..##",
      "######",
    );
    const body = newBody(at(2, 6));
    run(body, narrow, still, 30);
    step(body, { ...still, jump: true }, narrow);
    let towards: "left" | "right" = "left";
    for (let i = 0; i < 600 && body.y > 2 * SIZE; i++) {
      const input = { left: towards === "left", right: towards === "right", jump: false };
      if (body.wallTime > 0 && body.landed <= 0 && body.vy > 0) {
        input.jump = true;
        towards = towards === "left" ? "right" : "left";
      }
      step(body, input, narrow);
    }
    expect(body.y).toBeLessThan(2 * SIZE);
  });
});

test("falling speed tops out", () => {
  const tall = draw(...["#...#"].concat(Array(40).fill("#...#"), ["#####"]));
  const body = newBody(at(2, 0));
  run(body, tall, still, 120);
  expect(body.vy).toBeLessThanOrEqual(TUNING.maxFall);
});

test("a knocked body can't steer until the stun wears off", () => {
  const body = newBody(at(4, 4));
  run(body, room, still, 60);
  knock(body, 200, -150, 0.5);
  run(body, room, { ...still, left: true }, 10);
  expect(body.vx).toBeGreaterThan(0);
  run(body, room, { ...still, left: true }, 40);
  expect(body.vx).toBeLessThan(0);
});

describe("slopes", () => {
  const hill = draw(
    "##########", //
    "#........#",
    "#........#",
    "#........#",
    "#..../####",
    "#.../#####",
    "##########",
  );

  test("walking right climbs the slope onto the ledge", () => {
    const body = newBody(at(2, 4));
    run(body, hill, still, 60);
    run(body, hill, { ...still, right: true }, 240);
    expect(body.y + body.h / 2).toBeCloseTo(4 * SIZE, 0);
    expect(body.x).toBeGreaterThan(6 * SIZE);
  });

  test("standing on a slope doesn't slide", () => {
    const body = newBody({ x: 4.5 * SIZE, y: 4 * SIZE });
    run(body, hill, still, 60);
    const x = body.x;
    run(body, hill, still, 120);
    expect(body.x).toBeCloseTo(x, 1);
  });
});

test("touching lava", () => {
  const pit = draw(
    "#####", //
    "#...#",
    "#.~.#",
    "#####",
  );
  const body = newBody(at(2, 1));
  expect(touches(body, pit.lava, pit)).toBe(false);
  run(body, pit, still, 60);
  expect(touches(body, pit.lava, pit)).toBe(true);
});

test("a frozen body stays put, even in mid air", () => {
  const body = newBody(at(4, 1));
  run(body, room, still, 5);
  body.frozen = true;
  const { x, y } = body;
  run(body, room, { left: false, right: true, jump: true }, 30);
  expect(body.x).toBeCloseTo(x, 0);
  expect(body.y).toBeCloseTo(y, 0);
  body.frozen = false;
  run(body, room, still, 120);
  expect(body.y).toBeGreaterThan(y + SIZE);
});

test("on the castle level, every player lands where they start", async () => {
  const castle = parseLevel((await Bun.file("assets/levels/castle.tmj").json()) as TiledMap);
  for (const spawn of castle.spawns) {
    const body = newBody(spawn);
    run(body, castle, still, 180);
    expect(body.landed).toBeGreaterThan(0);
    expect(Math.abs(body.y - spawn.y)).toBeLessThan(4 * SIZE);
    expect(touches(body, castle.lava, castle)).toBe(false);
  }
});
