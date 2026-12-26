// Arcade taxi rides (owner, 2026-12-25: "we should be able to drop these guys off within 30 seconds ... just taking crazy
// taxi"): a ride that the player drives is short, the next passenger waits just ahead, and rides in a row pay more. The first
// three rides in a row take about 30 seconds, the later ones are longer, and none is ever over 90 seconds. Ride along, where
// the game drives and the player looks at the city, keeps its long rides (city-dispatch.mjs). Pure: no DOM, no clock.

/** The pickup stands about this far (m) ahead of the car (journey.mjs startFare). */
export const PICKUP_AHEAD_M = 126;
/** A pickup further ahead than this (m) is taken only where no other trip fits. */
export const PICKUP_FAR_M = 150;
/** From pickup to drop-off by the street (m), for the 1st, 2nd, ... ride in a row; the last number goes on. */
export const RIDE_METRES = Object.freeze([340, 340, 380, 520, 680]);
/** No ride the player drives is longer (m): at an average of 25 mph through corners this is 80 seconds. */
export const LONGEST_M = 900;
/** What each ride in a row adds to the pay, and where it ends: twice the pay. */
export const ROW = Object.freeze({ step: .25, most: 2 });

const at = (list, i) => list[Math.min(Math.max(0, Math.floor(i) || 0), list.length - 1)];
/** The length (m) to book for a player with `row` rides in a row behind them. */
export const rideMetres = (row = 0) => at(RIDE_METRES, row);
/** Whether a booked ride of `metres` is close enough to the length wanted; `loose`: no street nearby gives a better one. */
export const rideFits = (metres, wanted, loose = false) => (loose ? metres >= 240 && metres <= LONGEST_M : metres >= wanted * .88 && metres <= wanted * 1.2);
/** The seconds a player has for a ride: time for a slow corner and a stop, never over 90. */
export const rideSeconds = (metres) => Math.min(90, Math.ceil(18 + Math.max(0, metres) / 13));
/** What the pay is multiplied by with `row` rides in a row behind this one: 1, 1.25, 1.5, 1.75, 2. */
export const rowPay = (row = 0) => Math.min(ROW.most, 1 + ROW.step * Math.max(0, row));
