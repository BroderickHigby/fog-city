// The game starts with the junction records of the start area; the others arrive while one drives. What was planned
// from them (stop lines, arrows, guides, curb paint, the top of the asphalt) is planned again then.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createJunctionPaint } from './junction-paint.mjs';
import { createCurbPaint, NO_ZONE } from './curb-paint.mjs';
import { createJunctionTop, createPaving } from './street-fixes/paving-height.mjs';
import { createNeighborhoodMarkings } from './markings.js';
import { adopt, splitTables } from './load-time/start-area.mjs';
import { STREET_TABLES } from './load-time/street-tables.mjs';

const TABLE = 'street-markings.json';
const tables = Object.fromEntries(STREET_TABLES.map((file) => [file, JSON.parse(fs.readFileSync(new URL('../public/tiles/sf/' + file, import.meta.url), 'utf8'))]));
const roads = tables['roads.json'], whole = tables[TABLE];
/** The table as the game holds it at the start; adopt() puts the whole one into it (world.mjs). */
const atStart = () => { const table = splitTables(tables).start[TABLE]; return { ...table, junctions: [...table.junctions] }; };
const main = roads.edges.filter((e) => e.kind === 'arterial' || e.kind === 'collector');
// South Van Ness Avenue at Mission Street, far south of the start area; and the Embarcadero at Mission Street in it.
const FAR = { id: 'n24388000', x: -2195, z: 2491 };

test('every street has the paint of a start with the whole city', () => {
  const table = atStart(), paint = createJunctionPaint(roads, table), today = createJunctionPaint(roads, whole);
  const painted = () => main.filter((e) => paint(e).length).length, before = painted();
  adopt(table, whole);
  const grown = paint.refresh();
  assert.ok(before < 1000 && painted() > 3000, `${before} streets with paint at the start, ${painted()} with the whole city`);
  const ends = (paint, e) => [e.points[0], e.points.at(-1)].map(([x, z]) => paint.mouth(e, x, z));
  for (const e of main) {
    assert.deepEqual(paint(e), today(e), e.id);
    assert.deepEqual(ends(paint, e), ends(today, e), e.id);
  }
  // (only streets that got records are named: what is drawn of the others can stay)
  const start = createJunctionPaint(roads, atStart());
  for (const e of main) if (!grown.has(e.id)) assert.deepEqual(start(e), today(e), e.id);
  assert.equal(paint.refresh().size, 0, 'the same table again names no street');
});

test('every curb has the paint of a start with the whole city', () => {
  const table = atStart(), zone = createCurbPaint(roads, table), today = createCurbPaint(roads, whole);
  const ends = roads.edges.flatMap((e) => [[e.id, ...e.points[0]], [e.id, ...e.points.at(-1)]]);
  const painted = () => ends.filter((at) => zone(...at, 1)[0] < NO_ZONE).length, before = painted();
  adopt(table, whole);
  zone.refresh();
  assert.ok(painted() > before * 3, `${before} painted ends at the start, ${painted()} with the whole city`);
  for (const at of ends) for (const side of [-1, 1]) assert.deepEqual(zone(...at, side), today(...at, side), at[0]);
});

test('a pole on the asphalt of a far crossing finds it once the whole city is in', () => {
  const ground = (x, z) => x * .01 + z * .02, table = atStart(), top = createJunctionTop(table.junctions, ground), paving = createPaving([top]);
  const { x, z } = whole.junctions.find((j) => j.id === FAR.id);
  assert.equal(paving(x, z), null);
  adopt(table, whole);
  top.refresh();
  paving.refresh();
  assert.equal(paving(x, z), createJunctionTop(whole.junctions, ground)(x, z));
  assert.ok(paving(x, z) > ground(x, z));
});

test('streets drawn too early are drawn again, the others stay as they are', () => {
  const meshes = new Set(), scene = { add(m) { meshes.add(m); m.removeFromParent = () => meshes.delete(m); } };
  const table = atStart(), paint = createJunctionPaint(roads, table), update = createNeighborhoodMarkings(scene, { streets: [] }, roads, () => 0, paint);
  const corners = () => [...meshes].reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  update(FAR);
  const bare = corners(), early = [...meshes];
  adopt(table, whole);
  update.refresh(paint.refresh());
  update(FAR);
  assert.ok(early.length === 9 && early.every((m) => !meshes.has(m)) && meshes.size === 9);
  assert.ok(corners() > bare * 1.2, `${bare} corners before, ${corners()} after`);
  const kept = [...meshes];
  update.refresh(paint.refresh());
  update(FAR);
  assert.deepEqual([...meshes], kept, 'nothing new: nothing is made again');
});

test('the game reads the records again when the whole city is in', () => {
  const code = fs.readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  const after = code.slice(code.indexOf('function* afterFullWorld()'), code.indexOf('window.__fcStartArea'));
  for (const call of ['pavement.refreshMarkings()', 'updateNeighborhoodPaint.refresh(junctionPaint.refresh())', 'junctionTop.refresh()', 'paving.refresh()']) assert.ok(after.includes(call), call);
});
