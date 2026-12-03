// The sun's place in the sky over San Francisco for a clock time (waterfront/look/index.js).
//
//   solarPosition({ day: 150, hours: 16.5 })   -> { azimuth, elevation } in degrees (compass, 0 = north)
//   parseClock('16:30') -> 16.5 ; parseClock('9') -> 9 ; parseClock('x') -> null
//
// NOAA's short solar equations (about 0.5 degree), at the Ferry Building (37.7955 N, 122.3937 W),
// clock time in Pacific Daylight Time (UTC-7). Good enough to place light and shade.
const RAD = Math.PI / 180;
export const SF = Object.freeze({ lat: 37.7955, lon: -122.3937, utcOffset: -7 });

export function solarPosition({ day = 150, hours = 16, lat = SF.lat, lon = SF.lon, utcOffset = SF.utcOffset } = {}) {
  const g = (2 * Math.PI / 365) * (day - 1 + (hours - 12) / 24);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const trueSolar = hours * 60 + eqTime + 4 * lon - 60 * utcOffset;          // minutes
  const ha = (trueSolar / 4 - 180) * RAD;                                     // hour angle
  const phi = lat * RAD;
  const cosZen = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZen)));
  // azimuth from north, clockwise
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / RAD + 180;
  return { azimuth: ((az % 360) + 360) % 360, elevation: 90 - zen / RAD };
}

/** Pacific clock offset from UTC on day `day` of the year: daylight time (-7) about 9 March to 1 November, else -8. */
export function utcOffsetFor(day) { return day >= 68 && day < 306 ? -7 : -8; }

/** The clock time (hours, 3 to 11) on day `day` when the morning sun reaches `elevation` degrees, or null. */
export function sunriseClock(day, elevation = 3) {
  const off = utcOffsetFor(day);
  for (let m = 180; m <= 660; m++) if (solarPosition({ day, hours: m / 60, utcOffset: off }).elevation >= elevation) return m / 60;
  return null;
}

/** '16:30', '16.5', '9' -> hours; anything else -> null. */
export function parseClock(text) {
  if (text === null || text === undefined || text === '') return null;
  const m = String(text).trim().match(/^(\d{1,2})(?::(\d{2}))?$|^(\d{1,2}\.\d+)$/);
  if (!m) return null;
  const h = m[3] !== undefined ? Number(m[3]) : Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0);
  return h >= 0 && h < 24 ? h : null;
}
