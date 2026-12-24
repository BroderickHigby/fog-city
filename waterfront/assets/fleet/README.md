# Waterfront street fleet

The browser uses the textured Fog City bodies from [the original release](https://github.com/BroderickHigby/fog-city/commit/c39fc2ba1ef0e5f5932f218b4c66f411f478c95b). The [offline styling pass](restyle.mjs) reshapes the panels and glazing, refits the intake and lamp assemblies, and installs the [alloy wheels](wheels.mjs). The new designs are original. The source textures and their UVs stay on the cars. The [collision dimensions and wheel positions](../../../src/render/vehicle-models.json) stay fixed.

## Rebuild the shipped models

The browser build also makes [the opening fleet](../../load-time/grid-fleet.mjs) from six of these middle meshes. The grid uses one shared download with separate paint, glass, rear lenses and vertex-colored trim. That keeps body color off the windows and wheels. Original textured distance tiers stream in once the menu is playable. Direct neighborhood starts and browsers missing the grid file use the original distant meshes.

The starter paint keeps the middle mesh's vertex colors, including the contrasting roofs on the compact and SUV. The trim samples one embedded [plate sheet](../../load-time/grid-plates/plates.webp) made from the same six cars. Its [mapping](../../load-time/grid-plates/plates.json) reserves a white area for all other trim. The source registrations and model credits stay with the [Fog City fleet](../../../public/models/waterfront-fleet/) and [in-game credits](../../credits/credits-data.mjs).

After changing a source plate texture or its UVs, run `python3 waterfront/load-time/grid-plates/make.py` from the repository root with Pillow and NumPy installed. Commit the updated sheet and mapping together. Normal game builds read both files directly. Run `node --test waterfront/load-time/grid-fleet.spec-node.mjs` to check roof shading, plate placement, fallback, wheel contact and download size.

Use the repository Node environment with dependencies installed, Git history containing the source release above, and ImageMagick 7 with WebP for the EVs and two roof variants. From the repository root run

```sh
node waterfront/assets/fleet/restyle.mjs
node assets/imports/vehicle-families/build-waterfront-variants.mjs
node waterfront/assets/fleet/window-frames.mjs
node waterfront/assets/fleet/tail-lamps.mjs
node waterfront/assets/fleet/distance-bodies.mjs
node --test waterfront/assets/fleet/*.spec-node.mjs waterfront/taxi-lighting/*.spec-node.mjs
```

The first command writes near, middle and distant meshes for the sedan, compact, utility SUV, pickup, van and rack van. It also builds two middle-distance models for the [Bay Fastback](../../../public/models/waterfront-fleet/bay-fastback.glb) and [Bay Crossover](../../../public/models/waterfront-fleet/bay-crossover.glb). The EVs use the sedan and utility underpinnings, with a smooth nose, a contrasting panoramic roof panel and aero wheels. Both appear in traffic and parking and are selectable using `?cab=bay-fastback` or `?cab=bay-crossover`.

The second command builds the surf wagon and service van from the refitted middle meshes, attaches the roof gear and resizes their maps for startup. The [older procedural exporter](export.mjs) is a separate texture-free prototype that overwrites five middle meshes. It is excluded from this build.

The third command gives the ten middle bodies the black window frames of the near ones. Their own paint and glass meet in steps, which phones show 3 m from the camera at the start of a race. The frames add about 90 to 350 triangles, in the vertex-coloured trim, and no picture.

The [fourth command](tail-lamps.mjs) puts the original red lenses back in the tail lamps, in the pose of the new bodies, and takes off the flat strips that the first command lays over the open holes.

The fifth command writes [the distance bodies](../../../public/models/waterfront-fleet/distance-bodies.glb): three small sizes of every family's fullest body in one file, about 2,200, 780 and 160 triangles. It keeps only the faces that show from outside, simplifies them as one mesh and draws the wheels anew. There is no picture: a vertex holds its color and its finish. Parked cars past the real models, and traffic far off, [wear them](../../car-finish/distance-cars.js) by their size on the screen. `?distanceCars=0` shows the plain cars of before.

The [closed executive taxi](../cab/generate_executive.py) uses the separate Blender rig. Its passenger door, steering and lamp tests live alongside the generator. The playable open taxi and two sports models use their own bodies.
