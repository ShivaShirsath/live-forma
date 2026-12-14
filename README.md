# Live Forma

A browser 3D studio, an open alternative to Blender for everyday work. Model, sculpt in clay, import models
and scans, path-trace realistic renders, and build small physics games, all in one page.
The interface runs on [morphkit](../morphkit) and defaults to its **Clay** and **3D** styles.

```bash
npm install
npm run dev          # http://localhost:5173
```

Needs a WebGPU browser (Chrome/Edge 113+, Safari 26+) for path tracing and Gaussian splats; other browsers
fall back to WebGL 2 with real-time rendering.

## Modes

| Mode | What you do |
|---|---|
| **Model** | Add primitives, lights and cameras; move/rotate/scale with the gizmo (G/R/S); edit PBR materials (presets: clay, metal, gold, chrome, glass, car paint, rubber, emissive); undo/redo everything. |
| **Sculpt** | Digital clay: Clay, Draw, Inflate, Smooth, Flatten, Pinch and Grab brushes with X mirror, BVH-accelerated strokes, subdivision for detail, and **shape keys**: record sculpted poses as morph targets and blend them 0–1. |
| **Render** | Progressive path tracing (three-gpu-pathtracer): global illumination, glass, clearcoat, HDRI lighting, soft shadows. Save PNG. |
| **Play** | Rapier physics (static/dynamic/kinematic bodies, auto/box/sphere/capsule/hull/mesh colliders) and per-object JavaScript (`start`, `update`, `onCollision`) with input, HUD and follow camera. Stop restores the scene. |

## Import / export

- **Import** (File menu or drag & drop): glTF/GLB (Draco, Meshopt, animations, morph targets), OBJ (+MTL), FBX, STL,
  PLY meshes & point clouds, Collada, 3MF, USD/USDZ, PCD, XYZ, and **Gaussian-splat scans**: `.ply` (3DGS), `.splat`, `.spz`, `.ksplat`.
  Scans in millimetres or kilometres are auto-scaled and stood on the ground.
- **Export**: GLB (scene or selection), OBJ, STL (3D printing), USDZ (AR), PNG renders.
- **Projects**: `.forma` files (File → Save/Open) plus automatic local autosave.

## Interface style

The default style is **Clay 3D** ([src/theme/clay3d.css](src/theme/clay3d.css)), a blend of morphkit's Clay and 3D
morphs: clay's pastel palette, texture and puffy inner light on top of 3D's extruded sides, press-down buttons,
pointer tilt and perspective grid floor. The top bar switches between Clay 3D, Clay and 3D; the palette button
offers every other morphkit material.

## Samples

File → Samples: *Blank*, *Clay sculpt*, *Roll-a-ball game* (press Play, WASD + Space), *Racing game: Forma GP*, *Car studio* (switch to Render), *Material study*.

## Forma GP (racing game)

Samples → *Racing game: Forma GP* → **Play**. A 3-lap race against three AI cars on a 900 m circuit.

| Key | Action |
| --- | --- |
| W / ↑ | Throttle |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Handbrake (drift) |
| C | Camera: chase, far, bonnet |
| T | Put the car back on the track (also automatic when flipped or stuck) |
| M | Mute engine sound |
| R | Restart the race |
| Esc | Back to the editor |

The game is ordinary Forma scripts. Select an object and open **Script → Open code** to read or edit it in the app:

- `src/games/racing/track.js`: builds the scene (track, curbs, barriers, gantry, grandstand, trees, cars)
- `src/games/racing/race-manager.script.js`: track geometry helpers, countdown, laps and timing, positions, HUD, minimap, results
- `src/games/racing/player-car.script.js`: Rapier ray-cast vehicle (suspension, tyre grip, RWD, aero), chase camera, engine sound, speedometer
- `src/games/racing/rival-car.script.js`: AI drivers that brake for corners and overtake

## Code map

- `src/engine/Editor.js`: scene, viewport, selection, gizmo, modes
- `src/engine/Sculptor.js`: clay brushes, subdivision, shape keys
- `src/engine/PathRender.js`: path-traced render mode
- `src/engine/Player.js`: physics + scripting runtime
- `src/engine/io.js`: importers, exporters, project files
- `src/ui/*`: React panels on morphkit

`npm run shot` and `node scripts/e2e.mjs` drive the app in a headless browser for screenshots and smoke tests.

## Credits

- Sample car: “Ferrari 458 Italia” by vicent091036 (Sketchfab), CC BY 4.0, via the three.js examples.
- HDRIs: Poly Haven (CC0) and three.js examples.
