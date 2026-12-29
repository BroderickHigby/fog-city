// Playground markers in the world: a light column in the kind's colour (it reads from the street and from
// 800 m up in the air), a ring on the road and a round badge with the kind's letter and the name. During a
// run: a gold target column (the crest, the next drop, the camera) and the drift zone's ring.
import * as T from 'three';
import { KINDS } from './challenges.mjs';
import { AIR_LITE } from '../air-perf/lite.js';
import { beamGeometry, createBeam, updateBeam } from '../light-beam.js';

const COLUMN_H = 70;

function badgeTexture(kind, name) {
  const k = KINDS[kind], c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(15,26,29,.86)';
  g.beginPath(); g.roundRect(4, 28, 504, 104, 52); g.fill();
  g.fillStyle = k.colour;
  g.beginPath(); g.arc(80, 80, 62, 0, Math.PI * 2); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#16272b'; g.stroke();
  g.fillStyle = '#16272b'; g.font = '800 72px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(k.glyph, 80, 84);
  // (a long name in smaller letters, so that it is never cut)
  g.textAlign = 'left'; g.fillStyle = '#f8f1df'; g.font = '700 38px system-ui,sans-serif';
  const wide = g.measureText(name).width;
  if (wide > 330) g.font = `700 ${Math.floor(38 * 330 / wide)}px system-ui,sans-serif`;
  g.fillText(name, 158, 66);
  g.fillStyle = k.colour; g.font = '600 26px system-ui,sans-serif';
  g.fillText(k.label.toUpperCase(), 160, 106);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Stands in for a badge's picture until the badge is first shown: most of the city's markers are never met in one drive. */
const NO_BADGE = new T.DataTexture(new Uint8Array(4), 1, 1);
NO_BADGE.colorSpace = T.SRGBColorSpace;
NO_BADGE.needsUpdate = true;

function ringMaterial(colour, opacity) {
  // (air-perf 2: additive and no depth write, so one pass over both sides adds up to the same light as
  // three's back-then-front two passes: half the draws)
  return new T.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, forceSinglePass: AIR_LITE });
}

export function createPlaygroundView(scene, ground) {
  const root = new T.Group();
  root.name = 'playground';
  // (?trailer=... films the city, and the App Store screenshots of the apps (?perf&storeShot=...,
  // macos/Sources/StoreShots.swift) show it: the challenge columns and rings stay out of the picture)
  const page = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  if (page && (page.has('trailer') || (page.has('perf') && page.has('storeShot')))) root.visible = false;
  scene.add(root);
  const beamGeo = beamGeometry(COLUMN_H);
  const ringGeo = new T.RingGeometry(4.2, 5.4, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const markers = new Map();

  function addMarker(ch) {
    const k = KINDS[ch.kind], y = ground(ch.start.x, ch.start.z);
    const g = new T.Group();
    g.name = 'playground-marker:' + ch.id;
    g.position.set(ch.start.x, y, ch.start.z);
    const beam = createBeam(beamGeo, k.colour);
    const ring = new T.Mesh(ringGeo, ringMaterial(k.colour, 0.8));
    ring.position.y = 0.12;
    const badge = new T.Sprite(new T.SpriteMaterial({ map: NO_BADGE, transparent: true, depthWrite: false, fog: false }));
    badge.center.set(0.16, 0);
    badge.position.y = 5;
    // (air-perf 2: a marker out of view costs no draw)
    for (const m of [beam, ring]) { m.renderOrder = 5; m.frustumCulled = AIR_LITE; }
    badge.renderOrder = 6;
    g.add(beam, ring, badge);
    root.add(g);
    markers.set(ch.id, { g, beam, ring, badge, y, picture: () => badgeTexture(ch.kind, ch.name) });
  }

  // During a run: the target column (gold) and a zone ring (a drift zone).
  const target = new T.Group();
  const targetBeam = createBeam(beamGeo, '#ffb52e');
  const targetRing = new T.Mesh(ringGeo, ringMaterial('#ffd36b', 0.9));
  targetRing.position.y = 0.15;
  target.add(targetBeam, targetRing);
  target.visible = false;
  root.add(target);
  let zone = null;

  function setZone(center, radius, colour) {
    if (zone) { root.remove(zone); zone.geometry.dispose(); zone = null; }
    if (!center) return;
    const geo = new T.RingGeometry(radius - 1.2, radius, 96);
    geo.rotateX(-Math.PI / 2);
    zone = new T.Mesh(geo, ringMaterial(colour, 0.75));
    zone.position.set(center.x, ground(center.x, center.z) + 0.3, center.z);
    zone.renderOrder = 5;
    zone.frustumCulled = false;
    root.add(zone);
  }

  let clock = 0;
  /** Each frame: `eye` the camera position; `active` the running challenge's id (its own marker hides) or null; `hidden` all markers off;
   * `quiet` (a fare is on): the light columns off, so the fare's own column is the one light that says where to go (owner,
   * 2026-12-03: "a large light comes up in front of me but doesn't direct where i need to go"); the rings and badges stay. */
  function update(dt, eye, { active = null, hidden = false, targetAt = null, quiet = false } = {}) {
    clock += dt;
    let drew = false;
    for (const [id, m] of markers) {
      const d = Math.hypot(m.g.position.x - eye.x, m.g.position.z - eye.z), air = eye.y - m.y;
      m.g.visible = !hidden && !active && d < 2600;
      if (!m.g.visible) continue;
      // (the badge keeps a readable size near and far)
      const s = Math.max(5, Math.min(60, d * 0.045));
      m.badge.scale.set(s * 3.2, s, 1);
      m.badge.position.y = 5 + Math.min(40, d * 0.02);
      if (quiet) m.beam.visible = false; else updateBeam(m.beam, Math.hypot(d, air), { opacity: 0.75 });
      // (owner, 2026-12-24: the name badges piled up over the buildings. On the street a badge shows only near
      // its marker, none while a fare is on; from the air every badge shows, as a map)
      m.badge.visible = !quiet && (air > 40 || d < 300);
      // (from the air many are first seen at once: one name is drawn in a frame, the others come in the next ones)
      if (m.badge.visible && m.badge.material.map === NO_BADGE) {
        if (drew) m.badge.visible = false;
        else { m.badge.material.map = m.picture(); drew = true; }
      }
      m.ring.material.opacity = 0.55 + 0.3 * Math.sin(clock * 3 + id.length);
      void id;
    }
    target.visible = Boolean(targetAt);
    if (targetAt) {
      target.position.set(targetAt.x, ground(targetAt.x, targetAt.z), targetAt.z);
      updateBeam(targetBeam, target.position.distanceTo(eye), { opacity: 0.95, wide: 5 });
      targetRing.material.opacity = 0.6 + 0.35 * Math.sin(clock * 6);
    }
  }

  return {
    addMarker, update, setZone, root,
    info: () => ({ markers: markers.size, shown: [...markers.values()].filter((m) => m.g.visible).length, target: target.visible, zone: Boolean(zone) }),
  };
}
