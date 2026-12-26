// Race Dax, milestone M3: the boost and drift HUD (race plan 2.9). It makes its own elements and
// its own small style sheet, so index.html and style.css need no change:
//  - four boost pips beside the speed (each fills as the meter does; the ready pips glow, a firing
//    burst drains its pip), and three small drift-level pips under them;
//  - the bottles held past those four, as a number ("+3");
//  - a short line over the speed when something pays: "Drift 2 +3.0", "Boost cell +25",
//    "Gold cell · full", "Launch +25", "Slipstream", "Near miss +5".
import { BOOST } from './boost.mjs';
import { DRIFT } from './drift.mjs';
import { PICKUPS } from './pickups.mjs';

/** A small NOS bottle (SVG), blue or gold: the hint's icon and the bottle that flies to the meter. */
export function canSvg(gold = false) {
  const body = gold ? ['#8a5a06', '#ffcf3a', '#fff0b0'] : ['#0b3fa8', '#2f8bff', '#a8d4ff'];
  return `<svg viewBox="0 0 16 30" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="nc${gold ? 'g' : 'b'}" x1="0" x2="1">`
    + `<stop offset="0" stop-color="${body[0]}"/><stop offset=".45" stop-color="${body[1]}"/><stop offset=".6" stop-color="${body[2]}"/><stop offset="1" stop-color="${body[0]}"/></linearGradient></defs>`
    + '<rect x="3" y="1" width="10" height="2.4" rx="1" fill="#2f8bff"/><rect x="6" y="3" width="4" height="4" fill="#d9e0e6"/><circle cx="11.4" cy="5" r="1.7" fill="#fff" stroke="#16181c" stroke-width=".7"/>'
    + `<path d="M5.5 7h5l1 2.2c1.8.6 2.5 1.6 2.5 3V28a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 28V12.2c0-1.4.7-2.4 2.5-3z" fill="url(#nc${gold ? 'g' : 'b'})"/>`
    + '<rect x="3" y="15" width="10" height="6.5" rx="1" fill="#f7f9fc"/><text x="8" y="20.4" font-size="5.2" font-weight="900" font-style="italic" text-anchor="middle" fill="#e8202a" font-family="Arial Black,Arial,sans-serif">NOS</text></svg>';
}


