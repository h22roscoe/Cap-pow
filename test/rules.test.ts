import { expect, test } from "bun:test";
import { parseLevel, type TiledMap } from "../src/shared/level.ts";
import { newBody } from "../src/shared/physics.ts";
import { atFlag, doorAt, throughDoor } from "../src/shared/rules.ts";

const castle = parseLevel((await Bun.file("assets/levels/castle.tmj").json()) as TiledMap);

test("the flag reaches 45 pixels either side and 15 up or down", () => {
  const flag = { x: 100, y: 100 };
  expect(atFlag({ x: 100, y: 100 }, flag)).toBe(true);
  expect(atFlag({ x: 55, y: 114 }, flag)).toBe(true);
  expect(atFlag({ x: 145, y: 100 }, flag)).toBe(false);
  expect(atFlag({ x: 100, y: 84 }, flag)).toBe(false);
});

test("going through a door comes out of the one it links to", () => {
  const door1 = castle.doors.find((d) => d.id === "door-1");
  const door2 = castle.doors.find((d) => d.id === "door-2");
  if (!door1 || !door2) throw new Error("missing doors");

  const body = newBody(door1);
  expect(doorAt(castle, body)).toBe(door1);
  Object.assign(body, throughDoor(castle, door1, body));
  expect(body).toMatchObject({ x: door2.x, y: door2.y });
  expect(doorAt(castle, body)).toBe(door2);

  expect(doorAt(castle, newBody({ x: door1.x + 40, y: door1.y }))).toBeUndefined();
});
