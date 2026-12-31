// Shows the name (rules.mjs) in the place's own lettering (lettering.mjs): one element over the sky, for a few seconds.
// The fonts are free ones (../fonts/districts/LICENSES.txt), 1 to 4 KB each: a font loads as the player comes into its
// district, so it is there when the name shows.
import { DISTRICT, createDistrict, localName, placeName, stepDistrict } from './rules.mjs';
import { lettering, nameSize } from './lettering.mjs';

/** The box with the next turn of the directions to a sight (../playground/index.js): it stays as long as they lead, and its words fill one line or two. */
const TURN = '#pg-turn:not([hidden])', GAP = 8; // px
/** The small map and the clock of a ride: on a touch screen they stand at the top left and right, at the height of the name. */
const MAP = '#navcard', CLOCK = '#trip-meter:not([hidden])';

/** hud: the element it stands in. frame({ name, at: { x, z }, t, quiet }): name is the city's district there. */
export function createDistrictName(hud) {
  const el = document.createElement('div');
  el.id = 'district-name';
  el.setAttribute('role', 'status');
  el.hidden = true;
  hud.append(el);
  let state = createDistrict(), until = 0, here = null, shown = null, under = null;
  // The name lay under the next turn: it stands beneath its box, and narrower there, because the small map is near; else where
  // ../style.css puts it. The directions may begin, end or say a longer turn while the name is up.
  function place() {
    const below = (box) => { const part = document.querySelector(box); return part ? Math.round(part.getBoundingClientRect().bottom + GAP) : 0; };
    const turn = below(TURN), clock = below(CLOCK), now = turn + '/' + clock;
    if (now === under) return;
    under = now;
    const w = innerWidth, h = innerHeight, upright = h > w;
    Object.assign(el.style, { top: turn ? turn + 'px' : '', left: '', right: '', paddingInline: '' });
    // Beside the small map a name is no wider than what is free: on a screen held sideways between the map and as much room at
    // the right, on an upright one (39 of a tablet's 42 names lay on the map) between the map and the edge, and under the clock.
    const map = document.querySelector(MAP)?.getBoundingClientRect(), top = parseFloat(getComputedStyle(el).top); let room = w;
    if (map?.width && map.top < h / 2 && map.bottom > top) {
      const right = upright ? map.left : map.right;
      Object.assign(el.style, { left: map.right + 'px', right: right + 'px', paddingInline: GAP + 'px' });
      if (upright && clock > top) el.style.top = clock + 'px';
      room = w - map.right - right - 2 * GAP;
    }
    el.style.fontSize = shown ? nameSize(shown.fit, turn ? Math.max(w * .66, Math.min(w, 560)) : w, h, room).toFixed(1) + 'px' : '';
  }
  function show(name) {
    const l = shown = lettering(name);
    el.textContent = localName(name);
    Object.assign(el.style, {
      fontFamily: l ? `"${l.family}", cursive` : '', color: l?.color ?? '',
      webkitTextStroke: l?.stroke ? l.stroke + 'em currentColor' : '',
    });
    el.style.setProperty('--glow', l?.glow ?? '#0007');
    under = null;
    place();
  }
  return {
    frame(view) {
      const name = placeName(view.name, view.at);
      if (name !== here) {
        here = name;
        const l = lettering(name);
        if (l) document.fonts?.load?.(`60px "${l.family}"`, localName(name)).catch(() => {});
      }
      const r = stepDistrict(state, { name, t: view.t, quiet: view.quiet });
      state = r.state;
      if (r.show) {
        until = view.t + DISTRICT.shown;
        show(r.show);
        el.style.animation = 'none';
        el.hidden = false;
        void el.offsetWidth; // (the animation starts anew)
        el.style.animation = '';
      } else if (!el.hidden) {
        if (view.quiet || view.t >= until) el.hidden = true;
        else place();
      }
    },
  };
}
