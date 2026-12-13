// Messages between the browser and the server, sent as JSON over a WebSocket per player.

import type { Point } from "./level.ts";
import type { EffectKind, HitKind, MapId, Mode, PowerupKind } from "./rules.ts";

export type Phase = "waiting" | "countdown" | "playing" | "over";

export type PlayerInfo = {
  id: number;
  name: string;
  slot: number; // 0 to 3: picks the player's colour and start point
  score: number;
};

export type Powerup = Point & { id: number; kind: PowerupKind };

// Everything about a room except where the players are, sent whenever it changes.
export type RoomState = {
  id: string;
  name: string;
  target: number;
  mode: Mode;
  map: MapId;
  phase: Phase;
  host: number; // the player who can start the game
  players: PlayerInfo[];
  countdown: number; // seconds left, during the countdown
  flag: Point; // where the flag stands when nobody is carrying it
  carrier: number | null; // who has the flag, when carrying the flag
  nextFlag: Point | null; // where the flag goes next, in king of the hill, shortly before it moves
  powerups: Powerup[];
  winner: number | null;
};

// For the lobby's list of rooms.
export type RoomSummary = {
  id: string;
  name: string;
  target: number;
  mode: Mode;
  map: MapId;
  phase: Phase;
  players: number;
};

// Where a player is: [id, x, y, facing left, dead, stunned].
export type Position = [number, number, number, boolean, boolean, boolean];

export type ClientMessage =
  // The host starts the game, or starts the next one after a win.
  | { t: "start" }
  // Where you are now, about 20 times a second.
  | { t: "move"; x: number; y: number; left: boolean; dead: boolean; stunned: boolean }
  // You touched a power-up.
  | { t: "grab"; id: number }
  // You landed on another player's head.
  | { t: "stomp"; target: number }
  // You shoved whoever is in front of you.
  | { t: "shove" };

export type ServerMessage =
  | { t: "welcome"; you: number; room: RoomState }
  | { t: "room"; room: RoomState }
  | { t: "positions"; players: Position[] }
  // Someone else grabbed a power-up that affects you.
  | { t: "effect"; kind: EffectKind; by: number }
  // Someone stomped on or shoved you: fly off this fast, with no control for this long.
  | { t: "hit"; kind: HitKind; by: number; vx: number; vy: number; stun: number }
  | { t: "error"; message: string };

// Names are shown on screen, so keep them short and printable.
export function cleanName(name: string) {
  const clean = name
    .replace(/[\p{C}]/gu, "")
    .trim()
    .slice(0, 20);
  return clean || "Guest";
}
