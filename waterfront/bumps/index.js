// The bump meter (issue 585): with a passenger aboard, how many cars the player has bumped into, how the passenger
// takes it and what is left of the tip. One small box to the right of the player's cash: a face and "Bumps −$2"
// (or "+$2") while the passenger gets settled, then the count, the face and the tip. rules.mjs has the rules,
// faces.mjs the drawings, lines.mjs what the passenger shouts, sounds.mjs the short sound that stands for it while somebody else speaks.
//
// main.js calls step() once a tick with what the player's car touched. The taxi's own loop (sticky/index.js) asks
// `globalThis.__fogBumps.tip(trip)` when it settles the fare. The box is built once, and a text, a face or a color
// is written only when it changes. ?bumps=0 turns it off.
import { createVoices } from '../loop-sounds/voices.js';
import { moodFor } from '../sticky/fare-run.mjs';
import { riderOf } from '../voices/riders.mjs';
import { BUMPS, changeOf, countBumps, createCount, dealText, dollars, faceOf, isCar, isWild, signed, tipOf } from './rules.mjs';
import { BUMP_SVG, FACE_COLORS, faceSvg } from './faces.mjs';
import { shoutFor, shoutsOf } from './lines.mjs';
import { answerFor } from './sounds.mjs';

export const METER = Object.freeze({
  /** s: what a bump is worth to this passenger stands in the box so long, or until the first bump. */
  deal: 3.5,
  /** s after the hit: the passenger's answer, clear of the crash itself; and the level of the voice (the same as all riders', story-voices). */
  after: .22, gain: .85,
  /** s: the box stays so long after the passenger got out (the count that was paid). */
  stay: 1.6,
  /** Ticks to wait for the taxi's own loop to say who the passenger is; then the trip's number says it. */
  ask: 30,
});

const CSS = `
.money-row{display:flex;align-items:center;gap:7px;width:max-content;margin-top:5px}
.money-row>.shift-meter{margin-top:0}
#bump-meter{display:inline-flex;align-items:center;gap:7px;position:relative;box-sizing:border-box;height:30px;padding:0 9px 0 5px;border:1px solid #8fb3a55c;border-radius:4px;
  background:#142721ed;color:#f4efe0;font:750 17px/1 system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;text-shadow:none;transition:border-color .3s}
#bump-meter[hidden]{display:none}
/* (the career's points fly out to where this box stands: not while a passenger is aboard) */
.money-row:has(#bump-meter:not([hidden])) #career-chip .gain{display:none}
#bump-meter .face{width:24px;height:24px;flex:none;transition:color .2s}
#bump-meter .hits{display:inline-flex;align-items:center;gap:3px}
#bump-meter .hits i{width:22px;height:22px}
#bump-meter svg{display:block;width:100%;height:100%}
#bump-meter .tip b{font:inherit;color:#ffd35c}
#bump-meter.deal :is(.hits,.tip),#bump-meter:not(.deal) .what{display:none}
#bump-meter[data-wild] .what b,#bump-meter .fly.up{color:#8df0a4}
#bump-meter .what b,#bump-meter .fly.down{font:inherit;color:#ff9b8c}
#bump-meter .fly{position:absolute;right:9px;top:0;font:900 20px/1 system-ui,-apple-system,"Segoe UI",sans-serif;opacity:0;pointer-events:none;text-shadow:0 2px 6px #000c}
#bump-meter.hit .fly{animation:bump-fly 1.1s ease-out}
#bump-meter.hit .face{animation:bump-shake .45s ease-out}
#bump-meter.hit[data-wild] .face{animation-name:bump-hop}
#bump-meter.hit :is(.hits,.tip){animation:bump-pop .35s ease-out}
@media (max-width:400px){.money-row{gap:4px}#bump-meter{gap:3px;padding:0 3px 0 2px;font-size:16px;letter-spacing:-.045em}#bump-meter .face{width:18px;height:18px}#bump-meter .hits{gap:1px}#bump-meter .hits i{width:14px;height:14px}
  /* (ten bumps and more on a narrow phone: the number has been seen beside its sign often enough) */
  #bump-meter .hits.many i{display:none}
  /* (its two words, clear of Multiplayer beside a large sum of money) */
  #bump-meter.deal{gap:2px}#bump-meter.deal .face{width:16px;height:16px}}
@keyframes bump-fly{0%{opacity:0;transform:translateY(0) scale(.7)}18%{opacity:1;transform:translateY(20px) scale(1.15)}70%{opacity:1;transform:translateY(34px)}100%{opacity:0;transform:translateY(42px)}}
@keyframes bump-shake{20%{transform:translateX(-4px) rotate(-12deg)}45%{transform:translateX(4px) rotate(10deg)}70%{transform:translateX(-2px) rotate(-5deg)}}
@keyframes bump-hop{30%{transform:translateY(-7px) scale(1.25) rotate(8deg)}60%{transform:translateY(1px) scale(.95)}}
@keyframes bump-pop{35%{transform:scale(1.22)}}
@media (prefers-reduced-motion:reduce){#bump-meter *{animation:none!important}}
`;

