// The west of the city: the Richmond, Sea Cliff, the Sunset, Lake Merced, Twin Peaks and round them.
// Data only (README.md): the districts it fills and their challenges. No DOM, no three.js, no clock.
//
// Each place was found on the game's own streets and ground (Node, the game's car): the hill jumps fly from
// their markers (areas.spec-node.mjs), the traps have their straight, the trials build along the streets with
// bounds round their stops (the west and south are outside the race's own bounds), the deliveries find their
// doors. The photo hunts' new sights stand where the game draws them (the Peace Pagoda, the Cliff House, the
// Sutro Baths, the Dutch Windmill) or where the city's buildings put them (the two churches on the hills, the
// Lone Mountain tower, the cross on Mount Davidson).
import { toLocal } from '../../../src/geo/project.ts';

const district = (d) => Object.freeze({ ...d, ...toLocal(d.lat, d.lon) });

// The new sights of the photo hunts (kinds/photo.mjs SIGHT has the rest): where they stand, and how far away a
// photo of them still counts.
const SIGHTS = Object.freeze({
  peacePagoda: { id: 'peacePagoda', name: 'Peace Pagoda', lat: 37.78507, lon: -122.42986, range: 600 },
  stMarys: { id: 'stMarys', name: 'St. Mary\'s Cathedral', lat: 37.78424, lon: -122.42537, range: 1800 },
  stIgnatius: { id: 'stIgnatius', name: 'St. Ignatius Church', lat: 37.77553, lon: -122.45249, range: 2600 },
  loneMountain: { id: 'loneMountain', name: 'Lone Mountain tower', lat: 37.77948, lon: -122.45212, range: 1200 },
  cliffHouse: { id: 'cliffHouse', name: 'Cliff House', lat: 37.7785, lon: -122.51402, range: 1800 },
  sutroBaths: { id: 'sutroBaths', name: 'Sutro Baths', lat: 37.78013, lon: -122.51389, range: 700 },
  dutchWindmill: { id: 'dutchWindmill', name: 'Dutch Windmill', lat: 37.77045, lon: -122.50942, range: 1500 },
  davidsonCross: { id: 'davidsonCross', name: 'Mount Davidson cross', lat: 37.73834, lon: -122.45476, range: 4000 },
});

