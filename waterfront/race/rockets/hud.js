// The rocket HUD (issues 712, 713): how many rockets are left (a count and a reload bar) and the button that fires them (Y on a
// controller, X at the keys), the car's health, and four things that come and go: the how-to-fire callout at Go, a lock mark over
// the car a rocket would chase, a hit or miss line at the top, and the warning of a missile coming at the player with how to dodge it.
// Its own elements and small style sheet (as hud-boost.js). The touch button is in index.html (data-key="rocket", main.js shows it in
// a race). The words come from feedback.mjs.
import { hintDevice } from '../nos-hint-view.js';

const CSS = `
#race-rockets { position: absolute; right: 196px; bottom: 22px; display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 9px;
  border-radius: 6px; background: rgba(15, 26, 29, .78); pointer-events: none; font: 700 13px/1 'Avenir Next', 'Helvetica Neue', sans-serif;
  letter-spacing: .06em; color: #ffe6d2; box-shadow: 0 0 0 1px #ff8a5c44; }
#race-rockets[hidden] { display: none; }
#race-rockets .count { font-size: 22px; min-width: 2ch; text-align: right; color: #fff; text-shadow: 0 0 8px #ff7a3c; }
#race-rockets .count.empty { color: #ff8a7a; text-shadow: none; }
#race-rockets .of { opacity: .6; font-size: 12px; margin-left: -5px; }
#race-rockets .bar { width: 40px; height: 4px; border-radius: 2px; background: #ffffff22; overflow: hidden; }
#race-rockets .bar b { display: block; height: 100%; width: 0; background: #ff9a5c; }
#race-rockets kbd { font: 700 13px/1 Menlo, monospace; padding: 3px 6px; border-radius: 4px; background: #ff7a3c; color: #1b1310; }
#race-rockets .fire { font-size: 11px; opacity: .85; }
#race-rockets .health { display: flex; align-items: center; gap: 5px; margin-left: 4px; padding-left: 9px; border-left: 1px solid #ffffff2a; }
#race-rockets .health i { display: block; width: 60px; height: 7px; border-radius: 4px; background: #ffffff22; overflow: hidden; }
#race-rockets .health i b { display: block; height: 100%; width: 100%; background: #5fd38a; transition: width .2s; }
#race-rockets .health.low i b { background: #ffb347; }
#race-rockets .health.wrecked i b { background: #ff5a4a; }
#race-rockets-tip { position: absolute; right: 196px; bottom: 66px; max-width: 330px; padding: 10px 13px; border-radius: 8px; pointer-events: none;
  background: rgba(20, 14, 10, .9); color: #fff; font: 600 15px/1.3 'Avenir Next', 'Helvetica Neue', sans-serif; box-shadow: 0 0 0 2px #ff7a3c; }
#race-rockets-tip kbd { font: 700 14px/1 Menlo, monospace; padding: 2px 6px; border-radius: 4px; background: #ff7a3c; color: #1b1310; }
#race-rockets-tip[hidden], #race-rockets-line[hidden], #race-rockets-lock[hidden], #race-rockets-incoming[hidden], #race-rockets-flash[hidden] { display: none; }
#race-rockets-flash { position: fixed; inset: 0; pointer-events: none; background: radial-gradient(circle at 50% 45%, #fff3d6 0%, #ffb35c 55%, #ff6a2a 100%); mix-blend-mode: screen; opacity: 0; }
#race-rockets-line { position: absolute; left: 50%; top: max(104px, var(--under, 0px)); transform: translateX(-50%); padding: 8px 18px; border-radius: 999px; pointer-events: none;
  font: 800 24px/1.1 'Avenir Next', 'Helvetica Neue', sans-serif; letter-spacing: .03em; color: #fff; background: rgba(15, 20, 24, .82); white-space: nowrap; }
#race-rockets-line.out { color: #ffd27a; text-shadow: 0 0 14px #ff5a1f; box-shadow: 0 0 0 2px #ff7a3c; font-size: 30px; }
#race-rockets-line.hit { color: #ffe6b0; box-shadow: 0 0 0 2px #ffb347; }
#race-rockets-line.miss { color: #c8d0d4; font-size: 20px; }
#race-rockets-line.pop { color: #c8f0ff; font-size: 18px; }
#race-rockets-lock { position: absolute; left: 0; top: 0; width: 64px; height: 44px; margin: -22px 0 0 -32px; pointer-events: none;
  border: 3px solid #ff4a3a; border-radius: 6px; box-shadow: 0 0 10px #ff4a3a99; }
#race-rockets-lock::after { content: 'LOCK'; position: absolute; left: 50%; top: -19px; transform: translateX(-50%); font: 800 11px/1 Menlo, monospace;
  color: #ff6a5a; letter-spacing: .1em; }
#race-rockets-incoming { position: absolute; left: 50%; top: max(150px, var(--under, 0px)); transform: translateX(-50%); padding: 9px 16px; border-radius: 8px; pointer-events: none;
  font: 800 18px/1.2 'Avenir Next', 'Helvetica Neue', sans-serif; color: #fff; background: rgba(170, 24, 16, .88); white-space: nowrap;
  animation: race-rockets-blink .5s steps(2) infinite; }
#race-rockets-incoming .way { display: inline-block; margin-right: 8px; transition: transform .1s; }
@keyframes race-rockets-blink { 50% { background: rgba(110, 10, 6, .92); } }
/* (a computer: the line with the prizes stands in the room between the small map and this box, so that neither covers the other) */
@media not all and (pointer: coarse) {
  body:has(#race-rockets:not([hidden])) #notice { left: calc((100vw - 371px) / 2); max-width: calc(100vw - 821px); }
  body.control-bar-on:has(#race-rockets:not([hidden])) #notice { left: calc((100vw - 394px) / 2); max-width: calc(100vw - 842px); } /* (over the row of controls the box stands farther to the left: control-hints/bar.js) */
  /* (a narrower window has too little room there, the line became a column of single words: it stands over the box, between the small map and the speed) */
  @media (max-width: 1270px) {
    body:has(#race-rockets:not([hidden])) #notice { left: calc((100vw + 63px) / 2); max-width: max(220px, calc(100vw - 387px)); bottom: 66px; }
    body.control-bar-on:has(#race-rockets:not([hidden])) #notice { left: calc((100vw + 63px) / 2); max-width: max(220px, calc(100vw - 387px)); bottom: 152px; }
  }
  /* ("Hold RB to drift", control-hints/view.js, stands in the middle of the window, over the row of controls. The line with the prizes reaches up to it, and in
     a window of up to 1440 px this box reaches under it: it stands over both. The line of the radio, #bayfm-line, keeps its own place for it) */
  body.control-bar-on:has(#race-rockets:not([hidden])):has(#notice:not([hidden])):not(:has(#bayfm-line:not([hidden]))) #control-hint { bottom: 152px; }
  @media (max-width: 1440px) { body.control-bar-on:has(#race-rockets:not([hidden])):not(:has(#bayfm-line:not([hidden]))) #control-hint { bottom: 152px; } }
  @media (max-width: 1270px) { body.control-bar-on:has(#race-rockets:not([hidden])):has(#notice:not([hidden])):not(:has(#bayfm-line:not([hidden]))) #control-hint { bottom: 228px; } }
}
/* (phones: the count is on the Rocket button itself, which stands over the gas stick, out of the touch row's grid:
   in the grid it took the middle cell over the speed, and a box at the top lay over the place and time) */
@media (pointer: coarse) { #race-rockets, #race-rockets-tip { display: none !important; } #race-rockets-line { top: max(64px, var(--under, 0px)); font-size: 18px; } #race-rockets-incoming { top: max(100px, var(--under, 0px)); font-size: 14px; } }
#touch [data-key="rocket"] { position: absolute; right: 0; bottom: calc(100% + var(--pad-gap, 8px)); width: max(96px, calc(var(--primary-height, 96px) * 1.05));
  height: var(--utility-size, 52px); min-height: 44px; white-space: nowrap; pointer-events: auto; }
#touch [data-key="rocket"] em { font-style: normal; margin-left: 5px; opacity: .85; }

`;

