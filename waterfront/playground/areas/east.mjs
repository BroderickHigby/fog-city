// The east and south of the city: the Mission, SoMa, Chinatown, Bayview and the south-east.
// Data only (README.md): the districts it fills and their challenges. No DOM, no three.js, no clock.
// Treasure Island is left out: no street joins it to the city's road graph (../../gigs/places.mjs).
import { toLocal } from '../../../src/geo/project.ts';

const district = (d) => Object.freeze({ ...d, ...toLocal(d.lat, d.lon) });

export const east = Object.freeze({
  id: 'east',
  /** City districts, in id order, as ../kinds/README.md "Districts" prints them: { id, name, lat, lon }. */
  districts: Object.freeze([
    { id: 'bayview-hunters-point', name: 'Bayview Hunters Point', lat: 37.7308, lon: -122.3820 },
    { id: 'chinatown', name: 'Chinatown', lat: 37.7971, lon: -122.4065 },
    { id: 'excelsior', name: 'Excelsior', lat: 37.7201, lon: -122.4344 },
    { id: 'glen-park', name: 'Glen Park', lat: 37.7399, lon: -122.4375 },
    { id: 'mclaren-park', name: 'McLaren Park', lat: 37.7174, lon: -122.4170 },
    { id: 'mission', name: 'Mission', lat: 37.7617, lon: -122.4150 },
    { id: 'outer-mission', name: 'Outer Mission', lat: 37.7216, lon: -122.4475 },
    { id: 'portola', name: 'Portola', lat: 37.7271, lon: -122.4103 },
    { id: 'south-of-market', name: 'South of Market', lat: 37.7775, lon: -122.4057 },
    { id: 'visitacion-valley', name: 'Visitacion Valley', lat: 37.7141, lon: -122.4114 },
  ].map(district)),
  /** Challenges, as ../kinds/README.md "A challenge" says; `district` is one of the districts above. */
  challenges: Object.freeze([
    // ---------------- Bayview Hunters Point (the port, the produce market, Bayview Hill)
    { id: 'trap-cargo-way', kind: 'trap', district: 'bayview-hunters-point', name: 'Cargo Way speed trap',
      line: 'Along the port\'s back road, as fast as the car goes.', gate: { lat: 37.74206, lon: -122.38000 }, heading: -0.950, runUp: 345 },
    { id: 'deliver-produce', kind: 'delivery', district: 'bayview-hunters-point', name: 'Produce market run',
      line: 'Five crates from the wholesale market before the chefs wake up. Stop at each gold marker.', at: { lat: 37.74388, lon: -122.39855 } },
    { id: 'jump-hawes', kind: 'jump', district: 'bayview-hunters-point', name: 'Hawes Street jump', street: 'Hawes St',
      line: 'Southwest on Hawes St, flat out over the shoulder of the hill. Land it straight.',
      crest: { x: 195.2, z: 8640.1 }, heading: -2.526, runUp: 230, par: 18 },
    // ---------------- Chinatown (Grant Ave, the pagoda corners)
    { id: 'deliver-chinatown', kind: 'delivery', district: 'chinatown', name: 'Egg tart run',
      line: 'Five pink boxes of egg tarts, still warm. Stop at each gold marker.', at: { lat: 37.79547, lon: -122.40818 } },
    { id: 'photo-chinatown', kind: 'photo', district: 'chinatown', name: 'Chinatown postcards',
      line: 'The pagoda corners, the Dragon Gate and the Pyramid over the rooftops.', at: { lat: 37.79294, lon: -122.40604 },
      targets: [{ id: 'grantPagodas', name: 'Grant and California pagodas', lat: 37.79246, lon: -122.40604, range: 250 }, 'dragonGate', 'transamerica'] },
    { id: 'tt-chinatown-hills', kind: 'trial', district: 'chinatown', name: 'Up Washington, down Clay',
      line: 'Up Washington St, one block on the cable car line, then down Clay St to Kearny.',
      stops: [['n24774000', 'Washington St at Kearny St'], ['n25048000', 'Washington St at Powell St'], ['n25014000', 'Clay St at Powell St'],
        ['n24770000', 'Clay St at Kearny St']], bounds: [-1600, -850, -150, 300] },
    // ---------------- Excelsior (the streets named for the world's cities)
    { id: 'tt-excelsior-world', kind: 'trial', district: 'excelsior', name: 'Excelsior world tour',
      line: 'Paris, Lisbon, Geneva and Athens before lunch. No passport, no layover.',
      stops: [['n21724000', 'Paris St at Persia Ave'], ['n21444000', 'Paris St at Geneva Ave'], ['n21405000', 'Athens St at Geneva Ave'],
        ['n21632000', 'Athens St at Persia Ave']], bounds: [-4150, -3050, 7950, 9250] },
    { id: 'deliver-excelsior', kind: 'delivery', district: 'excelsior', name: 'Birthday cake run',
      line: 'Five cakes for five parties on one Saturday. Stop at each gold marker.', at: { lat: 37.71584, lon: -122.43970 } },
    { id: 'jump-london', kind: 'jump', district: 'excelsior', name: 'London Street jump', street: 'London St',
      line: 'South on London St, over the hump and down toward Geneva Ave.',
      crest: { x: -3988.9, z: 8620.9 }, heading: -2.605, runUp: 223, par: 17 },
    // ---------------- Glen Park (the canyon, Diamond Heights)
    { id: 'jump-lippard', kind: 'jump', district: 'glen-park', name: 'Lippard Avenue jump', street: 'Lippard Ave',
      line: 'South down Lippard Ave. The hill falls away at the crest.',
      crest: { x: -3709.1, z: 6830.3 }, heading: -2.897, runUp: 99, par: 13 },
    { id: 'drift-diamond-heights', kind: 'drift', district: 'glen-park', name: 'Diamond Heights bend',
      line: 'The big bend above the canyon, sideways. Points only inside the ring.', at: { x: -3688.7, z: 6059.6 }, radius: 85 },
    { id: 'tt-glen-park-village', kind: 'trial', district: 'glen-park', name: 'Down to Glen Park village',
      line: 'From the top of Diamond Heights to the village: over three hundred feet down, bends first.',
      stops: [['n22036000', 'Diamond Heights Blvd at Gold Mine Dr'], ['n21994000', 'Diamond St'], ['n21940000', 'Glen Park village']],
      bounds: [-4100, -3400, 5600, 7000] },
    // ---------------- McLaren Park (Mansell St over the hill)
    { id: 'trap-mansell', kind: 'trap', district: 'mclaren-park', name: 'Mansell Street speed trap',
      line: 'Across McLaren Park on the wide road, as fast as the car goes.', gate: { lat: 37.71908, lon: -122.41004 }, heading: 1.254, runUp: 395 },
    { id: 'drift-shelley', kind: 'drift', district: 'mclaren-park', name: 'Shelley Drive hairpin',
      line: 'Sideways round the park road\'s hairpin. Points only inside the ring.', at: { x: -2495.2, z: 7962.5 }, radius: 80 },
    // ---------------- Mission (Valencia, 24th St)
    { id: 'deliver-burritos', kind: 'delivery', district: 'mission', name: 'Burrito run',
      line: 'Five burritos the size of a seed round. Stop at each gold marker.', at: { lat: 37.75226, lon: -122.41811 } },
    { id: 'jump-25th', kind: 'jump', district: 'mission', name: '25th Street jump', street: '25th St',
      line: 'West on 25th St toward Dolores. Fly the top, land it straight.',
      crest: { x: -2740.3, z: 5023.1 }, heading: -1.648, runUp: 231, par: 17 },
    { id: 'photo-mission', kind: 'photo', district: 'mission', name: 'Mission postcards',
      line: 'The old mission, the mural building on 18th St and Sutro Tower.', at: { lat: 37.76467, lon: -122.42593 },
      targets: [{ id: 'missionDolores', name: 'Mission Dolores', lat: 37.76442, lon: -122.42704, range: 300 },
        { id: 'womensBuilding', name: 'The Women\'s Building murals', lat: 37.76150, lon: -122.42230, range: 200 }, 'sutro'] },
    // ---------------- Outer Mission (Alemany, Cayuga, Ocean Ave)
    { id: 'trap-alemany', kind: 'trap', district: 'outer-mission', name: 'Alemany Boulevard speed trap',
      line: 'Down Alemany beside the freeway, as fast as the car goes.', gate: { lat: 37.71751, lon: -122.44265 }, heading: 0.790, runUp: 320 },
    { id: 'tt-cayuga', kind: 'trial', district: 'outer-mission', name: 'All of Cayuga Avenue',
      line: 'From Ocean Ave to Alemany on the back road that shadows the freeway.',
      stops: [['n21758000', 'Cayuga Ave at Ocean Ave'], ['n33441000', 'Cayuga Ave at Alemany Blvd']], bounds: [-5550, -3850, 7850, 9600] },
    { id: 'deliver-laundry', kind: 'delivery', district: 'outer-mission', name: 'Laundry run',
      line: 'Five bags of laundry, folded better than any robot could. Stop at each gold marker.', at: { lat: 37.72387, lon: -122.43572 } },
    // ---------------- Portola (San Bruno Ave, the old greenhouse streets)
    { id: 'deliver-flowers', kind: 'delivery', district: 'portola', name: 'Garden district flower run',
      line: 'Five bunches from the old greenhouse streets. Stop at each gold marker.', at: { lat: 37.73029, lon: -122.40470 } },
    { id: 'jump-hamilton', kind: 'jump', district: 'portola', name: 'Hamilton Street jump', street: 'Hamilton St',
      line: 'South down Hamilton St, flat out over the crest. Land it straight.',
      crest: { x: -1441.0, z: 7561.0 }, heading: 2.825, runUp: 231, par: 17 },
    { id: 'spill-dartmouth', kind: 'oranges', district: 'portola', name: 'Tomatoes down Dartmouth', street: 'Dartmouth St',
      line: 'Catch the garden tomatoes before they reach Dwight St.', edge: 'c4600000', bottom: 'Dwight St', cargo: 'tomato',
      crateAt: 18, startAt: 5, bursts: [[0, 6], [1.3, 6], [2.7, 6]], medals: [8, 12, 16], par: 13 },
    // ---------------- South of Market (Folsom, Howard, the 4th St depot)
    { id: 'trap-folsom', kind: 'trap', district: 'south-of-market', name: 'Folsom Street speed trap',
      line: 'Up Folsom past forty startup lofts, as fast as the car goes.', gate: { lat: 37.77658, lon: -122.40805 }, heading: 0.788, runUp: 320 },
    { id: 'deliver-catering', kind: 'delivery', district: 'south-of-market', name: 'Catered lunch run',
      line: 'Five trays for five startups building the same app. Stop at each gold marker.', at: { lat: 37.78169, lon: -122.40469 } },
    { id: 'tt-soma-depot', kind: 'trial', district: 'south-of-market', name: 'Last train to the valley',
      line: 'Harrison, Bryant, 8th St and Townsend to the 4th St depot before the founders\' train leaves.',
      stops: [['n24209000', 'Harrison St at 9th St'], ['n23871000', 'Townsend St at 8th St'], ['n23821000', 'The 4th St depot']], bounds: [-1650, 0, 1950, 2950] },
    // ---------------- Visitacion Valley (Leland Ave, Visitacion Ave)
    { id: 'deliver-leland', kind: 'delivery', district: 'visitacion-valley', name: 'Lost robot parcels',
      line: 'An errand robot dropped five parcels on Leland Ave. Stop at each gold marker.', at: { lat: 37.71246, lon: -122.40703 } },
    { id: 'jump-ward', kind: 'jump', district: 'visitacion-valley', name: 'Ward Street jump', street: 'Ward St',
      line: 'East on Ward St, off the top of the hill. Land it straight.',
      crest: { x: -729.1, z: 8518.3 }, heading: 1.249, runUp: 123, par: 15 },
    { id: 'tt-visitacion', kind: 'trial', district: 'visitacion-valley', name: 'Up Visitacion Avenue',
      line: 'From the valley floor up to McLaren Park: over three hundred feet of climb.',
      stops: [['n20316000', 'Visitacion Ave at Desmond St'], ['n33350000', 'Mansell St']], bounds: [-2150, -850, 8400, 9550] },
  ].map((c) => Object.freeze(c))),
});
