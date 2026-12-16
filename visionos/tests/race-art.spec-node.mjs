// The race's pictures that the web game paints on a canvas at run time (the NOS bottle's atlas and
// its roughness and metal map, the finish banner, the turn board and the arrow gate) are taken from the game's own drawing code in a
// browser (visionos/tools/capture-race-art.mjs) and committed. Here: they are still what that code
// makes (its source has not changed since), the files are the recorded ones, and they show what the
// game means them to show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRaceArt, raceArtStale, artInputs, gateSource, tagSource, ART_FORMAT } from '../tools/capture-race-art.mjs';

const root = new URL('../../', import.meta.url);
const art = readRaceArt();

test('the committed race art was captured from the game\'s current drawing code', async () => {
  assert.ok(art, 'run node visionos/tools/capture-race-art.mjs');
  assert.equal(art.record.format, ART_FORMAT);
  assert.equal(raceArtStale(), null);
  assert.deepEqual(art.record.inputs, artInputs());
  const { FIELD } = await import('../../waterfront/race/field.mjs');
  assert.deepEqual([...art.files.keys()].sort(), ['arrow-board.png', 'arrow-gate.png', 'finish-banner.png', 'nos-boost-orm.png', 'nos-boost.png', 'nos-gold-orm.png', 'nos-gold.png', ...FIELD.map((f) => `tag-${f.id}.png`)].sort());
  for (const [name, bytes] of art.files) {
    // (a PNG: its signature, then the IHDR chunk with the width and height)
    assert.equal(bytes.toString('latin1', 1, 4), 'PNG', name);
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], art.record.images[name].size, name);
    assert.ok(bytes.length < 64 * 1024, `${name} is small (${bytes.length} bytes)`);
  }
  assert.deepEqual(art.record.images['nos-boost.png'].size, [512, 256]);
  assert.deepEqual(art.record.images['finish-banner.png'].size, [512, 64]);
  assert.deepEqual(art.record.images['arrow-board.png'].size, [256, 168]);
  assert.deepEqual(art.record.images['arrow-gate.png'].size, [512, 128]);
});

test('the rivals\' name tags are the game\'s: each name in white on a dark panel with its driver\'s paint down the edge, a sprite over the car', async () => {
  const { FIELD } = await import('../../waterfront/race/field.mjs');
  const tag = tagSource(), P = art.record.probes;
  // (the panel and the edge as nameTag paints them, and the sprite's size)
  assert.ok(tag.source.includes("g.fillStyle = 'rgba(16,18,22,.78)'; g.fillRect(0, 8, 256, 48);") && tag.source.includes('g.fillStyle = colour; g.fillRect(0, 8, 8, 48);'), 'the panel and the paint edge');
  assert.ok(tag.source.includes("g.fillStyle = '#ffffff'; g.font = '600 26px system-ui, sans-serif';"), 'white letters');
  const size = /s\.scale\.set\(([\d.]+), ([\d.]+), 1\);/.exec(tag.source);
  assert.deepEqual([art.record.tag.width, art.record.tag.height], [Number(size[1]), Number(size[2])]);
  assert.deepEqual([art.record.tag.width, art.record.tag.height, art.record.tag.lift], [2.6, .65, 2.05]);
  // how the game draws it: a sprite the size it is in the world, see-through, behind what stands in front of it
  const L = art.record.tag;
  assert.deepEqual([L.sprite, L.sizeAttenuation, L.transparent, L.depthWrite, L.depthTest], [true, true, true, false, true]);
  assert.deepEqual(Object.keys(art.record.tags), FIELD.map((f) => f.id));
  for (const f of FIELD) {
    const p = P[`tag-${f.id}`];
    assert.deepEqual(art.record.tags[f.id], { name: f.name, paint: f.paint });
    assert.deepEqual(art.record.images[`tag-${f.id}.png`].size, [256, 64]);
    assert.equal(p.bar, f.paint.toLowerCase(), `${f.name}: the driver's paint down the edge`);
    // (16, 18, 22 at .78: the canvas keeps it premultiplied, so a channel can come back one lower)
    for (const [got, want] of [[p.panel.slice(1, 3), 16], [p.panel.slice(3, 5), 18], [p.panel.slice(5, 7), 22]]) assert.ok(Math.abs(parseInt(got, 16) - want) <= 1, `${f.name}: the dark panel (${p.panel})`);
    assert.ok(Math.abs(p.panelAlpha - .78 * 255) <= 1, `${f.name}: the panel's .78`);
    assert.ok(p.clearTop === 1 && p.clearBottom === 1, `${f.name}: clear over and under the panel`);
    assert.ok(p.letters > .02 && p.letters < .4, `${f.name}: white letters (${p.letters})`);
  }
});

test('the arrows are the game\'s: a turn board\'s two chevrons on its dark panel, an arrow gate\'s three over a clear band, both unlit and floating', async () => {
  const view = readFileSync(new URL('waterfront/race/waypoints-view.js', root), 'utf8');
  const { WAYPOINTS } = await import('../../waterfront/race/waypoints.mjs');
  const P = art.record.probes, A = art.record.arrows;
  // (the colours as waypoints-view.js names them: the board's panel, rim and chevrons, the gate's chevrons)
  const board = /g\.fillStyle = '(#[0-9a-f]{6})'; g\.fillRect\(6, 6, 244, 156\);\n\s*g\.strokeStyle = '(#[0-9a-f]{6})'; g\.lineWidth = 10; g\.strokeRect\(10, 10, 236, 148\);\n\s*g\.fillStyle = '(#[0-9a-f]{6})';/.exec(view);
  assert.ok(board, 'the board\'s paint lines of waypoints-view.js');
  assert.deepEqual([P['arrow-board'].panel, P['arrow-board'].rim, P['arrow-board'].chevron, P['arrow-board'].chevronTip], [board[1], board[2], board[3], board[3]]);
  assert.equal(P['arrow-board'].clearCorner, 1, 'nothing is drawn outside the panel');
  const gate = /g\.fillStyle = band; g\.fillRect\(0, 0, 512, 128\);\n\s*g\.fillStyle = '(#[0-9a-f]{6})';/.exec(view);
  assert.ok(gate, 'the gate\'s paint lines of waypoints-view.js');
  assert.deepEqual([P['arrow-gate'].chevron, P['arrow-gate'].bar], [gate[1], gate[1]]);
  assert.ok(P['arrow-gate'].clearTop === 1 && P['arrow-gate'].band > .9, 'a half-clear band that fades out at its edges');
  // How the game draws them: quads of the waypoints' own sizes, unlit, seen from both sides, with no shadow.
  const B = A['arrow-board.png'], G = A['arrow-gate.png'];
  assert.deepEqual([B.mesh, B.width, B.height], ['race:turn-boards', WAYPOINTS.board.w, WAYPOINTS.board.h]);
  assert.deepEqual([G.mesh, G.width, G.height], ['race:gates', WAYPOINTS.gate.w, WAYPOINTS.gate.h]);
  for (const look of [B, G]) assert.deepEqual([look.unlit, look.doubleSided, look.transparent, look.opacity, look.depthWrite, look.toneMapped, look.fog, look.castShadow, look.instanced], [true, true, true, 1, false, false, false, false, true]);
  // (the stand-in course the pictures were taken over turns right once: its boards were made, pointing right)
  assert.deepEqual(A.course, { corners: 1, boards: 4, gates: 2, side: 1 });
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
