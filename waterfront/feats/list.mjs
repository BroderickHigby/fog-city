// The feats: things a driver can do once and tell about, in eight groups. Pure data, no DOM.
//
// Each feat: `id` (stable for ever: the career pays its XP once by it, the record keeps it), `group`, `name` (short),
// `how` (one line: what was done, shown on the note and on the page once it is done), `hint` (where or how to try,
// shown while it is not done), `xp` (25 to 400, by how hard it is: the career pays it, no cash), and for a feat
// that counts toward a number `goal` (the number) and `unit` (what is counted, for "4 of 8 hilltops"). A feat
// whose goal depends on the game (the districts with a challenge) has `goal: 'medalDistricts'` and the like:
// the number is filled in when the game is known (judge.mjs totals).
// judge.mjs decides when each is done; the ids there and here are held together by list.spec-node.mjs.

export const GROUPS = Object.freeze([
  { id: 'air', title: 'Air', tone: 'blue' },
  { id: 'hills', title: 'Hills', tone: 'gold' },
  { id: 'streets', title: 'Streets', tone: 'mint' },
  { id: 'sights', title: 'Sights', tone: 'violet' },
  { id: 'flow', title: 'Flow', tone: 'coral' },
  { id: 'cabbie', title: 'Cabbie', tone: 'gold' },
  { id: 'city', title: 'City', tone: 'pink' },
  { id: 'town', title: 'Around town', tone: 'mint' },
].map((g) => Object.freeze(g)));

const F = (group, id, name, xp, how, hint, extra = null) => Object.freeze({ id, group, name, xp, how, hint, ...extra });

