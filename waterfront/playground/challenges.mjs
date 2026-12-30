// Playground (sticky plan S4, "the freedom part"): the open-world jobs and challenges placed round the
// city. Data only, plus the pure functions that turn it into points in the game's frame. No DOM, no
// three.js. The city is open from the start (owner, 2026-11-29): every challenge is there at once.
//
// The kinds (jump, trial, delivery, drift, trap, photo, and what comes after): one module each in kinds/,
// listed in kinds/index.mjs. This file keeps the first 43 challenges and the districts. The rest of the city's
// things to do are in areas/ (one module per part of town).
//
// People are never hurt: a run in which the car touches a person ends with no score (index.js).
import { toLocal } from '../../src/geo/project.ts';
import { SIGHT } from './kinds/photo.mjs';

import { KIND_CHALLENGES } from './kinds/index.mjs';
import { AREA_CHALLENGES, AREA_DISTRICTS, AREA_SIGHTS } from './areas/index.mjs';

// (the kinds' own parts, by their old names: the specs read them from this file)
export { KINDS, RULES, resolveChallenge } from './kinds/index.mjs';
export { forward } from './kinds/shared.mjs';

/** The ten districts (plus Nob Hill) and the main sight of each: the plan's "within 300 m" is measured from it. */
export const DISTRICTS = Object.freeze([
  { id: 'embarcadero', name: 'The Embarcadero', sight: 'Ferry Building', lat: 37.7954, lon: -122.3937 },
  { id: 'wharf', name: 'Fisherman\'s Wharf', sight: 'Pier 39', lat: 37.8087, lon: -122.4098 },
  { id: 'telegraph', name: 'Telegraph Hill', sight: 'Coit Tower', lat: 37.8024, lon: -122.4058 },
  { id: 'russian', name: 'Russian Hill', sight: 'Lombard Street', lat: 37.8021, lon: -122.4187 },
  { id: 'marina', name: 'The Marina', sight: 'Palace of Fine Arts', lat: 37.8029, lon: -122.4484 },
  { id: 'presidio', name: 'The Presidio', sight: 'Crissy Field', lat: 37.8040, lon: -122.4560 },
  { id: 'ggp', name: 'Golden Gate Park', sight: 'Conservatory of Flowers', lat: 37.7726, lon: -122.4603 },
  { id: 'soma', name: 'SoMa', sight: 'Oracle Park', lat: 37.7786, lon: -122.3893 },
  { id: 'civic', name: 'Civic Center', sight: 'City Hall', lat: 37.7793, lon: -122.4192 },
  { id: 'alamo', name: 'Alamo Square', sight: 'The Painted Ladies', lat: 37.7763, lon: -122.4329 },
  { id: 'nob', name: 'Nob Hill', sight: 'Grace Cathedral', lat: 37.7919, lon: -122.4135 },
].map((d) => Object.freeze({ ...d, ...toLocal(d.lat, d.lon) })));

/**
 * Districts beyond the first eleven, for the challenges a kind brings itself (kinds/README.md). They are not
 * held to the plan's "three things within 300 m of the main sight" (placement.spec-node.mjs asks that of
 * DISTRICTS only), so a new part of town can start with one thing to do.
 */
export const MORE_DISTRICTS = Object.freeze([
  { id: 'bernal-heights', name: 'Bernal Heights', lat: 37.7405, lon: -122.4161 },
  { id: 'castro-upper-market', name: 'Castro/Upper Market', lat: 37.7625, lon: -122.4367 },
  { id: 'inner-sunset', name: 'Inner Sunset', lat: 37.7575, lon: -122.4618 },
  { id: 'lincoln-park', name: 'Lincoln Park', lat: 37.7847, lon: -122.5019 },
  { id: 'noe-valley', name: 'Noe Valley', lat: 37.7491, lon: -122.4344 },
  { id: 'potrero-hill', name: 'Potrero Hill', lat: 37.7583, lon: -122.3928 },
  { id: 'presidio-heights', name: 'Presidio Heights', lat: 37.7866, lon: -122.4511 },
].map((d) => Object.freeze({ ...d, ...toLocal(d.lat, d.lon) })));
/** Every district of the Playground: the first eleven, MORE_DISTRICTS, then the areas' (areas/README.md). */
export const ALL_DISTRICTS = Object.freeze([...DISTRICTS, ...MORE_DISTRICTS, ...AREA_DISTRICTS]);

/** The sights as map landmarks: a short name and the place in the game's frame. */
export const LANDMARKS = Object.freeze([...Object.values(SIGHT), ...AREA_SIGHTS].map((s) => Object.freeze({ name: s.name.replace(/ (clock tower|gate|crab sign|bends|rotunda|tower|dome)$/, ''), ...toLocal(s.lat, s.lon) })));

