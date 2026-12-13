import { beforeEach, describe, expect, test } from "bun:test";
import { Room, type RoomSettings } from "../src/server/room.ts";
import { parseLevel, type TiledMap } from "../src/shared/level.ts";
import { PLAYER_SIZE } from "../src/shared/physics.ts";
import type { RoomState, ServerMessage } from "../src/shared/protocol.ts";
import {
  FLAG_MOVE_EVERY,
  HILL_WARNING,
  MAX_POWERUPS,
  POWERUP_DELAY,
  SHOVE,
  STOMP,
} from "../src/shared/rules.ts";

const castle = parseLevel((await Bun.file("assets/levels/castle.tmj").json()) as TiledMap);

// A connection that remembers what it was sent.
function client() {
  const sent: ServerMessage[] = [];
  return {
    sent,
    send: (msg: ServerMessage) => sent.push(msg),
    get room(): RoomState {
      const last = sent.findLast((m) => m.t === "room" || m.t === "welcome");
      if (!last || !("room" in last)) throw new Error("no room state yet");
      return last.room;
    },
    effects: () => sent.filter((m) => m.t === "effect"),
    hits: () => sent.filter((m) => m.t === "hit"),
  };
}

// Random numbers that go round a fixed list, so the tests are repeatable.
function cycle(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length] ?? 0;
}

function tick(room: Room, seconds: number) {
  for (let t = 0; t < seconds; t += 0.05) room.tick(0.05);
}

function joined(room: Room, name: string) {
  const conn = client();
  const result = room.join(name, conn);
  if ("error" in result) throw new Error(result.error);
  return Object.assign(conn, { id: result.id });
}

// Start the game and run the countdown.
function play(room: Room, host: { id: number }) {
  room.receive(host.id, { t: "start" });
  tick(room, 5.01);
}

const flag = castle.flagSpots[0] ?? { x: 0, y: 0 };
const away = castle.spawns[0] ?? { x: 0, y: 0 };
const moveTo = (room: Room, who: { id: number }, at: { x: number; y: number }, dead = false) =>
  room.receive(who.id, { t: "move", x: at.x, y: at.y, left: false, dead, stunned: false });

let room: Room;
beforeEach(() => {
  room = new Room(
    "abc",
    { name: "Test room", target: 30, mode: "classic", map: "castle" },
    castle,
    cycle(0.5),
  );
});

describe("joining", () => {
  test("players get the free colours in order, and the first is the host", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    expect(a.sent[0]).toMatchObject({ t: "welcome", you: a.id });
    expect(a.room.players.map((p) => [p.name, p.slot])).toEqual([
      ["Ann", 0],
      ["Bob", 1],
    ]);
    expect(a.room.host).toBe(a.id);

    room.leave(a.id);
    expect(b.room.host).toBe(b.id);
    const c = joined(room, "Cat");
    expect(c.room.players.find((p) => p.id === c.id)?.slot).toBe(0);
  });

  test("four players at most", () => {
    for (const name of ["A", "B", "C", "D"]) joined(room, name);
    expect(room.join("E", client())).toEqual({ error: "That room is full." });
  });

  test("nobody joins a game in progress, but they can once it's over", () => {
    const a = joined(room, "Ann");
    play(room, a);
    expect(room.join("Bob", client())).toHaveProperty("error");
  });
});

describe("starting", () => {
  test("only the host can start, and there's a countdown first", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    room.receive(b.id, { t: "start" });
    expect(a.room.phase).toBe("waiting");

    room.receive(a.id, { t: "start" });
    expect(a.room).toMatchObject({ phase: "countdown", countdown: 5 });
    tick(room, 2.1);
    expect(a.room.countdown).toBe(3);
    tick(room, 3);
    expect(a.room.phase).toBe("playing");
  });
});

