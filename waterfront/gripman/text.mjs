// The words of a run at the grip (pure): the card's lines, the AI's captions, the notes and the pay line.
//
// The startup's "autonomous" cable car AI is ClampMind (heads and tails of content/name-parts.json: clamp + mind; not a
// pair in content/banned-pairs.json; searched twice on the web, 2026-12-23: no product or mark of that name). It speaks one
// line at a time on the card. It is always sure and mostly wrong: it would hold the rope through the let-go, skip the
// riders and the bells, and it takes the credit. The gripman overrides it. The jokes are on the startup, never on the
// crew, the riders or the city.
import { hashText } from './goals.mjs';

export const PRODUCT = 'ClampMind';

/**
 * The AI's lines by moment, short enough for the card's second line (about 36 characters). {n}: a number the moment
 * gives (riders waiting); {riders}: "1 rider", "3 riders". Plain, short, US spelling.
 */
export const CAPTIONS = Object.freeze({
  start: ['You are here for legal reasons.', 'A human at the grip, for the demo.'],
  pickup: ['Human detected. Supervised autonomy.', 'Manual mode: logged as a beta feature.'],
  table: ['Turntable out of scope. Crew has it.', 'ClampMind supervises the crew.'],
  rolled: ['Departure optimized. It is the only one.', 'Leaving the table. ClampMind has it.'],
  letgoAhead: ['Keeping the grip. Confidence: 99%.', 'Let-go ahead. Recommend: hold on.'],
  letgo: ['Override logged as training data.', 'Override noted. Retraining on you.'],
  letgoLate: ['Late override. Model calls it a tie.'],
  letgoMissed: ['Rope held. The cable disagrees.'],
  stopAhead: ['Riders detected: none. Waving: {n}.', 'No demand here. {riders} disagree.'],
  stopOff: ['{riders} want off. Model says churn.'],
  board: ['Pitching a monthly plan to each rider.', 'Upselling the running board.'],
  served: ['Stop served. Credit: ClampMind.', 'Stop served. Into the pitch deck.'],
  rushed: ['Left early. Efficiency up 3%.'],
  missedStop: ['Stop skipped. Saved 9 s of compute.'],
  bell: ['Bell detected. Engagement up 12%.', 'Bell rung. Patent pending.'],
  missedBell: ['Bell skipped to cut latency.'],
  hard: ['Hard stop logged as a feature.'],
  late: ['Behind schedule. Skip a hill?'],
  end: ['Leg done. ClampMind takes the credit.', 'Arrived. Calling it a breakthrough.'],
  early: ['Human left. Telling investors it was planned.'],
  ambient: [
    'Optimizing the route. There is one.', 'Fog detected. Rebranded as cloud.', 'Autonomy level: aspirational.',
    '9.5 mph. Valuation: aspirational.', 'Please rate this ride five stars.', 'Pivoting to cable-car-as-a-service.',
    'Disrupting a system from 1873.', 'Running on vibes and one old cable.',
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
  return touch ? 'The card\'s Grip button takes or drops the cable · Horn rings the bell' : 'W takes the grip · S lets go (it glides) · H rings the bell';
}

const GLYPH = { stop: '●', bell: '♪', letgo: '▲', table: '↻', end: '✓', over: '·', run: '→' };

/**
 * The card's first line: { glyph, title, short (for a phone: the card has one short line there), value, tone } for the
 * next goal (run.mjs nextGoal()), or the way to the table when every goal is behind. tone: gold (a goal ahead), coral
 * (act now), mint (the riders), blue (the bell).
 */
export function cueText(next, run, { touch = false, to = '' } = {}) {
  const k = keysFor(touch);
  const line = (glyph, title, short, value, tone) => ({ glyph, title, short: short ?? title, value, tone });
  if (!next) return line(GLYPH.run, to ? 'To ' + to : 'To the turntable', null, distanceText(run.to - run.s), 'gold');
  const { goal: g, d, cue } = next, at = distanceText(Math.max(0, d));
  if (g.kind === 'stop') {
    switch (cue) {
      case 'now': return line(GLYPH.stop, 'Let go now' + paren(k.go) + ' to stop', 'Let go now', at, 'coral');
      case 'coast': return line(GLYPH.stop, 'Gliding to ' + g.name, 'Gliding', at, 'gold');
      case 'short': return line(GLYPH.stop, 'Short of ' + g.name + ': ' + grip(k) + ' a moment', 'Short: ' + grip(k) + ' a moment', at, 'coral');
      case 'board': {
        const left = Math.max(0, Math.ceil((g.need - g.boarded) / 60));
        return line(GLYPH.stop, g.name + ': ' + g.on + ' on · ' + g.off + ' off', g.on + ' on · ' + g.off + ' off', left + ' s', 'mint');
      }
      case 'ready': return line(GLYPH.stop, 'All aboard: ' + grip(k) + ' to go', 'All aboard', '', 'mint');
      default: return line(GLYPH.stop, 'Stop: ' + g.name, null, at, 'gold');
    }
  }
  if (g.kind === 'letgo') {
    switch (cue) {
      case 'now': return line(GLYPH.letgo, 'Let go now' + paren(k.go) + ': ' + g.name, 'Let go now', at, 'coral');
      case 'coast': return line(GLYPH.letgo, 'Gliding over ' + g.name, 'Gliding', at, 'gold');
      case 'short': return line(GLYPH.letgo, 'Short of the let-go: ' + grip(k) + ' a moment', 'Short: ' + grip(k) + ' a moment', at, 'coral');
      case 'late': return line(GLYPH.letgo, 'Let go!' + paren(k.go) + ' ' + g.name, 'Let go!', '', 'coral');
      default: return line(GLYPH.letgo, 'Let go: ' + g.name, null, at, 'gold');
    }
  }
  if (cue === 'ring') return line(GLYPH.bell, 'Ring' + paren(k.bell) + ' for ' + g.name, 'Ring' + paren(k.bell), at, 'blue');
  return line(GLYPH.bell, 'Ring for ' + g.name, 'Ring: ' + g.name, at, 'gold');
}

/** The card on the turntable, before the car rolls off. */
export function tableText(table, leg) {
  const to = leg?.end ? ' · to ' + leg.end : '', what = table?.phase === 'board' ? 'Boarding' : 'Turntable';
  return { glyph: GLYPH.table, title: what + to, short: what, value: '', tone: 'gold' };
}

/** The score part of the second line: "96", or "88 · 24 s late" (the card puts the AI's line after it). */
export function scoreLine(score, late) {
  return String(score) + (late >= 5 ? ' · ' + Math.round(late) + ' s late' : '');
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
