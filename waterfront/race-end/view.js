// The list after a race on the screen (choice.mjs has the rules). It opens by itself on the left, between the cash and the small map:
// the road, the result card (top right) and the bottom row stay clear (issue 848; it grew out of the few buttons of issue 833).
// globalThis.__fogRaceEnd: offer({ key, choices: [{ id, group, label, note, run }], pick, ridePick, autoS, stays, drive, stale, gone }),
// close(prefix), up(), view(), pad({ left, right, up, down, a, b }), frame(dt). main.js offers the result card's list and reads the
// pad; sticky/index.js offers the one after the opening race.
import { END, GROUPS, createEndChoice, drivenOn, drivenWay } from './choice.mjs';

const TIP_MS = 7000;

/**
 * parent: the page's layer. riding(): a trainer rider is on (the lit row starts by itself while the legs keep going: END.rideS).
 * away(): the player is at something else (on foot, a rider, the map, a ride along): any list goes.
 * hold(): the count waits (a menu is open, the rider stopped pedalling). blocked(): a page stands over the game and has the keys. device(): 'keys' | 'pad' | 'touch'. me(): { x, z, gas }, the car.
 */
export function attachRaceEnd({ parent, riding = () => false, away = () => false, hold = () => false, blocked = () => false, device = () => 'keys', me = () => null, doc = document } = {}) {
  const choice = createEndChoice();
  let spec = null, box = null, tip = null, tipTimer = 0, drawn = '', from = null, on = null, rode = false;
  /** T, or the controller's button with the two squares on it: what opens the races at any other time. '' on a touch screen. */
  const key = () => ({ keys: 'T', pad: 'View ⧉' })[device()] ?? '';
  // (the list went with nothing taken: closed, driven on from, or something else began)
  const dropped = ({ tell = false } = {}) => { const s = spec; spec = null; s?.gone?.(); if (tell) showTip(); };
  const run = (id) => { const c = spec?.choices.find((it) => it.id === id); const s = spec; spec = null; draw(); if (c) c.run(); else if (id === 'drive') { s?.drive?.(); showTip(); } };
  function showTip() {
    tip?.remove(); clearTimeout(tipTimer); tip = null;
    const name = key();
    if (!name) return; // (on a touch screen the Race button is there all the time)
    tip = Object.assign(doc.createElement('div'), { id: 'race-end-tip' });
    tip.setAttribute('role', 'status');
    tip.append('Press ', Object.assign(doc.createElement('kbd'), { textContent: name }), ' for more races');
    parent?.append(tip);
    tipTimer = setTimeout(() => { tip?.remove(); tip = null; }, TIP_MS);
  }
  function build() {
    box = doc.createElement('div');
    box.id = 'race-end-choice';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'What to do next');
    const head = Object.assign(doc.createElement('div'), { className: 'head' }), shut = Object.assign(doc.createElement('button'), { type: 'button', textContent: '×' });
    shut.setAttribute('aria-label', 'Close and drive on');
    shut.onclick = () => { choice.take('drive'); run('drive'); };
    head.append(Object.assign(doc.createElement('b'), { textContent: 'What next?' }), shut);
    const rows = Object.assign(doc.createElement('div'), { className: 'rows' });
    let group = null, n = 0;
    for (const c of spec.choices) {
      if (c.group && c.group !== group) { group = c.group; rows.append(Object.assign(doc.createElement('h3'), { textContent: GROUPS[group] ?? group })); }
      const b = Object.assign(doc.createElement('button'), { type: 'button' });
      b.dataset.id = c.id;
      b.append(Object.assign(doc.createElement('kbd'), { textContent: ++n <= 9 ? String(n) : '' }), Object.assign(doc.createElement('span'), { textContent: c.label }), doc.createElement('i'));
      if (c.note) b.append(Object.assign(doc.createElement('small'), { textContent: c.note }));
      b.onclick = () => { choice.take(c.id); run(c.id); };
      rows.append(b);
    }
    box.append(head, rows, Object.assign(doc.createElement('div'), { className: 'foot' }));
    parent?.append(box);
  }
  function draw() {
    if (!choice.up() || !spec) { box?.remove(); box = null; drawn = ''; return; }
    if (box && box.dataset.key !== spec.key) { box.remove(); box = null; drawn = ''; }
    if (!box) { build(); box.dataset.key = spec.key; }
    const lit = choice.lit(), left = choice.left(), hand = device();
    const text = lit + '|' + (left === null ? '' : Math.ceil(left)) + '|' + hand;
    if (text === drawn) return;
    const moved = drawn.split('|')[0] !== lit;
    drawn = text;
    box.dataset.hand = hand;
    for (const b of box.querySelectorAll('.rows button')) {
      const is = b.dataset.id === lit;
      b.classList.toggle('lit', is);
      if (is) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      b.querySelector('i').textContent = is && left !== null ? Math.max(0, Math.ceil(left)) + ' s' : '';
      if (is && moved) b.scrollIntoView?.({ block: 'nearest' });
    }
    const foot = box.querySelector('.foot'), k = (t) => Object.assign(doc.createElement('kbd'), { textContent: t });
    if (hand === 'pad') foot.replaceChildren(k('D-pad'), ' choose ', k('A'), ' go ', k('B'), ' close', doc.createElement('br'), k('View ⧉'), ' opens the races any time');
    else if (hand === 'keys') foot.replaceChildren(k('Enter'), ' go ', k('1–9'), ' pick ', k('Esc'), ' close', doc.createElement('br'), k('T'), ' opens the races any time');
    else foot.replaceChildren();
  }
  const api = {
    /** A list for `spec.key`; asked again with the same key it changes nothing. */
    offer(s) {
      const ride = riding();
      const autoS = ride ? END.rideS : s.autoS ?? null;
      if (!choice.open(s.key, s.choices.map((c) => c.id), { pick: (ride ? s.ridePick : null) ?? s.pick ?? null, autoS, stays: Boolean(s.stays) })) return false;
      tip?.remove(); tip = null;
      spec = s; from = me(); on = null; rode = ride; draw();
      return true;
    },
    close(prefix = '') { choice.close(prefix); if (!choice.up() && spec) dropped(); draw(); },
    up: () => choice.up(),
    /** A trainer rider is on (sticky/index.js: the next race after the opening one is then a long one). */
    riding: () => riding(),
    /** { key, lit, label (the lit one's), left (s, or null), ids } or null. */
    view: () => (choice.up() && spec ? { key: spec.key, lit: choice.lit(), label: spec.choices.find((c) => c.id === choice.lit())?.label ?? '', left: choice.left(), ids: spec.choices.map((c) => c.id) } : null),
    /** New presses of the controller. True when the list took them (it is up). */
    pad({ left = false, right = false, up = false, down = false, a = false, b = false } = {}) {
      if (!choice.up()) return false;
      const autoS = riding() ? END.rideS : spec?.autoS ?? null;
      if (left || up) choice.move(-1, autoS); else if (right || down) choice.move(1, autoS);
      if (a) run(choice.take());
      else if (b) { choice.take('drive'); run('drive'); }
      draw();
      return true;
    },
    /** A key of the keyboard, by its name. True when it was the list's: 1 to 9 a row, Enter the lit one, Escape closes. (T opens the races: race/index.js startPress.) */
    press(name) {
      if (!choice.up() || !spec) return false;
      const n = /^[1-9]$/.test(name) ? spec.choices[Number(name) - 1]?.id : null;
      if (n) { choice.take(n); run(n); return true; }
      if (name === 'Enter') { run(choice.take()); return true; }
      if (name === 'Escape') { choice.take('drive'); run('drive'); return true; }
      return false;
    },
    frame(dt) {
      if (!choice.up()) { if (spec) { dropped(); draw(); } return; }
      if (away() || spec?.stale?.()) { api.close(); return; }
      // (the trainer is gone: its count goes with it, the caller's own stays. One that comes now starts no count)
      if (rode && !riding()) { rode = false; choice.count(spec?.autoS ?? null); }
      // (the gas down and well on his way: he wants the road, not the list. A trainer rider rolls on by himself: the count is his)
      const at = me();
      if (spec?.stays && !riding() && at && from) {
        on = drivenOn(on, { meters: drivenWay(on, from, at), gas: at.gas, dt }); from = at;
        if (on.away) { choice.close(); dropped({ tell: true }); draw(); return; }
      }
      const id = choice.step(dt, { hold: hold() });
      if (id) run(id); else draw();
    },
  };
  doc.addEventListener?.('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || !choice.up() || blocked()) return;
    if (/^(input|textarea|select)$/i.test(e.target?.tagName ?? '')) return;
    if (e.key === 'Enter' && e.target?.closest?.('#race-end-choice button')) return; // (a button that has the focus is pressed by the browser: the ×, another row)
    if (api.press(e.key)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  globalThis.__fogRaceEnd = api;
  return api;
}
