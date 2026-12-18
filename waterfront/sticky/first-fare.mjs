// S1: a new player's first fare is a short trip (coordinator, 2026-11-30: "a new player finishes a first
// fare in under 90 s from the page load"). city-dispatch.mjs books a trip of 650 to 1,600 m; its first
// booking for a player with no rides yet (sequence 1: the wallet's rides + 1) plans FIRST_FARE.metres from
// the taxi instead. The pick-up stands about 125 m ahead, so the passenger near the start rides 300 to 600 m
// (first-fare.spec-node.mjs: 450 to 550 m from five starts on the waterfront). Pure.
export const FIRST_FARE = Object.freeze({ metres: 600, min: 300, max: 600 });
/** The trip length dispatch should plan for booking `sequence`, or null for its own. */
export const firstFareMetres = (sequence) => (sequence === 1 ? FIRST_FARE.metres : null);
