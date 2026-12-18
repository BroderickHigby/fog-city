// Time of day and air for the weather presets (waterfront/look/index.js calls it once, before the
// atmosphere is made, because the atmosphere reads its presets when it is created).
//
//   applyDay(PRESETS, settings.day, { time: '10:00' })  -> { clear: { azimuth, elevation, time } }
//
// For each weather in `day` it moves the preset's sun to the sun of that clock time (look/sun.js),
// warms and dims the sun as it gets low, and sets the bay's body colour and the far land's air.
// `time` (from ?time=HH:MM) replaces the table's time for the clear weather only.
// `dayOfYear` (from ?day=, or December under ?trailer: trailer requests R6) replaces the table's day for every
// weather in the table; the clock is Pacific Standard Time outside daylight saving (about days 70 to 306).
// `elevation` [min, max] holds the sun in that band (default [4, 90]: a day weather keeps its sun up).
import { solarPosition, parseClock, utcOffsetFor } from './sun.js';

const hexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbHex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The clock time a page asks for (?time=), or null. */
export function timeFromParams(params) {
  const t = params?.get?.('time');
  return parseClock(t) === null ? null : String(t);
}

/** The day of the year a page asks for: ?day=<1..366> or ?day=MM-DD; under ?trailer, 16 December; else null. */
export function dayFromParams(params) {
  const raw = params?.get?.('day');
  if (raw !== null && raw !== undefined && raw !== '') {
    const md = String(raw).match(/^(\d{1,2})-(\d{1,2})$/);
    if (md) {
      const m = +md[1], d = +md[2];
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][m - 1] + d;
    }
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 366) return n;
  }
  return params?.has?.('trailer') ? 350 : null;
}

export function applyDay(presets, day, { time = null, dayOfYear = null, elevation = null } = {}) {
  const out = {};
  if (!presets || !day) return out;
  for (const [id, d] of Object.entries(day)) {
    const p = presets[id];
    if (!p) continue;
    const clock = id === 'clear' && parseClock(time) !== null ? time : d.time;
    const hours = parseClock(clock);
    if (hours !== null) {
      const dayNo = dayOfYear ?? d.day ?? 150;
      const { azimuth, elevation: sunEl } = solarPosition({ day: dayNo, hours, utcOffset: utcOffsetFor(dayNo) });
      // Below 4 degrees the preset (a day weather) would lose its sun: hold it at 4 (the sunrise sky: 0.5 to 6).
      const [lo, hi] = d.elevation ?? elevation ?? [4, 90];
      const el = Math.min(hi, Math.max(lo, sunEl));
      const base = p.__lookSun ?? { ...p.sun };
      const warm = smooth(40, 8, el);
      const color = d.sunWarm ? rgbHex(hexRgb(base.color).map((v, i) => v + (hexRgb(d.sunWarm)[i] - v) * warm)) : base.color;
      p.__lookSun = base;
      p.sun = { ...base, azimuth: +azimuth.toFixed(2), elevation: +el.toFixed(2), color, intensity: base.intensity * (0.8 + 0.2 * smooth(10, 35, el)) };
      out[id] = { azimuth: p.sun.azimuth, elevation: p.sun.elevation, time: clock, day: dayNo };
    }
    if (d.water) p.water = { ...p.water, ...d.water };
    if (d.land) p.land = { ...p.land, ...d.land };
  }
  return out;
}
