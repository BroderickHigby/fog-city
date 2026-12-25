// The pictures of the street, for pack.mjs. All of them are layers of three stacks, so that the race changes no picture between
// two draws: 100 of 512 px and 126 of 256 px with colors, and 96 of 256 px with bumps. Those with the most to show get a layer; from the rest
// a thing takes the mean color at its place.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), LARGE = 100, SMALL = 126, BUMPS = 96, GRID = 16;
const toLight = (v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); // (from a picture's numbers to light)

/** shows: { colors, bumps }: Maps from a picture's id to how much of the view it covers. materials: those that are used. folder: for the layers on their way. */
export function packPictures(capture, shows, materials, folder) {
  const usable = (id) => capture.pictures.get(id)?.file, ranked = (all) => [...all].filter(([id]) => usable(id)).sort((a, b) => b[1] - a[1]), colors = ranked(shows.colors), bumps = ranked(shows.bumps);
  const isLarge = ([id, much]) => { const { w, h } = capture.pictures.get(id); return Math.max(w, h) > 256 && much > .25; }, large = colors.filter(isLarge).slice(0, LARGE), some = new Set(large);
  const stacks = { a: large, b: colors.filter((it) => !some.has(it)).slice(0, SMALL), n: bumps.filter(([, much]) => much > .1).slice(0, BUMPS) };
  const file = (id) => ({ file: `${capture.dir}/pictures/${id}.png`, flip: capture.pictures.get(id).flipY }), layers = [], means = new Map();
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, all] of Object.entries(stacks)) for (const [id] of all) layers.push({ ...file(id), out: `${folder}/${name}-${id}.webp`, px: name === 'a' ? 512 : 256, color: name !== 'n' });
  // (in the race's files layer 0 is plain; the small ones begin at 129)
  const colorLayer = new Map([...stacks.a.map(([id], i) => [id, i + 1]), ...stacks.b.map(([id], i) => [id, i + 129])]), bumpLayer = new Map(stacks.n.map(([id], i) => [id, i + 1]));
  for (const { maps } of materials) for (const id of [maps.roughnessMap, maps.metalnessMap, colorLayer.has(maps.map) ? null : maps.map]) if (id && usable(id)) means.set(id, null);
  const made = JSON.parse(execFileSync('python3', [path.join(HERE, 'pictures.py')], { input: JSON.stringify({ layers, means: [...means.keys()].map(file), grid: GRID }), maxBuffer: 1 << 28 }));
  [...means.keys()].forEach((id, i) => means.set(id, made[i]));
  /** The mean of a picture around (u, v), as [r, g, b, a] in bytes. */
  const mean = (id, u, v) => { const cell = (t) => Math.min(GRID - 1, Math.floor((t - Math.floor(t)) * GRID)); return means.get(id)[cell(v) * GRID + cell(u)]; };

  return {
    counts: { colors: colors.length, large: stacks.a.length, small: stacks.b.length, bumps: stacks.n.length },
    /** What the three corners of a triangle show. uvs: six numbers or null; colors: twelve. { uv, layer, bump, rough, metal, colors } */
    dress(m, uvs, colors) {
      const it = { uv: [0, 0, 0, 0, 0, 0], layer: 0, bump: 0, rough: m.rough ?? 1, metal: m.metal ?? 0, colors }, picture = capture.pictures.get(m.maps.map ?? m.maps.normalMap);
      if (picture && uvs) {
        const edge = (v, wrap) => (wrap === 1001 ? Math.min(.998, Math.max(.002, v)) : v); // (1001: the picture does not repeat)
        for (let k = 0; k < 6; k += 2) { it.uv[k] = edge(uvs[k] * picture.repeat[0] + picture.offset[0], picture.wrapS); it.uv[k + 1] = edge(uvs[k + 1] * picture.repeat[1] + picture.offset[1], picture.wrapT); }
        const u = (it.uv[0] + it.uv[2] + it.uv[4]) / 3, v = (it.uv[1] + it.uv[3] + it.uv[5]) / 3, { map, normalMap, roughnessMap, metalnessMap } = m.maps;
        for (let k = 0; k < 6; k += 2) { it.uv[k] -= Math.floor(u); it.uv[k + 1] -= Math.floor(v); }
        if (colorLayer.has(map)) it.layer = colorLayer.get(map);
        else if (means.has(map)) { const tone = mean(map, u, v).map((c) => toLight(c / 255)); it.colors = colors.map((c, i) => (i % 4 === 3 ? c : c * tone[i % 4])); }
        it.bump = bumpLayer.get(normalMap) ?? 0;
        if (means.has(roughnessMap)) it.rough *= mean(roughnessMap, u, v)[1] / 255;
        if (means.has(metalnessMap)) it.metal *= mean(metalnessMap, u, v)[2] / 255;
      }
      if (/Basic/.test(m.type)) { it.rough = 1; it.metal = 0; }
      return it;
    },
    /** { bytes: street-pictures.bin, list: its part of street-list.json } */
    file() {
      const parts = [], list = {}; let at = 0, next = 0;
      for (const [name, all] of Object.entries(stacks)) list[name] = { px: name === 'a' ? 512 : 256, layers: all.map(() => { const bytes = fs.readFileSync(layers[next++].out); parts.push(bytes); at += bytes.length; return [at - bytes.length, bytes.length]; }) };
      return { bytes: Buffer.concat(parts), list };
    },
  };
}
