// The web's btoa and atob (the HTML standard's forgiving base64) for JavaScriptCore, which has
// neither: the game's ghost runs (waterfront/ghost/codec.mjs) are packed with them. bundle-entry.mjs
// puts these on globalThis only where they are missing; Node has its own, and
// visionos/tests/ghost.spec-node.mjs holds these equal to them.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VALUE = new Map([...ALPHABET].map((c, i) => [c, i]));

function invalid(message) {
  const error = new Error(message);
  error.name = 'InvalidCharacterError';
  return error;
}

/** btoa: a string of code units 0 to 255 as base64, padded with '='. */
export function btoa(data) {
  const s = String(data);
  let out = '';
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i), b = i + 1 < s.length ? s.charCodeAt(i + 1) : 0, c = i + 2 < s.length ? s.charCodeAt(i + 2) : 0;
    if (a > 255 || b > 255 || c > 255) throw invalid('The string to be encoded contains characters outside of the Latin1 range.');
    const n = (a << 16) | (b << 8) | c;
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63]
      + (i + 1 < s.length ? ALPHABET[(n >> 6) & 63] : '=') + (i + 2 < s.length ? ALPHABET[n & 63] : '=');
  }
  return out;
}

/** atob: base64 (whitespace ignored, padding optional) as a string of code units 0 to 255. */
export function atob(data) {
  let s = String(data).replace(/[\t\n\f\r ]/g, '');
  if (s.length % 4 === 0) s = s.replace(/={1,2}$/, '');
  if (s.length % 4 === 1) throw invalid('The string to be decoded is not correctly encoded.');
  let out = '', buffer = 0, bits = 0;
  for (const c of s) {
    const v = VALUE.get(c);
    if (v === undefined) throw invalid('The string to be decoded is not correctly encoded.');
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buffer >> bits) & 255);
      buffer &= (1 << bits) - 1;
    }
  }
  return out;
}
