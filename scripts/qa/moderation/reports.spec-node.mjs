// The owner's report review tool (scripts/moderation/reports.mjs): the listing's text from fixed
// answers, the notes and exit codes, that no token is ever printed, and end to end against the real
// multiplayer and leaderboard servers started here on loopback. Nothing else on the network.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DEFAULT_URLS, formatBoardReports, formatMpReports, groupBoardReports, main, pacific, parseArgs } from '../../moderation/reports.mjs';
import { startServer } from '../../../server/multiplayer/main.mjs';
import { startBoard } from '../../../server/leaderboard/test/helpers.mjs';

const MP_TOKEN = 'mp-admin-token-for-tests-0123456789';
const BOARD_TOKEN = 'board-admin-token-for-tests-0123456789';
const T = Date.UTC(2026, 11, 14, 23, 4); // Dec 14, 2026, 3:04 PM PST
const HOUR = 3_600_000;

/** A fetch that answers from `answer(url, init)` -> { status?, body } and keeps each call. */
function fakeFetch(answer) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init });
    const { status = 200, body } = answer(url, init);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  f.calls = calls;
  return f;
}

const MP_REPORTS = [
  { id: 'acctOld', pid: 'pidOld000000', name: 'Calm-Driver', gone: false, banned: false, nameLocked: false, count: 1, why: { driving: 1 },
    first: T - 24 * HOUR, last: T - 24 * HOUR, names: [{ name: 'Calm-Driver', count: 1, reporters: 1 }] },
  { id: 'acctNew', pid: 'pidNew000000', name: 'FogRunner-4821', gone: false, banned: true, nameLocked: true, count: 5, why: { driving: 1, name: 4 },
    first: T - HOUR, last: T, names: [{ name: 'Old-Name', count: 1, reporters: 1 }, { name: 'Rude-Name', count: 4, reporters: 3, reset: T }] },
];

// (latest first, as the board sends them)
const BOARD_ROWS = [
  { playerId: 'p1', name: 'PierRacer-0042', reported: 'Rude-Name', why: 'name', place: 'course:north', at: T },
  { playerId: 'p1', name: 'PierRacer-0042', reported: 'PierRacer-0042', why: 'other', place: 'board', at: T - HOUR / 2 },
  { playerId: 'p1', name: 'PierRacer-0042', reported: 'Rude-Name', why: 'name', place: 'board', at: T - HOUR },
  { playerId: 'p2', name: 'Quiet-One', reported: 'Quiet-One', why: 'cheating', place: 'daily', at: T - 2 * HOUR },
];

describe('formatting', () => {
  test('times read in Pacific time, standard and daylight', () => {
    assert.equal(pacific(T), 'Dec 14, 2026, 3:04 PM PST');
    assert.equal(pacific(Date.UTC(2026, 6, 4, 19, 5)), 'Jul 4, 2026, 12:05 PM PDT');
    assert.equal(pacific(undefined), 'unknown');
  });

  test('multiplayer: one block per account, newest first, with names, reporters, resets and status', () => {
    assert.equal(formatMpReports(MP_REPORTS), [
      'FogRunner-4821   pid pidNew000000',
      '  Reports  5: name 4, driving 1',
      '  Names    "Rude-Name" 4 reports from 3 drivers, reset automatically Dec 14, 2026, 3:04 PM PST',
      '           "Old-Name" 1 report from 1 driver (not the name now)',
      '  Status   banned, name locked',
      '  First    Dec 14, 2026, 2:04 PM PST',
      '  Last     Dec 14, 2026, 3:04 PM PST',
      '',
      'Calm-Driver   pid pidOld000000',
      '  Reports  1: driving 1',
      '  Names    "Calm-Driver" 1 report from 1 driver',
      '  Status   not banned',
      '  First    Dec 13, 2026, 3:04 PM PST',
      '  Last     Dec 13, 2026, 3:04 PM PST',
      '',
    ].join('\n'));
    // (reporters who deleted their accounts since are no longer counted)
    assert.ok(formatMpReports([{ ...MP_REPORTS[0], names: [{ name: 'Calm-Driver', count: 2, reporters: 0 }] }]).includes('"Calm-Driver" 2 reports from deleted accounts\n'));
  });

  test('board: the rows grouped by player, newest first, with names, reasons, places and times', () => {
    const players = groupBoardReports(BOARD_ROWS);
    assert.deepEqual(players, [
      { playerId: 'p1', name: 'PierRacer-0042', count: 3, reported: { 'Rude-Name': 2, 'PierRacer-0042': 1 }, why: { name: 2, other: 1 },
        places: { 'course:north': 1, board: 2 }, first: T - HOUR, last: T },
      { playerId: 'p2', name: 'Quiet-One', count: 1, reported: { 'Quiet-One': 1 }, why: { cheating: 1 }, places: { daily: 1 }, first: T - 2 * HOUR, last: T - 2 * HOUR },
    ]);
    assert.equal(formatBoardReports(players), [
      'PierRacer-0042   player p1',
      '  Reports  3: name 2, other 1',
      '  Names    "Rude-Name" 2 reports (not the name now)',
      '           "PierRacer-0042" 1 report',
      '  Places   board 2, course:north 1',
      '  First    Dec 14, 2026, 2:04 PM PST',
      '  Last     Dec 14, 2026, 3:04 PM PST',
      '',
      'Quiet-One   player p2',
      '  Reports  1: cheating 1',
      '  Names    "Quiet-One" 1 report',
      '  Places   daily 1',
      '  First    Dec 14, 2026, 1:04 PM PST',
      '  Last     Dec 14, 2026, 1:04 PM PST',
      '',
    ].join('\n'));
  });

  test('a name a reporter typed cannot steer the terminal: control characters, line breaks and direction overrides print as ?', () => {
    const typed = 'Bad\u001b[2J' + String.fromCharCode(0x202e) + 'eman\nFake line\u009b';
    const text = formatMpReports([{ ...MP_REPORTS[0], names: [{ name: typed, count: 1, reporters: 1 }] }]);
    assert.ok(text.includes('"Bad?[2J?eman?Fake line?" 1 report from 1 driver'), text);
    assert.equal(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(text), false);
    assert.equal(text.includes(String.fromCharCode(0x202e)), false);
  });
});

