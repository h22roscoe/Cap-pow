// Game rules from the 2016 game that aren't movement.

import type { Door, Level, Point } from "./level.ts";
import type { Body } from "./physics.ts";

// You're at the flag when your centre is within this far of the flag's centre.
export const FLAG_REACH = { x: 45, y: 15 };
// Seconds after falling in lava before you come back.
export const RESPAWN_DELAY = 3;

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
