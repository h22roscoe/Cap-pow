// Keyboard controls: arrows or WASD, with space or X to jump as well, Z, E or shift to shove,
// and R to respawn.

import type { Input } from "../shared/physics.ts";

const LEFT = new Set(["ArrowLeft", "KeyA"]);
const RIGHT = new Set(["ArrowRight", "KeyD"]);
const JUMP = new Set(["ArrowUp", "KeyW", "Space", "KeyX"]);
const DOOR = new Set(["ArrowDown", "KeyS"]);
const RESPAWN = new Set(["KeyR"]);
const SHOVE = new Set(["KeyZ", "KeyE", "ShiftLeft", "ShiftRight"]);

export class Keyboard {
  private held = new Set<string>();
  private doorPressed = false;
  private shovePressed = false;

  constructor(target: Window = window) {
    target.addEventListener("keydown", (e) => {
      if (!isGameKey(e.code)) return;
      e.preventDefault();
      if (DOOR.has(e.code) && !e.repeat) this.doorPressed = true;
      if (SHOVE.has(e.code) && !e.repeat) this.shovePressed = true;
      this.held.add(e.code);
    });
    target.addEventListener("keyup", (e) => this.held.delete(e.code));
    // Let go of everything when the window loses focus, so nobody runs off on their own.
    target.addEventListener("blur", () => this.held.clear());
  }

  get input(): Input {
    return {
      left: this.any(LEFT),
      right: this.any(RIGHT),
      jump: this.any(JUMP),
    };
  }

  get respawn() {
    return this.any(RESPAWN);
  }

  // Whether down was pressed since the last call: going through a door takes a fresh press.
  takeDoorPress() {
    const pressed = this.doorPressed;
    this.doorPressed = false;
    return pressed;
  }

  // Whether a shove key was pressed since the last call.
  takeShovePress() {
    const pressed = this.shovePressed;
    this.shovePressed = false;
    return pressed;
  }

  private any(keys: Set<string>) {
    for (const key of keys) if (this.held.has(key)) return true;
    return false;
  }
}

function isGameKey(code: string) {
  return [LEFT, RIGHT, JUMP, DOOR, RESPAWN, SHOVE].some((keys) => keys.has(code));
}
