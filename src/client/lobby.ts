import type { RoomSummary } from "../shared/protocol.ts";
import {
  DEFAULT_MAP,
  DEFAULT_MODE,
  MAPS,
  MAX_PLAYERS,
  type MapId,
  MODES,
  type Mode,
} from "../shared/rules.ts";
import { $, h, phaseLabel, roomUrl, savedName, saveName } from "./common.ts";

function choices<K extends string>(
  name: string,
  options: Record<K, { name: string }>,
  about: (k: K) => string,
  picked: K,
) {
  return (Object.keys(options) as K[]).map((k) =>
    h("label", {}, [
      h("input", { type: "radio", name, value: k, checked: k === picked }),
      h("strong", {}, options[k].name),
      h("small", {}, about(k)),
    ]),
  );
}
$("maps").replaceChildren(...choices<MapId>("map", MAPS, (m) => MAPS[m].about, DEFAULT_MAP));
$("modes").replaceChildren(...choices<Mode>("mode", MODES, (m) => MODES[m].rule, DEFAULT_MODE));

const nameInput = $<HTMLInputElement>("name");
nameInput.value = savedName();

function showError(message: string | null) {
  $("error").textContent = message ?? "";
  $("error").hidden = !message;
}

function enter(id: string) {
  saveName(nameInput.value);
  location.href = roomUrl(id);
}

$("create").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError(null);
  const form = new FormData(e.target as HTMLFormElement);
  const name = nameInput.value.trim() || "Guest";
  try {
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `${name}'s room`,
        target: Number(form.get("target")),
        mode: form.get("mode"),
        map: form.get("map"),
      }),
    });
    const data = (await res.json()) as { id?: string; error?: string };
    if (res.ok && data.id) enter(data.id);
    else showError(data.error ?? "Couldn't create a room. Try again?");
  } catch {
    showError("Couldn't reach the server. Try again?");
  }
});

function render(rooms: RoomSummary[]) {
  $("roomCount").textContent = rooms.length ? `${rooms.length} open` : "";
  if (rooms.length === 0) {
    $("rooms").replaceChildren(
      h("div", { class: "empty" }, "No rooms yet. Start one and send your friends the link."),
    );
    return;
  }
  $("rooms").replaceChildren(
    ...rooms.map((r) => {
      const full = r.players >= MAX_PLAYERS;
      const playing = r.phase === "countdown" || r.phase === "playing";
      return h("article", { class: "card room-card" }, [
        h("h3", { title: r.name }, r.name),
        h("div", { class: "meta" }, [
          h("span", { class: playing ? "pill live" : "pill" }, phaseLabel(r.phase)),
          h("span", { class: "muted" }, `${r.players} / ${MAX_PLAYERS} players`),
          h(
            "span",
            { class: "muted" },
            `${MAPS[r.map].name}, ${MODES[r.mode].name.toLowerCase()}, first to ${r.target}`,
          ),
        ]),
        h(
          "button",
          {
            class: "btn",
            disabled: full || playing,
            onclick: () => enter(r.id),
          },
          full ? "Full" : playing ? "In a game" : "Join",
        ),
      ]);
    }),
  );
}

render([]);
const events = new EventSource("/api/rooms/events");
events.onmessage = (e) => render(JSON.parse(e.data) as RoomSummary[]);
