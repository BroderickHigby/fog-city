// The reader of shader texts that the joined pixel texts are made with (glsl.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { declared, live, parts, say, statements, tokens } from './glsl.mjs';

const lines = (text) => say(live(text).tokens);

test('words and signs go in and come out the same way, however the text was laid out', () => {
  assert.deepEqual(tokens('float a=1.5e-3*b.x;// end\n/* no */ a+=2.;'), ['float', 'a', '=', '1.5e-3', '*', 'b', '.', 'x', ';', 'a', '+=', '2.', ';']);
  assert.equal(say(tokens('vec4  c = vec4( 1.0 ,x );')), say(tokens('vec4 c=vec4(1.0,x);')));
  assert.deepEqual(tokens(say(tokens('return a - -b + float(c) / 2.0;'))), tokens('return a - -b + float(c) / 2.0;'));
  assert.deepEqual(tokens(say(tokens('int i = - 1; uint u = 3u; bool on = ! off && a <= b;'))), tokens('int i = - 1; uint u = 3u; bool on = ! off && a <= b;'));
});

test('only what the conditions leave is there', () => {
  const text = (more) => `${more}
#ifdef USE_MAP
  a;
#else
  b;
#endif
#if defined( USE_FOG ) && NUM_LIGHTS > 2
  c;
#elif defined( USE_FOG )
  d;
#endif
#ifndef USE_MAP
  #if 0
    e;
  #endif
  f;
#endif`;
  assert.equal(lines(text('')), say(tokens('b; f;')));
  assert.equal(lines(text('#define USE_MAP\n#define USE_FOG\n#define NUM_LIGHTS 4')), say(tokens('a; c;')));
  assert.equal(lines(text('#define USE_FOG\n#define NUM_LIGHTS 2')), say(tokens('b; d; f;')));
  assert.equal(lines(text('#define USE_MAP\n#undef USE_MAP')), say(tokens('b; f;')));
});

test('names and little functions of the preprocessor are written out, also one in the other', () => {
  assert.equal(lines('#define PI 3.14\n#define HALF_PI ( PI * 0.5 )\nfloat a = HALF_PI;'), say(tokens('float a = ( 3.14 * 0.5 );')));
  assert.equal(lines('#define saturate( a ) clamp( a, 0.0, 1.0 )\nx = saturate( dot( n, saturate( l ) ) );'), say(tokens('x = clamp( dot( n, clamp( l, 0.0, 1.0 ) ), 0.0, 1.0 );')));
  assert.equal(lines('#define pow2( x ) ( x * x )\nfloat pow2 = 1.0; y = pow2;'), say(tokens('float pow2 = 1.0; y = pow2;')), 'a function without its brackets is only a name');
  assert.equal(lines('#define ADD( a, b ) a + b\nz = ADD( f( 1, 2 ), g );'), say(tokens('z = f( 1, 2 ) + g;')), 'a comma in brackets divides nothing');
});

test('the lines that have to stand first stay whole: version, extensions', () => {
  const { heads, tokens: list } = live('#version 300 es\n#extension GL_OES_x : enable\nprecision highp float;\nvoid main(){}');
  assert.ok(heads.some((h) => h.startsWith('#version 300 es')));
  assert.ok(heads.some((h) => h.includes('GL_OES_x')));
  assert.equal(say(list), say(tokens('precision highp float; void main(){}')));
});

test('a body is a tree of statements; an else belongs to its if, and a loop or a branch without brackets has one statement', () => {
  const tree = statements(tokens('float a = 1.0; if ( a > b ) { c; d; } else if ( e ) f; else { g; } for ( int i = 0; i < 4; i ++ ) h += i; { k; }'));
  assert.deepEqual(tree.map((n) => n.kind), ['say', 'if', 'loop', 'block']);
  const [, branch, loop, block] = tree;
  assert.equal(branch.parts[0].length, 2);
  assert.equal(branch.parts[1].length, 1);
  assert.equal(branch.parts[1][0].kind, 'if');
  assert.equal(branch.parts[1][0].parts[1].length, 1);
  assert.equal(loop.head, say(tokens('for ( int i = 0; i < 4; i ++ )')));
  assert.equal(loop.parts[0].length, 1);
  assert.equal(block.parts[0].length, 1);
});

test('what a statement declares: its names, their type and what they begin with', () => {
  const of = (text) => declared(statements(tokens(text))[0]);
  assert.deepEqual(of('vec3 n = normalize( v ), m;').map(({ name, type }) => [type, name]), [['vec3', 'n'], ['vec3', 'm']]);
  assert.equal(of('const float x = 2.0;')[0].constant, true);
  assert.equal(of('PhysicalMaterial material;')[0].type, 'PhysicalMaterial');
  assert.equal(of('float w[ 4 ];')[0].size.replace(/\s/g, ''), '[4]');
  for (const none of ['a = b;', 'a.x += 2.0;', 'foo( a, b );', 'return a;', 'discard;', 'i ++;']) assert.ok(!of(none)?.length, none);
});

test('the parts of a text: what it takes, gives and does', () => {
  const list = parts(tokens('precision highp float; uniform sampler2D map; uniform vec3 lights[ 4 ]; in vec2 vUv; flat in int vKind; layout(location = 0) out highp vec4 pc; const float E = 2.7; struct S { vec3 a; float b; }; float one( const in vec3 v ); float one( const in vec3 v ) { return v.x; } void main() { pc = vec4( one( vec3( E ) ) ); }'));
  const kinds = list.map((p) => p.kind);
  for (const kind of ['precision', 'uniform', 'in', 'out', 'const', 'struct', 'prototype', 'function']) assert.ok(kinds.includes(kind), kind);
  assert.deepEqual(list.filter((p) => p.kind === 'uniform').map((p) => p.name), ['map', 'lights']);
  assert.equal(list.find((p) => p.name === 'vKind').flat, true);
  assert.equal(say(list.find((p) => p.kind === 'function' && p.name === 'main').inside), say(tokens('pc = vec4( one( vec3( E ) ) );')));
});
