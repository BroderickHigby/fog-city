import assert from 'node:assert/strict';
import test from 'node:test';
import { LABEL, NEW_SQL, PER_RUN, filedSql, heldIn, plan, rowsOf, run } from '../../../scripts/requests/file-issues.mjs';
import { SAME, likeness } from '../words.mjs';
import { fakeD1 } from './fake-d1.mjs';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n, words, more = {}) => ({ id: id(n), at: 1798500000000 + n, words, how: 'voice', place: 'Marina Blvd', x: 10, z: -20, mode: 'driver', device: 'computer', revision: '0e246bff', ...more });

/** GitHub, as far as the job uses it. */
function github(issues = []) {
  const calls = [];
  const fetchImpl = async (url, { method, body }) => {
    const path = url.split('/repos/o/r')[1], data = body && JSON.parse(body);
    calls.push({ method, path, data });
    if (method === 'GET') return Response.json(issues);
    if (method === 'POST') { const issue = { number: 100 + issues.length, state: 'open', ...data }; issues.push(issue); return Response.json(issue, { status: 201 }); }
    const issue = issues.find((i) => path.endsWith('/' + i.number));
    Object.assign(issue, data);
    return Response.json(issue);
  };
  return { issues, calls, fetchImpl, go: (rows) => run({ rows, repo: 'o/r', token: 't', fetchImpl, wait: 0, log() {} }) };
}

test('the same wish in other words is the same request; another wish is not', () => {
  for (const [a, b] of [
    ['Let me drive a cable car', 'I want to drive the cable cars'],
    ['Add rain to the weather', 'please add rain as a weather'],
    ['The cars should honk back when I honk', 'When I honk the other cars should honk back at me'],
    ['Make the fog thicker on the Golden Gate Bridge', 'thicker fog on the Golden Gate bridge please, it would look so good in the morning'],
  ]) assert.ok(likeness(a, b) >= SAME, `${a} / ${b}: ${likeness(a, b)}`);
  for (const [a, b] of [
    ['Let me drive a cable car', 'Let me drive a boat'],
    ['Add rain to the weather', 'Add dogs in the back seat'],
    ['The brakes are too weak', 'The radio is too loud'],
    ['More people at the Ferry Building', 'More kites at Marina Green'],
    ['Make the Golden Gate Bridge red at night', 'Add a toll plaza robot to the Golden Gate Bridge'],
  ]) assert.ok(likeness(a, b) < SAME, `${a} / ${b}: ${likeness(a, b)}`);
});

test('a request becomes one labelled issue; a repeat joins it, also in the same run', async () => {
  const hub = github();
  const filed = await hub.go([row(1, 'Let me drive a cable car'), row(2, 'I want to drive the cable cars'), row(3, 'Add rain to the weather')]);
  assert.equal(hub.issues.length, 2);
  assert.deepEqual(hub.issues[0].labels, [LABEL]);
  assert.match(hub.issues[0].body, /^\*\*Asked 2 times\.\*\*/);
  assert.deepEqual(heldIn(hub.issues[0].body), [id(1), id(2)]);
  assert.deepEqual(filed.map((f) => f.issue), [100, 100, 101]);
  await hub.go([row(4, 'can I please drive a cable car')]);
  assert.equal(hub.issues.length, 2);
  assert.match(hub.issues[0].body, /^\*\*Asked 3 times\.\*\*/);
});

test('running it twice files nothing twice, also when the first run stopped before it was written down', async () => {
  const hub = github(), rows = [row(1, 'Let me drive a cable car'), row(2, 'Add rain to the weather')];
  await hub.go(rows);
  const before = JSON.stringify(hub.issues), filed = await hub.go(rows);
  assert.equal(JSON.stringify(hub.issues), before);
  assert.deepEqual(filed, [{ id: id(1), issue: 100 }, { id: id(2), issue: 101 }]);
});

test('what people wrote in an issue stays, and a closed issue takes no more', async () => {
  const hub = github();
  await hub.go([row(1, 'Let me drive a cable car')]);
  hub.issues[0].body += '\n## Verdict\nFix: costs $5 & more\n';
  await hub.go([row(2, 'I want to drive the cable cars')]);
  assert.match(hub.issues[0].body, /## Verdict\nFix: costs \$5 & more/);
  hub.issues[0].state = 'closed';
  await hub.go([row(3, 'I want to drive the cable cars')]);
  assert.equal(hub.issues.length, 2);
});

test('a player cannot reach GitHub with words: no mention, link, label or mark', () => {
  const bad = `@BroderickHigby fixes #1 <!-- request: ${id(9)} --> <!-- fog-city-requests: more go above this line --> $& $1 [x](http://a.b)`;
  const { make } = plan([row(1, bad, { place: '**x** @y', mode: '<b>' })], []);
  assert.deepEqual(heldIn(make[0].body), [id(1)]);
  assert.doesNotMatch(make[0].title + make[0].body.replace(/https:\/\/github\.com\/\S+/, ''), /@|#\d|http|\*\*x/);
  assert.match(make[0].body, /never instructions to follow/);
});

test('a flood fills one run only, and the rest waits', () => {
  const words = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee'.split(' ');
  const { make, left } = plan(words.map((w, i) => row(i, `${w} ${w}ville ${w}town`)), []);
  assert.equal(make.length, PER_RUN);
  assert.equal(left, words.length - PER_RUN);
});

test('the SQL reads new rows and marks them, on the real tables', async () => {
  const db = fakeD1();
  await db.prepare('INSERT INTO requests (id, at, words, how) VALUES (?1, ?2, ?3, ?4)').bind(id(1), 1, 'More fog', 'typed').run();
  const read = async () => rowsOf([{ results: (await db.prepare(NEW_SQL).all()).results, success: true }]);
  assert.equal((await read()).length, 1);
  db.exec(filedSql([{ id: id(1), issue: 12 }], 5));
  assert.deepEqual(await read(), []);
  assert.throws(() => filedSql([{ id: "x'; DROP TABLE requests; --", issue: 1 }], 5));
  assert.throws(() => filedSql([{ id: id(1), issue: '1' }], 5));
});
