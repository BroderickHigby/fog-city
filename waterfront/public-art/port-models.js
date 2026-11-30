// Each form follows the installation photograph linked in loop-catalog.mjs.
// Dimensions without a published measurement are estimates based on people and street furniture.
const TAU = Math.PI * 2;
const steel = '#b8c3c5',
  darkSteel = '#686c68',
  bronze = '#9f8854';
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function base(s, w, d, h = 0.11) {
  s.box([0, h / 2, 0], [w, h, d], '#595854');
}
function ring(s, center, rx, ry, r, color, rotation = [0, 0, 0]) {
  s.add(new s.T.TorusGeometry(1, r / rx, s.detail ? 9 : 5, s.detail ? 40 : 22), color, center, rotation, [
    rx,
    ry,
    rx,
  ]);
}
function plate(s, outline, depth, color, offset = [0, 0, 0], smooth = false) {
  let shape;
  if (smooth) {
    shape = new s.T.Shape();
    const pts = outline.map(([x, y]) => new s.T.Vector2(x, y));
    const midpoint = (a, b) => a.clone().lerp(b, 0.5);
    const start = midpoint(pts.at(-1), pts[0]);
    shape.moveTo(start.x, start.y);
    for (let i = 0; i < pts.length; i++) {
      const end = midpoint(pts[i], pts[(i + 1) % pts.length]);
      shape.quadraticCurveTo(pts[i].x, pts[i].y, end.x, end.y);
    }
  } else shape = new s.T.Shape(outline.map(([x, y]) => new s.T.Vector2(x, y)));
  const bevel = Math.min(0.055, depth / 5);
  const geometry = new s.T.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: smooth && s.detail ? 3 : 1,
    curveSegments: s.detail ? 5 : 2,
  });
  s.add(geometry, color, [offset[0], offset[1], offset[2] - depth / 2]);
}

// The 25 ft (7.62 m) Marina edition: a dart folded from brushed stainless plate, landed nose
// first on the lawn. One wing lies flat on the grass (local +x), the doubled keel stands up from
// its root as a vertical wall, and the other wing rises off the top of the keel to about 2.5 m
// at the tail. Plates are welded from strips across the length with visible seams and rolled
// edges. Local nose points north (-z); loop-gallery.js turns it to face south-east along
// Marina Boulevard, as in the installation photographs.
function airplane(s) {
  const L = 3.81,
    tipZ = 3.42;
  const nose = [0, 0.045, -L],
    rootLow = [0, 0.045, L],
    rootHigh = [0, 1.32, L],
    groundTip = [2.5, 0.045, tipZ],
    airTip = [-1.58, 2.52, tipZ];
  // Brushed stainless: each welded strip has its own grain direction and so its own tone.
  const tones = ['#c3c7c5', '#b7bbb9', '#cdd0cd', '#bcc0bd', '#c8cbc8', '#b3b7b5'];
  const seam = '#7d827f',
    edge = '#a6aaa7';
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  };
  const off = (p, n, d) => p.map((v, i) => v + n[i] * d);
  // One triangular plate from the nose `a` back to the tail edge b-c, cut into strips across
  // its length. Both faces, rolled edges, and weld seams on both faces between the strips.
  function plate(a, b, c, th, shade, strips) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    const cut = (t) => [lerp(a, b, t), lerp(a, c, t)];
    for (let k = 0; k < strips; k++) {
      const [b0, c0] = cut(k / strips),
        [b1, c1] = cut((k + 1) / strips);
      const tone = tones[(k + shade) % tones.length];
      for (const side of [1, -1]) {
        const q = [b0, b1, c1, c0].map((p) => off(p, n, (side * th) / 2));
        if (k === 0) s.panel([q[0], q[1], q[2]], tone);
        else s.panel(q, tone);
      }
      if (k > 0 && s.detail)
        for (const side of [1, -1]) s.rod(off(b0, n, side * (th / 2 + 0.003)), off(c0, n, side * (th / 2 + 0.003)), 0.009, seam);
    }
    // Rolled plate edges: the two long edges and the tail edge.
    for (const [p, q] of [
      [a, b],
      [a, c],
      [b, c],
    ])
      s.rod(p, q, th / 2 + 0.004, edge);
    // The first folds of a dart leave a doubled nose layer: a crease from the nose across each wing.
    if (s.detail) {
      const crease = lerp(b, c, 0.42);
      for (const side of [1, -1]) s.rod(off(a, n, side * (th / 2 + 0.002)), off(lerp(a, crease, 0.62), n, side * (th / 2 + 0.002)), 0.006, seam);
    }
  }
  plate(nose, groundTip, rootLow, 0.04, 0, 6); // wing flat on the grass
  plate(nose, rootLow, rootHigh, 0.07, 2, 6); // doubled keel, standing as a wall
  plate(nose, rootHigh, airTip, 0.04, 4, 6); // wing raised off the top of the keel
  // Low steel shoes under the grounded wing keep the plate just off the turf.
  if (s.detail)
    for (const t of [0.35, 0.7, 0.95]) {
      const p = lerp(lerp(nose, rootLow, t), lerp(nose, groundTip, t), 0.45);
      s.box([p[0], 0.012, p[2]], [0.34, 0.024, 0.34], '#5f625f');
    }
}

