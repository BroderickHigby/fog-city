// What the player reads: one line at the top left with the key that pulls a gun; with a gun out, the three guns, the
// health and the count, in the same place; the sight in the middle; a red edge on a hit. Few words, no numbers but the count.
import { GUNS } from './guns.mjs';
const CSS = `
#gun-hud { margin-top: 6px; width: fit-content; pointer-events: none; text-shadow: none; font: 600 13px/1 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; color: #fff3df; }
#gun-hud[hidden], #gun-hud [hidden], #gun-sight[hidden], #gun-over[hidden] { display: none; }
#gun-hint, #gun-box { display: flex; align-items: center; gap: 7px; width: fit-content; padding: 5px 10px 5px 6px; border-radius: 5px; background: rgba(15, 26, 29, .78); }
#gun-hud kbd { min-width: 17px; box-sizing: border-box; padding: 3px 5px; border-radius: 4px; background: #ffffff24; color: #fff; font: 700 12px/1 Menlo, monospace; text-align: center; }
#gun-hint kbd.pad { border-radius: 10px; padding: 3px 7px; white-space: nowrap; background: #f2c14e; color: #22190a; }
#gun-box:not([hidden]) + #gun-hint { margin-top: 5px; }
#gun-box { padding: 6px 10px 6px 6px; }
#gun-box .guns { display: flex; gap: 4px; } #gun-box .guns kbd.on { background: #ff9a3c; color: #241202; }
#gun-box .guns kbd.on[data-gun="arc"] { background: #73dcff; color: #072543; }
#gun-box .guns kbd.on[data-gun="arc"]::after { content: ' Ray gun'; font-family: system-ui, sans-serif; }
#gun-box .life { width: 78px; height: 7px; border-radius: 4px; background: #ffffff26; overflow: hidden; }
#gun-box .life b { display: block; height: 100%; width: 100%; transform-origin: 0 50%; background: #6fe08a; } #gun-box .life.low b { background: #ff5747; }
#gun-box .count { font-variant-numeric: tabular-nums; font-size: 15px; }
#gun-sight { position: absolute; left: 50%; top: 50%; width: 0; height: 0; pointer-events: none; }
#gun-sight i { position: absolute; background: #fff; box-shadow: 0 0 3px #000b; width: 2px; height: 9px; margin: -4.5px -1px; transform: rotate(var(--a)) translateY(calc(-9px - var(--open, 0px))); }
#gun-sight.on i { background: #ff5b3c; } #gun-sight.hit i { background: #ffd27a; --open: 4px; }
#gun-hurt { position: absolute; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, transparent 58%, #b3140c 150%); }
#gun-over { position: absolute; left: 50%; top: 26%; transform: translateX(-50%); padding: 12px 22px; border-radius: 8px; background: rgba(15, 20, 24, .86); color: #ffe9d5; text-align: center; pointer-events: none; font: 700 24px/1.25 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; }
#gun-over small { display: block; font-size: 14px; font-weight: 600; color: #f0c493; letter-spacing: 0; }
/* (the loops' cards on the left begin under this line) */
@media (pointer: fine) { body.gun-line #loops-hud .loops-col[data-slot=left] { top: 150px; } body.gun-line #loops-hud.calm .loops-col[data-slot=left] { top: 62px; } }
body.gun-out :is(#sticky-toast, #act-hint, #move-prompt, #act-prompt, #hud-notes .note[data-kind="gig"], #race-start-hint, #gigs-tracker) { display: none !important; }
body.sticky-run-card #gun-hud { display: none; }
`;
/** One short line, what to do and with what: on the keys, on a controller. */
const TIPS = { pull: ['Pull a gun', '1', 'D-pad →'], raise: ['Raise your gun', 'Click', 'RT'], away: ['Put it away', '1', 'D-pad ↓'] };
export function createGunHud(hud) {
  const doc = hud.ownerDocument, el = (tag, id, html = '') => Object.assign(doc.createElement(tag), { id, innerHTML: html });
  if (!doc.getElementById('gun-hud-css')) doc.head.append(Object.assign(doc.createElement('style'), { id: 'gun-hud-css', textContent: CSS }));
  const box = el('div', 'gun-hud', `<div id="gun-box" hidden><span class="guns">${GUNS.map((g) => `<kbd data-gun="${g.id}">${g.key}</kbd>`).join('')}</span><span class="life" aria-label="Health"><b></b></span><span class="count" aria-label="Robots broken">0</span></div><div id="gun-hint"><kbd>1</kbd><span>Pull a gun</span></div>`);
  const sight = el('div', 'gun-sight', [0, 90, 180, 270].map((a) => `<i style="--a:${a}deg"></i>`).join('')), hurt = el('div', 'gun-hurt'), over = el('div', 'gun-over');
  sight.hidden = over.hidden = true; over.setAttribute('role', 'status');
  (hud.querySelector('header') ?? hud).append(box); hud.append(hurt, sight, over);
  const hint = box.querySelector('#gun-hint'), hintKey = hint.querySelector('kbd'), hintText = hint.querySelector('span'), armedBox = box.querySelector('#gun-box'), life = box.querySelector('.life'), bar = life.querySelector('b'), count = box.querySelector('.count'), keys = [...box.querySelectorAll('[data-gun]')];
  const was = {}; const put = (k, v, f) => { if (was[k] !== v) { was[k] = v; f(v); } };
  let overFor = 0, hitFor = 0;
  return {
    /** view: {tip ('pull', 'raise', 'away' or null), gun (id or null), pad, health 0..1, broken, target, hurt 0..1, x, y (sight, px from the middle)} */
    frame(dt, view) {
      put('shown', Boolean(view.tip || view.gun), (v) => { box.hidden = !v; doc.body.classList.toggle('gun-line', v); });
      put('gun', view.gun ?? '', (v) => { doc.body.classList.toggle('gun-out', Boolean(v)); armedBox.hidden = !v; for (const k of keys) k.classList.toggle('on', k.dataset.gun === v); });
      put('sight', Boolean(view.gun && view.sight), (v) => { sight.hidden = !v; });
      put('tip', view.tip ? TIPS[view.tip][0] + view.gun + (view.pad ? '+' : '') : '', () => {
        hint.hidden = !view.tip; if (!view.tip) return;
        const [text, key, button] = TIPS[view.tip];
        hintText.textContent = text; hintKey.textContent = view.pad ? button : view.tip === 'away' ? GUNS.find(g => g.id === view.gun)?.key ?? key : key; hintKey.classList.toggle('pad', Boolean(view.pad));
      });
      if (view.gun) {
        put('health', Math.round(view.health * 50) / 50, (v) => { bar.style.transform = `scaleX(${v})`; life.classList.toggle('low', v < .35); });
        put('broken', view.broken, (v) => { count.textContent = v; });
        put('target', Boolean(view.target), (v) => sight.classList.toggle('on', v));
        put('at', `translate(${Math.round(view.x)}px,${Math.round(view.y)}px)`, (v) => { sight.style.transform = v; });
      }
      hitFor = Math.max(0, hitFor - dt); put('hit', hitFor > 0, (v) => sight.classList.toggle('hit', v));
      put('hurt', Math.round(view.hurt * 20) / 20, (v) => { hurt.style.opacity = v; });
      if (overFor > 0 && (overFor -= dt) <= 0) over.hidden = true;
    },
    hit() { hitFor = .09; },
    over(broken, best) { over.replaceChildren('They got you', Object.assign(doc.createElement('small'), { textContent: `${broken} ${broken === 1 ? 'robot' : 'robots'} · best ${best}` })); over.hidden = false; overFor = 4; },
    clearOver() { over.hidden = true; overFor = 0; },
    dispose() { for (const n of [box, sight, hurt, over]) n.remove(); },
  };
}
