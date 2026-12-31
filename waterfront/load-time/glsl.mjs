// Reads the text of a graphics program as the browser's compiler does (2026-12-29), for joined-pixels.mjs: the conditions are decided, the
// macros written out, and what is left is cut into its parts (uniforms, functions) and their statements. Only the language that three.js
// hands to WebGL 2 (GLSL ES 3.00); a text that it cannot read is an error, never a guess. Runs in the build, not in the page.

const TOKEN = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(0[xX][0-9a-fA-F]+[uU]?|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?(?:[uUfF]|lf|LF)?|[A-Za-z_]\w*|<<=|>>=|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||\^\^|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|[-+*/%<>=!&|^~?:;,.(){}[\]])/y;
/** The words and signs of a text. */
export function tokens(text) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(text);
    if (!m) throw new Error('cannot read ' + JSON.stringify(text.slice(at, at + 40)));
    if (m[1] !== undefined) out.push(m[1]);
  }
  return out;
}
export const isWord = (t) => /^[A-Za-z_]/.test(t);
const WORDY = /\w/, SIGN = /[-+*/%<>=!&|^~]/;
/** Words and signs as text again, always in the same way: equal lists give equal texts. */
export function say(list) {
  let s = '', last = '';
  for (const t of list) {
    const c = t[0];
    if ((WORDY.test(last) && (WORDY.test(c) || c === '.' && t.length > 1)) || (SIGN.test(last) && SIGN.test(c))) s += ' ';
    s += t; last = t[t.length - 1];
  }
  return s;
}

/** What the compiler sees: { heads: the #version and #extension lines, tokens } after all conditions and macros. */
export function live(text) {
  const plain = (...body) => ({ args: null, body });
  const defs = new Map([['GL_ES', plain('1')], ['__VERSION__', plain('300')], ['GL_FRAGMENT_PRECISION_HIGH', plain('1')]]);
  const heads = [], out = [], stack = [], on = () => stack.every((s) => s.on);
  function expand(list, hidden) {
    const res = [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i], d = hidden.has(t) ? undefined : defs.get(t);
      if (!d || (d.args !== null && list[i + 1] !== '(')) { res.push(t); continue; }
      const inner = new Set(hidden).add(t);
      if (d.args === null) { for (const w of expand(d.body, inner)) res.push(w); continue; }
      const given = [[]];
      let depth = 0, k = i + 1;
      for (; k < list.length; k++) {
        const u = list[k];
        if (u === '(' && depth++ === 0) continue;
        if (u === ')' && --depth === 0) break;
        if (u === ',' && depth === 1) given.push([]); else given[given.length - 1].push(u);
      }
      if (depth) throw new Error('open macro ' + t);
      const full = given.map((g) => expand(g, hidden));
      for (const w of expand(d.body.flatMap((b) => { const n = d.args.indexOf(b); return n < 0 ? [b] : full[n] ?? []; }), inner)) res.push(w);
      i = k;
    }
    return res;
  }
  function holds(condition) {
    const list = tokens(condition), asked = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] !== 'defined') { asked.push(list[i]); continue; }
      const open = list[i + 1] === '(';
      asked.push(defs.has(list[i + (open ? 2 : 1)]) ? '1' : '0'); i += open ? 3 : 1;
    }
    const sum = expand(asked, new Set()).map((t) => (isWord(t) ? '0' : t)).join(' ');
    if (!/^[\d\s()+\-*/%<>=!&|]*$/.test(sum)) throw new Error('cannot decide ' + condition);
    return Boolean(Function(`return (${sum});`)()); // (numbers and signs only)
  }
  let code = [];
  const flush = () => { if (code.length) for (const t of expand(tokens(code.join('\n')), new Set())) out.push(t); code = []; };
  for (const line of text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\\\n/g, ' ').split('\n')) {
    const m = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line);
    if (!m) { if (on()) code.push(line); continue; }
    const what = m[1], rest = m[2].replace(/\/\/.*$/, '').trim(), top = stack[stack.length - 1];
    if (what === 'if' || what === 'ifdef' || what === 'ifndef') {
      const outer = on(), yes = outer && (what === 'if' ? holds(rest) : defs.has(rest.split(/\s/)[0]) === (what === 'ifdef'));
      stack.push({ on: yes, was: yes, outer });
    } else if (what === 'elif') { top.on = top.outer && !top.was && holds(rest); top.was ||= top.on; }
    else if (what === 'else') { top.on = top.outer && !top.was; top.was = true; }
    else if (what === 'endif') { if (!stack.pop()) throw new Error('#endif without #if'); }
    else if (!on() || what === 'pragma') continue;
    else if (what === 'define') {
      flush();
      const d = /^(\w+)(\(([^)]*)\))?\s*([\s\S]*)$/.exec(rest);
      defs.set(d[1], { args: d[2] === undefined ? null : d[3].split(',').map((s) => s.trim()).filter(Boolean), body: tokens(d[4]) });
    } else if (what === 'undef') { flush(); defs.delete(rest); }
    else if (what === 'version' || what === 'extension') heads.push(`#${what} ${rest}`);
    else throw new Error('unknown line ' + line);
  }
  flush();
  if (stack.length) throw new Error('#if without #endif');
  return { heads, tokens: out };
}

const CLOSES = { '(': ')', '{': '}', '[': ']' };
/** The place behind the bracket that closes the one at `i`. */
function past(list, i) {
  const open = list[i], close = CLOSES[open];
  let depth = 0;
  for (let k = i; k < list.length; k++) if (list[k] === open) depth++; else if (list[k] === close && --depth === 0) return k + 1;
  throw new Error('open bracket');
}