function shark(s) {
  base(s, 3.2, 1.6, 0.16);
  // Six mosaic ribs roll off the ground to support the shark in a breaking wave.
  for (let i = 0; i < 6; i++) {
    const z = (i - 2.5) * 0.13,
      c = ['#437f9e', '#d6cab0', '#6dacc5', '#e9dfc2'][i % 4];
    s.tube(
      [
        [0.65, 0.21, z],
        [-0.4, 0.47, z],
        [-0.82, 1.25, z],
        [-0.58, 2.09, z],
        [0.18, 2.32, z],
        [0.47, 1.85, z],
      ],
      0.085,
      c,
    );
  }
  const stations = [
    [-2.85, 0.18, 0.07],
    [-2.1, 0.31, 0.22],
    [-1.35, 0.47, 0.4],
    [-0.5, 0.62, 0.54],
    [0.3, 0.62, 0.53],
    [1.35, 0.44, 0.41],
    [2.2, 0.25, 0.24],
    [2.7, 0.045, 0.045],
  ];
  const palette = ['#28569b', '#2e79b6', '#19608d', '#315ca6', '#4185b1', '#2d739f'];
  const seg = s.detail ? 22 : 12;
  const pt = (i, j) => {
    const [x, ry, rz] = stations[i],
      a = (TAU * j) / seg;
    return [x, 2.75 + x * 0.07 + ry * Math.cos(a), rz * Math.sin(a)];
  };
  for (let i = 0; i < stations.length - 1; i++)
    for (let j = 0; j < seg; j++) {
      const points = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
      const color =
        Math.cos((TAU * (j + 0.5)) / seg) < -0.3
          ? ['#bba982', '#d4c496', '#e4d4ac'][(i + j) % 3]
          : palette[(i * 13 + j * 7) % palette.length];
      s.panel(points, color);
      if (s.detail) {
        s.rod(points[0], points[2], 0.008, '#ccb988');
        s.rod(points[0], points[1], 0.008, '#baac86');
      }
    }
  for (const side of [-1, 1]) {
    s.ellipsoid([1.92, 3.03, 0.26 * side], [0.06, 0.05, 0.035], '#252e34');
    s.panel(
      [
        [-0.34, 2.71, 0.43 * side],
        [0.41, 2.67, 0.43 * side],
        [-0.86, 2.26, 1.1 * side],
      ],
      '#39799d',
    );
  }
  s.panel(
    [
      [-1.04, 3.24, 0],
      [-0.36, 3.3, 0],
      [-0.86, 3.97, 0],
    ],
    '#c7b280',
  );
  plate(
    s,
    [
      [-2.63, 2.61],
      [-3.35, 3.49],
      [-3.02, 2.56],
      [-3.3, 1.79],
      [-2.63, 2.48],
    ],
    0.11,
    '#c9ba91',
  );
}

