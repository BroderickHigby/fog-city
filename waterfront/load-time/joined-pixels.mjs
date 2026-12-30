// Fewer surface texts for the same picture (2026-12-29).
//
// A Mac makes the chip's own version of a program at its first draw, one after the other: some 35 ms when the program's pixel text is new to
// it, 9 ms when only the vertex text is (measured in Chrome on an M5 Max). The Ferry Building's start waited for 238 programs with 207
// different pixel texts. But most of them are the same 650 lines, three.js's lit surface, with a few lines more: a picture for the color, the
// grain of a stone, the light behind a door. So waterfront/build.mjs joins such texts: one text that holds the statements of all of them, and
// what only some have stands behind a switch:
//     if (fcOn3) { diffuseColor *= texture(map, vMapUv); }
// Each program keeps its own place in the browser, with its own switches. They are set once, when it is made (air-perf/ready-made.mjs), and
// never again. three.js knows nothing of it. A switch that is the same for a whole draw costs the chip next to nothing.
//
// What makes sure that the picture stays the same: every variant meets its own statements in its own order (a joined list keeps the order of
// both), a name that is declared behind a switch and used behind another one is told before both, and two texts that use one name for two
// things stay apart. scripts/qa/waterfront/joined-programs.mjs draws each program of the lists beside its own one and compares every pixel.

import { declared, isWord, live, parts, say, statements, tokens } from './glsl.mjs';
import { SWITCH } from './program-list.mjs';

/** So many texts in one at most, and so many lines behind switches. */
export const JOIN = { most: 12, lines: 60 };
/** What a pixel text may read on any chip: pictures, and values from the corners. And so many switches fit in one number. */
const PICTURES = 16, VALUES = 26, SWITCHES = 30;

/** Two texts that cannot be one. */
export class Apart extends Error {}

const bare = (list) => list.filter((t, i) => isWord(t) && list[i - 1] !== '.'); // (not the parts of a thing: a.xyz)
/** The names that a list of statements takes from outside: those that it has not declared itself before. */
function freeOf(list, known = new Set()) {
  const out = new Set(), own = new Set(known), take = (words, has) => { for (const w of words) if (!has.has(w)) out.add(w); };
  for (const n of list) {
    const names = declared(n);
    if (names) { for (const d of names) { take([...bare(tokens(d.type)), ...bare(d.rest)], own); own.add(d.name); } continue; }
    if (n.kind === 'say') { take(bare(n.tokens), own); continue; }
    const inner = new Set(own), head = tokens(n.head);
    if (head[0] === 'for' && isWord(head[2] ?? '') && isWord(head[3] ?? '')) inner.add(head[3]); // (for (int i = 0; ...)
    take(bare(head), inner);
    for (const part of n.parts) take(freeOf(part, inner), inner);
  }
  return out;
}
/** The names that a statement uses; of one that holds others, only those that come from outside of it. */
const wordsOf = (n) => (n.words ??= n.kind === 'say' ? new Set(bare(n.tokens)) : freeOf([n]));
const keyOf = (n) => (n.kind === 'say' ? n.text : n.kind + ' ' + n.head);

// A function is read once, however many texts have it.
const bodies = new Map();
function bodyOf(item) {
  let its = bodies.get(item.text);
  if (!its) bodies.set(item.text, its = statements(item.inside));
  return its;
}
const flats = new Map();
/** All statements of a part, one after the other: how much two texts have in common. */
function flatOf(item) {
  if (item.kind !== 'function') return [item.text];
  let its = flats.get(item.text);
  if (!its) { const flat = (list) => list.flatMap((n) => (n.kind === 'say' ? [n.text] : [keyOf(n), ...n.parts.flatMap(flat)])); flats.set(item.text, its = [item.head, ...flat(bodyOf(item))]); }
  return its;
}

const numbers = new Map();
/** A statement's number: the same text, the same number. */
const numberOf = (text) => { let n = numbers.get(text); if (n === undefined) numbers.set(text, n = numbers.size); return n; };

