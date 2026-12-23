// The words of a run at the grip (pure): the card's lines, the AI's captions, the notes and the pay line.
//
// The startup's "autonomous" cable car AI is ClampMind (heads and tails of content/name-parts.json: clamp + mind; not a
// pair in content/banned-pairs.json; searched twice on the web, 2026-12-23: no product or mark of that name). It speaks one
// line at a time on the card. It is always sure and mostly wrong: it would hold the rope through the let-go, skip the
// riders and the bells, and it takes the credit. The gripman overrides it. The jokes are on the startup, never on the
// crew, the riders or the city.
import { hashText } from './goals.mjs';

export const PRODUCT = 'ClampMind';

/** The AI's lines by moment. {n}: a number the moment gives (riders waiting). Plain, short, US spelling. */
export const CAPTIONS = Object.freeze({
  start: ['ClampMind is driving. You are here for legal reasons.', 'Autonomy engaged. A human holds the grip, for the demo.'],
  pickup: ['Human at the grip. Switching to supervised autonomy.', 'Manual mode detected. Logging it as a beta feature.'],
  table: ['Turntable out of scope. The crew turns it by hand.', 'The crew turns the car. ClampMind supervises the crew.'],
  rolled: ['Leaving the turntable. ClampMind takes it from here.', 'Departure optimized. It is the only departure.'],
  letgoAhead: ['Holding the cable through the let-go point. Confidence: 99%.', 'Let-go point detected. Recommending we keep the grip.'],
  letgo: ['Override logged. Your feedback improves our model.', 'Override accepted. Retraining on your opinion.'],
  letgoLate: ['Late override. The model calls it a tie.'],
  letgoMissed: ['Rope held through the crossing. The cable disagrees with the model.'],
  stopAhead: ['Riders detected: none. Riders waving: {n}.', 'No demand at this stop. {riders} disagree.'],
  stopOff: ['Nobody waiting. {riders} want off: the model calls it churn.'],
  board: ['Boarding. Suggesting a monthly plan to each rider.', 'Riders boarding. Upselling the running board.'],
  served: ['Stop served. Credit: ClampMind.', 'Stop served. Adding it to the pitch deck.'],
  rushed: ['Left early. Efficiency up 3%.'],
  missedStop: ['Stop skipped. Saved 9 seconds of compute.'],
  bell: ['Bell detected. Engagement up 12%.', 'Bell rung. ClampMind files a patent on it.'],
  missedBell: ['Bell skipped to cut latency.'],
  hard: ['Hard stop logged as a feature.'],
  late: ['Behind schedule. Proposing we skip a hill.'],
  end: ['Leg done. ClampMind takes full credit.', 'Arrived. Announcing it as a breakthrough.'],
  early: ['Human left the grip. ClampMind will tell the investors it meant that.'],
  ambient: [
    'Optimizing the route. There is one route.', 'Fog detected. Rebranding it as cloud.', 'Autonomy level: aspirational.',
    'Top speed 9.5 mph. Valuation: also aspirational.', 'Please rate this ride five stars.', 'Pivoting to cable-car-as-a-service.',
    'Disrupting a system from 1873. It is going well.', 'Running on vibes and one very old cable.',
  ],
});

/** One caption for a moment, the same for the same run and count (no clock, no Math.random). {riders}: "1 rider", "3 riders". */
export function caption(kind, serial = 0, n = 0, vars = {}) {
  const list = CAPTIONS[kind] ?? CAPTIONS.ambient;
  const line = list[hashText(kind + ':' + serial + ':' + n) % list.length];
  const all = vars.n !== undefined ? { riders: vars.n + (vars.n === 1 ? ' rider' : ' riders'), ...vars } : vars;
  return line.replace(/\{(\w+)\}/g, (m, k) => (all[k] !== undefined ? String(all[k]) : m));
}

/** A distance for the card: "6 m", "120 m", "1.2 km". */
export function distanceText(m) {
  const d = Math.max(0, Math.round(m));
  return d < 1000 ? d + ' m' : (d / 1000).toFixed(1) + ' km';
}

/** The keys, for the card (on a touch screen the card's own lever button takes and drops the grip: no key to name). */
export function keysFor(touch) {
  return touch ? { grip: '', go: '', bell: 'Horn' } : { grip: 'W', go: 'S', bell: 'H' };
}
const paren = (k) => (k ? ' (' + k + ')' : '');
const grip = (k) => (k.grip ? k.grip : 'grip');

/** How to work the grip, in one line. */
export function controlsText(touch) {
  return touch ? 'Grip button: take or drop the cable · Horn: the bell' : 'W takes the grip · S lets go (it glides) · H rings the bell';
}

const GLYPH = { stop: '●', bell: '♪', letgo: '▲', table: '↻', end: '✓', over: '·', run: '→' };

