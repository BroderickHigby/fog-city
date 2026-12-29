// The lane paint is there on every painted street, wherever the car is on it (a long road used to have
// paint near its middle only: the Great Highway at Pacheco and at Santiago was bare).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { createNeighborhoodMarkings } from './markings.js';
import { paintRuns } from './paint-runs.mjs';

const source = JSON.parse(fs.readFileSync(new URL('../public/tiles/sf/roads.json', import.meta.url)));
const lengthOf = points => points.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
const pointAt = (points, s) => {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= l || i === points.length - 1) return [a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l];
    s -= l;
  }
};
const scene = () => { const meshes = new Set(); return { meshes, add(m) { meshes.add(m); m.removeFromParent = () => meshes.delete(m); } }; };
/** Painted points (stripe corners) of what is drawn now. */
const painted = s => [...s.meshes].flatMap(m => { const p = m.geometry.attributes.position; return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getZ(i)]); });

test('a car on any part of a long road has lane paint round it', () => {
  const long = source.edges.filter(e => ['arterial', 'collector'].includes(e.kind) && lengthOf(e.points) > 400 && (e.lanes > 1 || !e.oneway));
  assert.ok(long.length > 40, String(long.length));
  const bare = [];
  for (const e of long) {
    const s = scene(), update = createNeighborhoodMarkings(s, { streets: [] }, { edges: [e] }, () => 0), length = lengthOf(e.points);
    for (let at = 60; at < length - 60; at += 100) {
      const [x, z] = pointAt(e.points, at);
      update({ x, z });
      if (!painted(s).some(p => Math.hypot(p[0] - x, p[1] - z) < 14)) bare.push(`${e.name} ${e.id} at ${at} m`);
    }
  }
  assert.deepEqual(bare, []);
});

test('the runs of a road follow each other, and a city block stays in one piece', () => {
  for (const e of source.edges) {
    const runs = paintRuns(e.points), length = lengthOf(e.points);
    assert.equal(runs[0].from, -Infinity); assert.equal(runs.at(-1).to, Infinity);
    for (let i = 1; i < runs.length; i++) assert.equal(runs[i].from, runs[i - 1].to);
    if (length <= 375) assert.equal(runs.length, 1);
  }
});

test('cutting a road into runs paints each stripe once and moves none', () => {
  const e = source.edges.find(r => r.id === 'c7553000'), all = new Map();
  const s = scene(), update = createNeighborhoodMarkings(s, { streets: [] }, { edges: [e] }, () => 0);
  const length = lengthOf(e.points);
  const add = () => { for (const m of s.meshes) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 4) all.set(p.getX(i).toFixed(2) + ',' + p.getZ(i).toFixed(2), (all.get(p.getX(i).toFixed(2) + ',' + p.getZ(i).toFixed(2)) ?? new Set()).add(m)); } };
  for (let at = 0; at < length; at += 50) { const [x, z] = pointAt(e.points, at); update({ x, z }); 
    const now = new Map(); for (const m of s.meshes) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 4) { const k = p.getX(i).toFixed(2) + ',' + p.getZ(i).toFixed(2); assert.ok(!now.has(k), 'painted twice ' + k); now.set(k, 1); } } add(); }
  // Two yellow lines in pieces of 10 m from end to end, as one uncut road has them.
  assert.ok(Math.abs(all.size - 2 * Math.ceil((length - 23) / 10)) <= 2, `${all.size} pieces on ${length.toFixed(0)} m`);
});