function portal(s) {
  const palette = ['#e0c536', '#299bce', '#72be55', '#326bc2', '#b457a8', '#4cafbc'];
  function crystal(c, r, h, k) {
    const [x, y, z] = c,
      top = [x - 0.12 * r, y + h / 2, z],
      bottom = [x + 0.1 * r, y - h / 2, z];
    const eq = Array.from({ length: 5 }, (_, i) => [
      x + r * Math.cos((i * TAU) / 5),
      y,
      z + r * Math.sin((i * TAU) / 5),
    ]);
    for (let i = 0; i < 5; i++) {
      const a = eq[i],
        b = eq[(i + 1) % 5];
      s.panel([a, top, b], palette[(k + i) % 6]);
      s.panel([a, b, bottom], palette[(k + i + 2) % 6]);
      for (const [p, q] of [
        [a, top],
        [a, bottom],
        [a, b],
      ])
        s.rod(p, q, 0.023, '#2a3948');
    }
  }
  for (let side of [-1, 1]) {
    s.box([1.55 * side, 0.12, 0], [1.13, 0.24, 1.2], '#66696c');
    crystal([side * 1.55, 0.85, 0], 0.62, 1.3, 3);
    crystal([side * 1.48, 1.72, 0], 0.68, 1.3, 2);
    crystal([side * 1.12, 2.56, 0], 0.75, 1.6, 5);
    for (let j = 0; j < 3; j++) {
      crystal([side * (1.56 + j * 0.13), 2.2 + j * 0.33, 0.05 * (j - 1)], 0.3, 1.15, 1 + j);
      if (s.detail)
        s.rod(
          [side * (1.51 - j * 0.21), 2.47 + j * 0.27, 0],
          [side * (2.31 - j * 0.26), 3.28 + j * 0.34, 0],
          0.024,
          '#69869a',
          0.007,
        );
    }
  }
  crystal([0, 3.18, 0], 0.84, 2.2, 1);
  for (let i = 0; i < 4; i++) crystal([(i - 1.5) * 0.52, 2.85, 0.4], 0.39, 1.21, 5 + i);
}

function echoes(s) {
  // Horizontal metal bands make an open hull with an upswept fluke.
  const bands = s.detail ? 9 : 6;
  const stations = [
    [-8, 3.95, 0.12, 0.24],
    [-6.6, 2.75, 0.42, 0.7],
    [-4.1, 2.18, 0.87, 1.0],
    [-0.8, 2.17, 1.37, 1.3],
    [2.1, 2.63, 1.57, 1.47],
    [5.7, 3.57, 1.26, 1.13],
    [8.1, 4.63, 0.52, 0.55],
    [8.8, 4.89, 0.09, 0.12],
  ];
  for (let j = 0; j < bands; j++) {
    const a = (Math.PI * (j + 0.25)) / (bands - 0.5);
    for (const side of [-1, 1]) {
      const pts = stations.map(([x, y, w, h]) => [x, y - h * Math.cos(a), side * w * Math.sin(a)]);
      const path = new s.T.CatmullRomCurve3(pts.map((v) => new s.T.Vector3(...v)));
      const n = s.detail ? 44 : 20;
      for (let i = 0; i < n; i++) {
        const a = path.getPoint(i / n).toArray(),
          b = path.getPoint((i + 1) / n).toArray();
        const down = (p) => [p[0], p[1] - 0.12, p[2]];
        s.panel([a, b, down(b), down(a)], j % 3 === 0 ? '#69a2ac' : '#d7ccb4');
      }
    }
  }
  for (const [x, y, w, h] of stations.slice(1, -1)) {
    const pts = Array.from({ length: 16 }, (_, j) => [
      x,
      y + h * Math.cos((TAU * j) / 16),
      w * Math.sin((TAU * j) / 16),
    ]);
    s.tube(pts, 0.045, steel, true);
  }
  for (const side of [-1, 1]) {
    const tail = [-8, 3.95, 0],
      tip = [-9.45, 4.5, side * 2.32],
      outer = [-8.25, 4.18, side * 1.25];
    s.panel([tail, outer, tip], '#d4938d');
    s.tube([tail, [-8.91, 4.21, side * 0.96], tip, outer, tail], 0.063, '#d5a3a0');
    s.tube(
      [
        [1.3, 2.79, side * 1.35],
        [-0.1, 2.11, side * 1.91],
        [-0.73, 1.49, side * 2.18],
      ],
      0.14,
      steel,
    );
    for (const x of [-4.1, 3]) s.rod([x, 0.04, side * 0.59], [x, 1.92, side * 0.59], 0.075, darkSteel);
  }
}

