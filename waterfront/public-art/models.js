// Procedural models of the placed works, built in code at their published scale. No
// photograph is used as a texture. Coralee uses the project’s Rocketbox face topology beneath
// the bronze mask (see README for the MIT source). Reference photos were used for
// form, pose and proportion only (README.md, "Models"). Each builder returns plain
// BufferGeometries; index.js owns the materials, meshes and levels of detail.
//
// Model frame: metres, base at y = 0, the work faces -z, +x is its right-hand side.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import mask from './coralee-mask.json' with { type: 'json' };
import { ribbonArrays, hash01 } from './geometry.mjs';

/** sRGB colours, converted to linear by THREE.Color. */
export const COLORS = Object.freeze({
  ribbon: '#d9d5cb',
  glass: '#3b5354',
  copper: '#7b4f2e',
  bronze: '#8d6339',
  hair: '#4f3522',
  plate: '#2a2623',
  gold: '#dab65e',
  goldDeep: '#b78c38',
  // Glass scales: teal, aqua, olive, amber, gold, blue, green, orange; copper pieces between.
  mosaic: Object.freeze(['#3f8a86', '#78aa9c', '#a49a4a', '#b98a3c', '#cfae5a', '#4f7896', '#6b8a57', '#a8673b', '#7b4f2e']),
});

const color = (hex) => new T.Color(hex);

/** Triangle count of a geometry. */
export function triangles(g) {
  return g.index ? g.index.count / 3 : g.attributes.position.count / 3;
}

/** Give a non-indexed geometry a flat colour attribute and only position, normal, color. */
function tint(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  const c = color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  return g;
}

function merge(parts) {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * A swept tube along a Catmull-Rom spine with an elliptical section. `radii` are keyframes
 * [u, rx, ry] over the arc (u 0..1). At the start the section's ry axis is `ref` projected off the
 * tangent; it is then carried along the spine without twist (each step projects the previous axis
 * off the new tangent). rx lies on tangent x that axis. Ends are capped where the radius is not tiny.
 */
export function sweep(points, radii, { sides = 10, samples = 24, ref = [0, 0, 1], caps = true } = {}) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)), false, 'centripetal');
  const R = new T.Vector3(...ref), P = new T.Vector3(), Tg = new T.Vector3(), A = new T.Vector3(), B = new T.Vector3();
  let started = false;
  const radiusAt = (u) => {
    let k = 1;
    while (k < radii.length - 1 && radii[k][0] < u) k++;
    const [u0, x0, y0] = radii[k - 1], [u1, x1, y1] = radii[k], t = u1 > u0 ? Math.min(1, Math.max(0, (u - u0) / (u1 - u0))) : 0;
    return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
  };
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    curve.getPointAt(u, P);
    curve.getTangentAt(u, Tg);
    if (!started) B.copy(R);
    B.addScaledVector(Tg, -B.dot(Tg));
    if (B.lengthSq() < 1e-6) B.set(Tg.y, -Tg.x, 0).lengthSq() > 1e-6 || B.set(0, Tg.z, -Tg.y);
    B.normalize();
    started = true;
    A.crossVectors(Tg, B).normalize();
    const [rx, ry] = radiusAt(u);
    for (let j = 0; j < sides; j++) {
      const a = (2 * Math.PI * j) / sides, c = Math.cos(a), s = Math.sin(a);
      pos.push(P.x + A.x * c * rx + B.x * s * ry, P.y + A.y * c * rx + B.y * s * ry, P.z + A.z * c * rx + B.z * s * ry);
      const nx = A.x * c / Math.max(rx, 1e-4) + B.x * s / Math.max(ry, 1e-4), ny = A.y * c / Math.max(rx, 1e-4) + B.y * s / Math.max(ry, 1e-4), nz = A.z * c / Math.max(rx, 1e-4) + B.z * s / Math.max(ry, 1e-4);
      const L = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / L, ny / L, nz / L);
    }
  }
  for (let i = 0; i < samples; i++) for (let j = 0; j < sides; j++) {
    const a = i * sides + j, b = i * sides + ((j + 1) % sides), c = a + sides, d = b + sides;
    idx.push(a, c, b, b, c, d);
  }
  if (caps) for (const [i, sign] of [[0, -1], [samples, 1]]) {
    const [rx, ry] = radiusAt(i / samples);
    if (Math.max(rx, ry) < 0.02) continue;
    curve.getPointAt(i / samples, P);
    curve.getTangentAt(i / samples, Tg);
    const centre = pos.length / 3;
    pos.push(P.x, P.y, P.z);
    nor.push(Tg.x * sign, Tg.y * sign, Tg.z * sign);
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + ((j + 1) % sides);
      if (sign > 0) idx.push(centre, a, b); else idx.push(centre, b, a);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.userData.sides = sides;
  g.userData.samples = samples;
  return g;
}