const CSS = `
#race-boost { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin: 0 0 5px; }
#race-boost[hidden] { display: none; }
#race-boost .pips { display: flex; align-items: flex-end; gap: 5px; }
/* each pip a small NOS bottle: a neck and valve on top (::before), the body fills from the bottom */
/* (review 2026-11-30: at least 10 px wide on a desktop and 12 px on a phone, so the pips can be counted) */
#race-boost .pips i { position: relative; display: block; width: 13px; height: 24px; margin-top: 6px; }
#race-boost .pips i::before { content: ''; position: absolute; left: 3.5px; top: -6px; width: 6px; height: 6px; border-radius: 1px 1px 0 0; background: #aeb9c2; }
#race-boost .pips i s { position: absolute; inset: 0; border-radius: 4px 4px 2px 2px; background: #ffffff1f; overflow: hidden; box-shadow: inset 0 0 0 1px #5ad1ff55; }
#race-boost .pips i s b { position: absolute; inset: auto 0 0 0; height: 0; background: linear-gradient(90deg, #0d4fc4, #2f8bff 45%, #9fd0ff 60%, #1667e0); }
#race-boost .pips i s::after { content: ''; position: absolute; left: 1.5px; right: 1.5px; top: 36%; height: 6px; background: #ffffffcc; border-radius: 1px; }
#race-boost .pips i.ready s { box-shadow: inset 0 0 0 1px #c8f1ff, 0 0 8px #3f9dffcc; }
#race-boost .pips i.ready::before { background: #e9eef2; }
#race-boost .pips i.firing s b { background: #e9fbff; }
/* the button that fires a bottle, beside them (owner, 2026-12-25: "What button on the Xbox controller is boost?") */
#race-boost kbd { font: 800 12px/1 Menlo, monospace; color: #0b1a33; background: #eaf4ff; border-radius: 4px; padding: 3px 6px; box-shadow: 0 2px 0 #8fb4e0; }
#race-boost kbd[hidden] { display: none; }
#race-boost .drift { display: flex; gap: 2px; }
#race-boost .drift i { width: 7px; height: 7px; border-radius: 50%; background: #ffffff26; }
#race-boost .cells { font: 650 13px/1 Menlo, monospace; color: #bfefff; display: flex; align-items: center; gap: 3px; }
#race-boost .cells[hidden] { display: none; }
#race-pay { position: absolute; right: 24px; bottom: 132px; padding: 3px 9px; border-radius: 4px; background: rgba(15, 26, 29, .82);
  font: 700 13px/1.3 'Avenir Next', 'Helvetica Neue', sans-serif; letter-spacing: .04em; color: #e9fbff; pointer-events: none;
  transition: opacity .25s; border-left: 3px solid #5ad1ff; }
#race-pay[hidden] { display: none; }
#race-pay.drift { border-left-color: var(--level, #ff9a3c); }
#race-pay.gold { border-left-color: #ffcf3a; color: #fff1c4; }
#race-pay.move { border-left-color: #7dffb0; font-size: 18px; padding: 5px 12px; animation: race-move .18s ease-out; }
@keyframes race-move { from { opacity: 0; transform: translateX(14px); } }
/* outside a race: the bottles alone */
#race-boost.street .drift { display: none; }
/* a press on an empty meter: red bottles and a short shake */
#race-boost.empty .pips { animation: race-dry .32s ease-out; }
#race-boost.empty .pips i s { box-shadow: inset 0 0 0 2px #ff4b3e, 0 0 10px #ff4b3ecc; background: #ff4b3e55; }
@keyframes race-dry { 20% { transform: translateX(-5px); } 45% { transform: translateX(4px); } 70% { transform: translateX(-3px); } }
#race-boost.flash .pips i { animation: race-pip .35s ease-out; }
@keyframes race-pip { from { box-shadow: inset 0 0 0 1px #fff, 0 0 14px #5ad1ff; } }
@media (max-width: 900px) and (pointer: coarse), (max-width: 640px) {
  #race-boost { gap: 5px; margin-bottom: 3px; }
  #race-boost .pips { gap: 4px; }
  #race-boost .pips i { width: 12px; height: 22px; }
  #race-boost .pips i::before { left: 3px; width: 6px; height: 5px; top: -5px; }
  #race-boost .pips i s::after { height: 5px; }
  #race-pay { right: 12px; bottom: 150px; font-size: 11px; }
  #race-pay.move { font-size: 14px; padding: 4px 9px; }
}
#race-nos-hint { position: fixed; left: 50%; bottom: 24%; transform: translateX(-50%); z-index: 21; display: flex; align-items: center; gap: 10px;
  padding: 9px 16px 9px 12px; border-radius: 8px; background: rgba(8, 22, 46, .86); border: 1px solid #3f9dff88; box-shadow: 0 0 18px #2f8bff55;
  color: #eaf4ff; font: 700 18px/1.15 'Avenir Next', 'Helvetica Neue', sans-serif; letter-spacing: .02em; pointer-events: none; white-space: nowrap;
  animation: race-nos-in .3s ease-out; }
#race-nos-hint[hidden] { display: none; }
#race-nos-hint kbd { font: 800 14px/1 Menlo, monospace; color: #0b1a33; background: #eaf4ff; border-radius: 4px; padding: 3px 7px; box-shadow: 0 2px 0 #8fb4e0; }
#race-nos-hint em { font-style: normal; color: #9fd0ff; }
#race-nos-hint .can { position: relative; width: 16px; height: 30px; flex: none; }
@keyframes race-nos-in { from { opacity: 0; transform: translate(-50%, 8px); } }
#race-nos-fly { position: fixed; left: 0; top: 0; z-index: 22; width: 18px; height: 34px; pointer-events: none; will-change: transform, opacity; }
@media (max-width: 900px) and (pointer: coarse), (max-width: 640px) {
  /* (a phone: over the map and the meter, under the race standings) */
  #race-nos-hint { bottom: 196px; font-size: 15px; padding: 7px 12px 7px 9px; gap: 8px; }
  #race-nos-hint .can { width: 14px; height: 26px; }
}
@media (prefers-reduced-motion: reduce) { #race-nos-hint, #race-pay.move, #race-boost.empty .pips { animation: none; } }
`;

