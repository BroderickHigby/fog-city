"""Running clothes for a Rocketbox avatar, in Blender (convert.py calls dress()).

The garment is placed by anatomy, not by guessing at the texture: every body texel is rasterised
from the mesh's UV triangles with the rest-pose position, normal and dominant bone of the surface
under it. A garment is then a region of the body (bones, and heights along the leg or arm chain:
hip 0, knee 1, ankle 2; shoulder 0, elbow 1, wrist 2), filled with a plain technical-fabric colour
that keeps the authored folds and shading (a blurred luminance ratio) and, where a heavy fabric
became a light one, a flattened normal map. Geometry changes are small and keep every skin weight:
loose trousers are drawn in to the leg profile of a bare-legged library character (tights), and
bare feet get a shoe's volume and sole.
Everything here is deterministic. numpy only (Blender's bundled Python).
"""
import json, math, os
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
CATS = ['other', 'head', 'neck', 'torso', 'pelvis', 'clavicle', 'upperarm', 'forearm', 'hand', 'thigh', 'calf', 'foot', 'toe']
CAT = {c: i for i, c in enumerate(CATS)}
RES = 1024


def category(bone):
    n = bone.lower()
    for key, cat in (('toe', 'toe'), ('foot', 'foot'), ('calf', 'calf'), ('thigh', 'thigh'), ('finger', 'hand'), ('hand', 'hand'),
                     ('forearm', 'forearm'), ('upperarm', 'upperarm'), ('clavicle', 'clavicle'), ('pelvis', 'pelvis'),
                     ('spine', 'torso'), ('neck', 'neck')):
        if key in n:
            return cat
    return 'head' if n.startswith('bip01') else 'other'


def side_of(bone):
    return 1 if ' r ' in bone.lower() + ' ' else -1 if ' l ' in bone.lower() + ' ' else 0


def hex_rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def srgb_to_lin(c):
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


# ------------------------------------------------------------------ the body
class Body:
    def __init__(self, mesh, rig):
        bpy_mesh = mesh.data
        world = mesh.matrix_world
        n = len(bpy_mesh.vertices)
        self.mesh, self.rig = mesh, rig
        self.co = np.array([tuple(world @ v.co) for v in bpy_mesh.vertices], dtype=np.float64)
        rot = world.to_3x3()
        self.no = np.array([tuple((rot @ v.normal).normalized()) for v in bpy_mesh.vertices], dtype=np.float64)
        groups = {g.index: g.name for g in mesh.vertex_groups}
        weights = np.zeros((n, len(CATS)), dtype=np.float32)
        side = np.zeros(n, dtype=np.float32)
        for v in bpy_mesh.vertices:
            for g in v.groups:
                name = groups.get(g.group)
                if name is None or g.weight <= 0:
                    continue
                weights[v.index, CAT[category(name)]] += g.weight
                side[v.index] += side_of(name) * g.weight
        self.weights = weights
        self.cat = weights.argmax(axis=1)
        self.side = np.sign(side)
        self.floor = self.co[:, 2].min()
        bones = {b.name: b for b in rig.data.bones}
        rw = rig.matrix_world

        def joint(name, tail=False):
            b = bones[name]
            return np.array(tuple(rw @ (b.tail_local if tail else b.head_local)), dtype=np.float64)
        self.joint = joint
        self.legs = {s: [joint(f'Bip01 {k} Thigh'), joint(f'Bip01 {k} Calf'), joint(f'Bip01 {k} Foot')] for s, k in ((1, 'R'), (-1, 'L'))}
        self.arms = {s: [joint(f'Bip01 {k} UpperArm'), joint(f'Bip01 {k} Forearm'), joint(f'Bip01 {k} Hand')] for s, k in ((1, 'R'), (-1, 'L'))}
        # The character's own right is +x when the right thigh is on the +x side (checked, not assumed).
        self.rx = 1.0 if self.legs[1][0][0] > self.legs[-1][0][0] else -1.0
        self.pelvis = joint('Bip01 Pelvis')
        self.neck = joint('Bip01 Neck')
        self.waist_z = joint('Bip01 Spine')[2] + .02
        self.hip_z = (self.legs[1][0][2] + self.legs[-1][0][2]) / 2
        self.chest_z = joint('Bip01 Spine2')[2]
        # Forward: the toes point forward of the ankles.
        toe = joint('Bip01 R Toe0') if 'Bip01 R Toe0' in bones else self.legs[1][2] + np.array([0, 1, 0])
        self.fwd = 1.0 if toe[1] > self.legs[1][2][1] else -1.0

    def chain_t(self, pts, chains, sides):
        """Position along a 3-joint chain (0 first joint, 1 middle, 2 end) and distance from it."""
        t = np.full(len(pts), np.nan); d = np.full(len(pts), np.inf); foot = np.zeros((len(pts), 3))
        for s, (a, b, c) in chains.items():
            pick = sides == s
            if not pick.any():
                continue
            p = pts[pick]
            best_t = np.full(len(p), np.nan); best_d = np.full(len(p), np.inf); best_f = np.zeros((len(p), 3))
            for k, (u, v) in enumerate(((a, b), (b, c))):
                seg = v - u; L2 = seg @ seg
                tt = np.clip(((p - u) @ seg) / L2, -.6 if k == 0 else 0, 1.0 if k == 0 else 1.6)
                f = u + tt[:, None] * seg
                dd = np.linalg.norm(p - f, axis=1)
                better = dd < best_d
                best_d[better] = dd[better]; best_t[better] = (tt + k)[better]; best_f[better] = f[better]
            t[pick] = best_t; d[pick] = best_d; foot[pick] = best_f
        return t, d, foot

    def lateral_side(self, pts):
        return np.where((pts[:, 0] - self.pelvis[0]) * self.rx >= 0, 1, -1)


