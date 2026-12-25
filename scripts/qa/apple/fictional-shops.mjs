// Apple packaging only. The storefront layer joins these labels to the unchanged
// survey IDs at runtime. Keep this module out of the game and its web build.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

// Shared with the Apple signage pass. Spelling variants of a chain share a sign.
export const aliases = Object.freeze({
  'Blue Bottle Coffee': 'Green Bottle Coffee',
  'Blue Bottle': 'Green Bottle Coffee',
  'Starbucks Coffee': 'Northstar Roast',
  'Starbucks': 'Northstar Roast',
  'Walgreens': 'Harborwell Pharmacy',
  'CVS Pharmacy': 'Crestline Apothecary',
  'Philz Coffee': 'Switchyard Coffee',
  "Peet's Coffee": 'Ember Pier Coffee',
  'Safeway': 'Bayway',
  'Y Combinator': 'Harbor Foundry',
  'RH San Francisco': 'HF San Francisco',
  'Corgi Cafe': 'Pup & Cup Cafe',
  'Capital One Café': 'First Tide Café',
  'Heath Ceramics': 'Cove Ceramics',
  'Dandelion Chocolate': 'Wildflower Chocolate',
  'Bi-Rite Market': 'Bay Leaf Market',
  'Bi-Rite Creamery': 'Bay Leaf Creamery',
  'Green Apple Books': 'Green Pear Books',
  'Green Apple Bookstore': 'Green Pear Books',
  'Milliken and Company': 'Loom & Co',
  'Verve Coffee Roasters': 'Spray Coffee Roasters',
  'City Lights Booksellers': 'City Lamps Booksellers',
  'Vesuvio Cafe': 'Solstice Cafe',
  'Boudin': 'Bayrise',
  'Boudin Bakery': 'Bayrise Bakery',
  'Hillstone': 'Baystone',
  'Hillstone Restaurant': 'Baystone',
  'Tosca Cafe': 'Tenor Cafe',
  'Mission Bowling Club': 'Alley Bowling Club',
  "McDonald's": 'Copper Bell Burgers',
  "Trader Joe's": 'Skipper’s Pantry',
  'Subway': 'Tunnelwich',
  "O'Reilly Auto Parts": 'Sparkline Auto Parts',
  'Souvla': 'Cypress Spit Grill',
  'Extreme Pizza': 'Wildwheel Pizza',
  'T-Mobile': 'Kitewire Mobile',
  'Goodwill': 'Second Sail Thrift',
  'Pet Food Express': 'Paws & Provisions',
  'Petco': 'Wagwharf Pets',
  'KFC': 'Roost 49 Chicken',
  'Panda Express': 'Crane & Wok',
  'Burger King': 'Crown Pier Burgers',
  'Shake Shack': 'Malt & Buoy',
  'Taco Bell Cantina': 'Cactus Moon Cantina',
  "Papa John's": 'Dough Pilot Pizza',
  "Papa John's Pizza": 'Dough Pilot Pizza',
  "Denny's Restaurant": 'Beaconlight Diner',
  'Jamba': 'Sunrush Juice',
  'Patagonia': 'Timbercove Outfitters',
  'Chanel': 'Maison Ondelle',
  'Neiman Marcus': 'Alden & Rue',
  'Supercuts': 'Quickfin Cuts',
  'Mattress Firm': 'Dreamberth Beds',
  'Warby Parker': 'Lumaquay Optics',
  'Sunglass Hut': 'Sundeck Shades',
  'North Beach Pizza': 'Cable Hill Pizza',
  'Arsicault Bakery': 'Goldfinch Bakehouse',
  'The Coffee Movement': 'Cloudbreak Coffee',
  'Cole Hardware': 'Brassbolt Hardware',
  'Books Inc.': 'Inkline Books',
  'Bluestone Lane': 'Saltglass Café',
  'Tunnel Records': 'Underpass Vinyl',
  'Bar Darling': 'Bar Driftwood',
  'Bernal Cutlery': 'Knoll Cutlery',
  "Little Original Joe's": 'Little Golden Leo’s',
  'Marina Supermarket': 'Mistral Supermarket',
  'Saint Frank Coffee': 'Salt Wind Coffee',
});

