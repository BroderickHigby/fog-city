// Register ONLY for the iOS/macOS store bundles. All substitutions happen before
// bundling; the app ships ordinary strings, with no lookup table or extra fetch.
import { fileURLToPath } from 'node:url';
import { aliases } from './fictional-shops.mjs';

const waterfront = fileURLToPath(new URL('../../../waterfront/', import.meta.url)).replaceAll('\\', '/');
const ferry = 'south-waterfront/ferry-hall-nave.js';

function alias(name) {
  if (!Object.hasOwn(aliases, name)) throw Error('Missing Apple shop alias for ' + name);
  return aliases[name];
}

const spaced = name => name.toUpperCase().split('').join(' ').replaceAll('   ', '  ');
const little = alias("Little Original Joe's");
const bar = alias('Bar Darling');
const market = alias('Marina Supermarket');
const coffee = alias('Saint Frank Coffee');

// Only these modules and complete display strings are eligible. Do not replace
// arbitrary substrings in survey IDs, URLs, asset names, addresses or credits.
const labels = {
  'main.js': { Safeway: alias('Safeway') },
  'businesses/index.js': { RH: alias('RH San Francisco').split(' ')[0] },
  'businesses/pier-70/union-iron-works.js': { Y: alias('Y Combinator')[0] },
  'sights/views.mjs': {
    'City Lights Booksellers': alias('City Lights Booksellers'),
    'Vesuvio Cafe': alias('Vesuvio Cafe'),
    'Boudin at the Wharf': alias('Boudin') + ' at the Wharf',
    'Franciscan Crab Restaurant': 'Breakwater Crab Restaurant',
    'Only in San Francisco': 'Fog City Keepsakes',
    'Marina Supermarket': market,
    'SkyStar observation wheel': 'SkyRays observation wheel',
    'SkyStar boarding platform': 'SkyRays boarding platform',
  },
  'marina-restaurants/sites.mjs': {
    'Little Original Joe’s': little,
    'Bar Darling': bar,
    'Ristobar (former)': 'Tidehall (former)',
  },
  'marina-restaurants/index.js': {
    'O R I G I N A L': spaced(little.split(' ')[1]),
    'Joe’s': little.split(' ')[2],
    'M A R I N A': spaced(market.split(' ')[0]),
    mamanoko: 'soramaki',
    'Bar Darling': bar,
    'R I S T O B A R': 'T I D E H A L L',
    RISTOBAR: 'TIDEHALL',
  },
  'city-facades/mira/coffee.js': {
    'S A I N T  F R A N K': spaced(coffee.replace(/ Coffee$/, '')),
  },
  'south-waterfront/north-piers.js': { 'PIER 23 CAFE': 'SALTBOX CAFE' },
  'wharf-west/labels.js': {
    'CRAB STATION': 'CRAB DEPOT',
    "FISHERMAN'S GROTTO No. 9": 'SAILOR’S TABLE No. 9',
    "ALIOTO'S No. 8": 'COVE KITCHEN No. 8',
  },
  // The wheel's seven 3-D channel letters must use its existing glyph set.
  'pier45/skystar-boarding.js': { SKYSTAR: 'SKYRAYS' },
  'assets/radio/host/clips.js': {
    'Y Combinator': alias('Y Combinator'),
    'RH San Francisco': alias('RH San Francisco'),
    'Corgi Cafe': alias('Corgi Cafe'),
    'Capital One Café': alias('Capital One Café'),
  },
  [ferry]: {
    'Fog City Flea Trading Post': 'Lantern Row Mercantile',
    'Book Passage': 'Tidepool Books',
    'Lunette Cambodia': 'Lantern Noodles',
    'Nopa Fish': 'Jetty Fish',
    'Village Market': 'Reefside Foods',
    'Imperial Tea Court': 'Jade Mist Tea House',
    'Ferry Plaza Wine Merchant': 'Harbor Glass Wines',
    Delica: 'Drift Bento',
    'A16 La Pala': 'Deck Oven Pizza',
    'Acme Bread Company': 'Anchor Bread Co.',
    'Fatted Calf': 'Clover Butcher',
    'Epicurean Trader': 'Saltwind Trader',
    'Blue Bottle Coffee': alias('Blue Bottle Coffee'),
    Parachute: 'Canvas Coffee',
    Arquet: 'Arbor Quay',
    'Hog Island Oyster Company': 'Half Moon Oyster Co.',
    Benedetta: 'Maris Botanics',
    'Far West Fungi': 'Fogline Fungi',
    'Mariposa Baking Company': 'Mission Kite Baking Co.',
    'Recchiutti Confections': 'Ripple Confections',
    'Stonehouse California Olive Oil': 'Sun Bluff Olive Oil',
    'Bernal Cutlery': alias('Bernal Cutlery'),
    'Nash Bakes': 'Cove Bakes',
    'Bay Crossings': 'Channel News',
    'El Porteño Empanadas': 'Sol Empanadas',
    'Obour Foods': 'Golden Field Foods',
    'Tsar Nicoulai Caviar': 'Estuary Caviar',
    'Dandelion Chocolate': alias('Dandelion Chocolate'),
    'Heath Ceramics': alias('Heath Ceramics'),
    'Miette Patisserie': 'Petal Patisserie',
    'Humphry Slocombe': 'Polar Creamery',
    'The Frenchy Gourmet': 'Bistro Basket',
    'Ocean Malasada': 'Cloud Malasada',
    'Gott’s Roadside': 'Gull’s Roadside',
  },
};