# ------------------------------------------------------------------ rasterising the body texture
def rasterise(body, slot):
    me = body.mesh.data
    me.calc_loop_triangles()
    uv_layer = me.uv_layers.active.data
    H = W = RES
    attr = np.zeros((H, W, 3 + 3 + len(CATS)), dtype=np.float32)
    cover = np.zeros((H, W), dtype=bool)
    co, no, wt = body.co, body.no, body.weights
    wt_norm = wt / np.maximum(wt.sum(axis=1, keepdims=True), 1e-6)
    for tri in me.loop_triangles:
        if tri.material_index != slot:
            continue
        uv = np.array([tuple(uv_layer[l].uv) for l in tri.loops], dtype=np.float64) * [W, H]
        vs = list(tri.vertices)
        x0, x1 = int(max(0, math.floor(uv[:, 0].min() - 1))), int(min(W - 1, math.ceil(uv[:, 0].max() + 1)))
        y0, y1 = int(max(0, math.floor(uv[:, 1].min() - 1))), int(min(H - 1, math.ceil(uv[:, 1].max() + 1)))
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
        (ax, ay), (bx, by), (cx, cy) = uv
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        l0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
        l1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
        l2 = 1 - l0 - l1
        eps = -.75 / max(1.0, math.sqrt(abs(den)))  # a texel past the edge: no seam cracks
        inside = (l0 >= eps) & (l1 >= eps) & (l2 >= eps)
        if not inside.any():
            continue
        L = np.stack([l0, l1, l2], axis=-1)[inside]
        L = np.clip(L, 0, None); L /= L.sum(axis=1, keepdims=True)
        vals = np.concatenate([co[vs], no[vs], wt_norm[vs]], axis=1)  # 3 x C
        out = L @ vals
        yy = (ys[inside] - .5).astype(int); xx = (xs[inside] - .5).astype(int)
        attr[yy, xx] = out; cover[yy, xx] = True
    return attr, cover


