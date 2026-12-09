// Reads a level saved by Tiled (JSON map format) into what the game needs.

export type Point = { x: number; y: number };

// A convex polygon in tile units: (0, 0) is the tile's top left, (1, 1) its bottom right.
export type Shape = readonly Point[];

export const FULL_TILE: Shape = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export type TileLayer = { kind: "tiles"; name: string; tiles: number[] };
export type ImageLayer = {
  kind: "image";
  name: string;
  image: string;
  width: number;
  height: number;
  parallax: Point;
};

export type Door = Point & { id: string; link: string };

export type Level = {
  width: number; // in tiles
  height: number;
  tileSize: number;
  tileset: { image: string; columns: number; spacing: number; margin: number };
  // Drawn in order. Tile numbers are 0 for empty, otherwise 1 + the tile's index in the tileset.
  layers: (TileLayer | ImageLayer)[];
  // One entry per cell, row by row: the cell's collision shape, or null if it's open.
  solid: (Shape | null)[];
  lava: (Shape | null)[];
  doors: Door[];
  spawns: Point[];
  flagSpots: Point[];
  powerupSpots: Point[];
};

// The parts of Tiled's JSON map format that the levels use.
type TiledProperty = { name: string; type: string; value: string | number | boolean };
type TiledObject = {
  name: string;
  type: string;
  gid?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  properties?: TiledProperty[];
};
type TiledLayer =
  | { type: "tilelayer"; name: string; data: number[]; properties?: TiledProperty[] }
  | {
      type: "imagelayer";
      name: string;
      image: string;
      imagewidth: number;
      imageheight: number;
      visible: boolean;
      properties?: TiledProperty[];
    }
  | { type: "objectgroup"; name: string; objects: TiledObject[] };
export type TiledMap = {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  tilesets: {
    firstgid: number;
    image: string;
    columns: number;
    spacing: number;
    margin: number;
    tiles?: { id: number; properties?: TiledProperty[] }[];
  }[];
  layers: TiledLayer[];
};

function prop(props: TiledProperty[] | undefined, name: string) {
  return props?.find((p) => p.name === name)?.value;
}

// Tiled stores a tile's shape as "x,y x,y ..." in tile units.
function parseShape(points: string): Shape {
  return points
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [x, y] = pair.split(",").filter(Boolean).map(Number);
      if (x === undefined || y === undefined || Number.isNaN(x) || Number.isNaN(y)) {
        throw new Error(`Bad tile shape: ${points}`);
      }
      return { x, y };
    });
}

// Image paths in the map are relative to the map file; the game serves them from /assets/images.
function imagePath(path: string) {
  return `/assets/images/${path.split("/").at(-1)}`;
}

export function parseLevel(map: TiledMap): Level {
  if (map.tilewidth !== map.tileheight) throw new Error("Tiles must be square");
  const [tileset, ...others] = map.tilesets;
  if (!tileset || others.length > 0) throw new Error("A level needs exactly one tileset");
  if (tileset.firstgid !== 1) throw new Error("The tileset must start at 1");

  const shapes = new Map<number, Shape>();
  for (const tile of tileset.tiles ?? []) {
    const points = prop(tile.properties, "points");
    if (typeof points === "string" && points.trim()) shapes.set(tile.id + 1, parseShape(points));
  }

  const cells = map.width * map.height;
  const solid: (Shape | null)[] = new Array(cells).fill(null);
  const lava: (Shape | null)[] = new Array(cells).fill(null);
  const level: Level = {
    width: map.width,
    height: map.height,
    tileSize: map.tilewidth,
    tileset: {
      image: imagePath(tileset.image),
      columns: tileset.columns,
      spacing: tileset.spacing,
      margin: tileset.margin,
    },
    layers: [],
    solid,
    lava,
    doors: [],
    spawns: [],
    flagSpots: [],
    powerupSpots: [],
  };

  for (const layer of map.layers) {
    if (layer.type === "tilelayer") {
      if (layer.data.length !== cells) throw new Error(`Layer ${layer.name} is the wrong size`);
      level.layers.push({ kind: "tiles", name: layer.name, tiles: layer.data });
      if (!prop(layer.properties, "collision")) continue;
      const target = prop(layer.properties, "Class") === "KillLayer" ? lava : solid;
      layer.data.forEach((tile, i) => {
        if (tile > 0) target[i] = shapes.get(tile) ?? FULL_TILE;
      });
    } else if (layer.type === "imagelayer") {
      if (!layer.visible) continue;
      level.layers.push({
        kind: "image",
        name: layer.name,
        image: imagePath(layer.image),
        width: layer.imagewidth,
        height: layer.imageheight,
        parallax: {
          x: Number(prop(layer.properties, "speedX") ?? 1),
          y: Number(prop(layer.properties, "speedY") ?? 1),
        },
      });
    } else {
      for (const obj of layer.objects) addObject(level, obj);
    }
  }

  const ids = new Set(level.doors.map((d) => d.id));
  for (const door of level.doors) {
    if (!ids.has(door.link)) throw new Error(`Door ${door.id} links to missing ${door.link}`);
  }
  return level;
}

function addObject(level: Level, obj: TiledObject) {
  if (obj.gid !== undefined) {
    // Tile objects: Tiled puts their origin at the bottom left. Doors are the only kind.
    const id = prop(obj.properties, "id");
    const link = prop(obj.properties, "link");
    if (typeof id !== "string" || typeof link !== "string") {
      throw new Error(`Tile object at ${obj.x},${obj.y} needs id and link`);
    }
    level.doors.push({ id, link, x: obj.x + obj.width / 2, y: obj.y - obj.height / 2 });
    return;
  }
  const point = { x: obj.x, y: obj.y };
  if (obj.type === "spawn") level.spawns.push(point);
  else if (obj.type === "flag") level.flagSpots.push(point);
  else if (obj.type === "powerup") level.powerupSpots.push(point);
  else throw new Error(`Unknown object type "${obj.type}" (${obj.name})`);
}

// The collision shape at a cell, or null outside the level or in open space.
export function shapeAt(cells: (Shape | null)[], level: Level, col: number, row: number) {
  if (col < 0 || row < 0 || col >= level.width || row >= level.height) return null;
  return cells[row * level.width + col] ?? null;
}
