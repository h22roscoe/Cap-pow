// All the open rooms. Rooms live in memory, so the server runs as one machine.

import type { Level } from "../shared/level.ts";
import type { RoomSummary } from "../shared/protocol.ts";
import type { MapId } from "../shared/rules.ts";
import { Room, type RoomSettings } from "./room.ts";

// Rooms close after being empty this long, in seconds.
const CLOSE_EMPTY_AFTER = 30;
const MAX_ROOMS = 100;

export class Rooms {
  private rooms = new Map<string, Room>();
  private listeners = new Set<(rooms: RoomSummary[]) => void>();

  constructor(
    private readonly levels: Record<MapId, Level>,
    private readonly random: () => number = Math.random,
  ) {}

  create(settings: RoomSettings): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    let id = newId();
    while (this.rooms.has(id)) id = newId();
    const level = this.levels[settings.map];
    const room = new Room(id, settings, level, this.random, () => this.changed());
    this.rooms.set(id, room);
    this.changed();
    return room;
  }

  get(id: string) {
    return this.rooms.get(id);
  }

  // Newest first.
  list(): RoomSummary[] {
    return [...this.rooms.values()].reverse().map((r) => r.summary);
  }

  all() {
    return this.rooms.values();
  }

  // Call fn with the room list now and whenever it changes. Returns a function to stop.
  subscribe(fn: (rooms: RoomSummary[]) => void) {
    this.listeners.add(fn);
    fn(this.list());
    return () => this.listeners.delete(fn);
  }

  tick(dt: number) {
    for (const [id, room] of this.rooms) {
      room.tick(dt);
      if (room.emptyFor > CLOSE_EMPTY_AFTER) {
        this.rooms.delete(id);
        this.changed();
      }
    }
  }

  private changed() {
    const list = this.list();
    for (const fn of this.listeners) fn(list);
  }
}

// Short, easy to read out, and without letters that look alike.
function newId() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  let id = "";
  for (let i = 0; i < 6; i++) id += alphabet[Math.floor(Math.random() * alphabet.length)];
  return id;
}
