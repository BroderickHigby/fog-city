// LC_ALL=C node --test waterfront/daily/run.spec-node.mjs waterfront/daily/streak.spec-node.mjs
// S3, one attempt at the daily shift: the total is the fares plus the purse, the stake is not in it,
// and a replay pays the wallet once per attempt.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startRun, pickUp, tickRun, styleRun, dropOff, raceDone, dailyTotal, faresCents, walletCents, walletId, payWallet, runParts, leaveRun } from './run.mjs';
import { createTaximeter } from '../taximeter.mjs';
import { purseFor } from '../race/field.mjs';

const shift = (rule = 'clear') => ({ day: '2026-11-30', rule, fares: [1, 2, 3].map((n) => ({ n, fareCents: 1800 + n * 100, clock: 70, mood: 'local' })), race: { course: 'wharf' } });
function play(s, { position = 2, moves = 0, dt = 30 } = {}) {
  let run = startRun(s, 1);
  for (let i = 0; i < 3; i++) {
    run = pickUp(run, s);
    run = styleRun(run, Array.from({ length: moves }, () => ({ type: 'drift' })));
    run = tickRun(run, dt);
    run = dropOff(run, s).run;
  }
  return raceDone(run, position);
}
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('the daily total is the 3 fares (tips and multiplier) plus the purse by position', () => {
  const run = play(shift(), { position: 2, moves: 3 });
  assert.equal(run.phase, 'done');
  assert.equal(run.fares.length, 3);
  assert.equal(dailyTotal(run), run.fares.reduce((n, f) => n + f.total, 0) + purseFor(2));
  assert.equal(run.race.purse, 25_000);
  assert.ok(run.fares.every((f) => f.multiplier >= 2), 'drifts raise the combo');
  assert.deepEqual(runParts(run), { fares: run.fares.map((f) => f.total), purse: 25_000, position: 2 });
});

test('the $1,000 stake is not in the daily total, and a lost race adds no purse', () => {
  const won = play(shift(), { position: 1 }), lost = play(shift(), { position: 6 });
  assert.equal(dailyTotal(won) - faresCents(won), 50_000, 'first place: the purse only, not the stake');
  assert.equal(dailyTotal(lost), faresCents(lost));
  const forfeit = raceDone({ ...lost, phase: 'race', race: null }, 1, { forfeit: true });
  assert.equal(forfeit.race.purse, 0);
});

test('a late fare pays no tip and ends the combo', () => {
  const late = play(shift(), { dt: 200, moves: 3 });
  assert.ok(late.fares.every((f) => f.late && f.speedTip === 0 && f.multiplier === 1));
});

test('night shift: tips count twice, the fare and the purse do not', () => {
  const day = play(shift('clear'), { moves: 2 }), night = play(shift('night'), { moves: 2 });
  for (let i = 0; i < 3; i++) {
    const a = day.fares[i], b = night.fares[i];
    assert.equal(b.fare, a.fare);
    assert.equal(b.speedTip, a.speedTip * 2);
    assert.equal(b.styleTip, a.styleTip * 2);
    assert.equal(b.total, Math.round((a.fare + 2 * (a.speedTip + a.styleTip + a.calm)) * a.multiplier));
  }
  assert.equal(night.race.purse, day.race.purse);
});

test('the wallet gets the fares once per day and attempt; the purse is the race\'s own booking', async () => {
  const storage = memStorage(), meter = createTaximeter(storage, () => 'trip');
  const run = play(shift(), { position: 1 }), paid = new Set();
  assert.equal(walletId(run), 'daily:2026-11-30:1');
  assert.equal(walletCents(run), faresCents(run));
  assert.equal(await payWallet(run, meter, paid), true);
  assert.equal(await payWallet(run, meter, paid), false, 'a replay of the same attempt pays nothing');
  // (and the meter itself books an id once, after a reload with a fresh set)
  await payWallet(run, meter, new Set());
  assert.equal(meter.read().cents, faresCents(run));
  assert.equal(meter.read().rides, 0, 'the daily books no ride, so the fare run counts no booking twice');
  const second = { ...run, attempt: 2 };
  await payWallet(second, meter, paid);
  assert.equal(meter.read().cents, 2 * faresCents(run), 'a second attempt is its own id');
});

test('the shift can be left at any time: the fares driven are paid, the open one is not, and there is no race', async () => {
  const s = shift(), meter = createTaximeter(memStorage(), () => 'trip'), paid = new Set();
  const first = dropOff(tickRun(pickUp(startRun(s, 1), s), 30), s).run;
  const left = leaveRun(pickUp(first, s));
  assert.equal(left.phase, 'done');
  assert.equal(left.race, null);
  assert.equal(left.current, null);
  await payWallet(left, meter, paid);
  assert.equal(meter.read().cents, first.fares[0].total);
  assert.equal(await payWallet(left, meter, paid), false, 'paid once');
  // before the first rider: nothing to pay, nothing taken
  const early = leaveRun(startRun(s, 2));
  assert.equal(await payWallet(early, meter, paid), false);
  assert.equal(leaveRun(left), left, 'left once');
});
