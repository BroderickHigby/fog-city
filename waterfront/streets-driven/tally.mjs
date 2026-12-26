// The streets count itself (waterfront/streets-driven): which blocks are driven, and what that makes of each
// street, each district and the city. Pure: no DOM, no storage, no clock.
//
// Percent is by length: the driven metres of the metres a car may drive. A percent is 100 only when every
// block is driven (the count decides, not a sum of lengths). A street is a name: "Lombard St" is every block of
// that name in the city.
//
//   const tally = createTally(blocks);          // blocks: createBlocks(...) with ready true
//   tally.load({ ids, d, c });                  // a stored record (store.mjs): nothing is told or paid again
//   const news = tally.add(blockIndex);         // null when it was driven before or does not count, else:
//     { index, id, name, metres, district, districtName, newName,
//       street: null | { name, blocks, metres, free, news },           the street this block completed
//       districtSteps: [{ step, cents }], citySteps: [{ step, cents }] }   the milestones passed now
// A milestone is told once: the highest step told is part of the record (d by district id, c for the city).
import { idNumber } from './blocks.mjs';
import { CITY_STEPS, CLOSE_LEFT, CLOSE_WITHIN_M, DISTRICT_STEPS, STREET_NEWS, cityPay, districtPay, stepsPassed } from './rules.mjs';

const percentOf = (part, whole, n, of) => (of > 0 && n >= of ? 100 : whole > 0 ? Math.min(99.99, (part / whole) * 100) : 0);

