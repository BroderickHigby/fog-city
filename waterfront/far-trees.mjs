// The trees that stand outside the start area (load-time/start-area.mjs): some 90 KB on the line that the first picture does
// not need. world.mjs asks for them with the rest of the city, or at once when the game starts with the whole city.
import cityParks from './city-parks/trees.json' with { type: 'json' };
import coronaHeights from './corona-heights/trees.json' with { type: 'json' };
import goldenGatePark from './golden-gate-park/trees.json' with { type: 'json' };

export default { cityParks, coronaHeights, goldenGatePark };
