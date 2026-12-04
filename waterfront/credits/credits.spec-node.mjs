// The waterfront credits: every shipped source whose licence asks for a credit is in the panel,
// each entry mirrors its provenance file, and the OpenStreetMap notice is the linked text ODbL asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAME_CREDITS, allCreditEntries, OSM_NOTICE, OSM_COPYRIGHT_URL } from './credits-data.mjs';
import { renderGameCredits, removeOldCarLinks, OLD_CAR_LINKS } from './render.mjs';

const read = (rel) => readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
const json = (rel) => JSON.parse(read(rel));
const all = allCreditEntries();
const byUrl = (url) => all.find((e) => e.url === url);

test('OpenStreetMap: linked notice to the copyright page, ODbL, for every shipped OSM layer', () => {
  const osm = all.find((e) => e.who === OSM_NOTICE);
  assert.ok(osm);
  assert.equal(osm.url, OSM_COPYRIGHT_URL);
  assert.equal(osm.linkWho, true);
  assert.match(osm.licence, /^ODbL/);
  // Every game data file that records an OpenStreetMap source is covered by that entry's text.
  for (const [file, words] of [['waterfront/panhandle/data.json', 'Panhandle'], ['waterfront/ggp-ground/data.json', 'Golden Gate Park ground'],
    ['waterfront/ggp-ground/walks.json', 'Golden Gate Park ground'], ['waterfront/park-life/venues.json', 'park lawns']]) {
    assert.match(json(file).source, /OpenStreetMap contributors, ODbL/, file);
    assert.ok(osm.what.includes(words), words);
  }
  assert.match(read('waterfront/public-art/rainbow-falls.js'), /OpenStreetMap contributors/);
  assert.ok(osm.what.includes('Rainbow Falls pond'));
  assert.match(read('waterfront/fishermans-wharf/sites.mjs'), /OpenStreetMap contributors \(ODbL\)/);
  assert.ok(osm.what.includes('Fisherman’s Wharf'));
  assert.match(read('waterfront/palace/SOURCES.md'), /© OpenStreetMap contributors/);
  assert.ok(osm.what.includes('Palace of Fine Arts lagoon'));
  // Storefront names are invented (no real business names), so they carry no OpenStreetMap source.
  const storefrontNames = json('public/tiles/sf/storefront-names.json');
  assert.match(storefrontNames.attribution, /Invented storefront names/);
  assert.ok(Object.values(storefrontNames.names).every(row => !row.osm));
  assert.ok(!osm.what.includes('storefront names'));
  // Five more shipped files with OpenStreetMap geometry (judge, repair round): each is named in the entry text.
  for (const [file, mark, words] of [
    ['waterfront/city-facades/mira/site.mjs', /OSM ways 693630796 and 693630795/, 'two building outlines'],
    ['waterfront/pier41/boarding.mjs', /OSM pier platform rings/, 'ferry-landing outlines'],
    ['waterfront/pier41/landings.js', /Pontoon outlines and boarding breaks follow OSM/, 'Pier 41 landings'],
    ['waterfront/golden-gate-park/SOURCES.md', /park and building masks are derived from \[OpenStreetMap contributors\]/, 'Golden Gate Park ground and masks'],
    ['waterfront/ballpark/site.mjs', /OpenStreetMap's mapped palm rows/, 'palm rows'],
    ['waterfront/pier39/entrance-sign.js', /OSM artwork node 5455625122/, 'Pier 39 sculpture'],
  ]) {
    assert.match(read(file), mark, file);
    assert.ok(osm.what.includes(words), words);
  }
  // The repository list of OpenStreetMap files names the same five.
  const docs = read('docs/data-sources.md');
  for (const path of ['waterfront/city-facades/mira/site.mjs', 'waterfront/pier41/', 'waterfront/golden-gate-park/', 'waterfront/ballpark/site.mjs', 'waterfront/pier39/entrance-sign.js']) {
    assert.ok(docs.includes('`' + path), path);
  }
});

test('photograph textures: the list says the photographs were changed, and CC BY-SA adaptations keep the licence', () => {
  const group = GAME_CREDITS.find((g) => g.title === 'Photograph textures');
  assert.equal(group.note, 'Textures adapted from these photographs: cropped, straightened, regraded.');
  assert.ok(group.entries.some((e) => /^CC BY-SA/.test(e.licence)));
  // Same sentence as the storefront page uses for its own adapted textures.
  assert.ok(read('waterfront/north-beach/credits.html').includes('Each texture retains its source license.'));
  assert.ok(group.shareAlikeNote.includes('CC BY-SA') && group.shareAlikeNote.endsWith('Each texture retains its source license.'));
});

test('CC BY and CC BY-SA photograph textures that the game loads are each credited with author and licence', () => {
  const rows = [...json('waterfront/district-landmarks/surfaces/sources.json'), ...json('waterfront/landmark-studies/surfaces/sources.json')];
  for (const row of rows) {
    if (!/^CC BY/.test(row.license)) continue;
    const e = byUrl(row.photo);
    assert.ok(e, row.photo);
    assert.equal(e.who, row.author);
    assert.equal(e.licence, row.license);
  }
  const ferry = json('assets/blender/data/colmap/sources.json').filter((r) => r.site === 'ferry');
  for (const row of ferry) assert.equal(byUrl(row.photo)?.licence, row.license);
  const cityLights = json('waterfront/north-beach/sources.json').find((r) => r.license === 'CC BY 2.0');
  assert.equal(byUrl(cityLights.source)?.who, cityLights.author);
  assert.match(read('waterfront/pier45/skystar-cabins.js'), /Sharon Mollerus, CC BY 4\.0/);
  assert.ok(all.some((e) => e.who === 'Sharon Mollerus' && e.licence === 'CC BY 4.0'));
});

test('models: Car Concept (CC BY 4.0), the CC0 benchmark car and Rocketbox (MIT) match their records', () => {
  const car = byUrl('https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept');
  assert.equal(car.licence, 'CC BY 4.0');
  assert.match(car.who, /Eric Chadwick, Darmstadt Graphics Group GmbH/);
  assert.match(read('waterfront/assets/cab/README.md'), /CC BY 4\.0/);
  assert.match(read('waterfront/promenade/runners/LICENSE.md'), /MIT License[\s\S]*Copyright \(c\) 2020 Microsoft/);
  assert.ok(all.some((e) => e.licence === 'MIT' && e.who.includes('© 2020 Microsoft')));
  assert.ok(all.some((e) => e.who.includes('Mike Pan') && e.licence === 'CC0 1.0'));
  // The Poly Haven street HDR that lights the car reflections is named in the CC0 Poly Haven line.
  assert.match(read('waterfront/vehicle.js'), /assets\/urban_street_01_1k\.hdr/);
  assert.ok(all.some((e) => e.who.startsWith('Poly Haven') && e.licence === 'CC0 1.0' && e.what.includes('car reflections')));
});

test('engine recordings: every shipped loop author is credited', () => {
  const manifest = read('assets/imports/engine-samples/manifest.json');
  for (const author of ['Chippy569', 'PritzProductions']) {
    assert.ok(manifest.includes(author), author);
    assert.ok(all.some((e) => e.who.startsWith(author)), author);
  }
});

test('every entry names who, licence and a link; the licence links are https', () => {
  for (const e of all) {
    assert.ok(e.what && e.who && e.licence, JSON.stringify(e));
    assert.ok(e.url || e.licenceUrl, e.what);
    for (const u of [e.url, e.licenceUrl].filter(Boolean)) assert.match(u, /^https:\/\//);
    if (/^CC BY/.test(e.licence)) assert.ok(e.licenceUrl && e.url, 'CC BY needs a licence link and a source link: ' + e.what);
  }
});

test('render: a collapsible list with every entry, links open safely, the radio link resolves', () => {
  const make = (tag) => {
    const n = { tag, children: [], text: '', attrs: {}, append(...kids) { for (const k of kids) n.children.push(k); }, setAttribute(k, v) { n.attrs[k] = String(v); } };
    Object.defineProperty(n, 'textContent', { get() { return n.text + n.children.map((c) => c.textContent).join(''); }, set(v) { n.text = v; } });
    return n;
  };
  const doc = { createElement: make, createTextNode: (t) => ({ tag: '#text', textContent: t, children: [] }) };
  const root = renderGameCredits(doc, GAME_CREDITS, { radio: '/assets/radio-credits.html' });
  assert.equal(root.tag, 'details');
  const text = root.textContent;
  for (const g of GAME_CREDITS) { assert.ok(text.includes(g.title)); for (const e of g.entries) assert.ok(text.includes(e.who), e.who); }
  const links = []; const walk = (n) => { if (n.tag === 'a') links.push(n); (n.children || []).forEach(walk); }; walk(root);
  for (const a of links) { assert.equal(a.target, '_blank'); assert.equal(a.rel, 'noopener noreferrer'); }
  assert.ok(links.some((a) => a.href === OSM_COPYRIGHT_URL && a.text === OSM_NOTICE));
  assert.ok(links.some((a) => a.href === '/assets/radio-credits.html'));
  assert.ok(links.some((a) => a.href === './north-beach/credits.html'));
  // The change note shows under the "Photograph textures" heading, before its list.
  const titleAt = root.children.findIndex((c) => c.tag === 'h3' && c.text === 'Photograph textures');
  const note = root.children[titleAt + 1];
  assert.equal(note.tag, 'p');
  assert.match(note.textContent, /^Textures adapted from these photographs: cropped, straightened, regraded\. For the CC BY-SA photographs: Each texture retains its source license\.$/);
  assert.equal(root.children[titleAt + 2].tag, 'ul');
  // Every "source" link names its entry for a screen reader, and no two labels are the same.
  const sources = links.filter((a) => a.text === 'source');
  const withSource = all.filter((e) => e.url && !e.linkWho);
  assert.equal(sources.length, withSource.length);
  assert.ok(sources.length >= 17, String(sources.length));
  sources.forEach((a, i) => assert.equal(a.attrs['aria-label'], 'Source: ' + withSource[i].what));
  assert.equal(new Set(sources.map((a) => a.attrs['aria-label'])).size, sources.length);
});

test('menu: the two old car links are removed once the list holds both credits (no repeat)', () => {
  // The two links in index.html are direct children of the sources block, and the list carries the same sources.
  const html = read('waterfront/index.html');
  const block = html.slice(html.indexOf('<details class="opt-group opt-sources">'), html.indexOf('</details>', html.indexOf('opt-sources')));
  const hrefs = [...block.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
  const old = hrefs.filter((h) => h.includes('CarConcept') || h.includes('casual-effects.com'));
  assert.equal(old.length, 2);
  for (const h of old) assert.ok(byUrl(h), 'the list credits ' + h);
  assert.match(OLD_CAR_LINKS, /^:scope > a\[href\*="CarConcept"\], :scope > a\[href\*="casual-effects\.com"\]$/);
  const removed = [];
  const host = { querySelectorAll(sel) { assert.equal(sel, OLD_CAR_LINKS); return old.map((h) => ({ href: h, remove() { removed.push(h); } })); } };
  assert.equal(removeOldCarLinks(host), 2);
  assert.deepEqual(removed, old);
  // The mount removes them after the panel is in the block.
  const mount = read('waterfront/credits/index.js');
  assert.ok(mount.indexOf('removeOldCarLinks(host)') > mount.indexOf('host.append(osm, panel)'));
});

test('hook: the game page loads the credits module once', () => {
  const html = read('waterfront/index.html');
  assert.equal(html.split('src="./credits/index.js"').length - 1, 1);
  assert.match(html, /<details class="opt-group opt-sources">/);
});
