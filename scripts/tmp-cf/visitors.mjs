import { ask } from '../qa/waterfront/two-step-release.mjs';
const [url, n, how] = process.argv.slice(2);
const t0 = Date.now(); let visits = 0, broken = 0, firstNew = null, lastOld = null, lastBroken = null, errors = 0, stop = false;
process.on('SIGTERM', () => { stop = true; });
async function visitor() {
  while (!stop) {
    try {
      const page = await ask(url, 'index.html');
      const file = /assets\/game-(\d+)-\d+\.js/.exec(page.bytes.toString());
      if (file) {
        const t = (Date.now() - t0) / 1000; visits++;
        if (file[1] === n) firstNew ??= t; else lastOld = t;
        const got = await Promise.all(Array.from({ length: 6 }, () => ask(url, file[0])));
        if (got.some((g) => g.status !== 200)) { broken++; lastBroken = t; }
      }
    } catch { errors++; }
    await new Promise((r) => setTimeout(r, 250));
  }
}
await Promise.all([visitor(), visitor(), visitor(), visitor()]);
console.log('MEASURE', JSON.stringify({ build: +n, how, visits, broken, firstNew, lastOld, lastBroken, errors }));
