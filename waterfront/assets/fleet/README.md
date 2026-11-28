# Waterfront civilian vehicles

The five waterfront vehicles use original procedural geometry. The dimensions, wheel centres and motion conventions come from the existing civilian family metadata. The original imported models remain available to the main city renderer. [Family dimensions and import provenance](../../../assets/imports/vehicle-families/README.md)

The silhouettes share a rounded lower-body construction with cut-out wheel arches. Each body has its own hood, cabin and deck or bed proportions. The windows reveal a simple cabin with a dash, seats and steering wheel. The cargo van has a paneled rear with a cabin partition, and the pickup has an open bed. Body paint, glass, lamp lenses and wheel faces are separate material groups. Parked cars share instanced geometry and unlit lenses. Moving cars share geometry and clone only the materials that need individual paint or lighting. The ground offset accounts for the raised road ribbon at staged street height.

Generate the five texture-free, indexed GLBs and check lamps and pivots from the repo root.

```sh
node waterfront/assets/fleet/export.mjs
node --test waterfront/assets/fleet/fleet.spec-node.mjs waterfront/taxi-lighting/taxi-lighting.spec-node.mjs
```