/**
 * The card's first line: { glyph, title, value, tone } for the next goal (run.mjs nextGoal()), or the way to the
 * table when every goal is behind. tone: gold (a goal ahead), coral (act now), mint (the riders), blue (the bell).
 */
export function cueText(next, run, { touch = false, to = '' } = {}) {
  const k = keysFor(touch);
  if (!next) return { glyph: GLYPH.run, title: to ? 'To ' + to : 'To the turntable', value: distanceText(run.to - run.s), tone: 'gold' };
  const { goal: g, d, cue } = next, at = distanceText(Math.max(0, d));
  if (g.kind === 'stop') {
    switch (cue) {
      case 'now': return { glyph: GLYPH.stop, title: 'Let go now' + paren(k.go) + ': stop at ' + g.name, value: at, tone: 'coral' };
      case 'coast': return { glyph: GLYPH.stop, title: 'Gliding to ' + g.name, value: at, tone: 'gold' };
      case 'short': return { glyph: GLYPH.stop, title: 'Short of ' + g.name + ': ' + grip(k) + ' a moment', value: at, tone: 'coral' };
      case 'board': {
        const left = Math.max(0, Math.ceil((g.need - g.boarded) / 60));
        return { glyph: GLYPH.stop, title: g.name + ': ' + g.on + ' on · ' + g.off + ' off', value: left + ' s', tone: 'mint' };
      }
      case 'ready': return { glyph: GLYPH.stop, title: 'All aboard: ' + grip(k) + ' to go', value: '', tone: 'mint' };
      default: return { glyph: GLYPH.stop, title: 'Stop: ' + g.name, value: at, tone: 'gold' };
    }
  }
  if (g.kind === 'letgo') {
    switch (cue) {
      case 'now': return { glyph: GLYPH.letgo, title: 'Let go now' + paren(k.go) + ': ' + g.name, value: at, tone: 'coral' };
      case 'coast': return { glyph: GLYPH.letgo, title: 'Gliding over ' + g.name, value: at, tone: 'gold' };
      case 'short': return { glyph: GLYPH.letgo, title: 'Short of the let-go: ' + grip(k) + ' a moment', value: at, tone: 'coral' };
      case 'late': return { glyph: GLYPH.letgo, title: 'Let go!' + paren(k.go) + ' ' + g.name, value: '', tone: 'coral' };
      default: return { glyph: GLYPH.letgo, title: 'Let go: ' + g.name, value: at, tone: 'gold' };
    }
  }
  if (cue === 'ring') return { glyph: GLYPH.bell, title: 'Ring' + paren(k.bell) + ' for ' + g.name, value: at, tone: 'blue' };
  return { glyph: GLYPH.bell, title: 'Ring for ' + g.name, value: at, tone: 'gold' };
}

/** The card on the turntable, before the car rolls off. */
export function tableText(table, leg) {
  const phase = table?.phase;
  const title = phase === 'board' ? 'Riders boarding · rolling soon' : 'On the turntable';
  return { glyph: GLYPH.table, title, value: leg?.end ? 'to ' + leg.end : '', tone: 'gold' };
}

/** The second line: "Score 96 · ClampMind: ..." (late: "Score 88 · 24 s late · ClampMind: ..."). */
export function scoreLine(score, late, said) {
  return 'Score ' + score + (late >= 5 ? ' · ' + Math.round(late) + ' s late' : '') + (said ? ' · ' + PRODUCT + ': ' + said : '');
}

const MEDAL_WORD = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** The result in a few words: "Gold · 96", "Score 48", "Part of the leg · 90". */
export function resultTitle(r) {
  if (!r.scored) return 'Too short to score';
  if (r.medal) return MEDAL_WORD[r.medal] + ' · ' + r.score;
  return (r.full ? 'Score ' : 'Part of the leg · ') + r.score;
}
/** What the run did: "6 of 6 stops · 2 of 2 let-gos · 30 of 34 bells". */
export function resultLine(r) {
  const parts = [];
  if (r.called) parts.push(r.served + ' of ' + r.called + ' stops');
  if (r.letgoCount) parts.push(r.letgos + ' of ' + r.letgoCount + ' let-gos');
  if (r.bellCount) parts.push(r.bells + ' of ' + r.bellCount + ' bells');
  if (r.hard) parts.push(r.hard + ' hard stop' + (r.hard === 1 ? '' : 's'));
  if (r.late >= 5) parts.push(r.late + ' s late');
  return cap(parts.join(' · ') || 'A quiet run');
}
/** Why a run ended early, for its note. */
export function earlyLine(why) {
  return why === 'reset' ? 'The line was set again. No pay this run.' : 'You left the grip before the turntable. No pay this run.';
}
