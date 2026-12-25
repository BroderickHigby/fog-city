// The search check on the pages' source, so a change that takes the game off Google fails before a build does. The
// release runs the same check on the built site and on fogcity.fun (scripts/qa/waterfront/search-check.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { searchFaults, words } from './check.mjs';
import { robotsText, sitemapText } from './pages.mjs';

const root = new URL('../', import.meta.url);
const read = file => {
  if (file === 'robots.txt') return Buffer.from(robotsText());
  if (file === 'sitemap.xml') return Buffer.from(sitemapText());
  if (['icon.png', 'share.png'].includes(file)) return fs.readFileSync(new URL('search/' + file, root));
  if (file === 'race/') return Buffer.from('<meta name="robots" content="noindex" />'); // (as waterfront/build.mjs writes it)
  return fs.readFileSync(new URL(file + 'index.html', root));
};
/** The site with some files changed: {path: text => text, or null for a missing file}. */
const site = (changes = {}) => async file => {
  if (changes[file] === null) return { status: 404, headers: {} };
  const bytes = read(file);
  return { status: 200, headers: {}, bytes: changes[file] ? Buffer.from(changes[file](bytes.toString())) : bytes };
};

test('the pages say that this is a San Francisco driving game to play in the browser', async () => {
  assert.deepEqual(await searchFaults(site()), []);
});

test('the check fails when a page would drop out of Google or a test page would come in', async () => {
  const fails = async (changes, fault) => {
    const faults = await searchFaults(site(changes));
    assert(faults.some(it => fault.test(it)), `${fault} is not in: ${faults.join(' | ')}`);
  };
  await fails({ '': html => html.replace('<head>', '<head><meta name="robots" content="noindex">') }, /home page: noindex/);
  await fails({ 'race/': html => html.replace('noindex', 'all') }, /race\/: a test page without noindex/);
  await fails({ 'robots.txt': () => 'User-agent: *\nDisallow: /\n' }, /keeps search engines from \//);
  await fails({ 'sitemap.xml': text => text.replace('</urlset>', '<url><loc>https://fogcity.fun/race/</loc></url></urlset>') }, /sitemap\.xml lists/);
  await fails({ '': html => html.replace('"price": 0,', '"price": 0, "aggregateRating": 5,') }, /game data: .*does not parse|claims ratings/);
  await fails({ 'share.png': null }, /shared picture: status 404/);
});

test("rules for other robots, such as Cloudflare's for AI crawlers, are no fault", async () => {
  const cloudflare = text => '# note\nUser-agent: *\nContent-Signal: search=yes\nAllow: /\n\nUser-agent: SomeAiBot\nDisallow: /\n\n' + text;
  assert.deepEqual(await searchFaults(site({ 'robots.txt': cloudflare })), []);
});

test('words() reads a page as a visitor does', () => {
  assert.equal(words('<p>Fog &amp; <b>city</b></p><script>no()</script>'), 'Fog & city');
});
