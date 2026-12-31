// Race courses around the city (drive notes 2026-11-29, "can we vary the race around the city"). A
// course is data: a list of road-graph nodes the race follows (the game's own route builder,
// route.mjs buildItinerary, joins them along the streets, one-way streets the legal way), a start
// metre, laps for a closed course, and checkpoint gates. Pure: no three.js, no DOM.
//  - The Ferry Building to the Marina is the game's north route itself (course.mjs: start, finish, gates).
//  - A closed course is unrolled: its lap repeated `laps` times and a run-out, one route; a car's
//    nearest point takes the lap from the car's own counted metre (`nearest(x, z, hint)`).
//  - `level`: the course's rung on the race ladder (ladder.mjs, 2026-12-15: "make the races progressively
//    harder"), 1 the easiest; Race Dax (north) and the opening race have none. `pace` is the field's pace on
//    the course against the player's car, set by the balance table (field-table.mjs, 10 seeded races) so
//    the race test driver's mean place rises with the level (ladder.spec-node.mjs). Measured again 2026-12-24 with
//    24 cars (docs/race-field.md), mean place over seeds field:1 to 8, level 1 to 10: 1.6, 1.5, 2.8, 2.8, 3.8, 4.0,
//    4.1, 5.5, 5.9, 8.0. A pace
//    over 1 does not make a race harder: the field corners past its grip and spins (alamo at 1.11: 1.2).
import { buildItinerary, makeRoute } from '../route.mjs';
import { COURSE, finishMetre } from './course.mjs';
import { PICKUPS } from './pickups.mjs';
import { HILLS_GRADE, HILLS_JUMPS } from './hills.mjs';
import { DIVISADERO_GRADE, DIVISADERO_JUMPS } from './divisadero.mjs';
import { CALIFORNIA_GRADE, CALIFORNIA_JUMPS } from './california.mjs';
import { FILLMORE_GRADE, FILLMORE_JUMPS } from './fillmore.mjs';
import { TWIN_PEAKS_GRADE, TWIN_PEAKS_JUMPS } from './twin-peaks.mjs';
import { CHINATOWN_GRADE, CHINATOWN_JUMPS } from './chinatown.mjs';
import { OPENING_COURSE } from '../sticky/opening-course.mjs'; // (S0, the opening race: waterfront/sticky)

