// The launcher's credits against their source, the web game: the slice carries the game's own
// list (waterfront/credits/credits-data.mjs as its renderer lays it out) and the whole text and
// every link of the pages that list points to, and what the app plays is credited there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAME_CREDITS, OSM_NOTICE, OSM_COPYRIGHT_URL } from '../../waterfront/credits/credits-data.mjs';
import { gameCredits, morePages, pageSections, tidy } from '../tools/credits.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { CONTACT_CLIPS } from '../core/drive-core.mjs';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const credits = slice.credits;
const plain = (line) => line.map((run) => run.text).join('');
const squeezed = (text) => text.replace(/\s+/g, '');

test('the slice carries the game\'s credits as they stand now', () => {
  assert.ok(credits, 'the slice has credits: run node visionos/tools/export-slice.mjs');
  assert.deepEqual(credits, gameCredits(), 'stale credits: run node visionos/tools/export-slice.mjs');
  assert.equal(credits.title, 'Credits');
  assert.deepEqual(credits.mapNotice, [{ text: 'Map data ' }, { text: OSM_NOTICE, url: OSM_COPYRIGHT_URL }, { text: ' (ODbL)' }]);
  const lines = credits.sections.flatMap((s) => s.lines);
  console.log(`credits: ${credits.sections.length} sections, ${lines.length} lines, ${lines.flat().filter((r) => r.url).length} links`);
});

test('every entry of the game\'s list is in the slice, worded and linked as the game\'s menu shows it', () => {
  assert.deepEqual(credits.sections.slice(0, GAME_CREDITS.length).map((s) => [s.title, s.level]), GAME_CREDITS.map((g) => [g.title, 1]), 'the game\'s groups, in its order');
  let entries = 0;
  GAME_CREDITS.forEach((group, k) => {
    const lines = [...credits.sections[k].lines];
    const note = [group.note, group.shareAlikeNote].filter(Boolean).join(' ');
    if (note) assert.deepEqual(lines.shift(), [{ text: note }], `${group.title}: its note first`);
    assert.equal(lines.length, group.entries.length, `${group.title}: one line an entry (its links to other pages become sections)`);
    group.entries.forEach((entry, i) => {
      const line = lines[i];
      entries++;
      assert.equal(plain(line), `${entry.what}: ${entry.who} · ${entry.licence}${entry.url && !entry.linkWho ? ' · source' : ''}`, entry.what);
      const links = line.filter((run) => run.url);
      const want = [];
      if (entry.url && entry.linkWho) want.push({ text: entry.who, url: entry.url });
      if (entry.licenceUrl) want.push({ text: entry.licence, url: entry.licenceUrl });
      if (entry.url && !entry.linkWho) want.push({ text: 'source', url: entry.url });
      assert.deepEqual(links, want, `${entry.what}: its links`);
    });
  });
  assert.ok(entries >= 30, `${entries} entries`);
  // the OpenStreetMap entry is the one the licence asks to be a link on the name
  assert.deepEqual(credits.sections[0].lines[0].find((run) => run.url), { text: OSM_NOTICE, url: OSM_COPYRIGHT_URL });
});

