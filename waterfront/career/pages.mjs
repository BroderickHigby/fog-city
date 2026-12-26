// The pages of the Career panel (waterfront/career/panel.js): the career's own page first, then the pages
// the other modules offer (__fogLoops.sections()), in their order. Pure: no DOM.
//
// A page is { id, title, order?, module?, badge?(), main?, render(host) }. The list is asked for again each time the
// panel opens (the other modules attach after the career), from a source that may give anything, or throw:
// a page that is not sound is left out, and the panel is never without its own page.
// The career's own page shows the others as tiles (tilesOf): the ones that have something of the player's, and those
// with `main`, in sight; the rest folded ("12 more to try"). So a new player sees two tiles, not twenty.
import { count, says } from '../loops/ui.js';

/** The id of the career's own page: no other page may take it. */
export const OWN_ID = 'career';
const TITLE_MOST = 24, BADGE_MOST = 12, TILE_MOST = 15;

/** What a page source gave, as a list. A source that throws, or gives no list, gives none. */
export function askPages(source) {
  try {
    const got = typeof source === 'function' ? source() : source;
    return Array.isArray(got) ? got : [];
  } catch { return []; }
}

const named = (id) => id.charAt(0).toUpperCase() + id.slice(1).replace(/[-_]+/g, ' ');

/** The panel's pages: `own` first, then the sound pages of `others` by their order. No id twice. */
export function pageList(own, others = []) {
  const ids = new Set([own.id]), rest = [];
  for (const p of Array.isArray(others) ? others : []) {
    if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 40 || typeof p.render !== 'function' || ids.has(p.id)) continue;
    ids.add(p.id);
    rest.push({ ...p, title: typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, TITLE_MOST) : named(p.id), order: Number.isFinite(p.order) ? p.order : 50 });
  }
  // (the sort is stable: pages with the same order stay as the source gave them)
  rest.sort((a, b) => a.order - b.order);
  return [own, ...rest];
}

/**
 * The page to show, as an index: the one asked for (by its id, or the first page of the module of that name),
 * else the one shown before, else the first.
 */
export function pickPage(pages, wanted = null, current = null) {
  let i = -1;
  if (typeof wanted === 'string' && wanted) {
    i = pages.findIndex((p) => p.id === wanted);
    if (i < 0) i = pages.findIndex((p) => p.module === wanted);
  }
  if (i < 0 && current) i = pages.findIndex((p) => p.id === current);
  return Math.max(0, i);
}

/** One page on (1) or back (-1), round the ends. */
export const stepPage = (pages, index, dir) => (pages.length ? (((index + dir) % pages.length) + pages.length) % pages.length : 0);

/** A module's row ({ value, of? }) as a short text: "230 of 2,438", "$670". */
export function rowText(row) {
  const n = (v) => (Number.isFinite(v) ? count(v) : String(v ?? ''));
  return n(row.value) + (Number.isFinite(row.of) ? ' of ' + n(row.of) : '');
}

/** A page as a tile: { id, title, text, main }. The text is its badge, else the first of its module's `rows` that says something, else null. */
export function tileOf(page, rows = []) {
  const badge = badgeOf(page);
  const row = badge && says(badge) ? null : (Array.isArray(rows) ? rows : []).find((r) => r && r.module === page.module && says(r.value));
  const text = badge && says(badge) ? badge : row ? rowText(row) : null;
  return { id: page.id, title: page.title, text: text && text.length <= TILE_MOST ? text : null, main: Boolean(page.main) || Boolean(text) };
}

/** The tiles of the career's own page: { used, more }: the pages with something of the player's (and the main ones), and the others. */
export function tilesOf(pages, rows = []) {
  const all = pages.filter((p) => p.id !== OWN_ID).map((p) => tileOf(p, rows));
  return { used: all.filter((t) => t.main), more: all.filter((t) => !t.main) };
}

/**
 * Where a gamepad's focus goes from box `at` in the direction `dir` ('up' | 'down' | 'left' | 'right'): an index, or
 * -1 when nothing is there. Sideways it stays in its row; up and down it takes the nearest, straight over sideways.
 */
export function stepBox(boxes, at, dir) {
  const from = boxes[at];
  if (!from) return -1;
  const flat = dir === 'left' || dir === 'right', way = dir === 'right' || dir === 'down' ? 1 : -1;
  const gap = (a0, a1, b0, b1) => Math.max(0, Math.max(a0, b0) - Math.min(a1, b1));
  let best = -1, least = Infinity;
  boxes.forEach((b, i) => {
    if (i === at) return;
    const along = (flat ? b.left + b.right - from.left - from.right : b.top + b.bottom - from.top - from.bottom) / 2 * way;
    const across = flat ? gap(b.top, b.bottom, from.top, from.bottom) : gap(b.left, b.right, from.left, from.right);
    if (along <= 2 || (flat && across > 0)) return;
    const cost = along + across * 2;
    if (cost < least) { least = cost; best = i; }
  });
  return best;
}

/** A page's badge as a short text, or null. A badge that throws shows nothing. */
export function badgeOf(page) {
  try {
    const b = page?.badge?.();
    const text = typeof b === 'string' ? b.trim() : Number.isFinite(b) ? String(b) : '';
    return text ? text.slice(0, BADGE_MOST) : null;
  } catch { return null; }
}
