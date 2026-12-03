// Writes waterfront/bay-water/shore-distance.png from public/tiles/sf/boundary.json.
//   node waterfront/bay-water/bake-shore.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { SHORE_FIELD, bakeShoreDistance, encodeDistance, encodeGreyPng } from './shore.mjs';

const boundary = JSON.parse(readFileSync(new URL('../../public/tiles/sf/boundary.json', import.meta.url), 'utf8'));
const t0 = Date.now();
const dist = bakeShoreDistance(boundary);
const N = SHORE_FIELD.texels, bytes = new Uint8Array(N * N);
for (let k = 0; k < N * N; k++) bytes[k] = Number.isFinite(dist[k]) ? encodeDistance(dist[k]) : 255;
const png = encodeGreyPng(bytes, N, N);
writeFileSync(new URL('./shore-distance.png', import.meta.url), png);
console.log(`shore-distance.png: ${N} x ${N}, ${(png.length / 1024).toFixed(0)} KB, ${Date.now() - t0} ms`);
