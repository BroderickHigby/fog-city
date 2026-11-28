import { buildWorld } from '../src/sim/world.ts';

// Preserve every unrelated collision cell. Door leaves may extend beyond the
// source footprint, so include cells reached only by the replacement.
export function replaceFootBuilding(world, source, parts) {
  const index = (buildings) => buildWorld([{ tileId: 'interior', ground: null, buildings }]);
  const old = index([source]),
    updated = index(parts);
  const cells = new Map(world.cells),
    cellBoxes = new Map(world.cellBoxes);
  for (const key of new Set([...old.cells.keys(), ...updated.cells.keys()])) {
    const existing = cells.get(key) ?? [],
      bounds = cellBoxes.get(key) ?? new Float64Array();
    const position = existing.indexOf(source),
      offset = position < 0 ? existing.length : position;
    const end = offset + (position >= 0 ? 1 : 0);
    cells.set(key, [
      ...existing.slice(0, offset),
      ...(updated.cells.get(key) ?? []),
      ...existing.slice(end),
    ]);
    cellBoxes.set(
      key,
      Float64Array.from([
        ...bounds.subarray(0, offset * 4),
        ...(updated.cellBoxes.get(key) ?? []),
        ...bounds.subarray(end * 4),
      ]),
    );
  }
  return { ...world, cells, cellBoxes };
}
