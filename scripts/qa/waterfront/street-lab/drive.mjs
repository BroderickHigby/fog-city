// Plays the street events on many simulated drives through the real streets, without a picture (core.mjs), and says what
// came of them: how often one comes, how many the player meets, what they pay, how much time they cost.
//
//   node scripts/qa/waterfront/street-lab/drive.mjs                     all events, 12 drives of 5 minutes
//   ... --kind bowling                  only that one    --drives 12  --minutes 5  --mph 35  --street "Folsom St"
//   ... --force                         begins that kind again and again (every 25 s), whatever the director says
import { readFileSync } from 'node:fs';
import { DT, TICKS, createLab } from './core.mjs';

const arg = (name, def = null) => { const i = process.argv.indexOf('--' + name); return i < 0 ? def : process.argv[i + 1]; }, has = (name) => process.argv.includes('--' + name);
const kind = arg('kind'), drives = Number(arg('drives', 12)), minutes = Number(arg('minutes', 5)), mph = Number(arg('mph', 35));
const tiles = new URL('../../../../public/tiles/sf/', import.meta.url);
const lab = await createLab({ read: (name) => readFileSync(new URL(name, tiles)), events: kind });
const ends = new Map(), gaps = [];
let begun = 0, spent = 0, frames = 0, worst = 0, last = null, met = 0;
for (let n = 0; n < drives; n++) {
  lab.start({ street: arg('street'), mph: mph * (0.8 + 0.4 * ((n * 7) % 10) / 10), seed: n + 1 });
  let since = 0, wait = 5;
  lab.step(minutes * 60, () => {
    const info = lab.events.info();
    since += TICKS * DT;
    if (has('force') && !info.live && (wait -= TICKS * DT) <= 0) { wait = lab.events.startNow(kind) ? 25 : 1; }
    const at = lab.events.info();
    if (at.live && at.live.id !== last?.id) { begun++; gaps.push(since); since = 0; }
    if (!at.live && last) { const p = at.past.at(-1), k = p.id + ' ' + p.how; if (p.id === last.id) { ends.set(k, (ends.get(k) ?? 0) + 1); if (p.how === 'joined' || p.how === 'passed') met++; } since = 0; }
    last = at.live;
    const a = performance.now(); lab.events.frame({ dt: 0, ticks: 0, t: 0, g: lab.ctx.get(), state: lab.state }); const ms = performance.now() - a;
    spent += ms; frames++; worst = Math.max(worst, ms);
    return lab.drive.nearest(lab.car.x, lab.car.z).s < lab.drive.length - 80;
  });
}
gaps.sort((a, b) => a - b);
console.log('begun', begun, '| met', met, '| paid $' + (lab.cents() / 100).toFixed(2), '| lines', lab.lines.length, '| a frame', (spent / frames).toFixed(3), 'ms, worst', worst.toFixed(1), '| gaps median', gaps[gaps.length >> 1]?.toFixed(0), 's');
console.log(Object.fromEntries([...ends].sort()));