function corpus(s) {
  s.ellipsoid([0, 4.42, 0], [1.99, 0.85, 1.23], '#5e5750', [0, 0, -0.2]);
  for (let i = 0; i < 9; i++) {
    const a = (i * TAU) / 9,
      x = Math.cos(a),
      z = Math.sin(a);
    const hip = [x * 1.39, 4.02 + x * 0.27, z * 0.75],
      joint = [x * 1.63, 2.1, z * 1.05];
    s.rod(hip, joint, 0.21, '#72675c', 0.095);
    for (const f of [-1, 1])
      s.rod(joint, [x * 2.25 + f * z * 0.48, 0.025, z * 1.75 - f * x * 0.48], 0.095, '#685d52', 0.026);
  }
  const perimeter = Array.from({ length: 28 }, (_, i) => [
    1.99 * Math.cos((i * TAU) / 28),
    4.45 - 0.39 * Math.cos((i * TAU) / 28),
    1.23 * Math.sin((i * TAU) / 28),
  ]);
  s.tube(perimeter, 0.035, '#9a8e7c', true);
  for (const x of [-0.96, 0.55, 1.42]) s.ellipsoid([x, 5.13 - x * 0.2, 0.17], [0.14, 0.14, 0.13], '#615c54');
}

function hopePeace(s) {
  for (const side of [-1, 1]) {
    const x = side * 2.45;
    s.box([x, 0.4, 0], [1.6, 0.8, 1.35], '#9d9a93');
    s.rod([x, 0.78, 0], [x, 1.48, 0], 0.4, bronze, 0.35);
    s.ellipsoid([x, 1.72, 0], [0.52, 0.69, 0.31], bronze);
    for (let i = 0; i < 2; i++) {
      const rootX = x + (i - 0.5) * 0.36,
        tipX = x + (side < 0 ? (i - 0.5) * 1.16 : (0.5 - i) * 0.31);
      s.tube(
        [
          [rootX, 2.04, 0],
          [lerp([rootX, 0, 0], [tipX, 0, 0], 0.6)[0], 2.67, i * 0.055],
          [tipX, 3.11 - i * 0.14, i * 0.1],
        ],
        0.128,
        bronze,
      );
      s.ellipsoid([tipX, 3.11 - i * 0.14, i * 0.1], [0.128, 0.14, 0.12], bronze);
    }
    for (const y of [1.72, 1.99])
      s.tube(
        [
          [x + 0.34, y, -0.03],
          [x + 0.43, y + 0.1, 0.19],
          [x + 0.19, y + 0.19, 0.3],
        ],
        0.13,
        bronze,
      );
    s.tube(
      [
        [x - 0.4, 1.57, 0.08],
        [x - 0.3, 1.8, 0.32],
        [x + 0.22, 1.78, 0.33],
      ],
      0.15,
      bronze,
    );
  }
}

