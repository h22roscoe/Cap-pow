// Shared by the lobby and the room pages.

import sprites from "../../assets/sprites/sprites.json";

// Your name is remembered between visits.
const NAME_KEY = "cap-pow:name";
export const savedName = () => localStorage.getItem(NAME_KEY) ?? "";
export const saveName = (name: string) => localStorage.setItem(NAME_KEY, name.trim());

export const roomUrl = (id: string) => `/room/${encodeURIComponent(id)}`;

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

type Child = Node | string | null | undefined | false;

// A tiny element builder.
export function h(
  tag: string,
  props: Record<string, string | boolean | ((e: Event) => void) | undefined> = {},
  children: Child | Child[] = [],
) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of [children].flat()) if (c) el.append(c);
  return el;
}

// A player's sprite, for lists.
export function avatar(slot: number) {
  const frame = sprites[`player${slot % 4}` as keyof typeof sprites];
  const el = h("span", { class: "avatar", "aria-hidden": "true" });
  el.style.backgroundPosition = `-${frame.sx}px -${frame.sy}px`;
  return el;
}

export const phaseLabel = (phase: string) =>
  phase === "waiting" ? "Waiting to start" : phase === "over" ? "Game over" : "Playing";