const el = (tag, className, ...kids) => { const n = document.createElement(tag); if (className) n.className = className; n.append(...kids); return n; };

/**
 * ctx: { params, get(): { mode, fare, walking }, sound(): the street's audio or null, speaking(): is any voice of the game on the air,
 * mood(trip): the passenger's mood by the taxi's own loop, or null while it does not say (left out: globalThis.__sticky) }.
 */
export function attachBumps(ctx) {
  const params = ctx.params ?? new URLSearchParams(location.search);
  if (params.get('bumps') === '0') return null;
  document.head.append(Object.assign(el('style'), { id: 'bumps-css', textContent: CSS }));
  const face = el('span', 'face'), hits = el('b'), tip = el('b'), what = el('b'), fly = el('span', 'fly');
  const sign = el('i'); sign.innerHTML = BUMP_SVG;
  const root = el('div', '', el('span', 'hits', sign, hits), face, el('span', 'tip', 'Tip ', tip), el('span', 'what', 'Bumps ', what), fly);
  root.id = 'bump-meter'; root.hidden = true;
  root.setAttribute('role', 'status');
  // (in one row with the cash, whatever that says: the cash box is not there while the player has none)
  const cash = document.querySelector('#hud .shift-meter'), row = el('div', 'money-row');
  cash?.replaceWith(row); row.append(...(cash ? [cash] : []), root);
  if (!cash) document.querySelector('#hud > header')?.append(row);

  let ride = null; // { trip, wild (null: not known yet), count, at: the tick the passenger was aboard first }
  let last = null; // (the ride before: the taxi's loop may ask for it once the passenger is out)
  const who = ctx.mood ?? ((trip) => { const c = globalThis.__sticky?.info?.().shift?.current; return c?.tripId === trip ? c.mood : null; });
  const wildOf = (r) => r.wild ?? isWild(moodFor(r.trip).id);
  let gone = 0, writes = 0, voices = null, voicesOn = null;
  const shown = {};
  /** Writes one thing when it is new. */
  const put = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; writes++; write(value); } };

  const isDeal = (tick) => ride.count.n === 0 && tick - ride.at < METER.deal * 60;
  function paint(tick) {
    const { wild, count } = ride, cents = tipOf(wild, count.n), deal = isDeal(tick);
    put('wild', wild, (v) => { root.toggleAttribute('data-wild', v); what.textContent = signed(v ? BUMPS.step : -BUMPS.step); });
    put('deal', deal, (v) => root.classList.toggle('deal', v));
    put('face', faceOf(wild, count.n), (v) => { face.innerHTML = faceSvg(v); face.style.color = FACE_COLORS[v]; root.dataset.face = v; root.style.borderColor = FACE_COLORS[v] + '99'; });
    put('hits', count.n, (v) => { hits.textContent = v; hits.parentNode.classList.toggle('many', v > 9); });
    put('tip', dollars(cents), (v) => { tip.textContent = v; });
    put('label', deal ? dealText(wild) : count.n + (count.n === 1 ? ' bump, tip ' : ' bumps, tip ') + dollars(cents), (v) => root.setAttribute('aria-label', v));
    put('hidden', false, (v) => { root.hidden = v; });
  }
  const hide = () => put('hidden', true, (v) => { root.hidden = v; });

  /** The number that flies up, and the passenger's words, in the voice they keep for the whole ride. */
  function answer({ trip, wild, count }) {
    const change = changeOf(wild, count.n);
    if (change) {
      fly.textContent = signed(change); fly.className = 'fly ' + (change > 0 ? 'up' : 'down');
      root.classList.remove('hit'); void root.offsetWidth; root.classList.add('hit');
    }
    const score = answerFor(wild, tipOf(wild, count.n), change), audio = score && ctx.sound?.();
    if (!audio?.context || audio.context.state !== 'running' || !audio.audible?.()) return;
    const rider = riderOf(trip);
    if (!ctx.speaking?.() && audio.voiceLine?.(rider, shoutFor(rider, wild, count.n), { gain: METER.gain, after: METER.after })) return;
    if (voicesOn !== audio.context) { voicesOn = audio.context; voices = createVoices(audio.context, audio.output); }
    voices.play(score, audio.context.currentTime + METER.after);
  }

  const api = {
    /** The tip of this trip, in cents: null when the player did not drive this passenger. */
    tip: (trip) => { const r = [ride, last].find((x) => x?.trip === trip); return r ? tipOf(wildOf(r), r.count.n) : null; },
    /** Does the tip answer for what the player's car touched in this tick? Then the fare stays (taximeter.mjs scoreRide). */
    tipped: (contacts) => Boolean(ride) && contacts.some((k) => isCar(k.key)),
    /** The bumps of this trip, or null. */
    count: (trip) => [ride, last].find((x) => x?.trip === trip)?.count.n ?? null,
    info: () => ({ on: Boolean(ride), trip: ride?.trip ?? null, wild: ride?.wild ?? null, bumps: ride?.count.n ?? null, tip: ride ? tipOf(wildOf(ride), ride.count.n) : null, face: shown.face ?? null, shown: !root.hidden, writes }),
  };
  /** One tick: what the player's car touched, the car before the tick, the game's count of ticks. */
  api.step = (contacts, car, tick) => {
    const g = ctx.get(), trip = g.fare?.phase === 'drop' ? g.fare.tripId ?? null : null;
    if (trip === null || g.mode !== 'driver' || g.walking) {
      // (nothing is paid when they leave early or the fare has run out: then the box goes at once)
      if (ride && trip !== ride.trip) { const paid = g.fare?.phase === 'complete' && !g.fare.depleted; last = ride; ride = null; gone = paid ? tick : -Infinity; }
      if (!ride ? tick - gone > METER.stay * 60 : true) hide();
      return;
    }
    if (ride?.trip !== trip) {
      if (ride) last = ride;
      ride = { trip, wild: null, count: createCount(), at: tick };
      fly.textContent = ''; root.classList.remove('hit'); // (what the last bump of the ride before was worth)
    }
    const fresh = countBumps(ride.count, contacts, car, tick);
    if (ride.wild === null) {
      const mood = who(trip);
      if (!mood && tick - ride.at < METER.ask) return;
      ride.wild = mood ? isWild(mood) : wildOf(ride);
      const rider = riderOf(trip);
      ctx.sound?.()?.readyLines?.(rider, shoutsOf(rider, ride.wild));
    }
    // (a bump, a new passenger, the end of the first seconds: else nothing is touched)
    if (fresh || root.hidden || shown.trip !== trip || shown.deal !== isDeal(tick)) { shown.trip = trip; paint(tick); }
    if (fresh) answer(ride);
  };
  globalThis.__fogBumps = api;
  return api;
}
