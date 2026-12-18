// Add the local game's coordinate link to the self-contained OSM viewer.
// Keep its embedded map tiles, attribution and offline rendering intact.
import { M_PER_DEG_LAT, M_PER_DEG_LON, ORIGIN, TILE_SIZE_M } from '../src/geo/project.ts';

export function addOfflineFlight(html, tiles) {
  const header = '<a id="real"';
  const hook = "const pano=document.getElementById('real');";
  if (!html.includes(header) || !html.includes(hook)) throw Error('Unrecognized offline map template');
  if (html.includes('id="fly-map-center"')) return html;
  const flightLink = '<a id="fly-map-center" title="Open the local Fog City game at the map center">Fly here in Fog City</a>';
  const script = `const builtTiles = new Set(${JSON.stringify(tiles.map(tile => tile.id))});
const flyLink = document.getElementById('fly-map-center');
function syncFlightLocation() {
  const {lat,lng} = map.getCenter();
  const ix = Math.floor((lng - (${ORIGIN.lon})) * ${M_PER_DEG_LON} / ${TILE_SIZE_M});
  const iz = Math.floor((${ORIGIN.lat} - lat) * ${M_PER_DEG_LAT} / ${TILE_SIZE_M});
  flyLink.hidden = !builtTiles.has('t'+ix+'_'+iz);
  const url = new URL(location.protocol==='file:' ? 'http://127.0.0.1:4741/' : './', location.href);
  url.searchParams.set('fly','1');
  url.searchParams.set('lat',lat.toFixed(6));
  url.searchParams.set('lon',lng.toFixed(6));
  flyLink.href = url.href;
}
syncFlightLocation();
map.on('move', syncFlightLocation);
`;
  return html.replace(header, flightLink + header).replace(hook, script + hook);
}