export const COURSES = Object.freeze([
  Object.freeze({ id: 'north', name: 'Ferry Building to the Marina', short: 'Embarcadero · Beach · Bay · Marina', laps: 1, pace: 1.005, north: true }),
  OPENING_COURSE,
  Object.freeze({
    id: 'wharf', name: 'Fisherman\'s Wharf sprint', short: 'Pier 39 · Jefferson · Aquatic Park · Bay', laps: 1, level: 5, pace: 1.005, start: 50, runOut: 150,
    // (no street car on Hyde St from Jefferson St to past the turn onto Beach St in a race, route metres: they
    // queue there by the cable car turn, and the race's respawn puts a stopped car behind the same queue;
    // race-traffic.mjs, playthrough races F3. courses.spec-node.mjs checks that the block is still Hyde St)
    keepClear: Object.freeze([Object.freeze([1030, 1200])]),
    // (the Embarcadero by Pier 39 and its garage, Jefferson St west past the wharf to Hyde St at
    // Aquatic Park, Beach St, Polk St, Bay St to Larkin St, then North Point St east to Powell St: the
    // Bay St crest the north course keeps as a jump is left out, it throws a car taken eastbound)
    // (every Jefferson St node: the route builder would take the Embarcadero promenade instead)
    stops: Object.freeze([['n25475000', 'Pier 39'], ['n25484000', 'Jefferson St'], ['n25486000', 'Jefferson St'], ['n25594000', 'Jefferson St'], ['n25596000', 'Jefferson St'],
      ['n35066000', 'Jefferson St'], ['n25599000', 'Jefferson St'], ['n25600000', 'Aquatic Park'],
      ['n30766000', 'Beach St'], ['n26703000', 'Polk St'], ['n26701000', 'Bay St'], ['n25583000', 'Bay St at Larkin St'], ['n25589000', 'North Point St'], ['n25574000', 'North Point St at Hyde St'], ['n25592000', 'North Point St'], ['n25480000', 'North Point St at Powell St'], ['n25478000', 'North Point St at Stockton St']]),
    // (at 100 mph the quick car leaves the road here for a third of a second, 2026-12-24)
    jumps: Object.freeze([Object.freeze({ s: 2083, name: 'North Point St' })]),
  }),
  Object.freeze({
    id: 'ggp', name: 'Golden Gate Park loop', short: 'JFK Drive · de Young · Music Concourse · MLK Drive', laps: 2, level: 10, pace: 1.01, closed: true, start: 40, runOut: 180,
    // (west on John F. Kennedy Dr past the de Young, round the Music Concourse by Hagiwara Tea Garden Dr
    // past the bandshell, east on Martin Luther King Jr Dr by the Academy of Sciences, back up Nancy Pelosi Dr)
    stops: Object.freeze([['n27188000', 'John F. Kennedy Dr'], ['n27257000', 'John F. Kennedy Dr'], ['n27260000', 'de Young'], ['n27256000', 'Hagiwara Tea Garden Dr'],
      ['n27265000', 'Music Concourse'], ['n27254000', 'Martin Luther King Jr Dr'], ['n27189000', 'Nancy Pelosi Dr'], ['n27188000', 'John F. Kennedy Dr']]),
  }),
  Object.freeze({
    id: 'alamo', name: 'Alamo Square and the Panhandle', short: 'Painted Ladies · Steiner · Fell · Panhandle · Oak', laps: 1, level: 1, pace: .945, closed: true, start: 40, runOut: 180,
    // (the line on Oak St at Central Ave, 740 m of flat wide one-way street before the first turn, so the
    // field strings out before it; up Scott St by the square, east on Fulton St, south on Steiner St past
    // the Painted Ladies, down Fell St along the Panhandle to Masonic Ave and back east on Oak St.
    // The lap crosses itself at Fell and Scott, 1.2 km apart on the lap: a field never meets itself there)
    stops: Object.freeze([['n26326000', 'Oak St'], ['n26327000', 'Oak St'], ['n26319000', 'Oak St'], ['n26036000', 'Oak St'], ['n26031000', 'Oak St'], ['n26027000', 'Oak St at Scott St'], ['n26030000', 'Scott St'], ['n26052000', 'Scott St'], ['n26051000', 'Scott St'],
      ['n26055000', 'Fulton St'], ['n26042000', 'Steiner St'], ['n26040000', 'Steiner St'], ['n26041000', 'Painted Ladies'], ['n26038000', 'Fell St'], ['n26039000', 'Fell St'],
      ['n26030000', 'Fell St'], ['n26050000', 'Fell St'], ['n26058000', 'The Panhandle'], ['n26350000', 'The Panhandle'], ['n26354000', 'The Panhandle'], ['n26349000', 'The Panhandle'],
      ['n26347000', 'Masonic Ave'], ['n26345000', 'Oak St'], ['n26326000', 'Oak St']]),
    // (the crest on Fulton St above the square throws the quick car of 2026-12-24 off the ground: about half a second at 90 mph)
    jumps: Object.freeze([Object.freeze({ s: 1306, name: 'Fulton St at Alamo Square' })]),
  }),
  Object.freeze({
    id: 'hills', name: 'Russian Hill', short: 'Bay · Polk · Filbert over Hyde · Taylor', laps: 1, level: 6, pace: 1.09, closed: true, start: 40, runOut: 180, grade: HILLS_GRADE, jumps: HILLS_JUMPS,
    // (the line on Bay St west of Taylor St, 700 m of flat wide street to the first turn; across Hyde St
    // (the cable car line), south up Polk St, east up Filbert St, over the crest at Hyde St (the cable car
    // line again) and down the steepest block in the city to Leavenworth St, on down to Taylor St, and down
    // Taylor St to Bay St. race/hills.mjs: the crests the course keeps as jumps)
    stops: Object.freeze([['n25524000', 'Bay St at Taylor St'], ['n25535000', 'Bay St'], ['n25536000', 'Bay St'], ['n25577000', 'Bay St at Hyde St'], ['n25583000', 'Bay St'], ['n26701000', 'Polk St'],
      ['n26702000', 'Polk St'], ['n26690000', 'Polk St'], ['n26691000', 'Polk St'], ['n26688000', 'Polk St'], ['n25564000', 'Filbert St'], ['n25561000', 'Filbert St'],
      ['n25553000', 'Filbert St at Hyde St'], ['n25517000', 'Filbert St'], ['n25493000', 'Filbert St'], ['n25494000', 'Taylor St'], ['n25498000', 'Taylor St'],
      ['n25520000', 'Taylor St'], ['n25468000', 'Taylor St'], ['n25523000', 'Taylor St'], ['n25524000', 'Bay St at Taylor St']]),
  }),
  Object.freeze({
    id: 'ocean', name: 'Ocean Beach circuit', short: 'Irving · Great Highway · Kirkham · 41st', laps: 1, level: 2, pace: 1.01, closed: true, start: 48, runOut: 180,
    // Turn south off Irving. The divided end of Lincoln Way would require a U-turn at race speed.
    bounds: Object.freeze([-10600, -8700, 3200, 4300]),
    stops: Object.freeze([['n27798000', 'Irving St'], ['n27962000', 'Great Hwy'], ['n27945000', 'Kirkham St'],
      ['n27795000', '41st Ave'], ['n27798000', 'Irving St']]),
  }),
  Object.freeze({
    id: 'south-beach', name: 'South Beach sprint', short: 'Embarcadero · Ballpark · 3rd · Folsom', laps: 1, level: 8, pace: 1.045, start: 50, runOut: 150,
    bounds: Object.freeze([-800, 1000, 0, 2400]),
    stops: Object.freeze([['n23597000', 'The Embarcadero at Brannan St'], ['n23592000', 'King St'], ['n23799000', 'Ballpark'],
      ['n24583000', '3rd St at Folsom St'], ['n24545000', 'Folsom St']]),
  }),
  // Iconic San Francisco (Broderick, 2026-12-15: "make more races through iconic parts of the city").
  Object.freeze({
    id: 'golden-gate', name: 'Golden Gate sprint', short: 'Presidio · Crissy Field bluffs · under the bridge · Baker Beach', laps: 1, level: 12, pace: .975, start: 320, runOut: 150, grade: Object.freeze({ kerb: 5 }),
    // (west on Lincoln Blvd through the Presidio from the Main Post, along the bluffs over Crissy Field,
    // under the bridge's south approach by the toll plaza, then south along the cliffs to Baker Beach.
    // Every node: the route builder would leave Lincoln Blvd for the post's side streets. The line 320 m on,
    // past the post's narrow one-way block, so the 2 by 4 grid stands on the two-way road)
    bounds: Object.freeze([-8200, -4800, -1800, 1200]),
    stops: Object.freeze([['n51239000', 'Lincoln Blvd'], ['n51310000', 'Lincoln Blvd'], ['n51301000', 'Lincoln Blvd'], ['n51300000', 'Lincoln Blvd'], ['n51299000', 'Lincoln Blvd'],
      ['n51298000', 'Lincoln Blvd'], ['n51342000', 'Lincoln Blvd'], ['n51343000', 'Lincoln Blvd'], ['n51485000', 'Lincoln Blvd'], ['n51338000', 'Crissy Field bluffs'], ['n51337000', 'Lincoln Blvd'],
      ['n51328000', 'Lincoln Blvd'], ['n51327000', 'Lincoln Blvd'], ['n51326000', 'Lincoln Blvd'], ['n51185000', 'Lincoln Blvd'], ['n51331000', 'Lincoln Blvd'], ['n51346000', 'Golden Gate Bridge'],
      ['n51347000', 'Lincoln Blvd'], ['n51348000', 'Lincoln Blvd'], ['n54122000', 'Lincoln Blvd'], ['n51353000', 'Battery East'], ['n51369000', 'Lincoln Blvd'], ['n54136000', 'Lincoln Blvd'],
      ['n51370000', 'Lincoln Blvd'], ['n51382000', 'Lincoln Blvd'], ['n51383000', 'Baker Beach']]),
  }),
  Object.freeze({
    id: 'castro', name: 'Castro and Dolores Park', short: 'Castro St · 18th St · Dolores Park · Church St · Market St', laps: 1, level: 7, pace: 1, closed: true, start: 40, runOut: 180,
    // (the line on Castro St at Market under the rainbow flag, south to 18th St, east past the Castro's
    // shops to Church St at the corner of Dolores Park, north down Church St on the J line to Market St,
    // and west up Market St to Castro. Not Dolores St: its palm median hides every turn board)
    bounds: Object.freeze([-4000, -2600, 2800, 4300]),
    stops: Object.freeze([['n25814000', 'Castro St'], ['n25813000', 'Castro St at 18th St'], ['n25712000', 'Dolores Park'], ['n25881000', 'Church St'], ['n25814000', 'Castro St']]),
  }),
  Object.freeze({
    id: 'coit', name: 'Chinatown to Telegraph Hill', short: 'Grant Ave · Dragon Gate · Chinatown · Stockton St · Washington Square · Telegraph Hill', laps: 1, level: 4, pace: 1.025, start: 40, runOut: 541,
    // (the line on Grant Ave just past Post St, north through the Dragon Gate at Bush St and up Chinatown's
    // main street to Broadway, a jog west to Stockton St, north into North Beach past Washington Square, east
    // on Lombard St and onto Telegraph Hill Blvd: the finish is at the foot of the climb to Coit Tower, and the
    // run-out climbs on to the tower's lot. Every node: the route builder would take the preferred waterfront
    // streets. Grant Ave runs north only as far as Broadway (its next block is one way south); not up Kearny
    // St, which the Portsmouth Square footbridge's collider closes, nor through the Stockton St tunnel, where
    // the ground lattice is the hill over it; not from Columbus Ave, which meets Lombard St at a hairpin)
    // (graded to Telegraph Hill Blvd only: the boulevard keeps its own grade, city-surfaces/telegraph, and its
    // switchbacks throw a car at race pace, so the finish comes before them)
    grade: CHINATOWN_GRADE, jumps: CHINATOWN_JUMPS,
    bounds: Object.freeze([-1800, -700, -1100, 1000]),
    stops: Object.freeze([['n24660000', 'Grant Ave'], ['n54155000', 'Grant Ave'], ['n24661000', 'Grant Ave'], ['n24663000', 'Grant Ave'], ['n24662000', 'Grant Ave'], ['n24741000', 'Dragon Gate'], ['n24747000', 'Grant Ave'], ['n24752000', 'Grant Ave'], ['n24751000', 'Grant Ave'], ['n24749000', 'Chinatown'],
      ['n24986000', 'Grant Ave'], ['n30770000', 'Grant Ave'], ['n24781000', 'Grant Ave'], ['n25030000', 'Grant Ave'], ['n25032000', 'Grant Ave'], ['n25031000', 'Grant Ave'], ['n25060000', 'Broadway'],
      ['n25057000', 'Stockton St at Broadway'], ['n25335000', 'Stockton St'], ['n25351000', 'Stockton St'], ['n25352000', 'Stockton St at Columbus Ave'], ['n25365000', 'Stockton St'], ['n25366000', 'Washington Square'],
      ['n25395000', 'Stockton St'], ['n25398000', 'Stockton St'], ['n25382000', 'Lombard St'], ['n25383000', 'Lombard St'], ['n25371000', 'Lombard St'], ['n25373000', 'Telegraph Hill Blvd'],
      ['n50128000', 'Telegraph Hill'], ['n35014000', 'Coit Tower']]),
  }),
  Object.freeze({
    id: 'lombard', name: 'Lombard Street', short: 'Bay St · Hyde St cable car · the crooked block · Lombard St · Polk St', laps: 3, level: 9, pace: 1.02, closed: true, start: 40, runOut: 180,
    // (the line on Bay St at Polk St, east to Hyde St, south up the cable car line over Chestnut St to the
    // top of the crooked block at Lombard St, west down Russian Hill on Lombard St to Polk St and north to
    // Bay St, three times. The climb brings the field to the hilltop turn slowly. Not down the block's eight
    // bends: a race car cannot make them. Not on Van Ness Ave or Lombard St west of it: their two one-way
    // carriageways jog at every junction.)
    // (graded from the top of Hyde St on: Lombard St's narrow block from Hyde St to Larkin St with its
    // pavements, as race/hills.mjs does. Hyde St is left to the cable car jump's own grade, crest.mjs: its
    // level crossing at Chestnut St throws a climbing car too, the jump the course keeps)
    grade: Object.freeze({ from: 610, kerb: 8, kerbSpan: Object.freeze([610, 800]) }),
    // (the jumps the course keeps, by lap metre: the climb's level crossings on Hyde St)
    jumps: Object.freeze([Object.freeze({ s: 400, name: 'Hyde St at Francisco St' }), Object.freeze({ s: 480, name: 'Hyde St at Chestnut St' })]),
    // (the crest the climb ends on: Hyde St levels out into the Lombard St crossing, and a car over it at
    // climbing pace goes light just as it turns. The drivers plan to be at turning speed before it.)
    lips: Object.freeze([Object.freeze({ s: 552, to: 580, name: 'Hyde St at Lombard St' })]),
    // (the row of cars waiting at the top of the bends, lombard/queue.mjs, takes half of the turn's way out: away for the race)
    clear: Object.freeze([Object.freeze([576, 624])]),
    bounds: Object.freeze([-3000, -2000, -1400, -500]),
    stops: Object.freeze([['n26701000', 'Bay St'], ['n30059000', 'Bay St'], ['n25583000', 'Bay St'], ['n25577000', 'Hyde St'], ['n30027000', 'Hyde St'], ['n25571000', 'Hyde St at Chestnut St'],
      ['n25570000', 'Hyde St'], ['n25565000', 'The crooked block'], ['n25566000', 'Lombard St'], ['n26691000', 'Polk St'], ['n26690000', 'Polk St'], ['n26702000', 'Polk St'], ['n26701000', 'Bay St']]),
  }),
  // The two streets every visitor knows (Broderick, 2026-12-25: "let's do a California Street and a Market Street race as well").
  Object.freeze({
    // (east from Fillmore St, up past Lafayette Park, down to Van Ness Ave, over the top of Nob Hill along the cable car
    // line, and down eight blocks that fall 280 ft through Chinatown to the bay: race/california.mjs, the level crossings
    // kept as jumps)
    id: 'california', name: 'California Street', short: 'Fillmore · Nob Hill · Chinatown · the drop to the bay', laps: 1, level: 3, pace: 1, start: 130, runOut: 150, grade: CALIFORNIA_GRADE, jumps: CALIFORNIA_JUMPS,
    bounds: Object.freeze([-3800, 0, 0, 1000]),
    stops: Object.freeze([['n26611000', 'California St'], ['n26610000', 'California St'], ['n26605000', 'California St'], ['n26534000', 'California St'], ['n26533000', 'California St'], ['n26529000', 'Lafayette Park'], ['n26508000', 'California St'],
      ['n26500000', 'California St'], ['n25225000', 'California St'], ['n25221000', 'California St'], ['n25294000', 'California St'], ['n25252000', 'California St'], ['n25236000', 'California St'], ['n25231000', 'California St'],
      ['n25091000', 'Nob Hill'], ['n25088000', 'California St'], ['n25082000', 'California St'], ['n25073000', 'California St'], ['n25002000', 'California St at Powell St'], ['n24989000', 'California St'], ['n24999000', 'California St'],
      ['n30769000', 'California St'], ['n24980000', 'California St'], ['n24984000', 'California St'], ['n24751000', 'Chinatown'], ['n24746000', 'California St'], ['n24748000', 'California St'], ['n24731000', 'California St'],
      ['n24729000', 'Montgomery St'], ['n24688000', 'California St'], ['n24685000', 'California St'], ['n24675000', 'California St'], ['n24674000', 'California St'], ['n24568000', 'California St'], ['n30049000', 'California St']]),
  }),
  Object.freeze({
    // (downhill, not up: from the foot of Twin Peaks through the curves of upper Market St to the Castro, then straight
    // through downtown with the Ferry Building's clock tower at the end of the street)
    // (it starts past Clayton St and Eagle St: the grade of the starting field would fold those streets, city-surfaces/road-folds.mjs)
    // (its grade ends before Steuart St, whose ground the small phone race has baked)
    // (`corner`: off the curb corner at Octavia St, and `aside`: off the houses on the right lane of upper Market St)
    id: 'market', name: 'Market Street', short: 'Twin Peaks · the Castro · Civic Center · Ferry Building', laps: 1, level: 11, pace: 1.1, start: 205, runOut: 150, straight: true, grade: Object.freeze({ from: 140, spare: 8, to: 6170, bank: .05, kerb: 5, most: 6 }), corner: Object.freeze({ c8759101: [1, [-2602.5, 2614]] }), aside: Object.freeze({ c8774103: 1.5, c8773101: 3, c8772103: 3, c8772102: 2, c8772101: 1 }),
    bounds: Object.freeze([-4700, 200, 0, 4700]),
    stops: Object.freeze([['n26152000', 'Market St'], ['n26180000', 'Market St'], ['n26185000', 'Market St'], ['n33567000', 'Market St'], ['n32920000', 'Market St'], ['n26175000', 'Market St'], ['n26165000', 'Market St'],
      ['n32923000', 'Market St'], ['n32922000', 'Market St'], ['n25829000', 'Market St'], ['n25830000', 'Market St'], ['n25827000', 'Market St'], ['n25820000', 'Market St'], ['n25814000', 'The Castro'],
      ['n25804000', 'Market St'], ['n25806000', 'Market St'], ['n25880000', 'Market St'], ['n25881000', 'Market St'], ['n25878000', 'Market St'], ['n25865000', 'Market St'], ['n30758000', 'Market St'],
      ['n30757000', 'Market St'], ['n30759000', 'Market St'], ['n30756000', 'Market St'], ['n30755000', 'Market St'], ['n30753000', 'Market St'], ['n30752000', 'Market St'], ['n30750000', 'Market St'],
      ['n30749000', 'Market St'], ['n30748000', 'Market St'], ['n30747000', 'Market St'], ['n30746000', 'Market St'], ['n30745000', 'Civic Center'], ['n24429000', 'Market St'], ['n30742000', 'Market St'],
      ['n24922000', 'Market St'], ['n24898000', 'Market St'], ['n30739000', 'Market St'], ['n34016000', 'Market St'], ['n24892000', 'Union Square'], ['n54124000', 'Market St'], ['n30768000', 'Market St'],
      ['n30738000', 'Market St'], ['n30737000', 'Market St'], ['n30735000', 'Market St'], ['n30734000', 'Market St'], ['n30731000', 'Market St'], ['n30730000', 'Market St'], ['n30729000', 'Market St'],
      ['n30728000', 'Market St'], ['n30727000', 'Ferry Building'], ['n30726000', 'Market St'], ['n30725000', 'Ferry Building']]),
  }),
  // Long, flat races for a smart trainer (owner on the trainer, 2026-12-29: "some of these races are too hard ... with the
  // trainer. So there should be a lot longer races with maybe less curves"). `long`: off the ladder, listed first while a
  // trainer is connected (long-races.mjs), each 10 to 25 km on the city's flattest wide streets with few corners. Every
  // street named in `only`: the route builder would take the side streets of the Sunset grid.
  Object.freeze({
    // (JFK Drive end to end through Golden Gate Park, gently down from the Conservatory of Flowers to Ocean Beach, then left
    // onto the Great Highway and 5 km flat along the beach to Lake Merced)
    id: 'park-beach', name: 'Golden Gate Park to Lake Merced', short: 'JFK Drive · de Young · Ocean Beach · Great Highway', laps: 1, pace: 1, long: true, start: 130, runOut: 150,
    // (the rise on JFK Drive at Transverse Dr: at 110 mph the car leaves the road for half a second, a jump the course keeps)
    jumps: Object.freeze([Object.freeze({ s: 2235, name: 'John F. Kennedy Dr' })]),
    bounds: Object.freeze([-10700, -5200, 2200, 8200]),
    stops: Object.freeze([['n26443000', 'John F. Kennedy Dr'], ['n27185000', 'John F. Kennedy Dr'], ['n32855000', 'Conservatory of Flowers'], ['n27188000', 'John F. Kennedy Dr'], ['n27187000', 'John F. Kennedy Dr'],
      ['n27197000', 'John F. Kennedy Dr'], ['n27257000', 'John F. Kennedy Dr'], ['n27260000', 'de Young'], ['n27259000', 'John F. Kennedy Dr'], ['n27451000', 'John F. Kennedy Dr'], ['n27464000', 'John F. Kennedy Dr'],
      ['n27524000', 'John F. Kennedy Dr'], ['n27820000', 'Spreckels Lake'], ['n27826000', 'John F. Kennedy Dr'], ['n32850000', 'John F. Kennedy Dr'], ['n32849000', 'John F. Kennedy Dr'], ['n27827000', 'John F. Kennedy Dr'], ['n27869000', 'John F. Kennedy Dr'],
      ['n32842000', 'John F. Kennedy Dr'], ['n27967000', 'Dutch Windmill'], ['n32846000', 'John F. Kennedy Dr'], ['n27966000', 'Ocean Beach'], ['n27942000', 'Great Hwy'], ['n32904000', 'Great Hwy at Sloat Blvd'], ['n33521000', 'Lake Merced']]),
  }),
  Object.freeze({
    // (the Great Highway along Ocean Beach, round the top of Lake Merced, up Sunset Blvd and down Lincoln Way to the beach,
    // twice: four corners a lap, left turns all, and the climb up Sunset Blvd rises 35 m in 3.8 km)
    id: 'ocean-loop', name: 'Great Highway loop', short: 'Great Hwy · Lake Merced · Sunset Blvd · Lincoln Way', laps: 2, pace: 1, closed: true, long: true, start: 130, runOut: 180, straight: true,
    only: Object.freeze(['Great Hwy', 'Skyline Blvd', 'Lake Merced Blvd', 'Sunset Blvd', '36th Ave', 'Lincoln Way']),
    // (Sunset Blvd humps where four avenues' cross streets meet it, a block apart: at 110 mph the car hops each, by lap metre)
    jumps: Object.freeze([['Sunset Blvd at Ortega St', 8370], ['Sunset Blvd at Noriega St', 8578], ['Sunset Blvd at Moraga St', 8790], ['Sunset Blvd at Judah St', 9412]].map(([name, s]) => Object.freeze({ s, name }))),
    bounds: Object.freeze([-10700, -8400, 3000, 8200]),
    stops: Object.freeze([['n27942000', 'Great Hwy'], ['n32904000', 'Great Hwy at Sloat Blvd'], ['n33521000', 'Skyline Blvd'], ['n33519000', 'Lake Merced Blvd'], ['n23308000', 'Sunset Blvd'],
      ['n27737000', 'Sunset Blvd'], ['n27745000', 'Lincoln Way'], ['n27964000', 'Lincoln Way'], ['n27942000', 'Great Hwy']]),
  }),
  Object.freeze({
    // (west on Geary Blvd from Arguello through the Richmond, over the rise at the top and down Point Lobos Ave past the
    // Cliff House to the beach, then the Great Highway south to Lake Merced)
    id: 'geary-beach', name: 'Geary Boulevard to the beach', short: 'Geary Blvd · the Richmond · Cliff House · Great Highway', laps: 1, pace: 1, long: true, start: 130, runOut: 150, straight: true,
    // (`hold`: the Great Hwy's node at Lincoln Way stays where it is: run straight over it, the lane meets the kerb of the junction's island)
    hold: Object.freeze(['c6436201']),
    // (graded along Geary Blvd only: Point Lobos Ave down to the Cliff House is laid level already (road-level), and a course
    // grade over it left 4 cm bumps in its outer lanes and lifted the curb cars there, city-surfaces/road-bench)
    grade: Object.freeze({ to: 4000 }),
    only: Object.freeze(['Geary Blvd', 'Point Lobos Ave', 'Great Hwy']),
    bounds: Object.freeze([-10700, -5000, 800, 8200]),
    stops: Object.freeze([['n27229000', 'Geary Blvd'], ['n27917000', 'Point Lobos Ave'], ['n33559000', 'Cliff House'], ['n27942000', 'Great Hwy'], ['n32904000', 'Great Hwy at Sloat Blvd'], ['n33521000', 'Lake Merced']]),
  }),
]);

