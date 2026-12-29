// The F line at Fisherman's Wharf (issue to be linked in README): historic streetcars on the Wharf loop.
//
// Source: SFMTA, F Market & Wharves route map and stop list; Wikipedia, "F Market & Wharves" (checked 2026-12-29).
// Inbound cars run west on Jefferson St, turn south on Jones St and lay over at Jones & Beach, then run east on
// Beach St back to The Embarcadero. Stops on this stretch: Jefferson St & Taylor St (westbound), Jones St & Beach St
// (the terminal) and Beach St & Mason St (eastbound).
//
// Shortened on purpose: the real cars join The Embarcadero east of Powell St, where the game has no track (the
// Embarcadero tracks end at Washington St, ../streetcar/README.md). Here the loop closes over the one block of
// Powell St between Beach and Jefferson, so the cars stay in sight of the Wharf and never leave their rails.
//
// Centre lines are the road table's (roads.json): Jefferson c7455000..c7458002, Jones c7602000, Beach
// c2840000..c2842000, Powell c10706000. Cars keep to the right-hand lane, LANE metres right of the centre line.
export const LOOP = Object.freeze([
  // Jefferson St, westbound from Powell St to Jones St
  [-1657.92, -1456.76], [-1802.42, -1434.14], [-1946.69, -1411.17], [-2091.44, -1388.89],
  // Jones St, southbound to Beach St
  [-2075, -1284],
  // Beach St, eastbound to Powell St
  [-1930, -1307], [-1786, -1330], [-1640.8, -1353],
  // Powell St, northbound back to Jefferson (the shortcut, see above)
]);
export const LANE = 2.75; // 11 m streets: the middle of the right-hand lane
export const CORNER_R = 11; // track radius at the four corners
export const CARS = 2;
/** Stops: the street point the car's centre halts at (nearest point of the loop), with the stop's name. */
export const STOPS = Object.freeze([
  { id: 'jefferson-taylor', name: 'Jefferson St & Taylor St', at: [-1975, -1404] },
  { id: 'jones-beach', name: 'Jones St & Beach St', at: [-2045, -1286] },
  { id: 'beach-mason', name: 'Beach St & Mason St', at: [-1762, -1331] },
]);
export const SERVICE = Object.freeze({
  top: 7.2, // m/s on the straights (16 mph)
  corner: 3.2, // m/s through the curves
  accel: 1.0, brake: 1.3, // m/s^2
  dwell: 14, // s at a stop (doors open the middle 10)
  layover: 40, // s at the Jones & Beach terminal
  gap: 22, // m, centre to centre, the least spacing to the car ahead
  short: 3.0, // m, stops this far short of anything on the rails
  reach: 45, // m looked ahead for obstacles
  laneHalf: 1.75, // m either side of the track centre that counts as on the rails
});
/** Box around the loop: nothing is built or drawn farther than WAKE_M from it. */
export const BOX = Object.freeze([-2110, -1475, -1620, -1265]);
export const WAKE_M = 700, HIDE_M = 850;
