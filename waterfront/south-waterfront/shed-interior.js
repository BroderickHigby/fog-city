// Shed interiors seen through open pier doors (Piers 26 and 28 portals, Pier 26 cargo doors).
// The city tile still draws each shed as a solid mass, so no geometry can stand inside it. Each
// opening is one quad with an interior-mapping shader instead: the view ray is traced through a
// box room behind the quad (floor, side walls, roof boards with skylights, a far wall with a lit
// door) and through the roof trusses that hang every 6.5 m, so the room has true parallax depth.
// Unlit and dim by day (the light comes in through skylights and the far door); fog still applies.
import * as T from 'three';

/** Collects opening quads with their room frames. */
export class RoomBuilder {
  constructor() { this.p = []; this.pos = []; this.box = []; this.right = []; this.inward = []; }
  get count() { return this.p.length / 18; }
  /**
   * An opening: corners a (bottom left), b (bottom right), c (top right), d (top left) in world
   * space, seen from outside. right: unit vector from a to b; inward: unit vector into the shed.
   * x0, x1: the room's side walls in metres from a along right (x0 < 0 < width < x1);
   * height and depth of the room in metres.
   */
  opening(a, b, c, d, { right, inward, width, height, x0, x1, roomHeight, depth }) {
    const local = [[0, 0], [width, 0], [width, height], [0, height]];
    const corners = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.p.push(...corners[i]);
      this.pos.push(local[i][0], local[i][1]);
      this.box.push(x0, x1, roomHeight, depth);
      this.right.push(...right);
      this.inward.push(...inward);
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('roomPos', new T.Float32BufferAttribute(this.pos, 2));
    g.setAttribute('roomBox', new T.Float32BufferAttribute(this.box, 4));
    g.setAttribute('roomRight', new T.Float32BufferAttribute(this.right, 3));
    g.setAttribute('roomIn', new T.Float32BufferAttribute(this.inward, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const ROOM_FRAGMENT = /* glsl */ `
  {
    vec3 V = normalize( vRoomWorld - cameraPosition );
    vec3 R = normalize( vRoomRight ), I = normalize( vRoomIn );
    vec3 d = vec3( dot( V, R ), V.y, max( dot( V, I ), 1e-3 ) );
    vec3 o = vec3( vRoomPos, 0.0 );
    float x0 = vRoomBox.x, x1 = vRoomBox.y, H = vRoomBox.z, D = vRoomBox.w;
    float tx = d.x > 0.0 ? ( x1 - o.x ) / max( d.x, 1e-4 ) : ( x0 - o.x ) / min( d.x, -1e-4 );
    float ty = d.y > 0.0 ? ( H - o.y ) / max( d.y, 1e-4 ) : -o.y / min( d.y, -1e-4 );
    float tz = D / d.z;
    float t = min( tx, min( ty, tz ) );
    vec3 h = o + d * t;
    float mid = 0.5 * ( x0 + x1 );
    float bay = fract( h.z / 6.5 );
    vec3 col;
    if ( t == tz ) {
      // Far wall: dark boards, and the open door at the far end of the pier in daylight.
      col = vec3( 0.16, 0.14, 0.12 ) * ( 0.8 + 0.2 * step( 0.5, fract( h.x / 0.9 ) ) );
      if ( abs( h.x - mid ) < 3.4 && h.y < 6.2 ) col = vec3( 0.78, 0.8, 0.8 );
    } else if ( t == tx ) {
      // Side walls: board-and-batten with clerestory windows between the trusses.
      col = vec3( 0.27, 0.23, 0.18 ) * ( 0.82 + 0.18 * step( 0.12, fract( h.z / 0.75 ) ) );
      if ( h.y > H - 4.2 && h.y < H - 1.6 && bay > 0.22 && bay < 0.78 ) col = vec3( 0.62, 0.66, 0.7 );
      col *= mix( 0.55, 1.0, smoothstep( 0.0, 2.5, h.y ) );
    } else if ( d.y < 0.0 ) {
      // Floor: concrete slabs, worn lanes and pools of skylight.
      float slab = step( 0.03, fract( h.x / 4.0 ) ) * step( 0.03, fract( h.z / 4.0 ) );
      col = vec3( 0.29, 0.27, 0.24 ) * ( 0.86 + 0.14 * slab );
      col *= 1.0 - 0.18 * smoothstep( 2.5, 0.0, abs( abs( h.x - mid ) - 2.6 ) );
      float pool = smoothstep( 0.42, 0.0, abs( bay - 0.5 ) ) * smoothstep( 9.0, 2.0, abs( h.x - mid ) );
      col *= 0.65 + 0.7 * pool;
    } else {
      // Roof boards with a skylight strip in every bay.
      col = vec3( 0.1, 0.085, 0.07 );
      if ( bay > 0.38 && bay < 0.62 && abs( h.x - mid ) < 5.5 ) col = vec3( 0.8, 0.83, 0.86 );
    }
    // Roof trusses hanging every 6.5 m: chords and a zigzag web, traced plane by plane.
    for ( int k = 0; k < 24; k++ ) {
      float zk = 3.25 + 6.5 * float( k );
      float tk = zk / d.z;
      if ( tk >= t ) break;
      vec3 p = o + d * tk;
      float yy = H - p.y;
      if ( yy < 0.0 || yy > 2.9 || p.x < x0 || p.x > x1 ) continue;
      float web = abs( yy / 2.9 - abs( fract( ( p.x - mid ) / 5.8 ) * 2.0 - 1.0 ) );
      if ( yy < 0.32 || yy > 2.58 || web < 0.07 ) { col = vec3( 0.07, 0.07, 0.075 ); t = tk; h = p; break; }
    }
    // Light falls off into the shed and the air carries a little haze.
    col *= mix( 0.45, 0.85, exp( -h.z / 45.0 ) );
    col = mix( col, vec3( 0.1, 0.095, 0.09 ), 1.0 - exp( -t / 130.0 ) );
    diffuseColor.rgb = col * vRoomGain;
  }
`;

/** The interior material: unlit, fogged, one shader for every opening. */
export function roomMaterial() {
  const m = new T.MeshBasicMaterial({ name: 'south-waterfront-shed-interior', side: T.FrontSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 roomPos; attribute vec4 roomBox; attribute vec3 roomRight; attribute vec3 roomIn;
varying vec2 vRoomPos; varying vec4 vRoomBox; varying vec3 vRoomRight; varying vec3 vRoomIn; varying vec3 vRoomWorld; varying float vRoomGain;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  vRoomPos = roomPos; vRoomBox = roomBox; vRoomRight = roomRight; vRoomIn = roomIn;
  vRoomWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  vRoomGain = 1.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vRoomPos; varying vec4 vRoomBox; varying vec3 vRoomRight; varying vec3 vRoomIn; varying vec3 vRoomWorld; varying float vRoomGain;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${ROOM_FRAGMENT}`);
  };
  m.customProgramCacheKey = () => 'south-waterfront-shed-interior:v1';
  return m;
}