/**
 * Courses that only a game's start runs (sticky/opening-starts.mjs): not in the race menu, the ladder, the daily race or the
 * shared boards.
 */
export const START_COURSES = Object.freeze([
  // (the ladder's Chinatown race with its line 125 m earlier, on Lombard St: at the ladder race's own line, on the hill, the
  // field is slow, and the cars that are in stand in the way of the last. `sameRoad`: the ladder race grades the road)
  Object.freeze({ ...COURSES.find((c) => c.id === 'coit'), id: 'chinatown', level: undefined, runOut: 666, sameRoad: true }),
  Object.freeze({
    // (owner, 2026-12-24: "a level where I start in Golden Gate Park and you have to run down JFK": the park's main
    // road end to end, from the Panhandle past the Conservatory of Flowers, the de Young, Spreckels Lake and the bison
    // to the Dutch windmill and Ocean Beach. Every node: the route builder would leave it for the park's side roads.
    // The line 130 m on, so the whole grid stands on the wide two-way road)
    id: 'jfk', name: 'JFK Drive to Ocean Beach', short: 'JFK Drive · Conservatory · de Young · Ocean Beach', laps: 1, pace: 1, start: 130, runOut: 150,
    bounds: Object.freeze([-10700, -5200, 2200, 3700]),
    stops: Object.freeze([['n26443000', 'John F. Kennedy Dr'], ['n27185000', 'John F. Kennedy Dr'], ['n32855000', 'Conservatory of Flowers'], ['n27188000', 'John F. Kennedy Dr'], ['n27187000', 'John F. Kennedy Dr'],
      ['n27197000', 'John F. Kennedy Dr'], ['n27257000', 'John F. Kennedy Dr'], ['n27260000', 'de Young'], ['n27259000', 'John F. Kennedy Dr'], ['n27451000', 'John F. Kennedy Dr'], ['n27464000', 'John F. Kennedy Dr'],
      ['n27524000', 'John F. Kennedy Dr'], ['n27820000', 'Spreckels Lake'], ['n27826000', 'John F. Kennedy Dr'], ['n32850000', 'John F. Kennedy Dr'], ['n32849000', 'John F. Kennedy Dr'], ['n27827000', 'John F. Kennedy Dr'], ['n27869000', 'John F. Kennedy Dr'],
      ['n32842000', 'John F. Kennedy Dr'], ['n27967000', 'Dutch Windmill'], ['n32846000', 'John F. Kennedy Dr'], ['n27966000', 'Ocean Beach']]),
  }),
  Object.freeze({
    // (owner, 2026-12-24: "take advantage of San Francisco's hills ... showcase the jumping": up Divisadero St from Geary Blvd
    // to the ridge at Broadway, over the top with the bay ahead, and down six blocks that fall 300 ft to the Marina)
    id: 'divisadero', name: 'Divisadero hill jumps', short: 'Divisadero St · over the top at Broadway · Marina Green', laps: 1, pace: 1, start: 130, runOut: 150, straight: true, grade: DIVISADERO_GRADE, jumps: DIVISADERO_JUMPS,
    bounds: Object.freeze([-4700, -3300, -1400, 1600]),
    stops: Object.freeze([['n26621000', 'Divisadero St'], ['n26623000', 'Divisadero St'], ['n26624000', 'Divisadero St'], ['n26810000', 'Divisadero St'], ['n26643000', 'Divisadero St'], ['n26818000', 'Divisadero St'],
      ['n26821000', 'Divisadero St'], ['n26824000', 'Divisadero St'], ['n26851000', 'Divisadero St'], ['n26855000', 'Divisadero St'], ['n26858000', 'Divisadero St'], ['n26864000', 'Divisadero St at Broadway'],
      ['n26876000', 'Divisadero St'], ['n26871000', 'Divisadero St'], ['n26872000', 'Divisadero St'], ['n26875000', 'Divisadero St'], ['n26967000', 'Divisadero St'], ['n26974000', 'Divisadero St'],
      ['n26977000', 'Divisadero St'], ['n27003000', 'Divisadero St'], ['n27004000', 'Divisadero St'], ['n26994000', 'Divisadero St'], ['n27012000', 'Divisadero St'], ['n26998000', 'Divisadero St'],
      ['n27015000', 'Marina Blvd'], ['n26796000', 'Marina Green'], ['n26799000', 'Marina Blvd'], ['n26791000', 'Marina Blvd'], ['n26795000', 'Marina Blvd']]),
  }),
  Object.freeze({
    // (over the top of the city's best known viewpoint and down: up to the lookouts, round both peaks with the whole city
    // below, and down Portola Dr's long curves, 500 ft lower, to West Portal)
    id: 'twinpeaks', name: 'Twin Peaks to West Portal', short: 'Twin Peaks Blvd · the lookout · Portola Dr · West Portal', laps: 1, pace: .97, start: 130, runOut: 150, straight: true, grade: TWIN_PEAKS_GRADE, jumps: TWIN_PEAKS_JUMPS,
    bounds: Object.freeze([-7000, -4400, 4000, 6900]),
    stops: Object.freeze([['n26134000', 'Twin Peaks Blvd'], ['n26223000', 'Twin Peaks'], ['n32928000', 'Twin Peaks Blvd'], ['n32930000', 'Twin Peaks Blvd'], ['n22415000', 'Twin Peaks Blvd'], ['n22435000', 'Portola Dr'], ['n22436000', 'Portola Dr'],
      ['n22424000', 'Portola Dr'], ['n22433000', 'Portola Dr'], ['n22840000', 'Portola Dr'], ['n22837000', 'Portola Dr'], ['n22828000', 'Portola Dr'], ['n22830000', 'Portola Dr'], ['n22835000', 'Portola Dr'],
      ['n22921000', 'Portola Dr'], ['n22924000', 'Portola Dr'], ['n22943000', 'Portola Dr'], ['n22933000', 'Portola Dr'], ['n22939000', 'Portola Dr'], ['n23141000', 'West Portal']]),
  }),
  Object.freeze({
    // (the steepest way from Pacific Heights to the bay: up Fillmore St past Japantown, over the edge at Broadway and down three
    // blocks that fall a foot in five, race/fillmore.mjs, on through Cow Hollow to the Marina Green)
    id: 'fillmore', name: 'Fillmore Street plunge', short: 'Japantown · over the edge at Broadway · Cow Hollow · Marina Green', laps: 1, pace: 1, start: 130, runOut: 150, straight: true, grade: FILLMORE_GRADE, jumps: FILLMORE_JUMPS,
    bounds: Object.freeze([-4100, -3100, -1400, 1900]),
    stops: Object.freeze([['n25971000', 'Fillmore St'], ['n25973000', 'Fillmore St'], ['n26044000', 'Fillmore St'], ['n26586000', 'Fillmore St'], ['n26589000', 'Fillmore St'], ['n26590000', 'Fillmore St'], ['n26592000', 'Japantown'],
      ['n26607000', 'Fillmore St'], ['n26608000', 'Fillmore St'], ['n26602000', 'Fillmore St'], ['n26609000', 'Fillmore St'], ['n26611000', 'Fillmore St'], ['n26639000', 'Fillmore St'], ['n26648000', 'Fillmore St'],
      ['n26649000', 'Fillmore St'], ['n26653000', 'Fillmore St'], ['n26657000', 'Fillmore St'], ['n26670000', 'Fillmore St at Broadway'], ['n26663000', 'Fillmore St'], ['n26664000', 'Fillmore St'], ['n26667000', 'Fillmore St'],
      ['n26676000', 'Fillmore St'], ['n26746000', 'Fillmore St'], ['n26747000', 'Fillmore St'], ['n26750000', 'Fillmore St'], ['n26751000', 'Fillmore St'], ['n26763000', 'Fillmore St'], ['n26764000', 'Fillmore St'],
      ['n26784000', 'Fillmore St'], ['n26786000', 'Fillmore St'], ['n26790000', 'Fillmore St'], ['n26797000', 'Fillmore St'], ['n26791000', 'Marina Green']]),
  }),
  Object.freeze({
    // (southeast on Columbus Ave from the end of the cable car line, through North Beach with the Transamerica Pyramid straight
    // ahead, past its foot and between the towers of Montgomery St to Market St)
    // (its grade begins past Bay St, whose ground the small phone race has baked)
    id: 'columbus', name: 'Columbus Avenue to the Pyramid', short: 'Columbus Ave · North Beach · Transamerica Pyramid · Montgomery St', laps: 1, pace: 1.03, start: 130, runOut: 100, grade: Object.freeze({ from: 460 }), only: Object.freeze(['Columbus Ave', 'Montgomery St']),
    bounds: Object.freeze([-2400, -600, -1400, 900]),
    stops: Object.freeze([['n25598000', 'Columbus Ave'], ['n25576000', 'Columbus Ave'], ['n25573000', 'Columbus Ave'], ['n25533000', 'Columbus Ave'], ['n25534000', 'Columbus Ave'], ['n25525000', 'Columbus Ave'], ['n25526000', 'Columbus Ave'],
      ['n25468000', 'Columbus Ave'], ['n25465000', 'Columbus Ave'], ['n25462000', 'Columbus Ave'], ['n25442000', 'Columbus Ave'], ['n30710000', 'Columbus Ave'], ['n25424000', 'Columbus Ave'], ['n25364000', 'Washington Square'],
      ['n25352000', 'Columbus Ave'], ['n25332000', 'Columbus Ave'], ['n25330000', 'Columbus Ave'], ['n25321000', 'North Beach'], ['n24794000', 'Columbus Ave'], ['n24792000', 'Columbus Ave'], ['n24791000', 'Columbus Ave'],
      ['n24766000', 'Columbus Ave'], ['n24782000', 'Columbus Ave'], ['n24758000', 'Transamerica Pyramid'], ['n24757000', 'Montgomery St'], ['n24756000', 'Montgomery St'], ['n24755000', 'Montgomery St'], ['n24734000', 'Montgomery St'],
      ['n24729000', 'Montgomery St'], ['n24726000', 'Montgomery St'], ['n24716000', 'Montgomery St'], ['n24678000', 'Montgomery St'], ['n24623000', 'Montgomery St'], ['n30735000', 'Montgomery St']]),
  }),
]);

