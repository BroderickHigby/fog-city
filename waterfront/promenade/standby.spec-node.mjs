import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { paletteTable, variantWeights, VatData } from '../../assets/blender/runtime/humanoid-vat.ts';
import { riderFileFor } from '../occupants/index.js';
import { createStandbyLooks } from './standby.mjs';
import { createWalkingLooks } from './wardrobe.mjs';

const read = file => readFileSync(new URL('../../public/' + file, import.meta.url));
const original = JSON.parse(read('models/humanoid-vat.json'));

test('standby outfits stay with the selected riders without reshuffling the ordinary crowd', () => {
  const meta = structuredClone(original);
  const standby = createStandbyLooks(meta, [61, 60]);
  const vat = { palette: paletteTable(meta) };
  assert.equal(riderFileFor(21), riderFileFor(60));
  assert.equal(standby(vat, 21), undefined, 'an unselected walker with the same rig keeps her look');
  const before = createWalkingLooks(original.variants), after = createWalkingLooks(meta.variants);
  for (let id = 0; id < 100; id++) assert.deepEqual(after(id, .5), before(id, .5));
  const rows = paletteTable(original).rows;
  assert.deepEqual(vat.palette.rows.slice(0, rows.length), rows);
});

test('a different camera can select the same jacket, and unknown rigs and free drive need no rows', () => {
  const meta = structuredClone(original);
  const empty = createStandbyLooks(meta, []);
  const unknown = createStandbyLooks(meta, [31]);
  assert.equal(empty(null, 61), undefined);
  assert.equal(unknown(null, 31), undefined);
  assert.deepEqual(meta, original);
  const portrait = createStandbyLooks(meta, [21]);
  const vat = { palette: paletteTable(meta) };
  assert.ok(portrait(vat, 21));
  assert.equal(portrait(vat, 60), undefined);
});

test('both animated tiers match rig standing heights, dark boots, hair and dress or denim', () => {
  const meta = structuredClone(original);
  const standby = createStandbyLooks(meta, [61, 60]);
  const palette = paletteTable(meta);
  const idle = meta.clips.adult.find(c => c.name === 'idle');
  for (const lod of Object.values(meta.models.adult.lods)) {
    const data = new VatData(lod, read('models/' + lod.file));
    for (const id of [61, 60]) {
      const { variant, height, palette: row } = standby({ palette }, id);
      const body = meta.variants[variant], weights = variantWeights(meta, body);
      const colors = slot => palette.rows[row][meta.slots.indexOf(slot)];
      assert.equal(!!body.weights.skirt, id === 61);
      assert.equal(colors('bottom'), id === 61 ? '#231610' : '#474d50');
      assert.ok(body.weights.hair_bun && !body.weights.lanyard);
      assert.equal(colors('hair'), id === 61 ? meta.palette.hair.black : meta.palette.hair.dark_brown);
      assert.ok(parseInt(colors('shoes').slice(1, 3), 16) < 50);
      const glb = read(riderFileFor(id));
      const { nodes } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
      const target = nodes.find(n => n.extras?.heightM).extras.heightM;
      const ys = Array.from({ length: lod.vertexCount }, (_, v) => height * data.decode(idle, 0, weights, v).position[1]);
      assert.ok(Math.abs(Math.min(...ys)) < .001 && Math.abs(Math.max(...ys) - target) < .01);
    }
  }
});
