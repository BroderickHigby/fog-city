import { buildWorld } from '../src/sim/world.ts';
import { copyCells } from '../src/sim/house-cells.ts';

/** The cell maps that the replacement now running may change in place (inOneCopy). */
let ours = null;

/**
 * Run `change`, one of a row of replacements, each made on the world that the one before it gave. The first replacement
 * copies the city's cells (some 20,000), and `copies` (a WeakSet, kept for the row) remembers them, so the next ones
 * change that copy instead of making one more each. Nothing may read the cells of an earlier world of the row afterwards.
 */
export function inOneCopy(copies, change) {
  const before = ours;
  ours = copies;
  try { return change(); } finally { ours = before; }
}

// Preserve every unrelated collision cell. Door leaves may extend beyond the
// source footprint, so include cells reached only by the replacement.
export function replaceFootBuilding(world, source, parts) {
  const index = (buildings) => buildWorld([{ tileId: 'interior', ground: null, buildings }]);
  const old = index([source]),
    updated = index(parts);
  const mine = ours?.has(world.cells) && ours.has(world.cellBoxes);
  const cells = mine ? world.cells : copyCells(world.cells),
    cellBoxes = mine ? world.cellBoxes : copyCells(world.cellBoxes);
  ours?.add(cells).add(cellBoxes);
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
