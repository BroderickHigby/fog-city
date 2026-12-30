// The choice after a race on the screen (choice.mjs has the rules). A few buttons in the race's corner, top right: inside the
// result card when that is up, on their own after the opening race. The bottom of the screen is the controls' row.
// globalThis.__fogRaceEnd: offer({ key, choices: [{ id, label, run }], pick, ridePick, autoS, into, drive, stale, gone }), close(prefix),
// up(), view(), pad({ left, right, up, down, a, b }), frame(dt). main.js offers the result card's choice and reads the pad;
// sticky/index.js offers the one after the opening race.
import { END, createEndChoice } from './choice.mjs';

/**
 * parent: where the choice stands on its own. riding(): a trainer rider is on (the lit one starts by itself while the legs keep
 * going: END.rideS). hold(): the count waits (a menu is open, the rider stopped pedalling). padOn(): a controller is in hand.
 */
/**
 * Where the choice's box stands: in the result card (`inCard`), above the card's own buttons ("Back to the shift" and a rival's
 * rematch stay below it); else on its own in `home`, class "alone". Only the card is searched for those buttons: on its own the
 * box stays out of the hidden card, which `home` also holds (after the opening race it went in there and never showed, 833).
 */
export function placeChoice(box, home, { inCard = false } = {}) {
  const below = inCard ? home?.querySelector?.('#race-actions') ?? null : null;
  if (below ? box.nextElementSibling !== below : box.parentElement !== home) { if (below) below.before(box); else home?.append(box); }
  box.classList.toggle('alone', !inCard);
}

export function attachRaceEnd({ parent, riding = () => false, hold = () => false, padOn = () => false, doc = document } = {}) {
  const choice = createEndChoice();
  let spec = null, box = null, drawn = '';
  // (the choice went with nothing taken: it ran out, something else began, or the race's card went)
  const dropped = () => { const s = spec; spec = null; s?.gone?.(); };
  const run = (id) => { const c = spec?.choices.find((it) => it.id === id); const s = spec; spec = null; draw(); if (c) c.run(); else if (id === 'drive') s?.drive?.(); };
  function draw() {
    if (!choice.up() || !spec) { box?.remove(); box = null; drawn = ''; return; }
    if (!box) {
      box = doc.createElement('div');
      box.id = 'race-end-choice';
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'After the race');
    }
    const inCard = Boolean(spec.into && !spec.into.hidden);
    placeChoice(box, inCard ? spec.into : parent, { inCard });
    const lit = choice.lit(), left = choice.left(), pad = padOn();
    const text = spec.key + '|' + lit + '|' + (left === null ? '' : Math.ceil(left)) + '|' + pad;
    if (text === drawn) return;
    drawn = text;
    box.replaceChildren(...spec.choices.map((c) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.dataset.id = c.id;
      b.className = c.id === lit ? 'lit' : '';
      if (c.id === lit) b.setAttribute('aria-current', 'true');
      b.append(c.label);
      if (c.id === lit && left !== null) b.append(Object.assign(doc.createElement('i'), { textContent: ' · ' + Math.max(0, Math.ceil(left)) + ' s' }));
      b.onclick = () => { choice.take(c.id); run(c.id); };
      return b;
    }), Object.assign(doc.createElement('small'), { textContent: pad ? 'D-pad choose · A go · B drive on' : '' }));
  }
  const api = {
    /** A choice for `spec.key`; asked again with the same key it changes nothing. */
    offer(s) {
      const ride = riding();
      const autoS = ride ? END.rideS : s.autoS ?? null;
      if (!choice.open(s.key, s.choices.map((c) => c.id), { pick: (ride ? s.ridePick : null) ?? s.pick ?? null, autoS })) return false;
      spec = s; draw();
      return true;
    },
    close(prefix = '') { choice.close(prefix); if (!choice.up()) dropped(); draw(); },
    up: () => choice.up(),
    /** A trainer rider is on (sticky/index.js: the next race after the opening one is then a long one). */
    riding: () => riding(),
    /** { key, lit, label (the lit one's), left (s, or null) } or null. */
    view: () => (choice.up() && spec ? { key: spec.key, lit: choice.lit(), label: spec.choices.find((c) => c.id === choice.lit())?.label ?? '', left: choice.left() } : null),
    /** New presses of the controller. True when the choice took them (it is up). */
    pad({ left = false, right = false, up = false, down = false, a = false, b = false } = {}) {
      if (!choice.up()) return false;
      const autoS = riding() ? END.rideS : spec?.autoS ?? null;
      if (left || up) choice.move(-1, autoS); else if (right || down) choice.move(1, autoS);
      if (a) run(choice.take());
      else if (b) { choice.take('drive'); run('drive'); }
      draw();
      return true;
    },
    frame(dt) {
      if (!choice.up()) { if (spec) { dropped(); draw(); } return; }
      if (spec?.stale?.()) { api.close(); return; }
      const id = choice.step(dt, { hold: hold() });
      if (id) run(id); else draw();
    },
  };
  globalThis.__fogRaceEnd = api;
  return api;
}