export const west = Object.freeze({
  id: 'west',
  /** City districts, in id order, as ../kinds/README.md "Districts" prints them: { id, name, lat, lon }. */
  districts: Object.freeze([
    { id: 'inner-richmond', name: 'Inner Richmond', lat: 37.7814, lon: -122.4655 },
    { id: 'japantown', name: 'Japantown', lat: 37.7850, lon: -122.4339 },
    { id: 'lakeshore', name: 'Lakeshore', lat: 37.7218, lon: -122.4899 },
    { id: 'lone-mountain-usf', name: 'Lone Mountain/USF', lat: 37.7774, lon: -122.4499 },
    { id: 'oceanview-merced-ingleside', name: 'Oceanview/Merced/Ingleside', lat: 37.7168, lon: -122.4603 },
    { id: 'outer-richmond', name: 'Outer Richmond', lat: 37.7785, lon: -122.4933 },
    { id: 'pacific-heights', name: 'Pacific Heights', lat: 37.7908, lon: -122.4345 },
    { id: 'seacliff', name: 'Seacliff', lat: 37.7872, lon: -122.4829 },
    { id: 'sunset-parkside', name: 'Sunset/Parkside', lat: 37.7471, lon: -122.4937 },
    { id: 'twin-peaks', name: 'Twin Peaks', lat: 37.7523, lon: -122.4502 },
    { id: 'west-of-twin-peaks', name: 'West of Twin Peaks', lat: 37.7351, lon: -122.4543 },
    { id: 'western-addition', name: 'Western Addition', lat: 37.7834, lon: -122.4315 },
  ].map(district)),
  /** Challenges, as ../kinds/README.md "A challenge" says; `district` is one of the districts above. */
  challenges: Object.freeze([
    // ---------------- Inner Richmond
    { id: 'deliver-clement', kind: 'delivery', district: 'inner-richmond', name: 'Clement Street run',
      line: 'Five boxes of pork buns for a robotics demo day. Stop at each door.', at: { x: -6276.2, z: 1396.8 } },
    { id: 'trap-park-presidio', kind: 'trap', district: 'inner-richmond', name: 'Park Presidio speed trap',
      line: 'North on Park Presidio Blvd, through the camera at Clement St.', gate: { x: -6937.7, z: 1300.4 }, heading: -0.058, runUp: 300 },
    // ---------------- Japantown
    { id: 'photo-japantown', kind: 'photo', district: 'japantown', name: 'Japantown postcards',
      line: 'The Peace Pagoda, the cathedral up the hill and Sutro Tower.', at: { x: -3262.4, z: 1115.2 },
      targets: [SIGHTS.peacePagoda, SIGHTS.stMarys, 'sutro'] },
    { id: 'deliver-japantown', kind: 'delivery', district: 'japantown', name: 'Japantown mochi run',
      line: 'Five boxes of mochi for a robot demo day. The robots may not eat them. Stop at each door.', at: { x: -3034.1, z: 1078.3 } },
    // ---------------- Lone Mountain/USF
    { id: 'photo-lone-mountain', kind: 'photo', district: 'lone-mountain-usf', name: 'Lone Mountain postcards',
      line: 'The two spires of St. Ignatius, the Lone Mountain tower and Sutro Tower.', at: { x: -5256.8, z: 1961.6 },
      targets: [SIGHTS.stIgnatius, SIGHTS.loneMountain, 'sutro'] },
    // ---------------- Oceanview/Merced/Ingleside
    { id: 'deliver-ocean-ave', kind: 'delivery', district: 'oceanview-merced-ingleside', name: 'Ocean Avenue run',
      line: 'Five study-group pizzas for a startup that still calls itself a study group. Stop at each door.', at: { x: -5532.6, z: 7940.0 } },
    { id: 'jump-lakeview', kind: 'jump', district: 'oceanview-merced-ingleside', name: 'Lakeview Avenue jump', street: 'Lakeview Ave',
      line: 'Up Lakeview Ave, flat out over the top. Land it straight.', crest: { x: -5291.3, z: 8601.5 }, heading: -0.973, runUp: 230, par: 15 },
    // ---------------- Outer Richmond
    { id: 'jump-46th', kind: 'jump', district: 'outer-richmond', name: '46th Avenue jump', street: '46th Ave',
      line: 'North on 46th Ave, over Anza St, the ocean on your left. Land it straight.', crest: { x: -9986.2, z: 2054.1 }, heading: -0.058, runUp: 230, par: 16 },
    { id: 'photo-lands-end', kind: 'photo', district: 'outer-richmond', name: 'Lands End postcards',
      line: 'The Cliff House, the ruins of the Sutro Baths and the Dutch Windmill.', at: { x: -10236.4, z: 1749.0 },
      targets: [SIGHTS.cliffHouse, SIGHTS.sutroBaths, SIGHTS.dutchWindmill] },
    // ---------------- Pacific Heights
    { id: 'jump-pacific', kind: 'jump', district: 'pacific-heights', name: 'Pacific Avenue jump', street: 'Pacific Ave',
      line: 'West on Pacific Ave, the last crest before the Presidio. Land it straight.', crest: { x: -4630.7, z: 403.7 }, heading: -1.731, runUp: 230, par: 23 },
    { id: 'deliver-fillmore', kind: 'delivery', district: 'pacific-heights', name: 'Upper Fillmore run',
      line: 'Five oat-milk cortados for five founders working from home. Stop at each door.', at: { x: -3575.2, z: 482.6 } },
    // ---------------- Sunset/Parkside
    { id: 'trap-great-highway', kind: 'trap', district: 'sunset-parkside', name: 'Great Highway speed trap',
      line: 'South on the Great Highway, the dunes on your right. As fast as the taxi goes.', gate: { x: -10145.7, z: 4799.6 }, heading: 3.039, runUp: 340 },
    { id: 'deliver-noriega', kind: 'delivery', district: 'sunset-parkside', name: 'Noriega Street run',
      line: 'Five breakfast burritos for a surf-forecast startup. It forecast fog. Stop at each door.', at: { x: -8328.8, z: 4637.2 } },
    // ---------------- Twin Peaks
    { id: 'drift-twin-peaks', kind: 'drift', district: 'twin-peaks', name: 'Twin Peaks hairpin drift',
      line: 'The hairpin below the summit, sideways. Points only inside the ring.', at: { x: -4600, z: 4400 }, radius: 80 },
    // ---------------- West of Twin Peaks
    { id: 'deliver-west-portal', kind: 'delivery', district: 'west-of-twin-peaks', name: 'West Portal run',
      line: 'Five scoops of gelato from the end of the streetcar tunnel. Stop at each door, quickly.', at: { x: -6404.0, z: 6126.0 } },
    // ---------------- Western Addition
    { id: 'jump-broderick', kind: 'jump', district: 'western-addition', name: 'Broderick Street jump', street: 'Broderick St',
      line: 'North on Broderick St, past Turk St. The street drops away mid-block.', crest: { x: -4121.7, z: 1728.2 }, heading: -0.159, runUp: 230, par: 17 },
    { id: 'deliver-divisadero', kind: 'delivery', district: 'western-addition', name: 'Divisadero run',
      line: 'Five cold brews for a launch party in a garage. Stop at each door.', at: { x: -3983.4, z: 1655.1 } },
  ].map((c) => Object.freeze(c))),
});
