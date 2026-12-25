// Race Dax: the field and the courses in the game (drive notes 2026-11-29, "7 or 8 cars that race",
// "vary the race around the city"): the six rivals' drawn cars and their drivers, the standings HUD
// (position of 8, the gaps to the cars ahead and behind, a small list), the course list the Start race
// button opens, and the park groups held off a course while a race runs. index.js drives it.
import * as T from 'three';
import { prepareModel as prepareRaceBody, whenDrawn } from '../air-perf/hand-over.js';
import { fleetPaint } from '../taxi-lighting/fleet-materials.js';
import { coursesByDistance } from './courses.mjs';
import { prizeFor, dollars } from './ladder.mjs';
import { bestLine, ladderWins } from './records.mjs';
import { raceClock } from './course.mjs';
import { electricVehicles, sportsVehicles, streetVehicles } from '../street-vehicles.mjs';
import { parkingShade } from '../parked-detail.mjs';
import { skyShadeOn } from '../car-finish/sky-shade.mjs';
import { placeVehicle } from '../vehicle-ground.mjs';
import { loadedFamily, vehicleFamilyTiers } from '../family-models.js';
import { dressCar } from '../car-finish/plates.js';
import { moveHighlight } from './menu-pad.mjs';
import { createPackView } from './pack-view.js';
import { createRaceLamps } from './race-lamps.js';
import { driverName, inkOn, liveryOf } from './liveries.mjs';
import { liveryBody } from '../car-finish/livery.js';
import { orderWindow } from './result-rows.mjs';

import { distanceText, miles } from '../units.mjs';
// A decoded model isn't necessarily drawable. The upload and shader queues
// can admit the wheels several frames before the painted shell. Stage the
// entire replacement off screen, including the tiers the chase camera can
// switch to, while the old model continues to follow the suspension.
export { prepareRaceBody };

// The grid borrows the fleet's geometry and textures. Only the paint belongs
// to this car. An upgrade can be superseded by another tier or the final view.
function gridShell(source, model, paint, key) {
  const body = source.clone(true), paints = [];
  body.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = !o.material.transparent;
    o.receiveShadow = true;
    if (o.material.name === 'paint') {
      o.material = fleetPaint(o.material);
      o.material.color.set(paint);
      paints.push(o.material);
    }
  });
  if (key) liveryBody(body, model)(key);
  const chassis = new T.Group();
  chassis.name = 'race-grid:' + model;
  chassis.add(body);
  return { source, chassis, body, dispose() {
    chassis.removeFromParent();
    for (const material of paints) material.dispose();
  } };
}

export function createGridBody(scene, model, paint, lookup = loadedFamily, vehicleSurface, key = null) {
  let current, pending;
  const leaving = new Set(); // (they stay until the body that follows them was drawn whole)
  const place = (it, pose, susp) => { it.chassis.visible = true; placeVehicle(it.chassis, it.body, pose, susp, vehicleSurface); };
  function discardPending() {
    // Still compiling? Its completion callback disposes it after the warm-up.
    if (pending?.ready) pending.dispose();
    pending = null;
  }
  return {
    draw(pose, susp) {
      const source = lookup(model === 'taxi-sedan' ? 'sedan' : model);
      if (source && source !== current?.source && source !== pending?.source) {
        discardPending();
        const next = gridShell(source, model, paint, key);
        pending = next;
        const wait = prepareRaceBody(next.body);
        if (!wait) next.ready = true;
        else wait.then(() => {
          if (pending !== next) next.dispose();
          else next.ready = true;
        });
      }
      if (pending?.ready) {
        const old = current;
        current = pending;
        pending = null;
        scene.add(current.chassis);
        if (old) {
          leaving.add(old);
          whenDrawn([current.chassis], () => { if (leaving.delete(old)) old.dispose(); });
        }
      }
      if (!current) return false;
      for (const old of leaving) place(old, pose, susp);
      place(current, pose, susp);
      return true;
    },
    /** The car's own view is there, and this body goes along until that was drawn whole (release). */
    follow(pose, susp) { for (const it of leaving) place(it, pose, susp); if (current) place(current, pose, susp); },
    hide() { for (const it of leaving) it.chassis.visible = false; if (current) current.chassis.visible = false; },
    get visible() { return Boolean(current?.chassis.visible); },
    get root() { return current?.chassis ?? null; },
    release() {
      for (const it of leaving) it.dispose();
      leaving.clear();
      current?.dispose();
      discardPending();
      current = null;
    },
  };
}

