// Places all over the city, away from the waterfront drive, where a band and other street acts stand beside the road, so
// that the quieter parts have something to meet too (owner, 2026-12-24). place-street-acts.mjs finds the open ground near
// each point; `at` is its middle in the game's metres.
const toLocal = (lat, lon) => [(lon + 122.3937) * 88075.7734, -(lat - 37.7955) * 110992.5853];

export const TOWN = [
  ['Union Square', 37.7879, -122.4075, ['brass-band', 'balloon-seller', 'bucket-drummers']],
  ['Civic Center', 37.7793, -122.418, ['fiddlers', 'market-stand', 'market-stand', 'market-stand', 'juggler']],
  ['Washington Square', 37.8008, -122.41, ['busker-duo', 'balloon-seller']],
  ['Portsmouth Square', 37.7948, -122.4053, ['busker', 'tour-group']],
  ['Japantown', 37.7852, -122.4297, ['street-dancers', 'cart-line']],
  ['Castro', 37.7643, -122.4332, ['street-dancers', 'balloon-seller']],
  ['Dolores Park', 37.7597, -122.427, ['steel-pan', 'juggler']],
  ['24th Street, Mission', 37.7522, -122.4184, ['brass-band', 'cart-line']],
  ['16th Street, Mission', 37.765, -122.4196, ['bucket-drummers', 'street-dancers']],
  ['Hayes Valley', 37.7764, -122.4244, ['busker-duo', 'cart-line']],
  ['Haight Street', 37.769, -122.453, ['busker', 'juggler']],
  ['Ballpark', 37.7785, -122.3895, ['brass-band', 'cart-line']],
  ['South Park', 37.7817, -122.394, ['busker-duo', 'cart-line']],
  ['Jackson Square', 37.7968, -122.403, ['busker', 'tour-group']],
  ['Lafayette Park', 37.7916, -122.4275, ['fiddlers', 'steps-friends']],
  ['Alta Plaza', 37.7912, -122.4376, ['busker', 'tour-group']],
  ['Duboce Park', 37.7695, -122.433, ['steel-pan', 'juggler']],
  ['Precita Park', 37.747, -122.411, ['bucket-drummers', 'balloon-seller']],
  ['Inner Sunset', 37.764, -122.466, ['busker', 'cart-line']],
  ['Ocean Beach', 37.76, -122.51, ['steel-pan', 'steps-friends']],
  ['West Portal', 37.7405, -122.466, ['busker-duo', 'balloon-seller']],
  ['Potrero Hill', 37.7625, -122.397, ['busker', 'steps-friends']],
  ['Dogpatch', 37.76, -122.3885, ['street-dancers', 'market-stand', 'market-stand', 'market-stand']],
  ['Bernal Heights', 37.739, -122.417, ['fiddlers', 'juggler']],
  ['Glen Park', 37.733, -122.4335, ['busker-duo', 'steps-friends']],
  ['Clement Street', 37.783, -122.464, ['busker', 'balloon-seller']],
  ['Fillmore', 37.784, -122.433, ['busker-duo', 'juggler']],
  ['Mission Bay', 37.7705, -122.39, ['steel-pan', 'cart-line']],
  ['Balboa Park', 37.7225, -122.443, ['bucket-drummers', 'cart-line']],
].map(([name, lat, lon, acts]) => ({ name, at: toLocal(lat, lon), acts }));
