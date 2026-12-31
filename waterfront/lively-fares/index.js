// Lively fares (owner, 2026-11-30): the pick-up and drop-off with some life in them. The body side
// is in promenade/ (the rider waves hard, runs and jumps in: pace.mjs); this is the screen side:
// the rider's line as a film caption, the meter starting with a flourish ("flag down"), the tip
// popping with the cash sound hook, the rating ("★★★★★ Fast!"), the parting line and the next
// fare's arrow. main.js makes one call, attachLivelyFares(ctx), with
//   ctx = { get(): { mode, fare, rider (the passenger's state), target (fareTarget) } }.
// It reads the sticky loop's mood and pay (globalThis.__sticky) and takes over the sticky's own
// passenger toast and pay box, so a line never shows twice. Sound: it only fires the hook
// (a 'fog-city:sfx' event, { id: 'cash' }); nothing here plays a sound. ?lively=0 turns it off.
import { createShow, stepShow } from './show.mjs';
import { resultLine } from '../bumps/rules.mjs';
import { FACE_COLORS, faceSvg } from '../bumps/faces.mjs';
import { MOODS, moodFor } from '../sticky/fare-run.mjs';
import { whenThrough } from '../menu-starts/asked.mjs';

const CSS = `
#lively-layer{position:fixed;inset:0;pointer-events:none;z-index:31;font:600 15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff8e8}
.lively-glow{animation:lively-glow 1.2s ease-out 1}
@keyframes lively-glow{0%{box-shadow:0 0 0 0 rgba(247,199,116,.95)}60%{box-shadow:0 0 0 18px rgba(247,199,116,0)}100%{box-shadow:none}}
#lively-tip{position:absolute;left:50%;top:34%;transform:translate(-50%,0) scale(.4);text-align:center;opacity:0;font:900 54px/1 system-ui;color:#ffd769;
  text-shadow:0 4px 0 #6b4a00,0 10px 26px rgba(0,0,0,.6);transition:opacity .2s,transform .5s cubic-bezier(.2,2.1,.4,1)}
#lively-tip.on{opacity:1;transform:translate(-50%,0) scale(1)}
#lively-tip small{display:block;font:800 15px/1.6 system-ui;letter-spacing:.22em;color:#fff3cf;text-shadow:0 2px 6px rgba(0,0,0,.7)}
/* (the ride's bumps and its tip, with the passenger's face: a box of its own, to be read against any street in one look) */
#lively-tip small.bumps{display:flex;align-items:center;gap:.36em;width:max-content;margin:6px auto 0;padding:.12em .7em .12em .16em;border-radius:99px;background:rgba(8,12,14,.86);color:#fff;font:800 23px/1.1 system-ui;letter-spacing:0;text-shadow:none}
#lively-tip small.bumps i{flex:none;width:1.3em;height:1.3em}#lively-tip small.bumps svg{display:block;width:100%;height:100%}
.lively-bill{position:absolute;left:50%;top:40%;width:38px;height:18px;border-radius:3px;background:linear-gradient(#8fd19a,#4f9a5c);border:2px solid #2f6b3a;
  box-shadow:inset 0 0 0 3px rgba(255,255,255,.25);animation:lively-bill 1.4s cubic-bezier(.2,.7,.4,1) forwards}
@keyframes lively-bill{0%{transform:translate(-50%,0) rotate(0);opacity:1}100%{transform:translate(calc(-50% + var(--dx)),var(--dy)) rotate(var(--r));opacity:0}}
#lively-rating{position:absolute;left:50%;top:calc(34% + 104px);transform:translate(-50%,0) scale(1.8) rotate(-6deg);opacity:0;white-space:nowrap;
  font:900 30px/1 system-ui;color:#fff;background:rgba(8,12,14,.8);padding:8px 18px;border-radius:12px;border:2px solid #f7c774;transition:opacity .15s,transform .35s cubic-bezier(.2,1.7,.4,1)}
#lively-rating.on{opacity:1;transform:translate(-50%,0) scale(1) rotate(-3deg)}
#lively-rating i{font-style:normal;color:#ffd769;letter-spacing:.04em}
#lively-next{position:absolute;left:50%;top:150px;transform:translate(-50%,0);opacity:0;font:900 18px/1 system-ui;letter-spacing:.12em;text-transform:uppercase;color:#16272b;
  background:#f7c774;padding:7px 16px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.4);transition:opacity .2s}
#lively-next.on{opacity:1;animation:lively-bob .6s ease-in-out 4 alternate}
@keyframes lively-bob{from{transform:translate(-50%,0)}to{transform:translate(-50%,-8px)}}
#sticky-arrow.lively-pulse svg{animation:lively-arrow .45s ease-in-out 6 alternate}
@keyframes lively-arrow{from{filter:drop-shadow(0 0 0 #f7c774)}to{filter:drop-shadow(0 0 14px #f7c774) brightness(1.25)}}
/* (the rider's words stand in the caption: not in the shift's box too) */
body.lively-fares :is(#sticky-pay,#sticky-fare .mood){display:none!important}
/* (the shift's card has the total: a tip or a stamp of the last fare over it hid its button) */
body:has(.sticky-card) :is(#lively-tip,#lively-rating,#lively-next){visibility:hidden}
@media (max-width:640px){#lively-tip{font-size:40px}#lively-tip small.bumps{font-size:19px}#lively-rating{font-size:22px}}
/* A phone: the tip, the stamp and the sign of the next fare stand under the messages, clear of the map, the shift's box, the buttons
   and the rider's last words. The sign takes the tip's place: the tip has gone by then. What Bay FM says about a race waits for them. */
#lively-tip,#lively-next{white-space:nowrap}
body:has(#lively-layer>.on) #race-caption{visibility:hidden}
@media (max-height:480px){#lively-tip{top:calc(var(--pad-top,10px) + 80px);font-size:36px}#lively-tip small.bumps{margin-top:3px;font-size:18px}#lively-next{top:calc(var(--pad-top,10px) + 90px)}
#lively-rating{top:calc(var(--pad-top,10px) + 154px);font-size:20px;padding:6px 14px}}
@media (max-height:340px){#lively-tip{font-size:28px}#lively-tip small{font-size:12px;line-height:1.3}#lively-tip small.bumps{margin-top:0;font-size:14px}#lively-rating{top:calc(var(--pad-top,10px) + 136px);font-size:17px;padding:5px 12px}}
@media (pointer:coarse) and (max-width:640px) and (min-height:481px){#lively-tip{font-size:36px}#lively-next{top:calc(34% + 8px)}}
/* (a small one held upright: beside the map) */
@media (pointer:coarse) and (max-width:640px) and (min-height:481px) and (max-height:640px){
#lively-tip,#lively-rating,#lively-next{left:calc((100% + var(--pad-left) + var(--map-width) + 8px - var(--pad-right)) / 2)}
#lively-tip{top:calc(var(--pad-top) + 172px);font-size:28px}#lively-tip small{font-size:12px;letter-spacing:.1em}#lively-tip small.bumps{margin-top:2px;font-size:15px;letter-spacing:0}#lively-next{top:calc(var(--pad-top) + 178px);font-size:15px}
#lively-rating{top:calc(var(--pad-top) + 234px);font-size:16px;padding:5px 12px}}
@media (max-width:340px){#lively-tip small.bumps{gap:.25em;padding-right:.45em;font-size:12.5px}}
@media (prefers-reduced-motion:reduce){#lively-layer *,.lively-glow{transition:none!important;animation:none!important}}
`;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const dollars = (cents) => '$' + (cents / 100).toFixed(2);

