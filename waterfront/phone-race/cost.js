// What does each part of the picture cost on this device? A test (`?drive=1&cost=1`); nothing of it runs in the game.
// At some places of the street it draws the same picture again and again: as it is, and with one part in one flat tone,
// left out, or without one kind of work. After every few pictures it reads one pixel back, so the time is the graphics
// chip's own and not the screen's 60 a second. Each place gives one line: the picture's time, and what each change saves.
import * as T from 'three';

export const PLACES = Object.freeze([120, 900, 1650, 2300, 3000, 3400, 4000, 4700]);
/** The parts, by the names of their materials. */
export const PARTS = Object.freeze({
  road: /^(phone-asphalt|fc:road|fc:road-uv|finish-line)$/, ground: /^fc:ground$/, walls: /^(fc:building-flat|phone-far)$/, fronts: /^phone-fronts$/,
  walks: /^phone:(solid2?|over)$/, leaves: /^(phone:leaf|phone-palm)$/, sky: /^(sky|far-land|bay)$/, decals: /^phone:(decal|glass)$/, people: /^phone-people$/, streetcar: /^phone-(streetcar|tracks)$/,
});
const GONE = new Set(['sky', 'leaves', 'people', 'streetcar']); // (left out; the others are drawn in one flat tone)

/** The same shape in one flat tone, or null where that would not be the same shape (its program moves the corners). */
function plain(material, kept) {
  if (material.isShaderMaterial || material.userData.moves) return null;
  const key = [material.side, material.vertexColors, material.transparent, material.depthWrite, material.polygonOffset, material.polygonOffsetFactor, material.polygonOffsetUnits].join();
  if (!kept.has(key)) kept.set(key, new T.MeshBasicMaterial({ color: '#8a8780', side: material.side, transparent: material.transparent, opacity: material.transparent ? .5 : 1, depthWrite: material.depthWrite, polygonOffset: material.polygonOffset, polygonOffsetFactor: material.polygonOffsetFactor, polygonOffsetUnits: material.polygonOffsetUnits }));
  return kept.get(key);
}

export async function measureCost({ renderer, scene, camera, lookAt, trace, view, pictures = 10, rounds = 2, places = PLACES, rest = () => new Promise(requestAnimationFrame) }) {
  const gl = renderer.getContext(), pixel = new Uint8Array(4), kept = new Map(), meshes = [];
  scene.traverse((o) => { if (o.isMesh && !Array.isArray(o.material)) meshes.push(o); });
  const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  // (flush: every picture goes to the chip on its own; in one bundle the chip could leave out what the next one covers)
  const draw = () => { renderer.render(scene, camera); gl.flush(); };
  const time = (n = pictures) => { draw(); wait(); const from = performance.now(); for (let i = 0; i < n; i++) draw(); wait(); return (performance.now() - from) / n; };
  // Each change: what to do, and how to undo it.
  const flat = (test) => () => { const was = meshes.filter((o) => test(o.material)).map((o) => [o, o.material]); for (const [o, m] of was) { const p = plain(m, kept); if (p) o.material = p; } return () => { for (const [o, m] of was) o.material = m; }; };
  const gone = (test) => () => { const was = meshes.filter((o) => o.visible && test(o)); for (const o of was) o.visible = false; return () => { for (const o of was) o.visible = true; }; };
  const changes = {
    nothing: () => () => {},
    ...Object.fromEntries(Object.entries(PARTS).map(([name, re]) => [name, GONE.has(name) ? gone((o) => re.test(o.material.name)) : flat((m) => re.test(m.name))])),
    everything: flat(() => true),
    // (the shadow's own picture, and then reading it at every pixel too)
    casters: () => { const was = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; return () => { renderer.shadowMap.autoUpdate = was; }; },
    shadows: () => { const was = renderer.shadowMap.autoUpdate, list = meshes.filter((o) => o.receiveShadow); renderer.shadowMap.autoUpdate = false; for (const o of list) o.receiveShadow = false; return () => { renderer.shadowMap.autoUpdate = was; for (const o of list) o.receiveShadow = true; }; },
    skylight: () => { const was = scene.environment; scene.environment = null; return () => { scene.environment = was; }; },
    half: () => { const was = view.pixels; view.pixels = was / 2; return () => { view.pixels = was; }; },
  };
  const table = places.map((s) => ({ s, base: [], ...Object.fromEntries(Object.keys(changes).map((k) => [k, []])) }));
  for (let round = 0; round <= rounds; round++) { // (the first round only makes the programs)
    for (const [name, change] of Object.entries(changes)) {
      for (const row of table) {
        lookAt(row.s);
        const before = time(round ? pictures : 1), undo = change(), with_ = time(round ? pictures : 1); undo();
        const after = time(round ? pictures : 1);
        if (round) { row.base.push(before, after); row[name].push((before + after) / 2 - with_); }
        await rest();
      }
      trace.step('cost', { round, change: name });
    }
  }
  const middle = (l) => { const a = [...l].sort((p, q) => p - q), m = a.length >> 1; return +(a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2).toFixed(1); };
  const rows = table.map(({ s, base, ...rest }) => ({ s, ms: middle(base), ...Object.fromEntries(Object.entries(rest).map(([k, l]) => [k, middle(l)])) }));
  for (const row of rows) trace.step('cost', { kpx: Math.round(view.pixels / 1000), ...row });
  kept.forEach((m) => m.dispose());
  return rows;
}
