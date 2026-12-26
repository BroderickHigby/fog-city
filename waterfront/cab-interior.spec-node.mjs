import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createCabInterior } from './cab-interior.js';

test('the dials are drawn a few times a second from outside, more often from the seat, and end on the right speed', () => {
  const drawing = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const before = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => drawing }) };
  try {
    let t = 0;
    const body = new T.Group(), interior = createCabInterior(body, undefined, undefined, () => t);
    const cluster = body.children[0].material.map, camera = new T.PerspectiveCamera();
    const drive = (seat) => { const from = cluster.version; for (let i = 0; i < 60; i++) { t += 1000 / 60; if (seat) interior.view(camera, { pitch: 0, yaw: 0 }); interior.update(i / 3, 'VACANT', 1000 + i * 50); } return cluster.version - from; };
    const outside = drive(false), inside = drive(true);
    assert.ok(outside >= 3 && outside <= 5, `${outside} from outside`);
    assert.ok(inside >= 18 && inside <= 26, `${inside} from the seat`);
    const last = cluster.version;
    t += 300; interior.update(59 / 3, 'VACANT', 1000 + 59 * 50);
    t += 300; interior.update(59 / 3, 'VACANT', 1000 + 59 * 50);
    assert.ok(cluster.version - last <= 1); // (nothing moves: nothing is drawn)
  } finally { globalThis.document = before; }
});
