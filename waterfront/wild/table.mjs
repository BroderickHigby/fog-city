// The wild surprises of the city: one row each, plain data and one import. The rest is index.js and the file it loads.
//   x, z      where it lives            wake   its file and model load when the player is this near (m)
//   from      where the player is put beside it (the map's button, ?wild=<id>): on the street, facing it
export const WILD = Object.freeze([
  { id: 'trex', name: 'T. rex', place: 'Bison paddock', x: -9190, z: 2846, wake: 520, from: { x: -9060, z: 2921 }, color: '#e8663c', load: () => import('./trex.js') },
  { id: 'serpent', name: 'Sea monster', place: 'Ocean Beach', x: -10540, z: 3800, wake: 1250, far: 900, from: { x: -10252, z: 3600 }, color: '#3fb3a6', load: () => import('./serpent.js') },
  { id: 'ufo', name: 'UFO', place: 'Twin Peaks', x: -4747, z: 4772, wake: 620, from: { x: -4713, z: 4601 }, color: '#5fe0b0', load: () => import('./ufo.js') },
  { id: 'runaway', name: 'Runaway cable car', place: 'California St', x: -1240, z: 365, wake: 800, from: { x: -1420, z: 393 }, color: '#d3a640', load: () => import('./runaway.js') },
  { id: 'bigfoot', name: 'Bigfoot', place: 'Presidio woods', x: -7100, z: 60, wake: 700, from: { x: -7336, z: -146 }, color: '#a97c50', load: () => import('./bigfoot.js') },
  { id: 'whale', name: 'Giant whale', place: 'Golden Gate Bridge', x: -7250, z: -1700, wake: 1000, far: 800, from: { x: -6960, z: -1489 }, color: '#7fb4d6', load: () => import('./whale.js') },
  { id: 'plane', name: 'Old airmail plane', place: 'Crissy Field', x: -6080, z: -1010, wake: 900, far: 500, from: { x: -6498, z: -906 }, color: '#e0584f', load: () => import('./plane.js') },
]);
export const wildById = (id) => WILD.find((w) => w.id === id) ?? null;
