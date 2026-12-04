// Names for the postcard cameras of scripts/qa/waterfront/postcards.json, and the pick shown as still
// pictures while the game loads. scripts/qa/waterfront/menu-stills.mjs reads this file and writes
// postcards.json beside it (camera, name, place and still picture of each view).

/** id -> [name, place]. A view that is missing here is not used by the menu. */
export const PLACES = Object.freeze({
  'ferry-front': ['Ferry Building', 'The Embarcadero'],
  'ferry-front-night': ['Ferry Building at night', 'The Embarcadero'],
  'ferry-arcade-north': ['Ferry Building arcade', 'The Embarcadero'],
  'ferry-arcade-south': ['Ferry Building arcade, south end', 'The Embarcadero'],
  'embarcadero-north-fog': ['The Embarcadero', 'Pier 1'],
  'bay-bridge-under': ['Under the Bay Bridge', 'Rincon Point'],
  'pier39-garage': ['Pier 39', 'Fisherman’s Wharf'],
  'jefferson-street': ['Jefferson Street', 'Fisherman’s Wharf'],
  'aquatic-park-fog': ['Aquatic Park', 'Maritime Museum'],
  'hyde-turnaround': ['Hyde Street cable car turnaround', 'Russian Hill'],
  'cable-car-hill': ['Cable car hill', 'Russian Hill'],
  'marina-blvd-west-dusk': ['Marina Boulevard at dusk', 'The Marina'],
  'marina-blvd-day': ['Marina Boulevard', 'The Marina'],
  'marina-blvd-houses': ['Marina Green', 'The Marina'],
  'yacht-harbor-air': ['The yacht harbor from the air', 'The Marina'],
  'palace-fine-arts': ['Palace of Fine Arts', 'The Marina'],
  'crissy-to-bridge': ['Crissy Field', 'The Presidio'],
  'golden-gate-air-800': ['The Golden Gate from the air', 'Golden Gate Bridge'],
  'golden-gate-fort-point': ['Golden Gate Bridge', 'Fort Point'],
  'golden-gate-fort-point-dusk': ['Golden Gate Bridge at dusk', 'Fort Point'],
  'golden-gate-full': ['Golden Gate Bridge', 'From Torpedo Wharf'],
  'golden-gate-full-dusk': ['Golden Gate Bridge at dusk', 'From Torpedo Wharf'],
  'alcatraz-headlands': ['Alcatraz Island', 'San Francisco Bay'],
  'coit-north-beach': ['Coit Tower and the bay', 'Telegraph Hill'],
  'coit-night': ['Coit Tower at night', 'Telegraph Hill'],
  'downtown-air-800': ['Downtown from the air', 'Financial District'],
  'city-hall': ['City Hall', 'Civic Center'],
  'sutro-hill': ['Sutro Tower', 'Twin Peaks'],
  'residential-dusk': ['A Victorian street at dusk', 'Western Addition'],
  'ggp-de-young': ['de Young Museum', 'Golden Gate Park'],
  'ggp-academy-100': ['The Music Concourse from above', 'Golden Gate Park'],
  'ggp-bandshell': ['Spreckels Temple of Music', 'Golden Gate Park'],
  'ggp-conservatory': ['Conservatory of Flowers', 'Golden Gate Park'],
  'ggp-concourse-air': ['Golden Gate Park from the air', 'Golden Gate Park'],
  'alamo-postcard': ['The Painted Ladies', 'Alamo Square'],
  'alamo-postcard-night': ['The Painted Ladies at night', 'Alamo Square'],
  'alamo-air-300': ['Alamo Square from the air', 'Alamo Square'],
  'panhandle-fell': ['The Panhandle', 'Fell Street'],
  'oracle-park': ['Carpool Park', 'Willie Mays Plaza'],
  'oracle-park-air': ['Carpool Park from the air', 'McCovey Cove'],
});

/** The still pictures of the loading screen, in the order they are shown (14, about 20 kB each). */
export const STILLS = Object.freeze([
  'ferry-front', 'golden-gate-full-dusk', 'palace-fine-arts', 'alamo-postcard', 'ggp-conservatory',
  'alcatraz-headlands', 'crissy-to-bridge', 'hyde-turnaround', 'golden-gate-air-800', 'marina-blvd-west-dusk',
  'bay-bridge-under', 'ggp-bandshell', 'coit-north-beach', 'ferry-front-night',
]);

/** Cameras the live pan leaves out: close shots inside the Ferry Building arcade read as a dark wall in motion. */
export const NO_PAN = Object.freeze(['ferry-arcade-north', 'ferry-arcade-south']);
