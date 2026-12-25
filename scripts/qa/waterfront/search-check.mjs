// Can Google find the game? node search-check.mjs <built site folder | https://fogcity.fun/>   (waterfront/search/check.mjs)
import fs from 'node:fs/promises';
import path from 'node:path';
import { searchFaults } from '../../../waterfront/search/check.mjs';

const site = process.argv[2];
if (!site) throw Error('Pass a built site folder or an address');
const page = file => (file === '' || file.endsWith('/') ? file + 'index.html' : file);
const fromFolder = async file => {
  try { return { status: 200, headers: {}, bytes: await fs.readFile(path.join(site, page(file))) }; }
  catch (error) { if (error.code === 'ENOENT') return { status: 404, headers: {} }; throw error; }
};
// (the site answers 502 or 503 for a file now and then)
const fromWeb = async file => {
  for (let more = 3; ; more--) {
    const answer = await fetch(new URL(file, site), { signal: AbortSignal.timeout(20_000) });
    if (answer.status < 500 || !more) return { status: answer.status, headers: Object.fromEntries(answer.headers), bytes: new Uint8Array(await answer.arrayBuffer()) };
    await new Promise(done => setTimeout(done, 2000));
  }
};
const faults = await searchFaults(/^https?:/.test(site) ? fromWeb : fromFolder);
for (const fault of faults) console.error('✗ ' + fault);
if (faults.length) process.exit(1);
console.log('Search check passed: ' + site);