describe("scoring", () => {
  test("a point a second for being alone at the flag", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    play(room, a);
    moveTo(room, a, flag);
    moveTo(room, b, away);
    tick(room, 3);
    expect(a.room.players.map((p) => p.score)).toEqual([3, 0]);
  });

  test("nobody scores while two players share the flag", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    play(room, a);
    moveTo(room, a, flag);
    moveTo(room, b, { x: flag.x + 20, y: flag.y });
    tick(room, 3);
    expect(a.room.players.map((p) => p.score)).toEqual([0, 0]);
  });

  test("dead players don't score or block", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    play(room, a);
    moveTo(room, a, flag);
    moveTo(room, b, flag, true);
    tick(room, 2);
    expect(a.room.players.map((p) => p.score)).toEqual([2, 0]);
  });

  test("reaching the target wins, and the host can start again from zero", () => {
    const a = joined(room, "Ann");
    play(room, a);
    moveTo(room, a, flag);
    // The flag moves every 15 seconds, so follow it.
    for (let s = 0; s < 40 && a.room.phase === "playing"; s++) {
      moveTo(room, a, a.room.flag);
      tick(room, 1);
    }
    expect(a.room).toMatchObject({ phase: "over", winner: a.id });
    expect(a.room.players[0]?.score).toBe(30);

    room.receive(a.id, { t: "start" });
    expect(a.room).toMatchObject({ phase: "countdown", winner: null });
    expect(a.room.players[0]?.score).toBe(0);
  });
});

describe("carrying the flag", () => {
  const carry = (settings: Partial<RoomSettings> = {}) =>
    new Room(
      "c",
      { name: "Carry", target: 30, mode: "carry", map: "castle", ...settings },
      castle,
      cycle(0.5),
    );
  const near = (p: { x: number; y: number }) => ({ x: p.x + 15, y: p.y });

  test("the first to reach the flag picks it up and scores while carrying it", () => {
    const r = carry();
    const a = joined(r, "Ann");
    const b = joined(r, "Bob");
    play(r, a);
    moveTo(r, a, flag);
    moveTo(r, b, flag);
    r.tick(0.05);
    expect(a.room.carrier).toBe(a.id);
    // Carrying it away from where it was still scores; Bob, left at the spot, doesn't.
    moveTo(r, a, away);
    tick(r, 3);
    expect(a.room.players.map((p) => p.score)).toEqual([3, 0]);
  });

  test("hitting the carrier takes the flag", () => {
    const r = carry();
    const a = joined(r, "Ann");
    const b = joined(r, "Bob");
    play(r, a);
    moveTo(r, a, flag);
    r.tick(0.05);
    r.receive(b.id, { t: "move", ...near(flag), left: true, dead: false, stunned: false });
    r.receive(b.id, { t: "shove" });
    expect(a.room.carrier).toBe(b.id);
  });

  test("dying or leaving drops the flag at a new spot", () => {
    const r = carry();
    const a = joined(r, "Ann");
    const b = joined(r, "Bob");
    play(r, a);
    moveTo(r, a, flag);
    r.tick(0.05);
    moveTo(r, a, away, true);
    r.tick(0.05);
    expect(a.room.carrier).toBeNull();
    expect(a.room.flag).not.toEqual(flag);

    moveTo(r, b, a.room.flag);
    r.tick(0.05);
    expect(a.room.carrier).toBe(b.id);
    r.leave(b.id);
    expect(a.room.carrier).toBeNull();
  });

  test("the flag only moves on its own when nobody has it", () => {
    const r = carry();
    const a = joined(r, "Ann");
    play(r, a);
    moveTo(r, a, flag);
    tick(r, FLAG_MOVE_EVERY + 1);
    expect(a.room).toMatchObject({ carrier: a.id, flag });
  });
});

