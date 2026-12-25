# Sutro Baths at Lands End

[Walk in from the pool deck](https://fogcity.fun/?view=sutro-baths&weather=dusk). From Point Lobos Avenue, leave the cab, follow the signed stairs and pass through the south door. Inside, the long aisle runs north beside the western pool. Six smaller tanks open onto the crosswalks to the east. The way back is under the Point Lobos Avenue sign. The browser game keeps its usual Ferry Building race when no start is selected.

This is a playable interpretation of the 1896 building, fitted to the modern game’s basin. The historic hall is present at this site in the waterfront renderer. The original city pack and ruins model are unchanged. The playable space consists of the approach, ground floor and poolside walkways. The gallery, slides and swimming are scenery.

## Reference and authorship

* [Engineering News, 26 November 1896, pp. 338–339, figures 1–3](https://upload.wikimedia.org/wikipedia/commons/b/bc/Engineering_News_and_American_Railway_Journal_1896-11-26-_Vol_36_Iss_22_%28IA_sim_enr_1896-11-26_36_22%29.pdf#page=2) shows the roof bays, the broad western tank, the bank of smaller tanks and the entrance relative to the shore.
* [Library of Congress, March 14](https://www.loc.gov/item/today-in-history/march-14/) describes the seven pools under glass. [National Park Service, Vestiges of Sutro Baths](https://www.nps.gov/goga/learn/historyculture/vestiges-sutro-baths.htm) describes the exposed columns and trusses.
* [Sharif Shameem’s video](https://x.com/sharifshameem/status/2131470229683548483) informed the ocean and poolside views, water highlights and balcony colors. All new geometry, pane and board textures, surf, lights and water shading are authored in code. People use the game’s existing [rig](../park-life/rig.mjs). No reference footage, third-party models or photographic textures are included.

The 74 × 110 m pavilion, seven stair flights, regularized tank shapes, colors, clock, signs, diving tower and three chutes are design choices for this terrain. The 1896 plan is larger and includes other facilities. The adjacent historic Cliff House and utility buildings are outside this reconstruction.

[Site coordinates and support heights](site.mjs) drive both [rendering](view.js) and the collision worlds. The cab stops outside. Walkers meet the stairs, walls, columns and pool rails. The [entry point](entry.js) loads the detailed hall only on a visit or within 1.1 km. [Water](water.js) projects the roof and gallery into ripples and shares one wake batch for swimmers, whose bodies show through it below the surface. It approximates reflections without another scene render.

Run `node --test waterfront/sutro-baths/*.spec-node.mjs` from the repository root. For a visual check use the direct link above, walk north past the clock end of the central aisle, turn east, follow the arcade south, go up to the street, and return. Check the west windows, stairs, water, full route and mobile movement.

## Look

The targets are two public domain views: the [colored view of about 1896](https://commons.wikimedia.org/wiki/File:Sutro_Baths_interior,_circa_1896.jpg) and the [photograph of May 1, 1896](https://commons.wikimedia.org/wiki/File:Sutro_Baths_Interior,_looking_northeast,_May_1,_1896.png). [EVALS.md](EVALS.md) lists what must hold. From them come the leaf green iron with its arched ribs, the enamel lamp shades, the 30 swinging rings, the palms, the red platforms and the dark wool suits. Swimmers are of 1896, visitors on the walkways are of today.

* [weathering.js](weathering.js): one small grain texture gives iron, wood, floor and glass their dirt, rust and wet patches.
* [glass.js](glass.js) draws its panes and putty lines in the shader, so they fade out with distance and follow the light of the day. At night the lamps show through it.
* [walkway.js](walkway.js): planked stairs, pickets and the gate. [fittings.mjs](fittings.mjs) holds the places of palms and rings for the drawing and the collision world.
* [signs.mjs](signs.mjs) and [signs.js](signs.js): boards lettered in [Great Vibes and Playball](../fonts), both under the SIL Open Font License.

## Point Lobos and the second Cliff House

[Start on foot facing the Cliff House](https://fogcity.fun/?view=cliff-house&weather=dusk). Go down the street side of the bluff, take the front steps and walk around the veranda for a view back to the Baths. The hotel doors are closed. The [site frame](site.mjs) sets the step heights, terrace rails and footprint for the renderer and the simulation. Cars stay on the ground outside. The [visitors](visitors.js) follow paths across the decks, stair and street approach and turn at the ends. The figures are scenic and can pass the player.

[Bathers](bathers.js) near the camera are real people: the head, hair and hands of a crowd body on a sculpted body in a wool suit of 1896. `node waterfront/sutro-baths/make-bathers.mjs` sculpts the two bodies again from the [measurements](bather-suit.mjs) (about 30 seconds). [Who gets a real body](near.mjs): everyone within 50 feet of the player, then the people in view. The rest are simple figures in the same colors.

[Dives](dive.mjs) from the tower follow the clock, one every 11 seconds: a swan dive, somersault, jackknife, cannonball or belly flop, then the swim home, the ladder and the wait for the next turn. The [splash](splash.js) is two draws placed by the same clock.

The [National Park Service history](https://www.nps.gov/goga/learn/historyculture/cliff-house.htm) and [Cliff House Project plans](https://cliffhouseproject.com/Blueprints/Blueprints.htm) informed the eight levels, central observatory, turrets and sea-facing galleries of the 1896 building. Its scale, detailing, colors and position on the current hillside are an interpretation. The map keeps present-day traffic and visitors. All new geometry, sashes and joinery are drawn in code.

Across Point Lobos Avenue, the [Sutro Heights landscape](https://www.nps.gov/goga/learn/historyculture/upload/Sutro-Historic-District-CLR-1993.pdf#page=86) inspired the evergreen grove, scrub and exposed stone. The surface mask follows the inside of the road bend, leaving the curb and sidewalk intact. Planting and outcrops are scenic, with no change to terrain heights or suspension.
