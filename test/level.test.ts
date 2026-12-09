import { describe, expect, test } from "bun:test";
import { FULL_TILE, parseLevel, shapeAt, type TiledMap } from "../src/shared/level.ts";

const castle = parseLevel((await Bun.file("assets/levels/castle.tmj").json()) as TiledMap);

describe("the castle level", () => {
  test("has the 2016 positions", () => {
    expect(castle.spawns).toHaveLength(4);
    expect(castle.flagSpots).toHaveLength(9);
    expect(castle.powerupSpots).toHaveLength(8);
    expect(castle.spawns[0]).toEqual({ x: 231, y: 84 });
    expect(castle.flagSpots[0]).toEqual({ x: 698, y: 552 });
  });

  test("has three pairs of linked doors, centred on their tiles", () => {
    expect(castle.doors).toHaveLength(6);
    for (const door of castle.doors) {
      const other = castle.doors.find((d) => d.id === door.link);
      expect(other?.link).toBe(door.id);
    }
    expect(castle.doors.find((d) => d.id === "door-1")).toMatchObject({ x: 1228.5, y: 220.5 });
  });

  test("collides with the walls, edges and slopes", () => {
    const solid = castle.solid.filter(Boolean);
    expect(solid.length).toBeGreaterThan(1221);
    expect(solid.some((s) => s !== FULL_TILE)).toBe(true);
    expect(castle.lava.filter(Boolean)).toHaveLength(12);
    // Every cell around the outside is solid, so nobody can leave.
    for (let col = 0; col < castle.width; col++) {
      expect(shapeAt(castle.solid, castle, col, castle.height - 1)).not.toBeNull();
    }
  });

  test("draws the background picture behind the tiles", () => {
    expect(castle.layers.map((l) => l.kind)).toEqual([
      "tiles",
      "image",
      "tiles",
      "tiles",
      "tiles",
      "tiles",
    ]);
    expect(castle.layers[1]).toMatchObject({ image: "/assets/images/castle-background.jpg" });
    expect(castle.tileset.image).toBe("/assets/images/tiles.png");
  });

  test("spawns, flags and power-ups are in open space", () => {
    for (const p of [...castle.spawns, ...castle.flagSpots, ...castle.powerupSpots]) {
      const col = Math.floor(p.x / castle.tileSize);
      const row = Math.floor(p.y / castle.tileSize);
      expect(shapeAt(castle.solid, castle, col, row)).toBeNull();
    }
  });
});

test("rejects a door that links nowhere", () => {
  const map: TiledMap = {
    width: 1,
    height: 1,
    tilewidth: 21,
    tileheight: 21,
    tilesets: [{ firstgid: 1, image: "tiles.png", columns: 1, spacing: 0, margin: 0 }],
    layers: [
      {
        type: "objectgroup",
        name: "doors",
        objects: [
          {
            name: "",
            type: "",
            gid: 1,
            x: 0,
            y: 21,
            width: 21,
            height: 21,
            properties: [
              { name: "id", type: "string", value: "a" },
              { name: "link", type: "string", value: "b" },
            ],
          },
        ],
      },
    ],
  };
  expect(() => parseLevel(map)).toThrow("links to missing b");
});
