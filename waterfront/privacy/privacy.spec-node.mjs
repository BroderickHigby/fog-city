// The privacy and support pages (fogcity.fun/privacy/, /support/). The App Store needs both
// addresses, and both apps open them inside their own windows, also offline, so the pages must
// stand alone. The policy's claims about analytics and online play are checked against the code
// that does them: when that code changes, this test asks for the policy to change with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyticsConfig } from '../analytics.mjs';
import { REPORT_WHY as ROOM_REASONS } from '../multiplayer/protocol.mjs';
import { deleteOnlineData, registerOnlineService } from '../online-safety/accounts.mjs';
import { hiddenDrivers, hideDriver, useHiddenStorage } from '../online-safety/hidden.mjs';
import { REPORTS } from '../../server/multiplayer/directory.mjs';
import { REPORT_WHY as BOARD_REASONS, REPORTS_TO_RESET } from '../../server/leaderboard/app.mjs';
import { DEFAULT_RATES } from '../../server/leaderboard/rate-limit.mjs';
import { LIMITS } from '../../server/player-requests/worker.mjs';
import { CLIP_MS, requestServer } from '../voice-requests/setup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const read = (file) => fs.readFileSync(path.join(here, '..', file), 'utf8');
const pages = { privacy: read('privacy/index.html'), support: read('support/index.html') };
const CONTACT = 'mailto:broderick@daringly.io';
/** A page's words without the markup, so a sentence matches whatever tags sit inside it. */
const words = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

