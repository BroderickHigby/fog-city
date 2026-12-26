// node --test scripts/qa/apple/app-privacy.spec-node.mjs
// The App Store privacy answers (docs/app-store-privacy.md) are typed into App Store Connect by hand. They must
// say what the two privacy manifests say, and the facts they lean on must hold in the code: no tracking, no
// analytics in the apps, no email sign-up, no Google sign-in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const root = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const doc = read('docs/app-store-privacy.md');
const MANIFESTS = ['macos/PrivacyInfo.xcprivacy', 'ios/FogCityGame/PrivacyInfo.xcprivacy'];
const PURPOSE = { NSPrivacyCollectedDataTypePurposeAppFunctionality: 'App Functionality' };

/** The collected data types of a privacy manifest: [{ key, linked, tracking, purposes }]. */
function collected(xml) {
  const block = /<key>NSPrivacyCollectedDataTypes<\/key><array>([\s\S]*?)<\/array>\s*<key>NSPrivacyAccessedAPITypes/.exec(xml)?.[1];
  assert.ok(block, 'the manifest lists its collected data types');
  return [...block.matchAll(/<dict>([\s\S]*?)<\/dict>/g)].map(([, d]) => ({
    key: /<key>NSPrivacyCollectedDataType<\/key><string>(\w+)<\/string>/.exec(d)[1],
    linked: /<key>NSPrivacyCollectedDataTypeLinked<\/key><(true|false)\/>/.exec(d)[1] === 'true',
    tracking: /<key>NSPrivacyCollectedDataTypeTracking<\/key><(true|false)\/>/.exec(d)[1] === 'true',
    purposes: [...d.matchAll(/<string>(NSPrivacyCollectedDataTypePurpose\w+)<\/string>/g)].map((m) => m[1]),
  }));
}

/** The rows of the document's "Data types to select" table: [{ type, use, linked, tracking, key }]. */
function answers() {
  const rows = doc.split('\n').filter((line) => /^\|.*`NSPrivacyCollectedDataType\w+` \|$/.test(line));
  return rows.map((line) => {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    assert.equal(cells.length, 7, line);
    return { type: cells[0], sends: cells[2], use: cells[3], linked: cells[4], tracking: cells[5], key: cells[6].replaceAll('`', '') };
  });
}

test('the answers list the data types of both privacy manifests, with the same use, link and tracking', () => {
  const rows = answers();
  assert.ok(rows.length >= 1);
  for (const file of MANIFESTS) {
    const types = collected(read(file));
    assert.deepEqual(rows.map((r) => r.key).sort(), types.map((t) => t.key).sort(), file + ' and the answers name the same data types');
    for (const t of types) {
      const row = rows.find((r) => r.key === t.key);
      assert.equal(row.linked, t.linked ? 'Yes' : 'No', t.key + ' linked, ' + file);
      assert.equal(row.tracking, t.tracking ? 'Yes' : 'No', t.key + ' tracking, ' + file);
      assert.equal(row.use, t.purposes.map((p) => PURPOSE[p] ?? p).join(', '), t.key + ' use, ' + file);
      // (App Store Connect names the type without the manifest's prefix: "UserID" is "User ID")
      assert.equal(row.type.replaceAll(' ', ''), t.key.replace('NSPrivacyCollectedDataType', ''), t.key + ' name');
      assert.ok(row.sends.length > 20, t.key + ' says what the game sends');
    }
  }
});

test('no tracking: the manifests name no tracking and no tracking domain, and the answers say No', () => {
  for (const file of MANIFESTS) {
    const xml = read(file);
    assert.match(xml, /<key>NSPrivacyTracking<\/key><false\/>/, file);
    assert.match(xml, /<key>NSPrivacyTrackingDomains<\/key><array\/>/, file);
  }
  assert.match(doc, /\| Is any of the data used to track the player\? \| \*\*No\*\* \|/);
  assert.match(doc, /\| Do you or your third-party partners collect data from this app\? \| \*\*Yes\*\* \|/);
});

test('the "no" answers hold in the code: no analytics in the apps, no email sign-up, no Google sign-in', () => {
  // Usage Data: the apps open the game with analytics off (the content rules block the relay too: online-servers.spec-node.mjs)
  assert.match(read('macos/Sources/GameSite.swift'), /URLQueryItem\(name: "analytics", value: "off"\)/);
  assert.match(doc, /starts with `analytics=off`/);
  // Contact Info: the leaderboard's email sign-up is off on the game page
  assert.match(read('waterfront/index.html'), /<meta name="fog-city-board" [^>]*data-email="off"/);
  assert.match(doc, /Email sign-up for the leaderboard is off/);
  // Contact Info: the hosted room server offers no Google sign-in
  assert.match(read('server/multiplayer/cloudflare/wrangler.prod.jsonc'), /"GOOGLE_CLIENT_ID":\s*""/);
  assert.match(doc, /Sign in with Google is off/);
  // Location: nothing in the apps reads the device's location (privacy.spec-node.mjs walks the sources)
  assert.match(doc, /The apps do not read the device's location/);
});

test('the answers name the policy, the delete button and where a driver is reported and hidden; both app notes link them', () => {
  assert.match(doc, /`https:\/\/fogcity\.fun\/privacy\/`/);
  assert.match(doc, /`https:\/\/fogcity\.fun\/privacy\/#delete`/);
  assert.ok(read('waterfront/privacy/index.html').includes('id="delete"'));
  assert.match(doc, /\*\*Delete my online data\*\* in the Multiplayer panel or in\s+the Leaderboard panel/);
  for (const word of ['**Report**', '**Hide**', '**Hidden drivers**', '**Drivers online**']) assert.ok(doc.includes(word), word);
  // (the words of the buttons, as the game draws them)
  const ui = read('waterfront/multiplayer/ui.js');
  for (const word of ["'Report'", "'Hide'", 'Hidden drivers', "'Drivers online ('", 'Delete my online data']) assert.ok(ui.includes(word), word + ' in the Multiplayer panel');
  assert.match(read('macos/README.md'), /\]\(\.\.\/docs\/app-store-privacy\.md\)/);
  assert.match(read('ios/README.md'), /\]\(\.\.\/docs\/app-store-privacy\.md\)/);
});
