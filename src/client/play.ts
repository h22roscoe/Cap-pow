// Practice on your own: run around the castle and score at the flag.

import { parseLevel, type TiledMap } from "../shared/level.ts";
import { STEP } from "../shared/physics.ts";
import { atFlag, RESPAWN_DELAY } from "../shared/rules.ts";
import { Game } from "./game.ts";
import { Keyboard } from "./input.ts";
import { loadSprites } from "./sprites.ts";
import { View } from "./view.ts";

const level = parseLevel((await (await fetch("/assets/levels/castle.tmj")).json()) as TiledMap);
const sprites = await loadSprites();
const view = await View.create(document.getElementById("game") as HTMLCanvasElement, level);
const game = new Game(level, view, sprites, new Keyboard());
const scoreText = document.getElementById("score") as HTMLElement;
const message = document.getElementById("message") as HTMLElement;

const flag = level.flagSpots[0] ?? { x: 0, y: 0 };
let score = 0;
let flagTime = 0;

function update(dt: number) {
  game.update(dt, true);
  // A point for every second at the flag.
  if (!game.dead && atFlag(game.me, flag)) {
    flagTime += dt;
    if (flagTime >= 1) {
      flagTime -= 1;
      score++;
    }
  }
}

function draw() {
  game.draw(flag, [], []);
  scoreText.textContent = String(score);
  message.textContent =
    game.deadFor === null ? "" : `Lava! Back in ${Math.ceil(RESPAWN_DELAY - game.deadFor)}`;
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
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
