// One pixel text in place of several (joined-pixels.mjs): each program still does what its own text says, statement by statement.
// (That the pictures are the same, pixel by pixel, is seen in a browser: scripts/qa/waterfront/joined-programs.mjs.)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { declared, live, parts, say, statements, tokens } from './glsl.mjs';
import { add, alone, Apart, joinPrograms, readPixel, write } from './joined-pixels.mjs';
import { listOf } from './program-files.mjs';
import { readPrograms, SWITCH } from './program-list.mjs';

const known = new Map();
/** What a text does when the switches `on` are on: the statements of each function in their order, and the type of each name. */
function does(text, on = 0) {
  if (!known.has(text)) known.set(text, parts(live(text).tokens).map((p) => (p.kind === 'function' ? { ...p, body: statements(p.inside) } : p)));
  const functions = new Map(), types = new Map(), rest = new Map();
  for (const p of known.get(text)) {
    if (p.kind === 'prototype' || p.name.startsWith(SWITCH)) continue;
    if (p.kind !== 'function') { rest.set(p.name, p.text); continue; }
    const lines = [], walk = (list) => {
      for (const n of list) {
        const names = declared(n);
        if (names) for (const d of names) { types.set(`${p.head} ${d.name}`, d.type + d.size + (d.constant ? ' const' : '')); if (d.rest.length) lines.push(say([d.name, ...d.rest, ';'])); }
        else if (n.kind === 'say') lines.push(n.text);
        else if (n.head.startsWith(`if(${SWITCH}`)) { if (on >> Number(/\d+/.exec(n.head)[0]) & 1) walk(n.parts[0]); }
        else { lines.push(n.head + '{'); walk(n.parts[0]); if (n.parts[1]?.length) { lines.push('}else{'); walk(n.parts[1]); } lines.push('}'); }
      }
    };
    walk(p.body);
    functions.set(p.head, lines);
  }
  return { functions, types, rest };
}
/** The joined text with these switches does what the own text does. */
function same(own, joined, on, note) {
  const a = does(own), b = does(joined, on);
  for (const [head, lines] of a.functions) assert.deepEqual(b.functions.get(head), lines, `${note}: ${head}`);
  for (const [name, type] of a.types) assert.equal(b.types.get(name), type, `${note}: ${name}`);
  for (const [name, text] of a.rest) {
    if (!text.startsWith('struct')) assert.equal(b.rest.get(name), text, `${note}: ${name}`);
    else for (const member of tokens(text).slice(3, -2).join(' ').split(' ; ')) assert.ok(b.rest.get(name).includes(say(tokens(member.replace(/;$/, '')))), `${note}: ${name} ${member}`);
  }
}
/** These bodies of main() as one text, and each of them compared with its own. */
function joined(...bodies) {
  const texts = bodies.map((body) => (body.includes('void main') ? body : `uniform float u, v; in vec2 at; out vec4 pc; void main() { ${body} }`)), reads = texts.map(readPixel);
  const its = write(reads.slice(1).reduce(add, alone(reads[0])));
  texts.forEach((text, k) => same(text, its.text, its.switches.reduce((bits, set, i) => (set >> k & 1 ? bits | 1 << i : bits), 0), `text ${k}`));
  return its;
}
const refused = (...bodies) => assert.throws(() => joined(...bodies), Apart);

test('what all have stands there once, what only some have behind a switch, and each meets its own statements in their order', () => {
  const its = joined('float a = u; a *= 2.0; pc = vec4( a );', 'float a = u; a += v; a *= 2.0; pc = vec4( a );', 'float a = u; a *= 2.0; a -= at.x; pc = vec4( a );');
  assert.equal(its.switches.length, 2);
  assert.equal(its.behind, 2);
  assert.equal(its.text.split('a*=2.0;').length, 2, 'a common statement stands there once');
  assert.match(its.text, /uniform bool fcOn0;/);
});

