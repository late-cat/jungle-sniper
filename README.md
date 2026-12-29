<div align="center">

# Jungle Sniper

**A 3D first-person jungle hunting game built with Three.js and Vite.**

Stalk five distinct jungle biomes from dawn mist to monsoon storms and moonlit night hunts with realistic ballistics, variable-zoom optics, dynamic weather, and spatial ambience.

[![Play on VibeDock](https://img.shields.io/badge/Play%20on-VibeDock-16a34a?style=for-the-badge)](https://vibedock-games.vercel.app/#/play/2)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-000000?style=for-the-badge&logo=three.js)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-8.4-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![JavaScript](https://img.shields.io/badge/JavaScript-ESM-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)

[**Play on VibeDock →**](https://vibedock-games.vercel.app/#/play/2) · [Features](#features) · [Hunts](#hunts) · [Controls](#controls) · [Getting Started](#getting-started) · [Licences](#assets--licences)

<br>

![Jungle Sniper title view](docs/review_r2/after_title.jpg)

</div>

---

## Features

- **First-person ballistics & optics:** Bolt-action rifles with animated reloads, `4×` / `8×` / `12×` scope zoom, zeroing, bullet drop and wind drift, reticle illumination, binoculars, white-hot thermal vision, and slow-motion bullet camera (`src/player.js`, `src/gear.js`, `src/fx.js`).
- **Animated wildlife & hit zones:** Tigers (including black panther and white tiger), spotted deer, stags, wild boar, water buffalo, crocodiles, and elephants with vital/head shot zones and reaction animations (`src/animals.js`).
- **Dynamic weather & lighting:** 2K HDRI sky lighting, procedural night starfield and Milky Way, monsoon rain streaks, surface ripple splashes, lightning strikes, and temporal anti-aliasing (`src/sky.js`, `src/taa.js`, `src/world.js`, `src/life.js`).
- **Spatial audio:** Layered CC0 jungle beds, rain, wind in trees, distant and close thunder, rifle reports, peacock calls, plus synthesised bolt clicks and valley echo (`src/audio.js`).
- **Outfitter & trophy room:** Earn funds and stars to unlock the `8×`/`12×` scopes, steady stock, suppressor, rangefinder, wind reader, heavy `.375` rifle, and thermal scope (`src/ui.js`, `src/data.js`).

## Hunts

| # | Hunt | Time & Weather | Primary Challenge |
| --- | --- | --- | --- |
| 1 | **Dawn at the Waterhole** | Dawn · mist on the water | Make 2 vital shots · Finish without a miss |
| 2 | **Noon on the Plains** | Noon · clear, heat haze | Take a buffalo · Hit a shot over 200 m |
| 3 | **Dusk in the Gorge** | Dusk · gusty wind, long shadows | Take the black panther · Make 3 vital shots |
| 4 | **Monsoon in the Marsh** | Monsoon · heavy rain, thunder | Drop a buffalo in one shot · Never hit an elephant |
| 5 | **Night in Bamboo Hollow** | Night · moonlight, thermal scope | Take the tiger · Finish with ammo left |

## Controls

| Action | Key / Mouse |
| --- | --- |
| Aim / Look | `Mouse` |
| Fire | `Left Click` |
| Scope (toggle or hold) | `Right Click` / `Space` |
| Scope zoom | `Mouse Wheel` |
| Hold breath | `Shift` |
| Cycle zero distance | `Z` |
| Illuminated reticle | `L` |
| Thermal scope (when unlocked / at night) | `T` |
| Binoculars | `B` |
| Reload | `R` |
| Toggle HUD | `H` |
| Pause | `Esc` |

*Scope toggle vs. hold mode, sensitivity, auto-reload, drop assist, bullet cam frequency, quality preset, and HUD options are all configurable inside **Settings**.*

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/review_r2/after_m0.jpg" alt="Dawn at the Waterhole"><br><sub><b>Dawn at the Waterhole</b></sub></td>
    <td align="center"><img src="docs/review_r2/after_m1.jpg" alt="Noon on the Plains"><br><sub><b>Noon on the Plains</b></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/review_r2/after_m2.jpg" alt="Dusk in the Gorge"><br><sub><b>Dusk in the Gorge</b></sub></td>
    <td align="center"><img src="docs/review_r2/after_m3.jpg" alt="Monsoon in the Marsh"><br><sub><b>Monsoon in the Marsh</b></sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/review_r2/after_m4.jpg" alt="Night in Bamboo Hollow" width="60%"><br><sub><b>Night in Bamboo Hollow</b></sub></td>
  </tr>
</table>

## Getting Started

```bash
git clone https://github.com/late-cat/jungle-sniper.git
cd jungle-sniper
npm install
npm run dev
```

Open **`http://127.0.0.1:5192`** in your browser.

To create a production build:

```bash
npm run build
```

## Project Structure

```text
jungle-sniper/
├── index.html          # Game shell, scope overlay, menus and settings
├── src/
│   ├── animals.js      # Wildlife animation, behaviour and hit zones
│   ├── audio.js        # Layered ambience, weather, rifle shots and synth SFX
│   ├── data.js         # Hunts, species, gear shop and ranks
│   ├── engine.js       # WebGL renderer and adaptive quality tiers
│   ├── fx.js           # Bullet camera, tracers, lightning and impact FX
│   ├── gear.js         # Rifle attachments and scope stats
│   ├── life.js         # Ambient jungle life layer
│   ├── main.js         # Game loop and hunt controller
│   ├── maps.js         # Five biome layouts and spawn definitions
│   ├── player.js       # First-person camera, optics, sway and ballistics
│   ├── sky.js          # HDRI skies, sun lighting and night starfield
│   ├── taa.js          # Temporal anti-aliasing pass
│   ├── ui.js           # HUD, outfitter, trophy room and credits UI
│   └── world.js        # Terrain, waterhole, foliage, rain and landmarks
├── public/
│   ├── audio/          # CC0 ambience, rain, thunder, rifle and wildlife audio
│   ├── fonts/          # Self-hosted Cormorant Garamond & Inter (woff2)
│   ├── hdri/           # 2K HDRI sky environments
│   ├── models/         # Wildlife, foliage, landmarks and rifle GLBs
│   ├── textures/       # Ground PBR textures, water normals and grass atlases
│   └── credits.json    # Structured credits manifest read by the UI
├── proto/tiger/        # Standalone animated tiger prototype
├── tools/              # Asset packing, mipmap, and model inspection utilities
└── docs/ASSETS.md      # Full asset sources and licence records
```

## Assets & Licences

All third-party 3D models (**Sketchfab CC BY / CC BY-NC** — non-commercial demos noted in `docs/ASSETS.md`), **Poly Haven CC0** HDRIs/textures/models, **Freesound CC0** audio recordings, **Google Fonts (SIL OFL)**, and **Three.js (MIT)** attributions are documented in [docs/ASSETS.md](docs/ASSETS.md), listed in `public/credits.json`, and displayed on the in-game Credits screen.

---

<div align="center"><sub>Created by <b>Bapi Mondal</b></sub></div>