test('pages: each stands alone, with no script and nothing from another site', () => {
  for (const [name, html] of Object.entries(pages)) {
    assert.match(html, /<html lang="en">/, name);
    assert.match(html, /<meta name="viewport"/, name);
    assert.match(html, /<title>Fog City [a-z ]+<\/title>/, name);
    assert.doesNotMatch(html, /<script/i, name + ' (the apps block scripts from the network, and the page needs none)');
    assert.doesNotMatch(html, /\b(?:src|href)="(?:https?:)?\/\//i, name + ' links nothing from another site');
    assert.ok(html.includes(CONTACT), name + ' names the contact address');
  }
  assert.match(pages.privacy, /href="\.\/page\.css"/);
  assert.match(pages.support, /href="\.\.\/privacy\/page\.css"/);
  assert.ok(pages.support.includes('href="../privacy/#delete"'));
  assert.ok(pages.privacy.includes('id="delete"'));
});

test('privacy: says what the apps, the website and online play keep, and how to delete it', () => {
  const html = pages.privacy, text = words(html);
  assert.match(html, /Last updated [A-Z][a-z]+ \d{1,2}, 20\d\d/);
  // the apps have online play now: they talk to the two game servers and nothing else, and count nothing
  assert.doesNotMatch(text, /apps collect nothing|collect no data/);
  assert.match(text, /the apps talk only to our two game servers/i);
  assert.match(text, /They block every other address/);
  assert.match(text, /The apps send no analytics, show no ads and do not track you/);
  assert.match(text, /The website's analytics are off in the apps/);
  // the Mac app from the website gets newer games from there: it says so, and sends nothing about the player with it
  assert.match(text, /the Mac app from our website also gets newer versions of the game/);
  assert.match(text, /it asks fogcity\.fun for a newer version and gets the files that changed\. It sends no information about you/);
  assert.match(text, /The apps from the App Store do not do this/);
  // the two game servers, what each is for, and how long they keep an account
  assert.match(text, /multiplayer server runs rooms and races between players, and shows who is online/);
  assert.match(text, /leaderboard server keeps the fastest times, the daily shift totals and the ghost races/);
  assert.match(text, /We keep the account until you delete it/);
  assert.match(text, /We keep the player until you delete it/);
  assert.match(text, /The server does not save the places: it keeps only your latest place, and only while you are connected/);
  // reports and their review, hidden drivers
  assert.match(html, /<h3>Reports<\/h3>/);
  assert.match(text, /choose Report beside their name/);
  assert.match(text, /We aim to review reports within one day/);
  assert.match(text, /The list of hidden drivers stays on your device\. The game servers never learn whom you hid/);
  // deleting: one button for both accounts
  assert.match(html, /<strong>Delete my online data<\/strong>/);
  assert.match(text, /deletes both online accounts from the game servers at once/);
  // words between players: names, and the fixed messages that some versions of the game offer
  assert.match(text, /The game has no typed or voice chat/);
  assert.match(text, /fixed messages such as “Hi!”, the game server passes them to the drivers in your room and does not store them/);
  // the website's analytics
  assert.match(text, /PostHog/);
  assert.match(text, /Do Not Track or Global Privacy Control/);
  assert.match(text, /\?analytics=off/);
});

test('privacy: what it says about requests in the game matches the code', () => {
  const text = words(pages.privacy), clip = CLIP_MS / 1000;
  assert.ok(pages.privacy.includes('id="requests"'), 'the panel links here');
  assert.ok(text.includes(`for ${clip} seconds at most`));
  assert.match(text, /turns it into text\. We do not store it/);
  assert.match(text, /The server deletes a request 30 days after it is on the list/);
  assert.match(text, /The apps do not have it/);
  assert.equal(requestServer({ meta: 'https://requests.example', location: { protocol: 'https:', hostname: 'fogcity.fun' }, app: true }), null);
  // (what is stored: the words and the game's own facts. A new column needs a new line in the policy.)
  const table = fs.readFileSync(path.join(root, 'server/player-requests/migrations/0001_requests.sql'), 'utf8');
  const columns = /requests \(([\s\S]*?)\n\);/.exec(table)[1].replace(/--.*$/gm, '').split(',').map((c) => c.trim().split(/\s+/)[0]);
  assert.deepEqual(columns, ['id', 'at', 'words', 'how', 'place', 'x', 'z', 'mode', 'device', 'revision', 'issue', 'filed_at']);
  assert.ok(Math.max(LIMITS.speech.windowMs, LIMITS.send.windowMs) <= 3_600_000, 'a count and the hourly clean-up fit in two hours');
});

test('privacy: the analytics claims match the code', () => {
  const base = { key: 'phc_abc123', hostname: 'fogcity.fun' };
  assert.equal(analyticsConfig(base).on, true);
  assert.equal(analyticsConfig({ ...base, doNotTrack: '1' }).on, false);
  assert.equal(analyticsConfig({ ...base, gpc: true }).on, false);
  assert.equal(analyticsConfig({ ...base, search: '?analytics=off' }).on, false);
  const code = read('analytics.mjs');
  assert.match(code, /persistence: 'localStorage'/, 'no cookies');
  assert.match(code, /disable_session_recording: true/, 'no session recordings');
  assert.match(code, /autocapture: false/);
});

test('privacy: the claims about the Mac app\'s newer games match its code', () => {
  const app = (file) => fs.readFileSync(path.join(root, 'macos', file), 'utf8');
  assert.match(app('Info.plist'), /<key>FogCityUpdates<\/key><string>https:\/\/fogcity\.fun\/<\/string>/);
  assert.doesNotMatch(app('AppStore-Info.plist'), /FogCityUpdate/);
  const swift = fs.readdirSync(path.join(root, 'macos/Update')).map((file) => app('Update/' + file)).join('\n');
  assert.equal(swift.match(/URLSession\(configuration/g).length, 1, 'one place talks to the network');
  assert.match(swift, /httpAdditionalHeaders = \["User-Agent": "Fog City for Mac", "Accept-Language": "en"\]/, 'no version of the Mac, no language of the player');
  assert.match(swift, /httpCookieStorage = nil/);
  assert.doesNotMatch(swift, /httpBody|httpMethod|uploadTask|IOPlatform|hostName|NSUserName/, 'it only reads');
});

test('privacy: the report claims match both servers', () => {
  const text = words(pages.privacy);
  // the reasons a player can pick, in the servers' order (a new reason needs its words here and in the policy)
  const LABEL = { name: 'offensive name', driving: 'bad driving', cheating: 'cheating', other: 'other' };
  const list = (reasons) => reasons.map((why) => LABEL[why] ?? why).join(', ').replace(/, (?=[^,]*$)/, ' and ');
  assert.ok(text.includes('In multiplayer, the reasons are ' + list(ROOM_REASONS) + '.'), 'the multiplayer reasons');
  assert.ok(text.includes('On a fastest-times list, they are ' + list(BOARD_REASONS) + '.'), 'the leaderboard reasons');
  // three reporters of an offensive name reset it on both servers; three resets keep a multiplayer name
  assert.equal(REPORTS.toReset, 3);
  assert.equal(REPORTS_TO_RESET, 3);
  assert.equal(REPORTS.resetsToLock, 3);
  assert.match(text, /When three different players report a name as offensive, the name changes back to a friendly name at once/);
  assert.match(text, /after three such changes, the player can no longer change the name/);
});

test('privacy: the sign-in and retention claims match the servers', () => {
  const text = words(pages.privacy);
  // "Sign in with Google is not offered now": the hosted room server has no Google client id
  assert.match(text, /Sign in with Google is not offered now/);
  assert.match(read('../server/multiplayer/cloudflare/wrangler.prod.jsonc'), /"GOOGLE_CLIENT_ID":\s*""/,
    'turning Google sign-in on needs a policy change first');
  // the leaderboard's counts and race-start records: windows of an hour at most, cleaned up every hour
  assert.match(text, /deletes each count within two hours/);
  assert.match(text, /a short record of when each race or shift starts, and deletes it within two hours/);
  for (const [bucket, rule] of Object.entries(DEFAULT_RATES)) assert.ok(rule.windowMs <= 60 * 60_000, bucket + ' counts for an hour at most');
  assert.match(read('../server/leaderboard/cloudflare/wrangler.jsonc'), /"crons":\s*\[\s*"\d{1,2} \* \* \* \*"\s*\]/, 'an hourly cleanup');
  const worker = read('../server/leaderboard/cloudflare/worker.mjs');
  assert.match(worker, /pruneWindows\(Date\.now\(\)\)/);
  assert.match(worker, /pruneRuns\(Date\.now\(\) - 2 \* RUN_MAX_AGE_MS\)/);
  assert.ok(Number(/RUN_MAX_AGE_MS = (\d+) \* 60_000/.exec(worker)?.[1]) * 2 <= 60, 'a race-start record goes at the first cleanup after an hour');
});

test('privacy: hidden drivers stay on the device, one button deletes every online account, and no location is read', async () => {
  // the hidden list goes into the device's own storage, and the module has nothing that could send it
  const kept = new Map();
  useHiddenStorage({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) });
  assert.equal(hideDriver({ pid: 'abc123', name: 'FogRunner-0001' }), true);
  assert.deepEqual(hiddenDrivers().map((d) => d.name), ['FogRunner-0001']);
  assert.equal(kept.size, 1);
  assert.match([...kept.values()][0], /FogRunner-0001/);
  assert.doesNotMatch(read('online-safety/hidden.mjs'), /\b(?:fetch|WebSocket|XMLHttpRequest|sendBeacon|EventSource)\b/);

  // "Delete my online data": the Multiplayer panel's button deletes every online account the page registered
  assert.match(read('multiplayer/ui.js'), /textContent: 'Delete my online data'/);
  const gone = [];
  const off = ['multiplayer', 'leaderboard'].map((id) => registerOnlineService('test-' + id, { label: id, remove: async () => { gone.push(id); return { ok: true }; } }));
  assert.equal((await deleteOnlineData()).ok, true);
  assert.deepEqual(gone, ['multiplayer', 'leaderboard']);
  for (const stop of off) stop();

  // "The game does not use your device's location": neither the game nor the apps ask for it
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(file); } else if (/\.(?:m?js|html|swift)$/.test(entry.name) && !entry.name.endsWith('.spec-node.mjs')) files.push(file);
    }
  };
  for (const dir of ['waterfront', 'macos/Sources', 'macos/Update', 'ios/FogCityGame']) walk(path.join(root, dir));
  assert.ok(files.length > 100);
  for (const file of files) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\bgeolocation\b|CoreLocation|CLLocationManager/, path.relative(root, file));
});