/** Colour a non-indexed sweep cell by cell (two triangles per cell) from a palette. */
function mosaic(g, palette, salt, metalEvery = 0.16) {
  const sides = g.userData.sides, n = g.attributes.position.count, a = new Float32Array(n * 3);
  const cols = palette.map(color), copper = color(COLORS.copper);
  const cells = n / 6;
  for (let k = 0; k < cells; k++) {
    const j = k % sides, i = Math.floor(k / sides);
    const h = hash01(i, j, salt), c = h < metalEvery ? copper : cols[Math.floor(hash01(j, i, salt + 7) * (cols.length - 1))];
    for (let v = 0; v < 6; v++) a.set([c.r, c.g, c.b], (k * 6 + v) * 3);
  }
  // Cap triangles (after the cells) stay copper.
  for (let v = cells * 6; v < n; v++) a.set([copper.r, copper.g, copper.b], v * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  return g;
}

function ellipsoid(cx, cy, cz, rx, ry, rz, w = 12, h = 8) {
  const g = new T.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  g.translate(cx, cy, cz);
  return g;
}

/** A flat outline (x, z pairs, model frame) extruded upward from y = 0 by `height`. */
function slab(outline, height, segments = 24) {
  const shape = new T.Shape();
  shape.moveTo(outline[0][0], -outline[0][1]);
  shape.splineThru(outline.slice(1).concat([outline[0]]).map(([x, z]) => new T.Vector2(x, -z)));
  const g = new T.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: segments, steps: 1 });
  g.rotateX(-Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------- Promenade Ribbon

/** The ribbon's paving and glass as geometries, draped on `ground`. */
export function ribbonGeometries(line, ground, dims) {
  const a = ribbonArrays(line, ground, { width: dims.widthM, glass: dims.glassM });
  const make = ({ positions, normals, indices }) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(positions, 3));
    g.setAttribute('normal', new T.BufferAttribute(normals, 3));
    g.setIndex(new T.BufferAttribute(indices, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  return { strip: make(a.strip), glass: make(a.glass), length: a.length };
}

// ---------------------------------------------------------------- Coralee

const X0 = -0.85; // the torso's centre line (model x)

/**
 * Parts of the figure as [geometry, colour]; `detail` 1 is the near model, 0 the far one.
 * Proportions: about 2.3 times life size, from the organizer photos against the published
 * 18-foot length (head about 0.5 m tall, shoulders about 1.1 m wide, head top about 2.25 m).
 */
function coraleeParts(detail) {
  const s = (near, far) => (detail ? near : far);
  const body = [];
  // Torso: hips on the coiled tail, upright with a slight lean back, square to the front (-z).
  body.push([sweep([[X0, 0.4, 0.05], [X0 + 0.02, 0.95, 0.05], [X0, 1.4, 0.08], [X0 - 0.02, 1.7, 0.1], [X0 - 0.03, 1.84, 0.1]],
    [[0, 0.46, 0.34], [0.3, 0.33, 0.24], [0.62, 0.45, 0.28], [0.86, 0.52, 0.25], [1, 0.16, 0.14]], { sides: s(18, 8), samples: s(18, 5), ref: [0, 0, 1] }), COLORS.bronze]);
  body.push([sweep([[X0 - 0.03, 1.78, 0.1], [X0 - 0.04, 1.98, 0.06]], [[0, 0.115, 0.11], [1, 0.1, 0.1]], { sides: s(10, 6), samples: s(3, 1) }), COLORS.bronze]);
  // The raised bronze mask tilts up from the shoulders. Model the planes of the face
  // on one continuous shell so its nose, lips and chin also read in a side view.
  const headX = X0 - 0.04;
  if (detail) {
    const face = new T.BufferGeometry();
    face.setAttribute('position', new T.Float32BufferAttribute(mask.positions.map(n=>n/10000),3));
    face.setIndex(mask.triangles);
    face.translate(0,-1.60,-.051);
    face.scale(2.12,2.08,2.06);
    face.rotateX(.14);
    face.rotateY(-.12);
    face.translate(headX,2.09,.006);
    face.computeVertexNormals();
    body.push([face,'#b78e63']);
  } else {
    body.push([ellipsoid(headX,2.09,0,.205,.259,.203,10,8),'#b78e63']);
  }
  const wire = (points, radius, hex, samples, flatten=0.72) => body.push([sweep(points,
    [[0,radius*0.68,radius*flatten],[0.40,radius,radius*flatten],[1,radius*0.24,radius*flatten*0.40]],
    {sides:5,samples,ref:[0,0,1],caps:false}),hex]);
  const ball = (x,y,z,rx,ry,rz,hex) => body.push([ellipsoid(x,y,z,rx,ry,rz,10,6),hex]);
  if (detail) {
    for (const side of [-1,1]) {
      const at=(x,y,z)=>[headX+side*x,y,z];
      ball(...at(0.198,2.055,-0.015),0.034,0.053,0.028,'#a37042');
      ball(...at(0.213,1.981,-0.027),0.026,0.058,0.02,'#c99645');
    }
  }
  if(detail) {
    // An irregular metal circlet and floral bosses cross the crown like the recovered
    // ornamental fragments in the waterfront portrait.
    const band=[];
    for(let i=0;i<=18;i++) {
      const angle=(i/18-.5)*Math.PI*1.25;
      band.push([headX+.207*Math.sin(angle),2.249+.034*Math.cos(angle*2),
        .032-.194*Math.cos(angle)]);
    }
    wire(band,.012,'#bf9061',18);
    for(const index of [4,7,9,12,15]) {
      const [x,y,z]=band[index];
      body.push([ellipsoid(x,y+.014,z,.023,.028,.014,7,4),'#af854e']);
    }
  }
  // Curls are bent strips of salvage metal. Daylight shows through the loops at her temples.
  body.push([ellipsoid(headX,2.16,0.105,0.206,0.215,0.16,s(14,8),s(8,5)),'#594738']);
  for (let lock=0;lock<s(17,5);lock++) {
    const angle = (lock+0.5)*Math.PI*1.70/s(17,5)-Math.PI*0.35;
    const dx=Math.cos(angle), dz=Math.sin(angle), length=0.27+0.42*hash01(lock,4,7);
    const points=[];
    for (let k=0;k<=10;k++) {
      const t=k/10, loop=1.7*Math.PI*2*t+angle, r=0.09+0.18*Math.sin(Math.PI*t*0.75);
      points.push([headX+dx*r+0.039*Math.sin(loop),2.335-length*t+0.034*Math.cos(loop),
        0.07+dz*r+0.044*Math.cos(loop)]);
    }
    wire(points,0.015+0.010*hash01(lock,2,7),['#b78c57','#6a5139','#9f7646','#806947'][lock%4],s(11,6));
  }
  if (detail) {
    // Stacked shoulder plates and chased breastplates frame a triangular neckpiece.
    for (const side of [-1,1]) {
      ball(X0+side*0.44,1.69,0.04,0.153,0.107,0.202,'#a28258');
      ball(X0+side*0.215,1.54,-0.154,0.195,0.14,0.103,'#ad8457');
      wire([[X0+side*.38,1.68,-.09],[X0+side*.26,1.63,-.20],[X0+side*.15,1.53,-.244],[X0,1.42,-.23]],.017,'#d3a65f',8);
      wire([[X0+side*.34,1.50,-.22],[X0+side*.25,1.46,-.245],[X0+side*.18,1.49,-.26],[X0+side*.20,1.54,-.266]],.014,'#684d33',6);
    }
    for (const [height,size] of [[1.67,.048],[1.57,.063],[1.47,.038]]) {
      const gem=new T.OctahedronGeometry(1); gem.scale(size,size*1.2,.024); gem.translate(X0,height,-.24);
      body.push([gem,'#227b72']);
    }
    for(let k=0;k<4;k++){
      const y=0.82+k*.039;
      wire([[X0-.34,y+.03,.01],[X0-.24,y,-.13],[X0,y-.035,-.212],[X0+.22,y+.007,-.14],[X0+.34,y+.04,0]],.015,k%2?'#775538':'#bf935d',10);
    }
  }
  if (detail) {
    // Conform each scroll to the actual swept torso. Viewed obliquely it stays welded to its panel.
    const surface = new T.Mesh(body[0][0]);
    const ray = new T.Raycaster(), direction = new T.Vector3(0,0,1);
    for (const [x,y,r] of [[-.11,1.16,.082],[.09,1.03,.074],[.24,1.27,.056],[-.22,.97,.047]]) {
      const points=[];
      for (let j=0;j<=11;j++) {
        const t=j/11, theta=t*Math.PI*2.30, rr=r*(1-.8*t);
        const xx=X0+x+Math.cos(theta)*rr, yy=y+Math.sin(theta)*rr;
        ray.set(new T.Vector3(xx,yy,-1.5),direction);
        const hit=ray.intersectObject(surface,false)[0];
        if(hit) points.push([xx,yy,hit.point.z-.009]);
      }
      if(points.length>1) wire(points,.012,'#d1a261',11);
    }
    surface.material.dispose();
    // Her bent forearm crosses the knee. The fingers trail along its glass scales.
    const wrist=[X0+.40,.76,-.393];
    wire([[X0+.64,1.15,-.02],[X0+.56,.92,-.21],wrist],.080,'#986f49',8,0.85);
    ball(...wrist,.088,.048,.083,'#aa8056');
    for (let i=0;i<4;i++) wire([[wrist[0]+.022*i,.746,-.42],[wrist[0]+.08+.028*i,.707,-.47],[wrist[0]+.11+.032*i,.659,-.48]],.015,'#af855b',4);
  }
  // Right arm (+x) straight down to a hand on the tail coil; left arm (-x) out to the plate.
  const arm = { sides: s(12, 6), samples: s(12, 4), ref: [1, 0, 0] }, armR = [[0, 0.115, 0.115], [0.45, 0.085, 0.085], [1, 0.065, 0.055]];
  body.push([sweep([[X0 + 0.48, 1.69, 0.07], [X0 + 0.58, 1.47, 0.045], [X0 + 0.64, 1.15, -0.02], [X0 + 0.58, 1.01, -0.13]], armR, arm), COLORS.bronze]);
  body.push([sweep([[X0 - 0.5, 1.68, 0.08], [X0 - 0.76, 1.2, 0.06], [X0 - 1.02, 0.62, 0.02], [X0 - 1.18, 0.08, -0.04]], armR, arm), COLORS.bronze]);
  if (detail) {
    // Root fingers spreading over the plate.
    for (const [tx, tz, bend] of [[-2.74, -0.08, 0.12], [-2.58, 0.3, -0.1], [-2.34, -0.5, 0.08], [-2.16, 0.46, 0.1], [-2.5, -0.32, -0.12], [-1.86, -0.56, 0.06], [-2.68, 0.14, 0.05]]) {
      const hx = X0 - 1.18, hz = -0.04, mx = (hx + tx) / 2, mz = (hz + tz) / 2 + bend;
      body.push([sweep([[hx, 0.07, hz], [mx, 0.035, mz], [tx, 0.018, tz]], [[0, 0.045, 0.035], [1, 0.009, 0.007]], { sides: 5, samples: 8, ref: [0, 1, 0], caps: false }), COLORS.copper]);
    }
  }
  // The dark steel plate she lies on, following her outline.
  body.push([slab([[-2.88, -0.05], [-2.6, -0.66], [-1.6, -0.86], [-0.5, -0.92], [0.7, -0.82], [1.7, -0.52], [2.32, -0.22], [2.36, 0.28],
    [1.6, 0.42], [0.4, 0.55], [-0.8, 0.6], [-1.9, 0.6], [-2.68, 0.44]], 0.025, s(10, 6)), COLORS.plate]);
  // Tail: from the hips round in front of her, along the ground to the north, then up to the fluke.
  const tail = sweep([
    [X0, 0.45, 0.05], [X0 + 0.15, 0.36, -0.36], [X0 + 0.66, 0.28, -0.5], [X0 + 1.36, 0.25, -0.36], [X0 + 2.0, 0.27, -0.12],
    [X0 + 2.5, 0.46, 0.0], [X0 + 2.72, 0.96, 0.04], [X0 + 2.79, 1.62, 0.04], [X0 + 2.75, 2.28, 0.02],
  ], [[0, 0.4, 0.46], [0.12, 0.3, 0.39], [0.3, 0.24, 0.3], [0.5, 0.19, 0.23], [0.65, 0.15, 0.18], [0.8, 0.12, 0.14], [0.92, 0.1, 0.11], [1, 0.085, 0.085]],
  { sides: s(16, 7), samples: s(40, 16), ref: [0, 1, 0] });
  // Fluke: two broad lobes with scalloped trailing edges and a deep notch, set in the x-y plane.
  // The north lobe rises highest (tip about 3.55 m); the south lobe spreads back over her.
  const bx = X0 + 2.75, by = 2.22, f = new T.Shape();
  // The taller leaf ends in a narrow swept horn. The shorter leaf cups inward.
  f.moveTo(bx-.05,by);
  f.bezierCurveTo(bx-.31,by+.29,bx-.83,by+.36,bx-.74,by+.80);
  f.quadraticCurveTo(bx-.67,by+.92,bx-.65,by+1.00);
  f.bezierCurveTo(bx-.63,by+.85,bx-.29,by+.93,bx-.19,by+.69);
  f.quadraticCurveTo(bx-.04,by+.53,bx+.012,by+.46);
  f.bezierCurveTo(bx+.09,by+.83,bx+.33,by+1.03,bx+.55,by+1.09);
  f.quadraticCurveTo(bx+.76,by+1.18,bx+.77,by+1.34);
  f.bezierCurveTo(bx+.76,by+1.03,bx+.42,by+.42,bx+.06,by);
  f.lineTo(bx-.05,by);
  const fold = (x,y) => {
    const side=x-bx, rise=Math.max(0,y-by);
    return Math.sin(rise*3.7+side*1.8)*.10*rise + (side<0 ? -.34 : .20)*side*side;
  };
  if (detail) {
    // The original fins are pierced metal leaves. Slivers of sky show between ribs.
    for (const [x,y,rx,ry,rotation] of [
      [-.41,.51,.17,.046,-.53],[-.29,.57,.12,.048,-.63],[-.21,.40,.125,.043,-.75],
      [.28,.73,.18,.058,1.12],[.40,.85,.19,.058,1.05],[.50,.96,.12,.04,.92],[.23,.47,.15,.037,1.00],
    ]) {
      const hole = new T.Path();
      hole.absellipse(bx+x,by+y,rx,ry,0,2*Math.PI,true,rotation);
      f.holes.push(hole);
    }
    for (const [x,y] of [[-.70,.75],[-.65,.92],[-.39,.80],[.30,.94],[.49,1.03],[.71,1.24]]) {
      wire([[bx,by,-.048],[bx+x*.22,by+y*.35,-.055],[bx+x*.62,by+y*.73,-.055],[bx+x,by+y,-.050]].map(([xx,yy,zz])=>[xx,yy,zz+fold(xx,yy)]),.016,'#bd9657',9);
    }
  }
  const fl = new T.ExtrudeGeometry(f, { depth: 0.07, bevelEnabled: detail === 1, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1, curveSegments: s(5, 4) });
  fl.translate(0, 0, -0.035);
  const finVertices=fl.getAttribute('position');
  for(let i=0;i<finVertices.count;i++) finVertices.setZ(i,finVertices.getZ(i)+fold(finVertices.getX(i),finVertices.getY(i)));
  fl.computeVertexNormals();
  return { body, tail, fluke: fl };
}

/** Coralee: { body, scales } at near detail, or { body } (one geometry) at far detail. */
export function coraleeGeometries(detail = 1) {
  const { body, tail: rawTail, fluke: rawFluke } = coraleeParts(detail);
  const bodyParts = body.map(([g, hex]) => tint(g, hex));
  const tail = rawTail.toNonIndexed();
  tail.userData = rawTail.userData;
  rawTail.dispose();
  mosaic(tail, COLORS.mosaic, 11, 0.22);
  // Seam-safe UVs follow the swept tail. Each triangle at the wrap gets its own
  // endpoint so the came and the glass inserts meet around the circumference.
  const fluke = tint(rawFluke, '#ae844c');
  if (!detail) return { body: merge([...bodyParts, tail, fluke]) };
  const { samples, sides } = tail.userData;
  const uv = new Float32Array(tail.attributes.position.count*2);
  const corners = [[0,0],[1,0],[0,1],[0,1],[1,0],[1,1]];
  for (let row=0; row<samples; row++) for (let col=0; col<sides; col++) {
    const cell=row*sides+col;
    for (const [vertex,[du,dv]] of corners.entries()) {
      const k=(cell*6+vertex)*2;
      uv[k]=(row+du)/samples; uv[k+1]=(col+dv)/sides;
    }
  }
  tail.setAttribute('artUV',new T.BufferAttribute(uv,2));
  const finUV=new Float32Array(fluke.attributes.position.count*2);
  for(let i=0;i<finUV.length;i+=2) finUV[i]=-1;
  fluke.setAttribute('artUV',new T.BufferAttribute(finUV,2));
  return { body: merge(bodyParts), scales: merge([tail, fluke]) };
}

// ---------------------------------------------------------------- Got Framed

/**
 * Scroll ornament curves on the frame face, original to this model: [[x, y] points, radius].
 * Corner motifs are drawn in a corner frame where +x and +y point toward the frame's centre.
 */
function frameScrolls(W, H, side, top, bottom) {
  const out = [], hw = W / 2;
  const corner = (sx, sy) => {
    const cx = sx * (hw - side * 0.5), cy = sy > 0 ? H - top * 0.5 : bottom * 0.5;
    const k = (x, y) => [cx - sx * x, cy - sy * y];
    // A C-scroll curling into the corner, a tail along each rail, and a leaflet on each tail.
    out.push([[k(0.18, 0.12), k(0.02, 0.16), k(-0.12, 0.06), k(-0.1, -0.1), k(0.06, -0.14), k(0.12, -0.02), k(0.02, 0.02)], 0.03]);
    out.push([[k(0.2, 0.1), k(0.5, 0.02), k(0.82, 0.08), k(1.02, -0.02)], 0.026]);
    out.push([[k(0.12, 0.2), k(0.04, 0.5), k(0.1, 0.78), k(0.0, 0.98)], 0.026]);
    out.push([[k(0.62, 0.03), k(0.72, -0.08), k(0.86, -0.06)], 0.02]);
    out.push([[k(0.06, 0.62), k(-0.06, 0.72), k(-0.04, 0.86)], 0.02]);
  };
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) corner(sx, sy);
  // A crest at the middle of the top and bottom rails: two scrolls back to back and a centre bud.
  for (const sy of [1, -1]) {
    const cy = sy > 0 ? H - top * 0.5 : bottom * 0.5;
    for (const sx of [-1, 1]) out.push([[[0, cy - 0.06 * sy], [sx * 0.16, cy + 0.08 * sy], [sx * 0.36, cy + 0.02 * sy], [sx * 0.42, cy - 0.1 * sy], [sx * 0.3, cy - 0.12 * sy], [sx * 0.26, cy - 0.04 * sy]], 0.026]);
    out.push([[[0, cy - 0.14 * sy], [0, cy + 0.14 * sy]], 0.04]);
  }
  return out;
}

/**
 * Got Framed: { gold, glow } near (ornament, bead row, frame) or { gold, glow } far (frame only).
 * The frame is centred on x = 0, its depth runs from z = -D/2 (front, -z) to +D/2.
 */
export function frameGeometries(dims, detail = 1) {
  const W = dims.widthM, H = dims.heightM, D = dims.depthM, ow = dims.openingWidthM, oh = dims.openingHeightM;
  const side = (W - ow) / 2, bottom = (H - oh) / 2, top = H - oh - bottom;
  const outer = new T.Shape();
  outer.moveTo(-W / 2, -0.3); outer.lineTo(W / 2, -0.3); outer.lineTo(W / 2, H); outer.lineTo(-W / 2, H); outer.lineTo(-W / 2, -0.3);
  const hole = new T.Path();
  hole.moveTo(-ow / 2, bottom); hole.lineTo(-ow / 2, bottom + oh); hole.lineTo(ow / 2, bottom + oh); hole.lineTo(ow / 2, bottom); hole.lineTo(-ow / 2, bottom);
  outer.holes.push(hole);
  // The body runs 0.3 m below the base so a sloping drawn ground never shows a gap under it.
  const body = new T.ExtrudeGeometry(outer, { depth: D, bevelEnabled: false, curveSegments: 1 });
  body.translate(0, 0, -D / 2);
  const parts = [tint(body, COLORS.gold)];
  // The lit return inside the opening, 1 mm proud of the body.
  const glowParts = [];
  const e = 0.001, d = D - 0.08;
  const wall = (w, h, x, y, rx, ry) => { const g = new T.PlaneGeometry(w, h); g.rotateX(rx); g.rotateY(ry); g.translate(x, y, 0); return tint(g, COLORS.gold); };
  glowParts.push(wall(ow, d, 0, bottom + e, -Math.PI / 2, 0));
  glowParts.push(wall(ow, d, 0, bottom + oh - e, Math.PI / 2, 0));
  glowParts.push(wall(d, oh, -ow / 2 + e, bottom + oh / 2, 0, Math.PI / 2));
  glowParts.push(wall(d, oh, ow / 2 - e, bottom + oh / 2, 0, -Math.PI / 2));
  if (detail) {
    // Raised scrollwork on both faces.
    for (const face of [-1, 1]) {
      const z = face * (D / 2 + 0.012);
      for (const [pts, r] of frameScrolls(W, H, side, top, bottom)) {
        parts.push(tint(sweep(pts.map(([x, y]) => [x, y, z]), [[0, r, r * 0.6], [1, r * 0.55, r * 0.35]], { sides: 5, samples: 3 * pts.length, ref: [0, 0, 1], caps: false }), COLORS.goldDeep));
      }
      // A row of small drops around the opening, set in from its edge.
      const inset = 0.09, pitch = 0.12;
      const ring = [[-ow / 2 - inset, bottom - inset], [ow / 2 + inset, bottom - inset], [ow / 2 + inset, bottom + oh + inset], [-ow / 2 - inset, bottom + oh + inset]];
      for (let k = 0; k < 4; k++) {
        const [ax, ay] = ring[k], [bx, by] = ring[(k + 1) % 4], L = Math.hypot(bx - ax, by - ay), n = Math.floor(L / pitch);
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n, g = new T.OctahedronGeometry(0.026, 0);
          g.scale(1, 1.5, 0.6);
          g.translate(ax + (bx - ax) * t, ay + (by - ay) * t, face * (D / 2 + 0.008));
          parts.push(tint(g, COLORS.goldDeep));
        }
      }
    }
  }
  return { gold: merge(parts), glow: merge(glowParts), dims: { W, H, D, ow, oh, side, bottom, top } };
}
