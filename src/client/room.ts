// A room: wait for players, then play. The server runs the game; this page moves your player,
// reports where you are, and draws everyone.

import type { Point } from "../shared/level.ts";
import { parseLevel, type TiledMap } from "../shared/level.ts";
import { STEP } from "../shared/physics.ts";
import type {
  ClientMessage,
  PlayerInfo,
  Position,
  RoomState,
  ServerMessage,
} from "../shared/protocol.ts";
import { levelUrl, MAPS, type MapId, MODES } from "../shared/rules.ts";
import { $, avatar, h, savedName, saveName } from "./common.ts";
import { type Figure, Game, slotColour } from "./game.ts";
import { Keyboard } from "./input.ts";
import { loadSprites } from "./sprites.ts";
import { View } from "./view.ts";

const roomId = decodeURIComponent(location.pathname.split("/").at(-1) ?? "");
const shareUrl = `${location.origin}/room/${encodeURIComponent(roomId)}`;

let socket: WebSocket | null = null;
let room: RoomState | null = null;
let me = 0;

// ----- Joining -----

function connect(name: string) {
  const url = new URL(`/api/rooms/${encodeURIComponent(roomId)}/ws`, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("name", name);
  socket = new WebSocket(url);
  let welcomed = false;
  // Handle messages in order, waiting for the map to load after the welcome.
  let handled = Promise.resolve();
  socket.onmessage = (e) => {
    const msg = JSON.parse(e.data) as ServerMessage;
    if (msg.t === "welcome") welcomed = true;
    handled = handled.then(() => receive(msg));
  };
  socket.onclose = () => {
    if (!problemShown) {
      problem(
        welcomed ? "You've been disconnected" : "This room has closed",
        welcomed
          ? "The connection to the server dropped, perhaps because it restarted."
          : "Rooms close once everyone has left, or when the server restarts.",
      );
    }
  };
}

function send(msg: ClientMessage) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

let problemShown = false;
function problem(title: string, text: string) {
  problemShown = true;
  $("problemTitle").textContent = title;
  $("problemText").textContent = text;
  $("problem").hidden = false;
  $("waiting").hidden = true;
  $("joinForm").hidden = true;
  $("playfield").hidden = true;
  $("page").hidden = false;
}

function join() {
  if (savedName()) {
    connect(savedName());
    return;
  }
  $("joinForm").hidden = false;
  $("joinForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $<HTMLInputElement>("joinName").value.trim() || "Guest";
    saveName(name);
    $("joinForm").hidden = true;
    connect(name);
  });
}

$<HTMLInputElement>("shareUrl").value = shareUrl;
$("copy").addEventListener("click", async () => {
  await navigator.clipboard?.writeText(shareUrl).catch(() => {});
  $("copy").textContent = "Copied";
  setTimeout(() => {
    $("copy").textContent = "Copy";
  }, 1500);
});
$("start").addEventListener("click", () => send({ t: "start" }));

// ----- The game -----

const sprites = await loadSprites();
// Set up once the server says which map the room is on.
let view!: View;
let game!: Game;
let loaded = false;

async function load(map: MapId) {
  const level = parseLevel((await (await fetch(levelUrl(map))).json()) as TiledMap);
  view = await View.create($<HTMLCanvasElement>("canvas"), level);
  game = new Game(level, view, sprites, new Keyboard());
  loaded = true;
}

// Other players' last two reported positions, to move them smoothly between updates.
type Track = { from: Position; to: Position; at: number };
const tracks = new Map<number, Track>();
const UPDATE_EVERY = 50; // ms between position updates from the server

