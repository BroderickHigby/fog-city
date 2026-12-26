// The coin viewers and the landmarks their guide names. Pure data: no DOM, no imports, so the loops' chunk carries
// nothing else for it (places.spec-node.mjs checks every place against the game's own sources and its world).
//
// A landmark: its real name (as the guide says it mid-sentence), its kind (a wrong name swaps in another landmark
// of the same kind), the point to aim at in the game's frame (metres: src/geo/project.ts), its top (m above the
// water plane: for the line of sight in the spec), its half width (m: a wide thing is easier to point at) and two
// made-up names the guide may say with total confidence. Points come from the Playground's photo sights
// (playground/kinds/photo.mjs SIGHT, playground/areas/ AREA_SIGHTS), the city's districts (public/tiles/sf/
// districts.json) and the land beyond the city (art/landforms.js). The Golden Gate Bridge's point is the middle of
// its main span (the photo sight is 580 m south, by the south tower). Left out: the two landmarks that carry a
// company's name (as in fare-requests/sights.mjs); the Pyramid is "the Pyramid", never its company's name.
//
// A viewer: a lookout the player can walk to, where the game has open, dry ground off the road and a view
// (surveyed 2026-12-23 with the game's colliders and ground: places.spec-node.mjs walks there and checks each line
// of sight). Its marks are the landmarks seen from it, at least 3 degrees apart. Coit Tower's viewer is the west
// coin telescope that coit-park/plaza.js already draws on the parapet, so it needs no model of its own.

/** id: [name, kind, x, z, top m, half m, [two made-up names]] */
const MARK = {
  goldenGate: ['the Golden Gate Bridge', 'bridge', -7477.6, -2630.5, 227, 640, ['the Golden Gate Bridge, second edition', 'the Copper Gate Bridge']],
  bayBridge: ['the Bay Bridge', 'bridge', 1400.4, -310.8, 160, 1000, ['the Golden Gate Bridge, gray edition', 'the Oakland Golden Gate']],
  alcatraz: ['Alcatraz', 'island', -2580.6, -3463.0, 60, 250, ['Pelican Island', 'Alcatraz Day Spa']],
  angel: ['Angel Island', 'island', -3426.1, -7258.9, 230, 1200, ['Angel Investor Island', 'Archangel Island']],
  treasure: ['Treasure Island', 'island', 2025.7, -3107.8, 14, 700, ['Token Island', 'Pirate Island']],
  coit: ['Coit Tower', 'tower', -1065.7, -765.8, 155, 10, ['the Telegraph Lighthouse', 'Coit Tower Junior']],
  pyramid: ['the Pyramid', 'tower', -801.5, 33.3, 260, 25, ['the Great Pyramid, Bay Area branch', 'the Pointy Building']],
  sutro: ['Sutro Tower', 'tower', -5214.1, 4473.0, 545, 30, ['the Big Router', 'the Sutro Lighthouse']],
  deYoung: ['the de Young tower', 'tower', -6605.7, 2663.8, 120, 20, ['the de Old tower', 'the Copper Lighthouse']],
  ferry: ['the Ferry Building', 'building', 17.6, 0.0, 73, 80, ['the Ferry Tower', 'the Clock Building']],
  cityHall: ['City Hall', 'building', -2245.9, 1798.1, 111, 60, ['the State Capitol', 'City Hall Two']],
  palace: ['the Palace of Fine Arts', 'building', -4817.7, -821.3, 48, 60, ['the Roman Ruins', 'the Palace of Fine Arts and Crafts']],
  ladies: ['the Painted Ladies', 'building', -3452.6, 2131.1, 75, 40, ['the Painted Gentlemen', 'the Pastel Six']],
  dutchWindmill: ['the Dutch Windmill', 'building', -10192.1, 2780.4, 34, 20, ['the Danish Windmill', 'the Dutch Wind Farm']],
  grace: ['Grace Cathedral', 'church', -1743.9, 399.6, 148, 30, ['Grace Castle', 'the Nob Hill Opera House']],
  stIgnatius: ['St. Ignatius Church', 'church', -5178.0, 2216.5, 164, 25, ['St. Ignatius Castle', 'the Hilltop Basilica']],
  stMarys: ['St. Mary\'s Cathedral', 'church', -2789.4, 1249.8, 117, 40, ['the Cathedral of Angles', 'St. Martha\'s Cathedral']],
  missionDolores: ['Mission Dolores', 'church', -2936.4, 3449.6, 55, 30, ['Mission Doloritas', 'Mission Bay Mission']],
  twinPeaks: ['Twin Peaks', 'hill', -4756.1, 4561.8, 254, 200, ['Triple Peaks', 'the Twin Hills']],
  bernal: ['Bernal Heights', 'hill', -1805.6, 5804.9, 129, 250, ['Bernal Mountain', 'Bernal Peak']],
  loneMountain: ['Lone Mountain', 'hill', -5145.4, 1778.1, 176, 100, ['Lone Hill', 'Lone Mountain Two']],
  headlands: ['the Marin Headlands', 'hill', -9274.4, -4106.7, 280, 3000, ['the Marin Footlands', 'the Sausalito Alps']],
  mountTam: ['Mount Tamalpais', 'mountain', -17861.8, -14207.1, 780, 2000, ['Mount Rainier', 'Mount Tamale']],
  diablo: ['Mount Diablo', 'mountain', 42232.3, -9556.5, 1170, 3000, ['Mount Walnut Creek', 'Mount Tamalpais East']],
  sanBruno: ['San Bruno Mountain', 'mountain', -3637.5, 11931.7, 400, 2500, ['San Bruno Volcano', 'Mount San Francisco']],
  lombard: ['Lombard Street', 'street', -2201.9, -732.6, 70, 60, ['the World\'s Straightest Street', 'Lombard Avenue']],
  oceanBeach: ['Ocean Beach', 'beach', -10304.9, 4006.8, 13, 2000, ['the Pacific Pond', 'Lake Pacific']],
  ggPark: ['Golden Gate Park', 'park', -8147.0, 2896.9, 61, 2500, ['Golden Gate Forest', 'the Big Lawn']],
};

