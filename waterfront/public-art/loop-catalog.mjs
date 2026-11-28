// Organizer's On Display Now map, checked 2026-11-26. Locations are surveyed map pins.
import { toLocal } from '../../src/geo/project.ts';

export const LOOP_MAP = 'https://www.google.com/maps/d/u/0/viewer?mid=1kDqQMcpTsD7Sbgz4hJCAWOx-B5lytZE';

const catalog = [
  ["attempted-murder", "An Attempted Murder", "Jack Champion", "The Panhandle, San Francisco, CA", 37.7722903, -122.4474113, "jack-champion-an-attempted-murder"],
  ["tires-to-totems", "Le Retour des Soleils + From Tires To Totems", "Betsabeé Romero", "GG Park @ Conservatory Drive East", 37.7710055, -122.4568929, "traces-in-order-to-remember-le-retour-des-soleis"],
  ["the-jax", "Where's the Ball? The Jax", "The Misfit Toys, Mark Deem, Lead Artist", "In front of the Conservatory of Flowers - Golden Gate Park, San Francisco, CA", 37.7715087, -122.4587972, "mark-deem-wheres-the-ball-the-jax"],
  ["smile", "SMiLE", "Reuben Rude", "Golden Gate Park, JFK Promenade & 8th Ave", 37.7725597, -122.465308, "reuben-rude-wordplay-smile"],
  ["kind", "KiND", "Reuben Rude", "Golden Gate Park, JFK Promenade & 8th Ave", 37.7726169, -122.4664452, "reuben-rude-wordplay-kind"],
  ["marine-layer", "Marine Layer", "Miki Iwasaki", "Metson Lake, Golden Gate Park, San Francisco, CA", 37.767863, -122.4893948, "miki-iwasaki-marine-layer"],
  ["naga", "Naga", "Cjay Roughgarden, Stephanie Shipman, and Jacquelyn Scott", "GG Park @ Rainbow Falls", 37.7715777, -122.4780978, "naga"],
  ["rock-spinner", "Rock Spinner", "Zack Coffin", "Sunset Dunes in San Francisco, near the intersection of Great Highway & Lawton Street", 37.75654, -122.50919, "rock-spinner"],
  ["seed-of-self", "Seed of Self", "Kate Raudenbush", "The Panhandle West Entry, San Francisco, CA", 37.7715819, -122.45307, "kate-raudenbush-seed-of-self"],
  ["axis-mundi", "AXIS MUNDI", "HYBYCOZO", "Alamo Square, San Francisco, CA", 37.776325, -122.434835, "hybycozo-axis-mundi"],
  ["octavius", "Octavius", "Peter Hazel", "Sunset Dunes @ Sloat", 37.736122, -122.5063493, "octavius"],
  ["whispers-of-waste", "Whispers of Waste", "Zulu Heru", "India Basin Waterfront Park", 37.73253, -122.37556, "zulu-heru-whispers-of-waste"],
  ["launch-intention", "Launch Intention", "Griffin Loop", "Marina Green Triangle, San Francisco, CA", 37.805707, -122.434421, "griffin-loop-launch-intention"],
  ["unsafe-to-swim", "Unsafe to Swim", "Oleg Lobykin", "Lincoln Entrance SW, Golden Gate Park, San Francisco, CA", 37.76432, -122.51011, "oleg-lobykin-unsafe-to-swim"],
  ["desert-shark", "Desert Shark", "Peter Hazel", "Pier 45 Plaza, San Francisco", 37.8085182, -122.4156642, "desert-shark"],
  ["pulse-portal", "Pulse Portal", "Davis McCarty", "Pier 27, San Francisco", 37.8036578, -122.4011871, "pulse-portal"],
  ["got-framed", "Got Framed", "NiNo Alicea", "Pier 7, San Francisco", 37.79879, -122.39674, "got-framed"],
  ["coralee", "Coralee", "Dana Albany", "Pier 1/2, San Francisco", 37.7964321, -122.3946731, "coralee"],
  ["echoes", "Echoes – A Voice from Uncharted Waters", "Mathias Gmachl", "WETA Plaza, San Francisco", 37.79457, -122.39244, "echoes-a-voice-from-uncharted-waters"],
  ["corpus", "Corpus", "Michael Christian", "Pier 14, San Francisco", 37.793635, -122.3918992, "corpus"],
  ["hope-peace", "Hope/Peace", "Giuseppe Palumbo", "Pier 28, San Francisco, CA", 37.787391, -122.387466, "giuseppe-palumbo-hope-peace"],
  ["atabeys-treasure", "Atabey's Treasure", "NiNo Alicea", "Embarcadeo & Brannan Street Wharf, San Francisco", 37.7834115, -122.3877873, "atabeys-treasure"],
  ["measure-of-air", "The Measure of Air", "Michael Hansel", "Pier 52 Boat Launch, San Francisco, CA", 37.77176, -122.3864701, "michael-hansel-the-measure-of-air"],
  ["louis", "Louis", "DeWitt Godfrey", "Bayfront Park North, San Francisco", 37.76919, -122.38566, "louis"],
  ["runaway-machine", "Dr. Fisherian's Runaway Machine", "Chris Wollard and Kevin Conran", "Crane Cove , San Francisco", 37.7619469, -122.3874773, "dr-fisherians-runaway-machine"],
  ["bloom", "Bloom", "Michael Christian", "Heron's Head Park, San Francisco", 37.74012, -122.37653, "bloom"],
  ["individuality", "Individuality n. 1", "Dominic Panziera and Daniela Garofalo", "24th + Illinois, San Francisco", 37.75484, -122.38685, "dominic-panziera-and-daniela-garofalo-individuality-n1"],
  ["lips", "Lips", "fnnch", "South Beach Marina, San Francisco, CA", 37.7797222, -122.3877222, "fnnch-lips"],
  ["newclear-neural", "NewClear Neural", "Gazelle Dasti", "Bayview Gateway, San Francisco, CA", 37.746719, -122.386395, "ghazaleh-dasti-newclear-neural"],
];

export const LOOP_WORKS = Object.freeze(catalog.map(([id, title, artist, site, lat, lon, slug]) =>
  Object.freeze({ id, title, artist, site, lat, lon, ...toLocal(lat, lon), source: 'https://www.bigartloop.org/' + slug })));
