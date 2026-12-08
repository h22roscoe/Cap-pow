import { resolveStatic } from "./static.ts";

const port = Number(process.env.PORT ?? 8080);

const server = Bun.serve({
  port,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/health") return new Response("ok");

    const path = resolveStatic(pathname);
    const file = path ? Bun.file(path) : null;
    if (file && (await file.exists())) return new Response(file);
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Cap-pow on http://localhost:${server.port}`);
