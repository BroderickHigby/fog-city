// The pages of the Career panel (waterfront/career/panel.js): the career's own page first, then the pages
// the other modules offer (__fogLoops.sections()), in their order. Pure: no DOM.
//
// A page is { id, title, order?, module?, badge?(), render(host) }. The list is asked for again each time the
// panel opens (the other modules attach after the career), from a source that may give anything, or throw:
// a page that is not sound is left out, and the panel is never without its own page.

/** The id of the career's own page: no other page may take it. */
export const OWN_ID = 'career';
const TITLE_MOST = 24, BADGE_MOST = 12;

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

/** A page's badge as a short text, or null. A badge that throws shows nothing. */
export function badgeOf(page) {
  try {
    const b = page?.badge?.();
    const text = typeof b === 'string' ? b.trim() : Number.isFinite(b) ? String(b) : '';
    return text ? text.slice(0, BADGE_MOST) : null;
  } catch { return null; }
}
