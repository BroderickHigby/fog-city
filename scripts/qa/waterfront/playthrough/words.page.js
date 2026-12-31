// What the screen tells a player while a robot plays: each text that comes and goes, with the game's time. Runs in the page with `pt`
// in reach (session.mjs addonScript). It only looks. The test's own meter and the names on the map are left out, and so are the buttons in
// the row at the bottom (control-hints/bar.js): the owner asked for all of them there (2026-12-30). The gun's own line in that row counts.
// pt.words(): [{ at (s of game), gone (s, null while it stands), where (the widget), text (first form), count (words) }]
// pt.wordsNow(): what stands on the screen in this moment, [{ where, text, count }]
{
  const seen = [], open = new Map();
  const LEAVE = '#perf, .perf, #frame-meter, #minimap, canvas, script, style, noscript, option, #intro, #control-bar .cb-chip, [aria-hidden="true"]';
  const clean = (text) => text.replace(/\s+/g, ' ').trim();
  // (a counter that runs is one text, not a new one each second)
  const same = (where, text) => where + '|' + text.replace(/[\d.,:]+/g, '#');
  const widget = (el) => {
    for (let up = el; up && up !== document.body; up = up.parentElement) {
      const position = getComputedStyle(up).position;
      if (up.id && (position === 'absolute' || position === 'fixed')) return up;
    }
    return el.closest('[id]') ?? el;
  };
  const countOf = (text) => text.split(/[^A-Za-z']+/).filter((word) => word.length > 1).length;
  /** The texts that stand on the screen now, by the widget they belong to: Map(widget, text). */
  const texts = () => {
    const parts = new Map();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const el = node.parentElement, text = clean(node.nodeValue ?? '');
      if (!el || !/[A-Za-z]{2}/.test(text) || el.closest(LEAVE)) continue;
      if (!el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) continue;
      if (+getComputedStyle(el).opacity < .3) continue;
      const w = widget(el);
      parts.set(w, (parts.has(w) ? parts.get(w) + ' · ' : '') + text);
    }
    return parts;
  };
  const nameOf = (w) => w.id || w.className?.toString().split(' ')[0] || w.tagName;
  const look = () => {
    const i = window.__waterfront?.info?.();
    if (!i || i.mode === 'intro') return;
    const t = +(i.simTick / 60).toFixed(1), now = new Set();
    for (const [w, text] of texts()) {
      const where = nameOf(w), key = same(where, text);
      now.add(key);
      if (!open.has(key)) { const line = { at: t, gone: null, where, text: text.slice(0, 240), count: countOf(text) }; open.set(key, line); seen.push(line); }
    }
    for (const [key, line] of open) if (!now.has(key)) { line.gone = t; open.delete(key); }
  };
  setInterval(() => { try { look(); } catch (error) { pt.wordsError = String(error?.stack ?? error).slice(0, 300); } }, 500);
  pt.words = () => ({ lines: seen, error: pt.wordsError ?? null });
  pt.wordsNow = () => [...texts()].map(([w, text]) => ({ where: nameOf(w), text: text.slice(0, 160), count: countOf(text) }));
}
