// Draws the level and fits it to the window, following one player when the window is too small.

import type { Level, Point } from "../shared/level.ts";
import { loadImage } from "./sprites.ts";

export class View {
  readonly ctx: CanvasRenderingContext2D;
  private tiles: HTMLCanvasElement[] = []; // each tile layer, drawn once
  private backgrounds = new Map<string, HTMLImageElement>();
  private zoom = 1;
  camera: Point = { x: 0, y: 0 };

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly level: Level,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D canvas");
    this.ctx = ctx;
  }

  static async create(canvas: HTMLCanvasElement, level: Level) {
    const view = new View(canvas, level);
    const tileset = await loadImage(level.tileset.image);
    for (const layer of level.layers) {
      if (layer.kind === "tiles") view.tiles.push(view.drawTileLayer(tileset, layer.tiles));
      else view.backgrounds.set(layer.image, await loadImage(layer.image));
    }
    view.resize();
    window.addEventListener("resize", () => view.resize());
    return view;
  }

  get worldWidth() {
    return this.level.width * this.level.tileSize;
  }

  get worldHeight() {
    return this.level.height * this.level.tileSize;
  }

  resize() {
    const ratio = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    // Show the whole level if it fits, otherwise follow the player at full size.
    this.zoom = Math.max(1, Math.min(w / this.worldWidth, h / this.worldHeight)) * ratio;
  }

  // Centre the camera on a point, without showing anything past the edge of the level.
  follow(target: Point) {
    const viewW = this.canvas.width / this.zoom;
    const viewH = this.canvas.height / this.zoom;
    const clamp = (v: number, view: number, world: number) =>
      view >= world ? (world - view) / 2 : Math.min(Math.max(v - view / 2, 0), world - view);
    this.camera = {
      x: clamp(target.x, viewW, this.worldWidth),
      y: clamp(target.y, viewH, this.worldHeight),
    };
  }

  // Start a frame: clear, then set up so the caller draws in level coordinates.
  begin() {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(
      this.zoom,
      0,
      0,
      this.zoom,
      -this.camera.x * this.zoom,
      -this.camera.y * this.zoom,
    );
  }

  drawLevel() {
    const { ctx } = this;
    let tileLayer = 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, this.worldWidth, this.worldHeight);
    ctx.clip();
    for (const layer of this.level.layers) {
      if (layer.kind === "tiles") {
        const canvas = this.tiles[tileLayer++];
        if (canvas) ctx.drawImage(canvas, 0, 0);
      } else {
        const image = this.backgrounds.get(layer.image);
        if (image) this.drawBackground(image, layer.parallax);
      }
    }
    ctx.restore();
  }

  // A repeating picture that scrolls slower than the level, for depth.
  private drawBackground(image: HTMLImageElement, parallax: Point) {
    const { ctx } = this;
    const offX = this.camera.x * (1 - parallax.x);
    const offY = this.camera.y * (1 - parallax.y);
    const startX = offX - Math.ceil(offX / image.width) * image.width;
    const startY = offY - Math.ceil(offY / image.height) * image.height;
    for (let y = startY; y < this.worldHeight; y += image.height) {
      for (let x = startX; x < this.worldWidth; x += image.width) ctx.drawImage(image, x, y);
    }
  }

  private drawTileLayer(tileset: HTMLImageElement, tiles: number[]) {
    const { level } = this;
    const { columns, spacing, margin } = level.tileset;
    const size = level.tileSize;
    const canvas = document.createElement("canvas");
    canvas.width = this.worldWidth;
    canvas.height = this.worldHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D canvas");
    tiles.forEach((tile, i) => {
      if (tile === 0) return;
      const index = tile - 1;
      const sx = margin + (index % columns) * (size + spacing);
      const sy = margin + Math.floor(index / columns) * (size + spacing);
      const dx = (i % level.width) * size;
      const dy = Math.floor(i / level.width) * size;
      ctx.drawImage(tileset, sx, sy, size, size, dx, dy, size, size);
    });
    return canvas;
  }
}
