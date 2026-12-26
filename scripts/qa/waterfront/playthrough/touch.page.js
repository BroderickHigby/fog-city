// The touch player's page side (a scenario page file: runs after page.js with `pt` in reach).
// The game sees no gamepad. The bot's driving input goes to pt.sink, which asks the Node side
// (touch.mjs) for new touches and holds the virtual clock until they are sent, so the game never
// runs ahead of the thumbs. The layout look (pt.touchControls) lists every control a thumb can
// press now, with its box, whether a tap at its middle reaches it, and text that is cut.
pt.padHidden = true;
const T = (pt.touch = { key: '', pending: null, held: false, resetAsk: null, sent: 0, holds: 0, heldMs: 0, heldAt: 0 });

function raceFlags(i) {
  const r = i?.race;
  return { race: Boolean(r?.locked), tune: Boolean(r?.raceTune) };
}
pt.sink = (input, i) => {
  const want = input ? { steer: +(input.steer ?? 0), throttle: +(input.throttle ?? 0), brake: +(input.brake ?? 0), reverse: +(input.reverse ?? 0),
    boost: Boolean(input.boost), drift: Boolean(input.drift), rocket: Boolean(input.rocket), foot: Boolean(input.foot), forward: +(input.forward ?? 0) } : null;
  const speed = i?.onFoot ? 0 : (i?.car?.speed ?? 0), flags = raceFlags(i);
  // (a coarse key: steer in steps of .04, the pedal state, the speed band that changes the steer's shape)
  const q = (v, step) => Math.round(v / step);
  // The pedals, the buttons and the fingers on or off hold the clock until the touches are sent (a stop, a
  // start, a brake come in step with the game); a new steering angle goes as soon as the Node side can send it
  // (a hold for each one would cost a quarter of a second of real time).
  const pedals = !want ? 'none' : [want.throttle > .02 ? (want.throttle < .15 ? 1 : 2) : 0, want.brake > 0 ? (speed > .5 ? 'b' : 'h') : '', want.reverse > 0 ? 'r' : '',
    want.boost ? 'B' : '', want.drift ? 'D' : '', want.rocket ? 'R' : '', want.foot ? 'f' + q(want.forward, .1) : '', flags.race ? 'race' : '', flags.tune ? 'tune' : ''].join('|');
  const key = want ? pedals + '|' + q(want.steer, .04) + '|' + q(Math.abs(speed), 3) : 'none';
  if (key === T.key) return;
  // (at a crawl the bot steers round a curb or a parked car: there a late steer turns the car into it, so a new
  // angle holds the clock too; a swing of more than an eighth at speed holds it as well: a late swing makes the bot weave)
  // (measured from the angle the Node side last took, so small steps that add up count too)
  const steerJump = want ? Math.abs(want.steer - (T.steerTaken ?? 0)) : 0;
  const urgent = pedals !== T.pedals || (want && !want.foot && steerJump > (Math.abs(speed) < 3 ? .02 : Number(globalThis.__ptSteerHold ?? .04)));
  T.key = key;
  T.pedals = pedals;
  T.pending = { want, speed, ...flags, tick: i?.simTick ?? null };
  if (urgent && !T.held) { T.held = true; T.holds++; T.heldAt = pt.realNow(); pt.hold(true); pt.holdQuiet(true); keepFrames(); }
  T.changes = (T.changes ?? 0) + 1;
  // (a ping to the Node side, so it need not wait for its next look)
  try { window.__ptTouchPing?.(); } catch { /* no binding: the Node side's loop looks anyway */ }
};
// Chromium hands a touch move to the page with a frame. While the clock is held the game may ask for no
// frame, and the move would wait: ask for frames (that step no game time) until the touches are in.
function keepFrames() { if (T.held) requestAnimationFrame(keepFrames); }
/** A touch player has no R key: the Node side presses what the screen offers (the Reset button, or Menu > Return to route). */
pt.onReset = (i) => { T.resetAsk = { tick: i?.simTick ?? 0, x: i?.car?.x ?? 0, z: i?.car?.z ?? 0 }; };

