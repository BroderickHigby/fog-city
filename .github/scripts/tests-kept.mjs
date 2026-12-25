// No test goes missing without a written reason (issue 528).
//
// It reads the test files that a pull request changes, on main and on the change, and compares them test by test.
// It stops the change when a test is skipped, marked "only", deleted, left without any check, allowed to fail,
// or runs fewer cases. It lists what a reviewer should look at: easier limits, changed numbers, fewer checks, new names.
//
// The one way past is the pull request's own text: under the heading "## Tests changed on purpose", one line for each
// file, with the file's name and the reason. The check prints that reason.
//
// It reads the code and does not run it, so it cannot see a list of cases that comes from another file or from data.
//
//   node .github/scripts/tests-kept.mjs [--base origin/main] [--head HEAD] [--body text.md] [--warn]
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { names, reasonsUnder } from './reasons.mjs';

// (the gate job has no pnpm install: it puts TypeScript in a folder of its own and names it here)
const ts = createRequire(process.env.TYPESCRIPT_FROM ? join(process.env.TYPESCRIPT_FROM, 'x.js') : import.meta.url)('typescript');

export const HEADING = 'Tests changed on purpose';
export const TEST_FILE = /\.(spec-node\.mjs|spec\.ts|test\.ts)$/;
/** Files that decide which tests run: a change in one is listed. */
const RUN_FILE = /^(vitest\.config\.ts|playwright\.config\.ts|tests\/.*\.config\.ts|tests\/e2e\/(shards|prereq)\.ts|\.github\/workflows\/ci\.yml|\.github\/scripts\/tests-kept\.mjs)$/;

const ROOTS = new Set(['test', 'it', 'describe', 'suite']);
const WORDS = new Set(['skip', 'only', 'todo', 'fixme', 'fails', 'fail', 'skipIf', 'runIf', 'each', 'for', 'describe', 'concurrent', 'sequential', 'serial', 'parallel', 'slow']);
const SKIPS = new Set(['skip', 'fixme', 'skipIf', 'runIf']);
const IGNORES = new Set(['todo', 'fails', 'fail']);

const isFunction = (n) => n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
const isText = (n) => n && (ts.isStringLiteralLike(n) || ts.isTemplateExpression(n));
const flat = (n, file) => n.getText(file).replace(/\s+/g, ' ');

/** `it.skipIf(x)('title', fn)` as { root: 'it', words: ['skipIf'], args: { skipIf: [x] } }, or null when it is no test call. */
function chainOf(callee) {
  const words = [], args = {};
  let node = callee, called = null;
  for (;;) {
    if (ts.isCallExpression(node)) { called = node.arguments; node = node.expression; }
    else if (ts.isTaggedTemplateExpression(node)) { called = []; node = node.tag; }
    else if (ts.isPropertyAccessExpression(node)) {
      const word = node.name.text;
      if (!WORDS.has(word)) return null;
      words.unshift(word);
      if (called) args[word] = called;
      called = null;
      node = node.expression;
    } else break;
  }
  return ts.isIdentifier(node) && ROOTS.has(node.text) && !called ? { root: node.text, words, args } : null;
}

/** How many entries a written-out list has, or null when the code alone does not tell. */
function lengthOf(node, lists) {
  while (node && (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node))) node = node.expression;
  if (!node) return null;
  if (ts.isIdentifier(node)) return lists.get(node.text) ?? null;
  if (!ts.isArrayLiteralExpression(node) || node.elements.some(ts.isSpreadElement)) return null;
  return node.elements.length;
}

/** Whether a bigger number makes this check easier (1), harder (-1), or cannot be told (0). */
function senseOf(number) {
  let node = number;
  if (ts.isPrefixUnaryExpression(node.parent)) node = node.parent;
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent)) return /timeout/i.test(parent.name.getText()) ? 1 : 0;
  if (ts.isCallExpression(parent) && ts.isPropertyAccessExpression(parent.expression)) {
    const word = parent.expression.name.text;
    if (flatHasNot(parent.expression)) return 0;
    if (/^toBeLessThan/.test(word)) return 1;
    if (/^toBeGreaterThan/.test(word)) return -1;
    if (word === 'toBeCloseTo' && parent.arguments[1] === node) return -1;
  }
  if (ts.isBinaryExpression(parent)) {
    for (let up = parent.parent; up && !ts.isCallExpression(up); up = up.parent) if (ts.isPrefixUnaryExpression(up)) return 0;
    const side = parent.right === node ? 1 : -1;
    if (/^<=?$/.test(parent.operatorToken.getText())) return side;
    if (/^>=?$/.test(parent.operatorToken.getText())) return -side;
  }
  return 0;
}
const flatHasNot = (access) => ts.isPropertyAccessExpression(access.expression) && access.expression.name.text === 'not';

