// Turns a map drawn as text into a Tiled map, in the castle's style. Run it with the map's name:
//
//   bun scripts/build-level.ts courtyard
//
// It reads assets/levels/text/<name>.txt and writes assets/levels/<name>.tmj, which the game
// loads and Tiled can open. A text map starts with settings, then a line of ---, then the map:
//
//   #  wall or floor          -  thin ledge (the top half of a tile)
//   /  slope up to the right  \  slope up to the left
//   ~  lava, on the floor     S  a start point, standing in this cell
//   F  a flag spot            P  a power-up spot
//   a–z  doors: the two cells with the same letter lead to each other
//
// Anything else is open space. Every row must be the same width.

const TILE = 21;
const TOP = 304; // a solid tile with nothing above it
const FILL = 333; // a solid tile under another
const SLOPE_UP_RIGHT = 307;
const SLOPE_UP_LEFT = 308;
const LEDGE = 339;
const LAVA = 14;
const DOOR = 138;

const name = process.argv[2];
if (!name) throw new Error("Usage: bun scripts/build-level.ts <name>");
const root = new URL("../assets/levels/", import.meta.url);
const text = await Bun.file(new URL(`text/${name}.txt`, root)).text();
const [head = "", body = ""] = text.split(/^---$/m);

const settings = Object.fromEntries(
  head
    .split("\n")
    .map((line) => line.split(":").map((s) => s.trim()))
    .filter(([k, v]) => k && v),
);
const rows = body.split("\n").filter((row) => row.length > 0);
const width = rows[0]?.length ?? 0;
const height = rows.length;
for (const [i, row] of rows.entries()) {
  if (row.length !== width) throw new Error(`Row ${i} is ${row.length} wide, not ${width}`);
}

// The castle's tileset, with the collision shapes of its tiles.
const castle = await Bun.file(new URL("castle.tmj", root)).json();
const tileset = castle.tilesets[0];

const at = (col: number, row: number) => rows[row]?.[col] ?? "#";
const isSolid = (c: string) => "#/\\".includes(c);
const solid: number[] = [];
const lava: number[] = [];
const doors: Record<string, { x: number; y: number }[]> = {};
const positions: { type: string; x: number; y: number }[] = [];

for (let row = 0; row < height; row++) {
  for (let col = 0; col < width; col++) {
    const c = at(col, row);
    const centre = { x: (col + 0.5) * TILE, y: (row + 0.5) * TILE };
    let tile = 0;
    if (c === "#") tile = isSolid(at(col, row - 1)) ? FILL : TOP;
    else if (c === "/") tile = SLOPE_UP_RIGHT;
    else if (c === "\\") tile = SLOPE_UP_LEFT;
    else if (c === "-") tile = LEDGE;
    solid.push(tile);
    lava.push(c === "~" ? LAVA : 0);
    if (c === "S") positions.push({ type: "spawn", ...centre });
    else if (c === "F") positions.push({ type: "flag", ...centre });
    else if (c === "P") positions.push({ type: "powerup", ...centre });
    else if (/[a-z]/.test(c)) {
      doors[c] = [...(doors[c] ?? []), { x: col * TILE, y: (row + 1) * TILE }];
    }
  }
}

let nextId = 1;
const doorObjects = Object.entries(doors).flatMap(([letter, pair]) => {
  if (pair.length !== 2) throw new Error(`Door ${letter} needs exactly two cells`);
  return pair.map((p, i) => ({
    id: nextId++,
    gid: DOOR,
    name: "",
    type: "",
    x: p.x,
    y: p.y,
    width: TILE,
    height: TILE,
    rotation: 0,
    visible: true,
    properties: [
      { name: "id", type: "string", value: `door-${letter}${i}` },
      { name: "link", type: "string", value: `door-${letter}${1 - i}` },
    ],
  }));
});
const positionObjects = positions.map((p) => ({
  id: nextId++,
  name: p.type,
  type: p.type,
  x: p.x,
  y: p.y,
  width: 0,
  height: 0,
  rotation: 0,
  visible: true,
  point: true,
}));

const parallax = Number(settings.parallax ?? 0.5);
const map = {
  type: "map",
  version: "1.10",
  tiledversion: "1.10.2",
  orientation: "orthogonal",
  renderorder: "right-down",
  infinite: false,
  width,
  height,
  tilewidth: TILE,
  tileheight: TILE,
  nextlayerid: 6,
  nextobjectid: nextId,
  tilesets: [tileset],
  layers: [
    {
      id: 1,
      type: "imagelayer",
      name: "background",
      image: `../images/${settings.background ?? "castle-background.jpg"}`,
      imagewidth: Number(settings.backgroundWidth ?? 640),
      imageheight: Number(settings.backgroundHeight ?? 480),
      visible: true,
      opacity: 1,
      x: 0,
      y: 0,
      properties: [
        { name: "speedX", type: "float", value: parallax },
        { name: "speedY", type: "float", value: parallax },
      ],
    },
    tileLayer(2, "Collision Layer", solid, [{ name: "collision", type: "bool", value: true }]),
    tileLayer(3, "Kill Layer", lava, [
      { name: "Class", type: "string", value: "KillLayer" },
      { name: "collision", type: "bool", value: true },
      { name: "sensor", type: "bool", value: true },
    ]),
    objectLayer(4, "Doors", doorObjects),
    objectLayer(5, "Positions", positionObjects),
  ],
};

function tileLayer(id: number, name: string, data: number[], properties: unknown[]) {
  return {
    id,
    type: "tilelayer",
    name,
    width,
    height,
    x: 0,
    y: 0,
    opacity: 1,
    visible: true,
    data,
    properties,
  };
}

function objectLayer(id: number, name: string, objects: unknown[]) {
  return {
    id,
    type: "objectgroup",
    name,
    draworder: "topdown",
    x: 0,
    y: 0,
    opacity: 1,
    visible: true,
    objects,
  };
}

// Laid out like the other levels: one row of tiles per line.
const json = JSON.stringify(map, null, 1).replace(/"data": \[([\d,\s]*)\]/g, (_, cells: string) => {
  const numbers = cells.split(",").map((n) => n.trim());
  const lines = [];
  for (let i = 0; i < numbers.length; i += width)
    lines.push(`  ${numbers.slice(i, i + width).join(",")}`);
  return `"data": [\n${lines.join(",\n")}\n   ]`;
});
await Bun.write(new URL(`${name}.tmj`, root), `${json}\n`);
console.log(
  `Wrote assets/levels/${name}.tmj: ${width}×${height}, ${positions.length} positions, ${doorObjects.length} doors`,
);