const first = ('Amber Apricot Aspen Aster Birch Bramble Brass Briar Cedar Clay Cliff Cloud Clover Copper Coral Cypress Dawn Delta Drift Dune Elm Ember Fern Fig Finch Flint Fog Gale Glass Gold Hazel Honey Indigo Jade Kite Lake Lark Laurel Lemon Lilac Linden Maple Marble Mint Mist Moss Myrtle Oak Olive Opal Orchid Otter Paper Peach Pearl Pine Plum Poppy Quartz Raven Reed Ribbon River Rose Ruby Sage Salt Satin Silk Silver Slate Solar Sparrow Spruce Stone Sugar Summer Sun Swift Teal Terra Tide Velvet Violet Willow Wind Winter Wren').split(' ');
const last = ('Anchor Arch Bay Bell Bluff Boat Bloom Bridge Cove Crane Crest Crown Dock Drum Field Fox Gate Grove Gull Haven Heron Hill Isle Key Knoll Lantern Leaf Loft Marsh Mill Moon Nest Orchard Owl Park Pebble Pier Point Pond Port Post Quail Ridge Rock Sail Shell Shore Star Swan Vale View Wharf Wing Wood Yard').split(' ');
const endings = ('bank barrow bend brook by cape cliff coast croft dale fall field ford gate glen grove haven hill holt land lane ley line mere mist port ridge side stead stone vale view water well wick wild wood worth').split(' ');
const signs = {
  restaurant: ['Kitchen', 'Table', 'Grill', 'Bistro', 'Dining Room', 'Supper Club', 'Eatery', 'House', 'Diner'],
  'fast-food': ['Counter', 'Lunchbox', 'Deli', 'Bites', 'Grill', 'Sandwiches'],
  cafe: ['Coffee', 'Café', 'Roasters', 'Coffee Bar', 'Tea Room'],
  bar: ['Tavern', 'Bar', 'Taproom', 'Saloon', 'Lounge', 'Public House'],
  grocery: ['Market', 'Grocery', 'Pantry', 'Foods', 'Produce', 'Grocer'],
  'specialty-food': ['Provisions', 'Larder', 'Foods', 'Pantry'],
  liquor: ['Wines', 'Spirits', 'Bottle Shop', 'Cellars'],
  salon: ['Hair', 'Studio', 'Salon', 'Hair Studio', 'Beauty'],
  nails: ['Nails', 'Nail Spa', 'Nail Bar'],
  barber: ['Barbers', 'Cuts', 'Barbershop'],
  'personal-care': ['Spa', 'Bodywork', 'Beauty'],
  laundry: ['Cleaners', 'Washhouse', 'Laundry', 'Wash & Fold'],
  clothing: ['Atelier', 'Apparel', 'Clothiers', 'Threads', 'Outfitters'],
  retail: ['Mercantile', 'Goods', 'Trading Co.', 'Exchange'],
  hobby: ['Workshop', 'Hobbies', 'Supply', 'Collectibles'],
  florist: ['Flowers', 'Florist', 'Floral Co.'],
  pharmacy: ['Pharmacy', 'Apothecary', 'Health'],
  furniture: ['Interiors', 'Furnishings', 'Home'],
  auto: ['Motors', 'Auto', 'Auto Works'],
  hardware: ['Hardware', 'Supply', 'Tools'],
  electronics: ['Electronics', 'Wireless', 'Tech'],
  general: ['Goods', 'Variety', 'Emporium'],
  fuel: ['Fuel', 'Gas & Go'],
};

// Retain a recognizable trade when the survey only says e.g. "retail".
const trades = [
  [/pizz/i, 'Pizza'], [/sushi/i, 'Sushi'], [/ramen/i, 'Ramen'], [/noodle/i, 'Noodles'],
  [/dumpling/i, 'Dumplings'], [/taquer|taco/i, 'Tacos'], [/burger/i, 'Burgers'],
  [/pasta|trattoria/i, 'Trattoria'], [/oyster/i, 'Oyster Bar'], [/seafood/i, 'Seafood'],
  [/baker|boulanger|patisserie/i, 'Bakery'], [/donut|doughnut/i, 'Donuts'],
  [/creamery|icecream/i, 'Creamery'], [/chocolat/i, 'Chocolate'], [/juice/i, 'Juice'],
  [/coffee/i, 'Coffee'], [/taproom/i, 'Taproom'], [/sandwich/i, 'Sandwiches'],
  [/book/i, 'Books'], [/bike|bicycle|cyclery/i, 'Cycles'], [/jewel/i, 'Jewelers'],
  [/tattoo/i, 'Tattoo'], [/eyewear|optical/i, 'Optics'], [/vintage/i, 'Vintage'],
];

