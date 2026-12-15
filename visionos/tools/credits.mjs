// The game's credits for the visionOS app, read from the game itself: the list its menu shows
// (waterfront/credits/credits-data.mjs, built by the game's own renderer, render.mjs, on a plain
// stand-in for the browser's document) and the pages that list links to (the Bay FM music page
// and the storefront photograph page), read as their text and links. Nothing is written by hand:
// export-slice.mjs puts the result in the slice, so `export-slice.mjs --check` fails when the
// game's credits change. visionos/tests/credits.spec-node.mjs holds it to the game's files.
//
// A line is a list of runs: { text } or { text, url }. A section is { title, level, lines }
// (level 1: one of the game's groups or a linked page's own heading; 2: a heading within a page).
import { readFileSync, existsSync } from 'node:fs';
import { GAME_CREDITS } from '../../waterfront/credits/credits-data.mjs';
import { renderGameCredits } from '../../waterfront/credits/render.mjs';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
/** How a "more" link is marked while the game's renderer builds the list (never a real address). */
const PAGE = 'fogcity-page:';
/** Only links that stand on their own off the web site are kept as links. */
const absolute = (href) => /^https?:\/\//.test(href ?? '');

/** A stand-in for the browser's document: render.mjs only makes elements and text and appends them. */
function plainDocument() {
  const element = (tag) => ({ tag, children: [], attributes: {}, append(...kids) { this.children.push(...kids); }, setAttribute(k, v) { this.attributes[k] = v; } });
  return { createElement: element, createTextNode: (text) => ({ text }) };
}

/** Runs as one line: neighbours with the same link joined, one space where two met, no blank ends. */
export function tidy(runs) {
  const out = [];
  for (const run of runs) {
    const text = run.text.replace(/\s+/g, ' ');
    const last = out.at(-1);
    if (last && last.url === run.url) last.text += text;
    else out.push(run.url ? { text, url: run.url } : { text });
  }
  for (let i = 0; i < out.length; i++) {
    out[i].text = out[i].text.replace(/ {2,}/g, ' ');
    if (i > 0 && out[i - 1].text.endsWith(' ')) out[i].text = out[i].text.replace(/^ /, '');
  }
  if (out.length) { out[0].text = out[0].text.replace(/^ /, ''); out.at(-1).text = out.at(-1).text.replace(/ $/, ''); }
  return out.filter((run) => run.text !== '');
}

/**
 * The page each "more" link of the game's list opens, as a file of the repository. A relative
 * link is a page beside waterfront/index.html; a key (such as "radio") is the page
 * waterfront/credits/index.js imports and hands the renderer under that key.
 */
export function morePages() {
  const index = read('waterfront/credits/index.js');
  const handed = /renderGameCredits\(doc, GAME_CREDITS, \{([^}]*)\}\)/.exec(index)?.[1];
  if (handed == null) throw Error('waterfront/credits/index.js no longer hands renderGameCredits its links as { key: page }: update visionos/tools/credits.mjs');
  const keys = new Map();
  for (const pair of handed.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [key, name] = pair.split(':').map((s) => s.trim());
    const from = new RegExp(`^import ${name} from '([^'?]+)\\?url&no-inline';$`, 'm').exec(index)?.[1];
    if (!from) throw Error(`waterfront/credits/index.js: no page import for the credits link "${key}"`);
    keys.set(key, new URL(from, new URL('waterfront/credits/', root)).pathname.slice(root.pathname.length));
  }
  const pages = new Map();
  for (const more of GAME_CREDITS.flatMap((group) => group.more ?? [])) {
    const file = keys.get(more.href) ?? (/^\.\/[\w./-]+\.html$/.test(more.href) ? 'waterfront/' + more.href.slice(2) : null);
    if (!file || !existsSync(new URL(file, root))) throw Error(`the credits link "${more.label}" (${more.href}) opens no page this exporter can find`);
    pages.set(more.href, file);
  }
  return pages;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text, file) => text.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (whole, name) => {
  if (name[0] === '#') return String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
  if (!(name in ENTITIES)) throw Error(`${file}: the entity ${whole} is not one this exporter reads`);
  return ENTITIES[name];
});

const HEADINGS = { h1: 1, h2: 2 };
const LINES = new Set(['p', 'li']);
const INLINE = new Set(['a', 'small', 'em', 'strong', 'b', 'i', 'span', 'code', 'br']);
const FRAME = new Set(['!doctype', 'html', 'head', 'meta', 'body', 'main', 'ul', 'ol']);