/**
 * A rival's car drawn from the fleet's three tiers (family-models.js: lod0 near, the mid model, lod2
 * far), its paint on every tier: the best tier within FIELD_VIEW.nearTier m of the camera, the mid one
 * to FIELD_VIEW.midTier m, the far one beyond (the race's cost: eight cars on a grid). The calls of a ride view.
 */
export async function createTieredView(scene, id, vehicleSurface) {
  const tiers = await vehicleFamilyTiers(id);
  const chassis = new T.Group(), body = new T.Group();
  chassis.name = 'race-rival:' + id;
  chassis.add(body);
  const roots = {}, paints = [], cabin = FIELD_CABINS[id] ?? null;
  const dress = [], liveries = [];
  let dark = null;
  for (const k of ['near', 'mid', 'far']) {
    const r = tiers[k].clone(true);
    r.position.set(0, 0, 0); r.rotation.set(0, 0, 0); r.visible = k === 'near';
    r.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = k !== 'far' && !o.material.transparent; o.receiveShadow = k === 'near';
      if (o.material.name === 'paint') { o.material = fleetPaint(o.material); paints.push(o.material); }
      // (no seated driver: the glass goes dark)
      if (!cabin && /glass/.test(o.material.name)) { dark ??= Object.assign(o.material.clone(), { transparent: true, opacity: DARK_GLASS.opacity }); dark.color.set(DARK_GLASS.color); o.material = dark; }
    });
    dress.push(dressCar(r, id));
    liveries.push(liveryBody(r, id));
    roots[k] = r; body.add(r);
  }
  chassis.visible = false;
  scene.add(chassis);
  let tier = 'near';
  const met = new Set([tier]); // (the tiers that were shown before)
  return {
    family: true, root: chassis, body, cabin, tiered: true,
    setPaint(color) { if (color) for (const m of paints) m.color.set(color); },
    setCar(key) { for (const set of dress) set(key); },
    setLivery(key) { for (const set of liveries) set(key); },
    setVisible(v) { chassis.visible = v; },
    setTier(d) {
      const want = fieldTier(d);
      if (want === tier) return;
      const old = tier, hide = () => { if (tier !== old) roots[old].visible = false; };
      roots[want].visible = true; tier = want;
      if (met.has(want)) hide(); else { met.add(want); whenDrawn([roots[want]], hide); }
    },
    tier: () => tier,
    setReflection() {}, setWeather() {},
    update(c, susp) {
      placeVehicle(chassis, body, c, susp, vehicleSurface);
    },
  };
}
/**
 * A rival's seated driver in a tiered car (drive notes 2026-11-29, third pass: "drivers in the street-car
 * models"): the occupants' seated body (waterfront/occupants, posed for the taxi's cab) moved to each model's
 * own seat: the street cars' cabin floors against the taxi's (0.27 m), the roadster's open cockpit as the open
 * cab's. A model with no cabin here has its glass darkened so the empty seat does not show.
 */
export const FIELD_CABINS = Object.freeze({
  'compact-hatch': Object.freeze({ driverOffset: Object.freeze([0, .02, 0]) }),
  sedan: Object.freeze({ driverOffset: Object.freeze([0, .04, 0]) }),
  'utility-suv': Object.freeze({ driverOffset: Object.freeze([0, .17, -.05]) }),
  'short-pickup': Object.freeze({ driverOffset: Object.freeze([0, .2, -.05]) }),
  'longshore-roadster': Object.freeze({ bodyStyle: 'convertible', driverOffset: Object.freeze([0, -.14, .78]) }),
});
/** The glass of a tiered car with no seated driver: dark, so its empty cabin does not show. */
export const DARK_GLASS = Object.freeze({ color: '#0d1014', opacity: .92 });
/** The fleet families with tier files (family-models.js): a rival in one of these is drawn tiered. */
export const TIERED = new Set(['compact-hatch', 'sedan', 'short-pickup', 'utility-suv', 'longshore-roadster', 'riptide-spider', 'cargo-van']);

