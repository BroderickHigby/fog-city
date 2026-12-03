import { rgb } from '../marina-landmarks/geometry.js';
import { BOULEVARD } from './boulevard-options.mjs';

const walls = ['#ddcfb1','#eadfcd','#d4b392','#c5c2b4','#ded5c9','#b3b9ad','#e7ddba',
  '#c3b5aa','#d7bcab','#b8c3c1','#d3caba','#ebe6de','#bdc0b3','#c4b099','#d9c4b5'];
const wood = ['#785648','#59483b','#493f3a','#856849','#644532','#655949','#503d32'];
const doors = ['#5a3930','#4e5950','#473d37','#3c5059','#665344','#4f443d','#394742'];
const trims = ['#eee4d1','#ded8ca','#e0d9c7','#d4c5ac','#f2eae1','#cbbdaa'];
const glazing = ['#52646a','#67797a','#536372','#687677','#5c6a6d','#596d72'];
// Marina Boulevard pass 3 (boulevard-options.mjs, BOULEVARD.fine): glass that mirrors the open sky over the
// Green, curtains behind it, and paint lifted to the row's real light creams, pinks and blues.
const skyGlazing = ['#7d94a6','#8a9faa','#778fa5','#8fa2ab','#8398a4','#7c93a3'];
const drapes = ['#f1ece0','#e9e1cf','#f4f1ea','#dcd6c8','#efe6d6','#e3ded3'];
const roofTile = ['#8d5141','#a45e45','#855044','#96614d','#7c4d3c'];
// Identifiable finishes in Figures 47 and 65 of SF Planning’s adopted Marina context
// statement, plus the documented material of 369 and the white stucco at 465.
const overrides = {
  101:'#e2e2dd',115:'#dedfdc',123:'#dddcd6',135:'#e4ddd0',
  181:'#d3c7b7',185:'#b5a18a',245:'#ded8c6',265:'#ddd9c7',271:'#c5c5c1',
  275:'#aaaeb0',283:'#a9887a',289:'#deded9',295:'#cbc7b8',301:'#ab927b',
  311:'#c6cfcd',345:'#d8d4ca',349:'#dfd1b3',351:'#e5dcc6',357:'#d7c5a9',
  363:'#e3dfd4',373:'#d9d0b9',377:'#d8c4a3',393:'#e8e4d9',425:'#c8c7bd',435:'#e8dfcd',
  445:'#ded3be',451:'#e2d9cc',453:'#ddc68d',475:'#c8b297',479:'#c0beb1',
  485:'#b29885',499:'#e4ddcc',501:'#e7e2d8',515:'#d6ab7e',525:'#ded5c9',
  537:'#ccd0c4',543:'#e1d8c5',555:'#d9d8ce',561:'#d6d5c8',565:'#c2b3a0',
  575:'#d8d5cb',585:'#d6dbd7',595:'#c9c3ac',653:'#ded7c9',663:'#c6c0af',
  669:'#e3d7bc',675:'#eae2d1',685:'#d8d7ba',691:'#e0d5b7',699:'#ac7d69',
  715:'#c19e84',725:'#c5c6bb',727:'#b7bcb4',731:'#bbc3b7',735:'#cfb781',
  745:'#d4c2a3',755:'#d7c9ae',761:'#cfbaa0',767:'#bbad99',777:'#ede2cb',
  805:'#b7b6ae',809:'#b8b4a7',815:'#bbafa8',821:'#b5afa3',827:'#b8aaa3',
  831:'#837f7a',839:'#c1c6bc',845:'#d5d2c7',
  137:'#dcbd81', 145:'#d2b78a',151:'#c68f77',155:'#bfc1b9',
  369:'#d8d3c9',455:'#d6c8ae',465:'#eee6d4',
  601:'#e1c792',611:'#eae6db',619:'#808176',627:'#ad897c',655:'#d6c5ac',
};
const choose = (a,n) => rgb(a[n % a.length]);

// Lift a documented wall colour toward the sunlit plaster of the photographs: the same hue, a little more
// chroma and value. A grey stays a grey; a cream, pink or ochre reads as one from the Green.
export function liftPaint(hex, { chroma = BOULEVARD.paint.chroma, value = BOULEVARD.paint.value } = {}) {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), hi = Math.max(...v), lo = Math.min(...v);
  const mean = (v[0] + v[1] + v[2]) / 3, gain = Math.min(value, .97 / Math.max(hi, .01));
  const out = v.map(x => Math.max(0, Math.min(1, (mean + (x - mean) * (hi - lo > .035 ? chroma : 1)) * gain)));
  return '#' + out.map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

export function finish(lot) {
  const fine = BOULEVARD.fine;
  const n = lot.seed, documented = overrides[lot.address] || walls[n % walls.length], base = fine ? liftPaint(documented) : documented;
  const siding = rgb(base);
  const scale = (c, factor) => c.map(v => v * factor);
  if (fine) {
    const glass = choose(skyGlazing, n >>> 4), trim = choose(trims, n >>> 2);
    return {
      wall: siding, plinth: scale(siding,.82), shadow: rgb('#4d4940'),
      trim, door: choose(doors,n >>> 3), wood: choose(wood,n >>> 1),
      // Garage doors on the row are painted to the house or left as stained wood: seldom darker than the wall.
      garage: n % 3 ? (n % 2 ? scale(siding,.9) : rgb('#e9e4d8')) : choose(wood,n >>> 1),
      sash: n % 5 ? choose(trims,n >>> 3) : rgb('#574f44'),
      glass, skyGlass: scale(glass,1.16),
      tile: choose(roofTile,n >>> 2), slate:rgb('#585756'), roof:rgb('#66625b'), rail:rgb('#33322e'),
      cedar:rgb('#926a4a'), seam:scale(siding,.72), stone:rgb('#b6a99a'),
      // Pass 3 extras: the switch `fine` turns the new window, roof and balcony detail on in model.js.
      fine: true, drape: choose(drapes, n >>> 1), sheer: rgb('#cfd6d8'), pot: rgb('#a8684e'),
      awning: rgb(['#2f4a3c','#7a2f2a','#27405e','#d8cfb8'][n % 4]), soffit: rgb('#5b4a3e'),
    };
  }
  return {
    wall: siding, plinth: scale(siding,.82), shadow: rgb('#4d4940'),
    trim: choose(trims, n >>> 2), door: choose(doors,n >>> 3), wood: choose(wood,n >>> 1),
    garage: n % 3 ? scale(siding,.67+(n%8)*.018) : choose(wood,n >>> 1),
    sash: n % 4 ? choose(trims,n >>> 3) : rgb('#574f44'),
    glass: choose(glazing,n >>> 4), skyGlass: scale(choose(glazing,n >>> 4),1.21),
    tile: choose(roofTile,n >>> 2), slate:rgb('#585756'), roof:rgb('#66625b'), rail:rgb('#494840'),
    cedar:rgb('#926a4a'), seam:scale(siding,.72), stone:rgb('#b6a99a'),
  };
}