function atabey(s) {
  // Its two open lips and diagonally cut steel strips make the fish look
  // as though it is breaking through the paving. Round pizza pans cover the back.
  const point = (t, a, extra = 0) => {
    const center = 0.02 - 1.48 * t,
      width = 1.53 - 0.99 * t,
      thick = 0.66 - 0.37 * t;
    const top = 2.82 + 0.5 * Math.abs(Math.cos(a));
    return [center + (width + extra) * Math.cos(a), Math.max(0.01, t * top), (thick + extra) * Math.sin(a)];
  };
  const around = s.detail ? 36 : 20,
    bands = s.detail ? 13 : 10;
  for (let j = 0; j < around; j++) {
    const a = (TAU * j) / around,
      b = (TAU * (j + 1)) / around;
    for (let i = 0; i < bands; i++) {
      const shifted = (k, angle) =>
        Math.max(
          0,
          Math.min(
            1,
            k / bands +
              0.08 * Math.sin((Math.PI * k) / bands) * Math.cos(angle) +
              0.013 * Math.sin((Math.PI * k) / bands) * Math.sin(6 * angle),
          ),
        );
      const u = shifted(i, a),
        v = shifted(i, b),
        uu = shifted(i + 1, a),
        vv = shifted(i + 1, b);
      s.panel([point(u, a), point(v, b), point(vv, b), point(uu, a)], '#625f54');
      s.panel(
        [
          point(u, a, 0.018),
          point(v, b, 0.018),
          point(v + (vv - v) * 0.72, b, 0.018),
          point(u + (uu - u) * 0.72, a, 0.018),
        ],
        ['#b0b3a7', '#c4c6b9', '#b2b4ab'][i % 3],
      );
      if (s.detail && Math.cos(a) > 0.3 && i < 9 && (i + j) % 2 === 0) {
        const mid = point((u + v + uu + vv) * 0.25, (a + b) / 2, 0.04);
        s.ellipsoid(mid, [0.133, 0.132, 0.029], ['#d0d2c4', '#b1b7ad', '#aeb6ac'][(i + j) % 3], [
          0,
          Math.PI * 0.5 - (a + b) / 2,
          -0.24,
        ]);
      }
    }
    s.rod(point(1, a), point(1, b), 0.017, '#978b73');
  }
  for (const side of [-1, 1]) {
    s.ellipsoid([-0.64, 2.23, side * 0.48], [0.42, 0.64, 0.12], '#909a96', [0, 0, 0.44]);
    s.ellipsoid([-0.79, 2.53, side * 0.54], [0.21, 0.19, 0.095], '#e0e1cb');
    s.ellipsoid([-0.76, 2.54, side * 0.62], [0.098, 0.065, 0.038], '#4f5a54', [0, 0, -0.4]);
    s.panel(
      [
        [0.78, 0.05, side * 0.57],
        [0.99, 0.67, side * 0.46],
        [1.45, 0.19, side * 0.95],
        [1.59, 0.07, side * 1.03],
      ],
      '#807457',
    );
  }
  const tail = [
    [1.36, 0.06],
    [2.05, 0.06],
    [2.32, 1.5],
    [2.25, 2.07],
    [2.06, 2.0],
    [1.75, 1.3],
  ];
  plate(s, tail, 0.34, '#a18455', [0, 0, -0.16]);
  plate(
    s,
    [
      [1.47, 0.07],
      [2.1, 0.09],
      [2.7, 1.49],
      [2.66, 1.78],
      [2.21, 1.43],
      [1.88, 0.78],
    ],
    0.17,
    '#827255',
    [0.09, 0, 0.06],
  );
}

function measure(s) {
  const c = '#afb8bb';
  const path = [
    [0.78, 2.89, 0],
    [0.08, 3.06, 0],
    [-0.76, 2.86, 0],
    [-1.02, 2.25, 0],
    [-1.06, 1.66, 0],
    [-0.68, 1.19, 0],
    [-0.06, 0.99, 0],
    [0.53, 1.22, 0],
    [0.73, 1.45, 0],
  ];
  s.tube(path, 0.19, c);
  for (const [a, b] of [
    [
      [0, 2.99, 0],
      [0, 3.91, 0],
    ],
    [
      [-0.7, 2.75, 0],
      [-1.35, 3.44, 0],
    ],
    [
      [-0.99, 2.02, 0],
      [-1.95, 2.07, 0],
    ],
    [
      [-0.66, 1.08, 0],
      [-1.28, 0.14, 0],
    ],
    [
      [-0.28, 1.09, 0],
      [0.3, 0.15, 0],
    ],
  ])
    s.rod(a, b, 0.19, c, 0.21);
}

function louis(s) {
  // Corten barrels are pressed into an open dome. The visitor can walk into the central opening.
  const levels = [
    [0.58, 2.4, 12, 0.64],
    [1.48, 2.35, 13, 0.6],
    [2.36, 1.96, 12, 0.55],
    [3.12, 1.4, 10, 0.49],
    [3.64, 0.72, 6, 0.45],
  ];
  for (let k = 0; k < levels.length; k++) {
    const [y, rr, count, r] = levels[k];
    for (let i = 0; i < count; i++) {
      const a = (TAU * (i + 0.5 * (k % 2))) / count;
      if (k < 2 && Math.cos(a) > 0.73) continue;
      // The open cylinders are radial. Their varying drum depths give the rusted skin shadows.
      const geo = new s.T.CylinderGeometry(r * 1.02, r, 0.59, s.detail ? 18 : 9, 1, true);
      geo.rotateX(Math.PI / 2);
      s.add(
        geo,
        ['#854d31', '#75452e', '#8c5136', '#674030'][(i + k) % 4],
        [Math.sin(a) * rr, y, Math.cos(a) * rr],
        [-k * 0.12, a, 0],
        [1, 0.86, 1],
      );
    }
  }
}

