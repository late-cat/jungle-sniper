# Jungle Sniper

**Play it on VibeDock:** https://vibedock-games.vercel.app/#/play/2

A 3D first-person jungle hunting game built with Three.js and Vite. Hunt across five distinct jungle maps spanning dawn, noon, monsoon storm, dusk, and night with realistic ballistics, variable-zoom optics, dynamic weather, animated wildlife, and spatial jungle ambience.

![Jungle Sniper title view](docs/review_r2/after_title.jpg)

## Features

- **Five jungle maps:** Dawn clearing, plains, gorge, marsh/waterhole, and night hunt with distinct terrain, foliage, landmarks, and lighting (`src/maps.js`, `src/world.js`, `src/sky.js`).
- **First-person ballistics & optics:** Bolt-action rifles with reload animations, scope magnification (`4x` / `8x` / `12x`), drop/wind ballistics, thermal night vision, and slow-motion bullet camera (`src/player.js`, `src/gear.js`, `src/fx.js`).
- **Animated wildlife:** Tigers, deer, stags, wild boar, water buffalo, crocodiles, and elephants with vital/head hit zones and reaction animations (`src/animals.js`).
- **Dynamic weather & atmosphere:** Monsoon rain streaks, splash ripples, lightning strikes, starfield/Milky Way night sky, HDRI lighting, and TAA (`src/taa.js`, `src/life.js`).
- **Audio:** Layered CC0 Freesound jungle beds, rain, wind, thunder, rifle reports, peacock calls, and synthesised bolt/valley echo (`src/audio.js`).
- **Trophy room & gear shop:** Earn funds and stars to unlock heavier rifles and higher-power scopes (`src/ui.js`, `src/data.js`).
- **Standalone prototype:** Animated tiger viewer under `proto/tiger/`.

## Getting Started

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (defaults to `http://127.0.0.1:5192`).

To build for production:

```bash
npm run build
```

## Screenshots

| Map 1 | Map 2 | Map 3 |
| --- | --- | --- |
| ![Map 1](docs/review_r2/after_m0.jpg) | ![Map 2](docs/review_r2/after_m1.jpg) | ![Map 3](docs/review_r2/after_m2.jpg) |

| Map 4 | Map 5 |
| --- | --- |
| ![Map 4](docs/review_r2/after_m3.jpg) | ![Map 5](docs/review_r2/after_m4.jpg) |

## Assets & Licences

All third-party 3D models (Sketchfab CC BY / CC BY-NC), Poly Haven CC0 HDRIs/textures/models, Freesound CC0 audio, Google Fonts (SIL OFL), and Three.js (MIT) attributions are documented in [docs/ASSETS.md](docs/ASSETS.md), listed in `public/credits.json`, and displayed on the in-game Credits screen.
