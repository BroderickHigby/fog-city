// Public art the waterfront drive passes between the Ferry Building and Broadway. Pure data and
// small helpers: no three.js, DOM, clock or network. README.md gives the sources, credits and the
// calibration of every placement.
//
// Coordinates: Fog City metres (src/geo/project.ts: origin the Ferry Building clock tower, +x east,
// +z south). Headings are compass bearings in degrees (clockwise from north). A model faces -z and
// stands with rotation.y = -heading (radians), as every waterfront model does.
//
// Only works that stand beside the driven route in the stretch are placed. Works the drive does
// not pass, works the game cannot stand (no drawn deck), and works the game already ships are listed
// in EXCLUDED with the reason.
import { toLocal } from '../../src/geo/project.ts';

/** The day every placement and status below was checked against its sources. */
export const VERIFIED = '2026-11-26';

/** The drive stretch this module covers. Route metres are informative only (see README.md). */
export const STRETCH = Object.freeze({
  from: 'Ferry Building (south end of its arcade)',
  to: 'Broadway (The Embarcadero junction)',
  /** Route metres on the corrected route of 2026-11-26 (waterfront/embarcadero/README.md). */
  routeMetres: Object.freeze([105, 765]),
});

const PORT_ART = Object.freeze({ label: 'Port of San Francisco, Art at the Port', url: 'https://www.sfport.com/visit/art-port' });
const PORT_WALKABOUT = Object.freeze({
  label: 'Port of San Francisco news, 2026-09-08: Waterfront Walkabout brings the Big Art Loop portside',
  url: 'https://www.sfport.com/about/news/new-waterfront-walkabout-event-series-brings-san-franciscos-big-art-loop-portside',
});
const PORT_PORTSIDE = Object.freeze({
  label: 'Port of San Francisco news, 2025-10-20: Big Art Loop Portside',
  url: 'https://www.sfport.com/about/news/big-art-loop-portside-port-san-francisco-partners-big-art-loop',
});
const LOOP_MAP = Object.freeze({
  label: 'Big Art Loop route map (organizer, linked from the Port and the artwork pages)',
  url: 'https://www.google.com/maps/d/u/0/viewer?mid=1kDqQMcpTsD7Sbgz4hJCAWOx-B5lytZE',
});

/**
 * The placed installations. `status` is 'permanent' or 'temporary'. `onView` records what the
 * sources said on VERIFIED. `dims` are metres; `estimated` lists the dimensions that come from
 * photo proportions, not from a published figure. `placement` says how the position was found and
 * how far off it may be (`accuracyM`).
 */
