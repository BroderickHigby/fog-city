// A race fan as an instanced figure: the stand-in while the skinned bodies load, and everyone past
// the nearest few. It draws into the park-life Figures meshes (same geometry, material and draw calls
// as Figures.person), with a clothed person's outline in place of the jointed-doll one: sleeves and
// trouser legs of an adult's width that meet at the elbow and knee with no ball standing proud, a
// shoulder inside the sleeve, a flat hand in line with the forearm, and a neck as wide as a neck.
// No new mesh, texture or shader: at most 11 limbs and 8 balls a person, the budget Figures allots.
const REF_H = 1.72;

// A sleeve or trouser leg from A to B, `r` wide at A. Figures.limb builds a mirrored basis (its Z is
// u x X, so X, Y, Z is left-handed): the instance draws inside out, and what shows is the far wall of
// the open tube, lit from the wrong side and narrower than the joint balls that plug its ends. That
// hollow limb between two solid balls is most of the jointed-doll look. Same mesh here, right-handed.
function limb(figures, A, B, r, color) {
  const yx = B[0] - A[0], yy = B[1] - A[1], yz = B[2] - A[2], l = Math.hypot(yx, yy, yz) || 1e-4;
  const ux = yx / l, uy = yy / l, uz = yz / l;
  let rx = 0, ry = 1;
  if (Math.abs(uy) > .9) { rx = 1; ry = 0; }
  // X = normalize(u x ref) with ref = (rx, ry, 0); Z = X x u.
  let xx = -uz * ry, xy = uz * rx, xz = ux * ry - uy * rx;
  const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  const zx = xy * uz - xz * uy, zy = xz * ux - xx * uz, zz = xx * uy - xy * ux;
  figures.put('limb', [xx * r, xy * r, xz * r], [yx, yy, yz], [zx * r, zy * r, zz * r], A, color);
}

/** Draw a solved fan. root: [x, y, z] world, heading, j: rig joints, d: dims, look (figures.js lookFor). */
export function drawFan(figures, root, heading, j, d, look) {
  const c = Math.cos(heading), s = Math.sin(heading), [wx, wy, wz] = root;
  const W = (v) => [wx + v[0] * c - v[2] * s, wy + v[1], wz + v[0] * s + v[2] * c];
  const Wd = (x, y, z) => [x * c - z * s, y, x * s + z * c];
  const col = (R, k) => Wd(R[k], R[3 + k], R[6 + k]);
  const k = d.H / REF_H, g = d.girth * k;
  const { Rp, Rc, Rh } = j;
  // Torso and hips: the shared shells, a little fuller front to back than the park figure's.
  const P = W(j.P);
  figures.framed('torso', col(Rc, 0), col(Rc, 1), col(Rc, 2), [g * 1.04, d.torso, g * 1.12], P, look.torso);
  figures.framed(look.skirt ? 'skirt' : 'hips', col(Rp, 0), col(Rp, 1), col(Rp, 2), [g * 1.04, k, g * 1.1], P, look.pants);
  if (look.skirt) figures.framed('hips', col(Rp, 0), col(Rp, 1), col(Rp, 2), [g * .95, k * .9, g * .95], P, look.pants);
  // Neck and head.
  const neck = W(j.neck), head = W(j.head);
  limb(figures, neck, head, .058 * g, look.skin);
  const hs = [d.headR * .9, d.headR * 1.04, d.headR * .98];
  const hx = col(Rh, 0), hy = col(Rh, 1), hz = col(Rh, 2);
  figures.framed('head', hx, hy, hz, hs, head, look.skin);
  if (look.print) {
    // The printed outfits' big hair, as the skinned body wears it: above the brow, not over the eyes.
    const r = d.headR * 1.22;
    figures.framed('hair0', hx, hy, hz, [r, r * 1.06, r], head.map((v, i) => v + .052 * k * hy[i] + .03 * k * hz[i]), look.hair);
  } else if (look.style < 3) figures.framed('hair' + look.style, hx, hy, hz, hs, head, look.hair);
  else figures.framed('hair0', hx, hy, hz, hs, head, look.hair);
  // Arms. The limb mesh is 1.0 wide at its start and 0.82 at its end, so each next piece starts at
  // the width the last one ended with and the joint ball sits flush inside both.
  const cuff = look.shortSleeve ? look.skin : look.sleeve;
  for (const [sh, el, wr] of [[j.shL, j.elL, j.wrL], [j.shR, j.elR, j.wrR]]) {
    const S = W(sh), E = W(el), Wr = W(wr);
    const upper = .058 * g, fore = look.shortSleeve ? .041 * g : .048 * g;
    limb(figures, S, E, upper, look.sleeve);
    limb(figures, E, Wr, fore, cuff);
    figures.ball(S, upper * 1.02, look.sleeve);
    figures.ball(E, Math.min(upper * .82, fore) * 1.0, cuff);
    // The hand: a flat palm and fingers along the forearm, not a ball on a stick.
    let ax = Wr[0] - E[0], ay = Wr[1] - E[1], az = Wr[2] - E[2];
    const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    // (palm faces the body's front: X across the palm is the forearm crossed with the chest's forward)
    const f = col(Rc, 2);
    let px = ay * f[2] - az * f[1], py = az * f[0] - ax * f[2], pz = ax * f[1] - ay * f[0];
    const pl = Math.hypot(px, py, pz);
    if (pl < 1e-3) { px = c; py = 0; pz = s; } else { px /= pl; py /= pl; pz /= pl; }
    const nx = py * az - pz * ay, ny = pz * ax - px * az, nz = px * ay - py * ax;
    const reach = .075 * k;
    figures.ballFramed([Wr[0] + ax * reach, Wr[1] + ay * reach, Wr[2] + az * reach],
      [px, py, pz], [ax, ay, az], [nx, ny, nz], [.043 * k, .092 * k, .024 * k], look.skin);
  }
  // Legs: trouser legs fall straight from a full thigh; bare legs keep a calf and a slim ankle.
  const bare = look.shorts || look.skirt;
  const shin = bare ? look.skin : look.pants;
  for (const [hip, kn, an, toe] of [[j.hipL, j.knL, j.anL, j.toL], [j.hipR, j.knR, j.anR, j.toR]]) {
    const H = W(hip), K = W(kn), A = W(an), To = W(toe);
    const thigh = .09 * g, calf = bare ? .058 * g : .072 * g;
    limb(figures, H, K, thigh, look.skirt ? look.skin : look.pants);
    limb(figures, K, A, calf, shin);
    figures.ball(K, Math.min(thigh * .82, calf) * (bare ? 1.02 : .98), look.shorts && !look.skirt ? look.skin : shin);
    // Shoe: from the ankle toward the toe, as Figures.person places it.
    let fx = To[0] - A[0], fy = To[1] - A[1], fz = To[2] - A[2];
    const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    const Z = [-fx, -fy, -fz];
    let ux = 0, uy = 1, uz = 0; const dd = uy * Z[1]; ux -= Z[0] * dd; uy -= Z[1] * dd; uz -= Z[2] * dd;
    const ul = Math.hypot(ux, uy, uz) || 1; const Y = [ux / ul, uy / ul, uz / ul];
    const X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
    const base = [A[0] - Y[0] * d.ankleY * .95 + fx * .06 * k, A[1] - Y[1] * d.ankleY * .95 + fy * .06 * k, A[2] - Y[2] * d.ankleY * .95 + fz * .06 * k];
    figures.framed(look.skates ? 'skate' : 'shoe', X, Y, Z, [k * 1.08, k, k * (d.footLen / .258)], base, look.shoes);
  }
}