export const FEATS = Object.freeze([
  // ---------------------------------------------------------------- Air: read from the car every frame
  F('air', 'air-1s', 'Lift-off', 75, 'A full second in the air.', 'Take a hill crest fast: Russian Hill and Telegraph Hill are full of them.'),
  F('air', 'air-2s', 'Hang time', 250, 'Two seconds in the air.', 'Only the biggest crests at full speed. Chestnut St on Russian Hill throws hardest.'),
  F('air', 'air-long', 'Long jump', 150, '80 ft covered in one jump.', 'Speed is distance: hit a crest flat out and keep it straight.'),
  F('air', 'air-stick', 'Stick the landing', 100, 'A second of air, landed soft and straight.', 'After a second of air, come down level and pointing the way you flew.'),
  F('air', 'air-triple', 'Hop, skip, jump', 125, 'Three jumps in 20 seconds without a scrape.', 'A street of crests in a row: half a second of air each, no scrape between.'),
  F('air', 'air-25', 'Frequent flyer', 100, '25 jumps of half a second or more.', 'Every jump of half a second counts.', { goal: 25, unit: 'jumps' }),
  // ---------------------------------------------------------------- Hills
  F('hills', 'hill-filbert', 'Filbert, top to bottom', 150, 'Down the steepest block in the city without a scrape.', 'Filbert St from Hyde St down to Leavenworth St on Russian Hill. Start at the top.'),
  F('hills', 'hill-22nd', 'The 22nd Street drop', 100, 'Down 22nd St from Vicksburg to Church without a scrape.', '22nd St in Noe Valley, as steep as Filbert. Start at Vicksburg St.'),
  F('hills', 'hill-lombard', 'Crooked and clean', 200, 'All eight bends of Lombard St without touching a curb.', 'Lombard St from Hyde St down to Leavenworth St. Slow and smooth.'),
  F('hills', 'hill-twin', 'Top of the city', 100, 'Up to Christmas Tree Point on Twin Peaks.', 'Twin Peaks Blvd winds up from Portola Dr to the top.'),
  F('hills', 'hills-4', 'Hill hopper', 100, 'The top of four of the city\'s hills.', 'Drive to the top of a hill. The page lists all eight.', { goal: 4, unit: 'hilltops' }),
  F('hills', 'hills-8', 'Every hilltop', 300, 'The top of all eight hills.', 'Twin Peaks, Telegraph, Nob, Russian, Bernal, Potrero, Mount Olympus and Alamo Square.', { goal: 8, unit: 'hilltops' }),
  // ---------------------------------------------------------------- Streets: whole streets in one go
  F('streets', 'st-market', 'Market Street, end to end', 200, 'Market St from the Ferry Building to Castro in one go.', 'Start at the Ferry Building or at Castro St, and stay on Market St.'),
  F('streets', 'st-embarcadero', 'The whole Embarcadero', 150, 'The Embarcadero from the Wharf to the ballpark in one go.', 'Along the piers from Fisherman\'s Wharf to the ballpark, either way.'),
  F('streets', 'st-great-hwy', 'The Great Highway', 200, 'All of the Great Highway along Ocean Beach in one go.', 'From the Cliff House to Skyline Blvd, either way, on the far west edge.'),
  F('streets', 'st-hyde', 'Hyde Street, hill to bay', 125, 'Hyde St from California St to the bay in one go.', 'Follow the cable car line from California St down to Beach St.'),
  F('streets', 'st-clean-3', 'Clean two', 75, 'Two miles in one drive without a scrape.', 'Keep it off the walls and the other cars for two miles.'),
  F('streets', 'st-clean-10', 'Clean six', 300, 'Six miles in one drive without a scrape.', 'Six miles without touching a thing. The Great Highway helps.'),
  F('streets', 'st-50k', 'Thirty miles', 150, '30 miles driven at the wheel.', 'Every mile you drive yourself counts.', { goal: 30, unit: 'miles' }),
  // ---------------------------------------------------------------- Sights: a place at a time of day (V, or Weather in the menu)
  F('sights', 'sky-fog-fare', 'Fog runner', 75, 'A fare finished in the marine fog.', 'Set the weather to Marine fog, then take a fare.'),
  F('sights', 'sky-coit-night', 'Coit after dark', 100, 'Up to Coit Tower at night.', 'Set the weather to Night and drive up Telegraph Hill Blvd.'),
  F('sights', 'sky-gg-dusk', 'Bridge at sundown', 125, 'The south end of the Golden Gate Bridge at sundown.', 'Set the weather to Golden hour, Wet dusk or Blue hour, then drive onto the bridge.'),
  F('sights', 'sky-peaks-fog', 'Above the fog', 100, 'Twin Peaks in the marine fog.', 'Set the weather to Marine fog, then drive up out of it to the top.'),
  F('sights', 'sky-dawn-beach', 'Dawn patrol', 75, 'The Great Highway in the early morning.', 'Set the weather to Early morning, then drive out to Ocean Beach.'),
  F('sights', 'sky-night-relics', 'Night hunter', 200, 'Three relics found in one night.', 'Set the weather to Night and hunt: three before it changes.', { goal: 3, unit: 'relics tonight' }),
  F('sights', 'sky-all-weather', 'All-weather cabbie', 200, 'A fare in each of the seven weathers.', 'Change the weather with V between fares.', { goal: 7, unit: 'weathers' }),
  // ---------------------------------------------------------------- Flow: a banked chain (the flow event)
  F('flow', 'flow-x3', 'On a roll', 50, 'A ×3 chain banked.', 'Chain five moves in free roam: near misses, drifts, air, speed.'),
  F('flow', 'flow-x5', 'Five alive', 150, 'A ×5 chain banked.', 'Fourteen moves in one chain, then let it bank.'),
  F('flow', 'flow-20', 'Twenty in a row', 200, 'A chain of 20 moves banked.', 'Keep a chain alive for 20 moves without a crash.'),
  F('flow', 'flow-50', 'Big tipper', 250, '$50 of tips from one chain.', 'Long chains at a high multiplier pay the most.'),
  F('flow', 'flow-thread', 'Thread the needle', 100, 'Between two cars at once in a banked chain.', 'A near miss on each side at the same moment.'),
  F('flow', 'flow-mix', 'Full repertoire', 150, 'A near miss, a drift, air and speed in one banked chain.', 'One chain with all four: pass close, slide, fly and go flat out.'),
  // ---------------------------------------------------------------- Cabbie
  F('cabbie', 'cab-10', 'Regular', 75, 'Ten fares finished.', 'Find a fare and drive the rider there.', { goal: 10, unit: 'fares' }),
  F('cabbie', 'cab-50', 'Fifty fares', 250, 'Fifty fares finished.', 'A shift is five fares in a row.', { goal: 50, unit: 'fares' }),
  F('cabbie', 'cab-long', 'Cross-town fare', 150, 'A fare of 3 miles or more.', 'Some riders go a long way: take the far ones.'),
  F('cabbie', 'cab-clean-shift', 'Clean shift', 250, 'Five fares in one shift without a scrape.', 'Start a shift and drive five riders without touching a thing.'),
  F('cabbie', 'cab-requests', 'Five-star service', 150, 'Five riders\' requests met.', 'Riders ask for things on the way: do what they ask.', { goal: 5, unit: 'requests' }),
  F('cabbie', 'cab-happenings', 'Right place, right time', 100, 'Three happenings in the city.', 'Something happens somewhere for a few minutes: get there in time.', { goal: 3, unit: 'happenings' }),
  F('cabbie', 'reg-story', 'Heard it all', 150, 'A regular\'s story told to its end.', 'Regulars ride again and again: take their fares and answer them (1 or 2).'),
  F('cabbie', 'reg-both', 'Both endings', 200, 'Both endings of one regular\'s story.', 'After an ending the regular rides again: answer the other way this time.'),
  F('cabbie', 'lost-first', 'Lost and found', 60, 'A lost item back to its owner.', 'Riders leave things in the cab now and then: drive it to them in time.'),
  F('cabbie', 'lost-ten', 'Honest cabbie', 250, 'Ten lost items back to their owners.', 'Every item you drive back in time counts.', { goal: 10, unit: 'items' }),
  // ---------------------------------------------------------------- City: collections
  F('city', 'city-medals-5', 'Medalist', 100, 'A challenge medal in five districts.', 'Any medal counts: try the challenges near you.', { goal: 5, unit: 'districts' }),
  F('city', 'city-medals-all', 'Medal map', 400, 'A medal in every district that has a challenge.', 'The map shows each district\'s challenges.', { goal: 'medalDistricts', unit: 'districts' }),
  F('city', 'city-album', 'Full album', 250, 'A postcard from every page of the album.', 'Each album page is one part of the city: find one view on each.', { goal: 'albumPages', unit: 'pages' }),
  F('city', 'city-relic-sets', 'Collector', 150, 'A relic from each of the five sets.', 'The Relics page lists the sets: find one of each.', { goal: 'relicSets', unit: 'sets' }),
  F('city', 'city-districts-20', 'Neighborhood regular', 100, 'At the wheel in 20 of the city\'s districts.', 'Drive into a district you have not been to.', { goal: 20, unit: 'districts' }),
  F('city', 'city-districts-all', 'Know the city', 300, 'At the wheel in every district of the city.', 'All 41 districts, from the Presidio to Bayview.', { goal: 'cityDistricts', unit: 'districts' }),
  F('city', 'city-dax', 'Triple crown', 200, 'A race won on three different courses.', 'Pick another race course, then win on it.', { goal: 3, unit: 'courses' }),
  // ---------------------------------------------------------------- Around town: the cable car, the coin viewers, the startups
  F('town', 'grip-gold', 'Gold at the grip', 200, 'A gold medal on a whole cable car run.', 'Board the Powell-Hyde car at a turntable, take the grip and run the line.'),
  F('town', 'grip-both', 'Both ways', 250, 'A whole cable car run each way.', 'Powell & Market to Hyde & Beach at the grip, then back again.', { goal: 2, unit: 'directions' }),
  F('town', 'grip-override', 'Human in the loop', 100, 'Every let-go point on time in one whole run.', 'Let go of the grip where the cables cross, before ClampMind does.'),
  F('town', 'view-sharp', 'Sharp eye', 150, 'Every wrong name flagged in one look, and no false flag.', 'The guide at a coin viewer names the view: flag the wrong names.'),
  F('town', 'view-all', 'Every lookout', 250, 'A paid look from all seven coin viewers.', 'Coit Tower, Twin Peaks, Bernal Heights and four more hilltops.', { goal: 7, unit: 'lookouts' }),
  F('town', 'angel-exit', 'Liquidity event', 75, 'A startup stake that paid back more than it cost.', 'Back a startup on the Portfolio page: exits come days later.'),
  F('town', 'angel-10x', 'Unicorn hunter', 250, 'A startup stake that paid ten times over.', 'Few startups do it. Buzz in their district helps.'),
  F('town', 'angel-four', 'Spray and pray', 100, 'Four startup stakes open at once.', 'Four is the most the Portfolio page lets you hold.'),
  // (the cold chain runs: the starter to South Park, the chips to Pier 70)
  F('town', 'cold-rise', 'Perfect rise', 150, 'The starter kept 75 to 80 \u00b0F from counter to toast.', 'Buy the starter at the bakery counter on Jefferson St, then keep it in its band.'),
  F('town', 'cold-cool', 'Never throttled', 200, 'The AI chips delivered at 100 % utilization.', 'Load the chips at Pier 30-32: keep moving, ease off early, stay by the bay.'),
  F('town', 'cold-day', 'Cold chain day', 250, 'The starter and the chips delivered on the same day.', 'Both cold chain runs in one day: the bakery counter, then Pier 30-32.'),
  // (the investor mixer at Fort Mason)
  F('town', 'mixer-ghost', 'Ghost', 200, 'Out of the investor mixer with nobody seeing you.', 'The mixer at Fort Mason: start at the bar, then get back to your car unseen.'),
  F('town', 'mixer-sun', 'Nowhere to hide', 200, 'Out of the mixer on a clear day, never cornered.', 'Guests see farthest in the sun. Tall props hide you.'),
  F('town', 'mixer-quick', 'Quick exit', 100, 'Out of the mixer with half the call clock left.', 'Take the shortest way back to the car, behind the props.'),
]);

export const FEAT_BY_ID = new Map(FEATS.map((f) => [f.id, f]));