/** The north course's line, metres past course.mjs COURSE.start: room on the route for the grid's back row. */
export const NORTH_GRID = 12;
/**
 * The nearest point of `path` (route.path: xs, zs, cum) to (x, z) among its segments from metre s0 to
 * s1: { s, d (+ right of travel), dist }. A car's own place on the course: a hairpin's other leg, or
 * the same street on the next lap, lies outside its window.
 */
export function projectWindow(path, x, z, s0, s1) {
  const { xs, zs, cum } = path, n = xs.length;
  let lo = 0, hi = n - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= s0) lo = m; else hi = m - 1; }
  let best = { s: Math.max(0, s0), d: 0, dist: Infinity };
  for (let i = Math.max(0, lo); i + 1 < n && cum[i] <= s1; i++) {
    const ax = xs[i], az = zs[i], ex = xs[i + 1] - ax, ez = zs[i + 1] - az, l2 = ex * ex + ez * ez;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
    const px = ax + ex * t, pz = az + ez * t, dist = Math.hypot(x - px, z - pz);
    if (dist < best.dist) { const l = Math.sqrt(l2); best = { s: cum[i] + t * l, d: l > 0 ? ((x - px) * -ez + (z - pz) * ex) / l : 0, dist }; }
  }
  return best;
}
/** A car's window on the course: from this far behind its counted metre to this far ahead (m). */
export const WINDOW = Object.freeze({ back: 40, ahead: 160 });
/** `route` with nearest(x, z, hint): in the car's window about `hint` when given, else as the route's own. */
export function windowedRoute(route, base = route.nearest) {
  return { ...route, nearest: (x, z, hint) => (Number.isFinite(hint) ? projectWindow(route.path, x, z, hint - WINDOW.back, hint + WINDOW.ahead) : base(x, z)) };
}
/** Checkpoint gates: one each `gateEvery` m from 400 m after the start (a car counts the finish only past them all). */
export const COURSE_RULES = Object.freeze({ gateEvery: 700, gateFirst: 400, bounds: Object.freeze([-9000, 2000, -2500, 4000]), cellEvery: 380, cellFirst: 300, cellLast: 220 });

