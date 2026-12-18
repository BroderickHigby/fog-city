// Postcard compare: baseline against candidate, view by view. Pure logic (diff, masks, verdicts)
// plus the files of a comparison: <out>/diff/<id>.png, report.md, results.json, sheet.jpg, all.jpg.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng, image } from './png.mjs';
import { cell, grid, writeJpeg } from './sheet.mjs';

export const LIMITS = Object.freeze({
  /** A pixel has changed when one colour channel moved by more than this (0..255). */
  threshold: 24,
  /**
   * Changed share of the unmasked pixels: under `same` is "same", at or over `much` is "much changed".
   * (Two captures of the same build differ by at most a few pixels, about 0.0003 %: 0.05 % is far above that.)
   */
  same: 0.0005,
  much: 0.025,
  /** Triangle change (share of the baseline count): at or over `trisChanged` is "changed", `trisMuch` "much changed". */
  trisChanged: 0.01,
  trisMuch: 0.2,
  /** Draw-call change: at or over `drawsChanged` (share) and 3 calls is "changed", `drawsMuch` "much changed". */
  drawsChanged: 0.02,
  drawsMuch: 0.2,
  /** "missing content": the candidate keeps under this share of the baseline's detail, or of its triangles. */
  detailKept: 0.5,
  trisKept: 0.4,
  /** The whole-view triangle budget: a candidate view over it fails the check. */
  triangleBudget: 3_000_000,
});
export const VERDICTS = Object.freeze(['same', 'changed', 'much changed', 'missing content']);

/** A mask (1 = not counted) from rectangles [x0, y0, x1, y1] in pixels of a width x height picture. */
export function maskOf(rects = [], width, height) {
  const m = new Uint8Array(width * height);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, Math.ceil(y1)); y++)
      m.fill(1, y * width + Math.max(0, Math.floor(x0)), y * width + Math.min(width, Math.ceil(x1)));
  }
  return m;
}

/**
 * Pixel difference of two equal-size pictures. Returns { changed, counted, share, maxDelta, diff }:
 * diff is the candidate in dim grey with changed pixels in red (brighter for a bigger change) and the
 * masked area in blue.
 */
export function pixelDiff(a, b, { threshold = LIMITS.threshold, mask = null } = {}) {
  if (a.width !== b.width || a.height !== b.height) throw Error(`size differs: ${a.width}x${a.height} and ${b.width}x${b.height}`);
  const n = a.width * a.height, diff = image(a.width, a.height);
  let changed = 0, counted = 0, maxDelta = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const d = Math.max(Math.abs(a.data[o] - b.data[o]), Math.abs(a.data[o + 1] - b.data[o + 1]), Math.abs(a.data[o + 2] - b.data[o + 2]));
    const grey = (b.data[o] * 0.3 + b.data[o + 1] * 0.59 + b.data[o + 2] * 0.11) * 0.35;
    if (mask?.[i]) { diff.data[o] = grey * 0.5; diff.data[o + 1] = grey * 0.5 + 40; diff.data[o + 2] = grey * 0.5 + 110; continue; }
    counted++;
    if (d > maxDelta) maxDelta = d;
    if (d > threshold) {
      changed++;
      const k = Math.min(1, 0.45 + d / 160);
      diff.data[o] = 255 * k; diff.data[o + 1] = 40 * k; diff.data[o + 2] = 40 * k;
    } else { diff.data[o] = diff.data[o + 1] = diff.data[o + 2] = grey; }
  }
  return { changed, counted, share: counted ? changed / counted : 0, maxDelta, diff };
}

/** Detail of a picture: the share of unmasked pixels with a luminance step over 12 to the right or below. */
export function detailOf(img, mask = null) {
  const { width: w, height: h, data } = img;
  const lum = (i) => data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  let edges = 0, counted = 0;
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    if (mask?.[i]) continue;
    counted++;
    const l = lum(i);
    if (Math.abs(l - lum(i + 1)) > 12 || Math.abs(l - lum(i + w)) > 12) edges++;
  }
  return counted ? edges / counted : 0;
}

const rel = (a, b) => (a ? (b - a) / a : b ? Infinity : 0);

/**
 * The verdict of one view from its measures:
 * { share, baseTris, candTris, baseDraws, candDraws, baseDetail, candDetail, missing } -> { verdict, reasons, overBudget }.
 */
