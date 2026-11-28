// DataSF's surveyed L-shaped bridge crosses both Embarcadero carriageways. The
// three bents sit at the south elbow, traffic median and north pedestrian approach.
// Locations and sizes are estimates from the city orthophoto and the GoProMAX3M
// street sequence. See waterfront/south-waterfront/README.md for the reference.
import type { BuildingCollider } from "../sim/world.ts";

export const PIER39_BRIDGE_ID = "201006.0000037:span:pier39";
export const PIER39_BENTS = [-1409.9, -1420.85, -1439.75].map(z => ({
  x: -1484.225 + (-1409.88 - z) * 0.160,
  z,
}));
// Unit vector across (east / slightly south) the nearly north-south part.
export const PIER39_ACROSS = [0.98744, 0.15799] as const;

export function bridgeSupports(deck: BuildingCollider): BuildingCollider[] {
  return PIER39_BENTS.flatMap(({ x, z }, bent) => [-1, 1].map((side, i) => {
    const cx = x + side * 1.02 * PIER39_ACROSS[0], cz = z + side * 1.02 * PIER39_ACROSS[1];
    return {
      id: `${PIER39_BRIDGE_ID}:column:${bent}:${i}`,
      baseY: deck.baseY, topY: deck.underY! - 0.33,
      footprint: Array.from({ length: 12 }, (_, k): [number, number] => {
        const angle = Math.PI * k / 6;
        return [cx + 0.40 * Math.cos(angle), cz + 0.40 * Math.sin(angle)];
      }),
    };
  }));
}

export function isPier39BridgePart(id: string): boolean {
  return id === PIER39_BRIDGE_ID || id.startsWith(PIER39_BRIDGE_ID + ":column:");
}
