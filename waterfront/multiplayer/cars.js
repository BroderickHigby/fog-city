// Live multiplayer: the other drivers' cars in the street. Each is one of the game's own drawn
// cars (the taxi, a sports car, a street car) with a driver in the seat near the camera and a name
// tag in the driver's colour. index.js says who is in the room and, each frame, where each car is.
import * as T from 'three';
import { farLabel } from './online-store.mjs';

/** A colour per place in the room (the name tag, the map dot, the standings). */
export const SLOT_COLOURS = Object.freeze(['#ffd23a', '#58c7ff', '#ff7a59', '#8de36b', '#d18bff', '#ff8fc7', '#5fe0c4', '#f4f1e8']);
export const slotColour = (slot) => SLOT_COLOURS[((slot % SLOT_COLOURS.length) + SLOT_COLOURS.length) % SLOT_COLOURS.length];

/**
 * Beyond `hide` m from the camera a car is not drawn; a driver sits in it within `seat` m; the tag shows between `tagFrom` and `tagTo` m,
 * through the buildings, so another player is found from across the city (owner, 2026-12-29: "be able to see other players"). Beyond
 * `farFrom` m it says how far.
 */
export const CAR_VIEW = Object.freeze({ hide: 450, seat: 30, tagFrom: 2, tagNear: 7, tagTo: 6000, tagGrow: 30, tagMost: 400, farFrom: 150, saySeconds: 5 });
/**
 * How large the tag is at `d` m. Nearer than `tagNear` it shrinks and so keeps its size on the screen: two players who start at the same
 * place stand beside each other, and must read each other's name there. Beyond `tagGrow` it grows, to stay readable.
 */
// (past 320 m it grows faster, to twice the size on the screen by about 1 km: a driver across the city is easy to spot)
export const tagScale = (d) => Math.min(CAR_VIEW.tagMost, Math.max(Math.min(1, d / CAR_VIEW.tagNear), d / CAR_VIEW.tagGrow, (d - 160) / 15));

function drawTag(canvas, text, colour) {
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.font = '600 26px system-ui, sans-serif';
  const w = Math.min(canvas.width, Math.ceil(g.measureText(text).width) + 30), x = (canvas.width - w) / 2;
  g.fillStyle = 'rgba(16,18,22,.8)'; g.fillRect(x, 8, w, 48);
  g.fillStyle = colour; g.fillRect(x, 8, 8, 48);
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
  g.fillText(text, x + 18, 33, w - 26);
}

/** What a driver's tag shows: their name, and who is "it" in a game of tag. */
function nameTag(c) { drawTag(c.canvas, (c.it ? 'IT · ' : '') + c.name + (c.far ? ' · ' + c.far : ''), c.it ? '#ff7a59' : c.colour); c.texture.needsUpdate = true; }

/**
 * createView(model) -> Promise of a ride view ({ update(car, springs, dt, braking, door), setVisible,
 * body, cabin? }: main.js). takeover: the seated civilians (driver-takeover). springs(car): a resting suspension.
 */
