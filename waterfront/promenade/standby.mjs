import { riderFileFor } from '../occupants/index.js';

// Garment colours sampled from the two rider maps. Use the existing adult
// morphs together, since the stock skirt also adds a badge and long hair.
const riders = {
  'models/crowd/Female_Adult_11.glb': {
    name: 'standby_dress', heightM: 1.7364, hair: 'black', skin: 2,
    weights: { build_slim: .5, curvy: .3, hair_bun: 1, skirt: 1 },
    top: '#211912', bottom: '#231610', shoes: '#281a14',
  },
  'models/crowd/Female_Adult_07.glb': {
    name: 'standby_jacket', heightM: 1.7226, hair: 'dark_brown', skin: 1,
    weights: { build_slim: .6, curvy: .35, hair_bun: .6 },
    top: '#312019', bottom: '#474d50', shoes: '#1a1310',
  },
};

// Register before building either VAT. Empty outfits keep these blends out
// of the ordinary walker deck. The baked adult stands 1.78 m tall at idle.
export function createStandbyLooks(meta, ids = []) {
  const selected = new Map();
  for (const id of ids) {
    const rider = riders[riderFileFor(id)];
    if (!rider) continue;
    const { name, weights, top, bottom, shoes, heightM } = rider;
    let variant = meta.variants.findIndex(v => v.id === name);
    if (variant === -1) {
      meta.palette.outfits[name] = { top, bottom, shoes, outer: top, accent: top, sole: shoes };
      variant = meta.variants.length;
      meta.variants.push({ id: name, label: name, model: 'adult', child: false, weights, outfits: [], heightScale: [1, 1] });
    }
    selected.set(id, { rider, variant, height: heightM / 1.78 });
  }
  return (vat, id) => {
    const look = selected.get(id);
    if (!look) return;
    const { rider, variant, height } = look;
    return { variant, height, palette: vat.palette.rowOf(rider.name, rider.hair, rider.skin) };
  };
}
