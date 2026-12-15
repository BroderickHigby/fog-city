# Wet pavement

Standing water and a reflection of the real city on the wet waterfront road, on the stock
`WebGLRenderer`. The waterfront enables the pass on its standard quality setting and skips it on low.

## What it does

- **Pools and damp stains** from `src/render/road-water.ts`: the same three-scale field, water
  line, ramps, albedo and roughness as the full game's node road. The masks read the city's
  `fcWet` times `wetnessScale` (0.7): the waterfront's dusk value 0.72 reads as a downpour to
  `road-water.ts` and flooded whole lanes. Pools are darker, nearly
  mirror-smooth and flat; the film and damp stains take `wetRoughness` (satin: the water fills
  the asphalt's texture). Water's Fresnel: F0 0.02, at most `REFLECT_MAX` at grazing angles.
- **A low-resolution planar reflection** of the local city. One mirrored camera renders the
  scene into a small target (0.4 of the canvas, 4x MSAA, mips). In the road shader the target
  replaces the HDR environment's radiance (an open sky, nothing standing in it) in three's own
  indirect-specular term wherever the surface's GGX lobe fits the mirror's view: pools, the wet
  film, damp stains. A rough, merely damp road (fog) keeps the environment. The taps follow the
  reflected ray's lobe, `LOOK.lobe` x alpha along the plane of incidence and that x cos(view)
  across it, so at grazing views lamps and windows stretch into vertical streaks and stay sharp
  sideways (`reflectedLobe` in `shader.js` is the same math for the spec).
- **The same compiled programs.** The target is flagged like an XR target, so every material
  draws with its screen program. The road shader decodes the display colour back to scene
  radiance with the inverse of three's ACES curve. Only the three road programs change.
- **Plane and fades.** The plane is fitted to the drawn road ribbons 8 m ahead of the camera
  (height and grade). The image fades off the plane, past 150 to 360 m, just past the image edge
  (a road point on screen maps inside the image: its uv is the screen uv mirrored in x) and where
  the road tilts away from the plane. Lengyel's oblique near plane clips at the water.
- **Gates.** Dry roads (`fcWet` under `WATER_SKIP_BELOW`, clear weather), an aerial camera, a
  grade over 5 to 8%, a cab 6 to 16 m past the road edge, or a view with no road below the
  horizon skip the pass. Dry roads also skip the shader additions.
- **Governor.** Every 2 s it checks the frame interval (p75 over 20 ms, below 50 fps) and the
  pass's GPU time against a 6 ms ceiling. Over budget, it steps to a smaller image and a nearer
  cull distance, then turns everything off. Missing WebGL2 or `quality: 'off'` installs nothing.
  A tight GPU budget is a trap on Apple GPUs: at 60 Hz they clock down and the pass reads
  2 to 3 times slower, with no frame missed.

## Measured (2026-11-26, Chrome with ANGLE Metal, Apple M5 Max, 1440x810)

| Ride along from the Ferry, wet dusk, 20 s | Off | On |
| --- | --- | --- |
| Frame time, uncapped, median / p95 | 3.0 to 4.3 / 4.3 to 6.2 ms | 4.2 to 5.6 / 6.0 to 7.7 ms |
| Frame time at 60 Hz, p95 / p99 | 16.7 / 16.8 ms | 16.7 / 16.8 ms |
| Mirror pass, GPU / CPU median (uncapped) | none | 0.78 to 0.86 / 1.0 to 1.4 ms |
| Mirror pass draws / triangles | none | 99 to 146 / 280k to 450k |
| Shader programs | 43 | 43 (the mirror compiles none) |
| Mirror target | none | 576x324, 4x MSAA, about 7 MB |

Each row range spans the separate runs. Clear weather is bit-identical with the module installed
(0 changed pixels in the same frame). Frame-to-frame change on the road while driving is lower
with the module (pools replace moving asphalt grain), so the mirror adds no measurable shimmer.

## API

```js
import { createWetPavement } from './wet-pavement/wet-pavement.js';
const wet = createWetPavement({
  renderer, scene, camera,
  heightAt: (x, z) => city.heightAt(x, z), // fallback where no road ribbon is indexed
  roads,                                    // the road graph, for the off-road gate
  exclude: [cabChassis, cabContactShadow, scene.getObjectByName('atmosphere-landforms'), ...trafficRoots],
  quality: low ? 'off' : 'auto',
});
wet.info();            // counters: passes, draws, triangles, cpuMs, gpuMs, step, gate, plane, target
wet.setEnabled(false); // the road takes its unpatched path at once
wet.dispose();         // removes the hook, the shader patch and the target
```

Nothing runs per frame from the caller: the pass hooks `scene.onBeforeRender` and runs only
for the screen render with `camera`. Options and defaults are in `wet-pavement.js` (`DEFAULTS`).

### What other owners would need to change

- **`waterfront/main.js`:** the call above, after `createCity`.
- **`waterfront/vehicle.js`:** expose the cab's chassis group and contact shadow. The harness
  finds them by name and geometry today.
- **`waterfront/traffic-view.js`:** expose the traffic roots. The harness finds them by their
  `wheel_FL` child today.
- **`waterfront/city.js` (optional):** expose `materials.shared`. Without it the module finds
  the road materials by name (`fc:road`, `fc:road-uv`, `fc:freeway-uv`).

## Files

| File | What it holds |
| --- | --- |
| `wet-pavement.js` | `createWetPavement`: the pass, gates, governor, counters |
| `shader.js` | The road shader patch (GLSL from `road-water.ts` constants) |
| `mirror.js` | Plane fit, mirrored camera, oblique near plane, texture matrix, gates |
| `road-surface.js` | Height of the drawn road ribbons (a per-tile triangle grid) |
| `road-distance.js` | Distance to the nearest road edge from `roads.json` |
| `wet-pavement.spec-node.mjs` | Node tests (no GPU) |

## Check

```sh
node --test waterfront/wet-pavement/wet-pavement.spec-node.mjs
```
