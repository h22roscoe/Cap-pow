FROM oven/bun:1.4.5-slim

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src src
COPY public public
COPY assets assets

USER bun
ENV PORT=8080
EXPOSE 8080
CMD ["bun", "src/server/main.ts"]