function robot(s) {
  base(s, 3.25, 2, 0.15);
  for (const sign of [-1, 1]) {
    const foot = [sign * 1.18, 0.32, sign * 0.24],
      knee = [sign * 0.7, 1.22, -sign * 0.14];
    s.box(foot, [0.55, 0.27, 0.96], '#b93538', [0, sign * 0.15, 0]);
    s.rod(foot, knee, 0.11, '#cd4140', 0.13);
    s.ellipsoid(knee, [0.33, 0.29, 0.3], '#b32a34');
    s.rod(knee, [sign * 0.47, 2.04, 0], 0.19, '#e3dad0', 0.32);
  }
  s.ellipsoid([0, 2.66, 0], [0.8, 1.17, 0.62], '#d9dcd3');
  s.ellipsoid([0, 2.66, 0.39], [0.69, 0.46, 0.29], '#b83b3a');
  s.box([0, 3.45, 0.39], [0.82, 0.32, 0.23], '#2e3e44', [0.16, 0, 0]);
}

function bloom(s) {
  s.ellipsoid([0, 0.27, 0], [1.64, 0.25, 1.64], '#8d9393');
  for (let j = 0; j < 32; j++) {
    const bowl = (i, outer) => {
      const a = (i * TAU) / 32,
        scallop = (1 + Math.cos(a * 8)) * 0.5,
        r = outer ? 1.11 + 0.13 * scallop : 0.36;
      return [r * Math.cos(a), outer ? 0.7 + 0.42 * scallop : 0.32, r * Math.sin(a)];
    };
    s.panel([bowl(j, false), bowl(j + 1, false), bowl(j + 1, true), bowl(j, true)], j % 4 ? '#899694' : '#a4ada8');
  }
  for (let i = 0; i < 8; i++) {
    const a = (TAU * i) / 8,
      x = Math.cos(a),
      z = Math.sin(a),
      h = 3.28 + 0.83 * Math.sin(i * 1.72);
    const pts = [
      [0.39 * x, 0.31, 0.39 * z],
      [1.1 * x, 0.64, 1.1 * z],
      [1.41 * x, 1.12, 1.41 * z],
      [1.37 * x, 1.95, 1.37 * z],
      [1.65 * x, h - 0.35, 1.65 * z],
      [1.72 * x, h, 1.72 * z],
    ];
    s.tube(pts, 0.105, '#9caaab');
    s.ellipsoid(pts.at(-1), [0.28, 0.27, 0.28], '#a8b6b1');
    for (let j = 0; j < (s.detail ? 8 : 4); j++) {
      const b = (j * TAU) / (s.detail ? 8 : 4);
      s.rod(
        [1.72 * x + 0.18 * Math.cos(b), h + 0.09, 1.72 * z + 0.18 * Math.sin(b)],
        [1.72 * x + 0.36 * Math.cos(b), h + 0.36 + (j % 2) * 0.12, 1.72 * z + 0.36 * Math.sin(b)],
        0.025,
        '#838a89',
        0.012,
      );
    }
  }
}

