// The plain number lists of a geometry builder, let go once its geometry holds its own copy.
//
// A site's builder collects its corners in plain arrays: 8 bytes a number, twice what the geometry takes. The site's own
// functions (its update, its lights) often hold the builder for the whole game, and the lists with it: 66 MB in the page
// of a phone (2026-12-23), where Safari stops a page near 2 GB.
//
// After geometry() has returned and the code that called it is done, each list becomes a stand-in that keeps its length
// (`triangles` and `vertices` still count) and refuses the rest by name: corners added now would never be drawn.

const gone = () => new Error('This builder has made its geometry: its lists are gone (waterfront/spent-lists.mjs)');

class Spent {
  constructor(length) { this.length = length; Object.freeze(this); }
  push() { throw gone(); }
  [Symbol.iterator]() { throw gone(); }
}

/** Called by geometry(): the named lists of `owner` go in a moment. A list replaced by then (a builder used again) stays. */
export function spendLists(owner, ...names) {
  const lists = names.map((name) => owner[name]);
  queueMicrotask(() => names.forEach((name, i) => { if (Array.isArray(lists[i]) && owner[name] === lists[i]) owner[name] = new Spent(lists[i].length); }));
}