const valueOf = (n) => (ts.isPrefixUnaryExpression(n.parent) && n.parent.operator === ts.SyntaxKind.MinusToken ? -1 : 1) * Number(n.text);
function numbersIn(node) {
  const found = [];
  const walk = (n) => { if (ts.isNumericLiteral(n)) found.push({ value: valueOf(n), sense: senseOf(n) }); else ts.forEachChild(n, walk); };
  walk(node);
  return found;
}
/** The code with its numbers (and, if asked, its texts) left out: two versions of one check read the same. */
function shapeOf(node, file, texts) {
  let out = '';
  const walk = (n) => {
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(n.operand)) out += '# ';
    else if (ts.isNumericLiteral(n)) out += '# ';
    else if (texts && isText(n)) out += '" ';
    else if (n.getChildCount(file) === 0) out += `${n.getText(file)} `;
    else n.getChildren(file).forEach(walk);
  };
  walk(node);
  return out;
}

const isCheck = (call, file) => {
  if (ts.isPropertyAccessExpression(call.parent)) return false; // (the outer end of the chain is the check)
  let node = call;
  while (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)) node = node.expression;
  return ts.isIdentifier(node) && (node.text === 'assert' || (node.text === 'expect' && /^expect\b[^]*\)\s*\.[^]*\)$/.test(call.getText(file))));
};

