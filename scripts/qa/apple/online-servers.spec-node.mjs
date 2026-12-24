// node --test scripts/qa/apple/online-servers.spec-node.mjs
// The Mac, iPhone and iPad apps carry the game, and their WebKit content rules let it reach only the
// two Fog City game servers (macos/Sources/GameSite.swift: onlineContentRules). An automated run
// reaches no server (offlineContentRules). This checks the rules against the servers that the game
// page names, and that both servers accept the game inside the apps as an origin.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const root = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const swift = read('macos/Sources/GameSite.swift');
const APP_ORIGIN = 'fogcity-game://local';

/** The string constants of GameSite.swift: `let name = "value"`. */
const constants = new Map([...swift.matchAll(/^let (\w+) = "([^"\\]*)"$/gm)].map(([, name, value]) => [name, value]));

/**
 * The text of a raw string constant of GameSite.swift (`let name = #"..."#`, or `#"""` on several
 * lines), with each `\#(urlFilter(constant))` filled in as Swift does it: the constant with each dot
 * as `\\.` in the JSON text (the test below holds urlFilter to that).
 */
function rawString(name) {
  const lines = new RegExp(String.raw`^let ${name} = #"""\n([\s\S]*?)\n[ \t]*"""#`, 'm').exec(swift);
  const line = new RegExp(String.raw`^let ${name} = #"(.*)"#$`, 'm').exec(swift);
  const text = lines?.[1] ?? line?.[1];
  assert.ok(text, `${name} is a raw string in GameSite.swift`);
  const filled = text.replace(/\\#\(urlFilter\((\w+)\)\)/g, (_, constant) => {
    assert.ok(constants.has(constant), `${constant} is a string constant in GameSite.swift`);
    return constants.get(constant).replaceAll('.', '\\\\.');
  });
  assert.ok(!filled.includes('\\#('), `${name} fills in nothing else`);
  return filled;
}

/** A content rule list of GameSite.swift, parsed, with only what the WebKit model below knows. */
function ruleList(name) {
  const rules = JSON.parse(rawString(name));
  assert.ok(Array.isArray(rules) && rules.length > 0, `${name} is a list of rules`);
  for (const rule of rules) {
    assert.deepEqual(Object.keys(rule).sort(), ['action', 'trigger']);
    assert.deepEqual(Object.keys(rule.trigger), ['url-filter'], 'a rule matches on the address alone');
    assert.deepEqual(Object.keys(rule.action), ['type']);
    assert.ok(['block', 'ignore-previous-rules'].includes(rule.action.type), rule.action.type);
    const filter = rule.trigger['url-filter'];
    assert.match(filter, /^\^/, `${filter} starts at the start of the address`);
    // (WebKit's url-filter has no alternation and no counted repeats.)
    assert.doesNotMatch(filter, /[|{}]/, `${filter} uses only what WebKit's url-filter knows`);
  }
  return rules;
}

/**
 * WebKit's answer for one address: the rules in order. A matching block rule blocks; a matching
 * ignore-previous-rules rule cancels the blocks before it. (A url-filter ignores case by default.)
 */
function blocked(rules, address) {
  let block = false;
  for (const { trigger, action } of rules) {
    if (!new RegExp(trigger['url-filter'], 'i').test(address)) continue;
    block = action.type === 'block';
  }
  return block;
}

/** The scheme and host of each rule that lets addresses through, as "scheme://host". */
function letThrough(rules) {
  return rules.filter((rule) => rule.action.type === 'ignore-previous-rules').map((rule) => {
    const filter = rule.trigger['url-filter'];
    // ^scheme://host/ with each dot escaped, so the rule matches that host only, on its usual port.
    const match = /^\^(https|wss):\/\/((?:[a-z0-9-]|\\\.)+)\/$/.exec(filter);
    assert.ok(match, `${filter} lets through one scheme and one host`);
    return `${match[1]}://${match[2].replaceAll('\\.', '.')}`;
  }).sort();
}

/** The <meta name="..."> tags of the game page, each as its attributes. */
function metaTags(html) {
  const tags = new Map();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
      .map(([, key, double, single]) => [key.toLowerCase(), double ?? single]));
    if (attributes.name) tags.set(attributes.name, attributes);
  }
  return tags;
}

const meta = metaTags(read('waterfront/index.html'));
function serverHost(name, attribute = 'content') {
  const value = meta.get(name)?.[attribute];
  assert.ok(value, `waterfront/index.html has <meta name="${name}" ${attribute}="https://...">`);
  const url = new URL(value);
  assert.equal(url.protocol, 'https:', `${name} names an https server`);
  return url.host;
}
const multiplayer = serverHost('fog-city-multiplayer');
const board = serverHost('fog-city-board');
const relay = serverHost('fog-city-analytics', 'data-host');

