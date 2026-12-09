import { type Browser, expect, type Page, test } from "@playwright/test";
import type { Position, ServerMessage } from "../src/shared/protocol.ts";

async function open(browser: Browser, errors: string[]): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  return page;
}

test("two players make a room, start a game and see each other move", async ({ browser }) => {
  const errors: string[] = [];

  const ann = await open(browser, errors);
  // Keep the latest positions Ann's page hears from the server.
  let latest: Position[] = [];
  ann.on("websocket", (ws) => {
    if (!ws.url().includes("/api/rooms/")) return;
    ws.on("framereceived", ({ payload }) => {
      const msg = JSON.parse(String(payload)) as ServerMessage;
      if (msg.t === "positions") latest = msg.players;
    });
  });

  await ann.goto("/");
  await ann.fill("#name", "Ann");
  await ann.getByLabel("30").check({ force: true });
  await ann.getByRole("button", { name: "Create room" }).click();
  await ann.waitForURL(/\/room\//);
  await expect(ann.locator("#players li")).toHaveCount(1);

  const bob = await open(browser, errors);
  let bobId: number | undefined;
  bob.on("websocket", (ws) => {
    if (!ws.url().includes("/api/rooms/")) return;
    ws.on("framereceived", ({ payload }) => {
      const msg = JSON.parse(String(payload)) as ServerMessage;
      if (msg.t === "welcome") bobId = msg.you;
    });
  });
  await bob.goto(ann.url());
  await bob.fill("#joinName", "Bob");
  await bob.locator("#joinForm button").click();
  await expect(ann.locator("#players li")).toHaveCount(2);
  await expect(bob.locator("#start")).toBeHidden();
  await expect(bob.locator("#waitingFor")).toContainText("Ann");

  await ann.locator("#start").click();
  await expect(ann.locator("#overlay")).not.toBeEmpty();
  await expect(ann.locator("#overlay")).toBeEmpty({ timeout: 10_000 });
  await expect(ann.locator("#scores li")).toHaveCount(2);

  const bobX = () => latest.find(([id]) => id === bobId)?.[1];
  await expect.poll(bobX).toBeDefined();
  const before = bobX() as number;

  await bob.keyboard.down("ArrowRight");
  await bob.waitForTimeout(1000);
  await bob.keyboard.up("ArrowRight");

  await expect.poll(bobX).toBeGreaterThan(before + 20);
  expect(errors).toEqual([]);
});