export function createTally(blocks) {
  if (!blocks?.ready) throw new Error('createTally: the blocks are not built yet');
  const n = blocks.count, names = blocks.names, districts = blocks.districts;
  /** Per block: 0 not driven yet, 1 driven, 2 does not count (detect.mjs skips every block that is not 0). */
  const flags = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (!blocks.open[i]) flags[i] = 2;
  const nameDriven = new Int32Array(names.length);
  const dBlocks = new Int32Array(districts.length), dMetres = new Float64Array(districts.length), dReached = new Int16Array(districts.length);
  const districtIndex = new Map(districts.map((d, k) => [d.id, k]));
  let drivenBlocks = 0, drivenMetres = 0, started = 0, done = 0, cityReached = 0, version = 0;
  // Ids and district steps of another road graph than this one (an older record, a newer build): kept as they came.
  let strangers = [];
  const strangerSteps = {};

  const cityPercent = () => percentOf(drivenMetres, blocks.total.metres, drivenBlocks, blocks.total.blocks);
  const districtPercent = (k) => percentOf(dMetres[k], districts[k].metres, dBlocks[k], districts[k].blocks);

  /** Count block i. Returns the street it completed (as add() gives it), or null. */
  function mark(i) {
    flags[i] = 1;
    drivenBlocks++; drivenMetres += blocks.len[i];
    const d = blocks.districtOf[i], k = blocks.nameOf[i];
    if (d >= 0) { dBlocks[d]++; dMetres[d] += blocks.len[i]; }
    if (k < 0) return null;
    const s = names[k];
    if (nameDriven[k]++ === 0) started++;
    if (nameDriven[k] !== s.blocks.length) return null;
    done++;
    return { name: s.name, blocks: s.blocks.length, metres: s.metres, free: s.free, news: s.blocks.length >= STREET_NEWS.blocks && s.metres >= STREET_NEWS.metres };
  }

  /** A block driven for the first time (its index in `blocks`). Returns what is new, or null. */
  function add(i) {
    if (!Number.isInteger(i) || i < 0 || i >= n || flags[i] !== 0) return null;
    const k = blocks.nameOf[i], d = blocks.districtOf[i];
    const newName = k >= 0 && nameDriven[k] === 0;
    const street = mark(i);
    version++;
    const news = {
      index: i, id: blocks.idOf(i), name: k >= 0 ? names[k].name : '', metres: Math.round(blocks.len[i] * 10) / 10,
      district: d >= 0 ? districts[d].id : null, districtName: d >= 0 ? districts[d].name : null,
      newName, street, districtSteps: [], citySteps: [],
    };
    if (d >= 0) {
      for (const step of stepsPassed(DISTRICT_STEPS, dReached[d], districtPercent(d))) { dReached[d] = step; news.districtSteps.push({ step, cents: districtPay(districts[d].metres, step) }); }
    }
    for (const step of stepsPassed(CITY_STEPS, cityReached, cityPercent())) { cityReached = step; news.citySteps.push({ step, cents: cityPay(step) }); }
    return news;
  }

  /**
   * Take a stored record: { ids: [edge ids], d: { districtId: step }, c: step }. Nothing is told for it.
   * An id this road graph does not have (or no longer counts) is kept for the next save, never an error.
   */
  function load(record = null) {
    for (const id of record?.ids ?? []) {
      const i = blocks.indexOf(id);
      if (i >= 0 && flags[i] === 0) mark(i);
      else if (i < 0 || flags[i] === 2) strangers.push(id);
    }
    for (const [id, step] of Object.entries(record?.d ?? {})) {
      if (!DISTRICT_STEPS.includes(step)) continue;
      const k = districtIndex.get(id);
      if (k === undefined) strangerSteps[id] = step; else if (step > dReached[k]) dReached[k] = step;
    }
    if (CITY_STEPS.includes(record?.c) && record.c > cityReached) cityReached = record.c;
    strangers = [...new Set(strangers)];
    version++;
  }

  /** The record to store: { nums (the ids `c<n>` as numbers, sorted), odd (ids of another shape), d, c }. */
  function snapshot() {
    const nums = [], odd = [];
    for (let i = 0; i < n; i++) if (flags[i] === 1) { if (blocks.num[i] >= 0) nums.push(blocks.num[i]); else odd.push(blocks.idOf(i)); }
    for (const id of strangers) { const v = idNumber(id); if (v >= 0) nums.push(v); else odd.push(id); }
    const d = { ...strangerSteps };
    for (let k = 0; k < districts.length; k++) if (dReached[k]) d[districts[k].id] = dReached[k];
    return { nums: Float64Array.from(nums).sort(), odd, d, c: cityReached };
  }

  const districtRow = (k) => ({
    id: districts[k].id, name: districts[k].name, percent: districtPercent(k), metres: districts[k].metres, driven: dMetres[k],
    blocks: districts[k].blocks, drivenBlocks: dBlocks[k], done: districts[k].blocks > 0 && dBlocks[k] >= districts[k].blocks, reached: dReached[k],
  });

  /**
   * The numbers:
   *   city       { percent, metres, driven (m), blocks, drivenBlocks, reached (the last milestone told) }
   *   streets    { total, started (a block driven), done (every block driven) }
   *   districts  { total, done, list: [{ id, name, percent, metres, driven, blocks, drivenBlocks, done, reached }] }
   */
  function stats() {
    const list = [];
    let total = 0, complete = 0;
    for (let k = 0; k < districts.length; k++) {
      if (!districts[k].blocks) continue;
      const row = districtRow(k);
      list.push(row); total++;
      if (row.done) complete++;
    }
    return {
      version,
      city: { percent: cityPercent(), metres: blocks.total.metres, driven: drivenMetres, blocks: blocks.total.blocks, drivenBlocks, reached: cityReached },
      streets: { total: names.length, started, done },
      districts: { total, done: complete, list },
    };
  }

  /**
   * Streets already begun with one or two blocks left, nearest first (by the middle of the nearest block left):
   * [{ name, left, blocks, id, x, z, away (m) }]. Those within `within` m of (x, z), at most `max`; when none is that
   * near, the `fallback` nearest of all, so the page has a street to aim for whenever one is close to done.
   */
  function closeToDone(x, z, { max = 4, within = CLOSE_WITHIN_M, fallback = 2 } = {}) {
    const out = [];
    for (let k = 0; k < names.length; k++) {
      const s = names[k], left = s.blocks.length - nameDriven[k];
      if (!nameDriven[k] || left < 1 || left > CLOSE_LEFT) continue;
      let best = -1, away = Infinity;
      for (const i of s.blocks) {
        if (flags[i] !== 0) continue;
        const d = Math.hypot(blocks.gx[i] - x, blocks.gz[i] - z);
        if (d < away) { away = d; best = i; }
      }
      if (best >= 0) out.push({ name: s.name, left, blocks: s.blocks.length, id: blocks.idOf(best), x: blocks.gx[best], z: blocks.gz[best], away });
    }
    out.sort((a, b) => a.away - b.away || (a.name < b.name ? -1 : 1));
    const near = out.filter((s) => s.away <= within).slice(0, max);
    return near.length ? near : out.slice(0, Math.min(fallback, max));
  }

  return {
    flags, add, load, snapshot, stats, closeToDone,
    isDriven: (id) => flags[blocks.indexOf(id)] === 1,
    /** The ids of the driven blocks of this road graph. */
    driven() { const out = []; for (let i = 0; i < n; i++) if (flags[i] === 1) out.push(blocks.idOf(i)); return out; },
    /** Goes up on every change (a new block, a loaded record). */
    version: () => version,
    cityPercent,
    /** One district's row of stats().districts.list by its id, or null. */
    district(id) { const k = districtIndex.get(id); return k === undefined ? null : districtRow(k); },
    counts: () => ({ blocks: blocks.total.blocks, drivenBlocks, streets: names.length, started, done }),
  };
}