/** The landmarks: [{ id, name, kind, x, z, top, half, fakes }]. */
export const LANDMARKS = Object.freeze(Object.entries(MARK).map(([id, [name, kind, x, z, top, half, fakes]]) =>
  Object.freeze({ id, name, kind, x, z, top, half, fakes: Object.freeze(fakes) })));

/** id: [place, x, z, facing (compass degrees), own model, [mark ids, by bearing]] */
const VIEWER = {
  coit: ['Coit Tower', -1107.90, -733.30, 249.8, false,
    ['pyramid', 'grace', 'sutro', 'lombard', 'goldenGate', 'headlands', 'mountTam']],
  mason: ['Fort Mason', -3241.0, -1097.5, 330, true,
    ['alcatraz', 'coit', 'pyramid', 'sutro', 'palace', 'goldenGate', 'headlands', 'mountTam']],
  alamo: ['Alamo Square', -3590.5, 2187.6, 68, true,
    ['angel', 'stMarys', 'grace', 'pyramid', 'ladies', 'cityHall', 'sanBruno', 'twinPeaks', 'sutro', 'stIgnatius', 'loneMountain', 'goldenGate']],
  corona: ['Corona Heights', -3950.6, 3380.0, 45, true,
    ['angel', 'alcatraz', 'stMarys', 'pyramid', 'cityHall', 'bayBridge', 'diablo', 'missionDolores', 'bernal', 'sanBruno', 'twinPeaks', 'sutro']],
  twin: ['Twin Peaks', -4712.6, 4663.3, 45, true,
    ['angel', 'alcatraz', 'stMarys', 'coit', 'pyramid', 'ferry', 'bayBridge', 'missionDolores', 'diablo', 'bernal', 'sanBruno', 'sutro', 'mountTam', 'headlands', 'goldenGate', 'stIgnatius']],
  bernal: ['Bernal Heights', -1928.4, 5800.9, 10, true,
    ['grace', 'coit', 'treasure', 'bayBridge', 'sanBruno', 'sutro', 'mountTam', 'goldenGate', 'missionDolores', 'stMarys', 'cityHall']],
  grandview: ['Grandview Park', -6887.7, 4328.9, 330, true,
    ['deYoung', 'angel', 'alcatraz', 'loneMountain', 'stIgnatius', 'coit', 'pyramid', 'sutro', 'oceanBeach', 'dutchWindmill', 'ggPark', 'mountTam', 'headlands', 'goldenGate']],
};

const RAD = Math.PI / 180;

/** The viewers: [{ id, place, x, z, facing (radians, compass), model, marks: [mark ids] }]. */
export const VIEWERS = Object.freeze(Object.entries(VIEWER).map(([id, [place, x, z, facing, model, marks]]) =>
  Object.freeze({ id, place, x, z, facing: facing * RAD, model, marks: Object.freeze(marks) })));

const MARK_BY_ID = new Map(LANDMARKS.map((m) => [m.id, m]));
const VIEWER_BY_ID = new Map(VIEWERS.map((v) => [v.id, v]));

/** A landmark by id, or null. */
export const markById = (id) => MARK_BY_ID.get(id) ?? null;
/** A viewer by id, or null. */
export const viewerById = (id) => VIEWER_BY_ID.get(id) ?? null;
/** The landmarks a viewer sees: [landmark]. */
export const marksOf = (viewer) => (viewer?.marks ?? []).map((id) => MARK_BY_ID.get(id)).filter(Boolean);