test('a name that is declared behind one switch and used behind another is told before both', () => {
  const its = joined('float a = u; float b = a * v; a += 1.0; a += b; pc = vec4( a );', 'float a = u; a += 1.0; pc = vec4( a );');
  assert.match(its.text, /float b;\nif\(fcOn0\)\{\nb=a\*v;/);
});

test('one name for two things: the texts stay apart', () => {
  refused('float a = u; float b = a; a += 1.0; a += b; pc = vec4( a );', 'float a = u; vec2 b = at; a += 1.0; a += b.x; pc = vec4( a );');
  refused('float a = u; const float b = 2.0; a += 1.0; a += b; pc = vec4( a );', 'float a = u; a += 1.0; pc = vec4( a );');
  refused('uniform float w; out vec4 pc; void main() { pc = vec4( w ); }', 'uniform vec3 w; out vec4 pc; void main() { pc = vec4( w, 1.0 ); }');
  refused('out vec4 pc; float f( float x ) { return x; } void main() { pc = vec4( f( 1.0 ) ); }', 'out vec4 pc; vec2 f( float y ) { return vec2( y ); } void main() { pc = vec4( f( 1.0 ), 0.0, 1.0 ); }');
});

test('the name of a part of a thing, or of a loop\'s own number, is not a name outside', () => {
  joined('vec3 a = vec3( u ); float y = a.y; a += 1.0; a += y; pc = vec4( a, 1.0 );', 'vec3 a = vec3( u ); a += 1.0; a.y += v; pc = vec4( a, 1.0 );');
  joined('float a = u; for ( int i = 0; i < 4; i ++ ) { a += float( i ); } pc = vec4( a );', 'float a = u; for ( int i = 0; i < 4; i ++ ) { a += float( i ); a *= v; } for ( int i = 0; i < 2; i ++ ) a -= 1.0; pc = vec4( a );');
});

test('branches and loops are gone into; an else stays with its if', () => {
  const its = joined('float a = u; if ( a > v ) { a = v; } else { a = 0.0; } pc = vec4( a );', 'float a = u; if ( a > v ) { a = v; a += at.x; } else { a = 0.0; a -= 1.0; } pc = vec4( a );');
  assert.equal(its.switches.length, 1);
  assert.equal(its.behind, 2);
});

test('a function that leaves early leaves early for its own text only', () => {
  joined('uniform float u; out vec4 pc; float f( float x ) { return x; } void main() { pc = vec4( f( u ) ); }', 'uniform float u; out vec4 pc; float f( float x ) { if ( x > 1.0 ) return 1.0; return x; } void main() { pc = vec4( f( u ) ); }', 'uniform float u; out vec4 pc; float f( float x ) { return x * 2.0; return x; } void main() { pc = vec4( f( u ) ); }');
});

test('a struct has the members of both, unless somebody fills it in one go', () => {
  const text = (members, fills) => `struct S { ${members} }; uniform float u; out vec4 pc; void main() { ${fills} pc = vec4( s.a ); }`;
  joined(text('float a;', 'S s; s.a = u;'), text('float a; vec3 b;', 'S s; s.a = u; s.b = vec3( u ); s.a += s.b.x;'));
  refused(text('float a;', 'S s = S( u );'), text('float a; vec3 b;', 'S s; s.a = u; s.b = vec3( u );'));
  refused(text('float a;', 'S s; s.a = u;'), text('vec3 a;', 'S s; s.a = vec3( u );'));
});

test('texts that write other colors, or a depth of their own, are never one', () => {
  refused('out vec4 pc; void main() { pc = vec4( 1.0 ); }', 'layout(location = 0) out vec4 pc; layout(location = 1) out vec4 second; void main() { pc = vec4( 1.0 ); second = pc; }');
  refused('pc = vec4( 1.0 );', 'pc = vec4( 1.0 ); gl_FragDepth = u;');
});

test('each part stands behind those that it uses', () => {
  const its = joined('uniform float u; out vec4 pc; float g( float x ) { return x * 3.0; } float f( float x ) { return g( x ); } void main() { pc = vec4( f( u ) ); }',
    'uniform float u; out vec4 pc; float h( float x ) { return x * 5.0; } float f( float x ) { return h( x ); } void main() { pc = vec4( f( u ) ); }');
  for (const [first, then] of [['float g(', 'float f('], ['float h(', 'float f('], ['float f(', 'void main(']]) assert.ok(its.text.indexOf(first) >= 0 && its.text.indexOf(first) < its.text.indexOf(then), `${first} before ${then}`);
});

test('the programs of a start: far fewer pixel texts, each program with its own switches does what its own text does, and gets all that the joined text takes', () => {
  const all = JSON.parse(readFileSync(new URL('./programs.json', import.meta.url), 'utf8')), list = listOf(all, 'market'), programs = readPrograms(list);
  const made = joinPrograms(programs, { photo: list.photo }), texts = (rows, of) => new Set(rows.map(of)).size;
  assert.equal(made.length, programs.length);
  const awaited = made.slice(0, list.photo);
  assert.ok(texts(awaited, (p) => (p.made ?? p).pixel) <= 95, `${texts(awaited, (p) => p.pixel)} pixel texts became ${texts(awaited, (p) => (p.made ?? p).pixel)}`);
  let many = 0;
  made.forEach((p, i) => {
    assert.equal(p.vertex, programs[i].vertex); assert.equal(p.pixel, programs[i].pixel); // (three.js asks with its own texts)
    if (!p.made) return;
    many++;
    same(p.pixel, p.made.pixel, p.made.on, `program ${i}`);
    // (the vertex text has the same lines, and gives a zero for each value that only others have)
    const own = p.vertex.split('\n'), more = p.made.vertex.split('\n');
    let k = 0;
    const extra = more.filter((line) => { if (line === own[k]) { k++; return false; } return true; });
    assert.equal(k, own.length, `program ${i}: the lines of its vertex text`);
    for (const line of extra) assert.match(line, /^((flat )?out \w+ \w+(\[\d+\])?;|\w+ = \w+\(0\);)$/);
    const gives = new Map(parts(live(p.made.vertex).tokens).filter((q) => q.kind === 'out').map((q) => [q.name, q]));
    for (const q of parts(live(p.made.pixel).tokens)) if (q.kind === 'in') { assert.equal(gives.get(q.name)?.type, q.type, `program ${i}: ${q.name}`); assert.equal(gives.get(q.name).flat, q.flat, `program ${i}: ${q.name}`); }
  });
  assert.ok(many > 100, `${many} joined`);
});
