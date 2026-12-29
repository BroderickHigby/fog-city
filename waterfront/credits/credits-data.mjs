// Credits for the waterfront game: every shipped source whose licence asks for a credit (ODbL, CC BY,
// CC BY-SA, MIT), and the public-domain and CC0 sources we credit anyway. Pure data, no DOM.
// The audit behind this list: ai-output/.../work/credits-audit/CREDITS-AUDIT.md.
// credits.spec-node.mjs checks these entries against the provenance files they mirror.

export const OSM_NOTICE = '© OpenStreetMap contributors';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';

const CC_BY_4 = 'https://creativecommons.org/licenses/by/4.0/';
const CC_BY_3 = 'https://creativecommons.org/licenses/by/3.0/';
const CC_BY_2 = 'https://creativecommons.org/licenses/by/2.0/';
const CC_BY_SA_4 = 'https://creativecommons.org/licenses/by-sa/4.0/';
const CC_BY_SA_3 = 'https://creativecommons.org/licenses/by-sa/3.0/';
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';

/**
 * @typedef {{what:string, who:string, licence:string, licenceUrl?:string, url?:string, linkWho?:boolean, website?:boolean}} CreditEntry
 * @typedef {{title:string, note?:string, shareAlikeNote?:string, entries:CreditEntry[], more?:Array<{label:string, href:string}>}} CreditGroup
 */