/**
 * Every challenge. Points: `at` {lat, lon} or {x, z} (local metres). Jumps: `crest` and `heading` (compass
 * bearing of travel), `runUp` m before the crest (the start marker), `par` the jump distance in m the
 * game's car reached from that run-up in the test (gold). Trials: road `stops` (race/courses.mjs format).
 */
export const CHALLENGES = Object.freeze([
  // ---------------- The Embarcadero (Ferry Building)
  { id: 'tt-ferry-pier39', kind: 'trial', district: 'embarcadero', name: 'Ferry Building to Pier 39',
    line: 'Up The Embarcadero, piers on your right. Beat the clock to Pier 39.',
    stops: [['n54151000', 'Ferry Building'], ['n25475000', 'Pier 39']] },
  { id: 'trap-embarcadero', kind: 'trap', district: 'embarcadero', name: 'Embarcadero speed trap',
    line: 'Through the camera at Pier 7 as fast as your car goes.', gate: { lat: 37.7992, lon: -122.3978 }, heading: 5.653, runUp: 330 },
  { id: 'photo-embarcadero', kind: 'photo', district: 'embarcadero', name: 'Waterfront postcards',
    line: 'Frame the clock tower, the Bay Bridge and the Transamerica Pyramid.', at: { lat: 37.79504, lon: -122.39436 },
    targets: ['ferry', 'bayBridge', 'transamerica'] },
  { id: 'deliver-ferry', kind: 'delivery', district: 'embarcadero', name: 'Farmers market run',
    line: 'Five crates from the Ferry Building market. Stop at each gold marker.', at: { lat: 37.79413, lon: -122.39528 } },
  // ---------------- Fisherman's Wharf (Pier 39)
  { id: 'tt-pier39-ghirardelli', kind: 'trial', district: 'wharf', name: 'Pier 39 to Ghirardelli',
    line: 'Beach St, Mason St, North Point St: to the chocolate sign.',
    stops: [['n25477000', 'Pier 39'], ['n26704000', 'Ghirardelli Square']] },
  { id: 'drift-beach', kind: 'drift', district: 'wharf', name: 'Beach Street drift',
    line: 'Slide the corners round Pier 39. Points only inside the ring.', at: { lat: 37.80687, lon: -122.41123 }, radius: 75 },
  { id: 'photo-wharf', kind: 'photo', district: 'wharf', name: 'Wharf postcards',
    line: 'The Pier 39 gate, the crab sign and Alcatraz out in the bay.', at: { lat: 37.80808, lon: -122.40922 },
    targets: ['pier39', 'wharfSign', 'alcatraz'] },
  { id: 'deliver-wharf', kind: 'delivery', district: 'wharf', name: 'Sourdough run',
    line: 'Five bread bowls, still warm. Stop at each gold marker.', at: { lat: 37.80685, lon: -122.41385 } },
  // ---------------- Telegraph Hill (Coit Tower)
  { id: 'tt-coit-ferry', kind: 'trial', district: 'telegraph', name: 'Coit Tower to the Ferry Building',
    line: 'Down the hill, across Broadway, along the water.',
    stops: [['n25339000', 'Coit Tower'], ['n24842000', 'Washington Square'], ['n54151000', 'Ferry Building']] },
  { id: 'jump-green', kind: 'jump', district: 'telegraph', name: 'Green Street jump', street: 'Green St',
    line: 'East on Green St, flat out over the crest. Land it straight.', crest: { x: -979.7, z: -502.8 }, heading: 1.411, runUp: 120, par: 14 },
  { id: 'jump-vallejo', kind: 'jump', district: 'telegraph', name: 'Vallejo Street jump', street: 'Vallejo St',
    line: 'West on Vallejo St, the hill throws you at the top.', crest: { x: -968.8, z: -398.4 }, heading: -1.73, runUp: 170, par: 8 },
  { id: 'photo-telegraph', kind: 'photo', district: 'telegraph', name: 'Telegraph Hill postcards',
    line: 'Coit Tower, the Bay Bridge and the Pyramid from the hill.', at: { lat: 37.8008, lon: -122.4066 },
    targets: ['coit', 'bayBridge', 'transamerica'] },
  // ---------------- Russian Hill (Lombard Street)
  { id: 'jump-greenwich', kind: 'jump', district: 'russian', name: 'Greenwich Street jump', street: 'Greenwich St',
    line: 'West on Greenwich St. The street drops away at the crest.', crest: { x: -2169.9, z: -632.6 }, heading: -1.728, runUp: 120, par: 10 },
  { id: 'jump-chestnut', kind: 'jump', district: 'russian', name: 'Chestnut Street jump', street: 'Chestnut St',
    line: 'East up Chestnut St. The biggest air on Russian Hill.', crest: { x: -2470.6, z: -793.8 }, heading: 1.419, runUp: 170, par: 24 },
  { id: 'jump-jones', kind: 'jump', district: 'russian', name: 'Jones Street jump', street: 'Jones St',
    line: 'South on Jones St, a long run up and a clean landing.', crest: { x: -1944.8, z: -468.3 }, heading: 2.988, runUp: 230, par: 13 },
  { id: 'drift-lombard', kind: 'drift', district: 'russian', name: 'Lombard Street bends',
    line: 'Eight bends, slow and sideways. Points only inside the ring.', at: { lat: 37.80213, lon: -122.41876 }, radius: 80, minSpeed: 4 },
  { id: 'tt-lombard-fortmason', kind: 'trial', district: 'russian', name: 'Lombard Street to Fort Mason',
    line: 'Down Hyde St, west on Bay St, to the old piers.',
    stops: [['n25565000', 'Lombard St'], ['n26759000', 'Fort Mason']] },
  { id: 'photo-russian', kind: 'photo', district: 'russian', name: 'Russian Hill postcards',
    line: 'The Lombard bends, Coit Tower and Alcatraz.', at: { lat: 37.8016, lon: -122.4195 },
    targets: ['lombard', 'coit', 'alcatraz'] },
  // ---------------- The Marina (Palace of Fine Arts)
  { id: 'tt-palace-marina', kind: 'trial', district: 'marina', name: 'Palace to Marina Green',
    line: 'Baker St, North Point St, Scott St, Marina Blvd.',
    stops: [['n27010000', 'Palace of Fine Arts'], ['n26799000', 'Marina Green']] },
  { id: 'drift-palace', kind: 'drift', district: 'marina', name: 'Palace lagoon drift',
    line: 'Round the lagoon roads, sideways. Points only inside the ring.', at: { lat: 37.80173, lon: -122.44705 }, radius: 90 },
  { id: 'photo-marina', kind: 'photo', district: 'marina', name: 'Marina postcards',
    line: 'The rotunda, the Golden Gate Bridge and Alcatraz.', at: { lat: 37.8038, lon: -122.4470 },
    targets: ['palace', 'goldenGate', 'alcatraz'] },
  // ---------------- The Presidio (Crissy Field)
  { id: 'jump-stunt-lot', kind: 'jump', district: 'presidio', name: 'Old Mason ramp truck', truck: 'stunt-lot',
    line: 'Up the flatbed ramp and over the parking aisle.', par: 26 },
  { id: 'jump-stunt-beach', kind: 'jump', district: 'presidio', name: 'East Beach ramp truck', truck: 'stunt-beach',
    line: 'The second ramp truck, facing back toward the city.', par: 26 },
  { id: 'tt-crissy-palace', kind: 'trial', district: 'presidio', name: 'Crissy Field to the Palace',
    line: 'Halleck St, Lincoln Blvd, Marina Blvd: to the rotunda.',
    stops: [['n51233000', 'Crissy Field'], ['n27010000', 'Palace of Fine Arts']] },
  { id: 'photo-presidio', kind: 'photo', district: 'presidio', name: 'Crissy Field postcards',
    line: 'The Golden Gate Bridge, the rotunda and Alcatraz.', at: { lat: 37.80386, lon: -122.45705 },
    targets: ['goldenGate', 'palace', 'alcatraz'] },
  // ---------------- Golden Gate Park (Conservatory of Flowers)
  { id: 'tt-conservatory-deyoung', kind: 'trial', district: 'ggp', name: 'Conservatory to the Music Concourse',
    line: 'Through the park to the bandshell and the de Young.',
    stops: [['n27188000', 'Conservatory of Flowers'], ['n35020000', 'Music Concourse']] },
  { id: 'drift-conservatory', kind: 'drift', district: 'ggp', name: 'Conservatory Drive drift',
    line: 'The loop round the glasshouse. Points only inside the ring.', at: { lat: 37.7724, lon: -122.45926 }, radius: 95 },
  { id: 'photo-ggp', kind: 'photo', district: 'ggp', name: 'Park postcards',
    line: 'The Conservatory, the de Young tower and the Temple of Music.', at: { lat: 37.7714, lon: -122.4597 },
    targets: ['conservatory', 'deYoung', 'spreckels'] },
  // ---------------- SoMa (Oracle Park)
  { id: 'tt-oracle-ferry', kind: 'trial', district: 'soma', name: 'Oracle Park to the Ferry Building',
    line: 'King St and The Embarcadero, under the Bay Bridge.',
    stops: [['n23796000', 'Oracle Park'], ['n54151000', 'Ferry Building']] },
  { id: 'trap-king', kind: 'trap', district: 'soma', name: 'King Street speed trap',
    line: 'Past the ballpark as fast as your car goes.', gate: { lat: 37.77835, lon: -122.39124 }, heading: 3.940, runUp: 280 },
  { id: 'photo-soma', kind: 'photo', district: 'soma', name: 'Ballpark postcards',
    line: 'Oracle Park, the Bay Bridge and the Salesforce Tower.', at: { lat: 37.77883, lon: -122.39061 },
    targets: ['oracle', 'bayBridge', 'salesforce'] },
  { id: 'deliver-soma', kind: 'delivery', district: 'soma', name: 'Garlic fries run',
    line: 'Five orders from the ballpark. Stop at each gold marker.', at: { lat: 37.77967, lon: -122.39171 } },
  // ---------------- Civic Center (City Hall)
  { id: 'tt-cityhall-alamo', kind: 'trial', district: 'civic', name: 'City Hall to Alamo Square',
    line: 'McAllister St, Fulton St, up to the Painted Ladies.',
    stops: [['n24462000', 'City Hall'], ['n26043000', 'Alamo Square']] },
  { id: 'drift-civic', kind: 'drift', district: 'civic', name: 'Civic Center drift',
    line: 'Round the plaza, wide and sideways. Points only inside the ring.', at: { lat: 37.77857, lon: -122.41757 }, radius: 90 },
  { id: 'photo-civic', kind: 'photo', district: 'civic', name: 'Civic Center postcards',
    line: 'The City Hall dome, the Salesforce Tower and Sutro Tower.', at: { lat: 37.78033, lon: -122.41807 },
    targets: ['cityHall', 'salesforce', 'sutro'] },
  { id: 'deliver-civic', kind: 'delivery', district: 'civic', name: 'Hayes Valley lunch run',
    line: 'Five lunches to the offices. Stop at each gold marker.', at: { lat: 37.77808, lon: -122.42106 } },
  // ---------------- Alamo Square (the Painted Ladies)
  { id: 'jump-steiner', kind: 'jump', district: 'alamo', name: 'Steiner Street jump', street: 'Steiner St',
    line: 'North on Steiner St past the Painted Ladies, over the top.', crest: { x: -3429.5, z: 2318.4 }, heading: -0.158, runUp: 110, par: 6 },
  { id: 'jump-pierce', kind: 'jump', district: 'alamo', name: 'Pierce Street jump', street: 'Pierce St',
    line: 'North on Pierce St, the west side of the square.', crest: { x: -3586.2, z: 2265.4 }, heading: -0.158, runUp: 170, par: 9, takeoff: -60 },
  { id: 'photo-alamo', kind: 'photo', district: 'alamo', name: 'Alamo Square postcards',
    line: 'The Painted Ladies, the City Hall dome and Sutro Tower.', at: { lat: 37.77549, lon: -122.43394 },
    targets: ['ladies', 'cityHall', 'sutro'] },
  { id: 'drift-alamo', kind: 'drift', district: 'alamo', name: 'Hayes Street drift',
    line: 'The corners at the foot of the square. Points only inside the ring.', at: { lat: 37.77573, lon: -122.43199 }, radius: 70 },
  // ---------------- Nob Hill (Grace Cathedral)
  { id: 'jump-taylor', kind: 'jump', district: 'nob', name: 'Taylor Street jump', street: 'Taylor St',
    line: 'North up Taylor St. Fly the crossing at California St.', crest: { x: -1650.6, z: 441 }, heading: -0.161, runUp: 230, par: 11 },
  { id: 'tt-grace-dragongate', kind: 'trial', district: 'nob', name: 'Grace Cathedral to Dragon Gate',
    line: 'Down California St and Bush St to Chinatown.',
    stops: [['n25088000', 'Grace Cathedral'], ['n24741000', 'Dragon Gate']] },
  { id: 'photo-nob', kind: 'photo', district: 'nob', name: 'Nob Hill postcards',
    line: 'Grace Cathedral, Dragon Gate and the Pyramid.', at: { lat: 37.7926, lon: -122.4133 },
    targets: ['grace', 'dragonGate', 'transamerica'] },
].map((c) => Object.freeze(c)));

/** Every challenge of the Playground: the first 43, those a kind brings itself (its module's `challenges`), then the areas'. */
export const ALL_CHALLENGES = Object.freeze([...CHALLENGES, ...KIND_CHALLENGES, ...AREA_CHALLENGES]);

export const districtOf = (id) => ALL_DISTRICTS.find((d) => d.id === id);
export const sightInfo = (id) => SIGHT[id];
