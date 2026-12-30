// What somebody wears from far away, when one figure is drawn for the whole crowd (view.js): the clothes, hair, skin and
// height of the real body that takes over near the camera. They used to come from a list of their own, and every walker
// changed clothes some 100 ft from the player.
import { characterFor } from '../../src/render/crowd-humans.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { outfitLook } from '../park-life/outfit-looks.mjs';
import { dyes, dyeSlot } from './wardrobe.mjs';

/** How the figure is built for each body file (morphs of humanoid-vat.json), and how tall the body stands (m). */
const BUILDS = {
  Female_Adult_01: [1.743, { build_slim: .5, curvy: .4, hair_long: .8 }],
  Female_Adult_02: [1.735, { build_slim: .4, curvy: .5, hair_bun: .8, skirt: 1 }],
  Female_Adult_03: [1.739, { build_slim: .6, curvy: .4, hair_long: .8 }],
  Female_Adult_05: [1.736, { build_slim: .5, curvy: .4, hair_long: .8 }],
  Female_Adult_07: [1.723, { build_slim: .6, curvy: .35, hair_bun: .6 }],
  Female_Adult_09: [1.735, { build_slim: .5, curvy: .4, hair_bun: .8 }],
  Female_Adult_11: [1.736, { build_slim: .5, curvy: .3, hair_bun: 1, skirt: 1 }],
  Male_Adult_02: [1.823, { build_slim: .2 }],
  Male_Adult_03: [1.807, { build_broad: .3, hair_none: 1 }],
  Male_Adult_04: [1.869, { build_broad: .2 }],
  Male_Adult_06: [1.831, { build_slim: .2 }],
  Male_Adult_08: [1.826, { build_slim: .2 }],
  Male_Adult_12: [1.807, { build_broad: .3 }],
};
/** The figure of the bake stands this tall at rest. */
const BAKED_M = 1.78;
const nameOf = (file) => file.split('/').pop().replace('.glb', '');
const hex = (rgb) => '#' + rgb.map((c) => Math.round(255 * Math.min(1, c <= .0031308 ? c * 12.92 : 1.055 * Math.max(0, c) ** (1 / 2.4) - .055)).toString(16).padStart(2, '0')).join('');
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A color of cloth (linear RGB) after the dye of src/render/crowd-avatar-compact.ts, which colors blue, red and magenta cloth only. */
export function dyed(c, dye) {
  if (!dye) return c;
  const [r, g, b] = c, cool = smoothstep(.012, .042, b - g), red = smoothstep(.01, .08, r - 5 * g) * smoothstep(-.005, .002, b - g);
  const light = .3 * r + .55 * g + .15 * b, k = Math.max(cool, red);
  return [dye.x, dye.y, dye.z].map((d, i) => c[i] + (light * d - c[i]) * k);
}

/** Adds a body for each file and a row of colors for each file in each dye. Before the figures are made: both tables are read then. */
export function registerFarLooks(meta) {
  const people = meta.palette.people ??= {}, tones = meta.palette.skinTones.map(luminance);
  for (const file of RIDER_FILES) {
    const name = nameOf(file), build = BUILDS[name], look = outfitLook(file);
    if (!build || !look) continue;
    looks.set(file, { variant: meta.variants.length, height: build[0] / BAKED_M, skin: nearest(tones, luminance(hex(look.skin))) });
    meta.variants.push({ id: 'as_' + name, label: name, model: 'adult', child: false, weights: build[1], outfits: [], heightScale: [1, 1] });
    dyes.forEach((dye, slot) => {
      const top = hex(dyed(look.torso, dye)), shoes = hex(look.shoes);
      people[name + slot] = { skin: hex(look.skin), hair: hex(look.hair), top, outer: top, accent: top, bottom: hex(dyed(look.pants, dye)), shoes, sole: shoes };
    });
  }
}
const looks = new Map();
function luminance(h) { return [1, 3, 5].reduce((sum, i, k) => sum + [.3, .55, .15][k] * parseInt(h.slice(i, i + 2), 16), 0); }
function nearest(list, value) { return list.reduce((best, v, i) => (Math.abs(v - value) < Math.abs(list[best] - value) ? i : best), 0); }

/** The far figure of person `id`: { variant, palette, height, skin }. `dressed`: the wardrobe dyes their clothes. */
export function farLook(vat, id, dressed) {
  const file = RIDER_FILES[characterFor(id, RIDER_FILES.length)], look = looks.get(file);
  return look ? { ...look, palette: vat.palette.rowOfPerson(nameOf(file) + (dressed ? dyeSlot(id) : 0)) } : null;
}

/**
 * The far figure on a phone or on Low. At most seven real bodies stand there, so nearly everybody stays a figure, and the dark
 * average colors of the real clothes would make a dark crowd: bright clothes, on the skin and the height of the real body.
 */
export function brightLook(vat, id, { outfit, hair, skin, height, variant }) {
  const own = farLook(vat, id, false);
  return { variant, height: own?.height ?? height, palette: vat.palette.rowOf(outfit, hair, own?.skin ?? skin) };
}
