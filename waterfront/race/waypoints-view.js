// Race Dax: the waypoints drawn (waypoints.mjs places them) and their HUD. Shown only in a race.
// Four instanced draws (the turn boards, their posts, the posts' base plates and reflective bands, the gates); the boards
// and gates emissive (unlit, untouched by fog, so they read
// by day, at night, in fog and in the wet), no shadows, no colliders, each owned by
// cullStaticInstances(mesh, passCullFor(scene)). The HUD: the next turn ("Left · 120 m") and, off the
// course, an arrow back to it.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cullStaticInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { WAYPOINTS, courseCorners, cornerBoards, courseGates, turnWarning, backToCourse } from './waypoints.mjs';
import { circleBlocked, segmentBlocked } from '../../src/sim/world.ts';

/** A board: a dark panel, an amber rim and two bright chevrons pointing right (mirrored for a left turn). */
function boardTexture() {
  const c = globalThis.document?.createElement('canvas');
  if (!c) return null;
  c.width = 256; c.height = 168;
  const g = c.getContext('2d');
  g.fillStyle = '#10141a'; g.fillRect(6, 6, 244, 156);
  g.strokeStyle = '#ffb020'; g.lineWidth = 10; g.strokeRect(10, 10, 236, 148);
  g.fillStyle = '#ffd23a';
  for (const x0 of [52, 128]) {
    g.beginPath(); g.moveTo(x0, 34); g.lineTo(x0 + 44, 34); g.lineTo(x0 + 92, 84); g.lineTo(x0 + 44, 134); g.lineTo(x0, 134); g.lineTo(x0 + 48, 84); g.closePath(); g.fill();
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** A gate: a translucent band with three chevrons pointing up (straight on), cyan. */
function gateTexture() {
  const c = globalThis.document?.createElement('canvas');
  if (!c) return null;
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  const band = g.createLinearGradient(0, 0, 0, 128);
  band.addColorStop(0, 'rgba(8,30,40,0)'); band.addColorStop(.25, 'rgba(8,30,40,.55)'); band.addColorStop(.75, 'rgba(8,30,40,.55)'); band.addColorStop(1, 'rgba(8,30,40,0)');
  g.fillStyle = band; g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#7fe8ff';
  for (const x of [128, 256, 384]) {
    g.beginPath(); g.moveTo(x - 46, 100); g.lineTo(x, 30); g.lineTo(x + 46, 100); g.lineTo(x + 26, 100); g.lineTo(x, 62); g.lineTo(x - 26, 100); g.closePath(); g.fill();
  }
  g.fillRect(24, 112, 464, 5);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
  return t;
}
const unlit = (map, opacity = 1) => new T.MeshBasicMaterial({ map, transparent: true, opacity, side: T.DoubleSide, toneMapped: false, fog: false, depthWrite: false });

function hudElement(doc, id, css) {
  const el = doc.createElement('div');
  el.id = id; el.hidden = true; el.setAttribute('role', 'status');
  el.style.cssText = css;
  doc.body.append(el);
  return el;
}
/** The turn line's place (CSS px from the top): at least `top`, 8 px under a shown caption, and on a phone
 * (width <= `phone`) 8 px under the position line; "Back to the course" goes `back` px under it. */
export const TURN_LINE = Object.freeze({ top: 58, gap: 8, back: 46, phone: 640 });
/** caption, status: the bottom (px) of Dax's caption and of the position line, 0 when not shown; width: the view's. */
export function turnLineTop({ caption = 0, status = 0, width = 1024 } = {}) {
  const L = TURN_LINE;
  return Math.round(Math.max(L.top, caption > 0 ? caption + L.gap : 0, width <= L.phone && status > 0 ? status + L.gap : 0));
}
const ARROW = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 2 L20 12 L15 12 L15 22 L9 22 L9 12 L4 12 Z" fill="currentColor"/></svg>';

/**
 * createWaypoints({ scene, route, world, ground, from, to }): built once for the course from `from`
 * to `to`; update(dt, { racing, s (the race's counted metre), car, speed }) each frame.
 */
export function createWaypoints({ scene, route, world, ground, from, to, camera = null, laps = 1, lapLength = 0 }) {
  const inside = world ? (x, z, r) => circleBlocked(world, x, z, r) : () => false;
  const seen = world ? (ax, az, ay, bx, bz, by) => {
    const y = (ay + by) / 2;
    return !segmentBlocked(world, ax, az, bx, bz, { bottom: Math.min(ay, by), top: Math.max(ay, by) + 0.2 }) || !segmentBlocked(world, ax, az, bx, bz, { bottom: y - 0.1, top: y + 0.1 });
  } : () => true;
  const corners = courseCorners(route, from, to);
  // (the next lap's turns too, for the warning at the end of a lap)
  const lapCorners = lapLength > 0 && laps > 1 ? [...corners, ...corners.map((c) => ({ ...c, s: c.s + lapLength }))] : corners;
  const boards = corners.flatMap((c, i) => cornerBoards(route, c, { inside, seen, ground, prev: i ? corners[i - 1].s : from }).map((b) => ({ ...b, corner: i })));
  const gates = courseGates(route, from, to, corners);
  const registry = scene?.isScene ? passCullFor(scene) : null;
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), sc = new T.Vector3(), up = new T.Vector3(0, 1, 0), col = new T.Color();
  const B = WAYPOINTS.board, G = WAYPOINTS.gate;
  const boardMesh = new T.InstancedMesh(new T.PlaneGeometry(B.w, B.h), unlit(boardTexture()), Math.max(1, boards.length));
  boardMesh.name = 'race:turn-boards';
  boards.forEach((b, i) => {
    // (the plane's face looks along +z: turned to look along the board's heading; a left turn mirrors the arrows)
    q.setFromAxisAngle(up, -b.heading + Math.PI);
    p.set(b.x, b.ground + b.y, b.z); sc.set(b.side > 0 ? 1 : -1, 1, 1);
    boardMesh.setMatrixAt(i, m.compose(p, q, sc));
    boardMesh.setColorAt(i, col.setRGB(1, 1, 1));
  });
  boardMesh.count = boards.length;
  // The boards' posts (one draw): two galvanised round poles (0.24 m) under each board, from the ground to
  // its lower edge, so a raised board reads as a sign beside the road, not a wall across it. Lit metal.
  const postGeo = mergeGeometries([-1, 1].map((k) => new T.CylinderGeometry(.12, .12, 1, 10, 1, true).translate(k * (B.w / 2 - .55), .5, 0)));
  const postMesh = new T.InstancedMesh(postGeo, new T.MeshStandardMaterial({ color: '#8b939b', metalness: .7, roughness: .45 }), Math.max(1, boards.length));
  // Their fittings (one draw, not stretched with the pole): a square base plate on the ground and a
  // reflective band (white over amber, unlit so it shows in the lights at night) 0.9 to 1.3 m up.
  const fitGeo = mergeGeometries([-1, 1].flatMap((k) => {
    const x = k * (B.w / 2 - .55);
    const paint = (geo, hex) => { const c = new T.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); geo.setAttribute('color', new T.BufferAttribute(a, 3)); return geo; };
    return [paint(new T.BoxGeometry(.62, .05, .62).translate(x, .025, 0), '#3a3f45'),
      paint(new T.CylinderGeometry(.13, .13, .2, 10, 1, true).translate(x, 1.2, 0), '#f4f7fa'),
      paint(new T.CylinderGeometry(.13, .13, .2, 10, 1, true).translate(x, .98, 0), '#ffb020')];
  }));
  const fitMesh = new T.InstancedMesh(fitGeo, new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), Math.max(1, boards.length));
  fitMesh.name = 'race:turn-post-fittings';
  postMesh.name = 'race:turn-posts';
  const placePost = (i, k) => {
    const b = boards[i], len = Math.max(.01, b.y - B.h / 2);
    q.setFromAxisAngle(up, -b.heading + Math.PI);
    p.set(b.x, b.ground, b.z); sc.set(k, len * k, k);
    postMesh.setMatrixAt(i, k < .02 ? m.makeScale(0, 0, 0) : m.compose(p, q, sc));
    // (the band shows only when the pole is long enough to carry it)
    sc.set(k, k, k);
    fitMesh.setMatrixAt(i, k < .02 ? m.makeScale(0, 0, 0) : m.compose(p, q, sc));
  };
  boards.forEach((_, i) => placePost(i, 1));
  postMesh.count = boards.length; fitMesh.count = boards.length;
  const gateMesh = new T.InstancedMesh(new T.PlaneGeometry(G.w, G.h), unlit(gateTexture()), Math.max(1, gates.length));
  gateMesh.name = 'race:gates';
  gates.forEach((g, i) => {
    q.setFromAxisAngle(up, -g.heading + Math.PI);
    p.set(g.x, ground(g.x, g.z) + G.y, g.z); sc.set(1, 1, 1);
    gateMesh.setMatrixAt(i, m.compose(p, q, sc));
    gateMesh.setColorAt(i, col.setRGB(.45, .45, .45));
  });
  gateMesh.count = gates.length;
  for (const mesh of [boardMesh, gateMesh, postMesh, fitMesh]) {
    mesh.castShadow = false; mesh.receiveShadow = false; mesh.visible = false; mesh.renderOrder = 3;
    scene.add(mesh);
    if (registry) cullStaticInstances(mesh, registry);
  }
  const doc = globalThis.document;
  // (review 2026-11-30: the turn line sits high, under the standings, so it never covers the boards at 40 m)
  const turnEl = doc ? hudElement(doc, 'race-turn', 'position:fixed;left:50%;top:58px;transform:translateX(-50%);z-index:20;display:flex;align-items:center;gap:8px;padding:6px 14px 6px 10px;border-radius:6px;background:rgba(16,20,26,.82);color:#ffd23a;font:700 18px/1.1 system-ui,sans-serif;border-bottom:2px solid #ffb020;pointer-events:none') : null;
  const backEl = doc ? hudElement(doc, 'race-back', 'position:fixed;left:50%;top:104px;transform:translateX(-50%);z-index:20;display:flex;align-items:center;gap:8px;padding:6px 14px 6px 10px;border-radius:6px;background:rgba(40,12,12,.85);color:#ffd0c8;font:700 16px/1.1 system-ui,sans-serif;border-bottom:2px solid #ff5b5b;pointer-events:none') : null;
  let next = -1, shown = false, lastTurn = '', lastBack = '', placeAge = 0;
  // (repair 2026-11-30: the turn line goes under Dax's caption when one shows and, on a phone, under the
  // position line at the right; "Back to the course" sits 46 px under the turn line)
  const bottomOf = (id) => {
    const el = doc?.getElementById?.(id);
    if (!el || el.hidden) return 0;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r.bottom : 0;
  };
  const placeHud = () => {
    if (!doc) return;
    const top = turnLineTop({ caption: bottomOf('race-caption'), status: bottomOf('race-status'), width: globalThis.innerWidth ?? 1024 });
    if (turnEl && turnEl.style.top !== top + 'px') turnEl.style.top = top + 'px';
    if (backEl && backEl.style.top !== top + TURN_LINE.back + 'px') backEl.style.top = top + TURN_LINE.back + 'px';
  };
  // (a board the camera comes near shrinks away, so a board never fills the view as the chase
  // camera swings out through a turn: whole from WAYPOINTS.near[1] m, gone at near[0] m)
  const boardScale = new Float32Array(boards.length).fill(1), eye = new T.Vector3();
  const placeBoard = (i, k) => {
    const b = boards[i];
    q.setFromAxisAngle(up, -b.heading + Math.PI);
    p.set(b.x, b.ground + b.y, b.z); sc.set((b.side > 0 ? 1 : -1) * k, k, k);
    boardMesh.setMatrixAt(i, k < .02 ? m.makeScale(0, 0, 0) : m.compose(p, q, sc));
  };
  const info = { corners: corners.length, boards: boards.length, gates: gates.length, raised: boards.filter((b) => b.y > B.y).length, next: -1, turn: null, back: null };

  return {
    corners, boards, gates, info: () => ({ ...info, shown }),
    /** Each frame. s: the race's counted metre; car: the player's car; racing: the race runs (else all hidden). */
    update(dt, { racing = false, s = 0, car = null, speed = 0, best = s } = {}) {
      if (shown !== racing) { shown = racing; boardMesh.visible = gateMesh.visible = postMesh.visible = fitMesh.visible = racing; }
      if (!racing) {
        if (turnEl && !turnEl.hidden) turnEl.hidden = true;
        if (backEl && !backEl.hidden) backEl.hidden = true;
        info.turn = info.back = null;
        return;
      }
      if (camera) {
        camera.getWorldPosition(eye);
        const [lo, hi] = WAYPOINTS.near;
        for (let i = 0; i < boards.length; i++) {
          const b = boards[i], d = Math.hypot(b.x - eye.x, b.ground + b.y - eye.y, b.z - eye.z);
          const k = d >= hi ? 1 : d <= lo ? 0 : (d - lo) / (hi - lo);
          if (Math.abs(k - boardScale[i]) > .02 || (k === 1) !== (boardScale[i] === 1)) { boardScale[i] = k; placeBoard(i, k); placePost(i, k); }
        }
      }
      // Gates: the next one bright, the ones after it dim, the passed ones gone.
      // (a closed course: the boards and gates of one lap, met again each lap)
      const sl = lapLength > 0 ? from + (((s - from) % lapLength) + lapLength) % lapLength : s;
      const n = gates.findIndex((g) => g.s > sl);
      if (n !== next) {
        next = n; info.next = n;
        gates.forEach((g, i) => {
          if (i < n || n < 0) gateMesh.setMatrixAt(i, m.makeScale(0, 0, 0));
          else { q.setFromAxisAngle(up, -g.heading + Math.PI); p.set(g.x, ground(g.x, g.z) + G.y, g.z); sc.set(1, 1, 1); gateMesh.setMatrixAt(i, m.compose(p, q, sc)); }
          gateMesh.setColorAt(i, i === n ? col.setRGB(1, 1, 1) : col.setRGB(.42, .42, .42));
        });
      }
      // The next turn on the HUD, from 4 s of travel before it.
      const w = turnWarning(lapCorners, sl, speed);
      info.turn = w?.text ?? null;
      if (turnEl) {
        const key = w ? w.text + w.side : '';
        if (key !== lastTurn) {
          lastTurn = key;
          turnEl.hidden = !w;
          if (w) turnEl.innerHTML = `<span style="display:inline-flex;transform:rotate(${(Math.max(-1.6, Math.min(1.6, w.angle)) * 180 / Math.PI).toFixed(0)}deg)">${ARROW}</span><span>${w.text}</span>`;
          if (w) { placeHud(); placeAge = 0; }
        }
      }
      // Off the course: an arrow back to it.
      const b = car ? backToCourse(route, car, best) : null;
      info.back = b && { bearing: b.bearing, dist: b.dist };
      if (backEl) {
        const key = b ? Math.round(b.bearing * 12) + ':' + Math.round(b.dist / 5) : '';
        if (key !== lastBack) {
          lastBack = key;
          backEl.hidden = !b;
          if (b) backEl.innerHTML = `<span style="display:inline-flex;transform:rotate(${(b.bearing * 180 / Math.PI).toFixed(0)}deg)">${ARROW}</span><span>Back to the course · ${Math.round(b.dist)} m</span>`;
          if (b) { placeHud(); placeAge = 0; }
        }
      }
      // (a caption can come or go while a line shows: measure again 4 times a second)
      if ((w || b) && (placeAge += dt) > .25) { placeAge = 0; placeHud(); }
    },
  };
}
