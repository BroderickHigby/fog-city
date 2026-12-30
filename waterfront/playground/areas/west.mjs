// The west of the city: the Richmond, Sea Cliff, the Sunset, Lake Merced, Twin Peaks and round them.
// Data only (README.md): the districts it fills and their challenges. No DOM, no three.js, no clock.
//
// Each place was found on the game's own streets and ground (Node, the game's car): the hill jumps fly from
// their markers (areas.spec-node.mjs), the traps have their straight, the trials build along the streets with
// bounds round their stops (the west and south are outside the race's own bounds), the deliveries find their
// doors. The photo hunts' new sights stand where the game draws them (the Peace Pagoda, the Cliff House, the
// Sutro Baths, the Dutch Windmill, the sand of Baker Beach) or where the city's buildings put them (the two
// churches on the hills, the Lone Mountain tower, the cross on Mount Davidson).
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
  bakerBeach: { id: 'bakerBeach', name: 'Baker Beach', lat: 37.7936, lon: -122.4836, range: 900 },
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
      line: 'Five boxes of pork buns for a robotics demo day. Stop at each gold marker.', at: { x: -6276.2, z: 1396.8 } },
    { id: 'trap-park-presidio', kind: 'trap', district: 'inner-richmond', name: 'Park Presidio speed trap',
      line: 'North on Park Presidio Blvd, through the camera at Clement St.', gate: { x: -6937.7, z: 1300.4 }, heading: -0.058, runUp: 300 },
    { id: 'photo-inner-richmond', kind: 'photo', district: 'inner-richmond', name: 'Inner Richmond postcards',
      line: 'The Golden Gate Bridge, the de Young tower over the park and St. Ignatius.', at: { x: -6369.5, z: 2245.2 },
      targets: ['goldenGate', 'deYoung', SIGHTS.stIgnatius] },
    // ---------------- Japantown
    { id: 'photo-japantown', kind: 'photo', district: 'japantown', name: 'Japantown postcards',
      line: 'The Peace Pagoda, the cathedral up the hill and Sutro Tower.', at: { x: -3262.4, z: 1115.2 },
      targets: [SIGHTS.peacePagoda, SIGHTS.stMarys, 'sutro'] },
    { id: 'deliver-japantown', kind: 'delivery', district: 'japantown', name: 'Japantown mochi run',
      line: 'Five boxes of mochi for a robot demo day. The robots may not eat them. Stop at each gold marker.', at: { x: -3034.1, z: 1078.3 } },
    // ---------------- Lakeshore
    { id: 'tt-john-muir', kind: 'trial', district: 'lakeshore', name: 'John Muir Drive by the lake',
      line: 'From Skyline Blvd round the south shore of Lake Merced. The fog keeps its own time.',
      stops: [['n23323000', 'Skyline Blvd'], ['n33539000', 'Lake Merced Blvd']], bounds: [-9700, -7800, 8300, 9900] },
    { id: 'trap-19th-ave', kind: 'trap', district: 'lakeshore', name: '19th Avenue speed trap',
      line: 'South on 19th Ave, past the college. The camera grades on a curve.', gate: { x: -7183.1, z: 8050.1 }, heading: -3.099, runUp: 350 },
    { id: 'deliver-park-merced', kind: 'delivery', district: 'lakeshore', name: 'Park Merced key run',
      line: 'Five spare keys for neighbors whose smart locks updated overnight. Stop at each gold marker.', at: { x: -7473.8, z: 8542.1 } },
    // ---------------- Lone Mountain/USF
    { id: 'photo-lone-mountain', kind: 'photo', district: 'lone-mountain-usf', name: 'Lone Mountain postcards',
      line: 'The two spires of St. Ignatius, the Lone Mountain tower and Sutro Tower.', at: { x: -5256.8, z: 1961.6 },
      targets: [SIGHTS.stIgnatius, SIGHTS.loneMountain, 'sutro'] },
    { id: 'trap-turk', kind: 'trap', district: 'lone-mountain-usf', name: 'Turk Boulevard speed trap',
      line: 'West on Turk Blvd, downhill past the university. The camera has tenure.', gate: { x: -5420.4, z: 1987.2 }, heading: -1.721, runUp: 330 },
    // ---------------- Oceanview/Merced/Ingleside
    { id: 'deliver-ocean-ave', kind: 'delivery', district: 'oceanview-merced-ingleside', name: 'Ocean Avenue run',
      line: 'Five study-group pizzas for a startup that still calls itself a study group. Stop at each marker.', at: { x: -5532.6, z: 7940.0 } },
    { id: 'jump-lakeview', kind: 'jump', district: 'oceanview-merced-ingleside', name: 'Lakeview Avenue jump', street: 'Lakeview Ave',
      line: 'Up Lakeview Ave, flat out over the top. Land it straight.', crest: { x: -5291.3, z: 8601.5 }, heading: -0.973, runUp: 230, par: 15 },
    { id: 'trap-holloway', kind: 'trap', district: 'oceanview-merced-ingleside', name: 'Holloway Avenue speed trap',
      line: 'West on Holloway Ave, downhill toward the lake. The camera runs on a subscription.', gate: { x: -6480.0, z: 8195.6 }, heading: -1.579, runUp: 380 },
    // ---------------- Outer Richmond
    { id: 'jump-46th', kind: 'jump', district: 'outer-richmond', name: '46th Avenue jump', street: '46th Ave',
      line: 'North on 46th Ave, over Anza St, the ocean on your left. Land it straight.', crest: { x: -9986.2, z: 2054.1 }, heading: -0.058, runUp: 230, par: 16 },
    { id: 'photo-lands-end', kind: 'photo', district: 'outer-richmond', name: 'Lands End postcards',
      line: 'The Cliff House, the ruins of the Sutro Baths and the Dutch Windmill.', at: { x: -10236.4, z: 1749.0 },
      targets: [SIGHTS.cliffHouse, SIGHTS.sutroBaths, SIGHTS.dutchWindmill] },
    { id: 'tt-point-lobos', kind: 'trial', district: 'outer-richmond', name: 'Geary to the Cliff House',
      line: 'West on Geary Blvd until the city runs out, then down Point Lobos Ave to the sea.',
      stops: [['n27840000', 'Geary Blvd'], ['n27917000', 'Point Lobos Ave'], ['n33559000', 'Ocean Beach']], bounds: [-10700, -8300, 1500, 2300] },
    // ---------------- Pacific Heights
    { id: 'jump-pacific', kind: 'jump', district: 'pacific-heights', name: 'Pacific Avenue jump', street: 'Pacific Ave',
      line: 'West on Pacific Ave, the last crest before the Presidio. Land it straight.', crest: { x: -4630.7, z: 403.7 }, heading: -1.731, runUp: 230, par: 23 },
    { id: 'deliver-fillmore', kind: 'delivery', district: 'pacific-heights', name: 'Upper Fillmore run',
      line: 'Five oat-milk cortados for five founders working from home. Stop at each gold marker.', at: { x: -3575.2, z: 482.6 } },
    { id: 'tt-broadway', kind: 'trial', district: 'pacific-heights', name: 'Broadway over the hills',
      line: 'West on Broadway past the mansions, over three hills, to the Presidio wall.',
      stops: [['n26571000', 'Octavia St'], ['n26887000', 'Lyon St']], bounds: [-4800, -2900, -150, 450] },
    // ---------------- Seacliff
    { id: 'drift-sea-cliff', kind: 'drift', district: 'seacliff', name: 'Sea Cliff bends drift',
      line: 'The bends of El Camino Del Mar above China Beach. Points only inside the ring.', at: { x: -8452, z: 893 }, radius: 75 },
    { id: 'photo-sea-cliff', kind: 'photo', district: 'seacliff', name: 'Sea Cliff postcards',
      line: 'The Golden Gate Bridge, Baker Beach below the big houses and Sutro Tower.', at: { x: -8060, z: 729 },
      targets: ['goldenGate', SIGHTS.bakerBeach, 'sutro'] },
    // ---------------- Sunset/Parkside
    { id: 'trap-great-highway', kind: 'trap', district: 'sunset-parkside', name: 'Great Highway speed trap',
      line: 'South on the Great Highway, the dunes on your right. As fast as the car goes.', gate: { x: -10145.7, z: 4799.6 }, heading: 3.039, runUp: 340 },
    { id: 'deliver-noriega', kind: 'delivery', district: 'sunset-parkside', name: 'Noriega Street run',
      line: 'Five breakfast burritos for a surf-forecast startup. It forecast fog. Stop at each gold marker.', at: { x: -8328.8, z: 4637.2 } },
    { id: 'photo-ocean-beach', kind: 'photo', district: 'sunset-parkside', name: 'Ocean Beach postcards',
      line: 'The Dutch Windmill, the Cliff House up the beach and Sutro Tower inland.', at: { x: -10188.8, z: 3910.1 },
      targets: [SIGHTS.dutchWindmill, SIGHTS.cliffHouse, 'sutro'] },
    // ---------------- Twin Peaks
    { id: 'drift-twin-peaks', kind: 'drift', district: 'twin-peaks', name: 'Twin Peaks hairpin drift',
      line: 'The hairpin below the summit, sideways. Points only inside the ring.', at: { x: -4600, z: 4400 }, radius: 80 },
    { id: 'photo-twin-peaks', kind: 'photo', district: 'twin-peaks', name: 'Twin Peaks postcards',
      line: 'Sutro Tower next door, the cross on Mount Davidson and the spires of St. Ignatius.', at: { x: -4650, z: 4540 },
      targets: ['sutro', SIGHTS.davidsonCross, SIGHTS.stIgnatius] },
    { id: 'tt-twin-peaks', kind: 'trial', district: 'twin-peaks', name: 'Over Twin Peaks',
      line: 'Up the hairpins, round the peaks one way, down the switchbacks to Panorama Dr.',
      stops: [['n26134000', 'Burnett Ave'], ['n26223000', 'Christmas Tree Point'], ['n22415000', 'Panorama Dr']], bounds: [-5200, -4400, 4200, 5600] },
    // ---------------- West of Twin Peaks
    { id: 'deliver-west-portal', kind: 'delivery', district: 'west-of-twin-peaks', name: 'West Portal run',
      line: 'Five scoops of gelato from the end of the streetcar tunnel. Stop at each door, quickly.', at: { x: -6404.0, z: 6126.0 } },
    { id: 'tt-urbano', kind: 'trial', district: 'west-of-twin-peaks', name: 'Urbano Drive lap',
      line: 'Once round Urbano Dr, a racetrack before it was a street. It still remembers.',
      stops: [['n22705000', 'Victoria St'], ['n22776000', 'Moncada Way'], ['n22733000', 'Alviso St'], ['n22704000', 'Victoria St'],
        ['n22667000', 'Pico Ave'], ['n22705000', 'Victoria St']], bounds: [-6800, -6050, 7650, 8100] },
    { id: 'jump-detroit', kind: 'jump', district: 'west-of-twin-peaks', name: 'Detroit Street jump', street: 'Detroit St',
      line: 'North up Detroit St, over the top at Melrose Ave. Land it straight.', crest: { x: -4458.4, z: 6863.5 }, heading: 0, runUp: 140, par: 11 },
    // ---------------- Western Addition
    { id: 'jump-broderick', kind: 'jump', district: 'western-addition', name: 'Broderick Street jump', street: 'Broderick St',
      line: 'North on Broderick St, past Turk St. The street drops away mid-block.', crest: { x: -4121.7, z: 1728.2 }, heading: -0.159, runUp: 230, par: 17 },
    { id: 'deliver-divisadero', kind: 'delivery', district: 'western-addition', name: 'Divisadero run',
      line: 'Five cold brews for a launch party in a garage. Stop at each gold marker.', at: { x: -3983.4, z: 1655.1 } },
    { id: 'trap-geary', kind: 'trap', district: 'western-addition', name: 'Geary underpass speed trap',
      line: 'West on Geary Blvd, down under Fillmore St. The camera waits at the bottom.', gate: { x: -3499.5, z: 1237.4 }, heading: -1.728, runUp: 330 },
  ].map((c) => Object.freeze(c))),
});