/** Every test of one file: its title, what skips it, how many cases it runs and what it checks. */
export function readTests(source, name) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const lists = new Map(), numbers = new Map(), tests = [], fileSkips = [];
  const lineOf = (n) => file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1;

  const gather = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && !isFunction(n.initializer)) {
      const length = lengthOf(n.initializer, lists);
      if (length !== null) lists.set(n.name.text, length);
      const top = n.parent.parent.parent === file;
      if (top && !ts.isCallExpression(n.initializer)) numbers.set(n.name.text, { values: numbersIn(n.initializer).map((x) => x.value), line: lineOf(n) });
    }
    ts.forEachChild(n, gather);
  };
  gather(file);

  const readBody = (record, fn) => {
    const context = fn.parameters[0]?.name;
    const own = context && ts.isIdentifier(context) ? context.text : null;
    const skipName = context && ts.isObjectBindingPattern(context) && context.elements.some((e) => e.name.getText(file) === 'skip');
    const walk = (n) => {
      if (ts.isCallExpression(n)) {
        const to = n.expression;
        if (ts.isPropertyAccessExpression(to) && ts.isIdentifier(to.expression) && (to.expression.text === own || ROOTS.has(to.expression.text))) {
          const mark = `${to.name.text}(${n.arguments.map((a) => flat(a, file)).join(', ')})`;
          if (to.name.text === 'skip' || to.name.text === 'fixme') record.skips.push(mark);
          else if (IGNORES.has(to.name.text)) record.ignored.push(mark);
        }
        if (skipName && ts.isIdentifier(to) && to.text === 'skip') record.skips.push(`skip(${n.arguments.map((a) => flat(a, file)).join(', ')})`);
        if (isCheck(n, file)) record.checks.push({ text: flat(n, file), shape: shapeOf(n, file, false), loose: shapeOf(n, file, true), numbers: numbersIn(n), line: lineOf(n) });
        record.calls.add(flat(to, file).replace(/\(.*$/, ''));
      }
      ts.forEachChild(n, walk);
    };
    walk(fn.body);
    record.words = new Set(flat(fn.body, file).match(/[A-Za-z_$][\w$]*|\d+/g) ?? []);
  };

  const visit = (node, at) => {
    if (ts.isCallExpression(node)) {
      const chain = chainOf(node.expression);
      const fn = chain && [...node.arguments].reverse().find(isFunction);
      const [first] = node.arguments;
      const bareSkip = chain && ['skip', 'fixme'].includes(chain.words.at(-1)) && !isText(first) && !(fn && fn !== first);
      if (bareSkip) {
        // Playwright's own form outside a test: it skips everything beside it.
        at.beside.push(`skip(${node.arguments.map((a) => flat(a, file)).join(', ')})`);
        return;
      }
      if (chain && first && ((fn && fn !== first) || (chain.words.includes('todo') && isText(first)))) {
        const mark = (word) => `${word}(${(chain.args[word] ?? []).map((a) => flat(a, file)).join(', ')})`;
        const skips = chain.words.filter((w) => SKIPS.has(w)).map(mark);
        const ignored = chain.words.filter((w) => IGNORES.has(w)).map(mark);
        let only = at.only || chain.words.includes('only');
        for (const option of node.arguments.filter(ts.isObjectLiteralExpression).flatMap((o) => [...o.properties])) {
          const word = option.name?.getText(file);
          const value = ts.isPropertyAssignment(option) ? flat(option.initializer, file) : word;
          if (value === 'false' || value === 'undefined') continue;
          if (word === 'skip') skips.push(`skip: ${value}`);
          else if (word === 'todo') ignored.push(`todo: ${value}`);
          else if (word === 'only') only = true;
        }
        const list = chain.args.each?.[0] ?? chain.args.for?.[0];
        const next = {
          path: [...at.path, isText(first) ? first.text ?? first.getText(file).slice(1, -1) : flat(first, file)],
          skips: [...at.skips, ...skips], ignored: [...at.ignored, ...ignored], only,
          cases: at.cases * (list ? lengthOf(list, lists) ?? 1 : 1),
          groups: at.groups, beside: at.beside,
        };
        if (chain.root === 'describe' || chain.root === 'suite' || chain.words.includes('describe')) {
          const beside = [];
          const from = tests.length;
          if (fn) visitChildren(fn, { ...next, beside });
          for (const t of tests.slice(from)) t.skips.push(...beside);
          return;
        }
        const record = { file: name, title: next.path.join(' > '), line: lineOf(node), skips: next.skips, ignored: next.ignored, only, cases: next.cases, checks: [], calls: new Set(), words: new Set() };
        if (fn) readBody(record, fn);
        tests.push(record);
        return;
      }
      // KEYS.forEach((k) => it(...)) and [..].map(...)
      if (ts.isPropertyAccessExpression(node.expression) && ['forEach', 'map'].includes(node.expression.name.text) && isFunction(first)) {
        const length = lengthOf(node.expression.expression, lists);
        visitChildren(node, { ...at, cases: at.cases * (length ?? 1) });
        return;
      }
    }
    if (ts.isForOfStatement(node)) return visitChildren(node, { ...at, cases: at.cases * (lengthOf(node.expression, lists) ?? 1) });
    if (ts.isForStatement(node) && node.condition && ts.isBinaryExpression(node.condition) && ts.isNumericLiteral(node.condition.right)) {
      const start = node.initializer ? numbersIn(node.initializer)[0]?.value ?? 0 : 0;
      const runs = Number(node.condition.right.text) - start + (node.condition.operatorToken.getText(file) === '<=' ? 1 : 0);
      return visitChildren(node, { ...at, cases: at.cases * (runs > 0 ? runs : 1) });
    }
    visitChildren(node, at);
  };
  const visitChildren = (node, at) => ts.forEachChild(node, (child) => visit(child, at));
  visitChildren(file, { path: [], skips: [], ignored: [], only: false, cases: 1, beside: fileSkips });
  for (const t of tests) t.skips.push(...fileSkips);
  return { tests, numbers };
}

/** How alike two tests are, 0 to 1, by the words of their code. */
function likeness(a, b) {
  if (!a.words.size || !b.words.size) return 0;
  let both = 0;
  for (const w of a.words) if (b.words.has(w)) both++;
  return both / (a.words.size + b.words.size - both);
}
const ALIKE = 0.6;