def blur(img, sigma):
    """Separable Gaussian blur (numpy only), edge-clamped."""
    r = max(1, int(sigma * 3))
    k = np.exp(-.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    out = img.astype(np.float32)
    for axis in (0, 1):
        pad = [(0, 0)] * out.ndim; pad[axis] = (r, r)
        p = np.pad(out, pad, mode='edge')
        acc = np.zeros_like(out)
        for i, w in enumerate(k):
            sl = [slice(None)] * out.ndim; sl[axis] = slice(i, i + out.shape[axis])
            acc += w * p[tuple(sl)]
        out = acc
    return out


def dilate(mask, steps=1):
    m = mask.copy()
    for _ in range(steps):
        n = m.copy()
        n[1:] |= m[:-1]; n[:-1] |= m[1:]; n[:, 1:] |= m[:, :-1]; n[:, :-1] |= m[:, 1:]
        m = n
    return m


# ------------------------------------------------------------------ the texture map of the body
class Map:
    def __init__(self, body, attr, cover):
        self.body, self.cover = body, cover
        pos = attr[..., 0:3]; nrm = attr[..., 3:6]; w = attr[..., 6:]
        self.pos, self.nrm = pos, nrm
        self.cat = np.where(cover, w.argmax(axis=-1), 0)
        self.w = w
        flat = pos.reshape(-1, 3).astype(np.float64)
        sides = body.lateral_side(flat)
        t, d, _ = body.chain_t(flat, body.legs, sides)
        self.leg_t = t.reshape(cover.shape); self.leg_d = d.reshape(cover.shape)
        t, d, _ = body.chain_t(flat, body.arms, sides)
        self.arm_t = t.reshape(cover.shape)
        self.z = pos[..., 2] - body.floor
        self.x = (pos[..., 0] - body.pelvis[0]) * body.rx  # + to the character's right
        self.y = (pos[..., 1] - body.pelvis[1]) * body.fwd  # + forward
        self.front = nrm[..., 1] * body.fwd
        # How far the surface faces out to the body's own side (1 on the outside seam of a leg or arm).
        self.outer = nrm[..., 0] * body.rx * np.sign(self.x + 1e-6)

    def cats(self, names):
        m = np.zeros(self.cover.shape, dtype=bool)
        for n in names:
            m |= self.cat == CAT[n]
        return m & self.cover

    def region(self, spec):
        """A garment's region on the texture (see runners.json "wardrobe")."""
        m = self.cats(spec['cats']) if 'cats' in spec else self.cover.copy()
        b = self.body
        if 'legT' in spec:
            lo, hi = spec['legT']
            m &= (self.leg_t >= lo) & (self.leg_t <= hi)
        if 'armT' in spec:
            lo, hi = spec['armT']
            m &= (self.arm_t >= lo) & (self.arm_t <= hi)
        if 'below' in spec:  # a body landmark: waist, hip, chest; plus an offset in metres
            m &= self.z + b.floor <= getattr(b, spec['below'][0] + '_z') + spec['below'][1]
        if 'above' in spec:
            m &= self.z + b.floor >= getattr(b, spec['above'][0] + '_z') + spec['above'][1]
        if 'zMax' in spec:
            m &= self.z <= spec['zMax']
        if 'zMin' in spec:
            m &= self.z >= spec['zMin']
        if 'outer' in spec:
            m &= self.outer >= spec['outer']
        if 'neckline' in spec:  # scoop: depth at the front centre, half width (m)
            depth, half = spec['neckline']
            neck_z = b.neck[2]
            off = np.clip(1 - (self.x / half) ** 2, 0, 1)
            front = self.y > -.02
            cut = neck_z - .015 - np.where(front, depth, depth * .35) * off
            m &= ~((self.z + b.floor > cut) & (np.abs(self.x) < half))
        if 'armholes' in spec:  # strap: keep within this half-width of the neck line above the armpit
            strap, drop = spec['armholes']
            armpit = b.chest_z + drop
            m &= ~((self.z + b.floor > armpit) & (np.abs(self.x) > strap + np.clip((armpit + .16 - (self.z + b.floor)), 0, .16) * .9))
            m &= ~self.cats(['upperarm', 'forearm', 'hand'])
        return m


def skin_mask(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.maximum(np.maximum(r, g), b); mn = np.minimum(np.minimum(r, g), b)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    return (r > g) & (g >= b * .92) & (sat > .14) & (sat < .66) & (mx > .22)


# ------------------------------------------------------------------ geometry
def leg_profile(body, step=.05):
    """Mean distance of the leg surface from the bone chain, by position along it (0 hip .. 2 ankle)."""
    pick = np.isin(body.cat, [CAT['thigh'], CAT['calf']])
    pts = body.co[pick]
    t, d, _ = body.chain_t(pts, body.legs, body.lateral_side(pts))
    bins = np.arange(0, 2.0001, step)
    prof = []
    for c in bins:
        sel = np.abs(t - c) < step * .75
        prof.append(float(np.median(d[sel])) if sel.sum() > 8 else None)
    # Scale-free: relative to the thigh length, so a reference fits a different body.
    thigh = float(np.mean([np.linalg.norm(body.legs[s][1] - body.legs[s][0]) for s in (1, -1)]))
    return {'step': step, 'thigh': thigh, 'radius': [None if r is None else r / thigh for r in prof]}


def slim_legs(body, spec, gender, log):
    """Draw loose trousers in to a bare leg's profile (runners.json "slimLegs")."""
    ref = json.load(open(os.path.join(HERE, 'leg-profile.json')))[gender]
    me = body.mesh.data
    cur = leg_profile(body, ref['step'])
    thigh = cur['thigh']
    lo, hi = spec.get('legT', [0.15, 2.0])
    keep = spec.get('allowance', .006)
    pick = np.isin(body.cat, [CAT['thigh'], CAT['calf'], CAT['pelvis'], CAT['foot']])
    t_all, _, _ = body.chain_t(body.co, body.legs, body.lateral_side(body.co))
    # A trouser hem weighted to the foot is still trouser: anything on the foot above the shoe's collar.
    pick &= ~((body.cat == CAT['foot']) & ~(t_all < spec.get('hemT', 1.95)))
    pts = body.co[pick]
    t, d, foot = body.chain_t(pts, body.legs, body.lateral_side(pts))
    def filled(radius):
        # Bins without a ring of vertices take the neighbouring rings' value (a low-poly leg has gaps).
        r = np.array([np.nan if v is None else v for v in radius], dtype=np.float64)
        ok = ~np.isnan(r); x = np.arange(len(r))
        return np.interp(x, x[ok], r[ok]) * thigh
    r_ref, r_cur = filled(ref['radius']), filled(cur['radius'])
    t_bins = np.arange(len(r_ref)) * ref['step']
    # Around the ankle the shoe's collar sets the smallest opening.
    r_ref = np.where(t_bins > 1.68, np.maximum(r_ref, spec.get('ankleMin', .046)), r_ref)
    ratios = np.minimum(1.0, (r_ref + keep) / r_cur)
    log['profile'] = {'current_cm': np.round(r_cur * 100, 1)[::4].tolist(), 'target_cm': np.round((r_ref + keep) * 100, 1)[::4].tolist()}
    ratios = np.convolve(np.pad(ratios, 2, mode='edge'), np.ones(5) / 5, mode='valid')  # smooth along the leg
    k = np.interp(t, np.arange(len(ratios)) * ref['step'], ratios)
    # Full effect inside [lo, hi]; eased to none toward the hip (the seat and crotch stay as authored).
    ramp = np.clip((t - lo + .2) / .2, 0, 1) * np.clip((hi + .05 - t) / .05, 0, 1)
    k = 1 - (1 - k) * ramp
    # Pelvis-weighted vertices only follow a leg they are on (inner thigh, not the seat).
    pel = body.cat[pick] == CAT['pelvis']
    k = np.where(pel & (t < lo), 1.0, k)
    new = foot + (pts - foot) * k[:, None]
    idx = np.nonzero(pick)[0]
    inv = body.mesh.matrix_world.inverted()
    for i, p in zip(idx, new):
        me.vertices[i].co = inv @ Vector(tuple(p))
    body.co[idx] = new
    log['slimLegs'] = {'vertices': int((k < .999).sum()), 'minScale': round(float(k.min()), 3), 'meanScale': round(float(k[k < .999].mean()) if (k < .999).any() else 1, 3)}


def flatten_studs(body, spec, log):
    """A football boot's studs pressed up into its sole plate: a flat running-shoe sole."""
    me = body.mesh.data
    foot = np.isin(body.cat, [CAT['foot'], CAT['toe']])
    plate = spec.get('plate', .01)
    low = foot & (body.co[:, 2] - body.floor < plate)
    body.co[low, 2] = body.floor + plate
    inv = body.mesh.matrix_world.inverted()
    for i in np.nonzero(low)[0]:
        me.vertices[i].co = inv @ Vector(tuple(body.co[i]))
    body.floor = body.co[:, 2].min()
    log['flattenStuds'] = {'vertices': int(low.sum())}


def shoes(body, spec, log):
    """Bare feet to shod feet (runners.json "shoes"): the toes merge into one cap, the foot gains a shoe's volume and sole."""
    me = body.mesh.data
    foot = np.isin(body.cat, [CAT['foot'], CAT['toe']])
    calf = body.cat == CAT['calf']
    pts = body.co.copy()
    sides = body.lateral_side(pts)
    t, _, _ = body.chain_t(pts, body.legs, sides)
    collar = calf & (t > spec.get('collarT', 1.96))
    sel = foot | collar
    # Merge the toes: a few rounds of Laplacian smoothing on the toe/forefoot vertices.
    edges = np.array([tuple(e.vertices) for e in me.edges])
    toe = np.isin(body.cat, [CAT['toe']]) | (foot & ((pts[:, 1] - np.where(sides > 0, body.legs[1][2][1], body.legs[-1][2][1])) * body.fwd > .07))
    # Fill the gaps between the toes: each forefoot vertex is pushed out to the envelope of its
    # cross-section (by distance along the foot and angle round it), like a toe box over the toes.
    ank_y = np.where(sides > 0, body.legs[1][2][1], body.legs[-1][2][1])
    along = (pts[:, 1] - ank_y) * body.fwd
    fore = foot & (along > spec.get('foreFrom', .05))
    for s in (1, -1):
        f = np.nonzero(fore & (sides == s))[0]
        if len(f) < 12:
            continue
        yb = np.floor(along[f] / .015).astype(int)
        cx = np.zeros(len(f)); cz = np.zeros(len(f))
        for b in np.unique(yb):
            k = yb == b
            cx[k] = pts[f[k], 0].mean(); cz[k] = pts[f[k], 2].mean()
        ang = np.arctan2(pts[f, 2] - cz, pts[f, 0] - cx)
        r = np.hypot(pts[f, 0] - cx, pts[f, 2] - cz)
        ab = np.floor((ang + np.pi) / (np.pi / 6)).astype(int)
        env = np.zeros(len(f))
        for i in range(len(f)):
            near_ = (np.abs(yb - yb[i]) <= 1) & (np.abs(((ab - ab[i]) + 6) % 12 - 6) <= 0)
            env[i] = r[near_].max()
        r2 = np.maximum(r, env * spec.get('envelope', .94))
        pts[f, 0] = cx + np.cos(ang) * r2; pts[f, 2] = cz + np.sin(ang) * r2
    for _ in range(spec.get('smooth', 6)):
        acc = np.zeros_like(pts); cnt = np.zeros(len(pts))
        np.add.at(acc, edges[:, 0], pts[edges[:, 1]]); np.add.at(cnt, edges[:, 0], 1)
        np.add.at(acc, edges[:, 1], pts[edges[:, 0]]); np.add.at(cnt, edges[:, 1], 1)
        avg = acc / np.maximum(cnt, 1)[:, None]
        pts[toe] = pts[toe] * .4 + avg[toe] * .6
    grow = spec.get('inflate', .007)
    sole = spec.get('sole', .014)
    no = body.no
    w = np.where(collar, np.clip((t - spec.get('collarT', 1.96)) / .04, 0, 1), 1.0)
    out = pts + no * (grow * w)[:, None]
    floor = body.floor
    bottom = sel & ((no[:, 2] < -.35) | (pts[:, 2] - floor < .015))
    out[bottom, 2] -= sole * np.clip(1 - (pts[bottom, 2] - floor) / .04, 0, 1)
    # The heel is raised in a running shoe: move the sole's back half down a little more.
    heel = bottom & ((pts[:, 1] - np.where(sides > 0, body.legs[1][2][1], body.legs[-1][2][1])) * body.fwd < .02)
    out[heel, 2] -= spec.get('heelDrop', .008)
    idx = np.nonzero(sel | toe)[0]
    inv = body.mesh.matrix_world.inverted()
    for i in idx:
        me.vertices[i].co = inv @ Vector(tuple(out[i]))
    body.co[idx] = out[idx]
    log['shoes'] = {'vertices': int(len(idx))}


# ------------------------------------------------------------------ painting
def paint(color, normal, mp, ops, log):
    rgb = color[..., :3]
    lin_lum = rgb @ np.array([.299, .587, .114], dtype=np.float32)
    skin = skin_mask(rgb)
    done = np.zeros(mp.cover.shape, dtype=bool)
    nrm = normal[..., :3]
    for op in ops:
        m = mp.region(op['where'])
        if op.get('fabricOnly'):
            m &= ~skin
        if op.get('skinOnly'):
            m &= skin
        if op.get('onlyUnpainted'):
            m &= ~done
        if not m.any():
            log.setdefault('empty', []).append(op.get('name', '?'))
            continue
        # Into the island's gutter too, or the old colour bleeds at the seams once mip-mapped.
        gut = dilate(m, op.get('gutter', 6)) & ~mp.cover
        m_paint = m | gut
        if op.get('erase'):
            # Bare skin where a strap or print was: the surrounding skin, carried in (normalised blur of skin texels).
            sk = (skin & mp.cover & ~m).astype(np.float32)
            fill = np.zeros_like(rgb)
            for sigma in (4, 10, 24):
                w = blur(sk, sigma)
                est = np.stack([blur(rgb[..., c] * sk, sigma) for c in range(3)], axis=-1) / np.maximum(w, 1e-4)[..., None]
                fill = np.where((fill.sum(axis=-1) == 0)[..., None] & (w > .02)[..., None], est, fill)
            a = np.clip(blur(m_paint.astype(np.float32), 1.0) * 1.5, 0, 1)
            rgb[:] = rgb * (1 - a[..., None]) + fill * a[..., None]
            done |= m_paint
            log.setdefault('erased', {})[op.get('name', 'erase')] = int(m.sum())
            continue
        target = hex_rgb(op['color'])
        # Shading kept from the authored texture: a blurred luminance ratio (folds and occlusion, not prints).
        sigma = op.get('blur', 10)
        mf = m.astype(np.float32)
        lb = blur(lin_lum * mf, sigma) / np.maximum(blur(mf, sigma), 1e-3)
        lb = np.where(m, lb, np.median(lin_lum[m]))
        ref = np.median(lb[m])
        shade = np.clip(lb / max(ref, 1e-3), op.get('shadeMin', .55), op.get('shadeMax', 1.25))
        shade = 1 + (shade - 1) * op.get('shadeAmount', .8)
        detail = op.get('detail', 0)  # a little of the fabric's own grain
        if detail:
            hi = lin_lum - blur(lin_lum, 1.5)
            shade = shade + hi * detail
        new = target[None, None, :] * shade[..., None]
        if 'stripe' in op:  # a side stripe or trim: {"color", "where"}
            sm = mp.region(op['stripe']['where']) & m
            sm = sm | (dilate(sm, 4) & gut)
            new[sm] = hex_rgb(op['stripe']['color'])[None, :] * shade[sm][:, None]
        # Soft garment edge (one texel feather) where it meets skin; hard into the gutter.
        mpf = m_paint.astype(np.float32)
        edge = blur(mpf, op.get('feather', .8))
        a = np.clip(edge * 1.6 - .3, 0, 1)
        a = np.where(m_paint, np.maximum(a, .85), a * dilate(m_paint, 2))
        rgb[:] = rgb * (1 - a[..., None]) + np.clip(new, 0, 1) * a[..., None]
        if op.get('flattenNormal'):
            f = op['flattenNormal'] * a
            nrm[:] = nrm * (1 - f[..., None]) + np.array([.5, .5, 1.0], dtype=np.float32)[None, None, :] * f[..., None]
        done |= m_paint
        log.setdefault('painted', {})[op.get('name', op['color'])] = int(m.sum())
    color[..., :3] = rgb
    normal[..., :3] = nrm


def image_array(img, res):
    if img.size[0] != res:
        img.scale(res, res)
    a = np.empty(res * res * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(res, res, 4)


def write_debug(path, arr):
    import bpy
    h, w = arr.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :arr.shape[2] if arr.ndim == 3 else 1] = arr if arr.ndim == 3 else arr[..., None]
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img)


def dress(mesh, rig, slot, color_img, normal_img, spec, gender, debug=None):
    log = {}
    body = Body(mesh, rig)
    if spec.get('measureProfile'):
        prof = leg_profile(body)
        path = os.path.join(HERE, 'leg-profile.json')
        doc = json.load(open(path)) if os.path.exists(path) else {}
        doc[gender] = {**prof, 'source': spec['measureProfile']}
        json.dump(doc, open(path, 'w'), indent=1)
        log['profile'] = gender
    # Texture map from the authored rest pose (before any reshaping).
    attr, cover = rasterise(body, slot)
    mp = Map(body, attr, cover)
    if 'slimLegs' in spec:
        slim_legs(body, spec['slimLegs'], gender, log)
    if 'shoes' in spec:
        shoes(body, spec['shoes'], log)
    if 'flattenStuds' in spec:
        flatten_studs(body, spec['flattenStuds'], log)
    mesh.data.update()
    if spec.get('paint'):
        color = image_array(color_img, RES)
        normal = image_array(normal_img, RES)
        if debug:
            os.makedirs(debug, exist_ok=True)
            write_debug(os.path.join(debug, 'before.png'), color[..., :3])
            lab = np.zeros(cover.shape + (3,), dtype=np.float32)
            rng = np.random.default_rng(3)
            pal = rng.uniform(.15, 1, (len(CATS), 3)); pal[0] = 0
            lab[:] = pal[mp.cat]
            lab[mp.cover & ((np.abs((mp.leg_t * 10) % 1 - .5) < .06))] = 1
            write_debug(os.path.join(debug, 'parts.png'), lab)
        paint(color, normal, mp, spec['paint'], log)
        color_img.pixels.foreach_set(np.clip(color, 0, 1).ravel())
        normal_img.pixels.foreach_set(np.clip(normal, 0, 1).ravel())
        color_img.update(); normal_img.update()
        if debug:
            write_debug(os.path.join(debug, 'after.png'), color[..., :3])
    return log