/** A pixel text, read: { heads, items: Map(key -> part), lines: Map(number of a statement -> how often), many: all of them, cuts: does it leave
 *  points out?, gives: the colors that it writes, and its own depth }. */
export function readPixel(text) {
  const { heads, tokens: list } = live(text), items = new Map(), lines = new Map();
  let many = 0, cuts = false, depth = false;
  for (const p of parts(list)) {
    if (p.kind === 'prototype') continue; // (a joined text has each part behind those that it uses)
    const key = p.kind === 'function' ? 'function ' + p.head : p.kind === 'precision' ? p.name : 'name ' + p.name;
    if (items.has(key) && items.get(key).text !== p.text) throw new Apart('twice: ' + key);
    items.set(key, p);
    for (const l of flatOf(p)) { const n = numberOf(l); lines.set(n, (lines.get(n) ?? 0) + 1); many++; }
    cuts ||= /\bdiscard\b/.test(p.text); depth ||= /\bgl_FragDepth\b/.test(p.text);
  }
  return { heads: heads.join('\n'), items, lines, many, cuts, gives: [...items.values()].filter((p) => p.kind === 'out').map((p) => p.text).sort().join('') + (depth ? 'depth' : '') };
}

const mark = (n, set) => (n.kind === 'say' ? { ...n, set } : { ...n, set, words: undefined, parts: n.parts.map((l) => l.map((c) => mark(c, set))) });
/** Two lists of statements as one that has both in their order: `b` is of the variants `set` alone. */
function blend(a, b, set) {
  const n = a.length, m = b.length, w = m + 1, best = new Int32Array((n + 1) * w), ka = a.map(keyOf), kb = b.map(keyOf);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i * w + j] = ka[i] === kb[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && ka[i] === kb[j]) {
      const x = a[i++], y = b[j++], both = x.set | set;
      out.push(x.kind === 'say' ? { ...x, set: both } : { ...x, set: both, words: undefined, parts: x.parts.map((l, k) => blend(l, y.parts[k], set)) });
    } else if (j >= m || (i < n && best[(i + 1) * w + j] >= best[i * w + j + 1])) out.push(a[i++]);
    else out.push(mark(b[j++], set));
  }
  return out;
}

const members = (text) => { const out = [[]]; for (const w of tokens(text).slice(3, -2)) { out[out.length - 1].push(w); if (w === ';') out.push([]); } return out.filter((m) => m.length); };
/** Two structs of one name: one that has the members of both. (three.js fills them by name) */
function grow(a, b) {
  const has = members(a), names = new Map(has.map((m) => [m[m.length - 2], say(m)]));
  for (const m of members(b)) {
    const name = m[m.length - 2];
    if (!isWord(name) || (names.has(name) && names.get(name) !== say(m))) throw new Apart(`${a} / ${b}`);
    if (!names.has(name)) { names.set(name, say(m)); has.push(m); }
  }
  return `struct ${tokens(a)[1]}{${has.map(say).join(' ')}};`;
}
const taken = (head) => { const t = tokens(head), out = [[]]; for (const w of t.slice(t.indexOf('(') + 1, -1)) if (w === ',') out.push([]); else if (!['const', 'in', 'out', 'inout', 'highp', 'mediump', 'lowp'].includes(w)) out[out.length - 1].push(w); return out.map((p) => p[0] + say(p.slice(2))).join(); };

