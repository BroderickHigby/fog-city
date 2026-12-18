# Electric air taxis

[Start at the Ferry Building](https://fogcity.fun/) and look just to the left of the clock in the first few seconds. At the [Sutro Baths](https://fogcity.fun/?view=sutro-baths), look south from Point Lobos Avenue. These aircraft provide ambient traffic. They do not offer rides, land or affect collision physics.

## How the flights work

[Routes](routes.js) defines four closed loops over the Bay, the Pacific side, the southern districts and a cross-city service to Treasure Island. Each has six equally time-spaced aircraft. The route is fixed in world space. Moving the camera, switching between walking and driving or skipping frames keeps the same flight paths. The spline's velocity determines the nose direction, and lateral acceleration determines the bank angle.

[The model](model.js) is an original design with a high wing, glass cabin, six integrated electric propulsors, navigation lights and a V-tail. The model and rotor texture are built from code with no external downloads. [The renderer](index.js) shares the aircraft across instanced batches. The compact model is used beyond 440 m and everywhere on low graphics. Only the full near version includes rotating propeller blur. Camera limits are 2,300 m normally and 1,500 m on low graphics.

## Checks

Run `node --test waterfront/air-taxis/air-taxis.spec-node.mjs` from the repository root. [The tests](air-taxis.spec-node.mjs) sample terrain and roof heights every quarter second, check separation from Sutro Tower and the west-span bridge towers, and verify smooth bank and heading across the loop. District coverage uses distance from the center of each neighborhood’s bounding box. Weather, buildings and viewing direction still affect visibility.

For a close camera in a controlled preview, freeze the film clock on the first frame. At zero seconds the lead Bay aircraft is near (−158.67, 111.67, −179.83). Look toward it from (−174.67, 117.67, −169.83) at a 43° vertical field of view, or from (−162.67, 114.67, −197.83) at 47°. Both views use the normal scene geometry.