test('each page the game\'s list links to is in the slice whole: all its words in order, every link', () => {
  const pages = morePages();
  const more = GAME_CREDITS.flatMap((group) => group.more ?? []);
  assert.ok(more.length >= 2, 'the storefront photographs and the Bay FM music');
  assert.deepEqual([...pages.keys()], more.map((m) => m.href));
  assert.equal(pages.get('radio'), 'waterfront/assets/radio/credits.html');
  assert.equal(pages.get('./north-beach/credits.html'), 'waterfront/north-beach/credits.html');
  let at = GAME_CREDITS.length;
  for (const [, file] of pages) {
    const html = read(file).replace(/<(style|script|title)\b[\s\S]*?<\/\1>/g, '');
    // (read here on its own: tags dropped, the one entity the pages use put back)
    const words = squeezed(html.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&'));
    assert.ok(!/&\w+;/.test(words), `${file}: an entity this check does not read`);
    const hrefs = [...html.matchAll(/<a\b[^>]*\bhref="(https?:[^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
    const sections = [];
    assert.equal(credits.sections[at].level, 1, `${file} opens with its own heading`);
    do sections.push(credits.sections[at++]); while (at < credits.sections.length && credits.sections[at].level === 2);
    assert.deepEqual(sections, pageSections(file));
    assert.equal(squeezed(sections.map((s) => s.title + s.lines.map(plain).join('')).join('')), words, `${file}: every word, in order`);
    assert.deepEqual(sections.flatMap((s) => s.lines.flat()).filter((run) => run.url).map((run) => run.url), hrefs, `${file}: every link, in order`);
    assert.ok(hrefs.length >= 5 && words.length > 800, `${file}: ${hrefs.length} links, ${words.length} letters`);
    assert.equal(sections.length, 1 + (html.match(/<h2\b/g) ?? []).length, `${file}: a section a heading`);
    assert.equal(sections.reduce((n, s) => n + s.lines.length, 0), (html.match(/<(p|li)\b/g) ?? []).length, `${file}: a line a paragraph or list item`);
  }
  assert.equal(at, credits.sections.length, 'and nothing else');
});

test('what the app plays and draws is credited: every Bay FM track, the recordings of a strike, the map', () => {
  const radio = credits.sections.slice(credits.sections.findIndex((s) => s.title === 'Bay FM music credits'));
  const tracks = radio.flatMap((s) => s.lines.map(plain));
  // (every song the game's radio lists, counted in its source: a song with a trim of its own is one too)
  const radioSource = readFileSync(new URL('../../waterfront/radio.js', import.meta.url), 'utf8');
  const listed = radioSource.slice(radioSource.indexOf('const broadcasts = ['), radioSource.indexOf('];', radioSource.indexOf('const broadcasts = [')));
  assert.equal(slice.audio.bayFm.playlist.length, listed.split('\n').filter((line) => line.trim().startsWith("['")).length);
  assert.ok(slice.audio.bayFm.playlist.length >= 20);
  // (the station's own songs are listed by title alone under "Bay FM originals", generated for the game)
  const originals = radio.find((s) => s.title === 'Bay FM originals')?.lines.map(plain) ?? [];
  for (const track of slice.audio.bayFm.playlist) {
    const [title, artist] = track.title.split(' · ');
    if (artist === 'Bay FM') { assert.ok(originals.includes(title), `${track.title} is in the Bay FM originals`); continue; }
    // (the page gives a guest recording its full name: "Foolish Game (Levihica Remix) by Attic Ella featuring snowflake")
    const line = tracks.find((t) => t.startsWith(title + ' by ') || t.startsWith(title + ' ('));
    assert.ok(line, `${track.title} is in the Bay FM credits`);
    assert.ok(line.includes(' by ' + artist.split(' feat. ')[0]), `${track.title}: its artist`);
  }
  const guests = radio.flatMap((s) => s.lines).filter((line) => line.some((run) => run.url === 'https://creativecommons.org/licenses/by/3.0/'));
  assert.equal(guests.length, 2, 'the two CC BY guest recordings keep their licence link');
  assert.ok(guests.every((line) => line[0].url?.startsWith('https://ccmixter.org/files/')), 'and the link to the recording');
  // the hosts' voices are named as machine-generated speech
  assert.ok(tracks.some((t) => t.includes('ElevenLabs') && t.includes('machine-generated speech')));

  const sound = credits.sections.find((s) => s.title === 'Sound').lines.map(plain);
  // (the sound bank's landing, cone and splash are the game's own city sounds, made for it: "curb hits, crashes")
  const families = { kerb: /^Kerb sounds: /, crash: /^Crash sounds: /, underbody: /^Underbody scrape/, city: /^City and car sounds: .*curb hits, crashes/ };
  const own = { landing: 'city', cone: 'city', splash: 'city' };
  for (const clip of CONTACT_CLIPS) {
    const family = own[clip] ?? clip.split('-')[0];
    assert.ok(families[family], `the clip ${clip} belongs to a credited family`);
    assert.ok(sound.some((line) => families[family].test(line)), `${clip}: its recordings are credited`);
  }
  assert.ok(sound.some((line) => line.startsWith('Inline-four engine')), 'the taxi\'s engine recording');
  const map = credits.sections.find((s) => s.title === 'Map data').lines.map(plain);
  for (const who of [OSM_NOTICE, 'DataSF', 'USGS National Map 3D Elevation Program']) assert.ok(map.some((line) => line.includes(who)), who);
});

test('lines are clean text, links are whole addresses, and nothing of the web page\'s own plumbing is left', () => {
  const text = JSON.stringify(credits);
  assert.ok(!text.includes('fogcity-page:') && !/[<>]/.test(text.replaceAll('<summary>', '')), 'no marker, no tags');
  for (const section of credits.sections) {
    assert.ok(section.title.trim() === section.title && section.title, 'a title');
    assert.ok(section.level === 1 || section.level === 2);
    for (const line of section.lines) {
      const whole = plain(line);
      assert.ok(whole && whole === whole.trim() && !/\s{2,}|[\n\t]/.test(whole), `clean: "${whole.slice(0, 80)}"`);
      for (const [i, run] of line.entries()) {
        assert.ok(run.text !== '', 'no empty run');
        assert.deepEqual(Object.keys(run), run.url ? ['text', 'url'] : ['text']);
        if (run.url) {
          const url = new URL(run.url);
          assert.ok(['https:', 'http:'].includes(url.protocol) && url.hostname.includes('.'), run.url);
          assert.ok(!/\s/.test(run.url), run.url);
          assert.ok(run.text.trim(), 'a link has words');
        }
        if (i > 0) assert.notEqual(run.url, line[i - 1].url, 'neighbouring runs differ');
      }
    }
  }
  // a link that only works on the web site (the names database beside the storefront page) stays as words
  const storefront = credits.sections.find((s) => s.title === 'Storefront sources');
  assert.ok(plain(storefront.lines[0]).includes('The matched names database is available under ODbL.'));
  assert.ok(!text.includes('../city-assets'));
});

test('the page reader keeps every word or says what it cannot read', () => {
  assert.deepEqual(tidy([{ text: ' a  ' }, { text: ' b', url: 'https://x.example/' }, { text: 'c ', url: 'https://x.example/' }, { text: '  d\n' }]),
    [{ text: 'a ' }, { text: 'b' + 'c ', url: 'https://x.example/' }, { text: 'd' }]);
  const page = '<!doctype html><html><head><title>t</title><style>p{}</style></head><body><main><h1>Top &amp; tail</h1>\n<p>One <a href="https://a.example/x?y=1&amp;z=2">link</a>,\n <a href="../near.html">near</a> <small>&#8217;quoted&#x2019;</small>\n<ul><li>first<li>second <em>item</em></li></ul><h2>Next</h2><p>last</p><p>two<br>lines</p></main></body></html>';
  assert.deepEqual(pageSections('page.html', page), [
    { title: 'Top & tail', level: 1, lines: [
      [{ text: 'One ' }, { text: 'link', url: 'https://a.example/x?y=1&z=2' }, { text: ', near ’quoted’' }],
      [{ text: 'first' }], [{ text: 'second item' }]] },
    { title: 'Next', level: 2, lines: [[{ text: 'last' }], [{ text: 'two lines' }]] },
  ]);
  assert.throws(() => pageSections('page.html', '<h1>t</h1><table><tr><td>lost</td></tr></table>'), /the tag <table> is not one this exporter reads/);
  assert.throws(() => pageSections('page.html', '<h1>t</h1><ul>loose words</ul>'), /text outside a heading, paragraph or list item/);
  assert.throws(() => pageSections('page.html', '<h1>t</h1><p>&bogus;</p>'), /the entity &bogus; is not one this exporter reads/);
  assert.throws(() => pageSections('page.html', '<p>no heading</p>'), /text before the page's first heading/);
  assert.throws(() => pageSections('page.html', '<h2>low</h2><p>x</p>'), /a credits page opens with its heading/);
});