/** What main.js's rivalView takes for a model id: the id of a sports car or the taxi, else the street car's model. */
const viewModel = (id) => (['riptide-spider', 'longshore-roadster', 'taxi-sedan'].includes(id) ? id : streetVehicles.find((m) => m.id === id) ?? 'taxi-sedan');

// ------------------------------------------------------------------------------- the rivals' cars

/**
 * The rivals' drawn cars. `rivalView(model)` (main.js) makes a view for a model id; `takeover`
 * seats a driver in a car with a cabin. Beyond `far` m from the camera a rival's driver stands
 * down (a seated body is a skinned mesh); beyond `hide` m the car is not drawn.
 */
// (cost, third pass: the full model only within 12 m, the light far tier, which casts no shadow, from 40 m;
// a seated driver to 30 m, casting no shadow of his own: he sits in the car's)
// (first-race polish 2026-12-03, owner: "get the other cars to render properly": a rival a few lengths ahead is
// what the player looks at for a whole race, and at 12 m it was already the mid model and at 40 m the far one, a
// plain shape with no shadow. The full model now holds to 32 m and the mid one to 120 m; with the opening
// course closed to street traffic and kerb cars there are fewer cars to draw than before.)
export const FIELD_VIEW = Object.freeze({ far: 30, hide: 420, tagFrom: 9, tagTo: 70, nearTier: 32, midTier: 120 });
/** The tier a rival's car is drawn in at `d` m from the camera: 'near' (the full model), 'mid' or 'far'. */
export const fieldTier = (d, V = FIELD_VIEW) => (d < V.nearTier ? 'near' : d < V.midTier ? 'mid' : 'far');