/** A joined text with one variant in it. */
export const alone = (read) => ({ heads: read.heads, gives: read.gives, many: 1, items: new Map([...read.items].map(([key, p]) => [key, { ...p, set: 1, body: null }])) });
/** `u` and one variant more. (a part's `body`: null as long as all that have it have the same) */
export function add(u, read) {
  if (u.many > 29) throw new Apart('full');
  if (u.heads !== read.heads || u.gives !== read.gives) throw new Apart('heads');
  const set = 1 << u.many, items = new Map(u.items);
  for (const [key, p] of read.items) {
    const old = items.get(key);
    if (!old) {
      if (p.kind === 'function') for (const q of items.values()) if (q.kind === 'function' && q.name === p.name && taken(q.head) === taken(p.head)) throw new Apart(`${q.head} / ${p.head}`);
      items.set(key, { ...p, set, body: null }); continue;
    }
    if (old.kind !== p.kind) throw new Apart(key);
    const next = { ...old, set: old.set | set };
    if (old.body || old.text !== p.text) {
      if (p.kind === 'function') next.body = blend(old.body ?? bodyOf(old).map((n) => mark(n, old.set)), bodyOf(p), set);
      else if (p.kind === 'struct') next.text = grow(old.text, p.text);
      else throw new Apart(`${old.text} / ${p.text}`);
    }
    items.set(key, next);
  }
  // (a grown struct that somebody fills in one go, by the order of its members, is another thing then)
  for (const [key, p] of items) if (p.kind === 'struct' && p.text !== u.items.get(key)?.text && u.items.has(key)) for (const q of items.values()) if (q.kind === 'function' && new RegExp(`\\b${p.name}\\(`).test(q.text)) throw new Apart(p.name + '(...)');
  return { heads: u.heads, gives: u.gives, many: u.many + 1, items };
}

/**
 * The joined text: { text, switches: [the variants of each], behind: lines behind switches, ins: [what it takes from the corners], pictures }.
 * A set of variants is a number: bit n is the n-th one that came.
 */
export function write(u) {
  const switches = [], items = [...u.items.values()];
  let behind = 0;
  const on = (set) => { let i = switches.indexOf(set); if (i < 0) { i = switches.length; switches.push(set); } return SWITCH + i; };
  /** The statements of one level. own: the variants that come here. */
  function put(list, own, lines) {
    const runs = []; // (neighbors of the same variants)
    list.forEach((n, i) => { const r = runs[runs.length - 1]; if (r && r.set === n.set) r.its.push(i); else runs.push({ set: n.set, its: [i] }); });
    // A name that is declared behind a switch and used outside of it is told before.
    const names = new Map(), early = new Set();
    list.forEach((n, i) => { for (const d of declared(n) ?? []) { const had = names.get(d.name) ?? { set: 0, first: i, types: new Set(), constant: false }; had.set |= n.set; had.types.add(d.type + d.size); had.constant ||= d.constant; names.set(d.name, had); } });
    for (const [name, had] of names) {
      const its = runs.filter((r) => r.its.some((i) => declared(list[i])?.some((d) => d.name === name)));
      if (its.some((r) => r.set === own)) { if (its.length > 1) throw new Apart('two of ' + name); continue; }
      if (!its.some((r) => list.some((n, i) => i > r.its[r.its.length - 1] && n.set & r.set && wordsOf(n).has(name)))) continue;
      if (had.types.size > 1 || had.constant) throw new Apart(`${[...had.types].join(' and ')} ${name}`);
      // (for the others the name may be something from further out)
      if (list.some((n, i) => i >= had.first && n.set & ~had.set && wordsOf(n).has(name))) throw new Apart('another ' + name);
      early.add(name);
    }
    const said = new Set();
    for (const { set, its } of runs) {
      const inner = [];
      for (const i of its) {
        const n = list[i], own = declared(n);
        if (own?.some((d) => early.has(d.name))) for (const d of own) {
          if (!early.has(d.name)) { inner.push(say([...tokens(d.type), d.name, ...tokens(d.size), ...d.rest, ';'])); continue; }
          if (!said.has(d.name)) { said.add(d.name); lines.push(`${d.type} ${d.name}${d.size};`); }
          if (d.rest.length) inner.push(say([d.name, ...d.rest, ';']));
        } else if (n.kind === 'say') inner.push(n.text);
        else {
          inner.push(n.kind === 'block' ? '{' : n.head + '{'); put(n.parts[0], n.set, inner);
          if (n.parts[1]?.length) { inner.push('}else{'); put(n.parts[1], n.set, inner); }
          inner.push('}');
        }
      }
      if (set === own) { lines.push(...inner); continue; }
      behind += inner.length;
      lines.push(`if(${on(set)}){`, ...inner, '}');
    }
  }
  // Each part comes behind those whose names it uses.
  const named = new Map(), state = new Uint8Array(items.length), sorted = [];
  items.forEach((p, i) => { if (p.kind !== 'precision') named.set(p.name, [...named.get(p.name) ?? [], i]); });
  function visit(i) {
    if (state[i] === 2) return;
    if (state[i] === 1) throw new Apart('a ring at ' + items[i].name);
    state[i] = 1;
    const p = items[i];
    for (const w of p.body ? new Set([...bare(tokens(p.head)), ...freeOf(p.body)]) : usesOf(p.text)) for (const k of named.get(w) ?? []) if (items[k].name !== p.name) visit(k);
    state[i] = 2; sorted.push(p);
  }
  items.forEach((_, i) => visit(i));
  const code = [];
  for (const p of sorted) if (p.kind === 'precision') continue; else if (p.body) { code.push(p.head + '{'); put(p.body, p.set, code); code.push('}'); } else if (p.kind === 'function') code.push(p.head + '{', ...wholeOf(p), '}'); else code.push(p.text);
  const text = [u.heads, ...items.filter((p) => p.kind === 'precision').map((p) => p.text), ...switches.map((_, i) => `uniform bool ${SWITCH}${i};`), ...code].filter(Boolean).join('\n');
  return { text, switches, behind, ins: items.filter((p) => p.kind === 'in'), pictures: items.filter((p) => p.kind === 'uniform' && /sampler/.test(p.type)).length };
}
const uses = new Map();
/** The names in the text of a part. */
function usesOf(text) {
  let its = uses.get(text);
  if (!its) uses.set(text, its = new Set(bare(tokens(text))));
  return its;
}
const wholes = new Map();
/** The lines of a function that all variants have as it is. */
function wholeOf(item) {
  let its = wholes.get(item.text);
  if (!its) { const lines = (list) => list.flatMap((n) => (n.kind === 'say' ? [n.text] : [n.kind === 'block' ? '{' : n.head + '{', ...lines(n.parts[0]), ...(n.parts[1]?.length ? ['}else{', ...lines(n.parts[1])] : []), '}'])); wholes.set(item.text, its = lines(bodyOf(item))); }
  return its;
}

