// The colors a person's instanced figure (figures.js) wears so that nothing changes when the player walks up and
// the real body (near-bodies.js) takes over: area averages of the pictures of public/models/crowd, by body part.
// [hair, skin, chest, upper arm, legs, shoes, hair shape (figures.js hair0..2, 3 = none), bare: 'arms', 'forearms', 'calves']
const OUTFITS = {
  Female_Adult_01: ['#a48059', '#d5a38a', '#bf6a75', '#bd6e76', '#40525f', '#2a2a2c', 1, 'forearms'],
  Female_Adult_02: ['#4b352a', '#c8a694', '#b5b7ab', '#b7b8ac', '#1d2126', '#5b433a', 2, 'calves'],
  Female_Adult_03: ['#171310', '#cf9b84', '#88437d', '#bb8568', '#2b1f29', '#3f362d', 1, 'arms'],
  Female_Adult_05: ['#201813', '#c7907c', '#d0a098', '#daa89e', '#374c57', '#37302a', 1, ''],
  Female_Adult_07: ['#51392b', '#967261', '#2d1d17', '#2e1f19', '#474949', '#1f1714', 2, ''],
  Female_Adult_09: ['#473326', '#bd8e71', '#53483c', '#574b3e', '#201c17', '#473630', 2, ''],
  Female_Adult_11: ['#433219', '#a67a5e', '#342219', '#35231b', '#191413', '#2e211b', 2, 'calves'],
  Male_Adult_02: ['#291e17', '#c19883', '#a4907b', '#a6927d', '#25211b', '#584133', 0, ''],
  Male_Adult_03: ['#8f6856', '#9b7261', '#534c44', '#4e483f', '#1f1d1c', '#3a3a35', 3, ''],
  Male_Adult_04: ['#231b16', '#785642', '#272926', '#23241f', '#3b3428', '#8b8987', 0, ''],
  Male_Adult_06: ['#432f21', '#b6806a', '#a5302f', '#9d2c2a', '#292d2e', '#606366', 0, 'forearms'],
  Male_Adult_08: ['#312219', '#bf8972', '#8aa1b8', '#8ca3ba', '#262a30', '#1e1f1d', 0, 'forearms'],
  Male_Adult_10: ['#181009', '#b47a53', '#6b2320', '#773e3d', '#2a2a2a', '#807d78', 0, ''],
  Male_Adult_12: ['#2d1f17', '#755546', '#4c5157', '#353c45', '#65727a', '#a0a1a2', 0, ''],
};
const linear = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });

/** The figure's look for a body file, in the shape of figures.js lookFor(), or null for a file that is not here. */
export function outfitLook(file) {
  const o = OUTFITS[file.split('/').pop().replace('.glb', '')];
  if (!o) return null;
  const [hair, skin, torso, sleeve, pants, shoes] = o.slice(0, 6).map(linear), bare = o[7];
  return { hair, skin, torso, sleeve: bare === 'arms' ? skin : sleeve, pants, shoes, style: o[6],
    shortSleeve: bare === 'arms' || bare === 'forearms', skirt: bare === 'calves', shorts: false, skates: false };
}
