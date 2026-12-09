<img src="assets/images/logo.png" alt="Cap-pow!" width="300" />

# Cap-pow

A multiplayer capture-the-flag platformer for up to four players. Stand on the flag on your own to score a point a second. Every so often a power-up appears, and grabbing one slows, speeds up, freezes or changes the gravity of everyone else. The first player to the room's target score wins.

We made it in 2016 for the WebApps course at Imperial College London. It's being rewritten now with the same gameplay and art on a much smaller stack: TypeScript on [Bun](https://bun.sh), drawn on a plain canvas, with no accounts or database. It isn't playable yet, but it already lives at [cap-pow.fly.dev](https://cap-pow.fly.dev).

The original code is kept at the [`v2016`](https://github.com/h22roscoe/Cap-pow/tree/v2016) tag.

## How to play

- Move with the arrow keys and jump with <kbd>↑</kbd>. Press <kbd>↓</kbd> at a door to go through to the door it's linked to.
- You score while you're the only player at the flag. The flag moves every 15 seconds.
- Lava costs you points, and you respawn after 3 seconds.

| Power-up | What it does to everyone else | For |
|---|---|---|
| Slow | half speed | 10s |
| Fast | four times the speed | 5s |
| Heavy | double gravity | 10s |
| Light | a third of the gravity | 5s |
| Freeze | can't move | 5s |
| Flag move | moves the flag | |

## What's here

- `assets/images`: the tiles, player and power-up sprites, the flag, the level backgrounds and the logo.
- `assets/sprites`: where each sprite sits in its image.
- `assets/levels`: the levels, made in [Tiled](https://www.mapeditor.org). The castle is the one we played. The mountain was never finished.

## Running it

With [Nix](https://nixos.org):

```sh
nix develop path:.   # Bun
bun install
bun run dev          # http://localhost:8080
bun test
bun run check        # types, lint and formatting
```

Without Nix, install [Bun](https://bun.sh) 1.4.

## Deploying

Pull requests are checked by CI. Merging to `master` deploys to [Fly.io](https://fly.io) through [`deploy.yml`](.github/workflows/deploy.yml), once CI passes on the merged commit, and only when the app changed. To deploy by hand:

```sh
fly deploy --remote-only --ha=false
```

## Credits

Made by Harry Roscoe, Billy Springsteen, Kiran ([kp1314](https://github.com/kp1314)) and Sahil Parekh.

The tiles and characters are from [Kenney](https://kenney.nl)'s pixel platformer art, which is CC0, with some changes so they'd work in the game.
