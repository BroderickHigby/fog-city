import { circleBlockedBand, pointInPolygon, meshGroundHeight, surfaceHeight } from '../src/sim/world.ts';
import { TILE_SIZE_M, tileId, tileIndexOf } from '../src/geo/project.ts';

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
/** Streaming look-ahead in flight (the city's driving default is 70 m); at 220 m/s this is about 1.8 s ahead. */
export const FLIGHT_LEAD_MAX_M = 400;
/** Clear air kept around the aircraft (m): beside walls, and over roofs and the ground. */
export const FLIGHT_CLEAR_M = 3, FLIGHT_FLOOR_M = 2;
/** The longest step between two looks for a wall (m), and the turns tried to go along it (radians). */
const STEP_M = 2, SLIDES = [.2, .45, .75, 1.05, 1.35].flatMap(a => [a, -a]);
const flightKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright', 'e', 'q', 'shift']);

export function createFreeFlight({ camera, canvas, panel, world, districts, roads }) {
  const held = new Set(), pressed = new Map();
  const tiles = new Set(world.tiles.map(tile => tile.tileId));
  const fields = world.tiles.map(t => t.ground).filter(Boolean);
  const minX = Math.min(...fields.map(g => g.x0)), maxX = Math.max(...fields.map(g => g.x0)) + TILE_SIZE_M;
  const minZ = Math.min(...fields.map(g => g.z0)), maxZ = Math.max(...fields.map(g => g.z0)) + TILE_SIZE_M;
  // speed: the real ground speed along the heading (m/s, negative when backing), so the city
  // streams ahead of the camera; leadMax lets that look-ahead reach further than a car's.
  const pose = { x: 0, y: 0, z: 0, heading: 0, speed: 0, leadMax: FLIGHT_LEAD_MAX_M };
  let pitch = -.45, dragging = null;
  const picker = panel.querySelector('select');
  const locations = new Map(districts.map(d => [d.id, d]));
  for (const d of districts) picker.add(new Option(d.name, d.id));

  function contains(x,z) {
    const { ix, iz } = tileIndexOf(x,z);
    return tiles.has(tileId(ix,iz));
  }
  function moveTo(x,z,heading=0) {
    pose.x = x; pose.z = z; pose.heading = heading; pose.speed = 0;
    pose.y = surfaceHeight(world, x, z, Infinity) + 70;
    pitch = -.45;
  }
  // Pick a street inside the district. An irregular district's bounding-box center can be in the bay.
  function visit(id) {
    const d = locations.get(id);
    if (!d) return false;
    const [west, north, east, south] = d.bbox;
    const cx = (west + east) / 2, cz = (north + south) / 2;
    let best = Infinity, entry = null;
    for (const edge of roads.edges) {
      for (let i=1; i<edge.points.length; i++) {
        const [ax,az] = edge.points[i-1], [bx,bz] = edge.points[i];
        const x = (ax+bx)/2, z = (az+bz)/2, distance = (x-cx)**2 + (z-cz)**2;
        if (distance >= best || x<west || x>east || z<north || z>south || !contains(x,z)) continue;
        if (!d.polygons.some(([outer,...holes]) => pointInPolygon(x,z,outer) && !holes.some(h => pointInPolygon(x,z,h)))) continue;
        best = distance;
        entry = [x,z,Math.atan2(bx-ax,az-bz)];
      }
    }
    if (!entry) return false;
    moveTo(...entry);
    return true;
  }
  picker.onchange = () => {
    if (visit(picker.value)) canvas.parentElement.focus({ preventScroll: true });
    picker.value = '';
  };
  function clear() {
    held.clear(); pressed.clear(); dragging = null;
  }
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', clear);
  canvas.addEventListener('pointerdown', event => {
    if (panel.hidden || dragging || event.button !== 0) return;
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (dragging?.id !== event.pointerId) return;
    const scale = Math.PI / Math.max(320, canvas.clientWidth*.65);
    pose.heading += (event.clientX-dragging.x)*scale;
    pitch = clamp(pitch-(event.clientY-dragging.y)*scale, -1.53, 1.53);
    dragging.x = event.clientX; dragging.y = event.clientY;
  });
  const releaseLook = event => { if (dragging?.id===event.pointerId) dragging=null; };
  for (const name of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(name, releaseLook);
  for (const button of panel.querySelectorAll('[data-fly-key]')) {
    button.onpointerdown = event => {
      event.preventDefault();
      pressed.set(event.pointerId, button.dataset.flyKey);
      button.setPointerCapture(event.pointerId);
    };
    const release = event => pressed.delete(event.pointerId);
    for (const name of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(name,release);
  }
  const solid = (x, y, z) => circleBlockedBand(world, x, z, FLIGHT_CLEAR_M, y - FLIGHT_FLOOR_M, y + FLIGHT_FLOOR_M);
  /**
   * Moves the aircraft by (dx, dy, dz) through the air only: along a wall that is in the way, and up over it while
   * the pilot still pushes on. An aircraft that starts inside a building may always leave it.
   */
  function fly(dx, dy, dz) {
    const across = Math.hypot(dx, dz), steps = Math.max(1, Math.ceil(Math.max(across, Math.abs(dy)) / STEP_M));
    const sx = dx / steps, sy = dy / steps, sz = dz / steps, len = across / steps;
    for (let i = 0; i < steps; i++) {
      const inside = solid(pose.x, pose.y, pose.z);
      const go = (x, z) => {
        const nx = clamp(pose.x + x, minX, maxX), nz = clamp(pose.z + z, minZ, maxZ);
        if (!inside && solid(nx, pose.y, nz)) return false;
        pose.x = nx; pose.z = nz;
        return true;
      };
      let part = len ? 0 : 1;
      if (len && go(sx, sz)) part = 1;
      else if (len) for (const a of SLIDES) {
        const c = Math.cos(a), s = Math.sin(a);
        if (go((sx * c - sz * s) * c, (sx * s + sz * c) * c)) { part = c; break; }
      }
      const climb = sy + len * (1 - part);
      const floor = Math.max(0, meshGroundHeight(world, pose.x, pose.z)) + FLIGHT_FLOOR_M;
      const y = clamp(pose.y + climb, floor, 1800);
      if (inside || y <= floor || !solid(pose.x, y, pose.z)) pose.y = y;
    }
  }
  function key(k, down) {
    if (!flightKeys.has(k)) return false;
    if (down) held.add(k);
    else held.delete(k);
    return true;
  }
  function update(dt) {
    const down = (...keys) => keys.some(k => held.has(k) || Array.from(pressed.values()).includes(k));
    const forward = +down('w','arrowup') - +down('s','arrowdown');
    const right = +down('d','arrowright') - +down('a','arrowleft');
    const up = +down('e') - +down('q');
    const scale = dt * (down('shift') ? 220 : 45) / Math.max(1, Math.hypot(forward,right,up));
    const sin = Math.sin(pose.heading), cos = Math.cos(pose.heading);
    const x0 = pose.x, z0 = pose.z;
    fly(scale*(sin*forward+cos*right), scale*up, scale*(-cos*forward+sin*right));
    // Ground speed along the heading, from the move actually made (the bounds clamp included).
    pose.speed = dt > 0 ? ((pose.x-x0)*sin - (pose.z-z0)*cos) / dt : 0;
    camera.position.set(pose.x, pose.y, pose.z);
    camera.up.set(0,1,0);
    camera.lookAt(pose.x+sin*Math.cos(pitch),pose.y+Math.sin(pitch),pose.z-cos*Math.cos(pitch));
  }
  return { pose, contains, moveTo, visit, clear, key, update };
}