/**
 * A closed course's route: the lap repeated `laps` times and a run-out, one makeRoute; nearest(x, z,
 * hint) picks the lap nearest the car's own counted metre `hint` (lap 1 without one).
 */
function unrolled(lapItinerary, laps, runOut) {
  const lap = makeRoute(lapItinerary), L = lap.length;
  const extra = [];
  // (the run-out: the first edges of the lap again, to `runOut` metres past the line)
  let got = 0;
  for (const e of lapItinerary.edges) {
    if (got >= runOut) break;
    extra.push(e);
    for (let i = 1; i < e.points.length; i++) got += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]);
  }
  const edges = [];
  for (let k = 0; k < laps; k++) edges.push(...lapItinerary.edges);
  edges.push(...extra);
  const all = makeRoute({ edges, districts: lapItinerary.districts.flatMap((d) => Array.from({ length: laps }, (_, k) => ({ ...d, s: d.s + k * L }))) });
  const most = all.length;
  void most;
  // (a car's nearest point: in its own window of the unrolled laps; with no car, on lap 1)
  return { ...windowedRoute(all, (x, z) => lap.nearest(x, z)), lap, lapLength: L, closed: true };
}

/** A divided street's junction node at most this far off the straight line between its carriageway's points (m) is on the line. */
const JOG = 9, JOG_OVER = 40;
/**
 * `itinerary` with each one-way carriageway of a divided street run straight over its junctions. The road graph gives both
 * carriageways of Market St one node at each cross street, on the middle line, so a route on it would swerve 7 m to the left and
 * back at every junction. The node moves onto the line between the points before and after it.
 * `corner`: { edge id: [index, point] or a list of them }, points of the road graph moved clear of a curb corner.
 * `aside`: { edge id: metres to the left }, a street whose houses stand on its right lane (the survey's width is more than the street's).
 * `hold`: edge ids whose first node stays where the road graph has it (a junction island's kerb stands on the straight line).
 */