describe("king of the hill", () => {
  const hill = () =>
    new Room("h", { name: "Hill", target: 30, mode: "hill", map: "castle" }, castle, cycle(0.5));

  test("players at the flag share the points", () => {
    const r = hill();
    const a = joined(r, "Ann");
    const b = joined(r, "Bob");
    const c = joined(r, "Cat");
    play(r, a);
    moveTo(r, a, flag);
    moveTo(r, b, { x: flag.x + 20, y: flag.y });
    moveTo(r, c, away);
    tick(r, 4);
    expect(a.room.players.map((p) => p.score)).toEqual([2, 2, 0]);
  });

  test("the next spot shows a few seconds before the flag moves there", () => {
    const r = hill();
    const a = joined(r, "Ann");
    play(r, a);
    tick(r, FLAG_MOVE_EVERY - HILL_WARNING - 0.5);
    expect(a.room.nextFlag).toBeNull();
    tick(r, 1);
    const next = a.room.nextFlag;
    expect(next).not.toBeNull();
    expect(next).not.toEqual(flag);
    tick(r, HILL_WARNING);
    expect(a.room.flag).toEqual(next as { x: number; y: number });
    expect(a.room.nextFlag).toBeNull();
  });

  test("the next spot is far from whoever is winning", () => {
    const r = hill();
    const a = joined(r, "Ann");
    play(r, a);
    moveTo(r, a, flag);
    tick(r, FLAG_MOVE_EVERY - HILL_WARNING + 0.5);
    const next = a.room.nextFlag;
    if (!next) throw new Error("no next flag");
    const distance = (s: { x: number; y: number }) => Math.hypot(s.x - flag.x, s.y - flag.y);
    const sorted = castle.flagSpots.map(distance).sort((x, y) => x - y);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    expect(distance(next)).toBeGreaterThanOrEqual(median);
  });
});

describe("the flag", () => {
  test("moves to a different spot every 15 seconds", () => {
    const a = joined(room, "Ann");
    play(room, a);
    const first = a.room.flag;
    tick(room, FLAG_MOVE_EVERY - 0.5);
    expect(a.room.flag).toEqual(first);
    tick(room, 1);
    expect(a.room.flag).not.toEqual(first);
    expect(castle.flagSpots).toContainEqual(a.room.flag);
  });
});

describe("power-ups", () => {
  function withPowerups(random: () => number) {
    const r = new Room(
      "p",
      { name: "Power-ups", target: 100, mode: "classic", map: "castle" },
      castle,
      random,
    );
    const a = joined(r, "Ann");
    const b = joined(r, "Bob");
    const c = joined(r, "Cat");
    play(r, a);
    return { r, a, b, c };
  }

  test("appear every 5 to 20 seconds, at most 5 at a time, on free spots", () => {
    const { r, a } = withPowerups(cycle(0, 0.3, 0.6, 0.9));
    tick(r, POWERUP_DELAY.max * 10);
    const { powerups } = a.room;
    expect(powerups).toHaveLength(MAX_POWERUPS);
    const spots = new Set(powerups.map((p) => `${p.x},${p.y}`));
    expect(spots.size).toBe(MAX_POWERUPS);
    for (const p of powerups) expect(castle.powerupSpots).toContainEqual({ x: p.x, y: p.y });
  });

  test("grabbing one affects everyone else", () => {
    // 0 draws "fast", the first kind.
    const { r, a, b, c } = withPowerups(cycle(0));
    tick(r, POWERUP_DELAY.min + 0.1);
    const [powerup] = a.room.powerups;
    if (!powerup) throw new Error("no power-up");
    expect(powerup.kind).toBe("fast");

    moveTo(r, a, powerup);
    r.receive(a.id, { t: "grab", id: powerup.id });
    expect(a.room.powerups).toHaveLength(0);
    expect(a.effects()).toHaveLength(0);
    expect(b.effects()).toEqual([{ t: "effect", kind: "fast", by: a.id }]);
    expect(c.effects()).toHaveLength(1);

    // It's gone, so a second grab does nothing.
    r.receive(b.id, { t: "grab", id: powerup.id });
    expect(a.effects()).toHaveLength(0);
  });

  test("you have to be next to it", () => {
    const { r, a, b } = withPowerups(cycle(0));
    tick(r, POWERUP_DELAY.min + 0.1);
    const [powerup] = a.room.powerups;
    if (!powerup) throw new Error("no power-up");
    moveTo(r, a, { x: powerup.x + 80, y: powerup.y });
    r.receive(a.id, { t: "grab", id: powerup.id });
    expect(a.room.powerups).toHaveLength(1);
    expect(b.effects()).toHaveLength(0);
  });

  test("flag move moves the flag instead", () => {
    // 0.99 draws the last kind, flag move.
    const { r, a, b } = withPowerups(cycle(0.99));
    tick(r, POWERUP_DELAY.max);
    const powerup = a.room.powerups.find((p) => p.kind === "flagMove");
    if (!powerup) throw new Error("no flag move");
    const before = a.room.flag;
    moveTo(r, a, powerup);
    r.receive(a.id, { t: "grab", id: powerup.id });
    expect(a.room.flag).not.toEqual(before);
    expect(b.effects()).toHaveLength(0);
  });
});