/** @type {readonly CreditGroup[]} */
export const GAME_CREDITS = [
  {
    title: 'Map data',
    entries: [
      // ODbL: the linked notice is what the OpenStreetMap attribution guideline asks for.
      { what: 'Park layouts, shorelines, pier and ferry-landing outlines, two building outlines, palm rows: the Panhandle, the Golden Gate Park ground and masks, park lawns, Rainbow Falls pond, the Palace of Fine Arts lagoon, the Fisherman’s Wharf and Pier 1½ decks, the Pier 41 landings, the Mira tower, the Oracle Park palms, the Pier 39 sculpture; storefront names',
        who: OSM_NOTICE, licence: 'ODbL 1.0', licenceUrl: 'https://opendatacommons.org/licenses/odbl/1-0/', url: OSM_COPYRIGHT_URL, linkWho: true },
      { what: 'Building footprints and heights, streets, parcels, street trees, signs, transit, lawns and tree canopy',
        who: 'City and County of San Francisco, DataSF', licence: 'PDDL 1.0', licenceUrl: 'https://opendatacommons.org/licenses/pddl/1-0/', url: 'https://datasf.org/opendata/' },
      { what: 'Terrain elevation', who: 'USGS National Map 3D Elevation Program (3DEP)', licence: 'Public domain (U.S. federal government)', url: 'https://www.usgs.gov/3d-elevation-program' },
      { what: 'Aerial photographs used to place trees, lawns, roofs and decks', who: 'USGS, USDA, The National Map: Orthoimagery (NAIP)', licence: 'Public domain (U.S. federal government)', url: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer' },
    ],
  },
  {
    title: 'Models',
    entries: [
      { what: 'Riptide Spider body, adapted from “Car Concept” (logos removed, body reshaped)', who: 'Eric Chadwick, Darmstadt Graphics Group GmbH (© 2024), Khronos glTF Sample Assets',
        licence: 'CC BY 4.0', licenceUrl: CC_BY_4, url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept' },
      { what: 'Longshore GT Roadster body, adapted from the benchmark car mesh', who: 'Mike Pan; OBJ edition by Morgan McGuire, McGuire Computer Graphics Archive',
        licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://casual-effects.com/data/' },
      { what: 'Walkers, runners and drivers', who: 'Microsoft Rocketbox avatar library, © 2020 Microsoft',
        licence: 'MIT', licenceUrl: 'https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE.md', url: 'https://github.com/microsoft/Microsoft-Rocketbox' },
      // Oracle Park signs (public/textures/oracle-park/): two public-domain marks; the names and marks stay their owners' trademarks.
      // (website: the App Store edition's signs have neither: app-store/edition.mjs)
      { website: true, what: 'Oracle Park: the Coca-Cola script on the left-field bottle', who: 'The Coca-Cola Company, via Wikimedia Commons',
        licence: 'Public domain (trademark of its owner)', url: 'https://commons.wikimedia.org/wiki/File:Coca-Cola_logo.svg' },
      { website: true, what: 'Oracle Park: the SF cap mark on the King Street banners and the flags', who: 'San Francisco Giants, via Wikimedia Commons',
        licence: 'Public domain (trademark of its owner)', url: 'https://commons.wikimedia.org/wiki/File:San_Francisco_Giants_Cap_Insignia.svg' },
    ],
  },
  {
    title: 'Photograph textures',
    // CC BY and CC BY-SA ask that changes are named; ShareAlike asks that the adaptation keeps the licence.
    // The second sentence is the one waterfront/north-beach/credits.html already uses for its textures.
    note: 'Textures adapted from these photographs: cropped, straightened, regraded.',
    shareAlikeNote: 'For the CC BY-SA photographs: Each texture retains its source license.',
    entries: [
      { what: 'Ferry Building clock tower arcade and clock surround', who: 'Mike Peel (www.mikepeel.net)', licence: 'CC BY-SA 4.0', licenceUrl: CC_BY_SA_4,
        url: 'https://commons.wikimedia.org/wiki/File:Ferry_Building_Clock_Tower_in_San_Francisco,_cloudy_(August_2012).jpg' },
      { what: 'Dragon Gate tablet, Chinatown', who: 'Ilkka Simomaa', licence: 'CC BY 4.0', licenceUrl: CC_BY_4,
        url: 'https://commons.wikimedia.org/wiki/File:Dragon_Gate,_Chinatown,_San_Francisco_2021-11-16.jpg' },
      { what: 'Sing Chong building fronts, Chinatown', who: 'Another Believer', licence: 'CC BY-SA 4.0', licenceUrl: CC_BY_SA_4,
        url: 'https://commons.wikimedia.org/wiki/File:San_Francisco_(2018)_-_016.jpg' },
      { what: 'Osaka Way basin stone and cobbles, Japantown', who: 'HaeB', licence: 'CC BY-SA 4.0', licenceUrl: CC_BY_SA_4,
        url: 'https://commons.wikimedia.org/wiki/File:Buchanan_Mall_(Osaka_Way),_viewed_from_near_Post_Street,_June_2022_-3.jpg' },
      { what: 'Castro Theatre blade sign', who: 'Dllu', licence: 'CC BY-SA 4.0', licenceUrl: CC_BY_SA_4,
        url: 'https://commons.wikimedia.org/wiki/File:Castro_Theatre,_San_Francisco.jpg' },
      { what: 'Castro Theatre portal and marquee', who: 'Tobias Kleinlercher / Wikipedia', licence: 'CC BY-SA 3.0', licenceUrl: CC_BY_SA_3,
        url: 'https://commons.wikimedia.org/wiki/File:Castro_Theatre_in_San_Francisco_(TK2).JPG' },
      { what: 'SkyStar cabin undertray', who: 'Sharon Mollerus', licence: 'CC BY 4.0', licenceUrl: CC_BY_4,
        url: 'https://commons.wikimedia.org/wiki/File:Fisherman%27s_Wharf,_San_Francisco_11-27-2025_-_Explored_-_Flickr_-_Sharon_Mollerus.jpg' },
      { what: 'City Lights shop windows', who: 'Mobilus In Mobili', licence: 'CC BY 2.0', licenceUrl: CC_BY_2,
        url: 'https://commons.wikimedia.org/wiki/File:Beat_City_Lights_San_Francisco_2014_(15592587842).jpg' },
      { what: 'Ground, deck and stone scans; the street light probe for car reflections', who: 'Poly Haven (Rob Tuytel, Charlotte Baglioni and others) and ambientCG', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://polyhaven.com/license' },
    ],
    more: [{ label: 'Storefront, facade, Fisherman’s Wharf and Hyde Street photographs', href: './north-beach/credits.html' }],
  },
  {
    title: 'Sound',
    entries: [
      // public/audio/city-fx-*.mp3 (sound-bank.mjs). The recordings below stay as its fallback.
      { what: 'City and car sounds: the electric motor, tires on asphalt and in the wet, horn, bells, doors, footsteps, curb hits, crashes, pickups, the race start and finish', who: 'Made for Fog City with OpenAI Sound, an AI sound generator, December 2026', licence: 'OpenAI terms of use', licenceUrl: 'https://openai.com/policies/terms-of-use/', url: 'https://openai.com/policies/terms-of-use/' },
      { what: 'Voices in the story and the missions, the passengers’ shouts, and the radio host’s Robot night warning', who: 'Made for Fog City with Kokoro, an open AI voice, December 2026', licence: 'Apache License 2.0', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0', url: 'https://pypi.org/project/kokoro/' },
      { what: 'Inline-four engine on a dynamometer (taxi engine option, street cars)', who: 'Chippy569 (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/Chippy569/packs/9658/' },
      { what: 'Flat-plane V8 engine (sports cars)', who: 'PritzProductions (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/PritzProductions/sounds/241083/' },
      { what: 'Kerb sounds: a car landing hit (cut and pitched)', who: 'JustInvoke (Freesound)', licence: 'CC BY 4.0', licenceUrl: CC_BY_4, url: 'https://freesound.org/people/JustInvoke/sounds/446135/' },
      { what: 'Kerb sounds: a tyre struck by hand (cut and pitched)', who: 'DDT197 (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/DDT197/sounds/445781/' },
      { what: 'Kerb sounds: a car body jolt, recorded inside (cut)', who: 'tickle_feet_frida (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/tickle_feet_frida/sounds/848307/' },
      { what: 'Crash sounds: a real car hitting a real car (cut)', who: 'PauliusI (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/PauliusI/sounds/346299/' },
      { what: 'Crash sounds: a car hood slammed shut (cut)', who: 'LPA134 (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/LPA134/sounds/329516/' },
      { what: 'Crash sounds: car metal crunching, film foley (cut)', who: 'craigsmith (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/craigsmith/sounds/675475/' },
      { what: 'Crash sounds: a sheet-metal hit (cut and pitched)', who: 'dslrguide (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/dslrguide/sounds/321482/' },
      { what: 'Crash sounds: a plastic barrier struck by a car (cut)', who: 'Pól (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/P%C3%B3l/sounds/385940/' },
      { what: 'Crash sounds: glass breaking (cut)', who: 'Sanderboah (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/Sanderboah/sounds/806423/' },
      { what: 'Street bands: single notes of the winds, strings and guitar (the tunes are our own)', who: 'tonejs-instruments (Nicholaus Brosowsky)', licence: 'CC BY 3.0', licenceUrl: CC_BY_3, url: 'https://github.com/nbrosowsky/tonejs-instruments' },
      { what: 'Underbody scrape, recorded inside a car (cut and looped)', who: 'mmmtoop (Freesound)', licence: 'CC0 1.0', licenceUrl: CC0, url: 'https://freesound.org/people/mmmtoop/sounds/674024/' },
    ],
    more: [{ label: 'Bay FM music: every track with its artist and licence', href: 'radio' }],
  },
];

/** Every entry, flat. */
export const allCreditEntries = () => GAME_CREDITS.flatMap(group => group.entries);

/** The credits of the App Store edition: without what only the website shows. */
export const appStoreCredits = (groups = GAME_CREDITS) => groups.map((g) => ({ ...g, entries: g.entries.filter((e) => !e.website) }));
