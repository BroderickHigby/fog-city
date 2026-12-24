// Pass or fail: can a search engine find Fog City, and does it read there that this is a game to play in the browser?
// `open(path)` gives {status, headers, bytes} of a file of the site; '' is the home page. Returns the list of faults.
import { PAGES, SITE, TEST_PAGES } from './pages.mjs';

const unescape = text => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];
const attribute = (tag, name) => {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag ?? '');
  return found ? unescape(found[1] ?? found[2]) : null;
};
const meta = (html, name) => attribute(tags(html, 'meta').find(tag => [attribute(tag, 'name'), attribute(tag, 'property')].includes(name)), 'content');
const link = (html, rel) => attribute(tags(html, 'link').find(tag => attribute(tag, 'rel') === rel), 'href');
const title = html => unescape(/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim();
/** The words of a piece of HTML, without scripts and styles. */
export const words = html => unescape(html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const noindex = (html, headers) => /noindex/i.test(meta(html, 'robots') ?? '') || /noindex/i.test(headers?.['x-robots-tag'] ?? '');

/** Width and height of a JPEG or PNG. */
export function pictureSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) === 0x89504e47) return [view.getUint32(16), view.getUint32(20)];
  if (view.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 < bytes.length;) {
    const mark = view.getUint16(at);
    if (mark >= 0xffc0 && mark <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(mark)) return [view.getUint16(at + 7), view.getUint16(at + 5)];
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

export async function searchFaults(open) {
  const faults = [], expect = (ok, text) => { if (!ok) faults.push(text); return ok; };
  const page = async path => { const file = await open(path); return { ...file, html: file.status === 200 ? new TextDecoder().decode(file.bytes) : '' }; };

  // Each page that may be listed: one address, its own title and description, no noindex.
  const seen = new Map(), html = {};
  for (const path of PAGES) {
    const file = await page(path), name = path || 'the home page';
    if (!expect(file.status === 200, `${name}: status ${file.status}`)) continue;
    html[path] = file.html;
    const heading = title(file.html), description = meta(file.html, 'description') ?? '';
    expect(!noindex(file.html, file.headers), `${name}: noindex keeps it out of Google`);
    expect(link(file.html, 'canonical') === SITE + path, `${name}: the canonical address is ${link(file.html, 'canonical')}`);
    expect(/fog city/i.test(heading) && heading.length <= 65, `${name}: title "${heading}"`);
    expect(description.length >= 50 && description.length <= 165, `${name}: description of ${description.length} characters`);
    for (const text of [heading, description]) {
      expect(!text || !seen.has(text), `${name}: the same title or description as ${seen.get(text)}`);
      seen.set(text, name);
    }
  }

  const home = html[''];
  if (home) {
    for (const [what, text] of [['title', title(home)], ['description', meta(home, 'description') ?? '']]) {
      expect(/san francisco/i.test(text) && /driving game/i.test(text) && /browser/i.test(text), `home ${what}: does not say San Francisco, driving game and browser`);
    }
    // Words on the page itself, for a visitor who has the menu and for one without scripts.
    const plain = [...home.matchAll(/<noscript>([\s\S]*?)<\/noscript>/gi)].map(found => words(found[1])).join(' ');
    expect(/driving game/i.test(plain) && plain.split(' ').length >= 60, 'home: no description for a visitor without scripts');
    const menu = words(/<section id="intro"[\s\S]*?<\/section>/i.exec(home)?.[0] ?? '');
    expect(/san francisco/i.test(menu) && /driving game/i.test(menu), 'home: the menu does not say what this is');
    expect(/href="\.\/about\/"/.test(home), 'home: no link to the page about the game');

    // The picture of a shared link.
    const share = meta(home, 'og:image') ?? '';
    for (const name of ['og:title', 'og:description', 'og:image:alt', 'og:site_name']) expect(meta(home, name), `home: no ${name}`);
    expect(meta(home, 'og:url') === SITE, 'home: og:url is not the home page');
    expect(meta(home, 'twitter:card') === 'summary_large_image', 'home: no large picture card');
    if (expect(share.startsWith(SITE), `home: the shared picture is "${share}"`)) {
      const file = await open(share.slice(SITE.length));
      if (expect(file.status === 200, `shared picture: status ${file.status}`)) {
        const size = pictureSize(file.bytes);
        expect(size?.[0] === 1200 && size[1] === 630, `shared picture: ${size}, not 1200 x 630`);
        expect(file.bytes.length < 600_000, `shared picture: ${file.bytes.length} bytes`); // (some apps drop a larger one)
      }
    }

    // Google shows a site icon only from a real file, in a multiple of 48 pixels.
    const icon = tags(home, 'link').find(tag => attribute(tag, 'rel') === 'icon' && /\.png$/.test(attribute(tag, 'href') ?? ''));
    if (expect(icon, 'home: no site icon in a file')) {
      const file = await open(attribute(icon, 'href').replace(/^\.\//, ''));
      const size = file.status === 200 ? pictureSize(file.bytes) : null;
      expect(size && size[0] === size[1] && size[0] % 48 === 0, `site icon: status ${file.status}, size ${size}`);
    }

    // The facts for search engines: a free game in the browser. Nothing we cannot show: no ratings, no player counts.
    let nodes = [];
    try {
      const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i.exec(home)?.[1] ?? 'null');
      nodes = data?.['@graph'] ?? [];
      const game = nodes.find(node => [node['@type']].flat().includes('VideoGame'));
      if (expect(game, 'home: no structured data for a video game')) {
        expect([game['@type']].flat().includes('WebApplication'), 'game data: not a web application (Google shows no result for VideoGame alone)');
        expect(game.applicationCategory === 'GameApplication', 'game data: no game category');
        expect(String(game.offers?.price) === '0', 'game data: does not say that it is free');
        expect(game.url === SITE && game.image === share && [game.gamePlatform].flat().includes('Web browser'), 'game data: address, picture or platform');
        expect(!/aggregateRating|"review"|interactionStatistic/.test(JSON.stringify(data)), 'game data: claims ratings, reviews or player counts');
        expect(!/"Person"|@[\w-]+\.\w/.test(JSON.stringify(data).replace(/"@\w+"/g, '')), 'game data: names a person or an email address');
      }
      expect(nodes.some(node => node['@type'] === 'WebSite' && node.name === 'Fog City' && node.url === SITE), 'home: no site name');
    } catch (error) { faults.push('home: the structured data does not parse: ' + error.message); }
  }

  const about = html['about/'];
  if (about) {
    const text = words(/<main>([\s\S]*?)<\/main>/i.exec(about)?.[1] ?? '');
    expect(text.split(' ').length >= 200, 'about: fewer than 200 words');
    for (const phrase of ['San Francisco', 'driving game', 'browser', 'free', 'Golden Gate Bridge', 'Ferry Building']) expect(text.toLowerCase().includes(phrase.toLowerCase()), `about: does not say "${phrase}"`);
    expect(/href="\.\.\/"/.test(about), 'about: no link to play the game');
  }

  const robots = await page('robots.txt');
  if (expect(robots.status === 200, `robots.txt: status ${robots.status}`)) {
    // (only the rules for every robot, or for Google: Cloudflare may add rules for AI crawlers above ours)
    let ours = false, header = false;
    for (const line of robots.html.split('\n').map(it => it.replace(/#.*/, '').trim()).filter(Boolean)) {
      const [key, ...rest] = line.split(':'), value = rest.join(':').trim();
      if (/^user-agent$/i.test(key)) { ours = (header && ours) || /^(\*|googlebot)$/i.test(value); header = true; continue; }
      header = false;
      expect(!(ours && /^disallow$/i.test(key) && value), `robots.txt keeps search engines from ${value}`);
    }
    expect(robots.html.includes(`Sitemap: ${SITE}sitemap.xml`), 'robots.txt: no sitemap');
  }
  const map = await page('sitemap.xml');
  if (expect(map.status === 200, `sitemap.xml: status ${map.status}`)) {
    const listed = [...map.html.matchAll(/<loc>([^<]*)<\/loc>/g)].map(found => found[1]);
    expect(listed.join() === PAGES.map(it => SITE + it).join(), `sitemap.xml lists ${listed.join(', ')}`);
  }

  for (const path of TEST_PAGES) {
    const file = await page(path);
    if (file.status === 200) expect(noindex(file.html, file.headers), `${path}: a test page without noindex`);
  }
  return faults;
}