const isLit = (text) => /RE_IndirectSpecular/.test(text), reads = new Map(), corners = new Map();
const readOnce = (text) => { if (!reads.has(text)) reads.set(text, readPixel(text)); return reads.get(text); };
/** What a vertex text says of its names: Map(name -> part). */
const cornersOf = (text) => { if (!corners.has(text)) corners.set(text, new Map(parts(live(text).tokens).map((p) => [p.name, p]))); return corners.get(text); };
/** Can a program with this vertex text have the joined pixel text? A name that both know has to be the same thing for both. */
function fits(vertex, u) {
  const its = cornersOf(vertex);
  for (const p of u.items.values()) {
    if (p.kind !== 'in' && p.kind !== 'uniform') continue;
    const q = its.get(p.name);
    if (q && (p.kind === 'uniform' ? q.kind === 'uniform' && q.text !== p.text : q.kind === 'out' && (q.type !== p.type || q.flat !== p.flat))) return false;
  }
  return true;
}
/** What the vertex text of a program has to give for a joined pixel text: its own text, and nothing for the values that only others have. */
function giveMore(vertex, missing) {
  if (!missing.length) return vertex;
  const lines = vertex.split('\n'), at = lines.findLastIndex((l) => /^\s*void\s+main\s*\(/.test(l));
  let open = at;
  while (open >= 0 && open < lines.length && !lines[open].includes('{')) open++;
  if (at < 0 || !/\{\s*$/.test(lines[open] ?? '')) throw new Apart('no main');
  const give = missing.map((p) => `${p.flat ? 'flat ' : ''}out ${p.type.replace(/^(\w+)(\[.*)?$/, (_, type, size = '') => `${type} ${p.name}${size}`)};`);
  const zero = missing.filter((p) => !p.type.includes('[')).map((p) => `${p.name} = ${p.type}(0);`);
  return [...lines.slice(0, at), ...give, ...lines.slice(at, open + 1), ...zero, ...lines.slice(open + 1)].join('\n');
}

/**
 * Which of these pixel texts go together: [{ texts, joined: write()'s answer }], those of the first `first` texts among themselves before the
 * others come (the loading photo waits for them). verticesOf: Map(pixel text -> the vertex texts that it is used with).
 */
export function joinTexts(texts, verticesOf, { first = texts.length, most = JOIN.most, lines = JOIN.lines } = {}) {
  const groups = [];
  let left = [];
  /** So many statements a text has in common with a group. */
  const common = (g, { lines }) => { let n = 0; for (const [l, k] of lines) n += Math.min(k, g.has[l] ?? 0); return n; };
  const take = (g, { lines }) => { for (const [l, k] of lines) if (k > (g.has[l] ?? 0)) { g.many += k - (g.has[l] ?? 0); g.has[l] = k; } };
  for (const some of [texts.slice(0, first), texts.slice(first)]) {
    left = some.filter(isLit).sort((a, b) => readOnce(a).many - readOnce(b).many);
    const grow = (g) => {
      const no = new Set();
      while (g.texts.length < most) {
        let best = null, least = Infinity, news = 0;
        for (const text of left) {
          const its = readOnce(text);
          if (no.has(text) || its.cuts !== g.cuts) continue; // (a program that leaves points out is slower for the chip: it stays with its like)
          const both = common(g, its), n = its.many - both + (g.many - both) / 5; // (what it brings, and what of the group it has no use for)
          if (n < least) { least = n; best = text; news = its.many - both; }
        }
        if (best === null || news > lines) return;
        try {
          const u = add(g.union, readOnce(best)), joined = write(u);
          if (joined.pictures > PICTURES || joined.ins.length > VALUES || joined.behind > lines || joined.switches.length > SWITCHES || ![...g.texts, best].every((t) => verticesOf.get(t).every((v) => fits(v, u)))) { no.add(best); continue; }
          Object.assign(g, { union: u, joined }); g.texts.push(best); left = left.filter((t) => t !== best);
          take(g, readOnce(best));
        } catch (e) { if (!(e instanceof Apart)) throw e; no.add(best); }
      }
    };
    for (const g of groups) grow(g);
    while (left.length) { const text = left.shift(), its = readOnce(text), g = { texts: [text], union: alone(its), joined: null, has: [], many: 0, cuts: its.cuts }; take(g, its); groups.push(g); grow(g); }
  }
  return groups.filter((g) => g.texts.length > 1).map(({ texts, joined }) => ({ texts, joined }));
}

/**
 * Programs [{ vertex, pixel, ... }], the first `photo` of them awaited, with `made: { vertex, pixel, on }` where a joined text takes the place of
 * their own: the texts for the browser, and the switches (bit n: switch n is on).
 */
export function joinPrograms(programs, { photo = programs.length, ...how } = {}) {
  const verticesOf = new Map(), of = new Map();
  let first = 0;
  programs.forEach((p, i) => { if (!verticesOf.has(p.pixel)) { verticesOf.set(p.pixel, []); if (i < photo) first++; } verticesOf.get(p.pixel).push(p.vertex); });
  for (const g of joinTexts([...verticesOf.keys()], verticesOf, { ...how, first })) g.texts.forEach((text, k) => of.set(text, [g.joined, 1 << k]));
  return programs.map((p) => {
    if (!of.has(p.pixel)) return p;
    const [{ text, switches, ins }, own] = of.get(p.pixel), gives = cornersOf(p.vertex);
    return { ...p, made: { vertex: giveMore(p.vertex, ins.filter((q) => gives.get(q.name)?.kind !== 'out')), pixel: text, on: switches.reduce((bits, set, i) => (set & own ? bits | 1 << i : bits), 0) } };
  });
}
