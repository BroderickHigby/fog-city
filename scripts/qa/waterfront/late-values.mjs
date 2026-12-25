// A trap of Safari's engine (seen in WebKitGTK 2.52.6; the Mac, iPhone and iPad apps draw with the same engine).
//
// An async function or a generator that waits for about five seconds or more loses its compiled program at a clean-up of the
// memory. The next one goes on after the wait, but what it writes into a variable of the function no longer reaches the inner
// functions that were optimized before: they keep the old value for ever. The small race stood still at "1" that way.
//
//   async function start() {
//     let ready = false;                       // a variable of the async function
//     const frame = () => { if (ready) … };    // a function that runs often reads it
//     await files();                           // six seconds on a slow line
//     ready = true;                            // frame() never hears of it
//   }
//
// Safe, each tried for 6 to 30 seconds: a field of an object (`run.ready = true`), a small inner function that sets it
// (`const set = () => { ready = true; }`), then(), an async inner function, a variable outside of the async function.
import ts from 'typescript';

const K = ts.SyntaxKind;
const isFunction = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isAccessor(n) || ts.isConstructorDeclaration(n);
const canWait = (n) => isFunction(n) && Boolean(n.asteriskToken || n.modifiers?.some((it) => it.kind === K.AsyncKeyword));
const isLoop = (n) => ts.isIterationStatement(n, false);
const holdsNames = (n) => isFunction(n) || isLoop(n) || ts.isBlock(n) || ts.isSourceFile(n) || ts.isCaseBlock(n) || ts.isCatchClause(n);
const up = (n, is) => { for (n = n.parent; n && !is(n); n = n.parent); return n; };
const functionOf = (n) => up(n, (it) => isFunction(it) || ts.isSourceFile(it));
const within = (n, outer) => n.getStart() >= outer.getStart() && n.getEnd() <= outer.getEnd();

/** The expression that writes the variable that `id` names, or null when it only reads it. */
function writeOf(id) {
  let n = id, p = id.parent;
  while (ts.isParenthesizedExpression(p) || ts.isArrayLiteralExpression(p) || ts.isObjectLiteralExpression(p) || ts.isShorthandPropertyAssignment(p) || ts.isSpreadElement(p) || (ts.isPropertyAssignment(p) && p.initializer === n)) { n = p; p = p.parent; }
  if (ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind >= K.FirstAssignment && p.operatorToken.kind <= K.LastAssignment) return p;
  if ((ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && (p.operator === K.PlusPlusToken || p.operator === K.MinusMinusToken)) return p;
  return (ts.isForOfStatement(p) || ts.isForInStatement(p)) && p.initializer === n ? p : null;
}

/** The variables of `text` that can fall into the trap: [{ name, line, set: [lines], read: [lines] }]. */
export function lateValues(text, file = 'a.mjs') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const line = (n) => source.getLineAndCharacterOfPosition(n.getStart()).line + 1, all = [], names = new Map(), waits = new Map();
  (function walk(n) { all.push(n); if (holdsNames(n)) names.set(n, new Map()); ts.forEachChild(n, walk); })(source);
  const each = (name, add) => { if (ts.isIdentifier(name)) add(name); else for (const it of name.elements) if (it.name) each(it.name, add); };
  for (const n of all) {
    if (ts.isAwaitExpression(n) || ts.isYieldExpression(n) || (ts.isForOfStatement(n) && n.awaitModifier)) { const f = functionOf(n); waits.set(f, [...waits.get(f) ?? [], n]); }
    if (ts.isVariableDeclaration(n)) {
      const list = n.parent, block = Boolean(list.flags & ts.NodeFlags.BlockScoped), at = block || ts.isCatchClause(list) ? up(n, (it) => names.has(it)) : functionOf(n);
      each(n.name, (id) => names.get(at).set(id.text, { id, at: n, of: functionOf(n), turns: isLoop(list.parent) && block, uses: [] }));
    } else if (ts.isParameter(n) && names.has(n.parent)) each(n.name, (id) => names.get(n.parent).set(id.text, { id, at: n, of: n.parent, uses: [] }));
    else if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.name) names.get(up(n, (it) => names.has(it))).set(n.name.text, { id: n.name, at: n, of: functionOf(n), uses: [] });
  }
  for (const id of all) {
    if (!ts.isIdentifier(id) || (ts.isPropertyAccessExpression(id.parent) && id.parent.name === id) || (ts.isPropertyAssignment(id.parent) && id.parent.name === id)) continue;
    const at = up(id, (it) => names.get(it)?.has(id.text)), it = at && names.get(at).get(id.text);
    if (it && it.id !== id) it.uses.push({ id, of: functionOf(id), write: writeOf(id) });
  }
  const found = [];
  for (const list of names.values()) for (const [name, it] of list) {
    if (!canWait(it.of) || it.turns) continue; // (each turn of a `for (let …)` has a variable of its own)
    const mine = (waits.get(it.of) ?? []).filter((w) => w.getStart() > it.at.getStart());
    // (both stand in one loop, and the variable outside of it: a loop's own variables are new in each turn)
    const again = (a, b) => up(a, (n) => n === it.of || (isLoop(n) && within(b, n) && !within(it.at, n))) !== it.of;
    const set = it.uses.filter((u) => u.write && u.of === it.of && mine.some((w) => w.getEnd() <= u.write.getEnd() || again(w, u.id)));
    // (a function that is written behind the last write, and not in a loop with it, was never there before it)
    const read = it.uses.filter((u) => u.of !== it.of && (!u.write || u.write.operatorToken?.kind !== K.EqualsToken) && set.some((s) => u.id.getStart() < s.write.getStart() || again(u.id, s.id) || ts.isFunctionDeclaration(u.of)));
    if (set.length && read.length) found.push({ name, line: line(it.id), set: set.map((u) => line(u.id)), read: [...new Set(read.map((u) => line(u.id)))] });
  }
  return found;
}
