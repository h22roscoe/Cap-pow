<img src="assets/images/logo.png" alt="Cap-pow!" width="300" />

# Cap-pow

A multiplayer capture-the-flag platformer for up to four players. Grab the flag and score while you keep it, or hold the hill. Every so often a power-up appears, and grabbing one slows, speeds up, freezes or changes the gravity of everyone else. The first player to the room's target score wins.

We made it in 2016 for the WebApps course at Imperial College London. It's been rewritten with the same art on a much smaller stack: TypeScript on [Bun](https://bun.sh), drawn on a plain canvas, with no accounts or database. Play it at [cap-pow.fly.dev](https://cap-pow.fly.dev): make a room, send the link to your friends and start when everyone's in. You can also run around the castle on your own at [/play](https://cap-pow.fly.dev/play).

The original code is kept at the [`v2016`](https://github.com/h22roscoe/Cap-pow/tree/v2016) tag, and the rewrite with the 2016 rules unchanged is at [`classic`](https://github.com/h22roscoe/Cap-pow/tree/classic). Since then we've been changing the gameplay to make it more fun.

## How to play

- Move with the arrow keys or WASD, and jump with <kbd>↑</kbd> or space. Press <kbd>↓</kbd> at a door to go through to the door it's linked to.
- Jump while sliding down a wall to jump off it. If you're stuck, hold <kbd>R</kbd> to respawn.
- Land on someone's head to stomp on them, or press <kbd>Z</kbd> or shift to shove whoever's in front of you. Either knocks them away and leaves them dazed for a moment: a second for a stomp, under half a second for a shove.
- Rooms play to 30, 60 or 100 points, on one of three maps: the castle we played in 2016, the mountain we never finished then, or the courtyard, a small new one. Whoever made the room starts the game.
- Each room picks how you score:
  - **Carry the flag**: touch the flag to pick it up, and score a point a second while you carry it. It slows you down a little. Stomp on or shove the carrier to take it off them. If the carrier dies, the flag goes back to a random spot.
  - **King of the hill**: score at the flag, sharing the point with anyone else there. The flag moves every 15 seconds, and a ghost flag shows where it's going 4 seconds before. It tends to go far from whoever is winning.
  - **Classic**: as in 2016, you only score while you're the only player at the flag, and it moves every 15 seconds.
- Lava kills you, and you come back at a random start point a second and a half later.

| Power-up | What it does to everyone else | For |
|---|---|---|
| Slow | half speed | 10s |
| Fast | two and a half times the speed | 5s |
| Heavy | double gravity | 10s |
| Light | a third of the gravity | 5s |
| Freeze | can't move | 5s |
| Flag move | moves the flag | |

## What's here

- `src/shared`: the code the browser and server share. [`level.ts`](src/shared/level.ts) reads a level, [`physics.ts`](src/shared/physics.ts) moves the players (ported from the engine the 2016 game used) and [`rules.ts`](src/shared/rules.ts) has the flag, doors and power-ups, and [`protocol.ts`](src/shared/protocol.ts) has the messages sent over the WebSocket.
- `src/client`: the lobby and the game in the browser, drawn on a canvas.
- `src/server`: serves the pages and assets and runs the rooms. Each browser moves its own player and sends its position 20 times a second; the server runs the countdown, scoring, flag and power-ups, and sends everyone's positions back. Rooms live in memory, so a deploy ends any games in progress.
- `e2e`: a [Playwright](https://playwright.dev) test of two players making a room and playing.
- `assets/images`: the tiles, player and power-up sprites, the flag, the level backgrounds and the logo.
- `assets/sprites`: where each sprite sits in its image.
- `assets/levels`: the maps, in [Tiled](https://www.mapeditor.org)'s format. Each has a Positions layer holding its start points, flag spots and power-up spots. The courtyard is drawn as text in `assets/levels/text`; see below.
- `scripts`: [`build-level.ts`](scripts/build-level.ts) turns a map drawn as text into a Tiled map, and [`reach.ts`](scripts/reach.ts) works out where a player can get to on a map.

## Running it

With [Nix](https://nixos.org):

```sh
nix develop path:.   # Bun and Node
bun install
bun run dev          # http://localhost:8080
bun test
bun run check        # types, lint and formatting
bun run e2e          # the browser test, in Firefox
```

To try out movement numbers, open [/play?tune](http://localhost:8080/play?tune). It shows a panel for changing speed, jump height, gravity and the rest while you play.

Without Nix, install [Bun](https://bun.sh) 1.4, and Node for the browser test. The first time, run `npx playwright install firefox`.

## Making a map

The quickest way is to draw it as text, like [`courtyard.txt`](assets/levels/text/courtyard.txt): `#` for walls, `/` and `\` for slopes, `-` for thin ledges, `~` for lava, `S`, `F` and `P` for start points, flag spots and power-up spots, and pairs of letters for doors. Then build it and check it:

```sh
bun scripts/build-level.ts courtyard   # writes assets/levels/courtyard.tmj
bun scripts/reach.ts courtyard         # lists anywhere you can get stuck
```

`reach.ts` tries walking, jumps and wall jumps from everywhere you can stand, using the game's own physics. The tests run it on every map and fail if there's anywhere you can't get to every flag spot and power-up from. To add a map to the game, list it in `MAPS` in [`rules.ts`](src/shared/rules.ts).

You can also edit a map in Tiled, but rebuilding it from text would undo that.

## Deploying

Pull requests are checked by CI. Merging to `master` deploys to [Fly.io](https://fly.io) through [`deploy.yml`](.github/workflows/deploy.yml), once CI passes on the merged commit, and only when the app changed. To deploy by hand:

```sh
fly deploy --remote-only --ha=false
```

## Credits

Made by Harry Roscoe, Billy Springsteen, Kiran ([kp1314](https://github.com/kp1314)) and Sahil Parekh.

The tiles and characters are from [Kenney](https://kenney.nl)'s pixel platformer art, which is CC0, with some changes so they'd work in the game.