/** JSON with comments (wrangler's .jsonc): no // or block comments and no trailing commas outside strings. */
function parseJsonc(text) {
  const scan = (source, other) => {
    let out = '';
    for (let i = 0; i < source.length; i++) {
      if (source[i] === '"') {
        let end = i + 1;
        while (end < source.length && source[end] !== '"') end += source[end] === '\\' ? 2 : 1;
        out += source.slice(i, end + 1);
        i = end;
      } else {
        const skip = other(source, i);
        if (skip === null) out += source[i];
        else i = skip;
      }
    }
    return out;
  };
  const comments = (source, i) => {
    if (source.startsWith('//', i)) { const end = source.indexOf('\n', i); return (end < 0 ? source.length : end) - 1; }
    if (source.startsWith('/*', i)) { const end = source.indexOf('*/', i + 2); assert.ok(end >= 0, 'a block comment ends'); return end + 1; }
    return null;
  };
  const trailingCommas = (source, i) => (source[i] === ',' && /^\s*[}\]]/.test(source.slice(i + 1)) ? i : null);
  return JSON.parse(scan(scan(text, comments), trailingCommas));
}

const serverAddresses = [
  `https://${multiplayer}/mp/session`,
  `wss://${multiplayer}/mp/room/OPEN1`,
  `wss://${multiplayer}/mp/online`,
  `https://${board}/courses/north/top`,
];

test('urlFilter escapes each dot, as this check fills it in', () => {
  const body = /private func urlFilter\(_ host: String\) -> String \{\s*([^}]*?)\s*\}/.exec(swift)?.[1];
  assert.equal(body, String.raw`host.replacingOccurrences(of: ".", with: #"\\."#)`);
});

test('the online rules first block every HTTP request and web socket, then only let addresses through', () => {
  const rules = ruleList('onlineContentRules');
  assert.deepEqual(rules.slice(0, 2), [
    { trigger: { 'url-filter': '^https?://' }, action: { type: 'block' } },
    { trigger: { 'url-filter': '^wss?://' }, action: { type: 'block' } },
  ]);
  assert.ok(rules.length > 2);
  for (const rule of rules.slice(2)) assert.equal(rule.action.type, 'ignore-previous-rules');
});

test('the online rules let through exactly the two servers that the game page names', () => {
  const through = letThrough(ruleList('onlineContentRules'));
  assert.deepEqual(through, [`https://${board}`, `https://${multiplayer}`, `wss://${multiplayer}`].sort());
  assert.ok(!through.some((address) => address.endsWith('//' + relay)), 'the analytics relay stays blocked');
  assert.equal(constants.get('multiplayerServerHost'), multiplayer, '<meta name="fog-city-multiplayer">');
  assert.equal(constants.get('leaderboardServerHost'), board, '<meta name="fog-city-board">');
});

test('in WebKit order, the online rules pass the game servers and block every other address', () => {
  const rules = ruleList('onlineContentRules');
  for (const address of serverAddresses) assert.equal(blocked(rules, address), false, address);
  for (const address of [
    `https://${relay}/e`,
    'https://accounts.google.com/gsi/client',
    'https://fogcity.fun/',
    'wss://evil.example/',
    `wss://${board}/courses/north/top`, // the leaderboard has no web socket
    `http://${multiplayer}/mp/session`, // no plain HTTP
    `https://${multiplayer}.evil.example/`, // a longer host
    `https://${multiplayer}@evil.example/`, // the server's name as a user name
    `https://${multiplayer}:8443/mp/session`, // another port
    `https://${multiplayer.replace('.', 'x')}/mp/session`, // an escaped dot matches a dot only
  ]) {
    assert.equal(blocked(rules, address), true, address);
  }
  assert.equal(blocked(rules, `${APP_ORIGIN}/index.html`), false, 'the game inside the app');
});

test('the offline rules block HTTP and web sockets and let nothing through', () => {
  const rules = ruleList('offlineContentRules');
  assert.deepEqual(rules, [
    { trigger: { 'url-filter': '^https?://' }, action: { type: 'block' } },
    { trigger: { 'url-filter': '^wss?://' }, action: { type: 'block' } },
  ]);
  for (const address of [...serverAddresses, `https://${relay}/e`, 'https://fogcity.fun/']) {
    assert.equal(blocked(rules, address), true, address);
  }
  assert.equal(blocked(rules, `${APP_ORIGIN}/index.html`), false, 'the game inside the app');
});

test('both apps use the online rules and the offline rules', () => {
  for (const path of ['macos/Sources/main.swift', 'ios/FogCityGame/GameController.swift']) {
    const source = read(path);
    for (const name of ['onlineContentRules', 'offlineContentRules']) assert.ok(source.includes(name), `${path} uses ${name}`);
  }
});

test('both game servers accept the game inside the apps as an origin', () => {
  for (const [path, host] of [
    ['server/multiplayer/cloudflare/wrangler.prod.jsonc', multiplayer],
    ['server/leaderboard/cloudflare/wrangler.jsonc', board],
  ]) {
    const config = parseJsonc(read(path));
    assert.ok(host.startsWith(config.name + '.'), `${path} is the Worker at ${host}`);
    const origins = String(config.vars?.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim());
    assert.ok(origins.includes(APP_ORIGIN), `${path} lists ${APP_ORIGIN} in ALLOWED_ORIGINS`);
  }
});

test('the JSON-with-comments reader keeps addresses in strings', () => {
  assert.deepEqual(parseJsonc('{\n  // a note\n  "a": "https://x.example/", /* b */ "b": [1, 2,],\n}'),
    { a: 'https://x.example/', b: [1, 2] });
});