function individuality(s) {
  base(s, 4.2, 0.92, 0.16);
  const contour = [
    [-0.1, 0.18],
    [0.51, 0.18],
    [0.66, 0.79],
    [1.12, 0.79],
    [1.26, 0.18],
    [1.82, 0.18],
    [1.9, 2.38],
    [1.64, 2.32],
    [1.4, 1.75],
    [1.1, 1.63],
    [0.9, 1.73],
    [0.78, 2.4],
    [0.55, 2.8],
    [0.32, 2.76],
    [0.06, 2.03],
    [-0.67, 2.19],
    [-0.76, 1.97],
    [-0.08, 1.71],
  ];
  plate(s, contour, 0.3, '#d3c8ae');
  if (s.detail) {
    const shape = new s.T.Shape(contour.map((v) => new s.T.Vector2(...v)));
    const polygon = shape.getPoints();
    const inside = (x, y) => {
      let flag = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i],
          b = polygon[j];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) flag = !flag;
      }
      return flag;
    };
    for (let i = 0; i < 360; i++) {
      const x = -0.78 + (((i * 47) % 347) / 347) * 2.7,
        y = 0.17 + (((i * 103) % 359) / 359) * 2.65;
      if (inside(x, y))
        s.panel(
          [
            [x - 0.04, y, 0.213],
            [x + 0.055, y - 0.018, 0.213],
            [x + 0.019, y + 0.077, 0.213],
          ],
          ['#31809c', '#a05d43', '#d8ae49', '#f0e4d3', '#797168'][i % 5],
        );
    }
  }
  ring(s, [-1.02, 1.67, 0], 0.74, 0.74, 0.14, '#346787');
  s.tube(
    [
      [-1.2, 1.05, 0],
      [-1.2, 0.58, 0],
      [-1.46, 0.17, 0],
    ],
    0.04,
    darkSteel,
  );
  ring(s, [0.51, 2.95, 0], 0.43, 0.43, 0.064, steel);
  ring(s, [0.51, 2.95, 0], 0.26, 0.26, 0.049, steel, [0.34, 0.36, 0]);
}

function lips(s) {
  base(s, 3.3, 1.6, 0.11);
  const upper = [
    [-1.96, 1.15],
    [-1.34, 1.82],
    [-0.66, 2.39],
    [-0.34, 2.49],
    [-0.07, 2.28],
    [0.25, 2.53],
    [0.63, 2.56],
    [1.35, 2.22],
    [1.99, 1.82],
    [1.5, 1.55],
    [0.83, 1.54],
    [0.18, 1.47],
    [-0.64, 1.27],
    [-1.3, 1.13],
  ];
  const lower = [
    [-1.96, 1.15],
    [-1.31, 1.14],
    [-0.68, 1.06],
    [0.13, 1.15],
    [0.8, 1.34],
    [1.38, 1.55],
    [1.99, 1.82],
    [1.51, 0.99],
    [0.89, 0.55],
    [0.12, 0.32],
    [-0.6, 0.28],
    [-1.16, 0.47],
    [-1.64, 0.73],
  ];
  plate(s, upper, 0.43, '#b7233e', [0, 0, 0], true);
  plate(s, lower, 0.43, '#a81731', [0, 0, 0], true);
  if (s.detail)
    for (const [x, y, r] of [
      [-0.77, 1.92, 0.13],
      [-0.59, 2.04, 0.08],
      [0.05, 2.16, 0.09],
      [0.42, 2.22, 0.11],
      [-0.35, 0.81, 0.14],
      [-0.13, 0.88, 0.11],
      [0.15, 0.93, 0.07],
      [0.38, 0.96, 0.09],
    ])
      s.ellipsoid([x, y, 0.267], [r, 0.036, 0.012], '#d34d63', [0, 0, 0.85]);
}

