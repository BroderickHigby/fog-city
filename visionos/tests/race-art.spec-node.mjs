// The race's pictures that the web game paints on a canvas at run time (the NOS bottle's atlas and
// its roughness and metal map, the finish banner) are taken from the game's own drawing code in a
// browser (visionos/tools/capture-race-art.mjs) and committed. Here: they are still what that code
// makes (its source has not changed since), the files are the recorded ones, and they show what the
// game means them to show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRaceArt, raceArtStale, artInputs, gateSource, ART_FORMAT } from '../tools/capture-race-art.mjs';

const root = new URL('../../', import.meta.url);
const art = readRaceArt();

test('the committed race art was captured from the game\'s current drawing code', () => {
  assert.ok(art, 'run node visionos/tools/capture-race-art.mjs');
  assert.equal(art.record.format, ART_FORMAT);
  assert.equal(raceArtStale(), null);
  assert.deepEqual(art.record.inputs, artInputs());
  assert.deepEqual([...art.files.keys()].sort(), ['finish-banner.png', 'nos-boost-orm.png', 'nos-boost.png', 'nos-gold-orm.png', 'nos-gold.png']);
  for (const [name, bytes] of art.files) {
    // (a PNG: its signature, then the IHDR chunk with the width and height)
    assert.equal(bytes.toString('latin1', 1, 4), 'PNG', name);
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], art.record.images[name].size, name);
    assert.ok(bytes.length < 64 * 1024, `${name} is small (${bytes.length} bytes)`);
  }
  assert.deepEqual(art.record.images['nos-boost.png'].size, [512, 256]);
  assert.deepEqual(art.record.images['finish-banner.png'].size, [512, 64]);
});

test('the pictures show what the game draws: the bottle\'s paint and its NOS label twice round, FINISH on Dax\'s paint over the chequer', () => {
  const view = readFileSync(new URL('waterfront/race/pickups-view.js', root), 'utf8');
  // (the body's paint as pickups-view.js names it: gold, then the boost cell's blue)
  const paints = /g\.fillStyle = gold \? '(#[0-9a-f]{6})' : '(#[0-9a-f]{6})'; g\.fillRect\(0, 0, 512, 192\);/.exec(view);
  assert.ok(paints, 'the body paint line of pickups-view.js');
  const P = art.record.probes;
  assert.equal(P['nos-gold'].body, paints[1]);
  assert.equal(P['nos-boost'].body, paints[2]);
  for (const type of ['boost', 'gold']) {
    const p = P[`nos-${type}`];
    assert.ok(p.labelWhite > .3, `${type}: a white label panel (${p.labelWhite})`);
    assert.ok(p.labelRed > .04 && p.labelRed < .6, `${type}: red letters on it (${p.labelRed})`);
    assert.ok(Math.abs(p.labelRed - p.labelRedSecond) < .01, `${type}: the label twice round`);
    // the material the game gives the bottle: all from its maps, lit a little by its own picture, both sides
    const m = art.record.bottle[type];
    assert.deepEqual([m.colour, m.roughness, m.metalness, m.emissive, m.doubleSided], ['#ffffff', 1, 1, '#ffffff', true]);
    assert.ok(m.emissiveIntensity > 0 && m.emissiveIntensity <= .5);
    assert.ok(m.triangles > 400 && m.triangles < 1200, `${m.triangles} triangles a bottle`);
  }
  const gate = gateSource(), b = P['finish-banner'];
  assert.equal(b.block, gate.paint.toLowerCase(), 'the block behind the word is Dax\'s paint');
  assert.ok(gate.source.includes(`'${b.light}'`) && gate.source.includes(`'${b.dark}'`), 'the chequer\'s two colours are finishGate\'s');
  assert.ok(gate.source.includes("g.fillText('FINISH', 256, 33)"), 'the word');
  assert.ok(b.letters > .08 && b.letters < .6, `white letters on the block (${b.letters})`);
  assert.deepEqual([art.record.gate.posts, art.record.gate.height, art.record.gate.lift, art.record.gate.doubleSided, art.record.gate.unlit], [2, 1.1, 5.4, true, true]);
});