export function straightened(itinerary, corner = {}, aside = {}, hold = []) {
  const moved = (id, i) => { const c = corner[id]; return c && (Array.isArray(c[0]) ? c : [c]).find((m) => m[0] === i)?.[1]; };
  const edges = itinerary.edges.map((e) => ({ ...e, points: e.points.map((p, i) => [...(moved(e.id, i) ?? p)]) }));
  for (const e of edges) {
    const by = aside[e.id], was = by && e.points.map((p) => [...p]);
    if (by) for (let i = 1; i < was.length - 1; i++) {
      const dx = was[i + 1][0] - was[i - 1][0], dz = was[i + 1][1] - was[i - 1][1], l = Math.hypot(dx, dz) || 1;
      e.points[i] = [was[i][0] + dz / l * by, was[i][1] - dx / l * by];
    }
  }
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1], b = edges[i];
    if (!a.oneway || !b.oneway || a.name !== b.name || hold.includes(b.id)) continue;
    // (a long piece keeps its own line past JOG_OVER m from the node: the curbs follow it)
    const n = b.points[0];
    const near = (list, at) => { const [o, w] = [list[at], n], l = Math.hypot(o[0] - w[0], o[1] - w[1]); if (l > JOG_OVER * 1.2) list.splice(list === a.points ? at + 1 : at, 0, [w[0] + (o[0] - w[0]) * JOG_OVER / l, w[1] + (o[1] - w[1]) * JOG_OVER / l]); };
    near(a.points, a.points.length - 2); near(b.points, 1);
    const p = a.points.at(-2), q = b.points[1], ex = q[0] - p[0], ez = q[1] - p[1], l2 = ex * ex + ez * ez;
    if (!(l2 > 1)) continue;
    const t = ((n[0] - p[0]) * ex + (n[1] - p[1]) * ez) / l2, on = [p[0] + ex * t, p[1] + ez * t];
    const jog = Math.hypot(on[0] - n[0], on[1] - n[1]);
    // (a jog a driver does not feel stays: the curbs follow the street's own line)
    if (t <= 0 || t >= 1 || jog > JOG || jog < 2) continue;
    a.points[a.points.length - 1] = on; b.points[0] = [...on];
  }
  // (the districts' metres are at nodes: the same node's metre on the new line)
  const ends = (list) => { let s = 0; return [0, ...list.map((e) => { for (let i = 1; i < e.points.length; i++) s += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]); return s; })]; };
  const was = ends(itinerary.edges), is = ends(edges);
  const districts = itinerary.districts.map((d) => ({ ...d, s: is[was.reduce((k, w, i) => (Math.abs(w - d.s) < Math.abs(was[k] - d.s) ? i : k), 0)] }));
  return { ...itinerary, edges, districts };
}