/** Pairs each test of main with the same test of the change: by title, then by title elsewhere, then by its code. */
function pairUp(before, after) {
  const free = new Set(after), pairs = [];
  let left = before;
  const round = (find) => { left = left.filter((old) => { const now = find(old); if (now) { free.delete(now); pairs.push([old, now]); } return !now; }); };
  round((old) => [...free].find((t) => t.file === old.file && t.title === old.title));
  round((old) => [...free].find((t) => t.title === old.title && likeness(old, t) >= ALIKE));
  round((old) => {
    let best = null, most = ALIKE;
    for (const t of free) { const like = likeness(old, t) + (t.file === old.file ? 0.001 : 0); if (like >= most) { most = like; best = t; } }
    return best;
  });
  return { pairs, deleted: left, added: [...free] };
}

const minus = (list, other) => { const rest = [...other]; return list.filter((x) => { const i = rest.indexOf(x); if (i >= 0) rest.splice(i, 1); return i < 0; }); };

function reviewChecks(old, now) {
  const says = [];
  let gone = old.checks.filter((c) => !now.checks.some((d) => d.text === c.text));
  const fresh = now.checks.filter((c) => !old.checks.some((d) => d.text === c.text));
  for (const key of ['shape', 'loose']) {
    gone = gone.filter((c) => {
      const i = fresh.findIndex((d) => d[key] === c[key]);
      if (i < 0) return true;
      const [d] = fresh.splice(i, 1);
      c.numbers.forEach((n, k) => {
        const to = d.numbers[k];
        if (!to || to.value === n.value) return;
        const easier = Math.sign(to.value - n.value) === to.sense;
        if (to.sense && !easier) return;
        says.push({ line: d.line, text: `${easier ? 'easier limit' : 'changed number'}: ${n.value} is now ${to.value} in ${d.text.slice(0, 120)}` });
      });
      return false;
    });
  }
  const fewer = now.checks.length < old.checks.length;
  if (fewer) says.push({ line: now.line, text: `fewer checks (${old.checks.length} before, ${now.checks.length} now)${gone.length ? `, gone: ${gone.map((c) => c.text.slice(0, 80)).slice(0, 3).join(' | ')}` : ''}` });
  else for (const c of gone) says.push({ line: now.line, text: `another check in place of: ${c.text.slice(0, 120)}` });
  return says;
}

/** `before` and `after` are { path: source } of the changed test files; a missing path is a deleted or a new file. */
export function compareTests(before, after) {
  const read = (files) => Object.entries(files).map(([name, source]) => ({ name, ...readTests(source, name) }));
  const old = read(before), now = read(after);
  const { pairs, deleted, added } = pairUp(old.flatMap((f) => f.tests), now.flatMap((f) => f.tests));
  const stops = [], review = [];
  const stop = (t, kind, text) => stops.push({ kind, file: t.file, line: t.line, title: t.title, text });
  const list = (t, line, text) => review.push({ file: t.file, line, title: t.title, text });

  for (const t of deleted) {
    // (a rewritten test counts as deleted too: the new ones beside it help the reviewer to judge)
    const beside = added.filter((n) => n.file === t.file).map((n) => `"${n.title}"`);
    stop(t, 'deleted', `this test is gone${beside.length ? `; new in this file: ${beside.slice(0, 3).join(', ')}` : ''}`);
  }
  for (const [was, is] of pairs) {
    const skips = minus(is.skips, was.skips), ignored = minus(is.ignored, was.ignored);
    if (skips.length) stop(is, 'skipped', skips.join(', '));
    if (ignored.length) stop(is, 'failure ignored', ignored.join(', '));
    if (is.cases < was.cases) stop(is, 'fewer cases', `${was.cases} before, ${is.cases} now`);
    if (was.file !== is.file || was.title !== is.title) list(is, is.line, `new name or place, it was: ${was.file}: ${was.title}`);
    const helper = [...is.calls].some((c) => !was.calls.has(c));
    if (was.checks.length && !is.checks.length && !helper) stop(is, 'no checks left', `${was.checks.length} before`);
    else for (const s of reviewChecks(was, is)) list(is, s.line, s.text);
  }
  for (const t of added) {
    const known = old.find((f) => f.name === t.file)?.tests.flatMap((o) => o.skips) ?? [];
    const skips = t.skips.filter((s) => !known.includes(s));
    if (skips.length) stop(t, 'skipped', `${skips.join(', ')} (a new test)`);
  }
  for (const t of now.flatMap((f) => f.tests)) if (t.only) stop(t, 'only', 'the other tests of this file do not run');
  for (const f of now) {
    const was = old.find((o) => o.name === f.name)?.numbers;
    for (const [name, { values, line }] of f.numbers) {
      const from = was?.get(name)?.values;
      if (from && from.join() !== values.join()) review.push({ file: f.name, line, title: '', text: `${name}: ${from.join(', ').slice(0, 80)} is now ${values.join(', ').slice(0, 80)}` });
    }
  }
  return { stops, review };
}

