// node --test waterfront/look/coverage.spec-node.mjs
// The centred alpha-to-coverage ramp (look/coverage.js): it patches three's real chunk, only on multisampled
// levels, once; it gives the box-filtered coverage of a cut edge where three's ramp moves the edge half a pixel
// inward; and the mip-level alpha lifts of the palms and the street trees step aside where it is on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { THREE_RAMP, CENTRED_RAMP, CENTRED_DEFINE, centredCoverage, threeCoverage, coverageChunks, patchCoverage } from './coverage.js';
import { lookSettings, LOOK_LEVELS } from './settings.js';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const copy = () => ({ alphatest_fragment: T.ShaderChunk.alphatest_fragment, alphatest_pars_fragment: T.ShaderChunk.alphatest_pars_fragment });

test("three's installed chunk still has the ramp the patch replaces", () => {
  assert.ok(T.ShaderChunk.alphatest_fragment.includes(THREE_RAMP), 'three changed alphatest_fragment: review look/coverage.js');
  assert.ok(T.ShaderChunk.alphatest_fragment.includes('#ifdef ALPHA_TO_COVERAGE'));
});

test('the patch changes only the coverage branch and adds no uniform', () => {
  const before = copy();
  const after = coverageChunks(before);
  assert.ok(after);
  const test = after.alphatest_fragment;
  assert.ok(test.includes(CENTRED_RAMP) && !test.includes('smoothstep'));
  // the hard cut of materials without alpha to coverage is untouched
  assert.equal(test.replace(CENTRED_RAMP, THREE_RAMP), before.alphatest_fragment);
  assert.ok(test.includes('if ( diffuseColor.a < alphaTest ) discard;'));
  assert.ok(test.includes('if ( diffuseColor.a == 0.0 ) discard;'));
  // no division by zero: the width has a floor; nothing new to upload
  assert.match(CENTRED_RAMP, /max\( fwidth\( diffuseColor\.a \), 1e-4 \)/);
  const pars = after.alphatest_pars_fragment;
  assert.ok(pars.endsWith(before.alphatest_pars_fragment));
  assert.equal((pars.match(/uniform /g) ?? []).length, (before.alphatest_pars_fragment.match(/uniform /g) ?? []).length);
  // the define exists only in programs that have alpha to coverage
  assert.match(pars, new RegExp(`#ifdef ALPHA_TO_COVERAGE\\s*#define ${CENTRED_DEFINE}\\s*#endif`));
});

test('patched on multisampled levels only, once', () => {
  for (const id of LOOK_LEVELS) {
    const s = lookSettings(id), chunks = copy();
    const on = s.post && s.msaa > 0;
    assert.equal(patchCoverage(chunks, on), on, id);
    assert.equal(chunks.alphatest_fragment.includes(CENTRED_RAMP), on, id);
    if (!on) assert.deepEqual(chunks, copy(), `${id}: chunks untouched`);
  }
  assert.equal(lookSettings('low').post, false);
  assert.ok(lookSettings('medium').msaa > 0 && lookSettings('high').msaa > 0, 'Medium and High get it');
  const chunks = copy();
  assert.equal(patchCoverage(chunks, true), true);
  const once = { ...chunks };
  assert.equal(patchCoverage(chunks, true), false, 'a second call changes nothing');
  assert.deepEqual(chunks, once);
  assert.equal(coverageChunks({}), null);
});

// A straight cut edge across a row of pixels: alpha rises linearly by `slope` per pixel through the cut-off at x0.
// The true coverage of pixel i (centre i + 0.5) is the share of [i, i + 1] past x0.
function edge(slope, x0, cut = 0.42) {
  const rows = [];
  for (let i = -4; i < 4; i++) {
    const a = cut + slope * (i + 0.5 - x0);
    rows.push({ a, truth: Math.min(1, Math.max(0, i + 1 - x0)) });
  }
  return rows;
}

test('the centred ramp is the box-filtered coverage of a cut edge; three moves the edge half a pixel inward', () => {
  const cut = 0.42;
  for (const slope of [0.15, 0.3, 0.6]) {          // alpha change per pixel (fwidth): soft to sharp edges
    for (const x0 of [-0.3, 0, 0.25, 0.5, 0.9]) {
      let sumTruth = 0, sumCentred = 0, sumThree = 0, worst = 0;
      for (const { a, truth } of edge(slope, x0, cut)) {
        const c = centredCoverage(a, cut, slope), t = threeCoverage(a, cut, slope);
        worst = Math.max(worst, Math.abs(c - truth));
        assert.ok(t <= truth + 1e-12, 'three never covers more than the edge');
        sumTruth += truth; sumCentred += c; sumThree += t;
      }
      assert.ok(worst < 1e-9, `centred exact (slope ${slope}, x0 ${x0})`);
      assert.ok(Math.abs(sumCentred - sumTruth) < 1e-9);
      // three's ramp loses about half a pixel of coverage at every cut edge (0.5 on average over edge positions)
      const lost = sumTruth - sumThree;
      assert.ok(lost > 0.3 && lost < 0.7, `three loses about half a pixel (slope ${slope}, x0 ${x0}): ${lost}`);
    }
  }
  assert.equal(centredCoverage(cut, cut, 0.3), 0.5, 'a pixel centred on the cut is half covered');
});

test('no NaN or infinity for a flat alpha (fwidth 0) or extreme values', () => {
  for (const a of [0, 0.41999, 0.42, 0.42001, 1]) for (const fw of [0, 1e-9, 1e-4, 1, 50]) {
    const c = centredCoverage(a, 0.42, fw);
    assert.ok(Number.isFinite(c) && c >= 0 && c <= 1, `${a} ${fw}`);
  }
  assert.equal(centredCoverage(0.3, 0.42, 0), 0, 'flat alpha below the cut: a hard cut, as before');
  assert.equal(centredCoverage(0.5, 0.42, 0), 1);
});

test('the alpha lifts step aside where the ramp is centred, and keep their program keys', () => {
  const palm = read('src/render/palm-models.ts');
  const lift = palm.indexOf('0.35 * fcMip');
  assert.ok(lift > 0);
  const guard = palm.lastIndexOf(`#ifndef ${CENTRED_DEFINE}`, lift);
  assert.ok(guard > 0 && palm.indexOf('#endif', guard) > lift, 'palm lift inside #ifndef FC_COVERAGE_CENTRED');
  assert.ok(palm.includes('m.customProgramCacheKey = () => `fc-palm-leaf-shading-${leafUMax.toFixed(5)}`;'), 'palm program key unchanged');
  const foliage = read('src/render/foliage.ts');
  assert.ok(foliage.includes(`#if defined( USE_MAP ) && defined( FC_KEEP_COVERAGE ) && !defined( ${CENTRED_DEFINE} )`), 'street-tree lift guarded');
  assert.ok(foliage.includes('"sf-foliage-wind-v1" + (material.defines?.FC_KEEP_COVERAGE !== undefined ? "-cov" : "")'), 'foliage program key unchanged');
  // the shadow casters keep their lift: they have no alpha to coverage, so the define is absent there
  assert.ok(read('waterfront/look/index.js').includes('patchCoverage(T.ShaderChunk, s.post && s.msaa > 0)'));
});
