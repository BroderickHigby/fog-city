# Sutro Baths at Lands End

[Walk in from the pool deck](https://fogcity.fun/?view=sutro-baths&weather=dusk). From Point Lobos Avenue, leave the cab, follow the signed stairs and pass through the south door. Inside, the long aisle runs north beside the western pool. Six smaller tanks open onto the crosswalks to the east. The way back is under the Point Lobos Avenue sign. The browser game keeps its usual Ferry Building race when no start is selected.

This is a playable interpretation of the 1896 building, fitted to the modern game’s basin. The historic hall is present at this site in the waterfront renderer. The original city pack and ruins model are unchanged. The playable space consists of the approach, ground floor and poolside walkways. The gallery, slides and swimming are scenery.

## Reference and authorship

* [Engineering News, 26 November 1896, pp. 338–339, figures 1–3](https://upload.wikimedia.org/wikipedia/commons/b/bc/Engineering_News_and_American_Railway_Journal_1896-11-26-_Vol_36_Iss_22_%28IA_sim_enr_1896-11-26_36_22%29.pdf#page=2) shows the roof bays, the broad western tank, the bank of smaller tanks and the entrance relative to the shore.
* [Library of Congress, March 14](https://www.loc.gov/item/today-in-history/march-14/) describes the seven pools under glass. [National Park Service, Vestiges of Sutro Baths](https://www.nps.gov/goga/learn/historyculture/vestiges-sutro-baths.htm) describes the exposed columns and trusses.
* [Sharif Shameem’s video](https://x.com/sharifshameem/status/2131470229683548483) informed the ocean and poolside views, water highlights and balcony colors. All new geometry, pane and board textures, surf, lights and water shading are authored in code. People use the game’s existing [rig](../park-life/rig.mjs). No reference footage, third-party models or photographic textures are included.

The 74 × 110 m pavilion, seven stair flights, regularized tank shapes, colors, clock, signs and three chutes are design choices for this terrain. The 1896 plan is larger and includes other facilities. The adjacent historic Cliff House and utility buildings are outside this reconstruction.

[Site coordinates and support heights](site.mjs) drive both [rendering](view.js) and the collision worlds. The cab stops outside. Walkers meet the stairs, walls, columns and pool rails. The [entry point](entry.js) loads the detailed hall only on a visit or within 1.1 km. [Water](water.js) projects the roof and gallery into ripples and shares one wake batch for swimmers. It approximates reflections without another scene render.

Run `node --test waterfront/sutro-baths/*.spec-node.mjs` from the repository root. For a visual check use the direct link above, walk north past the clock end of the central aisle, turn east, follow the arcade south, go up to the street, and return. Check the west windows, stairs, water, full route and mobile movement.