function nameTag(text, colour) {
  const c = globalThis.document?.createElement('canvas');
  const tex = c ? (() => {
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(16,18,22,.78)'; g.fillRect(0, 8, 256, 48);
    g.fillStyle = colour; g.fillRect(0, 8, 8, 48);
    g.fillStyle = '#ffffff'; g.font = '600 26px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(text, 18, 33);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  })() : null;
  const s = new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(2.6, .65, 1); s.visible = false; s.renderOrder = 4;
  return s;
}

/** What of a car's view stands in the scene. */
export const viewRoot = (view) => view.root ?? view.body?.parent ?? null;

export function createFieldViews({ scene, rivalView = null, takeover = null, springs = null, vehicleSurface, light = false }) {
  const cars = new Map(); // key -> { entry, view, loading, record, tag, seated }
  // (the cars of the pack, field.mjs PACK: drawn together, with no name tag and no seated driver: pack-view.js)
  const pack = createPackView({ scene, vehicleSurface, light, prepareBody: prepareRaceBody });
  const lamps = createRaceLamps({ scene, lampsOf: (model) => loadedFamily(model)?.userData.fcLamps ?? null }), lit = [];
  // (the soft shade under each rival, as under the street's cars, one draw for all: without it they looked as if they floated)
  const sizes = new Map([...streetVehicles, ...sportsVehicles, ...electricVehicles].map((v) => [v.id, v])), SHADED = 65;
  let shade = null;
  function ensure(key, entry) {
    let c = cars.get(key);
    if (!c) {
      c = { entry, view: null, loading: null, grid: createGridBody(scene, entry.model, entry.paint, loadedFamily, vehicleSurface, key), tag: nameTag(driverName(key, entry.name), entry.paint), seated: false,
        record: { id: key, occupied: true, seed: 101 + [...key].reduce((a, ch) => a + ch.charCodeAt(0), 0), state: { x: 0, y: 0, z: 0, heading: 0 }, dax: true } };
      scene.add(c.tag);
      cars.set(key, c);
    }
    if (!c.view && !c.loading && (rivalView || TIERED.has(entry.model))) {
      c.loading = Promise.resolve(TIERED.has(entry.model) ? createTieredView(scene, entry.model, vehicleSurface) : rivalView(viewModel(entry.model))).then(async (v) => {
        v.setVisible(false);
        v.setPaint?.(entry.paint);
        v.setCar?.(key);
        v.setLivery?.(key);
        const wait = prepareRaceBody(v.body);
        if (wait) await wait;
        // (both follow the car until the full body was drawn whole)
        whenDrawn([viewRoot(v)].filter(Boolean), () => c.grid.release());
        c.view = v; c.loading = null;
      }).catch((error) => { console.warn('Rival car unavailable', entry.model, error); c.loading = null; });
    }
    return c;
  }
  let quiet = false, bare = false;
  return {
    /** No name tags (the trailer's clean frame, race test quiet; drift-takes-2). */
    setQuiet(on) { quiet = Boolean(on); },
    /** The rivals of a race: [{ key, entry }]; views load in the background. */
    prepare(list, menu = false) {
      for (const it of list) if (!it.entry.pack) ensure(it.key, it.entry);
      // (behind the start menu the pack stands in the shapes the street already has: no download holds up the start)
      if (!menu) pack.prepare(list.filter((it) => it.entry.pack));
    },
    /** Each frame: list [{ key, entry, pose, susp, braking, placed }] in the race; viewer: the camera's ground point { x, z, dx, dz }. */
    frame(dt, list, viewer, leader = null) {
      const shown = new Set();
      bare = false;
      pack.frame(list.filter((it) => it.entry.pack), viewer, springs);
      for (const it of list) {
        if (it.entry.pack) continue;
        const c = ensure(it.key, it.entry), p = it.pose;
        shown.add(it.key);
        const d = viewer ? Math.hypot(viewer.x - p.x, viewer.z - p.z) : 0;
        c.record.state = p;
        const on = d < FIELD_VIEW.hide;
        if (c.view) {
          c.view.setVisible(on);
          c.view.setTier?.(d);
          // (a loose car is placed by whoever let it loose: loose-cars.mjs)
          c.view.setRival?.();
          if (on && !it.placed) c.view.update(p, it.susp ?? springs?.(p), dt, it.braking, 0);
          if (on && !it.placed) c.grid.follow(p, it.susp ?? springs?.(p)); else c.grid.hide();
          // (a driver in the seat near the camera; beyond `far` he stands down)
          if (c.view.cabin && takeover) {
            if (d < FIELD_VIEW.far && !c.seated) { takeover.seat(c.record, c.view.cabin); takeover.stage(c.record, c.view); c.seated = true; }
            else if (d > FIELD_VIEW.far * 1.25 && c.seated) { takeover.unstage(c.record); takeover.unseat(c.record); c.seated = false; c.shadowOff = false; }
            // (the seated body loads in the background: once it is there, it casts no shadow)
            if (c.seated && !c.shadowOff) c.view.body.traverse((o) => { if (o.isSkinnedMesh) { o.castShadow = false; c.shadowOff = true; } });
          }
        } else if (on && !it.placed) { if (!c.grid.draw(p, it.susp ?? springs?.(p))) bare = true; }
        else if (!on) c.grid.hide();
        c.tag.visible = Boolean(c.view || c.grid.visible) && !quiet && d > FIELD_VIEW.tagFrom && d < FIELD_VIEW.tagTo;
        c.tag.position.set(p.x, (p.y ?? 0) + 2.05, p.z);
      }
      for (const [key, c] of cars) if (!shown.has(key)) this.hide(key);
      // (Dax's car and the taxi's body bring lamps of their own: only their light on the road is added)
      lit.length = 0;
      if (leader) lit.push(leader);
      let shaded = 0;
      for (const it of list) {
        const c = cars.get(it.key), body = it.entry.pack ? pack.shown(it.key) && pack.body(it.key) : c?.view ? c.view.body?.parent?.visible && c.view.body : c?.grid.visible && c.grid.root;
        if (body) lit.push({ key: it.key, model: it.entry.model, body, braking: it.braking, speed: it.pose.speed ?? 9, own: Boolean(c?.view && !c.view.tiered) });
        const size = sizes.get(it.entry.model), p = it.pose;
        if (!body || !size || !skyShadeOn || it.placed || p.grounded === false || (c?.view && !c.view.tiered) || (viewer && Math.hypot(viewer.x - p.x, viewer.z - p.z) > SHADED)) continue;
        shade ??= parkingShade(scene, 24);
        const chassis = body.parent === scene ? body : body.parent;
        chassis.updateMatrix();
        shade.place(shaded++, chassis.matrix, size.bodyWidthM, size.lengthM);
      }
      shade?.finish(shaded);
      lamps.frame(dt, lit);
    },
    hide(key) {
      const c = cars.get(key);
      if (!c) return;
      c.view?.setVisible(false); c.grid.hide(); c.tag.visible = false;
      if (c.seated) { takeover?.unstage(c.record); takeover?.unseat(c.record); c.seated = false; }
    },
    hideAll() { for (const key of cars.keys()) this.hide(key); pack.dispose(); lamps.hide(); shade?.dispose(); shade = null; },
    /** The drawn chassis of a rival's car, or null before it is loaded. */
    root: (key) => pack.root(key) ?? cars.get(key)?.view?.root ?? cars.get(key)?.grid.root ?? null,
    /** A car in view had no body to be drawn in, in the last frame. */
    waiting: () => pack.waiting() || bare,
    packInfo: () => pack.info(),
    lampInfo: () => lamps.info(),
    info: () => [...cars].map(([key, c]) => ({ key, loaded: Boolean(c.view), gridBody: c.grid.visible, seated: c.seated, model: c.entry.model, tier: c.view?.tier?.() ?? 'full' })),
  };
}

// ------------------------------------------------------------------------------------ the HUD

const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
export { ordinal };

/**
 * The standings: rows [{ key, name, colour, player, gapS (s behind the leader; null for the leader),
 * done, out }] in order. The position button opens the list on demand: the whole of a small field, and of a big
 * one the leaders and the cars round the player (orderWindow). Start each race closed.
 */
export function createStandingsHud() {
  const doc = globalThis.document;
  if (!doc?.body) return { update() {}, hide() {}, info: () => null };
  const el = doc.createElement('div');
  el.id = 'race-standings'; el.hidden = true; el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;left:16px;top:112px;z-index:20;min-width:186px;padding:6px 8px;border-radius:6px;background:rgba(16,20,26,.78);color:#e8ecf1;font:600 12px/1.45 system-ui,sans-serif;pointer-events:none';
  (doc.getElementById?.('hud') ?? doc.body).append(el);
  const toggle = doc.getElementById?.('race-status');
  function expand(open) {
    el.hidden = !open;
    toggle?.setAttribute('aria-expanded', String(open));
  }
  if (toggle) {
    // A second finger gets pointerup but no click while the first steers.
    // Some browsers also send a compatibility click after a touch release.
    let handledTouch = false;
    toggle.onpointerdown = () => { handledTouch = false; };
    toggle.onpointerup = (event) => {
      if (event.pointerType !== 'touch' || toggle.disabled) return;
      handledTouch = true;
      if (toggle.contains(doc.elementFromPoint(event.clientX, event.clientY))) expand(el.hidden);
    };
    toggle.onclick = (event) => {
      if (toggle.disabled) return;
      if (!handledTouch || event.detail === 0) expand(el.hidden);
      // After a click or tap, Space should drift. Keyboard users keep focus.
      if (event.detail > 0) toggle.blur();
    };
  }
  let last = '';
  return {
    update(all) {
      const rows = orderWindow(all);
      if (toggle?.disabled) toggle.disabled = false;
      const text = rows.map((r) => r.place + r.key + (r.gapS === null ? '' : r.gapS.toFixed(1)) + (r.done ? 'd' : '') + (r.out ? 'x' : '')).join('|');
      if (text === last) return;
      last = text;
      el.innerHTML = rows.map((r) => `<div style="display:flex;gap:6px;align-items:center;${r.player ? 'color:#ffd23a' : ''}"><span style="width:16px;text-align:right">${r.place}</span>`
        + `<span style="width:20px;height:14px;border-radius:3px;text-align:center;font:700 10px/14px system-ui,sans-serif;background:${r.colour};color:${inkOn(r.colour)}">${liveryOf(r.key)?.number ?? ''}</span><span style="flex:1">${r.name}${r.done ? ' ✓' : ''}</span>`
        + `<span style="opacity:.8">${r.out ? 'out' : r.gapS === null ? '' : '+' + r.gapS.toFixed(1)}</span></div>`).join('');
    },
    hide() {
      if (toggle && !toggle.disabled) { toggle.disabled = true; expand(false); }
    },
    info: () => (el.hidden ? null : el.textContent),
  };
}

// ------------------------------------------------------------------------------ the course list

/** A small map line of a course: an SVG polyline of its lap (or its whole length), north up. */
export function courseLine(course, w = 120, h = 54) {
  const r = course.route, L = course.closed ? course.lapLength : course.finish, pts = [];
  for (let s = course.start; s <= course.start + (course.closed ? L : L - course.start); s += Math.max(20, L / 60)) { const p = r.at(s); pts.push([p.x, p.z]); }
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const k = Math.min((w - 8) / Math.max(1, x1 - x0), (h - 8) / Math.max(1, z1 - z0));
  const ox = (w - (x1 - x0) * k) / 2, oz = (h - (z1 - z0) * k) / 2;
  const d = pts.map(([x, z]) => ((x - x0) * k + ox).toFixed(1) + ',' + ((z - z0) * k + oz).toFixed(1)).join(' ');
  const [sx, sz] = pts[0];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${d}" fill="none" stroke="#e4ba69" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${((sx - x0) * k + ox).toFixed(1)}" cy="${((sz - z0) * k + oz).toFixed(1)}" r="4" fill="#5ad1ff"/></svg>`;
}

/**
 * The list the Start race button opens: the courses nearest first, each with its name, its ladder level and
 * what first place pays (ladder.mjs), length, laps and a small map line. The nearest says "Race here" when
 * the player is at its start, else "Go to the start"; one more press (the row, T or Enter for the first, 1 to 9) starts it.
 * Escape, its × or a press beside it closes it (a phone has no Escape key).
 * onPick(courseId). records (records.mjs): the player's best time and place per course, and the ladder's count of wins.
 */
export const MENU = Object.freeze({ here: 300 });
export function createCourseMenu({ onPick, records = null }) {
  const doc = globalThis.document;
  let open = false, items = [], sel = 0;
  if (!doc?.body) return { open: () => {}, close: () => {}, isOpen: () => open, pickFirst: () => {}, pickSelected: () => {}, move: () => {}, selected: () => sel, items: () => items };
  const el = doc.createElement('div');
  el.id = 'race-courses'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Choose a race course');
  el.style.cssText = 'position:fixed;right:16px;top:70px;z-index:40;width:min(360px,calc(100vw - 32px));max-height:calc(100dvh - 136px);overflow:auto;padding:0 10px 10px;border-radius:8px;background:rgba(16,20,26,.94);color:#eef1f5;font:14px/1.3 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4)';
  doc.body.append(el);
  function render() {
    const wins = records ? ladderWins(items.map((it) => it.course), records) : null;
    const ladder = wins?.won ? `<br><span style="color:#ffd23a;font-size:12px;font-weight:400">Levels won: ${wins.won} of ${wins.of}</span>` : '';
    const keys = globalThis.matchMedia?.('(pointer: coarse)').matches ? '' : ` <span style="opacity:.6;font-weight:400">· T or 1–${Math.min(9, items.length)}</span>`;
    el.innerHTML = `<div style="position:sticky;top:0;z-index:1;display:flex;align-items:center;margin:0 -10px 4px;padding:4px 6px 4px 14px;background:#10141a"><div style="flex:1;font-weight:700">Race · choose a course${keys}${ladder}</div>`
      + '<button type="button" aria-label="Close" style="width:44px;height:44px;border:0;background:none;color:inherit;font:26px/1 system-ui,sans-serif;cursor:pointer">×</button></div>';
    el.querySelector('button').onclick = () => close();
    items.forEach((it, i) => {
      const b = doc.createElement('button');
      b.type = 'button'; b.dataset.course = it.course.id;
      b.style.cssText = 'display:flex;gap:10px;align-items:center;width:100%;margin:0 0 6px;padding:8px;border:1px solid rgba(255,255,255,.14);border-radius:6px;background:rgba(255,255,255,.06);color:inherit;font:inherit;text-align:left;cursor:pointer';
      const c = it.course, len = miles(c.length) + ' mi';
      const where = i === 0 && it.dist < MENU.here ? 'Race here' : i === 0 ? 'Go to the start · ' + distanceText(it.dist) + ' away' : distanceText(it.dist) + ' away';
      // (a ladder race: its level and what first place pays, ladder.mjs)
      const level = c.level ? `<span style="color:#ffd23a;font-size:12px">Level ${c.level} · 1st pays ${dollars(prizeFor(1, c.level))}</span><br>` : '';
      const best = bestLine(records?.get(c.id) ?? null, raceClock, ordinal);
      b.innerHTML = `${courseLine(c)}<span style="flex:1"><b>${i + 1}. ${c.name}</b><br>${level}<span style="opacity:.75;font-size:12px">${len}${c.laps > 1 ? ' · ' + c.laps + ' laps' : ''}</span><br>${best ? `<span style="color:#9cf27a;font-size:12px">${best}</span><br>` : ''}`
        + `<span style="color:${i === 0 ? '#ffd23a' : '#9fb3c8'};font-size:12px">${where}</span></span>`;
      b.onclick = () => pick(i);
      el.append(b);
    });
    mark();
  }
  // (the gamepad's highlight: a visible border on the row that View, T or Enter starts)
  function mark() {
    [...el.querySelectorAll('button[data-course]')].forEach((b, i) => {
      const on = i === sel;
      b.style.border = on ? '2px solid #ffd23a' : '1px solid rgba(255,255,255,.14)';
      b.style.padding = on ? '7px' : '8px';
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  function pick(i) { const it = items[i]; if (!it) return; close(); onPick(it.course.id); }
  function key(e) {
    if (!open) return;
    if (e.key === 'Escape') { close(); e.preventDefault(); return; }
    if (e.key === 'Enter') { pick(sel); e.preventDefault(); return; }
    const n = Number(e.key);
    if (n >= 1 && n <= items.length) { pick(n - 1); e.preventDefault(); e.stopPropagation(); }
  }
  doc.addEventListener('keydown', key, true);
  // (the race button's own press starts the marked row: index.js startPress)
  doc.addEventListener('pointerdown', (e) => { if (open && !el.contains(e.target) && !e.target.closest?.('#race-start')) close(); }, true);
  function close() { open = false; el.hidden = true; }
  return {
    /** Open the list for a player at (x, z). */
    open(courses, x, z) { items = coursesByDistance(courses, x, z); sel = 0; open = true; render(); el.hidden = false; el.scrollTop = 0; },
    close, isOpen: () => open, pickFirst: () => pick(0), pick,
    /** View, T or Enter: the highlighted row (row 1 until the d-pad moves it). */
    pickSelected: () => pick(sel),
    /** The d-pad: move the highlight one row (-1 up, +1 down). */
    move(step) { if (!open) return; sel = moveHighlight(sel, items.length, step); mark(); },
    selected: () => sel,
    items: () => items.map((it) => ({ id: it.course.id, name: it.course.name, km: +(it.course.length / 1000).toFixed(2), laps: it.course.laps, level: it.course.level ?? 0, dist: Math.round(it.dist) })),
  };
}

// -------------------------------------------------------------------------- park groups held off

/**
 * Park life's groups (waterfront/park-life, read only) that stand within `reach` m of a course's
 * carriageway (their people out to the group's own radius, `group` m when it has none; a moving group
 * anywhere on its path) step off the course for the race: they are taken out of the park's group list
 * (so they are not drawn and nobody stands there) and put back when the race ends. Returns { held: [ids], restore() }.
 */
export const PARK_HOLD = Object.freeze({ reach: 6, group: 4 });
export function holdParkGroups(api, course) {
  const groups = api?.groups;
  if (!Array.isArray(groups)) return { held: [], restore() {} };
  const route = course.route, held = [], end = (course.closed ? course.start + course.lapLength : course.finish) + 60;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    // (where the group stands: its anchor, or every point of the path a moving group runs along, 5 m apart)
    const pts = [[g.x, g.z]];
    if (Array.isArray(g.path)) for (let k = 1; k < g.path.length; k++) {
      const [ax, az] = g.path[k - 1], [bx, bz] = g.path[k], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 5));
      for (let j = 0; j <= n; j++) pts.push([g.x + ax + (bx - ax) * j / n, g.z + az + (bz - az) * j / n]);
    }
    const reach = PARK_HOLD.reach + (g.radius ?? PARK_HOLD.group);
    const near = pts.some(([x, z]) => { const n = route.nearest(x, z); return n.s >= course.start - 60 && n.s <= end && n.dist - route.street(n.s).width / 2 < reach; });
    if (near) held.push({ g, i });
  }
  for (const { i } of held) groups.splice(i, 1);
  return {
    held: held.map((h) => h.g.id),
    restore() { for (const { g, i } of [...held].reverse()) groups.splice(Math.min(i, groups.length), 0, g); held.length = 0; },
  };
}