/** The lines under the heading, without comments. */
export const reasonsIn = (body) => reasonsUnder(HEADING, body);
const covers = (reason, stop) => names(reason, basename(stop.file), [stop.file]);
/** The stops that no reason names. */
export const uncovered = (stops, reasons) => stops.filter((s) => !reasons.some((r) => covers(r, s)));

function main(argv) {
  const option = (name, other) => { const i = argv.indexOf(name); return i < 0 ? other : argv[i + 1]; };
  const warn = argv.includes('--warn');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const head = option('--head', 'HEAD'), base = git('merge-base', option('--base', 'origin/main'), head).trim();
  const changed = git('diff', '--no-renames', '--name-status', base, head).trim().split('\n').filter(Boolean).map((l) => l.split('\t'));
  const files = changed.filter(([, path]) => TEST_FILE.test(path));
  // (one call that needs all the texts: a checkout without them then fetches them together, not one by one)
  if (files.length) git('diff', '--no-renames', '--numstat', base, head, '--', ...files.map(([, path]) => path));
  const before = {}, after = {};
  for (const [state, path] of files) {
    if (state !== 'A') before[path] = git('show', `${base}:${path}`);
    if (state !== 'D') after[path] = git('show', `${head}:${path}`);
  }
  const { stops, review } = compareTests(before, after);
  for (const [, path] of changed) if (RUN_FILE.test(path)) review.push({ file: path, line: 1, title: '', text: 'this file decides which tests run, or how' });
  if (changed.some(([, path]) => path === 'package.json')) {
    const scripts = (at) => JSON.stringify(Object.entries(JSON.parse(git('show', `${at}:package.json`)).scripts).filter(([k]) => /test|e2e|verify/.test(k)));
    if (scripts(base) !== scripts(head)) review.push({ file: 'package.json', line: 1, title: '', text: 'the commands that run the tests changed' });
  }

  const reasons = reasonsIn(option('--body') ? readFileSync(option('--body'), 'utf8') : process.env.PR_BODY);
  const open = uncovered(stops, reasons), passed = stops.filter((s) => !open.includes(s));
  const line = (s) => `${s.file}:${s.line}${s.title ? ` "${s.title}"` : ''}: ${s.kind ? `${s.kind}, ` : ''}${s.text}`;
  const out = [`Tests kept: ${files.length} changed test files read.`];
  if (open.length) out.push('', `## ${open.length} without a written reason`, ...open.map((s) => `- ${line(s)}`), '',
    `Repair the test. If the change is meant, write in the pull request's text, under "## ${HEADING}", one line for each file with its name and the reason. Then start this job again.`);
  if (passed.length) out.push('', `## ${passed.length} with a written reason`, ...passed.map((s) => `- ${line(s)}`), '', 'The reason given:', ...reasons.map((r) => `> ${r}`));
  if (review.length) out.push('', `## ${review.length} for the reviewer to look at`, ...review.slice(0, 200).map((s) => `- ${line(s)}`));
  if (!stops.length && !review.length) out.push('Nothing skipped, deleted or made easier.');
  console.log(out.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${out.join('\n')}\n`);
  if (process.env.GITHUB_ACTIONS) {
    // (these stand beside the lines in the pull request's own list of changes)
    const clean = (s) => s.replace(/%/g, '%25').replace(/\r?\n/g, ' ');
    const note = (level, s) => console.log(`::${level} file=${s.file},line=${s.line},title=Tests kept::${clean(line(s))}`);
    open.slice(0, 10).forEach((s) => note(warn ? 'warning' : 'error', s));
    review.slice(0, 10).forEach((s) => note('notice', s));
  }
  if (open.length && !warn) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