export const INSTALLATIONS = Object.freeze([
  Object.freeze({
    id: 'promenade-ribbon',
    title: 'Promenade Ribbon',
    artists: Object.freeze(['Vito Acconci', 'Stanley Saitowitz', 'Barbara Stauffacher Solomon']),
    year: 1996,
    collection: 'Port of San Francisco permanent waterfront art',
    status: 'permanent',
    onView: 'Listed under "Permanent Waterfront Art" on the Port Art page on 2026-11-26.',
    kind: 'line',
    location: 'The Embarcadero promenade (Herb Caen Way), bay side. The Port lists North Point to Townsend St; this module draws the Ferry Building to Broadway.',
    form: 'A five-foot strip of white pavement down the promenade, with an eight-inch glass strip along its centre that fibre optic cable lit at night.',
    materials: Object.freeze(['concrete', 'glass block', 'fibre optic lighting']),
    dims: Object.freeze({ widthM: 1.524, glassM: 0.2032 }),
    estimated: Object.freeze([]),
    lighting: Object.freeze({
      designed: true,
      verified: false,
      note: 'No 2026 source confirms the fibre optic light works; reports describe it as dark. Drawn unlit unless the integrator sets ribbonLight.',
    }),
    raisedSections: 'The design rises in places into walls, benches and bollards. No source places a raised section on this stretch, so only the flush strip is drawn.',
    sources: Object.freeze([
      PORT_ART,
      Object.freeze({ label: 'Stanley Saitowitz | Natoma Architects, Embarcadero Ribbon', url: 'https://www.saitowitz.com/embarcadero-ribbon' }),
    ]),
    placement: Object.freeze({
      method: 'Centreline traced on the public-domain NAIP orthophoto of 2022-05-18 (ribbon-trace.mjs).',
      accuracyM: 0.6,
    }),
  }),
  Object.freeze({
    id: 'coralee',
    title: 'Coralee',
    artists: Object.freeze(['Dana Albany']),
    year: 2022,
    collection: 'Big Art Loop Portside (Sijbrandij Foundation, Building 180), on Port of San Francisco property',
    status: 'temporary',
    onView: 'Installed September 2025. bigartloop.org lists it "ON DISPLAY NOW" and the Port listed it for the Waterfront Walkabout evenings to 2026-11-19. KQED (2025-09-30) gave "through September 2026"; no end date is published now.',
    kind: 'figure',
    location: 'Pier ½, between the north end of the Ferry Building and Pier 1.',
    form: 'An 18-foot-long mermaid of mixed recycled metals with fused recycled-glass scales. She sits upright on her tail; the tail runs along the ground and arches up into a raised fluke. One hand rests on the tail; the other hand and the fin end in roots that spread over a dark steel plate.',
    materials: Object.freeze(['stainless and mixed recycled metals', 'fused recycled glass']),
    dims: Object.freeze({ lengthM: 5.49, heightM: 3.5, headTopM: 2.2 }),
    estimated: Object.freeze(['heightM', 'headTopM']),
    sources: Object.freeze([
      PORT_WALKABOUT,
      PORT_PORTSIDE,
      Object.freeze({ label: 'Big Art Loop, Coralee', url: 'https://www.bigartloop.org/coralee' }),
      Object.freeze({ label: 'KQED, 2025-09-30', url: 'https://www.kqed.org/arts/13981940/big-art-loop-burning-man-san-francisco-sijbrandij-foundation' }),
      Object.freeze({ label: 'SFist, 2025-09-30', url: 'https://sfist.com/2025/09/30/mermaid-sculpture-unveiled-next-to-sfs-ferry-building' }),
      Object.freeze({ label: 'Maker Faire Bay Area 2024 entry (materials)', url: 'https://makerfaire.com/maker/entry/77012/' }),
      LOOP_MAP,
    ]),
    pins: Object.freeze([Object.freeze({ lat: 37.7964321, lon: -122.3946731, source: 'Big Art Loop route map' })]),
    placement: Object.freeze({
      method: 'The organizer pin as published. Facing and long axis from the organizer photos: she faces the Embarcadero and her tail lies to the north, parallel to the seawall.',
      lat: 37.7964321,
      lon: -122.3946731,
      headingDeg: 234,
      accuracyM: 5,
      headingAccuracyDeg: 20,
    }),
  }),
  Object.freeze({
    id: 'got-framed',
    title: 'Got Framed',
    artists: Object.freeze(['NiNo Alicea (El NiNo)']),
    year: null,
    collection: 'Big Art Loop Portside (Sijbrandij Foundation, Building 180, ReadyToPlayART), on Port of San Francisco property',
    status: 'temporary',
    onView: 'Installed October 2025. bigartloop.org lists it "ON DISPLAY NOW" and the Port listed it for the Waterfront Walkabout evenings to 2026-11-19. No end date is published.',
    kind: 'frame',
    location: 'The landward end of Pier 7, at the foot of Broadway.',
    form: 'A 12-foot-tall golden ornamental picture frame, deep enough to step into, with scrollwork on its face and a light inside its opening at night. It first showed at Burning Man.',
    materials: Object.freeze(['painted or plated metal (not published)', 'LED lighting']),
    dims: Object.freeze({ heightM: 3.66, widthM: 4.3, depthM: 0.9, openingWidthM: 3.0, openingHeightM: 2.7 }),
    estimated: Object.freeze(['widthM', 'depthM', 'openingWidthM', 'openingHeightM']),
    sources: Object.freeze([
      PORT_WALKABOUT,
      PORT_PORTSIDE,
      Object.freeze({ label: 'Big Art Loop, Got Framed', url: 'https://www.bigartloop.org/got-framed' }),
      LOOP_MAP,
    ]),
    pins: Object.freeze([
      Object.freeze({ lat: 37.79879, lon: -122.39674, source: 'Big Art Loop route map' }),
      Object.freeze({ lat: 37.7987222222222, lon: -122.396777777778, source: 'organizer site map "Pier 7 Got Framed MAP" (linked from the artwork page)' }),
    ]),
    placement: Object.freeze({
      method: 'On the Pier 7 centreline, 5 m landward of the pier end in the DataSF footprint (201006.0000855), facing along the pier as the organizer photos show. 7.3 m and 4.9 m from the two organizer pins.',
      x: -266.15,
      z: -358.04,
      headingDeg: 233.78,
      accuracyM: 5,
      headingAccuracyDeg: 5,
    }),
  }),
]);

/** Works checked and not placed, with the reason. */
export const EXCLUDED = Object.freeze([
  Object.freeze({ title: 'Echoes – A voice from uncharted waters', artists: 'Mathias Gmachl', where: 'WETA Plaza', reason: 'Drawn by the citywide Big Art Loop on the ferry terminal plaza deck, outside this northbound stretch.' }),
  Object.freeze({ title: 'Corpus', artists: 'Michael Christian', where: 'Pier 14', reason: 'South of the Ferry Building, outside the Ferry Building to Broadway stretch.' }),
  Object.freeze({ title: 'Barnacles', artists: 'Surface Design', where: 'The Embarcadero, Pier 9 to Pier 15', reason: 'North of Broadway.' }),
  Object.freeze({ title: 'Mareas', artists: 'Ana Teresa Fernández', where: 'Pier 27 Cruise Terminal Plaza', reason: 'North of Broadway.' }),
  Object.freeze({ title: "Cupid's Span", artists: 'Coosje van Bruggen and Claes Oldenburg', where: 'Rincon Park', reason: 'South of the drive start.' }),
  Object.freeze({ title: 'R-Evolution', artists: 'Marco Cochrane', where: 'Embarcadero Plaza', reason: 'Already shipped as a landmark (content/landmarks.json, r-evolution).' }),
]);

/** The installation's anchor in Fog City metres: { x, z, heading (radians, compass) }. */
export function anchorOf(item) {
  const p = item.placement;
  if (item.kind === 'line') return null;
  const { x, z } = Number.isFinite(p.x) ? p : toLocal(p.lat, p.lon);
  return { x, z, heading: (p.headingDeg * Math.PI) / 180 };
}

/** Distance in metres from an installation's anchor to a published pin. */
export function pinDistance(item, pin) {
  const a = anchorOf(item), p = toLocal(pin.lat, pin.lon);
  return Math.hypot(a.x - p.x, a.z - p.z);
}

export const IDS = Object.freeze(INSTALLATIONS.map((i) => i.id));
export const byId = (id) => INSTALLATIONS.find((i) => i.id === id) ?? null;