export function verdictOf(m, limits = LIMITS) {
  const reasons = [];
  const overBudget = Number.isFinite(m.candTris) && m.candTris > limits.triangleBudget;
  if (overBudget) reasons.push(`over the triangle budget (${m.candTris.toLocaleString('en-US')} > ${limits.triangleBudget.toLocaleString('en-US')})`);
  if (m.missing) return { verdict: 'missing content', reasons: [m.missing, ...reasons], overBudget };
  const dTris = rel(m.baseTris, m.candTris), dDraws = rel(m.baseDraws, m.candDraws);
  if (Number.isFinite(m.baseTris) && m.candTris < m.baseTris * limits.trisKept) reasons.push(`triangles fell to ${(100 * m.candTris / m.baseTris).toFixed(0)} %`);
  if (m.baseDetail > 0 && m.candDetail < m.baseDetail * limits.detailKept && m.share >= limits.same) reasons.push(`detail fell to ${(100 * m.candDetail / m.baseDetail).toFixed(0)} %`);
  if (reasons.length > (overBudget ? 1 : 0)) return { verdict: 'missing content', reasons, overBudget };
  let level = 0;
  if (m.share >= limits.much) { level = 2; reasons.push(`${(100 * m.share).toFixed(2)} % of pixels changed`); }
  else if (m.share >= limits.same) { level = 1; reasons.push(`${(100 * m.share).toFixed(2)} % of pixels changed`); }
  if (Math.abs(dTris) >= limits.trisMuch) { level = 2; reasons.push(`triangles ${fmtPct(dTris)}`); }
  else if (Math.abs(dTris) >= limits.trisChanged) { level = Math.max(level, 1); reasons.push(`triangles ${fmtPct(dTris)}`); }
  const drawsMoved = Math.abs((m.candDraws ?? 0) - (m.baseDraws ?? 0));
  if (Math.abs(dDraws) >= limits.drawsMuch && drawsMoved >= 3) { level = 2; reasons.push(`draw calls ${fmtPct(dDraws)}`); }
  else if (Math.abs(dDraws) >= limits.drawsChanged && drawsMoved >= 3) { level = Math.max(level, 1); reasons.push(`draw calls ${fmtPct(dDraws)}`); }
  return { verdict: VERDICTS[level], reasons, overBudget };
}

export const fmtPct = (x) => (Number.isFinite(x) ? (x >= 0 ? '+' : '') + (100 * x).toFixed(1) + ' %' : 'new');
const fmtN = (n) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '-');

/** Exit code of a comparison: 1 when a view is "much changed" or "missing content", or over the triangle budget. */
export function exitCodeOf(results) {
  return results.some((r) => r.verdict === 'much changed' || r.verdict === 'missing content' || r.overBudget) ? 1 : 0;
}

/** Sort: worst verdict first, then the largest pixel change, then the largest triangle change. */
export function sortResults(results) {
  const rank = (v) => (v === 'new' ? -1 : VERDICTS.indexOf(v));
  return [...results].sort((a, b) => rank(b.verdict) - rank(a.verdict) || (b.share ?? 0) - (a.share ?? 0)
    || Math.abs(b.dTris ?? 0) - Math.abs(a.dTris ?? 0) || a.id.localeCompare(b.id));
}

function readCapture(dir) {
  const file = path.join(dir, 'capture.json');
  if (!existsSync(file)) throw Error('no capture.json in ' + dir);
  return JSON.parse(readFileSync(file, 'utf8'));
}
const readPicture = (dir, id) => { const f = path.join(dir, id + '.png'); return existsSync(f) ? decodePng(readFileSync(f)) : null; };

/**
 * Compare two capture folders. views: the view list with per-view masks (default: the candidate's own
 * recipe). Writes the comparison into `out` and returns { results, exitCode, report }.
 */