export function createCarViews({ scene, createView, takeover = null, springs }) {
  const cars = new Map(); // slot -> { name, car, colour, tag, canvas, texture, views: Map(model -> entry), shown }

  function entryOf(c) {
    let e = c.views.get(c.car);
    if (!e) {
      // (seed: which civilian sits in it; one per place in the room)
      e = { view: null, loading: null, seated: false, record: { id: 'mp:' + c.slot + ':' + c.car, occupied: true, seed: 211 + c.slot * 7, state: { x: 0, y: 0, z: 0, heading: 0 }, dax: true } };
      c.views.set(c.car, e);
    }
    if (!e.view && !e.loading) {
      e.loading = Promise.resolve(createView(c.car)).then((view) => { e.view = view; e.loading = null; view.setVisible(false); })
        .catch((error) => { console.warn('multiplayer: car unavailable', c.car, error); e.loading = null; e.failed = true; });
    }
    return e;
  }
  function unseat(e) {
    if (!e.seated) return;
    takeover?.unstage(e.record); takeover?.unseat(e.record);
    e.seated = false; e.shadowOff = false;
  }
  function hideEntry(e) { e.view?.setVisible(false); unseat(e); }

  return {
    /** A driver in the room: their place, name and car model; tag false: no name over the car (a driver the player hid). */
    set(slot, { name, car, tag = true }) {
      let c = cars.get(slot);
      if (!c) {
        const canvas = document.createElement('canvas');
        canvas.width = 384; canvas.height = 64;
        const texture = new T.CanvasTexture(canvas);
        texture.colorSpace = T.SRGBColorSpace;
        const tag = new T.Sprite(new T.SpriteMaterial({ map: texture, depthWrite: false, depthTest: false, transparent: true, fog: false }));
        tag.renderOrder = 5; tag.visible = false; tag.name = 'mp:tag:' + slot;
        scene.add(tag);
        c = { slot, name: null, car: null, colour: slotColour(slot), tag, canvas, texture, views: new Map(), shown: false, tagOn: true };
        cars.set(slot, c);
      }
      c.tagOn = tag !== false;
      if (c.name !== name) { c.name = name; nameTag(c); }
      if (c.car !== car) {
        // (they changed cars: the old one leaves the street)
        if (c.car) { const old = c.views.get(c.car); if (old) hideEntry(old); }
        c.car = car;
        if (c.views.get(car)?.failed) c.views.delete(car);
      }
    },
    /** Who is "it" in the room's game of tag: a slot, or null. */
    markIt(slot) {
      for (const c of cars.values()) if (c.name !== null && Boolean(c.it) !== (c.slot === slot)) { c.it = c.slot === slot; if (!(c.sayFor > 0)) nameTag(c); }
    },
    /** A driver says a line: their tag shows it for a few seconds, then their name again. */
    say(slot, text) {
      const c = cars.get(slot);
      if (!c || c.name === null) return;
      c.sayFor = CAR_VIEW.saySeconds;
      drawTag(c.canvas, text, c.colour); c.texture.needsUpdate = true;
    },
    /** A driver has left the room. */
    remove(slot) {
      const c = cars.get(slot);
      if (!c) return;
      for (const e of c.views.values()) hideEntry(e);
      c.tag.visible = false; c.shown = false;
      c.sayFor = 0; c.it = false;
      c.name = null; // (the place may be taken by someone else: their name is drawn afresh)
    },
    /**
     * Each frame: list [{ slot, pose (car state: x, y, z, heading, speed, pitch, roll, steer, grounded), braking,
     * empty (nobody at the wheel), away (no car to draw: the tag only) }]; viewer: the camera's ground point.
     */
    frame(dt, list, viewer) {
      const seen = new Set();
      for (const it of list) {
        const c = cars.get(it.slot);
        if (!c?.car) continue;
        seen.add(it.slot);
        if (c.sayFor > 0 && (c.sayFor -= dt) <= 0) nameTag(c);
        const p = it.pose, e = entryOf(c);
        const d = viewer ? Math.hypot(viewer.x - p.x, viewer.z - p.z) : 0;
        e.record.state = p;
        const on = !it.away && d < CAR_VIEW.hide;
        if (e.view) {
          e.view.setVisible(on);
          e.view.setTier?.(d);
          if (on) e.view.update(p, springs(p), dt, Boolean(it.braking), 0);
          if (e.view.cabin && takeover) {
            const want = on && !it.empty && d < CAR_VIEW.seat;
            if (want && !e.seated) { takeover.seat(e.record, e.view.cabin); takeover.stage(e.record, e.view); e.seated = true; }
            else if (e.seated && (!on || it.empty || d > CAR_VIEW.seat * 1.25)) unseat(e);
            // (the seated body loads in the background: once it is there, it casts no shadow of its own)
            if (e.seated && !e.shadowOff) e.view.body.traverse((o) => { if (o.isSkinnedMesh) { o.castShadow = false; e.shadowOff = true; } });
          }
        }
        c.shown = on;
        c.tag.visible = c.tagOn && d > CAR_VIEW.tagFrom && d < CAR_VIEW.tagTo;
        // (how far, on the tag of a driver far off: drawn again only when the shown distance changes)
        const far = c.tag.visible && d > CAR_VIEW.farFrom ? farLabel(d) : '';
        if (far !== (c.far ?? '') && !(c.sayFor > 0)) { c.far = far; nameTag(c); }
        if (c.tag.visible) {
          const k = tagScale(d);
          c.tag.scale.set(3.9 * k, .65 * k, 1);
          c.tag.position.set(p.x, (p.y ?? 0) + 2.1 + .35 * k, p.z);
        }
      }
      for (const [slot, c] of cars) {
        if (seen.has(slot)) continue;
        if (c.shown || c.tag.visible) { for (const e of c.views.values()) hideEntry(e); c.tag.visible = false; c.shown = false; }
      }
    },
    hideAll() { for (const slot of cars.keys()) this.remove(slot); },
    info: () => [...cars].filter(([, c]) => c.name !== null).map(([slot, c]) => {
      const e = c.views.get(c.car);
      return { slot, name: c.name, car: c.car, loaded: Boolean(e?.view), shown: c.shown, tag: c.tag.visible, seated: Boolean(e?.seated), x: e?.record.state.x ?? null, z: e?.record.state.z ?? null };
    }),
  };
}