// Where each stick's finger came down, as the game saw it (touch-driving.mjs takes its zero and its size there).
T.starts = {};
document.addEventListener('pointerdown', (e) => {
  const pad = e.target?.closest?.('.thumbstick');
  if (!pad || e.pointerType === 'mouse') return;
  const r = pad.getBoundingClientRect(), name = pad.classList.contains('drive-stick') ? 'drive' : 'steer';
  T.starts[name] = { x: e.clientX, y: e.clientY, size: name === 'drive' ? r.height : r.width, height: r.height, id: e.pointerId };
}, true);
function rectOf(el) {
  if (!el || el.hidden || !el.getClientRects().length) return null;
  const st = getComputedStyle(el);
  if (st.visibility === 'hidden' || st.display === 'none') return null;
  const r = el.getBoundingClientRect();
  return r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
}
function touchRects() {
  const steer = document.getElementById('steering')?.parentElement, drive = document.getElementById('drive-stick')?.parentElement;
  const buttons = {};
  for (const b of document.querySelectorAll('#touch [data-key]')) buttons[b.dataset.key] = rectOf(b);
  return { steer: rectOf(steer), drive: rectOf(drive), buttons };
}
/** The Node side's look: what to touch now (and the boxes to touch), and a reset the bot asked for. */
pt.touchTake = () => {
  const out = { pending: T.pending, reset: T.resetAsk, held: T.held };
  if (T.pending) { out.rects = touchRects(); out.starts = { ...T.starts }; T.steerTaken = T.pending.want?.steer ?? 0; }
  T.pending = null;
  T.resetAsk = null;
  return out;
};
pt.touchRelease = (fingers = null) => {
  if (fingers) T.fingers = fingers;
  if (T.held) { T.held = false; T.sent++; T.heldMs += pt.realNow() - T.heldAt; pt.holdQuiet(false); pt.hold(false); }
  return true;
};
/**
 * Resolves when the game's sticks read `want` ({ steer, drive, up } in percent, null: any), or after `ms` of real
 * time. One call that waits in the page: a poll from the Node side would keep the page's main thread busy and
 * the touch moves would wait behind it.
 */
pt.touchWait = (want, ms = 1500) => new Promise((done) => {
  const t0 = pt.realNow();
  const read = sticks;
  const ok = (got) => [want.steer, want.drive, want.up].every((w, k) => w == null || Math.abs(got[k] - w) <= 3);
  const check = () => {
    const got = read();
    if (ok(got)) { finish(true, got); return; }
    if (pt.realNow() - t0 > ms) { finish(false, got); return; }
    // (the real frame: in a quiet hold the game's own frames wait, and this look must not wait with them)
    pt.frames(1).then(check);
  };
  const onMove = () => queueMicrotask(() => { const got = read(); if (ok(got)) finish(true, got); });
  let over = false;
  function finish(yes, got) { if (over) return; over = true; document.removeEventListener('pointermove', onMove, true); done({ ok: yes, got, ms: Math.round(pt.realNow() - t0) }); }
  document.addEventListener('pointermove', onMove, true);
  // (the game's own listener runs first: read after it, on a microtask of the event)
  check();
});
/** Forget the last touches: the next look of the bot asks for its fingers again (after a tap lifted them). */
pt.touchAgain = () => { T.key = ''; T.pedals = ''; return true; };

/**
 * Where a tap of the Node side lands: tapWatch(sel, text) before the touch, tapLanded(ms) after it. That resolves
 * with { down, click, ms }: the first touch pointerdown and the click, each { ok: it reached the control, on: what
 * it reached }, or null when none came within `ms` of real time. A control can move between the bot's look and the
 * touch (with the bots' ?readyHold=1 the start menu's status line comes and goes while districts load, and "Start
 * race" jumps 44 px on a phone): then the click lands beside the control, and the Node side taps again.
 */
const OTHER_CONTROL = 'button, a[href], input, select, textarea, summary, label, [role="button"], [role="menuitem"], [role="tab"], [role="option"]';
pt.tapWatch = (sel, text = null) => {
  T.tapWatch?.off();
  const reaches = (el) => { const c = el?.closest?.(sel); return Boolean(c && (!text || c.textContent.trim().toLowerCase().includes(text.toLowerCase()))); };
  const nameOf = (el) => (el?.nodeType === 1 ? labelOf(el) : String(el?.nodeName ?? 'nothing'));
  const w = { down: null, click: null, wake: null };
  const onDown = (e) => { if (!w.down && e.pointerType !== 'mouse') w.down = { ok: reaches(e.target), on: nameOf(e.target) }; };
  // (a click that a label or the like hands on to the control comes second: one that reaches the control counts.
  // A click that lands on another control is held back: the control moved under the thumb, and a player whose screen
  // stood still would not have tapped that one. With the bots' ?readyHold=1 the start menu's status line comes and
  // goes, its buttons jump, and a tap meant for "Ride along" started "Fly around" (touch-ride-ferry on CI, Dec 19).
  // The miss is still noted, and the Node side taps again at the control's new place)
  const onClick = (e) => {
    const label = e.target?.closest?.('label');
    const ok = reaches(e.target) || Boolean(label?.control && reaches(label.control));
    if (!w.click?.ok) {
      const other = !ok && e.target?.closest?.(OTHER_CONTROL);
      if (other) { e.preventDefault(); e.stopImmediatePropagation(); }
      w.click = { ok, on: nameOf(e.target), ...(other ? { held: true } : {}) };
    }
    w.wake?.();
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('click', onClick, true);
  T.tapWatch = { w, off: () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('click', onClick, true); } };
  return true;
};
pt.tapLanded = (ms = 2000) => new Promise((done) => {
  const tw = T.tapWatch;
  if (!tw) { done(null); return; }
  const t0 = pt.realNow();
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    tw.off();
    if (T.tapWatch === tw) T.tapWatch = null;
    done({ down: tw.w.down, click: tw.w.click, ms: Math.round(pt.realNow() - t0) });
  };
  // (real frames and the real clock: the page's timers run on the game's clock. One frame after the click, so a
  // click handed on comes in too)
  const check = () => {
    if (over) return;
    if (tw.w.click) pt.frames(1).then(finish);
    else if (pt.realNow() - t0 > ms) finish();
    else pt.frames(1).then(check);
  };
  tw.w.wake = () => pt.frames(1).then(finish);
  check();
});