/** A credits page of the web game (plain HTML: headings, paragraphs, lists, links) as sections. */
export function pageSections(file, source = read(file)) {
  const html = source.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|title)\b[\s\S]*?<\/\1>/gi, '');
  const sections = [];
  let block = null, href = null;
  const close = () => {
    if (!block) return;
    const runs = tidy(block.runs);
    if (block.tag in HEADINGS) sections.push({ title: runs.map((r) => r.text).join(''), level: HEADINGS[block.tag], lines: [] });
    else if (runs.length) {
      if (!sections.length) throw Error(`${file}: text before the page's first heading`);
      sections.at(-1).lines.push(runs);
    }
    block = null;
  };
  for (const [, closing, name, attributes, text] of html.matchAll(/<(\/?)([a-zA-Z0-9!]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g)) {
    if (text != null) {
      if (block) block.runs.push(href ? { text: decode(text, file), url: href } : { text: decode(text, file) });
      else if (text.trim()) throw Error(`${file}: text outside a heading, paragraph or list item: "${text.trim().slice(0, 60)}"`);
      continue;
    }
    const tag = name.toLowerCase();
    if (tag in HEADINGS || LINES.has(tag)) {
      close();
      if (!closing) block = { tag, runs: [] };
    } else if (tag === 'a') {
      const to = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attributes);
      href = closing ? null : (absolute(decode(to?.[1] ?? to?.[2] ?? '', file)) ? decode(to[1] ?? to[2], file) : null);
    } else if (tag === 'br') {
      if (block) block.runs.push(href ? { text: ' ', url: href } : { text: ' ' });
    } else if (FRAME.has(tag)) {
      close();
    } else if (!INLINE.has(tag)) {
      throw Error(`${file}: the tag <${tag}> is not one this exporter reads`);
    }
  }
  close();
  if (!sections.length || sections[0].level !== 1) throw Error(`${file}: a credits page opens with its heading`);
  return sections;
}

/** The game's credits: the menu's list, then each page the list links to. */
export function gameCredits() {
  const pages = morePages();
  const list = renderGameCredits(plainDocument(), GAME_CREDITS, Object.fromEntries([...pages].map(([href, file]) => [href, PAGE + file])));
  const sections = [], linked = [];
  let title = null;
  for (const el of list.children) {
    if (el.tag === 'summary') title = el.textContent;
    else if (el.tag === 'h3') sections.push({ title: el.textContent, level: 1, lines: [] });
    else if (el.tag === 'p') sections.at(-1).lines.push(tidy([{ text: el.textContent }]));
    else if (el.tag === 'ul') {
      for (const item of el.children) {
        const only = item.children.length === 1 ? item.children[0] : null;
        if (only?.tag === 'a' && String(only.href).startsWith(PAGE)) { linked.push(only.href.slice(PAGE.length)); continue; }
        sections.at(-1).lines.push(tidy(item.children.map((kid) => {
          if ('text' in kid) return { text: kid.text };
          if (kid.tag !== 'a') throw Error(`the game's credits list holds a <${kid.tag}> this exporter does not read`);
          return absolute(kid.href) ? { text: kid.textContent, url: kid.href } : { text: kid.textContent };
        })));
      }
    } else if (el.tag !== 'style') throw Error(`the game's credits list holds a <${el.tag}> this exporter does not read`);
  }
  if (!title) throw Error("the game's credits list has no title");
  for (const file of linked) sections.push(...pageSections(file));
  // waterfront/credits/index.js mountGameCredits: the notice the menu always shows,
  // "Map data <a>© OpenStreetMap contributors</a> (ODbL)", from the list's first entry.
  const osm = GAME_CREDITS[0].entries[0];
  const mapNotice = tidy([{ text: 'Map data ' }, { text: osm.who, url: osm.url }, { text: ' (ODbL)' }]);
  return { title, mapNotice, sections };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const credits = gameCredits();
  const plain = (line) => line.map((run) => (run.url ? `[${run.text}]` : run.text)).join('');
  console.log(credits.title, '|', plain(credits.mapNotice));
  for (const section of credits.sections) {
    console.log(`\n${'#'.repeat(section.level)} ${section.title}`);
    for (const line of section.lines) console.log('  ' + plain(line));
  }
  const lines = credits.sections.flatMap((s) => s.lines);
  console.log(`\n${credits.sections.length} sections, ${lines.length} lines, ${lines.flat().filter((r) => r.url).length} links, ${JSON.stringify(credits).length} bytes`);
}