test('support: player safety says how to report, hide and delete, and how fast we look', () => {
  const html = pages.support, text = words(html);
  assert.match(html, /<h2 id="safety">Player safety<\/h2>/);
  assert.match(html, /<strong>Report<\/strong>/);
  assert.match(text, /The names are in the Multiplayer panel and on the fastest-times lists/);
  assert.match(html, /<strong>Drivers online<\/strong>/);
  // the rules that a report is measured against, where the policy links them
  assert.match(html, /<h3 id="rules">What are the rules for online play\?<\/h3>/);
  assert.match(text, /We have no tolerance for offensive names or abuse/);
  // (the apps ask the player to agree to these rules before online play: waterfront/online-safety/rules.mjs)
  assert.match(text, /In the Mac, iPhone and iPad apps, you agree to these rules before you play online/);
  assert.ok(pages.privacy.includes('href="../support/#rules"'));
  assert.match(html, /<strong>Hide<\/strong>/);
  assert.match(html, /<strong>Hidden drivers<\/strong>/);
  assert.match(html, /<strong>Delete my online data<\/strong>/);
  assert.match(text, /We aim to review every report within one day/);
  assert.match(text, /Tell us the driver name, the time and what happened/);
});

test('build and menu: the release builds both pages, and the game menu links them', () => {
  const build = read('build.mjs');
  assert.match(build, /privacy: path\.join\(root, 'privacy\/index\.html'\)/);
  assert.match(build, /support: path\.join\(root, 'support\/index\.html'\)/);
  const game = read('index.html');
  const start = game.indexOf('<details class="opt-group opt-sources">');
  const block = game.slice(start, game.indexOf('</details>', start));
  assert.ok(start > 0);
  assert.match(block, /<summary>Privacy, sources and credits<\/summary>/);
  assert.match(block, /<a href="\.\/privacy\/" target="_blank" rel="noopener">Privacy policy<\/a>/);
  assert.match(block, /<a href="\.\/support\/" target="_blank" rel="noopener">Support<\/a>/);
});