// Keep each merchant's original menu and stock. The hall selects both by
// testing its displayed title. Generic category words survive the name swap.
const selectors = {
  '/Delica/': '/Bento/',
  '/Coffee|Parachute/': '/Coffee/',
  '/A16|Pizza/': '/Pizza/',
  '/Porteño/': '/Empanadas/',
  '/Bakes|Malasada|Miette/': '/Bakes|Malasada|Patisserie/',
  '/Lunette/': '/Noodles/',
  '/Slocombe|Milkshakes/': '/Creamery|Milkshakes/',
  '/Wine|Stonehouse/': '/Wine|Olive Oil/',
};

function replaceOne(code, path, token, replacement) {
  const start = code.indexOf(token);
  if (start < 0 || start !== code.lastIndexOf(token)) {
    throw Error('Expected one ' + token + ' in ' + path + ' for Apple signage');
  }
  return code.slice(0, start) + replacement + code.slice(start + token.length);
}

function transform(code, path) {
  if (path === 'businesses/sites.json' || path === 'businesses/indoor-tenants.json') {
    const records = JSON.parse(code);
    for (const record of records) {
      record.name = alias(record.name);
      if (record.location) record.location = record.location.replace('Levi Strauss headquarters', 'headquarters');
    }
    return JSON.stringify(records);
  }
  if (path === 'city-facades/catalog.json') {
    const records = JSON.parse(code);
    for (const { sight } of records) {
      if (sight.name === 'Edwin Klockars’ Blacksmith Shop') sight.name = 'Ember & Anvil Blacksmith Shop';
      else if (Object.hasOwn(aliases, sight.name)) sight.name = alias(sight.name);
    }
    return JSON.stringify(records);
  }
  if (!Object.hasOwn(labels, path)) return null;
  for (const [name, display] of Object.entries(labels[path])) {
    const literal = "'" + name + "'";
    code = replaceOne(code, path, code.includes(literal) ? literal : JSON.stringify(name), JSON.stringify(display));
  }
  if (path === ferry) {
    for (const [from, to] of Object.entries(selectors)) code = replaceOne(code, path, from, to);
  }
  return code;
}

export function fictionalSigns() {
  return {
    name: 'apple-fictional-signs',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!id.startsWith(waterfront)) return null;
      const result = transform(code, id.slice(waterfront.length));
      return result === null ? null : { code: result, map: null };
    },
  };
}
