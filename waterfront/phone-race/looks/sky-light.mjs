// The light of the phone race: a clear September afternoon, about 4 PM, as in the street photos. North on The
// Embarcadero the sun stands behind the driver on the left, so the pier fronts on the right are in full light.
const RAD = Math.PI / 180, azimuth = 243 * RAD, height = 31 * RAD;
/** Unit vector to the sun (x east, y up, z south). */
export const SUN = Object.freeze([Math.sin(azimuth) * Math.cos(height), Math.sin(height), -Math.cos(azimuth) * Math.cos(height)]);
/** Screen colors of the sky, measured on the photos: overhead, 20 degrees up, at the horizon, at the horizon under the sun. */
export const SKY = Object.freeze({ top: '#3a6fb0', mid: '#6c9fd6', low: '#b0cde3', sunny: '#d3e2ea' });
export const LIGHT = Object.freeze({ sun: '#ffe9c9', sunPower: 4.1, sky: '#a9c6f2', ground: '#8d7c66', skyPower: 1.15, haze: .00015 });
