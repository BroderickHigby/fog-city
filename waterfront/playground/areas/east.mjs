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
      line: 'Along the port\'s back road, as fast as the taxi goes.', gate: { lat: 37.74206, lon: -122.38000 }, heading: -0.950, runUp: 345 },
    { id: 'deliver-produce', kind: 'delivery', district: 'bayview-hunters-point', name: 'Produce market run',
      line: 'Five crates from the wholesale market before the chefs wake up. Stop at each door.', at: { lat: 37.74388, lon: -122.39855 } },
    { id: 'tt-jamestown', kind: 'trial', district: 'bayview-hunters-point', name: 'Round Bayview Hill',
      line: 'Jamestown Ave round the hill, from 3rd St to Harney Way.',
      stops: [['n20460000', '3rd St at Jamestown Ave'], ['n20259000', 'Harney Way']], bounds: [-400, 750, 8200, 9500] },
    // ---------------- Chinatown (Grant Ave, the pagoda corners)
    { id: 'deliver-chinatown', kind: 'delivery', district: 'chinatown', name: 'Egg tart run',
      line: 'Five pink boxes of egg tarts, still warm. Stop at each door.', at: { lat: 37.79547, lon: -122.40818 } },
    // ---------------- Excelsior (the streets named for the world's cities)
    { id: 'tt-excelsior-world', kind: 'trial', district: 'excelsior', name: 'Excelsior world tour',
      line: 'Paris, Geneva and Athens before lunch. No passport, no layover.',
      stops: [['n21724000', 'Paris St at Persia Ave'], ['n21444000', 'Paris St at Geneva Ave'], ['n21405000', 'Athens St at Geneva Ave'],
        ['n21632000', 'Athens St at Persia Ave']], bounds: [-4150, -3050, 7950, 9250] },
    { id: 'deliver-excelsior', kind: 'delivery', district: 'excelsior', name: 'Birthday cake run',
      line: 'Five cakes for five parties on one Saturday. Stop at each door.', at: { lat: 37.71584, lon: -122.43970 } },
    // ---------------- McLaren Park (Mansell St over the hill)
    { id: 'trap-mansell', kind: 'trap', district: 'mclaren-park', name: 'Mansell Street speed trap',
      line: 'Across McLaren Park on the wide road, as fast as the taxi goes.', gate: { lat: 37.71908, lon: -122.41004 }, heading: 1.254, runUp: 395 },
    // ---------------- Mission (Valencia, 24th St)
    { id: 'tt-valencia', kind: 'trial', district: 'mission', name: 'Valencia Street to 24th',
      line: 'South down Valencia, east on 24th St, past every pour-over bar in town.',
      stops: [['n24377000', 'Valencia St at 15th St'], ['n24101000', 'Valencia St at 24th St'], ['n23990000', '24th St at Folsom St']],
      bounds: [-2650, -1700, 3050, 4950] },
    { id: 'deliver-burritos', kind: 'delivery', district: 'mission', name: 'Burrito run',
      line: 'Five burritos the size of a seed round. Stop at each door.', at: { lat: 37.75226, lon: -122.41811 } },
    // ---------------- Outer Mission (Alemany, Cayuga, Ocean Ave)
    { id: 'trap-alemany', kind: 'trap', district: 'outer-mission', name: 'Alemany Boulevard speed trap',
      line: 'Down Alemany beside the freeway, as fast as the taxi goes.', gate: { lat: 37.71751, lon: -122.44265 }, heading: 0.790, runUp: 320 },
    { id: 'tt-cayuga', kind: 'trial', district: 'outer-mission', name: 'All of Cayuga Avenue',
      line: 'From Ocean Ave to Alemany on the back road that shadows the freeway.',
      stops: [['n21758000', 'Cayuga Ave at Ocean Ave'], ['n33441000', 'Cayuga Ave at Alemany Blvd']], bounds: [-5550, -3850, 7850, 9600] },
    { id: 'deliver-laundry', kind: 'delivery', district: 'outer-mission', name: 'Laundry run',
      line: 'Five bags of laundry, folded better than any robot could. Stop at each door.', at: { lat: 37.72387, lon: -122.43572 } },
    // ---------------- Portola (San Bruno Ave, the old greenhouse streets)
    { id: 'deliver-flowers', kind: 'delivery', district: 'portola', name: 'Garden district flower run',
      line: 'Five bunches from the old greenhouse streets. Stop at each door.', at: { lat: 37.73029, lon: -122.40470 } },
    // ---------------- South of Market (Folsom, Howard, the 4th St depot)
    { id: 'trap-folsom', kind: 'trap', district: 'south-of-market', name: 'Folsom Street speed trap',
      line: 'Up Folsom past forty startup lofts, as fast as the taxi goes.', gate: { lat: 37.77658, lon: -122.40805 }, heading: 0.788, runUp: 320 },
    { id: 'deliver-catering', kind: 'delivery', district: 'south-of-market', name: 'Catered lunch run',
      line: 'Five trays for five startups building the same app. Stop at each door.', at: { lat: 37.77641, lon: -122.41136 } },
    { id: 'tt-soma-depot', kind: 'trial', district: 'south-of-market', name: 'Last train to the valley',
      line: 'Down 9th St and Townsend to the 4th St depot before the founders\' train leaves.',
      stops: [['n24209000', 'Harrison St at 9th St'], ['n23871000', 'Townsend St at 8th St'], ['n23821000', 'The 4th St depot']], bounds: [-1650, 0, 1950, 2950] },
    // ---------------- Visitacion Valley (Leland Ave, Visitacion Ave)
    { id: 'deliver-leland', kind: 'delivery', district: 'visitacion-valley', name: 'Lost robot parcels',
      line: 'An errand robot dropped five parcels on Leland Ave. Stop at each door.', at: { lat: 37.71246, lon: -122.40703 } },
    { id: 'tt-visitacion', kind: 'trial', district: 'visitacion-valley', name: 'Up Visitacion Avenue',
      line: 'From the valley floor up to McLaren Park: a hundred meters of climb.',
      stops: [['n20316000', 'Visitacion Ave at Desmond St'], ['n33350000', 'Mansell St']], bounds: [-2150, -850, 8400, 9550] },
  ].map((c) => Object.freeze(c))),
});