export function compareDirs({ baseline, candidate, out, views = null, limits = LIMITS, sheetWidth = 480 }) {
  const base = readCapture(baseline), cand = readCapture(candidate);
  const defs = new Map((views ?? cand.viewDefs ?? base.viewDefs ?? []).map((v) => [v.id, v]));
  const ids = [...new Set([...(base.order ?? Object.keys(base.views)), ...(cand.order ?? Object.keys(cand.views))])];
  mkdirSync(path.join(out, 'diff'), { recursive: true });
  const results = [], pictures = new Map();
  for (const id of ids) {
    const def = defs.get(id) ?? {}, b = base.views[id], c = cand.views[id];
    const r = { id, weather: def.weather ?? c?.weather ?? b?.weather, mask: def.mask ?? null, maskWhy: def.maskWhy ?? null,
      baseTris: b?.triangles, candTris: c?.triangles, baseDraws: b?.draws, candDraws: c?.draws };
    r.dTris = Number.isFinite(r.baseTris) && Number.isFinite(r.candTris) ? rel(r.baseTris, r.candTris) : null;
    r.dDraws = Number.isFinite(r.baseDraws) && Number.isFinite(r.candDraws) ? rel(r.baseDraws, r.candDraws) : null;
    const bi = b && !b.error ? readPicture(baseline, id) : null, ci = c && !c.error ? readPicture(candidate, id) : null;
    pictures.set(id, { bi, ci });
    if (!b) { Object.assign(r, { verdict: 'new', reasons: ['no baseline picture'], overBudget: (r.candTris ?? 0) > limits.triangleBudget }); results.push(r); continue; }
    if (!ci) { Object.assign(r, verdictOf({ missing: c?.error ? 'capture failed: ' + c.error.split('\n')[0] : 'no candidate picture' }, limits)); results.push(r); continue; }
    if (!bi) { Object.assign(r, { verdict: 'new', reasons: ['baseline picture missing'], overBudget: (r.candTris ?? 0) > limits.triangleBudget }); results.push(r); continue; }
    const mask = r.mask ? maskOf(r.mask, ci.width, ci.height) : null;
    const d = pixelDiff(bi, ci, { threshold: limits.threshold, mask });
    Object.assign(r, { share: d.share, changed: d.changed, counted: d.counted, maxDelta: d.maxDelta,
      baseDetail: detailOf(bi, mask), candDetail: detailOf(ci, mask), unsettled: Boolean(c.unsettled), errors: c.errors ?? [] });
    Object.assign(r, verdictOf(r, limits));
    writeFileSync(path.join(out, 'diff', id + '.png'), encodePng(d.diff));
    pictures.get(id).di = d.diff;
    results.push(r);
  }
  const sorted = sortResults(results), exitCode = exitCodeOf(results);
  const counts = Object.fromEntries([...VERDICTS, 'new'].map((v) => [v, results.filter((r) => r.verdict === v).length]));
  const over = results.filter((r) => r.overBudget);
  const lines = [
    '# Postcard check', '',
    `Baseline: \`${baseline}\` (captured ${base.capturedAt ?? '?'})  `,
    `Candidate: \`${candidate}\` (captured ${cand.capturedAt ?? '?'})  `,
    `Result: **${exitCode ? 'FAIL' : 'PASS'}** (exit code ${exitCode}). ` + [...VERDICTS, 'new'].filter((v) => counts[v]).map((v) => `${counts[v]} ${v}`).join(', ') + '.',
    over.length ? `Over the triangle budget (${fmtN(limits.triangleBudget)}): ${over.map((r) => `${r.id} (${fmtN(r.candTris)})`).join(', ')}.` : `No view is over the triangle budget (${fmtN(limits.triangleBudget)}).`,
    '',
    `A pixel counts as changed when a colour channel moves by more than ${limits.threshold} of 255. Same: under ${(100 * limits.same).toFixed(1)} % of pixels changed and triangles within ${(100 * limits.trisChanged).toFixed(0)} %. Much changed: ${(100 * limits.much).toFixed(1)} % or more of pixels, or triangles or draw calls ${(100 * limits.trisMuch).toFixed(0)} % or more. Missing content: no picture, or the detail or the triangles fell by half or more.`,
    'Pictures: `sheet.jpg` (baseline | candidate | difference for every view that is not "same"), `all.jpg` (every candidate view), `diff/<view>.png` (red: changed; blue: masked).',
    '',
    '| # | View | Weather | Verdict | Changed pixels | Triangles (baseline > candidate) | Draw calls | Why |',
    '|---:|---|---|---|---:|---|---|---|',
    ...sorted.map((r, i) => `| ${i + 1} | ${r.id} | ${r.weather ?? ''} | ${r.verdict}${r.overBudget ? ', over budget' : ''} | ${Number.isFinite(r.share) ? (100 * r.share).toFixed(3) + ' %' : '-'} | ${fmtN(r.baseTris)} > ${fmtN(r.candTris)} (${r.dTris === null ? '-' : fmtPct(r.dTris)}) | ${fmtN(r.baseDraws)} > ${fmtN(r.candDraws)} | ${(r.reasons ?? []).join('; ')}${r.mask ? `; masked: ${r.maskWhy ?? 'see postcards.json'}` : ''}${r.unsettled ? '; candidate not settled' : ''} |`),
    '',
  ];
  const report = lines.join('\n');
  writeFileSync(path.join(out, 'report.md'), report);
  writeFileSync(path.join(out, 'results.json'), JSON.stringify({ baseline, candidate, exitCode, counts, limits, results: sorted }, null, 1));
  // Sheets: the views that are not "same" (baseline | candidate | difference), and every candidate view.
  const colour = { same: [160, 220, 160], changed: [255, 210, 90], 'much changed': [255, 120, 90], 'missing content': [255, 80, 200], new: [140, 190, 255] };
  const flagged = sorted.filter((r) => r.verdict !== 'same');
  const rows = flagged.flatMap((r) => {
    const p = pictures.get(r.id), tag = `${r.id} ${r.verdict}${Number.isFinite(r.share) ? ' ' + (100 * r.share).toFixed(2) + '%' : ''}${r.dTris ? ' TRIS ' + fmtPct(r.dTris) : ''}`;
    return [cell(p.bi, sheetWidth, 'BASELINE ' + r.id), cell(p.ci, sheetWidth, 'CANDIDATE ' + r.id), cell(p.di ?? null, sheetWidth, tag, colour[r.verdict] ?? [235, 235, 235], r.verdict.toUpperCase())];
  });
  const sheet = writeJpeg(grid(rows, 3, { title: `POSTCARDS ${exitCode ? 'FAIL' : 'PASS'}: ${flagged.length} OF ${results.length} VIEWS NOT SAME` }), path.join(out, 'sheet.jpg'));
  const all = writeJpeg(grid(ids.map((id) => {
    const r = results.find((x) => x.id === id);
    return cell(pictures.get(id).ci, sheetWidth, `${id} ${r.verdict}`, colour[r.verdict] ?? [235, 235, 235]);
  }), 4, { title: `ALL ${ids.length} CANDIDATE VIEWS` }), path.join(out, 'all.jpg'));
  return { results: sorted, exitCode, report, counts, sheet, all };
}