/**
 * The course `def` built on `roads` (world.mjs's corrected road graph): { id, name, short, laps, pace (the
 * field's pace on it, 1 when not given), closed, route (nearest takes a hint on a closed course), start, finish, gates, length (racing
 * metres), lapLength, startPose }. The north course is `north` (the game's north route).
 */
export function buildCourse(roads, def, { north = null } = {}) {
  if (def.north) {
    // (the line 12 m on from the one-car start, so the 2 by 4 grid stands on the route behind it)
    // (the game's north route, its nearest point windowed for a car in the race)
    const route = windowedRoute(north), start = COURSE.start + NORTH_GRID;
    const finish = finishMetre(route);
    return { ...def, route, start, finish, gates: COURSE.gates, length: finish - start, lapLength: finish - start, closed: false, startPose: route.at(start) };
  }
  // (`only`: the streets the course may use, where the route builder would leave it for one it prefers)
  const own = def.only ? { ...roads, edges: roads.edges.filter((e) => def.only.includes(e.name)) } : roads;
  const found = buildItinerary(own, def.stops, def.bounds ?? COURSE_RULES.bounds), it = def.straight ? straightened(found, def.corner, def.aside, def.hold) : found;
  let route;
  if (def.closed) route = unrolled(it, def.laps, def.runOut ?? 80);
  else route = windowedRoute(makeRoute(it));
  const lapLength = def.closed ? route.lapLength : route.length;
  const spans = airSpans(def);
  if (spans.length) route = { ...route, air: (a, b) => airBetween(spans, def.closed ? lapLength : Infinity, a, b) };
  const start = def.start ?? 40;
  const finish = def.closed ? start + def.laps * lapLength : route.length - (def.runOut ?? 60);
  const gates = [];
  for (let s = start + COURSE_RULES.gateFirst; s < finish - 100; s += COURSE_RULES.gateEvery) gates.push(Math.round(s));
  return { ...def, route, start, finish, gates: Object.freeze(gates), length: finish - start, lapLength, closed: Boolean(def.closed), startPose: route.at(start),
    boostSpots: courseBoostSpots(route, start, finish) };
}

