import lobby from "../client/lobby.html";
import play from "../client/play.html";
import roomPage from "../client/room.html";
import { parseLevel, type TiledMap } from "../shared/level.ts";
import { type ClientMessage, cleanName, type ServerMessage } from "../shared/protocol.ts";
import {
  DEFAULT_MAP,
  DEFAULT_MODE,
  DEFAULT_TARGET,
  isMapId,
  isMode,
  levelUrl,
  MAPS,
  type MapId,
  TARGETS,
} from "../shared/rules.ts";
import { Rooms } from "./rooms.ts";
import { resolveStatic } from "./static.ts";

const port = Number(process.env.PORT ?? 8080);
const TICK = 1 / 20; // seconds: the game clock, and how often positions go out

async function loadLevel(map: MapId) {
  const file = Bun.file(new URL(`../..${levelUrl(map)}`, import.meta.url));
  return [map, parseLevel((await file.json()) as TiledMap)] as const;
}
const levels = Object.fromEntries(
  await Promise.all((Object.keys(MAPS) as MapId[]).map(loadLevel)),
) as Record<MapId, ReturnType<typeof parseLevel>>;
const rooms = new Rooms(levels);

type Socket = { roomId: string; name: string; playerId: number | null };

const json = (body: unknown, status = 200) => Response.json(body, { status });

const server = Bun.serve({
  port,
  development: process.env.NODE_ENV !== "production",
  routes: {
    "/": lobby,
    "/room/:id": roomPage,
    "/play": play,
    "/health": new Response("ok"),

    "/api/rooms": {
      GET: () => json(rooms.list()),
      POST: async (req) => {
        const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
        const target = TARGETS.find((t) => t === body.target) ?? DEFAULT_TARGET;
        const mode = isMode(body.mode) ? body.mode : DEFAULT_MODE;
        const map = isMapId(body.map) ? body.map : DEFAULT_MAP;
        const name = cleanName(typeof body.name === "string" ? body.name : "");
        const room = rooms.create({
          name: name === "Guest" ? "Guest's room" : name,
          target,
          mode,
          map,
        });
        if (!room) return json({ error: "There are too many rooms open. Try again later." }, 503);
        return json({ id: room.id }, 201);
      },
    },

    // The lobby's live list of rooms, as server-sent events.
    "/api/rooms/events": (req) => {
      let stop = () => {};
      const stream = new ReadableStream<string>({
        start(controller) {
          const send = (data: unknown) => controller.enqueue(`data: ${JSON.stringify(data)}\n\n`);
          const unsubscribe = rooms.subscribe(send);
          // Keep proxies from closing a quiet stream.
          const ping = setInterval(() => controller.enqueue(": ping\n\n"), 20_000);
          stop = () => {
            unsubscribe();
            clearInterval(ping);
          };
          req.signal.addEventListener("abort", () => {
            stop();
            controller.close();
          });
        },
        cancel: () => stop(),
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    },

    "/api/rooms/:id/ws": (req, server) => {
      const room = rooms.get(req.params.id);
      if (!room) return json({ error: "That room has closed." }, 404);
      const name = cleanName(new URL(req.url).searchParams.get("name") ?? "");
      const data: Socket = { roomId: room.id, name, playerId: null };
      if (server.upgrade(req, { data })) return undefined;
      return json({ error: "Expected a WebSocket" }, 400);
    },
  },

  // Everything else is a file from assets/.
  async fetch(req) {
    const path = resolveStatic(new URL(req.url).pathname);
    const file = path ? Bun.file(path) : null;
    if (file && (await file.exists())) return new Response(file);
    return new Response("Not found", { status: 404 });
  },

  websocket: {
    data: {} as Socket,
    open(ws) {
      const send = (msg: ServerMessage) => ws.send(JSON.stringify(msg));
      const room = rooms.get(ws.data.roomId);
      if (!room) {
        send({ t: "error", message: "That room has closed." });
        ws.close();
        return;
      }
      const joined = room.join(ws.data.name, { send });
      if ("error" in joined) {
        send({ t: "error", message: joined.error });
        ws.close();
        return;
      }
      ws.data.playerId = joined.id;
    },
    message(ws, raw) {
      const { playerId, roomId } = ws.data;
      if (playerId === null || typeof raw !== "string" || raw.length > 1000) return;
      const msg = parseClientMessage(raw);
      if (msg) rooms.get(roomId)?.receive(playerId, msg);
    },
    close(ws) {
      const { playerId, roomId } = ws.data;
      if (playerId !== null) rooms.get(roomId)?.leave(playerId);
    },
  },
});

function parseClientMessage(raw: string): ClientMessage | null {
  try {
    const msg = JSON.parse(raw) as Record<string, unknown>;
    switch (msg.t) {
      case "start":
        return { t: "start" };
      case "move":
        if (typeof msg.x !== "number" || typeof msg.y !== "number") return null;
        return {
          t: "move",
          x: msg.x,
          y: msg.y,
          left: msg.left === true,
          dead: msg.dead === true,
          stunned: msg.stunned === true,
        };
      case "grab":
        return typeof msg.id === "number" ? { t: "grab", id: msg.id } : null;
      case "stomp":
        return typeof msg.target === "number" ? { t: "stomp", target: msg.target } : null;
      case "shove":
        return { t: "shove" };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

// The game clock: every room's timers, then where everyone is.
setInterval(() => {
  rooms.tick(TICK);
  for (const room of rooms.all()) {
    if (room.isLive) room.broadcast({ t: "positions", players: room.positions() });
  }
}, TICK * 1000);

console.log(`Cap-pow on http://localhost:${server.port}`);
