import { describe, expect, test } from "bun:test";
import { explore, reachable } from "../scripts/reach.ts";
import { parseLevel, type TiledMap } from "../src/shared/level.ts";
import { MAPS, type MapId } from "../src/shared/rules.ts";

const levels = await Promise.all(
  (Object.keys(MAPS) as MapId[]).map(async (id) => ({
    id,
    level: parseLevel((await Bun.file(`assets/levels/${id}.tmj`).json()) as TiledMap),
  })),
);

for (const { id, level } of levels) {
  describe(`the ${id} map`, () => {
    const reach = explore(level);
    const stand = (p: { x: number; y: number }) => reach.standAt(p);

    test("has a start point for each player, flag spots and power-up spots", () => {
      expect(level.spawns.length).toBeGreaterThanOrEqual(4);
      expect(level.flagSpots.length).toBeGreaterThanOrEqual(4);
      expect(level.powerupSpots.length).toBeGreaterThanOrEqual(4);
    });

    test("every start point, flag spot and power-up spot is somewhere you can stand", () => {
      for (const p of [...level.spawns, ...level.flagSpots, ...level.powerupSpots]) {
        expect(stand(p)).not.toBeNull();
      }
    });

    test("you can get from anywhere you can stand to every flag spot and power-up", () => {
      const goals = [...level.flagSpots, ...level.powerupSpots].map(stand);
      for (const from of reach.moves.keys()) {
        const seen = reachable(reach, from);
        const missing = goals.filter((g) => g && !seen.has(g));
        expect({ from, missing }).toEqual({ from, missing: [] });
      }
    });
  });
}