export function attachLivelyFares(ctx) {
  const { get, params = new URLSearchParams(location.search) } = ctx;
  if (params.get('lively') === '0') return null;
  document.head.append(el('style', { id: 'lively-css', textContent: CSS }));
  document.body.classList.add('lively-fares');
  const layer = el('div', { id: 'lively-layer', 'aria-live': 'polite' });
  const caption = document.getElementById('lively-caption');
  const tip = el('div', { id: 'lively-tip' });
  const rating = el('div', { id: 'lively-rating' });
  const nextTag = el('div', { id: 'lively-next', textContent: 'Next fare' });
  layer.append(tip, rating, nextTag);
  document.body.append(layer);

  let show = createShow(), mood = null, pay = null, last = performance.now(), stickyAt = 0;
  const timers = new Map(), log = [];
  let sounds = 0;
  const flash = (node, seconds, key = node.id) => {
    node.classList.remove('on'); void node.offsetWidth; node.classList.add('on');
    clearTimeout(timers.get(key)); timers.set(key, setTimeout(() => node.classList.remove('on'), seconds * 1000));
  };
  function say(who, text, seconds) {
    caption.replaceChildren(el('b', { textContent: who }), el('span', { textContent: '“' + text + '”' }));
    clearTimeout(timers.get(caption.id));
    timers.set(caption.id, setTimeout(() => caption.replaceChildren(), seconds * 1000));
  }
  function bills(n) {
    for (let i = 0; i < n; i++) {
      const b = el('div', { className: 'lively-bill' });
      b.style.setProperty('--dx', Math.round((i - (n - 1) / 2) * 70 + (i % 2 ? 18 : -18)) + 'px');
      b.style.setProperty('--dy', -(120 + (i * 37) % 90) + 'px');
      b.style.setProperty('--r', ((i * 53) % 120 - 60) + 'deg');
      b.style.animationDelay = (i * .06) + 's';
      layer.append(b);
      setTimeout(() => b.remove(), 1800);
    }
  }
  function cue(c) {
    log.push({ type: c.type, at: Math.round(performance.now()) });
    if (log.length > 40) log.shift();
    switch (c.type) {
      case 'caption': say(c.who, c.text, c.seconds); break;
      case 'flourish':
        // Highlight the meter itself so a second banner never covers the rider’s line.
        for (const id of ['sticky-fare', 'trip-meter']) { const n = document.getElementById(id); if (n) { n.classList.remove('lively-glow'); void n.offsetWidth; n.classList.add('lively-glow'); } }
        break;
      case 'tip':
        if (c.bumps !== undefined) {
          const face = el('i', { innerHTML: faceSvg(c.face) }); face.style.color = FACE_COLORS[c.face];
          tip.replaceChildren('+' + dollars(c.total), el('small', { className: 'bumps' }, face, resultLine(c.bumps, c.tip)));
        }
        else tip.replaceChildren('+' + dollars(c.cents || c.total), el('small', { textContent: c.cents ? 'Tip · total ' + dollars(c.total) : 'Fare paid' }));
        flash(tip, 1.9); bills((c.tip ?? c.cents) > 0 ? 7 : 3);
        break;
      case 'sound':
        // The hook only: an audio module may listen and play its own cash sound. Nothing plays here.
        sounds++;
        globalThis.dispatchEvent?.(new CustomEvent('fog-city:sfx', { detail: { id: c.id } }));
        break;
      case 'rating': rating.replaceChildren(el('i', { textContent: c.text.slice(0, 5) }), ' ' + c.word); flash(rating, 2.6); break;
      case 'parting': say(mood?.name ?? 'Passenger', c.text, 3.2); break;
      case 'next': {
        flash(nextTag, 2.6);
        const a = document.getElementById('sticky-arrow');
        if (a) { a.classList.remove('lively-pulse'); void a.offsetWidth; a.classList.add('lively-pulse'); setTimeout(() => a.classList.remove('lively-pulse'), 2800); }
        break;
      }
    }
  }
  function readSticky(force) {
    const now = performance.now();
    if (!force && now - stickyAt < 250) return;
    stickyAt = now;
    const info = globalThis.__sticky?.info?.();
    const cur = info?.shift?.current;
    if (show.trip) {
      const m = MOODS.find((x) => x.id === cur?.mood && cur?.tripId === show.trip) ?? (mood?.trip === show.trip ? mood : moodFor(show.trip));
      mood = { ...m, trip: show.trip };
      const p = info?.shift?.pays?.find((x) => x.tripId === show.trip);
      pay = p ? { ...p, poorLine: MOODS.find((x) => x.id === p.mood)?.poor } : null;
    }
  }
  function frame(now) {
    const dt = Math.min(.1, Math.max(0, (now - last) / 1000));
    last = now;
    try {
      const g = get();
      if (g.mode !== 'intro') {
        const tripId = g.fare?.tripId ?? null;
        if (tripId && tripId !== show.trip) { mood = null; pay = null; }
        readSticky(show.stage === 'ride' || show.stage === 'hop-out' || show.stage === 'paid' || show.stage === 'hop-in');
        const r = stepShow(show, { tripId, phase: g.fare?.phase ?? null, rider: g.rider ?? null, mood: show.trip && mood ? mood : (tripId ? moodFor(tripId) : null),
          pay: pay && pay.tripId === show.trip ? pay : null, target: Boolean(g.target) }, dt);
        show = r.show;
        if (show.trip && !mood) readSticky(true);
        for (const c of r.cues) cue(c);
      }
      // (the sticky loop's own passenger toast says the same line: the caption has it now)
      const toast = document.getElementById('sticky-toast');
      if (toast) toast.style.visibility = toast.querySelector('small')?.textContent === 'Passenger' ? 'hidden' : '';
    } catch (error) { console.warn('Lively fares frame', error); }
    requestAnimationFrame(frame);
  }
  whenThrough(() => setTimeout(() => requestAnimationFrame(frame), 0)); // (menu-starts/asked.mjs)
  const api = { info: () => ({ stage: show.stage, trip: show.trip, count: show.count, cues: log.slice(), sounds, paid: show.paid }) };
  globalThis.__livelyFares = api;
  return api;
}
