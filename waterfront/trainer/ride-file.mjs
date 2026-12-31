// Each ride on a real trainer, second by second, and the file Strava takes for it (TCX). Pure: no storage, no network.
//
// A ride starts with the first pedal stroke on a connected trainer and ends after RIDE_GAP_S without riding (or when
// "Finish ride" is pressed). Pauses shorter than that (a menu, a red light, a drink) stay inside the same ride, as a
// bike computer keeps them. The points are compact arrays so a two-hour ride stays a few hundred kB in local storage.

export const RIDE_GAP_S = 300;
/** [seconds since the start, watts, cadence rpm, heart rate bpm, speed m/s, distance m, altitude m] */
export const P = Object.freeze({ t: 0, watts: 1, cadence: 2, hr: 3, speed: 4, dist: 5, alt: 6 });
const START_ALT = 10; // m: the Embarcadero is about at sea level

export function newRide(at, { id = 'r' + Math.round(at).toString(36), trainer = '' } = {}) {
  return { v: 1, id, start: Math.round(at), last: Math.round(at), trainer, meters: 0, kj: 0, climbM: 0, points: [], acc: null };
}

/** True when a tick counts as riding: the legs are turning or the bike still rolls. */
export const riding = ({ watts = 0, speed = 0 }) => watts > 0 || speed > 0.3;

/**
 * Adds one tick to the ride (`at` is the wall clock in ms). Ticks are averaged into one point a second.
 * Returns the same ride object, changed (it is the recorder's own copy).
 */
export function addTick(ride, { at, watts = 0, cadence = 0, heartRate = 0, speed = 0, grade = 0, dt, race = false }) {
  if (race) ride.race = true; // (the name on Strava)
  const meters = Math.max(0, speed) * dt;
  ride.meters += meters;
  ride.kj += (Math.max(0, watts) * dt) / 1000;
  const rise = meters * Math.sin(Math.atan(grade));
  ride.climbM += Math.max(0, rise);
  ride.alt = (ride.alt ?? START_ALT) + rise;
  ride.last = Math.round(at);
  const second = Math.floor((at - ride.start) / 1000);
  let acc = ride.acc;
  if (acc && acc.second !== second) { flush(ride); acc = null; }
  if (!acc) acc = ride.acc = { second, dt: 0, watts: 0, cadence: 0, hr: 0, hrDt: 0, speed: 0 };
  acc.dt += dt;
  acc.watts += watts * dt;
  acc.cadence += cadence * dt;
  acc.speed += speed * dt;
  if (heartRate > 0) { acc.hr += heartRate * dt; acc.hrDt += dt; }
  return ride;
}

/** Writes the second being gathered as a point. */
export function flush(ride) {
  const a = ride.acc;
  if (!a || a.dt <= 0) { ride.acc = null; return ride; }
  const r1 = (x) => Math.round(x * 10) / 10;
  ride.points.push([a.second, Math.round(a.watts / a.dt), Math.round(a.cadence / a.dt), a.hrDt ? Math.round(a.hr / a.hrDt) : 0,
    Math.round((a.speed / a.dt) * 100) / 100, r1(ride.meters), r1(ride.alt ?? START_ALT)]);
  ride.acc = null;
  return ride;
}

export const elapsedSeconds = (ride) => Math.max(0, Math.round((ride.last - ride.start) / 1000));
export const movingSeconds = (ride) => ride.points.length;

/** Food energy, as ride.mjs reckons it (about a quarter efficient: kJ of work ≈ kcal). */
const kcal = (kj) => Math.round(kj / (4.184 * 0.24));
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

/**
 * The ride as a Garmin TCX file, the way Strava reads it: power in the TPX extension's Watts, cadence, heart rate,
 * distance and altitude on each point, no position (so Strava keeps it as an indoor ride).
 */
export function toTcx(input) {
  const ride = input.acc ? flush(structuredClone(input)) : input;
  const pts = ride.points;
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">',
    '<Activities><Activity Sport="Biking">', `<Id>${iso(ride.start)}</Id>`,
    `<Lap StartTime="${iso(ride.start)}">`,
    `<TotalTimeSeconds>${elapsedSeconds(ride)}</TotalTimeSeconds>`,
    `<DistanceMeters>${ride.meters.toFixed(1)}</DistanceMeters>`,
    `<Calories>${kcal(ride.kj)}</Calories>`,
    '<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>');
  for (const p of pts) {
    out.push('<Trackpoint>' +
      `<Time>${iso(ride.start + p[P.t] * 1000)}</Time>` +
      `<AltitudeMeters>${p[P.alt]}</AltitudeMeters>` +
      `<DistanceMeters>${p[P.dist]}</DistanceMeters>` +
      (p[P.hr] > 0 ? `<HeartRateBpm><Value>${p[P.hr]}</Value></HeartRateBpm>` : '') +
      `<Cadence>${Math.min(254, p[P.cadence])}</Cadence>` +
      `<Extensions><ns3:TPX><ns3:Speed>${p[P.speed]}</ns3:Speed><ns3:Watts>${p[P.watts]}</ns3:Watts></ns3:TPX></Extensions>` +
      '</Trackpoint>');
  }
  out.push('</Track></Lap>', `<Notes>${esc('Ridden in Fog City' + (ride.trainer ? ' on ' + ride.trainer : ''))}</Notes>`,
    '</Activity></Activities></TrainingCenterDatabase>');
  return out.join('\n');
}

/** A short line for the menu: "Dec 28, 7:05 PM · 12.4 mi · 41:20". */
export function rideLabel(ride, units = 'mi') {
  const d = new Date(ride.start);
  const when = d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const dist = units === 'km' ? (ride.meters / 1000).toFixed(1) + ' km' : (ride.meters / 1609.344).toFixed(1) + ' mi';
  const s = elapsedSeconds(ride), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const time = (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(sec).padStart(2, '0');
  return `${when} · ${dist} · ${time}`;
}