async function receive(msg: ServerMessage) {
  switch (msg.t) {
    case "welcome":
      me = msg.you;
      await load(msg.room.map);
      setRoom(msg.room);
      break;
    case "room":
      setRoom(msg.room);
      break;
    case "positions": {
      const now = performance.now();
      for (const p of msg.players) {
        if (p[0] === me) continue;
        const track = tracks.get(p[0]);
        tracks.set(p[0], { from: track ? interpolate(track, now) : p, to: p, at: now });
      }
      break;
    }
    case "effect":
      game.addEffect(msg.kind);
      flash(`${nameOf(msg.by)} grabbed ${EFFECT_NAMES[msg.kind]}`);
      break;
    case "hit":
      game.hit(msg.vx, msg.vy, msg.stun);
      flash(`${nameOf(msg.by)} ${msg.kind === "stomp" ? "stomped on" : "shoved"} you`);
      break;
    case "error":
      problem("Couldn't join", msg.message);
      break;
  }
}

const EFFECT_NAMES = {
  slow: "Slow",
  fast: "Fast",
  heavy: "Heavy",
  light: "Light",
  freeze: "Freeze",
};

function nameOf(id: number) {
  return room?.players.find((p) => p.id === id)?.name ?? "Someone";
}

function myInfo(): PlayerInfo | undefined {
  return room?.players.find((p) => p.id === me);
}

function setRoom(next: RoomState) {
  const before = room;
  room = next;
  document.title = `Cap-pow! · ${next.name}`;
  $("roomTitle").textContent = next.name;

  const inGame = next.phase !== "waiting";
  $("page").hidden = inGame;
  $("playfield").hidden = !inGame;
  // The canvas had no size while it was hidden.
  if (inGame && !before?.phase.match(/countdown|playing|over/)) view.resize();
  // A new game, or just arrived: back to your start point.
  if (!before || (next.phase === "countdown" && before.phase !== "countdown")) {
    game.slot = myInfo()?.slot ?? 0;
    game.reset();
    tracks.clear();
  }
  for (const id of tracks.keys()) if (!next.players.some((p) => p.id === id)) tracks.delete(id);
  game.carrying = next.carrier === me && next.phase === "playing";

  if (inGame) renderGameUi(next);
  else renderWaiting(next);
}

function renderWaiting(r: RoomState) {
  $("waiting").hidden = false;
  $("waitingTitle").textContent = `Players (${r.players.length} of 4)`;
  $("players").replaceChildren(
    ...r.players.map((p) =>
      h("li", { class: "player" }, [
        avatar(p.slot),
        h("span", { class: "name" }, p.name),
        p.id === me ? h("span", { class: "note" }, "you") : null,
        p.id === r.host ? h("span", { class: "pill" }, "host") : null,
      ]),
    ),
  );
  const host = r.host === me;
  $("start").hidden = !host;
  $("waitingFor").hidden = host;
  $("waitingFor").textContent = `Waiting for ${nameOf(r.host)} to start the game.`;
  $("modeRule").textContent = `${MODES[r.mode].name}: ${MODES[r.mode].rule}`;
  $("mapRule").textContent = `Played on the ${MAPS[r.map].name.toLowerCase()} map.`;
  $("targetRule").textContent = `First to ${r.target} points wins.`;
}

function renderGameUi(r: RoomState) {
  $("targetLine").textContent = `First to ${r.target}`;
  const ranked = [...r.players].sort((a, b) => b.score - a.score || a.slot - b.slot);
  $("scores").replaceChildren(
    ...ranked.map((p) => {
      const bar = h("span");
      bar.style.width = `${Math.min(100, (p.score / r.target) * 100)}%`;
      bar.style.background = slotColour(p.slot);
      return h("li", {}, [
        avatar(p.slot),
        h("span", {}, [
          p.id === me ? `${p.name} (you)` : p.name,
          p.id === r.carrier ? h("span", { class: "pill" }, "flag") : null,
        ]),
        h("span", { class: "points" }, String(p.score)),
        h("span", { class: "bar" }, bar),
      ]);
    }),
  );

  const overlay = $("overlay");
  overlay.className = "overlay";
  if (r.phase === "countdown") {
    overlay.className = "overlay dim";
    overlay.replaceChildren(
      h("div", {}, [
        h("div", { class: "big" }, String(r.countdown)),
        h("div", { class: "sub" }, COUNTDOWN_HINTS[r.mode]),
      ]),
    );
  } else if (r.phase === "over") {
    overlay.className = "overlay dim";
    const won = r.winner === me;
    const host = r.host === me;
    overlay.replaceChildren(
      h("div", {}, [
        h("div", { class: "title" }, won ? "You win!" : `${nameOf(r.winner ?? 0)} wins!`),
        h(
          "div",
          { class: "sub" },
          host
            ? "Play again, or head back to the rooms."
            : `Waiting for ${nameOf(r.host)} to start the next game.`,
        ),
        h("div", { class: "actions" }, [
          host
            ? h("button", { class: "btn", onclick: () => send({ t: "start" }) }, "Play again")
            : null,
          h("a", { class: "btn btn-quiet", href: "/" }, "Back to the rooms"),
        ]),
      ]),
    );
  } else {
    overlay.replaceChildren();
  }
}

