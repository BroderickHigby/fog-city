// Checks a deployed copy: node server/player-requests/smoke.mjs <url> <origin> [--speech]
// It stores no request. --speech also sends one second of silence through the speech model, so a copy
// without Workers AI is noticed at the deploy and not by the first player.
import assert from 'node:assert/strict';
const [base, origin] = process.argv.slice(2);
const post = (path, type, body, from = origin) => fetch(base + path, { method: 'POST', headers: { origin: from, 'content-type': type }, body });

assert.equal(await (await fetch(base + '/health')).text(), 'ok');
assert.equal((await post('/requests', 'application/json', '{"words":"More fog"}', 'https://other.example')).status, 403);
// (refused for its words, so the tables and the rules work and nothing is stored)
const refused = await post('/requests', 'application/json', '{"words":"uh"}');
assert.equal(refused.status, 422, await refused.text());
if (process.argv.includes('--speech')) {
  const rate = 16000, wav = Buffer.alloc(44 + rate * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + rate * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(rate * 2, 40);
  const heard = await post('/transcribe', 'audio/wav', wav), said = await heard.text();
  // (silence: "we heard nothing", or a word or two that the model makes up. 502: no speech model.)
  assert.ok([200, 422].includes(heard.status), `speech answered ${heard.status}: ${said}`);
}
console.log('Player requests: ' + base + ' works.');
