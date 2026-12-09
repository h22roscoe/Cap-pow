// A panel for trying out movement numbers while you play: open /play?tune. Changes last until
// you reload, and "Copy" puts the current numbers on the clipboard to paste into physics.ts.

import { TUNING } from "../shared/physics.ts";

const LABELS: Record<keyof typeof TUNING, [label: string, step: number]> = {
  gravity: ["Gravity", 20],
  speed: ["Run speed", 5],
  jumpSpeed: ["Jump speed", 10],
  maxFall: ["Fastest fall", 20],
  coyote: ["Ledge grace (s)", 0.02],
  jumpBuffer: ["Jump buffer (s)", 0.02],
  wallSlide: ["Wall slide speed", 10],
  wallJumpLock: ["Wall jump lock (s)", 0.02],
};

export function showTuningPanel(onChange: () => void) {
  const defaults = { ...TUNING };
  const panel = document.createElement("form");
  panel.className = "tuning";
  panel.addEventListener("submit", (e) => e.preventDefault());
  // Typing in the panel shouldn't move the player.
  panel.addEventListener("keydown", (e) => e.stopPropagation());

  for (const key of Object.keys(TUNING) as (keyof typeof TUNING)[]) {
    const [label, step] = LABELS[key];
    const input = document.createElement("input");
    input.type = "number";
    input.step = String(step);
    input.value = String(TUNING[key]);
    input.addEventListener("input", () => {
      const value = Number(input.value);
      if (input.value !== "" && Number.isFinite(value)) {
        TUNING[key] = value;
        onChange();
      }
    });
    const row = document.createElement("label");
    row.append(label, input);
    panel.append(row);
  }

  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy";
  copy.addEventListener("click", () => {
    const changed = Object.entries(TUNING).filter(
      ([k, v]) => defaults[k as keyof typeof TUNING] !== v,
    );
    navigator.clipboard?.writeText(JSON.stringify(Object.fromEntries(changed), null, 2));
    copy.textContent = changed.length ? "Copied" : "Nothing changed";
    setTimeout(() => {
      copy.textContent = "Copy";
    }, 1500);
  });
  panel.append(copy);
  document.body.append(panel);
}