const COUNTDOWN_HINTS = {
  carry: "Grab the flag and keep it away from the others.",
  hill: "Get to the flag. Share it if you must.",
  classic: "Get to the flag and stay there on your own.",
};

let flashText = "";
let flashUntil = 0;
function flash(text: string) {
  flashText = text;
  flashUntil = performance.now() + 2500;
}

function interpolate(track: Track, now: number): Position {
  const t = Math.min(1, (now - track.at) / UPDATE_EVERY);
  const [id, x1, y1] = track.from;
  const [, x2, y2, left, dead, stunned] = track.to;
  return [id, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, left, dead, stunned];
}

function others(now: number): Figure[] {
  const out: Figure[] = [];
  for (const [id, track] of tracks) {
    const info = room?.players.find((p) => p.id === id);
    if (!info) continue;
    const [, x, y, left, dead, stunned] = interpolate(track, now);
    out.push({ id, x, y, left, dead, stunned, slot: info.slot, name: info.name });
  }
  return out;
}

// Where to draw the flag: where it stands, or over whoever is carrying it.
function flagAt(r: RoomState, figures: Figure[]): Point | null {
  if (r.carrier === null || r.phase !== "playing") return r.flag;
  const carrier =
    r.carrier === me ? (game.dead ? null : game.me) : figures.find((f) => f.id === r.carrier);
  return carrier && !("dead" in carrier && carrier.dead)
    ? { x: carrier.x + 4, y: carrier.y - 20 }
    : null;
}

function carrierText(r: RoomState) {
  if (r.carrier === null || r.phase !== "playing") return "";
  return r.carrier === me
    ? "You have the flag! Keep it away from the others."
    : `${nameOf(r.carrier)} has the flag`;
}

function sendPosition() {
  sinceSent = 0;
  const { x, y, facing, stun } = game.me;
  send({ t: "move", x, y, left: facing === "left", dead: game.dead, stunned: stun > 0 });
}

// Fixed physics steps, and your position to the server 20 times a second.
let last = performance.now();
let behind = 0;
let sinceSent = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  if (!room || !loaded || room.phase === "waiting") return;

  behind += dt;
  const canMove = room.phase === "playing" || room.phase === "over";
  const playing = room.phase === "playing";
  const figures = others(now);
  while (behind >= STEP) {
    const result = game.update(STEP, canMove, playing ? room.powerups : [], playing ? figures : []);
    for (const id of result.grabbed) send({ t: "grab", id });
    if (result.stomped.length > 0 || result.shoved) {
      // The server checks hits against where you are, so tell it first.
      sendPosition();
      for (const target of result.stomped) send({ t: "stomp", target });
      if (result.shoved) send({ t: "shove" });
    }
    behind -= STEP;
  }
  sinceSent += dt;
  if (sinceSent >= UPDATE_EVERY / 1000) sendPosition();

  game.draw(flagAt(room, figures), room.powerups, figures, myInfo()?.name, room.nextFlag);
  $("status").textContent = game.status || (now < flashUntil ? flashText : "") || carrierText(room);
}
requestAnimationFrame(frame);

join();
