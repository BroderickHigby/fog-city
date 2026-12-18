# Taxi and fleet lighting

Lamps and small taxi details for the waterfront cab and the street fleet. Everything here
works on the existing geometry. No vertex, node transform, dimension, door, seat or
`boardPoint` of `cab.glb` changes, and no family GLB changes.

## What it does

**Convertible**

The open taxi uses the four projector positions in the model. Two thin running lights follow
each front wing. They stay on in daylight. At dusk and in fog the projector cores brighten
and cast cool white light. Four forward-facing points share the rear lamps’ glow draw.
The [lens shader](lens.js) also runs on the garage turntable.

The [stock paint](../progress/apply-loadout.js) uses the yellow livery as a mask for a gold,
copper and rose finish. The shift depends on the viewing angle. The printed checks and
fleet markings retain their own colors. Selecting another garage paint removes the effect.

The moulded cover follows the rear quarter over a ruby reflector, curved running guide and six stop-light chambers on each side. The deck-lid strip and the two banks switch on with the brake. A short rear-facing light adds spill behind the bumper in low light. The clear reversing lenses have their own circuit.

**Sedan (`index.js`)**

- **Tail lamps.** The tail lenses show moulded pillow optics from the lens's own model-frame
  position (`lens.js`). No UVs are needed. By day the lens is a deep glossy ruby. At dusk and in
  fog the tail filament lights it a deep red. In clear weather the tail lamps are off.
- **Stop lamps.** Braking lights the same lenses about six times brighter, with a filament core
  round each lens section. The stop lamps stay lit while the cab stands still (below 0.2 m/s),
  as a driver holds the foot brake.
- **High-mounted stop lamp.** In `cab.glb` it shares the tail-lamp material. The rig splits its
  triangles into a separate mesh with the same material name, so it lights only on braking.
- **Reverse lamps.** These are clear prism lenses that light warm white when the cab rolls
  backwards faster than 0.12 m/s.
- **Red reflector panel.** The panel between the lamps gets fine horizontal ribs. It never glows.
- **Glow (`glow.js`).** One additive point per lit lens section gives a small flare, in one draw
  call. It is restrained: full at dusk, wider in fog, small in daylight. A lamp glows only toward
  the side it faces.
- **Filament response.** Lamps light in about 0.1 s and fade in about 0.3 s, as incandescent
  bulbs do.
- **Roof light (`sign.js`).** The same box gets a diffuser face with "TAXI" and the fleet number
  **417** on its ends. It is lit when the cab is for hire at dusk or in fog. It goes out while a
  fare rides. The rig reads `occupants.info().rider.seated` every 0.25 s.
- **Fleet number decals.** "417" in black vinyl sits on the trunk lid, right of the plate, and on
  both rear quarters, behind the rear door and ahead of the fuel door. They are decals projected
  onto the body's own paint mesh.

**Street fleet (`fleet.js`, `fleet-materials.js`)**

- [Street and rival palettes](../fleet-colors.mjs) keep colors consistent across the grid,
  garage, traffic and parking. The starter uses a single layer with a highlight width chosen
  to match the textured car. Finished cars retain their individual metal and roughness maps.
- The five CC0 family GLBs name materials by palette colour, not by part. `fleet-materials.js`
  gives each one a role from its position and colour. The roles are glass, rim, tyre, trim, tail
  lens, headlamp lens and paint.
- Roles change the shared family materials in place. Parked cars (`parked-view.js`) get dark
  tinted glass, metal rims, neutral plastic trim and switched-off lamp lenses with no change to
  that file.
- Moving cars light their tail lamps at dusk and in fog. Their stop lamps follow `v.braking` and
  stay lit while they stand still. Their headlamps light at dusk and in fog. A single glow draw
  serves the whole fleet.

**Not done.** Turn signals and hazards: the simulation has no indicator state, so the amber
lenses stay unlit. The wet-pavement mirror keeps lamp meshes (it matches `light|lamp` in the
material name), but it does not draw the glow points.

## Weather

`setLampWeather(id)` (`conditions.mjs`) holds the weather the lamps use. `cab.setWeather` calls
it through the rig, and the fleet reads it each frame, so `main.js` needs no new call.

## Check

```sh
node --test waterfront/taxi-lighting/taxi-lighting.spec-node.mjs
```

The test covers the lamp logic, lens sections, the stop-lamp split, fleet material roles and the
two hooks in `vehicle.js` and `traffic-view.js`.

## Sources

All code and canvas textures are original (MIT, as the waterfront). The lettering uses the
browser's system sans-serif, as the previous roof sign did. No brand, company name or real fleet
number is used. The fleet models are the existing CC0 Kenney Car Kit families in
`public/models/vehicles/`.
