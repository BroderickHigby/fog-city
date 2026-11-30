// Race Dax, milestone M3: the boost and drift HUD (race plan 2.9). It makes its own elements and
// its own small style sheet, so index.html and style.css need no change:
//  - four boost pips beside the speed (each fills as the meter does; the ready pips glow, a firing
//    burst drains its pip), and three small drift-level pips under them;
//  - the cells collected this race (boost cells, and gold cells in gold);
//  - a short line over the speed when something pays: "Drift 2 +3.0", "Boost cell +25",
//    "Gold cell · full", "Launch +25", "Slipstream", "Near miss +5".
import { BOOST } from './boost.mjs';
import { DRIFT } from './drift.mjs';
import { PICKUPS } from './pickups.mjs';

const CSS = `
#race-boost { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin: 0 0 5px; }
#race-boost[hidden] { display: none; }
#race-boost .pips { display: flex; gap: 3px; }
#race-boost .pips i { position: relative; width: 21px; height: 10px; border-radius: 2px; background: #ffffff1f; overflow: hidden; box-shadow: inset 0 0 0 1px #5ad1ff55; }
#race-boost .pips i b { position: absolute; inset: 0 auto 0 0; width: 0; background: #5ad1ff; }
#race-boost .pips i.ready { box-shadow: inset 0 0 0 1px #c8f1ff, 0 0 7px #5ad1ffaa; }
#race-boost .pips i.firing b { background: #e9fbff; }
#race-boost .drift { display: flex; gap: 2px; }
#race-boost .drift i { width: 7px; height: 7px; border-radius: 50%; background: #ffffff26; }
#race-boost .cells { font: 650 13px/1 Menlo, monospace; color: #bfefff; display: flex; align-items: center; gap: 3px; }
#race-boost .cells i { width: 7px; height: 10px; background: #5ad1ff; clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
#race-boost .cells em { font-style: normal; color: #ffcf3a; margin-left: 4px; }
#race-boost .cells em:empty { display: none; }
#race-pay { position: absolute; right: 24px; bottom: 132px; padding: 3px 9px; border-radius: 4px; background: rgba(15, 26, 29, .82);
  font: 700 13px/1.3 'Avenir Next', 'Helvetica Neue', sans-serif; letter-spacing: .04em; color: #e9fbff; pointer-events: none;
  transition: opacity .25s; border-left: 3px solid #5ad1ff; }
#race-pay[hidden] { display: none; }
#race-pay.drift { border-left-color: var(--level, #ff9a3c); }
#race-pay.gold { border-left-color: #ffcf3a; color: #fff1c4; }
#race-boost.flash .pips i { animation: race-pip .35s ease-out; }
@keyframes race-pip { from { box-shadow: inset 0 0 0 1px #fff, 0 0 14px #5ad1ff; } }
@media (max-width: 900px) and (pointer: coarse), (max-width: 640px) {
  #race-boost { gap: 5px; margin-bottom: 3px; }
  #race-boost .pips i { width: 14px; height: 8px; }
  #race-pay { right: 12px; bottom: 150px; font-size: 11px; }
}
`;

export function createBoostHud($) {
  const doc = globalThis.document;
  if (!doc) return { update() {}, pay() {}, info: () => null };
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
  for (let i = 0; i < BOOST.pips; i++) { const p = doc.createElement('i'); const b = doc.createElement('b'); p.append(b); pips.append(p); pipEls.push([p, b]); }
  const drift = doc.createElement('span'); drift.className = 'drift';
  const driftEls = DRIFT.levels.map(() => { const d = doc.createElement('i'); drift.append(d); return d; });
  const cells = doc.createElement('span'); cells.className = 'cells';
  const icon = doc.createElement('i'), count = doc.createElement('b'), gold = doc.createElement('em');
  cells.append(icon, count, gold);
  box.append(drift, pips, cells);
  meter?.prepend(box);
  const pay = doc.createElement('div');
  pay.id = 'race-pay';
  pay.hidden = true;
  pay.setAttribute('role', 'status');
  (meter?.parentElement ?? doc.body).append(pay);
  let payUntil = 0, clock = 0, flashUntil = 0, last = '';
  return {
    /** Per drawn frame. s: { on, units, reserve, firing, level, drifting, cells, golds }. */
    update(dt, s) {
      clock += dt;
      if (box.hidden === s.on) box.hidden = !s.on;
      if (pay.hidden !== !(s.on && clock < payUntil)) pay.hidden = !(s.on && clock < payUntil);
      if (!s.on) return;
      const units = s.units;
      const key = [Math.round(units * 2), s.firing ? 1 : 0, s.level, s.drifting ? 1 : 0, s.cells, s.golds].join('|');
      box.classList.toggle('flash', clock < flashUntil);
      if (key === last) return;
      last = key;
      const ready = Math.floor((units - (s.reserve ?? 0) + 1e-6) / BOOST.pip);
      pipEls.forEach(([p, b], i) => {
        const fill = Math.max(0, Math.min(1, (units - i * BOOST.pip) / BOOST.pip));
        b.style.width = (fill * 100).toFixed(1) + '%';
        p.classList.toggle('ready', i < ready);
        p.classList.toggle('firing', Boolean(s.firing) && i === Math.ceil(units / BOOST.pip) - 1);
      });
      driftEls.forEach((d, i) => {
        const lit = s.level > i;
        d.style.background = lit ? DRIFT.levels[i].colour : s.drifting && i === s.level ? '#ffffff66' : '';
        d.style.boxShadow = lit && s.drifting ? '0 0 6px ' + DRIFT.levels[i].colour : '';
      });
      count.textContent = String(s.cells ?? 0);
      gold.textContent = s.golds ? '+' + s.golds : '';
    },
    /** A short line when something pays: kind 'drift' | 'cell' | 'gold' | 'launch' | 'slip' | 'near' | 'boost'. */
    pay(kind, text, level = 0) {
      pay.textContent = text;
      pay.className = kind === 'drift' ? 'drift' : kind === 'gold' ? 'gold' : '';
      if (kind === 'drift' && level) pay.style.setProperty('--level', DRIFT.levels[level - 1].colour);
      payUntil = clock + (kind === 'drift' ? 1.3 : 1.0);
      flashUntil = clock + .35;
    },
    info: () => ({ shown: !box.hidden, pay: pay.hidden ? null : pay.textContent, colours: PICKUPS.types.boost.colour }),
  };
}