describe('the command', () => {
  test('arguments: actions, --name, ids that start with a dash, and what is refused', () => {
    assert.deepEqual(parseArgs([]), { help: false, json: false, limit: 100, server: null, action: null, id: null, name: null });
    assert.deepEqual(parseArgs(['mp', 'ban', '-Ab3_x9']), { help: false, json: false, limit: 100, server: 'mp', action: 'ban', id: '-Ab3_x9', name: null });
    assert.equal(parseArgs(['mp', 'unban', '--', '--Ab3_x9']).id, '--Ab3_x9');
    assert.equal(parseArgs(['board', 'delete', '--name', 'Rude-Name']).name, 'Rude-Name');
    assert.equal(parseArgs(['--limit=5', '--json', 'board']).limit, 5);
    assert.equal(parseArgs(['help']).help, true);
    for (const bad of [['mp', 'delete', 'x'], ['board', 'ban', 'x'], ['mp', 'ban'], ['mp', 'ban', '--name', 'x'], ['board', 'dismiss', 'x', '--name', 'y'],
      ['board', '--name', 'y'], ['tv'], ['--limit', '501'], ['--limit'], ['mp', 'ban', 'a', 'b'], ['mp', 'ban', '--Ab3_x9']]) {
      assert.throws(() => parseArgs(bad), /Run with --help/, JSON.stringify(bad));
    }
  });

  test('a server with no token is skipped with a note naming the variable; with no token at all nothing is asked', async () => {
    const fetchImpl = fakeFetch(() => ({ body: { reports: [] } }));
    const none = await main([], {}, fetchImpl);
    assert.equal(none.code, 1);
    assert.equal(fetchImpl.calls.length, 0);
    assert.equal(none.out, '');
    assert.equal(none.err, "Multiplayer: skipped. Set MP_ADMIN_TOKEN to the server's admin token (its ADMIN_TOKEN secret).\n"
      + "Board: skipped. Set BOARD_ADMIN_TOKEN to the server's admin token (its ADMIN_TOKEN secret).\n");

    const one = await main([], { MP_ADMIN_TOKEN: MP_TOKEN }, fetchImpl);
    assert.equal(one.code, 0);
    assert.equal(one.out, 'Multiplayer (fog-city-mp.broderickhigby.workers.dev): no open reports.\n');
    assert.match(one.err, /^Board: skipped\. Set BOARD_ADMIN_TOKEN /);
    assert.deepEqual(fetchImpl.calls.map((c) => [c.url, c.init.method, c.init.headers.authorization]), [[DEFAULT_URLS.mp + '/mp/admin/reports?limit=100', 'GET', 'Bearer ' + MP_TOKEN]]);

    // (an action on a server with no token is not done, and says so)
    const act = await main(['board', 'delete', 'p1'], { MP_ADMIN_TOKEN: MP_TOKEN }, fetchImpl);
    assert.equal(act.code, 1);
    assert.match(act.err, /^Board: not done\. Set BOARD_ADMIN_TOKEN /);
    assert.equal(fetchImpl.calls.length, 1);
    // (a token too short for the servers is not sent)
    assert.match((await main(['mp'], { MP_ADMIN_TOKEN: 'short' }, fetchImpl)).err, /MP_ADMIN_TOKEN is shorter than 24 characters/);
    assert.equal(fetchImpl.calls.length, 1);
  });

  test('a token goes only over https, or plain http to this machine', async () => {
    const fetchImpl = fakeFetch(() => ({ body: { reports: [] } }));
    const r = await main(['mp'], { MP_ADMIN_TOKEN: MP_TOKEN, MP_URL: 'http://rooms.example' }, fetchImpl);
    assert.equal(r.code, 1);
    assert.match(r.err, /MP_URL must start with https:\/\//);
    assert.equal(fetchImpl.calls.length, 0);
    assert.equal((await main(['board'], { BOARD_ADMIN_TOKEN: BOARD_TOKEN, BOARD_URL: 'http://127.0.0.1:8788/' }, fetchImpl)).code, 0);
    assert.equal(fetchImpl.calls[0].url, 'http://127.0.0.1:8788/admin/reports?limit=100');
  });

  test('a token is never printed: not from an answer that repeats it, an error that holds it, --json, or the arguments', async () => {
    const env = { MP_ADMIN_TOKEN: MP_TOKEN, BOARD_ADMIN_TOKEN: BOARD_TOKEN };
    const said = (init) => 'you sent ' + init.headers.authorization;
    const runs = [
      await main([], env, fakeFetch((url, init) => (url.includes('/mp/') ? { body: { reports: [{ ...MP_REPORTS[0], name: said(init) }] } } : { status: 500, body: { error: 'server', message: said(init) } }))),
      await main(['--json'], env, fakeFetch((url, init) => ({ body: { reports: [], echo: said(init) } }))),
      await main(['mp', 'ban', 'pidOld000000'], env, fakeFetch((url, init) => ({ status: 400, body: { error: 'unknown', message: said(init) } }))),
      await main(['board', 'dismiss', 'p1', '--json'], env, fakeFetch((url, init) => ({ body: { id: 'p1', dismissed: 1, echo: said(init) } }))),
      await main(['board', 'delete', 'p1'], env, async (url, init) => { throw new TypeError('fetch failed', { cause: { code: said(init) } }); }),
    ];
    for (const r of runs) {
      for (const text of [r.out, r.err]) {
        assert.equal(text.includes(MP_TOKEN) || text.includes(BOARD_TOKEN), false, text);
      }
      assert.ok((r.out + r.err).includes('you sent Bearer [token]'), r.out + r.err);
    }
    // (a token typed as an argument is refused and not repeated back)
    const typed = await main(['--token=' + MP_TOKEN], {}, fakeFetch(() => ({ body: {} })));
    assert.equal(typed.code, 2);
    assert.equal(typed.err.includes(MP_TOKEN), false);
    assert.match(typed.err, /Tokens come only from the environment/);
  });

  test('a failed request gives a non-zero exit code; 404 says to check the token', async () => {
    const env = { MP_ADMIN_TOKEN: MP_TOKEN, BOARD_ADMIN_TOKEN: BOARD_TOKEN };
    const notFound = await main(['mp', 'ban', 'pidOld000000'], env, fakeFetch(() => ({ status: 404, body: { error: 'not_found', message: 'No such address.' } })));
    assert.equal(notFound.code, 1);
    assert.match(notFound.err, /^Multiplayer: fog-city-mp\.broderickhigby\.workers\.dev answered 404 \(not_found: No such address\.\)\n {2}Check that MP_ADMIN_TOKEN is the server's ADMIN_TOKEN secret/);
    // (one server down, the other listed)
    const half = await main([], env, fakeFetch((url) => (url.includes('/mp/') ? { status: 500, body: { error: 'server', message: 'Server error.' } } : { body: { reports: BOARD_ROWS } })));
    assert.equal(half.code, 1);
    assert.match(half.out, /^Board \(fog-city-board\.broderickhigby\.workers\.dev\): 4 reports about 2 players, newest first\.$/m);
    assert.match(half.err, /^Multiplayer: .* answered 500 \(server: Server error\.\)$/m);
    // (an answer that is not the review's, and a reset that found no free name)
    assert.equal((await main(['board'], env, fakeFetch(() => ({ body: '<html>' })))).code, 1);
    const noName = await main(['board', 'reset-name', 'p1'], env, fakeFetch(() => ({ body: { id: 'p1', name: null } })));
    assert.equal(noName.code, 1);
    assert.match(noName.err, /did not reset-name/);
  });
});

describe('end to end, against the real servers on loopback', () => {
  const MP_NOW = Date.UTC(2026, 11, 14, 20, 30); // Dec 14, 2026, 12:30 PM PST; the board's test clock is Nov 30, 2026, 4:00 AM PST
  let mp, board, env;
  before(async () => {
    mp = await startServer({ port: 0, adminToken: MP_TOKEN, now: () => MP_NOW });
    board = await startBoard({ adminToken: BOARD_TOKEN });
    env = { MP_URL: mp.url, MP_ADMIN_TOKEN: MP_TOKEN, BOARD_URL: board.base, BOARD_ADMIN_TOKEN: BOARD_TOKEN };
  });
  after(async () => { await mp?.close(); await board?.close(); });

  test('one report on each server: the listing shows both; mp ban refuses the session; board reset-name changes the name', async () => {
    const send = async (method, path, body, token) => {
      const res = await fetch(mp.url + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
      return { status: res.status, data: await res.json() };
    };
    // (multiplayer: two drivers; one reports the other's name from the map)
    const rude = (await send('POST', '/mp/session', {})).data, reporter = (await send('POST', '/mp/session', {})).data;
    assert.equal((await send('PATCH', '/mp/me', { name: 'Rude-Name' }, rude.token)).status, 200);
    const { pid } = await mp.directory.verify(rude.token);
    assert.deepEqual((await send('POST', '/mp/report', { pid, name: 'Rude-Name', why: 'name', where: 'map' }, reporter.token)).data, { reported: true });
    // (board: two players; one reports the other's name on the north course's list)
    const bad = await board.player(), other = await board.player();
    assert.equal((await board.req('PATCH', '/players/me', { token: bad.token, body: { name: 'Rude-Name' } })).status, 200);
    assert.equal((await board.req('POST', '/reports', { token: other.token, body: { name: 'Rude-Name', why: 'name', courseId: 'north' } })).status, 200);

    const list = await main([], env, fetch);
    assert.equal(list.code, 0, list.err);
    assert.equal(list.err, '');
    assert.match(list.out, /^Multiplayer \(127\.0\.0\.1:\d+\): 1 reported account, newest first\.$/m);
    assert.ok(list.out.includes(`Rude-Name   pid ${pid}\n  Reports  1: name 1\n  Names    "Rude-Name" 1 report from 1 driver\n  Status   not banned\n`
      + '  First    Dec 14, 2026, 12:30 PM PST\n  Last     Dec 14, 2026, 12:30 PM PST\n'), list.out);
    assert.match(list.out, /^Board \(127\.0\.0\.1:\d+\): 1 report about 1 player, newest first\.$/m);
    assert.ok(list.out.includes(`Rude-Name   player ${bad.id}\n  Reports  1: name 1\n  Names    "Rude-Name" 1 report\n  Places   course:north 1\n`
      + '  First    Nov 30, 2026, 4:00 AM PST\n  Last     Nov 30, 2026, 4:00 AM PST\n'), list.out);
    const raw = JSON.parse((await main(['--json'], env, fetch)).out);
    assert.equal(raw.mp.reports[0].pid, pid);
    assert.equal(raw.board.reports[0].playerId, bad.id);

    // (mp ban: from now on the account's session is refused)
    const ban = await main(['mp', 'ban', pid], env, fetch);
    assert.equal(ban.code, 0, ban.err);
    assert.equal(ban.out, `Multiplayer: banned Rude-Name (pid ${pid}). They can no longer play online.\n`);
    const again = await send('POST', '/mp/session', { token: rude.token });
    assert.equal(again.status, 401);
    assert.equal(again.data.error, 'banned');

    // (board reset-name: the player has a friendly name now)
    const reset = await main(['board', 'reset-name', bad.id], env, fetch);
    assert.equal(reset.code, 0, reset.err);
    const renamed = (await board.req('GET', '/players/me', { token: bad.token })).data.name;
    assert.notEqual(renamed, 'Rude-Name');
    assert.equal(reset.out, `Board: reset the name of player ${bad.id}. It is now ${renamed}.\n`);

    // (dismiss, by the new name, closes the board's report; the multiplayer one stays listed, banned)
    assert.equal((await main(['board', 'dismiss', '--name', renamed], env, fetch)).out, `Board: closed 1 report about player ${bad.id}.\n`);
    const later = await main([], env, fetch);
    assert.match(later.out, /^Board \(127\.0\.0\.1:\d+\): no open reports\.$/m);
    assert.match(later.out, /^ {2}Status {3}banned$/m);

    // (a wrong token: the server answers as if the routes were not there; exit code 1)
    const wrong = await main(['mp'], { ...env, MP_ADMIN_TOKEN: 'not-the-token-'.padEnd(30, 'x') }, fetch);
    assert.equal(wrong.code, 1);
    assert.match(wrong.err, /answered 404 \(not_found/);
    for (const r of [list, ban, reset, later, wrong]) assert.equal((r.out + r.err).includes(MP_TOKEN) || (r.out + r.err).includes(BOARD_TOKEN), false);
  });
});
