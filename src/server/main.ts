import play from "../client/play.html";
import { resolveStatic } from "./static.ts";

const port = Number(process.env.PORT ?? 8080);

const server = Bun.serve({
  port,
  development: process.env.NODE_ENV !== "production",
  routes: {
    "/play": play,
    "/health": new Response("ok"),
  },
  async fetch(req) {
    const path = resolveStatic(new URL(req.url).pathname);
    const file = path ? Bun.file(path) : null;
    if (file && (await file.exists())) return new Response(file);
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Cap-pow on http://localhost:${server.port}`);
