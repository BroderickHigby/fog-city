// What the player reads: one line at the top left with the key that pulls a gun; with a gun out, the guns, the
// health and the gun's charge, in the same place; the robots beaten and the wave, large, at the top right; the sight in the middle; a red edge on a hit. Few words; the numbers are the counts and the ammo beside the sight.
import { GUNS } from './guns.mjs';
const CSS = `
#gun-hud { margin-top: 6px; width: fit-content; pointer-events: none; text-shadow: none; font: 600 13px/1 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; color: #fff3df; }
#gun-hud[hidden], #gun-hud [hidden], #gun-sight[hidden], #gun-over[hidden] { display: none; }
#gun-hint, #gun-box { display: flex; align-items: center; gap: 7px; width: fit-content; padding: 5px 10px 5px 6px; border-radius: 5px; background: rgba(15, 26, 29, .78); }
#gun-hud kbd { min-width: 17px; box-sizing: border-box; padding: 3px 5px; border-radius: 4px; background: #ffffff24; color: #fff; font: 700 12px/1 Menlo, monospace; text-align: center; }
#gun-hint kbd.pad { border-radius: 10px; padding: 3px 7px; white-space: nowrap; background: #f2c14e; color: #22190a; }
#gun-box:not([hidden]) + #gun-hint { margin-top: 5px; }
/* (Robot night with no gun out: the line is large and warm, so it is plain that a gun can be pulled; owner, 2026-12-28, issue 712) */
#gun-hint.night { padding: 9px 14px 9px 10px; font-size: 18px; background: rgba(60, 22, 8, .9); box-shadow: 0 0 0 2px #f2c14e; animation: gun-night 1.2s ease-in-out infinite; }
#gun-hint.night kbd { font-size: 16px; padding: 5px 9px; }
@keyframes gun-night { 50% { box-shadow: 0 0 0 2px #f2c14e, 0 0 18px #f2c14e99; } }
#gun-box { padding: 6px 10px 6px 6px; }
#gun-box .kinds { display: flex; gap: 3px; align-items: center; color: #8d9a9c; } #gun-box .kinds svg { display: block; width: 22px; height: 14px; } #gun-box .kinds svg.on { color: #7fd0ff; }
#gun-box .guns { display: flex; gap: 4px; } #gun-box .guns kbd.on { background: #ff9a3c; color: #241202; } #gun-box .guns kbd.on[data-gun=ray] { background: #73dcff; color: #072543; }
#gun-box .life { width: 78px; height: 7px; border-radius: 4px; background: #ffffff26; overflow: hidden; }
#gun-box .life b { display: block; height: 100%; width: 100%; transform-origin: 0 50%; background: #6fe08a; } #gun-box .life.low b { background: #ff5747; }
#gun-box .charge { width: 60px; height: 11px; padding: 2px; border: 1.5px solid #ffffffa6; border-radius: 3px; box-sizing: border-box; position: relative; }
#gun-box .charge::after { content: ''; position: absolute; right: -5px; top: 1.5px; width: 3px; height: 5px; border-radius: 0 2px 2px 0; background: #ffffffa6; }
#gun-box .charge b { display: block; height: 100%; width: 100%; transform-origin: 0 50%; background: #59d8ff; } #gun-box .charge.low b { background: #ff5747; } #gun-box .charge.full { box-shadow: 0 0 10px 2px #59ffc8; border-color: #b8ffe8; }
#gun-count { position: absolute; right: 22px; top: 70px; display: flex; gap: 14px; padding: 4px 12px 5px; border-radius: 6px; background: rgba(15, 26, 29, .78); color: #fff3df; pointer-events: none; text-align: center; font: 700 30px/1 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; font-variant-numeric: tabular-nums; }
#gun-count[hidden], #gun-wave[hidden], #gun-pay[hidden] { display: none; }
#gun-count small { display: block; margin-top: 3px; font: 600 13px/1 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; color: #f0c493; }
#gun-pay { position: absolute; right: 0; top: calc(100% + 6px); padding: 5px 10px; border-radius: 6px; background: rgba(15, 26, 29, .78); color: #7ff0a0; font-size: 22px; white-space: nowrap; animation: gun-pay .22s ease-out both; }
@keyframes gun-pay { 0% { scale: 1.35; } 100% { scale: 1; } }
@media (max-width: 640px) { #gun-count { right: 12px; top: 64px; } }
@media (pointer: coarse) { #gun-count { right: var(--pad-right, 12px); top: calc(var(--pad-top, 10px) + 52px); padding: 3px 10px 4px; font-size: 26px; } }
#gun-wave { position: absolute; left: 50%; top: 24%; transform: translateX(-50%); color: #fff; pointer-events: none; white-space: nowrap; font: 800 clamp(44px, 9vw, 92px)/1 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; text-shadow: 0 3px 14px #000c, 0 0 2px #000; animation: gun-wave 1.8s ease-out both; }
@keyframes gun-wave { 0% { opacity: 0; scale: 1.6; } 14% { opacity: 1; scale: 1; } 75% { opacity: 1; scale: 1; } 100% { opacity: 0; scale: .96; } }
#gun-sight { position: absolute; left: 50%; top: 50%; width: 0; height: 0; pointer-events: none; }
#gun-sight i { position: absolute; background: #fff; box-shadow: 0 0 3px #000b; width: 2px; height: 9px; margin: -4.5px -1px; transform: rotate(var(--a)) translateY(calc(-9px - var(--open, 0px))); }
#gun-sight.on i { background: #ff5b3c; } #gun-sight.hit i { background: #ffd27a; --open: 4px; }
/* (the ammo, beside the sight and going with it: where he looks when he shoots; issue 821) */
#gun-ammo { position: absolute; left: 20px; top: 12px; display: flex; align-items: baseline; gap: 5px; padding: 2px 7px 3px; border-radius: 5px; background: rgba(15, 26, 29, .62); color: #fff; white-space: nowrap; text-shadow: 0 1px 3px #000c; font: 800 22px/1 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; font-variant-numeric: tabular-nums; }
#gun-ammo small { font: 700 13px/1 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; color: #cfe3e6; }
#gun-ammo.low b { color: #ffc14d; } #gun-ammo.reload b { color: #ffc14d; font-size: 15px; letter-spacing: .04em; }
#gun-ammo.empty { background: rgba(120, 12, 8, .85); } #gun-ammo.empty b { color: #fff; font-size: 16px; letter-spacing: .06em; } #gun-ammo.empty small { color: #ffd9d2; }
#gun-ammo[hidden] { display: none; }
/* An attack is coming: the edges go dark and red and beat, faster and faster, until they come. */
#gun-alarm { position: absolute; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, transparent 34%, #3a0004b0 78%, #d2140cd8 128%); }
#gun-hurt { position: absolute; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, transparent 58%, #b3140c 150%); }
/* (and the edge that the hit came from: a red glow, its middle on the edge itself) */
#gun-side { position: absolute; width: 96vmin; height: 96vmin; margin: -48vmin; pointer-events: none; opacity: 0; background: radial-gradient(closest-side, #ff3420f0, #d9170ea0 34%, #b3140c40 68%, transparent); }
#gun-over { position: absolute; left: 50%; top: 26%; transform: translateX(-50%); padding: 12px 22px; border-radius: 8px; background: rgba(15, 20, 24, .86); color: #ffe9d5; text-align: center; pointer-events: none; font: 700 24px/1.25 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; }
/* (what the radio calls, for him who does not hear it: over the lower edge, clear of the map, the sight and the car's line) */
#gun-call { position: absolute; left: 50%; bottom: calc(var(--pad-bottom, 24px) + 12vh); transform: translateX(-50%); display: flex; align-items: center; gap: 10px; box-sizing: border-box; width: max-content; max-width: min(46vw, 560px); padding: 9px 16px; border-radius: 8px; background: rgba(15, 20, 24, .88); color: #fff; pointer-events: none; text-wrap: balance; font: 700 20px/1.25 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; }
#gun-call[hidden], #gun-call [hidden] { display: none; }
#gun-call kbd { flex: none; min-width: 26px; box-sizing: border-box; padding: 5px 8px; border-radius: 6px; background: #ff9a3c; color: #241202; font: 700 17px/1 Menlo, monospace; text-align: center; } #gun-call kbd.pad { border-radius: 999px; background: #f2c14e; }
@media (max-width: 900px) { #gun-call { max-width: 52vw; font-size: 16px; padding: 7px 12px; } }
/* The robots have won: one big word, that comes down and is flattened on the screen; then the picture goes dark and he is back. */
#gun-beaten { position: absolute; inset: 0; display: grid; place-items: start center; padding-top: 15vh; pointer-events: none; } /* (over him: he is seen to fall) */
#gun-beaten b { padding: .16em .5em .1em; background: #ff8a2a; color: #18110c; font: 900 clamp(48px, 11vw, 168px)/.9 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif; letter-spacing: -.02em; transform-origin: 50% 100%; animation: gun-flat .62s cubic-bezier(.3, 0, .3, 1) both; }
#gun-beaten::after { content: ''; position: absolute; inset: 0; background: #000; opacity: 0; }
#gun-beaten.dark::after { animation: gun-dark .4s ease-in forwards; }
#gun-beaten.back b { display: none; } #gun-beaten.back::after { animation: gun-light .45s ease-out both; }
#gun-beaten[hidden] { display: none; }
@keyframes gun-flat { 0% { opacity: 0; transform: rotate(-3deg) translateY(-60vh) scale(.8, 2.1); } 45% { opacity: 1; transform: rotate(-3deg) scale(.86, 1.7); } 62% { transform: rotate(-3deg) scale(1.16, .5); } 100% { transform: rotate(-3deg) scale(1.06, .74); } }
@keyframes gun-dark { to { opacity: 1; } } @keyframes gun-light { from { opacity: 1; } to { opacity: 0; } }
body.gun-beaten #hud > :not(#gun-beaten), body.gun-beaten #pg-layer { visibility: hidden; opacity: 0; }
#gun-over small { display: block; font-size: 14px; font-weight: 600; color: #f0c493; letter-spacing: 0; }
/* (the loops' cards on the left begin under this line) */
@media (pointer: fine) { body.gun-line #loops-hud .loops-col[data-slot=left] { top: 150px; } body.gun-line #loops-hud.calm .loops-col[data-slot=left] { top: 98px; } }
/* (a narrow window: the radio's words stand below the sight, not on the gun's line) */
@media (max-width: 1100px) { body.gun-out #race-caption { top: auto; bottom: calc(var(--pad-bottom, 24px) + 12px); max-width: min(46vw, 460px); } }
body:has(#gun-count:not([hidden])) #race-start-hint { display: none !important; }
body.gun-out :is(#sticky-toast, #act-hint, #move-prompt, #act-prompt, #hud-notes .note[data-kind="gig"], #race-start-hint, #gigs-tracker) { display: none !important; }
/* (robots are out: nothing else asks for his eyes; a call stands where the car's own hint does) */
body.robots-out :is(#sticky-toast, #hud-notes .note[data-kind="gig"], #race-start-hint, #gigs-tracker) { display: none !important; }
body.gun-calls :is(#act-hint, #move-prompt, #act-prompt) { visibility: hidden !important; }
body.sticky-run-card #gun-hud { display: none; }
`;
/** The three kinds of shot, as they look: short streaks in a row, one large, a fan. */
const KINDS = ['<path d="M1 7h5M9 7h5M17 7h4"/>', '<path stroke-width="5" d="M4 7h13"/>', '<path d="M2 7h5M10 5l9-3M10 7h10M10 9l9 3"/>'].map((d) => `<svg viewBox="0 0 22 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">${d}</svg>`).join('');
/** One short line, what to do and with what: on the keys, on a controller. */
const TIPS = { night: ['Robots! Pull your ray gun · LB fires', '3', 'X'], pull: ['Pull a gun', '3', 'D-pad →'], raise: ['Raise your gun', 'Click', 'RT'], away: ['Put it away', '', 'D-pad ↓'], reload: ['Reload', 'R', 'X'] }; // (away: the number of the gun that is out)
export function createGunHud(hud) {
  const doc = hud.ownerDocument, el = (tag, id, html = '') => Object.assign(doc.createElement(tag), { id, innerHTML: html });
  if (!doc.getElementById('gun-hud-css')) doc.head.append(Object.assign(doc.createElement('style'), { id: 'gun-hud-css', textContent: CSS }));
  const box = el('div', 'gun-hud', `<div id="gun-box" hidden><span class="guns">${[...GUNS].sort((a, b) => a.key - b.key).map((g) => `<kbd data-gun="${g.id}">${g.key}</kbd>`).join('')}</span><span class="kinds" hidden><kbd>Z</kbd>${KINDS}</span><span class="life" aria-label="Health"><b></b></span><span class="charge" aria-label="Charge"><b></b></span></div><div id="gun-hint"><kbd>3</kbd><span>Pull a gun</span></div>`);
  const sight = el('div', 'gun-sight', [0, 90, 180, 270].map((a) => `<i style="--a:${a}deg"></i>`).join('') + '<span id="gun-ammo" hidden aria-label="Ammo"><b></b><small></small></span>'), hurt = el('div', 'gun-hurt'), hurtSide = el('div', 'gun-side'), alarm = el('div', 'gun-alarm'), over = el('div', 'gun-over'), said = el('div', 'gun-call', '<kbd></kbd><span></span>'), saidKey = said.querySelector('kbd');
  let callKeys = null; said.hidden = true; said.setAttribute('role', 'status');
  const counts = el('div', 'gun-count', '<span><b class="kills">0</b><small>Robots</small></span><span><b class="wave">1</b><small>Wave</small></span>'), big = el('div', 'gun-wave'), money = el('span', 'gun-pay'), beaten = el('div', 'gun-beaten', '<b></b>'); beaten.hidden = true; beaten.setAttribute('role', 'status'); let beatenFor = 0;
  money.hidden = true; counts.append(money);
  counts.hidden = big.hidden = true; counts.setAttribute('aria-label', 'Robots beaten and wave'); big.setAttribute('role', 'status');
  sight.hidden = over.hidden = true; over.setAttribute('role', 'status');
  (hud.querySelector('header') ?? hud).append(box); hud.append(alarm, hurt, sight, over, said, counts, big, beaten); hud.prepend(hurtSide); // (the red edge lies under all words)
  const hint = box.querySelector('#gun-hint'), hintKey = hint.querySelector('kbd'), hintText = hint.querySelector('span'), armedBox = box.querySelector('#gun-box'), life = box.querySelector('.life'), bar = life.querySelector('b'), charge = box.querySelector('.charge'), level = charge.querySelector('b'), kills = counts.querySelector('.kills'), waveText = counts.querySelector('.wave'), keys = [...box.querySelectorAll('[data-gun]')], kinds = box.querySelector('.kinds'), looks = [...kinds.querySelectorAll('svg')], kindKey = kinds.querySelector('kbd');
  const ammo = sight.querySelector('#gun-ammo'), ammoBig = ammo.querySelector('b'), ammoSmall = ammo.querySelector('small');
  const was = {}; const put = (k, v, f) => { if (was[k] !== v) { was[k] = v; f(v); } };
  let alarmAt = 0, alarmOf = 0, overFor = 0, hitFor = 0, bigFor = 0, fullFor = 0, paidFor = 0, paidSum = 0, always = false;
  const large = (text, stays) => { big.textContent = text; always = stays; big.hidden = true; void big.offsetWidth; big.hidden = false; bigFor = 1.8; };
  const card = (title, small) => { over.replaceChildren(title, Object.assign(doc.createElement('small'), { textContent: small })); over.hidden = false; overFor = 4; };
  const robots = (n) => `${n} ${n === 1 ? 'robot' : 'robots'}`, dollars = (cents) => `$${Math.round(cents / 100).toLocaleString('en-US')}`;
  return {
    /** view: {tip ('pull', 'raise', 'away' or null), gun (id or null), kind (0 to 2, or null), pad, health 0..1, broken, wave, fight (robots are after them), charge 0..1 or null, ammo ({big, small, look}: guns.mjs ammoLine) or null, target, hurt 0..1, hurtFrom (the point on the screen's edge, percent across and down, or null), x, y (sight, px from the middle)} */
    frame(dt, view) {
      put('shown', Boolean(view.tip || view.gun), (v) => { box.hidden = !v; doc.body.classList.toggle('gun-line', v); });
      put('gun', view.gun ?? '', (v) => { doc.body.classList.toggle('gun-out', Boolean(v)); for (const k of keys) k.classList.toggle('on', k.dataset.gun === v); });
      // (by night the guns and the health stand there before a gun is out: which key pulls which, and how much he can take)
      put('box', Boolean(view.gun || view.night), (v) => { armedBox.hidden = !v; });
      put('kind', view.gun ? view.kind : null, (v) => { kinds.hidden = v === null; looks.forEach((x, i) => x.classList.toggle('on', i === v)); });
      put('kindKey', view.pad ? '↑' : 'Z', (v) => { kindKey.textContent = v; });
      put('sight', Boolean(view.gun && view.sight), (v) => { sight.hidden = !v; });
      put('tip', view.tip ? view.tip + (view.pad ? '+' : '') + view.gun : '', () => {
        hint.hidden = !view.tip; if (!view.tip) return;
        const [text, key, button] = TIPS[view.tip];
        hintText.textContent = view.tip === 'night' && !view.pad ? text.replace('LB fires', 'click fires') : text; hintKey.textContent = view.pad ? button : key || GUNS.find((g) => g.id === view.gun)?.key; hintKey.classList.toggle('pad', Boolean(view.pad));
        hint.classList.toggle('night', view.tip === 'night');
      });
      if (view.gun || view.night) {
        put('health', Math.round(view.health * 50) / 50, (v) => { bar.style.transform = `scaleX(${v})`; life.classList.toggle('low', v < .35); });
        put('charged', view.charge !== null, (v) => { charge.hidden = !v; });
        if (view.charge !== null) put('charge', Math.ceil(view.charge * 40) / 40, (v) => { level.style.transform = `scaleX(${v})`; charge.classList.toggle('low', v < .2); });
        put('ammo', view.ammo ? `${view.ammo.look}|${view.ammo.big}|${view.ammo.small}` : '', () => { ammo.hidden = !view.ammo; if (!view.ammo) return; ammoBig.textContent = view.ammo.big; ammoSmall.textContent = view.ammo.small; ammo.className = view.ammo.look; });
        put('target', Boolean(view.target), (v) => sight.classList.toggle('on', v));
        put('at', `translate(${Math.round(view.x)}px,${Math.round(view.y)}px)`, (v) => { sight.style.transform = v; });
      }
      if (callKeys) put('callKey', callKeys[view.pad ? 1 : 0], (v) => { saidKey.textContent = v; saidKey.classList.toggle('pad', Boolean(view.pad)); });
      put('fight', Boolean(view.fight && view.wave), (v) => { counts.hidden = !v; doc.body.classList.toggle('robots-out', v); });
      if (view.fight) { put('kills', view.broken, (v) => { kills.textContent = v; }); put('wave', view.wave, (v) => { waveText.textContent = v; }); }
      if (bigFor > 0 && ((bigFor -= dt) <= 0 || (!view.fight && !always))) { bigFor = 0; big.hidden = true; }
      if (paidFor > 0 && ((paidFor -= dt) <= 0 || !view.fight)) { paidFor = paidSum = 0; money.hidden = true; }
      fullFor = Math.max(0, fullFor - dt); put('full', fullFor > 0, (v) => charge.classList.toggle('full', v));
      hitFor = Math.max(0, hitFor - dt); put('hit', hitFor > 0, (v) => sight.classList.toggle('hit', v));
      put('hurt', Math.round(view.hurt * 20) / 20, (v) => { hurt.style.opacity = v; });
      if (view.hurtFrom) put('hurtFrom', view.hurtFrom.map(Math.round).join(), () => { const [x, y] = view.hurtFrom; hurtSide.style.left = x + '%'; hurtSide.style.top = y + '%'; });
      put('hurtSide', view.hurtFrom ? Math.round(view.hurt * 20) / 20 : 0, (v) => { hurtSide.style.opacity = v; });
      if (alarmOf) {
        alarmAt += dt; const k = alarmAt / alarmOf; if (k >= 1.12 || !view.fight) alarmOf = 0;
        put('alarm', alarmOf ? Math.round((k < 1 ? Math.min(1, k * 4) * (.42 + .58 * Math.max(0, Math.sin(26 * k * k + 6 * k))) : 1 - (k - 1) / .12) * 25) / 25 : 0, (v) => { alarm.style.opacity = v; });
      }
      if (beatenFor > 0 && (beatenFor -= dt) <= 0) beaten.hidden = true;
      if (overFor > 0 && (overFor -= dt) <= 0) over.hidden = true;
    },
    hit() { hitFor = .09; },
    /** A call and its keys ([keyboard, controller] or none); null: it has been said. */
    call(text, keys = null) { said.hidden = text === null; doc.body.classList.toggle('gun-calls', text !== null); callKeys = keys; saidKey.hidden = !keys; was.callKey = undefined; if (text !== null) said.querySelector('span').textContent = text; },
    /** An attack comes in `seconds`. */
    alarm(seconds) { alarmAt = 0; alarmOf = seconds; },
    /** The start of a wave, large, for less than 2 s. */
    wave(n) { large(`Wave ${n}`, false); },
    /** A few words, as large, also while no robot is there. */
    say(text) { large(text, true); },
    /** What a beaten robot brings: under the counts for a moment; one that follows at once adds to it. */
    paid(cents) { paidSum += cents; money.textContent = `+${dollars(paidSum)}`; money.hidden = true; void money.offsetWidth; money.hidden = false; paidFor = 1.2; },
    /** Robot night is over and he stands. */
    done(broken, cents) { card('You made it', broken ? `${robots(broken)} · ${dollars(cents)}` : 'The robots are gone'); },
    /** A pack has filled the guns. */
    filled() { fullFor = .7; },
    /** The robots have won: the word; and he is back. */
    beaten(word) { beaten.className = ''; beaten.querySelector('b').textContent = word; beaten.hidden = false; beatenFor = 0; doc.body.classList.add('gun-beaten'); },
    /** The picture goes dark, just before he is back. */
    dark() { if (!beaten.className) beaten.className = 'dark'; },
    back() { if (beaten.hidden) return; beaten.className = 'back'; beatenFor = .6; doc.body.classList.remove('gun-beaten'); },
    clearOver() { over.hidden = true; overFor = 0; },
    dispose() { for (const c of ['robots-out', 'gun-calls', 'gun-beaten']) doc.body.classList.toggle(c, false); for (const n of [box, sight, alarm, hurt, hurtSide, over, said, counts, big, beaten]) n.remove(); },
  };
}
