// The loop player's thumbs: the touch bot's fingers (playthrough/touch-core.mjs, touch.page.js) as touch pointer
// events made in the page. The game reads them like a finger's; the browser's own gestures (scroll, zoom, sound
// that waits for a real touch) are not tested by them.
/* global pt, LT, fingersFor */
const IDS = { steer: 9001, drive: 9002, 'key:drift': 9003, 'key:shift': 9004, 'key:w': 9005, 'key:s': 9006, tap: 9009 };
const mine = new Set(Object.values(IDS)), down = new Map(); // finger -> { x, y, target }
// (a browser refuses to capture a pointer that it did not make; a touch goes to the element it began on anyway)
for (const name of ['setPointerCapture', 'releasePointerCapture']) {
  const real = Element.prototype[name];
  Element.prototype[name] = function (id) { return mine.has(id) ? undefined : real.call(this, id); };
}
function send(type, name, p) {
  const target = type === 'pointerdown' ? document.elementFromPoint(p.x, p.y) : down.get(name)?.target;
  if (!target) return null;
  target.dispatchEvent(new PointerEvent(type, { pointerId: IDS[name], pointerType: 'touch', isPrimary: name === 'steer' || name === 'tap', clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y,
    button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, width: 16, height: 16, pressure: type === 'pointerup' ? 0 : .5, bubbles: true, cancelable: true, composed: true, view: window }));
  if (type === 'pointerup') down.delete(name); else down.set(name, { x: p.x, y: p.y, target });
  return target;
}
function lift(names = [...down.keys()]) { for (const name of names) send('pointerup', name, down.get(name)); }
let tapping = 0;
/** Put the thumbs where the bot's last input wants them. */
function place() {
  const got = pt.touchTake();
  if (got.reset) LT.resetAsked = got.reset;
  const p = got.pending;
  if (p && !tapping) {
    const starts = {};
    for (const name of ['steer', 'drive']) if (got.starts[name] && down.has(name)) starts[name] = got.starts[name];
    const want = fingersFor(p.want, got.rects, { speed: p.speed, race: p.race, tune: p.tune, starts });
    lift([...down.keys()].filter((name) => !want[name]));
    for (const [name, at] of Object.entries(want)) {
      // (a stick takes its zero where the thumb lands: land in its middle, then move)
      if (!down.has(name)) send('pointerdown', name, at.land ?? at);
      const now = down.get(name);
      if (now && (Math.abs(now.x - at.x) > .05 || Math.abs(now.y - at.y) > .05)) send('pointermove', name, at);
    }
  }
  pt.touchRelease([...down.keys()]);
}
// (touch.page.js calls this each time the bot wants something new)
window.__ptTouchPing = place;

const shown = (el) => Boolean(el.getClientRects().length) && !el.closest('[hidden]') && getComputedStyle(el).visibility !== 'hidden';
const find = (selector, text = null) => [...document.querySelectorAll(selector)].find((el) => shown(el) && (!text || el.textContent.trim().toLowerCase().includes(text.toLowerCase()))) ?? null;
/** A tap on a control, once it stands still. Returns what the finger met: 'ok', 'missing', 'disabled' or 'covered by ...'. */
async function tap(selector, { text = null, wait = 6000 } = {}) {
  const until = LT.native.now() + wait;
  let el = null, box = null, still = false, state = 'missing';
  tapping++;
  try {
    lift();
    while (LT.native.now() < until && !still) {
      el = find(selector, text);
      state = !el ? 'missing' : el.disabled ? 'disabled' : 'ok';
      if (state === 'ok') { el.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' }); const r = el.getBoundingClientRect(); still = Boolean(box) && Math.abs(r.x - box.x) < 1 && Math.abs(r.y - box.y) < 1; box = r; }
      if (!still) await LT.sleep(150);
    }
    if (state === 'ok') {
      const p = { x: box.x + box.width / 2, y: box.y + box.height / 2 }, hit = document.elementFromPoint(p.x, p.y);
      if (!hit || !(hit === el || el.contains(hit))) state = 'covered by ' + (hit ? '<' + hit.tagName.toLowerCase() + (hit.id ? ' #' + hit.id : hit.className ? ' .' + String(hit.className).split(' ')[0] : '') + '>' : 'the edge of the screen');
      if (hit) {
        send('pointerdown', 'tap', p);
        await LT.sleep(70);
        send('pointerup', 'tap', p);
        hit.dispatchEvent(new PointerEvent('click', { pointerId: IDS.tap, pointerType: 'touch', detail: 1, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true, composed: true, view: window }));
      }
    }
  } finally { tapping--; pt.touchAgain(); }
  LT.log('tap', { selector, text, state, at: box && [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] });
  return state;
}
LT.hands = { tap, lift, find, shown };