const key = text => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const curated = new Map(Object.entries(aliases).map(([name, sign]) => [key(name), sign]));
const chain = name => curated.has(name) ? '#' + curated.get(name) : name;

function makeSign(name, category, reserved) {
  const options = signs[category];
  if (!options) throw new Error('Unknown storefront category ' + category);
  const trade = trades.find(([pattern]) => pattern.test(name))?.[1];
  for (let attempt = 0; attempt < 256; attempt++) {
    const seed = createHash('sha256').update(name + '/' + attempt).digest();
    const a = first[seed[0] % first.length], b = last[seed[1] % last.length];
    const ending = endings[seed[1] % endings.length];
    if (a.toLowerCase() === ending || a === b) continue;
    const stem = seed[2] % 3 === 0 ? a + ending
      : a + (seed[2] % 3 === 1 ? ' & ' : ' ') + b;
    const sign = stem + ' ' + (trade ?? options[seed[3] % options.length]);
    if (sign.length <= 25 && !reserved.has(key(sign))) return sign;
  }
  throw new Error('No available fictional sign for ' + category);
}

/** Replace only directory labels. Sort groups before assigning names so JSON record order is immaterial. */
export function fictionalDirectory(directory, storefronts) {
  if (directory.fictionalNames === true) return directory;
  const categories = new Map(storefronts.storefronts.map(s => [s.id, s.category]));
  const groups = new Map();
  const originals = new Set();
  for (const [id, entry] of Object.entries(directory.names)) {
    const name = key(entry.name), category = categories.get(id);
    if (!name || !category) throw new Error('Invalid or unmatched storefront ' + id);
    originals.add(name);
    const group = chain(name);
    if (!groups.has(group)) groups.set(group, { preferred: curated.get(name), categories: [] });
    groups.get(group).categories.push(category);
  }

  const reserved = new Set([...originals, ...Array.from(curated.values(), key)]);
  const replacements = new Map();
  for (const name of [...groups.keys()].sort()) {
    const { preferred, categories } = groups.get(name);
    const sign = preferred && !originals.has(key(preferred))
      ? preferred : makeSign(name, categories.sort()[0], reserved);
    replacements.set(name, sign);
    reserved.add(key(sign));
  }
  const names = Object.fromEntries(Object.entries(directory.names).map(([id, entry]) =>
    [id, { ...entry, name: replacements.get(chain(key(entry.name))) }]));
  return { ...directory, names, fictionalNames: true };
}

/**
 * The street tables that the build packs for the start (waterfront/load-time/street-tables.mjs), as the App
 * Store edition carries them: files and texts in the same order, the shops with their invented names.
 */
export function fictionalTables(files, texts) {
  const at = files.indexOf('storefront-names.json');
  if (at < 0) return texts;
  const names = fictionalDirectory(JSON.parse(texts[at]), JSON.parse(texts[files.indexOf('storefronts.json')]));
  return texts.map((text, i) => i === at ? JSON.stringify(names) : text);
}

function replaceFile(file, bytes) {
  // Replace the directory entry rather than writing through a linked source asset.
  const staging = file + '.new-' + process.pid;
  writeFileSync(staging, bytes, { flag: 'wx' });
  renameSync(staging, file);
}

export function rewriteShopDirectory(builtSite) {
  const folder = join(realpathSync(builtSite), 'city-assets', 'tiles', 'sf');
  if (realpathSync(folder) !== folder) throw new Error('Expected a self-contained Apple build directory');
  const file = join(folder, 'storefront-names.json');
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const output = fictionalDirectory(read(file), read(join(folder, 'storefronts.json')));
  const bytes = Buffer.from(JSON.stringify(output) + '\n');
  // (The packed street tables get the same names from fictionalTables.) Some build modes have precompressed siblings.
  for (const [suffix, compress] of [['.gz', gzipSync], ['.br', brotliCompressSync]]) {
    if (existsSync(file + suffix)) replaceFile(file + suffix, compress(bytes));
  }
  replaceFile(file, bytes);
  return Object.keys(output.names).length;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/qa/apple/fictional-shops.mjs <builtSite>');
  console.log('Apple fictional storefronts:', rewriteShopDirectory(process.argv[2]));
}
