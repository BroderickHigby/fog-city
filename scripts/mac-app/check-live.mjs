// After a release: does fogcity.fun offer the same game to the Mac app as to a browser?
//
//   node scripts/mac-app/check-live.mjs https://fogcity.fun/ <commit> [how many files]
//
// It reads the website as the app does (macos/Update): the signature with the keys of macos/Info.plist, the list, then the
// pages and a sample of the files, each compared with its hash. It fails when the website plays another commit than the list
// names, or when a file is not the one that the list means.
import assert from 'node:assert/strict';
import { createHash, createPublicKey, randomInt, verify } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { appKeys, FOLDER, PURPOSE } from './game-list.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** A public key from the form that the app has: the 32 bytes, base64. */
const publicKeyFrom = (text) => createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(text, 'base64').toString('base64url') }, format: 'jwk' });

async function get(site, place, query) {
  const address = new URL(place, site);
  address.search = query;
  const answer = await fetch(address, { signal: AbortSignal.timeout(60_000) });
  if (!answer.ok) throw Error(`${answer.status} for ${place}`);
  return Buffer.from(await answer.arrayBuffer());
}

/** Checks the list of a website. Returns { revision, files, checked }. */
export async function checkLive(site, revision, { keys, sample = 40, patience = 120_000, pause = 5000 }) {
  let signed;
  // (a new release reaches the parts of the network a few seconds apart)
  for (const end = Date.now() + patience; ;) {
    signed = await get(site, `${FOLDER}/version.txt`, `at=${Date.now()}`).catch((error) => error);
    if (Buffer.isBuffer(signed) && signed.includes(revision)) break;
    if (Date.now() > end) assert.fail(`${FOLDER}/version.txt does not name ${revision}: ${Buffer.isBuffer(signed) ? signed.toString().slice(0, 300) : signed.message}`);
    await new Promise((done) => setTimeout(done, pause));
  }
  const end = signed.indexOf(10), text = signed.subarray(end + 1), signature = Buffer.from(signed.subarray(0, end).toString(), 'base64');
  assert(keys.some((key) => verify(null, text, publicKeyFrom(key), signature)), 'The list is not signed by a key of the app');
  const version = JSON.parse(text), [hash, length, place] = version.list;
  assert.deepEqual([version.format, version.for, version.revision], [1, PURPOSE, revision]);
  const right = async (name, [wanted, bytes, from]) => {
    const data = await get(site, from ?? name, wanted.slice(0, 16));
    assert(data.length === bytes && sha256(data) === wanted, `${from ?? name} is not the file of the list`);
    return data;
  };
  const { files } = JSON.parse(await right('list', [hash, length, place]));
  const release = JSON.parse(await right('release.json', files['release.json']));
  assert.equal(release.revision, revision, 'A browser and the Mac app get the same game');
  const names = Object.keys(files), chosen = new Set(names.filter((name) => files[name][2]));
  while (chosen.size < Math.min(names.length, sample)) chosen.add(names[randomInt(names.length)]);
  const queue = [...chosen];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let name; (name = queue.pop());) await right(name, files[name]); }));
  return { revision, files: names.length, checked: chosen.size };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [site, revision, sample] = process.argv.slice(2);
  assert(site && /^[a-f0-9]{40}$/.test(revision ?? ''), 'Usage: check-live.mjs <website> <commit> [how many files]');
  const keys = await appKeys();
  if (!keys.length) console.log('::notice title=Mac app::macos/Info.plist has no FogCityUpdateKeys: the Mac app gets no newer games yet.');
  else {
    const seen = await checkLive(site, revision, { keys, ...(sample && { sample: Number(sample) }) });
    console.log(`Mac app: ${site} offers game ${seen.revision.slice(0, 7)}, signed, ${seen.files} files; ${seen.checked} of them compared.`);
  }
}