/**
 * Where a car at race pace has its wheels off the road, by lap metre: each jump the course keeps, from its
 * lip `AIR.flight` m on, and each lip a climb ends on (def.lips: { s, to }). The speed plan does no braking
 * there (autopilot.mjs: route.air), so a driver is at the speed of the bend after it before he leaves the road.
 */
export const AIR = Object.freeze({ flight: 35 });
export function airSpans(def) {
  return [...(def.jumps ?? []).map((j) => [j.s, j.s + AIR.flight]), ...(def.lips ?? []).map((l) => [l.s, l.to])].sort((a, b) => a[0] - b[0]);
}
/** The metres of `spans` between route metres a and b (a closed course's spans repeat every `lap` m). */
export function airBetween(spans, lap, a, b) {
  if (!(b > a)) return 0;
  let got = 0;
  const k0 = Number.isFinite(lap) ? Math.floor(a / lap) : 0, k1 = Number.isFinite(lap) ? Math.floor(b / lap) : 0;
  for (let k = k0; k <= k1; k++) {
    const off = Number.isFinite(lap) ? k * lap : 0;
    for (const [s0, s1] of spans) got += Math.max(0, Math.min(b, s1 + off) - Math.max(a, s0 + off));
  }
  return got;
}

/**
 * The rivals' burst metres on a course (rival-driver.mjs boostCall, as DAX_BOOST.at on the north course):
 * the start of each straight at least BOOST_SPOTS.straight m long, BOOST_SPOTS.apart m or more apart, from
 * the line to BOOST_SPOTS.last m before the finish (a closed course's laps are one unrolled route).
 */
export const BOOST_SPOTS = Object.freeze({ straight: 200, turn: .15, apart: 300, first: 150, last: 150, step: 10 });
export function courseBoostSpots(route, start, finish) {
  const B = BOOST_SPOTS, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const straight = (s) => { const h0 = route.at(s).heading; for (let t = s + 20; t <= s + B.straight; t += 20) if (Math.abs(wrap(route.at(t).heading - h0)) > B.turn) return false; return true; };
  const spots = [];
  for (let s = start + B.first; s < finish - B.last; s += B.step) if ((!spots.length || s - spots.at(-1) >= B.apart) && straight(s)) spots.push(s);
  return Object.freeze(spots);
}

/** Every course in COURSES built on `roads`; the north course uses the game's own north route. */
export function buildCourses(roads, north, defs = COURSES) {
  // (with no road graph only the north course can be built)
  return defs.filter((def) => roads || def.north).map((def) => buildCourse(roads, def, { north }));
}

/** The courses nearest first from a point: [{ course, dist (m to its start) }]. */
export function coursesByDistance(courses, x, z) {
  return courses.map((course) => ({ course, dist: Math.hypot(course.startPose.x - x, course.startPose.z - z) })).sort((a, b) => a.dist - b.dist);
}

/**
 * The boost rows and gold cells of a course by the pickups' rules (pickups.mjs: rows of three about
 * 380 m apart; gold cells inside the sharpest bends). The north course keeps its own (PICKUPS).
 * Closed courses lay one lap's: a car meets them again on the next lap. Returns { rows, gold }.
 */
export function courseCells(course) {
  if (course.north) return { rows: PICKUPS.rows, gold: PICKUPS.gold };
  const R = COURSE_RULES, route = course.route, to = course.closed ? course.start + course.lapLength - 60 : course.finish - R.cellLast;
  const rows = [];
  for (let s = course.start + R.cellFirst; s < to; s += R.cellEvery) rows.push(Math.round(s));
  // gold: the apexes of the two sharpest bends of the lap (a risky line), not within 60 m of a row
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const bends = [];
  for (let s = course.start + 100; s < to; s += 10) bends.push({ s, t: Math.abs(wrap(route.at(s + 20).heading - route.at(s - 20).heading)) });
  bends.sort((a, b) => b.t - a.t);
  const gold = [];
  for (const b of bends) {
    if (gold.length >= 2 || b.t < .6) break;
    if (gold.every((g) => Math.abs(g - b.s) > 200) && rows.every((r) => Math.abs(r - b.s) > 60)) gold.push(b.s);
  }
  return { rows, gold: gold.sort((a, b) => a - b) };
}