// A stuck finding carries what the thumbs did: the fingers down and the sticks' values the game read.
const takeFindings = pt.takeFindings;
pt.takeFindings = () => takeFindings().map((f) => (f.type === 'stuck' || f.type === 'reset-pressed' ? { ...f, touch: { fingers: T.fingers ?? [],
  steer: sticks()[0], drive: sticks()[1], pedals: T.pedals ?? null } } : f));

/**
 * The sticks' values as the game holds them, in percent: the wheel, the gas, and how far up the left thumb went
 * (on foot it walks). Not the range inputs' own value: a finger on a native range moves it too. The knob's
 * --stick-offset and --stick-rise are the game's values times 74 % (touch-driving.mjs display).
 */
function sticks() {
  const off = (id, sign, name = '--stick-offset') => { const pad = document.getElementById(id)?.parentElement; const v = parseFloat(pad?.style.getPropertyValue(name) || '0'); return Math.round(sign * v / .74) || 0; };
  return [off('steering', 1), off('drive-stick', -1), off('steering', -1, '--stick-rise')];
}
pt.sticks = sticks;

// ------------------------------------------------------------------ the layout look
function visibleControl(el) {
  if (!el.getClientRects().length || el.closest('[hidden]') || el.closest('[inert]')) return false;
  // (inside a closed fold: laid out, not shown; its summary is the control)
  const fold = el.closest('details:not([open])');
  if (fold && !el.closest('summary')) return false;
  // (an open Menu or list of races is a dialog over the game: only its own controls and the button that opened it count then)
  for (const [id, opener] of [['options', 'menu'], ['race-courses', 'race-start']]) {
    const panel = document.getElementById(id);
    if (panel && !panel.hidden && !panel.contains(el) && el.id !== opener) return false;
  }
  const st = getComputedStyle(el);
  if (st.visibility === 'hidden' || st.pointerEvents === 'none') return false;
  if (el.disabled) return false;
  let o = 1;
  for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
  if (o < .1) return false;
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
}
function labelOf(el) {
  const name = el.getAttribute('aria-label') || el.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) || el.title || '';
  return (el.id ? '#' + el.id : el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName.toLowerCase()) + (name ? ` "${name}"` : '');
}
function describe(el) {
  if (!el) return 'nothing (off the page)';
  return labelOf(el.closest('button, a, [role=button], label, section, div') ?? el);
}
/** Text that does not fit its control: wider than the box (or cut off by overflow). */
function cutText(el) {
  if (el.matches('.thumbstick, select, input')) return null;
  const r = el.getBoundingClientRect(), st = getComputedStyle(el);
  if (st.overflow !== 'visible' && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2)) return `text needs ${el.scrollWidth} x ${el.scrollHeight}, box ${el.clientWidth} x ${el.clientHeight}`;
  // (a note that floats beside its button, or one that is not shown now, is no text of the button's own box)
  const own = (n) => { for (let p = n.parentElement; p && p !== el; p = p.parentElement) { const q = getComputedStyle(p); if (/absolute|fixed/.test(q.position) || q.opacity === '0' || q.visibility === 'hidden') return false; } return true; };
  const t = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, width: 0, height: 0 }, range = document.createRange();
  for (const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); walk.nextNode();) {
    if (!walk.currentNode.data.trim() || !own(walk.currentNode)) continue;
    range.selectNodeContents(walk.currentNode);
    const q = range.getBoundingClientRect();
    if (!q.width) continue;
    Object.assign(t, { left: Math.min(t.left, q.left), top: Math.min(t.top, q.top), right: Math.max(t.right, q.right), bottom: Math.max(t.bottom, q.bottom) });
    t.width = t.right - t.left; t.height = t.bottom - t.top;
  }
  if (t.width && (t.left < r.left - 2 || t.right > r.right + 2 || t.top < r.top - 2 || t.bottom > r.bottom + 2)) return `text ${Math.round(t.width)} x ${Math.round(t.height)} spills out of its ${Math.round(r.width)} x ${Math.round(r.height)} box`;
  if (t.width && (t.left < 0 || t.right > innerWidth || t.top < 0 || t.bottom > innerHeight)) return 'text runs off the screen';
  return null;
}
/** How far a finger may land from the middle of a control and still press it: a small sign can have a larger area round it. */
function tapArea(el, cx, cy, far = 30) {
  const on = (x, y) => { const top = document.elementFromPoint(x, y); return Boolean(top && (el === top || el.contains(top))); };
  const reach = (dx, dy) => { let d = 0; while (d < far && on(cx + dx * (d + 1), cy + dy * (d + 1))) d++; return d; };
  return { width: reach(-1, 0) + reach(1, 0), height: reach(0, -1) + reach(0, 1) };
}
/** The panel that scrolls `el` (the Menu, the start menu on a small phone), or null. */
function scrollBox(el) {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
  return null;
}
pt.touchControls = () => {
  const found = [...document.querySelectorAll('button, a[href], select, [role="button"], #touch .thumbstick, input:not([type="range"]):not([type="hidden"])')].filter(visibleControl);
  // (a control inside another listed control is part of it)
  // (what lies under the open list of races waits until it closes: only the list counts there)
  const dialog = document.querySelector('#race-courses:not([hidden])');
  const waits = (el) => { const r = el.getBoundingClientRect(); return Boolean(dialog && !dialog.contains(el) && dialog.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))); };
  const list = found.filter((el) => !found.some((o) => o !== el && o.contains(el)) && !waits(el));
  const controls = list.map((el) => {
    const at = el.getBoundingClientRect(), scroll = Boolean(el.closest('#options, #intro, #race-courses'));
    // (under the fold of its panel: whether it is covered, and its text, are looked at where the player scrolls to it)
    const box = scroll ? scrollBox(el) : null, was = box?.scrollTop, b = box?.getBoundingClientRect();
    if (box) box.scrollTop += Math.min(0, at.top - b.top) || Math.max(0, at.bottom - b.bottom);
    const r = el.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const onScreen = cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight;
    const top = onScreen ? document.elementFromPoint(cx, cy) : null;
    const hit = onScreen ? Boolean(top && (el === top || el.contains(top) || (el.control && el.control === top))) : null;
    const tap = hit && (r.width < 44 || r.height < 44) ? tapArea(el, cx, cy) : null;
    const cut = cutText(el);
    if (box) box.scrollTop = was;
    return { label: labelOf(el), rect: { x: at.x, y: at.y, width: at.width, height: at.height }, tap, hit, cover: hit === false ? describe(top) : null, cut, scroll };
  });
  // HUD panels a control must not sit on (a control inside one is part of it)
  for (const el of document.querySelectorAll('#navcard, #meter, #hud header, #notice, #race-status, #race-count, #sticky-pay, #sticky-fare, .sticky-card, #reset-hint')) {
    if (!rectOf(el) || el.closest('[hidden]')) continue;
    const r = el.getBoundingClientRect(), label = labelOf(el).split(' "')[0];
    for (let k = 0; k < list.length; k++) if (el.contains(list[k])) (controls[k].inside ??= []).push(label);
    controls.push({ label, rect: { x: r.x, y: r.y, width: r.width, height: r.height }, instrument: true, scroll: false });
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const ps = getComputedStyle(probe), safe = { top: parseFloat(ps.paddingTop) || 0, right: parseFloat(ps.paddingRight) || 0, bottom: parseFloat(ps.paddingBottom) || 0, left: parseFloat(ps.paddingLeft) || 0 };
  probe.remove();
  const se = document.scrollingElement;
  return { controls, viewport: { width: innerWidth, height: innerHeight }, safe, scroll: { x: scrollX, y: scrollY, width: se.scrollWidth, height: se.scrollHeight }, zoom: visualViewport ? +visualViewport.scale.toFixed(3) : 1 };
};

pt.views.touch = () => {
  const hint = document.getElementById('reset-hint');
  return {
    steer: sticks()[0], drive: sticks()[1],
    resetHint: hint && !hint.hidden ? hint.textContent.replace(/\s+/g, ' ').trim().slice(0, 120) : null,
    interact: (() => { const b = document.getElementById('touch-interact'); return b && !b.hidden ? b.textContent.trim() : null; })(),
    holds: T.holds, changes: T.changes ?? 0, sent: T.sent, heldMs: Math.round(T.heldMs), scrollY, zoom: visualViewport ? +visualViewport.scale.toFixed(3) : 1,
  };
};
