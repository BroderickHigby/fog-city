# Streetcar cabin

The passenger cabin of the F line cars: open doorways with a sill and steps, a floor, a lined
interior, thirty-six seats, grab rails, an operator's partition at each end, and the riders inside.
The riders are the same Rocketbox people who walked to the door on the platform. Render-only:
`riders/` owns the simulation, and nothing here changes it.

## API

```js
const streetcars=createStreetcars(scene,{world,roads,muni,quality,assetRoot:CITY_ASSET_ROOT});
// every rendered frame, after streetcars.view(car) and after the riders are published:
transitPeople=transit.people();
streetcars.passengers(transitPeople,camera);
streetcars.info().cabin;   // counts, draws, triangles, memory, loaded characters, bodies
```

- `passengers(people, camera)` reads `publishRiders()` output. It draws only riders with
  `visible: false`; the promenade draws the rest. One id is never drawn twice.
- `camera` is optional. It sets the riders' range (70 m, 40 m on `quality: 'low'`). Without it the
  last `view(observer)` position is used.
- `assetRoot` is where `models/crowd/*.glb` lives (`'/'` in dev).

## Files

| File | What it holds |
|---|---|
| `layout.mjs` | Pure numbers: floor, step well, seat shape (`SEAT`), the 36 seat places, `chooseSeat` |
| `pose.mjs` | Seated and standing poses on the Rocketbox rig, and the CPU bake to a static mesh |
| `aboard.mjs` | Pure: where each hidden rider is (doorway, walking in, seated, queueing out) |
| `furnish.js` | The furnishings as one vertex-coloured mesh in the car frame |
| `index.js` | three.js: loading, baking, instancing, range test, `info()` |

## How a rider moves

1. On the platform the promenade draws the rider (`visible: true`).
2. From 0.32 m inside the wall `riders.mjs` hides it. The cabin draws it standing at its published
   position, which climbs the steps.
3. At 0.57 m inside, `riders.mjs` marks it `aboard`. The cabin starts it at exactly that point,
   pauses 0.35 s, walks it down the aisle and seats it. The seat is the nearest free place to its
   door, stable for its id.
4. When its car arrives (`run` to `dwell`), every rider aboard gets off there. The first two in
   line (by id) stand and queue for the exit door; the rest stay seated until their turn. The
   first in line stands where `riders.mjs` starts its alighting walk (0.60 m inside the wall).
5. `riders.mjs` turns it `alighting`; the cabin draws it at the published position until it is
   visible, then the promenade takes it.

## Bodies, memory and draw calls

- Characters: the promenade's shared near-tier roster (`occupants/roster.mjs` `RIDER_FILES`), picked by
  `characterFor(id, RIDER_FILES.length)`. `cabin.spec-node.mjs` fails if the promenade's list changes.
- Each character is fetched from the same URL as the promenade (browser cache, no new download),
  compacted with `compactCrowdAvatar`, posed and baked twice (seated, standing): 6.7k to 9.3k
  triangles each. The colour atlas is reduced to 256 px (about 96 KB with mipmaps). The normal
  map and skeleton are dropped. A character loads only when a rider wearing it is in range, one at
  a time.
- Draw calls: 1 for the furnishings (all cars) plus 1 per character and pose in range. The model
  draws glowing lamp strips in its existing `lights` mesh (no new draw).
- Provenance: Microsoft Rocketbox avatars, MIT (`public/models/crowd`,
  `assets/imports/rocketbox-crowd`). The baked meshes are made at run time and never saved.

## Limits

- Two baked poses per character. A rider does not animate while it sits down or stands up, and a
  walking rider glides in its standing idle.
- The window head is 1.39 m above the floor. Anyone standing inside shows only a body through a
  side window. That is why only two leavers stand at once.
- Through riders that `riders.mjs` adds to a moving car appear in a seat at once.
- The riders are culled by distance only, not by frustum. The furnishings draw whenever the cars
  do (one draw call, about 5k triangles a car), so a far car never looks hollow.
