// What the screen shows, as a player sees it: which boxes are drawn, and which words another panel lies on.
// session.mjs puts it in every page between bot-core.mjs and page.js, in their closure. It looks at the page only,
// and leaves it as it was.
const screenWatch = (() => {
  // (a window smaller than any phone's is a bot's own, to save memory: no player sees how its panels crowd)
  const PHONE = 2e5;
  // (no panels: the shade at the picture's edges, the flash of a boost bottle, the frame rate line of the test page)
  const SHADE = new Set(['vignette', 'race-nos-flash', 'perf']);
  // (layers of the screen, not panels: a panel in one of them is named by its own id or class)
  const LAYERS = new Set(['hud', 'touch', 'app', 'intro']);
  // (a window over the game that the player opened, or a card that ends a race or a shift: it covers the driving screen as it should)
  const WINDOWS = 'dialog, [role="dialog"], [aria-modal="true"], .sticky-card';
  const clear = (color) => color === 'transparent' || /[,/]\s*0(\.0+)?\)$/.test(color);
  const textOf = (n) => [...n.childNodes].filter((c) => c.nodeType === 3 && c.data.trim());
  const lineOf = (n) => n.textContent.replace(/\s+/g, ' ').trim().slice(0, 60);
  function opacityOf(n) { let o = 1; for (let e = n; e && e !== document.body; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; }
  /** The box of the element's own words, or null. */
  function wordsBox(n) {
    const words = n.ownerSVGElement ? [] : textOf(n);
    if (!words.length) return null;
    const range = document.createRange();
    range.setStartBefore(words[0]); range.setEndAfter(words.at(-1));
    return range.getBoundingClientRect();
  }
  /** What the element draws itself: its whole box (a panel with a color, a picture), the box of its own words, or nothing. */
  function drawn(n) {
    if (n.ownerSVGElement) return null;
    const style = getComputedStyle(n);
    if (/^(CANVAS|IMG|VIDEO|svg)$/.test(n.tagName) || !clear(style.backgroundColor) || style.backgroundImage !== 'none') return n.getBoundingClientRect();
    return wordsBox(n);
  }
  /** The panel a player would name: the nearest id that is not a whole layer of the screen. */
  function nameOf(n) {
    for (let e = n; e && e !== document.body; e = e.parentElement) if (e.id && !LAYERS.has(e.id)) return e.id;
    return n.tagName.toLowerCase() + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\s+/).join('.') : '');
  }
  // (the touch buttons have no ids: "Drift" and "Boost" are two panels, not one that is covered twice a second)
  function panelOf(n) {
    const name = nameOf(n), button = /^button\b/.test(name) && n.closest('button');
    return button ? `${name} ${lineOf(button)}`.trim() : name;
  }
  /** Is `n` on the screen: a size, not hidden, not a full-screen effect, not the game's own picture? */
  function shows(n) {
    const r = n.getBoundingClientRect();
    if (!r.width || !r.height || SHADE.has(n.id) || (n.tagName === 'CANVAS' && r.width > innerWidth * .9 && r.height > innerHeight * .9)) return false;
    return n.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }

  /** A canvas that lies over a panel and draws nothing at this point of the window (the arrows over the small map): the words below show. */
  function seeThrough(n, x, y) {
    if (n.tagName !== 'CANVAS') return false;
    const r = n.getBoundingClientRect();
    try { return n.getContext('2d').getImageData(Math.floor((x - r.left) / r.width * n.width), Math.floor((y - r.top) / r.height * n.height), 1, 1).data[3] < 100; } catch { return false; } // (a canvas of another kind cannot be read)
  }

  const apart = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) < 4 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < 3;
  const inside = (x, y, r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  // (one control is one panel: the knob of a thumb stick moves over the stick's own "Gas" and "Brake")
  const control = (n) => n.closest('label, button');
  const related = (a, b) => a.contains(b) || b.contains(a) || (control(a) !== null && control(a) === control(b));
  /**
   * The words that another panel lies on now: [{ what (the panel of the words), by (the panel on them), share (of the
   * words, 0 to 1), text, byText }]. The boxes tell which words can be covered. The page then says what is on top at
   * points across those words: for that moment every element takes the pointer, because the page's answer leaves out
   * the ones that let it through, and the driving screen does. A window that no player has gives no answer.
   */
  function covered() {
    if (innerWidth * innerHeight < PHONE) return [];
    const all = [];
    for (const n of document.body.querySelectorAll('*')) {
      if (/^(SCRIPT|STYLE)$/.test(n.tagName) || !shows(n)) continue;
      const box = drawn(n);
      if (!box?.width || (box.width > innerWidth * .8 && box.height > innerHeight * .8) || opacityOf(n) < .4) continue;
      all.push({ n, box, words: wordsBox(n), what: panelOf(n) });
    }
    const boxOf = new Map(all.map((a) => [a.n, a]));
    const over = (a, b) => b.what !== a.what && !related(a.n, b.n) && !apart(a.words, b.box);
    const doubt = all.filter((a) => a.words?.width && all.some((b) => over(a, b)));
    if (!doubt.length) return [];
    const found = [], open = document.createElement('style');
    open.textContent = '* { pointer-events: auto !important; }';
    document.head.append(open);
    try {
      for (const a of doubt) {
        const by = new Map();
        let points = 0;
        for (let k = 0; k < 12; k++) for (const h of [.35, .65]) {
          const x = a.words.left + (k + .5) / 12 * a.words.width, y = a.words.top + h * a.words.height;
          const list = document.elementsFromPoint(x, y), at = list.indexOf(a.n);
          if (at < 0) continue; // (outside the window, or cut off by its own panel)
          points++;
          const top = list.slice(0, at).map((e) => boxOf.get(e)).find((b) => b && over(a, b) && inside(x, y, b.box) && !b.n.closest(WINDOWS) && !seeThrough(b.n, x, y));
          if (top) by.set(top, (by.get(top) ?? 0) + 1);
        }
        for (const [b, count] of by) if (count / points >= .15) found.push({ what: a.what, by: b.what, share: +(count / points).toFixed(2), text: lineOf(a.n), byText: lineOf(b.n) });
      }
    } finally { open.remove(); }
    return found;
  }
  return { covered, drawn, lineOf, nameOf, opacityOf, shows, textOf };
})();