/** What else stands at the top middle of a race: the place, the time against the ghost, Dax's words, the next turn, "Back to the course". The line of a
 *  hit and the warning of a missile stand so far (px) under all of it that shows. While one of them is there: at once when one of those comes, goes, moves
 *  or gets other words, and every so many looks (a box can grow by itself). */
const ABOVE = ['race-status', 'race-ghost', 'race-caption', 'race-turn', 'race-recovery'], GAP = 8, AGAIN = 6;

export function createRocketHud({ parent = globalThis.document?.body } = {}) {
  const doc = parent?.ownerDocument;
  if (!doc) return { show() {}, update() {}, health() {}, line() {}, tip() {}, lock() {}, incoming() {}, flash() {}, below() {}, dispose() {} };
  if (!doc.getElementById('race-rockets-css')) {
    const style = Object.assign(doc.createElement('style'), { id: 'race-rockets-css', textContent: CSS });
    doc.head.append(style);
  }
  const el = doc.createElement('div');
  el.id = 'race-rockets';
  el.hidden = true;
  el.setAttribute('aria-label', 'Rockets');
  el.innerHTML = '<span>ROCKETS</span><span class="count">8</span><span class="of">/8</span><span class="bar"><b></b></span><kbd>X</kbd><span class="fire">FIRE</span>'
    + '<span class="health"><span>CAR</span><i><b></b></i></span>';
  parent.append(el);
  const count = el.querySelector('.count'), of = el.querySelector('.of'), bar = el.querySelector('.bar b'), cap = el.querySelector('kbd');
  const healthBox = el.querySelector('.health'), healthBar = el.querySelector('.health i b');
  const made = (id) => { const n = doc.createElement('div'); n.id = id; n.hidden = true; parent.append(n); return n; };
  const tipEl = made('race-rockets-tip'), lineEl = made('race-rockets-line'), lockEl = made('race-rockets-lock'), warnEl = made('race-rockets-incoming'), flashEl = made('race-rockets-flash');
  let flashNow = 0;
  lineEl.setAttribute?.('role', 'status');
  warnEl.setAttribute?.('role', 'alert');
  // (the touch button shows the rounds too)
  const button = doc.querySelector('#touch [data-key="rocket"]');
  let buttonCount = null;
  if (button) { button.textContent = 'Rocket'; buttonCount = button.appendChild(doc.createElement('em')); }
  /** The hit line, and under it the warning, below everything that is at the top middle now. */
  function place() {
    const from = parent.getBoundingClientRect?.().top ?? 0, box = (n) => (n && !n.hidden ? n.getBoundingClientRect?.() : null);
    const above = ABOVE.map((id) => box(doc.getElementById(id))).filter((b) => b?.width > 0);
    for (const n of [lineEl, warnEl]) {
      const b = box(n);
      if (!b?.width) continue;
      const under = Math.max(0, ...above.filter((a) => a.left < b.right && a.right > b.left).map((a) => a.bottom + GAP - from));
      n.style.setProperty('--under', Math.ceil(under) + 'px');
      above.push(n.getBoundingClientRect());
    }
  }
  const there = () => ABOVE.map((id) => { const n = doc.getElementById(id); return n && !n.hidden ? (n.textContent?.length ?? 0) + (n.style?.top ?? '') : -1; }).join();
  let shown = false, last = '', looks = 0, asked = 0, lastHealth = '', lastTip = null, lastLine = '', lastWarn = '', lockShown = false, stood = '';
  return {
    show(on) {
      if (on === shown) return;
      shown = on; el.hidden = !on;
      if (!on) { tipEl.hidden = true; lockEl.hidden = true; warnEl.hidden = true; lastTip = null; lastWarn = ''; lockShown = false; }
    },
    /** h: launcherHud(); racing: the race is on. */
    update(h, racing) {
      const look = looks++;
      if (!shown) return;
      // (the button in the player's hands: Y on a controller, X at the keys; asked for every two seconds or so)
      if (look % 120 === 0) { const name = hintDevice() === 'pad' ? 'Y' : 'X'; if (cap.textContent !== name) cap.textContent = name; }
      const key = h.rounds + ':' + h.most + ':' + Math.round(h.reload * 20) + ':' + racing;
      if (key === last) return;
      last = key;
      count.textContent = String(h.rounds);
      of.textContent = '/' + h.most;
      count.classList.toggle('empty', h.rounds < 1);
      if (buttonCount) buttonCount.textContent = String(h.rounds);
      button?.setAttribute('aria-label', 'Rocket, ' + h.rounds + ' left');
      bar.style.width = (h.rounds >= h.most ? 100 : Math.round(h.reload * 100)) + '%';
      el.style.opacity = racing ? '1' : '.55';
    },
    /** Each frame after the race's own screen has changed (main.js): Dax can begin to speak in this very frame. */
    below() {
      if (!lastLine && !lastWarn) return;
      const now = there();
      if (now !== stood || ++asked % AGAIN === 0) { stood = now; place(); }
    },
    /** The car's health, 0..100, and whether it is wrecked (limping). */
    health(value, wrecked = false) {
      const key = Math.round(value) + ':' + wrecked;
      if (key === lastHealth) return;
      lastHealth = key;
      healthBar.style.width = Math.round(value) + '%';
      healthBox.classList.toggle('low', value < 40);
      healthBox.classList.toggle('wrecked', Boolean(wrecked));
      healthBox.setAttribute?.('aria-label', 'Car health ' + Math.round(value) + '%');
    },
    /** A hit or miss line ({ text, kind }) or null to take it away. */
    line(l) {
      const key = l ? l.kind + ':' + l.text : '';
      if (key === lastLine) return;
      lastLine = key;
      lineEl.hidden = !l;
      if (!l) return;
      lineEl.textContent = l.text;
      lineEl.className = l.kind;
      place(); stood = null; // (and again in this frame, after the race's own screen: below)
    },
    /** The how-to-fire callout ({ button, text }) or null. */
    tip(t) {
      const text = t?.text ?? null;
      if (text === lastTip) return;
      lastTip = text;
      tipEl.hidden = !t || !shown;
      if (!t) return;
      tipEl.textContent = t.text;
    },
    /** The lock mark at screen point { x, y } (css px) or null. */
    lock(p) {
      if (!p) { if (lockShown) { lockEl.hidden = true; lockShown = false; } return; }
      if (!lockShown) { lockEl.hidden = false; lockShown = true; }
      lockEl.style.transform = 'translate(' + Math.round(p.x) + 'px,' + Math.round(p.y) + 'px)';
    },
    /** The warning of a missile coming at the player: words and side (-1 left .. 1 right), or null. */
    incoming(words, side = 0, behind = false) {
      const key = words ? words + ':' + Math.round(side * 4) + behind : '';
      if (key === lastWarn) return;
      lastWarn = key;
      warnEl.hidden = !words;
      if (!words) return;
      const arrow = behind ? (side < -.3 ? '↙' : side > .3 ? '↘' : '↓') : (side < -.3 ? '↖' : side > .3 ? '↗' : '↑');
      warnEl.textContent = arrow + '  ' + words;
      place(); stood = null;
    },
    /** The warm flash of a blast near the player (blast-fx.mjs flashAt), 0..1. */
    flash(v) {
      const k = Math.round(Math.max(0, Math.min(1, v)) * 50) / 50;
      if (k === flashNow) return;
      flashNow = k; flashEl.hidden = k <= 0; flashEl.style.opacity = String(k);
    },
    dispose() { el.remove(); tipEl.remove(); lineEl.remove(); lockEl.remove(); warnEl.remove(); flashEl.remove(); },
  };
}
