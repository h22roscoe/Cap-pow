// Single player: run around the castle and score at the flag. Multiplayer comes next.

import { type Level, parseLevel, type TiledMap } from "../shared/level.ts";
import { type Body, newBody, STEP, step, touches } from "../shared/physics.ts";
import { atFlag, doorAt, RESPAWN_DELAY, throughDoor } from "../shared/rules.ts";
import { Keyboard } from "./input.ts";
import { drawSprite, loadSprites, type Sprites } from "./sprites.ts";
import { View } from "./view.ts";

const level = parseLevel((await (await fetch("/assets/levels/castle.tmj")).json()) as TiledMap);
const sprites = await loadSprites();
const canvas = document.getElementById("game") as HTMLCanvasElement;
const view = await View.create(canvas, level);
const keyboard = new Keyboard();
const scoreText = document.getElementById("score") as HTMLElement;
const message = document.getElementById("message") as HTMLElement;

const flag = level.flagSpots[0] ?? { x: 0, y: 0 };
const player = newBody(level.spawns[0] ?? { x: 0, y: 0 });
let deadFor: number | null = null; // seconds since falling in lava, or null when alive
let score = 0;
let flagTime = 0;

function update(dt: number) {
  if (deadFor !== null) {
    deadFor += dt;
    if (deadFor >= RESPAWN_DELAY) respawn();
    return;
  }

  const door = doorAt(level, player);
  if (keyboard.takeDoorPress() && door) {
    Object.assign(player, throughDoor(level, door, player), { vx: 0, vy: 0 });
  }

  step(player, keyboard.input, level, dt);

  if (touches(player, level.lava, level)) {
    deadFor = 0;
    return;
  }

  // A point for every second at the flag.
  if (atFlag(player, flag)) {
    flagTime += dt;
    if (flagTime >= 1) {
      flagTime -= 1;
      score++;
    }
  }
}

function respawn() {
  const spawns = level.spawns;
  const at = spawns[Math.floor(Math.random() * spawns.length)] ?? player;
  Object.assign(player, newBody(at));
  deadFor = null;
}

function draw(level: Level, sprites: Sprites, player: Body) {
  view.follow(player);
  view.begin();
  view.drawLevel();
  const { ctx } = view;
  for (const door of level.doors)
    if (sprites.original) drawSprite(ctx, sprites.original, door.x, door.y);
  if (sprites.flag) drawSprite(ctx, sprites.flag, flag.x, flag.y);
  if (deadFor === null && sprites.player0) {
    drawSprite(ctx, sprites.player0, player.x, player.y, player.facing === "left");
  }

  scoreText.textContent = String(score);
  message.textContent =
    deadFor === null ? "" : `Lava! Back in ${Math.ceil(RESPAWN_DELAY - deadFor)}`;
}

// Fixed physics steps, however fast the screen refreshes.
let last = performance.now();
let behind = 0;
function frame(now: number) {
  behind = Math.min(behind + (now - last) / 1000, 0.25);
  last = now;
  while (behind >= STEP) {
    update(STEP);
    behind -= STEP;
  }
  draw(level, sprites, player);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