function neural(s) {
  const swatches = ['#89929e', '#a0a8b2', '#666f83', '#b4b8bd', '#7b8499'];
  // Rings flattened at the front form the neck and jaw. Different depths through
  // the brows, nose and cheeks retain the geometric planes of the artist's face.
  const rings = [
    [0.1, 0.94, 0.73],
    [0.62, 0.85, 0.68],
    [1.3, 0.75, 0.68],
    [1.63, 0.77, 0.79],
    [2.28, 0.98, 0.83],
    [3.11, 1.25, 0.99],
    [3.64, 1.23, 0.96],
  ];
  const cols = 10;
  const pt = (r, k) => {
    const [y, w, d] = rings[r],
      a = (TAU * k) / cols;
    return [w * Math.sin(a), y, d * Math.cos(a)];
  };
  for (let r = 0; r < rings.length - 1; r++)
    for (let k = 0; k < cols; k++) {
      const a = pt(r, k),
        b = pt(r, k + 1),
        c = pt(r + 1, k + 1),
        d = pt(r + 1, k);
      s.panel([a, b, c], swatches[(k * 3 + r) % 5]);
      s.panel([a, c, d], swatches[(k * 2 + r + 1) % 5]);
    }
  for (const side of [-1, 1]) {
    s.panel(
      [
        [0, 3.46, 1.03],
        [side * 0.34, 3.62, 1.04],
        [side * 1.13, 3.42, 0.68],
        [side * 0.71, 3.2, 0.96],
        [side * 0.26, 3.21, 1.01],
      ],
      '#a8adb4',
    );
    s.panel(
      [
        [side * 0.17, 3.22, 1.04],
        [side * 0.8, 3.23, 0.94],
        [side * 0.62, 3.04, 0.86],
      ],
      '#4d5566',
    );
    s.panel(
      [
        [side * 0.01, 3.32, 1.05],
        [side * 0.28, 2.63, 1.0],
        [0, 2.59, 1.31],
      ],
      '#878e99',
    );
  }
  s.panel(
    [
      [-0.42, 2.15, 0.91],
      [0.02, 2.22, 1.0],
      [0.45, 2.16, 0.9],
      [0.08, 2.04, 0.98],
    ],
    '#535969',
  );
  const top = new s.T.IcosahedronGeometry(1.27, s.detail ? 2 : 1);
  const pos = top.getAttribute('position'),
    edges = new Set();
  for (let i = 0; i < pos.count; i += 3)
    for (const [j, k] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ]) {
      const a = [pos.getX(i + j), pos.getY(i + j), pos.getZ(i + j)],
        b = [pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)];
      if (Math.min(a[1], b[1]) < -0.35) continue;
      const key = [a, b]
        .map((p) => p.map((v) => v.toFixed(3)).join(','))
        .sort()
        .join('|');
      if (edges.has(key)) continue;
      edges.add(key);
      for (const p of [a, b]) {
        p[1] = 3.98 + p[1] * 1.16;
        p[2] *= 0.83;
      }
      s.rod(a, b, 0.027, steel);
    }
  top.dispose();
}

function whispers(s) {
  // Suspended found-metal face with crescent crown, from a curved thorn-covered support.
  base(s, 2.1, 1.8, 0.13);
  s.tube(
    [
      [1, 0.12, 0.36],
      [1.05, 2.55, 0.31],
      [0.82, 3.66, 0.26],
      [0.3, 4.32, 0.18],
      [-0.2, 4.36, 0.04],
    ],
    0.106,
    '#9b8451',
  );
  for (let j = 0; j < 10; j++) {
    const t = j / 10;
    s.rod(
      [1 - 0.5 * t * t, 1.95 + 2.42 * t, 0.29],
      [1.28 - 0.49 * t * t, 2.15 + 2.44 * t, 0.28],
      0.057,
      '#a18e60',
      0.003,
    );
  }
  s.ellipsoid([-0.23, 2.99, 0], [0.65, 1, 0.51], '#856346');
  for (const side of [-1, 1]) {
    s.ellipsoid([-0.23 + side * 0.28, 3.07, 0.43], [0.19, 0.075, 0.06], '#504336', [0, 0, -side * 0.18]);
    s.tube(
      [
        [-0.23 + side * 0.47, 2.98, 0.32],
        [-0.23 + side * 0.36, 2.77, 0.42],
        [-0.23 + side * 0.2, 2.57, 0.45],
      ],
      0.044,
      '#a0804c',
    );
  }
  s.ellipsoid([-0.23, 2.91, 0.48], [0.106, 0.21, 0.09], '#966e4a');
  s.ellipsoid([-0.23, 3.7, 0], [0.62, 0.48, 0.52], '#97734b');
  s.box([-0.23, 4.24, 0], [0.48, 0.53, 0.34], '#776444');
  plate(
    s,
    [
      [-1.54, 5.25],
      [-1.18, 4.96],
      [-0.53, 4.78],
      [-0.12, 4.78],
      [0.58, 4.99],
      [1.07, 5.38],
      [0.83, 4.81],
      [0.39, 4.51],
      [-0.2, 4.42],
      [-0.87, 4.56],
      [-1.25, 4.84],
    ],
    0.18,
    '#514b48',
  );
}

export const PORT_MODELS = Object.freeze({
  'launch-intention': airplane,
  'desert-shark': shark,
  'pulse-portal': portal,
  echoes,
  corpus,
  'hope-peace': hopePeace,
  'atabeys-treasure': atabey,
  'measure-of-air': measure,
  louis,
  'runaway-machine': robot,
  bloom,
  individuality,
  lips,
  'newclear-neural': neural,
  'whispers-of-waste': whispers,
});
