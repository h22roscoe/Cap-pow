// Images and the sprites cut out of them.

import flagSheet from "../../assets/sprites/flag.json";
import powerupSheet from "../../assets/sprites/powerups.json";
import spriteSheet from "../../assets/sprites/sprites.json";

type Frame = { sx: number; sy: number; tilew: number; tileh: number };
export type Sprite = { image: HTMLImageElement; sx: number; sy: number; w: number; h: number };

export async function loadImage(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

function cut(image: HTMLImageElement, frames: Record<string, Frame>) {
  const out: Record<string, Sprite> = {};
  for (const [name, f] of Object.entries(frames)) {
    out[name] = { image, sx: f.sx, sy: f.sy, w: f.tilew, h: f.tileh };
  }
  return out;
}

export async function loadSprites() {
  const [sprites, flag, powerups] = await Promise.all([
    loadImage("/assets/images/sprites.png"),
    loadImage("/assets/images/flag.png"),
    loadImage("/assets/images/powerups.png"),
  ]);
  return {
    ...cut(sprites, spriteSheet),
    ...cut(flag, flagSheet),
    ...cut(powerups, powerupSheet),
  };
}

export type Sprites = Awaited<ReturnType<typeof loadSprites>>;

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: Sprite,
  x: number,
  y: number,
  flip = false,
) {
  // x, y is the sprite's centre, as in the game's positions.
  const left = Math.round(x - sprite.w / 2);
  const top = Math.round(y - sprite.h / 2);
  if (!flip) {
    ctx.drawImage(
      sprite.image,
      sprite.sx,
      sprite.sy,
      sprite.w,
      sprite.h,
      left,
      top,
      sprite.w,
      sprite.h,
    );
    return;
  }
  ctx.save();
  ctx.translate(left + sprite.w, top);
  ctx.scale(-1, 1);
  ctx.drawImage(sprite.image, sprite.sx, sprite.sy, sprite.w, sprite.h, 0, 0, sprite.w, sprite.h);
  ctx.restore();
}