/**
 * The statements of a body: { kind: 'say', text, tokens }, or one that holds others: { kind: 'if' | 'loop' | 'block', head, parts: [[statement]] }
 * (an `if` has two parts: then and else). A do or a switch stays in one piece.
 */
export function statements(list) {
  const out = [];
  let i = 0;
  const piece = (from) => ({ kind: 'say', text: say(list.slice(from, i)), tokens: list.slice(from, i) });
  function one() {
    const t = list[i], from = i;
    if (t === ';') { i++; return null; }
    if (t === '{') { i = past(list, i); return { kind: 'block', head: '{', parts: [statements(list.slice(from + 1, i - 1))] }; }
    if (t === 'if') {
      i = past(list, i + 1);
      const head = say(list.slice(from, i)), then = body();
      if (list[i] !== 'else') return { kind: 'if', head, parts: [then, []] };
      i++;
      return { kind: 'if', head, parts: [then, body()] };
    }
    if (t === 'for' || t === 'while') { i = past(list, i + 1); const head = say(list.slice(from, i)); return { kind: 'loop', head, parts: [body()] }; }
    if (t === 'switch') { i = past(list, past(list, i + 1)); return piece(from); }
    if (t === 'do') i = past(list, i + 1);
    while (list[i] !== ';') { if (i >= list.length) throw new Error('open statement: ' + say(list.slice(from, from + 12))); i = CLOSES[list[i]] ? past(list, i) : i + 1; }
    i++;
    return piece(from);
  }
  function body() { const s = one(); return s === null ? [] : s.kind === 'block' ? s.parts[0] : [s]; }
  while (i < list.length) { const s = one(); if (s) out.push(s); }
  return out;
}

const QUALIFIERS = new Set(['layout', 'uniform', 'in', 'out', 'const', 'flat', 'smooth', 'centroid', 'highp', 'mediump', 'lowp', 'invariant']);
/**
 * The parts of a text in their order: { kind, name, text, type, flat } with kind 'uniform' | 'in' | 'out' | 'const' | 'declares' (one for each
 * name) | 'struct' | 'precision' | 'prototype', and { kind: 'function', name, head, text, inside: the tokens of its body }.
 */
export function parts(list) {
  const out = [];
  for (let i = 0; i < list.length;) {
    if (list[i] === ';') { i++; continue; }
    let k = i, brace = -1, paren = -1;
    const word = list[i] === 'layout' ? past(list, i + 1) : i; // (the brackets of layout(...) are not a function's)
    while (list[k] !== ';') {
      if (k >= list.length) throw new Error('open part: ' + say(list.slice(i, i + 12)));
      if (list[k] === '{') { brace = k; k = past(list, k); if (paren > 0 && paren < brace && list[i] !== 'const') break; }
      else if (list[k] === '(') { if (paren < 0 && k >= word) paren = k; k = past(list, k); } else k++;
    }
    if (brace > 0 && paren > 0 && paren < brace && list[i] !== 'const') {
      out.push({ kind: 'function', name: list[paren - 1], head: say(list.slice(i, brace)), text: say(list.slice(i, k)), inside: list.slice(brace + 1, k - 1) });
      i = k; continue;
    }
    const its = list.slice(i, k + 1), text = say(its);
    i = k + 1;
    if (its[0] === 'precision') { out.push({ kind: 'precision', name: 'precision ' + its[its.length - 2], text }); continue; }
    if (its[0] === 'struct') { out.push({ kind: 'struct', name: its[1], text }); continue; }
    if (paren > 0 && brace < 0 && !its.includes('=')) { out.push({ kind: 'prototype', name: text, text }); continue; }
    const before = [];
    let j = 0;
    while (QUALIFIERS.has(its[j])) { const to = its[j] === 'layout' ? past(its, j + 1) : j + 1; before.push(...its.slice(j, to)); j = to; }
    const kind = ['uniform', 'in', 'out', 'const'].find((q) => before.includes(q)) ?? 'declares', type = its[j++];
    if (its[j] === '{') { out.push({ kind: 'uniform', name: type, text, type: 'block' }); continue; }
    for (let from = j, e = j; e < its.length; e++) {
      if (CLOSES[its[e]]) { e = past(its, e) - 1; continue; }
      if (its[e] !== ',' && its[e] !== ';') continue;
      const d = its.slice(from, e);
      out.push({ kind, name: d[0], type: type + (d[1] === '[' ? say(d.slice(1, past(d, 1))) : ''), text: say([...before, type, ...d, ';']), flat: before.includes('flat') });
      from = e + 1;
    }
  }
  return out;
}

/** The names that a statement declares: [{ name, type, size: '[3]' or '', rest: what stands behind the name, constant }], or null. */
export function declared(statement) {
  if (statement.kind !== 'say') return null;
  if (statement.names !== undefined) return statement.names;
  const t = statement.tokens;
  let i = 0;
  while (['const', 'highp', 'mediump', 'lowp', 'precise'].includes(t[i])) i++;
  const constant = t.slice(0, i).includes('const');
  let k = i + 1;
  if (t[k] === '[' && isWord(t[i])) k = past(t, k);
  // (two words side by side: a type and a name. Only these words can stand before another one, too)
  if (!isWord(t[i] ?? '') || !isWord(t[k] ?? '') || ['return', 'case', 'else', 'do'].includes(t[i])) return statement.names = null;
  const type = say(t.slice(i, k)), out = [];
  for (let from = k, e = k; e < t.length; e++) {
    if (CLOSES[t[e]]) { e = past(t, e) - 1; continue; }
    if (t[e] !== ',' && t[e] !== ';') continue;
    const d = t.slice(from, e), r = d[1] === '[' ? past(d, 1) : 1;
    out.push({ name: d[0], type, size: say(d.slice(1, r)), rest: d.slice(r), constant });
    from = e + 1;
  }
  return statement.names = out;
}