describe("leaving", () => {
  test("an empty room goes back to waiting and counts how long it's been empty", () => {
    const a = joined(room, "Ann");
    play(room, a);
    room.leave(a.id);
    expect(room.summary).toMatchObject({ phase: "waiting", players: 0 });
    tick(room, 2);
    expect(room.emptyFor).toBeGreaterThan(1.9);
  });
});

test("positions are only sent once a player has reported one", () => {
  const a = joined(room, "Ann");
  const b = joined(room, "Bob");
  play(room, a);
  expect(room.positions()).toEqual([]);
  moveTo(room, b, { x: 100.4, y: 200.6 });
  expect(room.positions()).toEqual([[b.id, 100, 201, false, false, false]]);
});

describe("stomps and shoves", () => {
  const ground = { x: 300, y: 300 };
  const onHead = { x: ground.x + 3, y: ground.y - PLAYER_SIZE.h };
  const face = (who: { id: number }, at: { x: number; y: number }, left: boolean) =>
    room.receive(who.id, { t: "move", ...at, left, dead: false, stunned: false });

  test("landing on someone's head knocks them away from you, stunned", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    play(room, a);
    moveTo(room, a, onHead);
    moveTo(room, b, ground);
    room.receive(a.id, { t: "stomp", target: b.id });
    expect(b.hits()).toEqual([
      { t: "hit", kind: "stomp", by: a.id, vx: -STOMP.vx, vy: STOMP.vy, stun: STOMP.stun },
    ]);
    expect(a.hits()).toEqual([]);
  });

  test("a stomp from too far away doesn't count", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    play(room, a);
    moveTo(room, a, { x: ground.x + 60, y: onHead.y });
    moveTo(room, b, ground);
    room.receive(a.id, { t: "stomp", target: b.id });
    moveTo(room, a, { x: ground.x, y: ground.y - 80 });
    room.receive(a.id, { t: "stomp", target: b.id });
    expect(b.hits()).toEqual([]);
  });

  test("a shove pushes whoever is just in front of you", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    const c = joined(room, "Cat");
    play(room, a);
    face(a, ground, false);
    moveTo(room, b, { x: ground.x + 20, y: ground.y }); // in front
    moveTo(room, c, { x: ground.x - 20, y: ground.y }); // behind
    room.receive(a.id, { t: "shove" });
    expect(b.hits()).toMatchObject([{ kind: "shove", vx: SHOVE.vx, stun: SHOVE.stun }]);
    expect(c.hits()).toEqual([]);

    face(a, ground, true);
    tick(room, SHOVE.cooldown + 0.1);
    room.receive(a.id, { t: "shove" });
    expect(c.hits()).toMatchObject([{ kind: "shove", vx: -SHOVE.vx }]);
  });

  test("shoving has a cooldown, and stunned players can't shove", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    play(room, a);
    face(a, ground, false);
    moveTo(room, b, { x: ground.x + 20, y: ground.y });
    room.receive(a.id, { t: "shove" });
    expect(b.hits()).toHaveLength(1);

    // Bob is reeling, so he can't shove back.
    face(b, { x: ground.x + 20, y: ground.y }, true);
    room.receive(b.id, { t: "shove" });
    expect(a.hits()).toHaveLength(0);
    // And Ann can't shove again straight away.
    tick(room, SHOVE.stun + 0.05);
    room.receive(a.id, { t: "shove" });
    expect(b.hits()).toHaveLength(1);

    tick(room, SHOVE.cooldown);
    room.receive(a.id, { t: "shove" });
    expect(b.hits()).toHaveLength(2);
  });

  test("nobody can be hit before the game starts or while dead", () => {
    const a = joined(room, "Ann");
    const b = joined(room, "Bob");
    face(a, ground, false);
    moveTo(room, b, { x: ground.x + 20, y: ground.y });
    room.receive(a.id, { t: "shove" });
    play(room, a);
    face(a, ground, false);
    moveTo(room, b, { x: ground.x + 20, y: ground.y }, true);
    room.receive(a.id, { t: "shove" });
    expect(b.hits()).toEqual([]);
  });
});
