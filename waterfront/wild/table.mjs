// The wild surprises of the city: one row each, plain data and one import. The rest is index.js and the file it loads.
//   x, z      where it lives            wake   its file and model load when the player is this near (m)
//   from      where the player is put beside it (the map's button, ?wild=<id>): on the street, facing it
export const WILD = Object.freeze([
  { id: 'trex', name: 'T. rex', place: 'Bison paddock', x: -9190, z: 2846, wake: 520, from: { x: -9060, z: 2921 }, color: '#e8663c', load: () => import('./trex.js') },
]);
export const wildById = (id) => WILD.find((w) => w.id === id) ?? null;