const MOVE_SECONDS = 1.6;

export function createBoostHud($) {
  const doc = globalThis.document;
  if (!doc) return { update() {}, pay() {}, flash() {}, empty() {}, hint() {}, grab() {}, info: () => null };
  if (!doc.getElementById('race-m3-style')) {
    const style = doc.createElement('style');
    style.id = 'race-m3-style';
    style.textContent = CSS;
    doc.head.append(style);
  }
  const meter = $('meter');
  const box = doc.createElement('div');
  box.id = 'race-boost';
  box.hidden = true;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Boost meter');
  const pips = doc.createElement('span'); pips.className = 'pips';
  const pipEls = [];
  for (let i = 0; i < BOOST.rack; i++) { const p = doc.createElement('i'); const can = doc.createElement('s'); const b = doc.createElement('b'); can.append(b); p.append(can); pips.append(p); pipEls.push([p, b]); }
  const drift = doc.createElement('span'); drift.className = 'drift';
  const driftEls = DRIFT.levels.map(() => { const d = doc.createElement('i'); drift.append(d); return d; });
  const cells = doc.createElement('span'); cells.className = 'cells'; cells.hidden = true;
  const count = doc.createElement('b');
  cells.append(count);
  const button = doc.createElement('kbd'); button.hidden = true;
  box.append(drift, button, pips, cells);
  meter?.prepend(box);
  const pay = doc.createElement('div');
  pay.id = 'race-pay';
  pay.hidden = true;
  pay.setAttribute('role', 'status');
  (meter?.parentElement ?? doc.body).append(pay);
  // The NOS hint (nos-hint.mjs says when): a bottle, the words, the key in a key cap.
  const hintEl = doc.createElement('div');
  hintEl.id = 'race-nos-hint';
  hintEl.hidden = true;
  hintEl.setAttribute('role', 'status');
  doc.body.append(hintEl);
  let hintText = '', grabs = 0;
  let moveUntil = 0; const waiting = [];
  let payUntil = 0, clock = 0, flashUntil = 0, emptyUntil = 0, dry = 0, last = '';
  return {
    /** Per drawn frame. s: { on, units, reserve, firing, level, drifting, button (the boost's button, or null) }. */
    update(dt, s) {
      clock += dt;
      if (waiting.length && clock >= moveUntil) this.pay('move', waiting.shift());
      if (box.hidden === s.on) box.hidden = !s.on;
      if (pay.hidden !== !(s.on && clock < payUntil)) pay.hidden = !(s.on && clock < payUntil);
      if (!s.on) { waiting.length = 0; return; }
      if (button.textContent !== (s.button ?? '')) { button.textContent = s.button ?? ''; button.hidden = !s.button; }
      const units = s.units;
      const key = [Math.round(units * 2), s.firing ? 1 : 0, s.level, s.drifting ? 1 : 0].join('|');
      box.classList.toggle('flash', clock < flashUntil);
      box.classList.toggle('empty', clock < emptyUntil);
      box.classList.toggle('street', Boolean(s.street));
      if (key === last) return;
      last = key;
      // (four bottles in the rack; the ones past them are a number beside it, and the rack stays full until they are used)
      const more = Math.max(0, Math.ceil(units / BOOST.pip - 1e-6) - BOOST.rack), shown = units - more * BOOST.pip;
      const ready = Math.floor((shown - (s.reserve ?? 0) + 1e-6) / BOOST.pip);
      pipEls.forEach(([p, b], i) => {
        const fill = Math.max(0, Math.min(1, (shown - i * BOOST.pip) / BOOST.pip));
        b.style.height = (fill * 100).toFixed(1) + '%';
        p.classList.toggle('ready', i < ready);
        p.classList.toggle('firing', Boolean(s.firing) && i === Math.ceil(shown / BOOST.pip) - 1);
      });
      driftEls.forEach((d, i) => {
        const lit = s.level > i;
        d.style.background = lit ? DRIFT.levels[i].colour : s.drifting && i === s.level ? '#ffffff66' : '';
        d.style.boxShadow = lit && s.drifting ? '0 0 6px ' + DRIFT.levels[i].colour : '';
      });
      cells.hidden = !more;
      count.textContent = '+' + more;
    },
    /** A short line when something pays: kind 'drift' | 'cell' | 'gold' | 'launch' | 'slip' | 'near' | 'boost'. */
    pay(kind, text, level = 0) {
      // (a race move, moves.mjs, is the bigger news: it keeps the line for its time, and the next one waits its turn)
      if (clock < moveUntil) { if (kind === 'move' && waiting.length < 2) waiting.push(text); return; }
      if (kind === 'move') moveUntil = clock + MOVE_SECONDS;
      pay.textContent = text;
      pay.className = kind === 'drift' ? 'drift' : kind === 'gold' || kind === 'move' ? kind : '';
      if (kind === 'drift' && level) pay.style.setProperty('--level', DRIFT.levels[level - 1].colour);
      payUntil = clock + (kind === 'move' ? MOVE_SECONDS : kind === 'drift' ? 1.3 : 1.0);
      flashUntil = clock + .35;
    },
    /** The boost button on an empty meter. */
    empty() { emptyUntil = clock + .4; dry++; },
    /** Something paid, without words: the bottles flash. */
    flash() { flashUntil = clock + .35; },
    /** The NOS hint: text such as "Grab the NOS · Shift to use it", or null to hide it. */
    hint(text) {
      if (text === hintText) return;
      hintText = text ?? '';
      hintEl.hidden = !text;
      if (!text) return;
      const [head, use] = text.split(' · ');
      const key = /^(\S+) to use it$/.exec(use ?? '')?.[1];
      const tail = key ? `<kbd>${key}</kbd><span>${use.slice(key.length).trim()}</span>` : `<em>${use ?? ''}</em>`;
      hintEl.innerHTML = `<span class="can">${canSvg()}</span><span>${head}</span><span>·</span>${tail}`;
    },
    /** A bottle the player took: a small bottle flies from `from` (CSS px, or null: lower middle) into the meter. */
    grab(type, from = null) {
      flashUntil = clock + .35;
      const to = pips.getBoundingClientRect?.();
      const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      if (!to || !to.width || box.hidden) return;
      const w = globalThis.innerWidth ?? 1280, h = globalThis.innerHeight ?? 720;
      const a = from && Number.isFinite(from.x) ? from : { x: w / 2, y: h * .62 };
      const fly = doc.createElement('div');
      fly.id = 'race-nos-fly';
      fly.innerHTML = canSvg(type === 'gold');
      doc.body.append(fly);
      const bx = to.left + to.width / 2 - 9, by = to.top + to.height / 2 - 17;
      if (!fly.animate || reduced) { fly.remove(); return; }
      const anim = fly.animate([
        { transform: `translate(${a.x - 9}px, ${a.y - 17}px) scale(1.6) rotate(-12deg)`, opacity: 0 },
        { transform: `translate(${a.x - 9}px, ${a.y - 40}px) scale(1.8) rotate(0deg)`, opacity: 1, offset: .2 },
        { transform: `translate(${bx}px, ${by}px) scale(.7) rotate(14deg)`, opacity: .95, offset: .92 },
        { transform: `translate(${bx}px, ${by}px) scale(.5)`, opacity: 0 },
      ], { duration: 520, easing: 'cubic-bezier(.4,0,.6,1)' });
      anim.onfinish = () => fly.remove();
      grabs++;
    },
    info: () => ({ shown: !box.hidden, button: button.hidden ? null : button.textContent, pay: pay.hidden ? null : pay.textContent, colours: PICKUPS.types.boost.colour, hint: hintEl.hidden ? null : hintText, grabs, dry }),
  };
}
