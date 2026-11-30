"""Path-traced ground truth of the arbor street trees (eo-props `arbor`, eo-app `--arbor`).

Draws the game's own tree geometry and leaf materials with Blender Cycles, a
physically based path tracer, under the sun and sky of the game's vegetation
cards, so its picture can be set beside the game's real-time one: if the
path-traced tree reads as a photo, the gap is in the real-time shading; if it
also reads as fake, the gap is in the tree asset itself.

Run headless with the pinned Blender (4.5.3 LTS), from the repository root, on
the folder `native/eo-props/examples/arbor_export.rs` wrote:

    cargo run --release -p eo-props --example arbor_export -- --out EXPORT
    Blender -b --factory-startup --python scripts/vegetation/arbor-groundtruth.py -- \
        --in EXPORT --out RENDERS [--trees london-plane-v0,brisbane-box-v0] \
        [--samples 512] [--threads 16] [--res 1920x1080] [--distance 8] \
        [--normals card|game] [--views crown,far:24] [--ablate spec,under,trans]

Inputs (all from the export; nothing else is read):

  * `<tree>.obj`: the near level of one variant (y up, metres; `v x y z r g b`
    with the linear vertex colour), parsed here (not Blender's importer, so the
    colours, UVs and normals arrive exactly as written).
  * the species' leaf maps (`-leaf-albedo` sRGB with the leaf mask in alpha,
    `-leaf-normal` OpenGL card-frame normal, `-leaf-orm` R lower-face share,
    G roughness, A thickness) and `bark-albedo.png`;
  * `materials.json`: the constants of the game's leaf pipeline
    (eo-render `props_leaf_pbr.wgsl`), its dielectric F0 (`look_light.wgsl`),
    the per-species optics the renderer feeds it (eo-render
    `props_lib2/arbor_models.rs`), the alpha test and the bark material.

The leaf, as a physically based material from those values:

  * diffuse albedo: the albedo map times the variant's leaf tint (its vertex
    colour over its green, as the shader reads it); seen from behind, times
    the lower-over-upper face ratio (or its inverse where the bake shows a
    turned-over leaf: orm R), as `pr_leaf_pbr` does;
  * specular: GGX at the game's F0 (0.04, IOR 1.5), roughness orm G on the
    front, the lower face's on the back (Principled BSDF, multiscatter GGX);
  * light through the leaf: a translucent (Lambertian transmission) lobe of
    transmittance upper-face albedo x LP_T_OVER_R x the species' transmission
    x exp(-max(thickness - blade, 0) / LP_T_MM), the same `t` as the shader;
    the shader's 30 % forward-scattered share is drawn diffuse here (the
    game counts light through one leaf only; the path tracer follows it
    through as many as it crosses);
  * the card-frame normal map in tangent space on the cards' own faces
    (`--normals card`, the default: physically right), or on the crown-bent
    vertex normals the game shades with (`--normals game`, the ablation);
  * the alpha test (the props' threshold) as a hard cutout. Nothing of the
    game's real-time stand-ins is drawn: no baked crown light (the vertex
    colour's tone), no baked leaf occlusion (normal map alpha), no Toksvig
    widening, no edge-on fade: the path tracer computes the light.

`--ablate` drops one lobe to show what it does: `spec` the specular lobe,
`under` the back face's other-face albedo, `trans` the light through.

The bark: the bark map times the vertex colour, roughness from the props'
bark material.

Light: a Nishita sky (Blender's physical single-scattering sky, sun disc off)
and a sun lamp of the Nishita sun's own colour and irradiance (measured here
by rendering the sun disc through a 2-degree camera: `calibrate`), 0.545
degrees wide, at the game's vegetation cards' sun (12.5 h, day 150, San
Francisco: altitude 72, azimuth 151 degrees from north; `--sun-elev`,
`--sun-az`), over a 2 km ground of albedo 0.13. The film is scaled by an
incident meter (`film_exposure` = pi / the horizontal illuminance's
luminance: an 18 % grey card lying flat in the sun reads 0.18), so the EXR's
values are reflectance-like and the PNG (AgX, the display transform) is a
camera's sunny-16 exposure.

Views: `crown` (the whole crown from `--distance` m, eye 1.6 m, looking up at
the crown's middle) and `far:<m>` (the same from farther, for the game's
pixel scale), each heading from the matching game card so the sun stands
where it does in the game frame (`HEADINGS`). Each view writes `<tree>-<view>.png`
(AgX, sRGB), `<tree>-<view>.exr` (scene linear, metered), `<tree>-<view>-leaves.png`
and `-wood.png` (the object index masks, alpha threshold 0.5) and `<tree>-<view>.json`
(camera, sun, sky, exposure, samples, time, Blender version).

Provenance: everything drawn comes from this repository (the export above,
itself from tracked files: the arbor generator, the leaf cards baked by
`bake-twig-cards.py`, CC0, and the vegetation atlas). The sky model is
Blender's own. No outside image or model is read; nothing is downloaded.
"""

import json
import math
import os
import sys
import time

import bpy
from mathutils import Vector

# the game cards' headings (eo-critic round2.shots.json `veg-plane-fidi`, `veg-box-soma`): the
# camera looks along the same compass heading, so the sun stands where it does in the game frame
HEADINGS = {"london-plane": 261.0, "brisbane-box": 225.4}
SUN_ANGLE_DEG = 0.545
GROUND_ALBEDO = 0.13
GROUND_HALF_M = 1000.0
EYE_M = 1.6
FOV_Y_DEG = 55.0  # the game cards' vertical field of view


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = {"in": None, "out": None, "trees": None, "samples": 512, "threads": 16, "res": "1920x1080", "distance": 8.0,
         "normals": "card", "views": "crown", "sun-elev": 72.0, "sun-az": 151.0, "noise": 0.004, "dust": 1.0, "ablate": ""}
    i = 0
    while i < len(argv):
        k = argv[i].lstrip("-")
        if k not in a:
            raise SystemExit(f"unknown argument {argv[i]}")
        a[k] = argv[i + 1]
        i += 2
    if not a["in"] or not a["out"]:
        raise SystemExit("--in EXPORT --out RENDERS")
    for k in ("samples", "threads"):
        a[k] = int(a[k])
    for k in ("distance", "sun-elev", "sun-az", "noise", "dust"):
        a[k] = float(a[k])
    a["res"] = tuple(int(v) for v in a["res"].split("x"))
    a["ablate"] = set(x for x in a["ablate"].split(",") if x)
    if not a["ablate"] <= {"spec", "under", "trans"}:
        raise SystemExit("--ablate takes spec, under, trans")
    return a


def sun_dir(elev_deg, az_deg):
    """Unit vector toward the sun, Blender frame (x east, y north, z up); azimuth clockwise from north."""
    e, z = math.radians(elev_deg), math.radians(az_deg)
    return Vector((math.cos(e) * math.sin(z), math.cos(e) * math.cos(z), math.sin(e)))


def reset_scene(a):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    c = s.cycles
    c.device = "CPU"
    s.render.threads_mode = "FIXED"
    s.render.threads = a["threads"]
    c.use_denoising = False
    c.use_adaptive_sampling = True
    c.adaptive_threshold = a["noise"]
    c.adaptive_min_samples = 64
    c.samples = a["samples"]
    c.max_bounces = 16
    c.diffuse_bounces = 8
    c.glossy_bounces = 4
    c.transmission_bounces = 8
    c.transparent_max_bounces = 160
    c.volume_bounces = 0
    c.caustics_reflective = True
    c.caustics_refractive = True
    c.sample_clamp_indirect = 0.0
    c.seed = 1729
    s.render.film_transparent = False
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "None"
    s.view_settings.exposure = 0.0
    s.view_settings.gamma = 1.0
    s.display_settings.display_device = "sRGB"
    s.sequencer_colorspace_settings.name = "sRGB"
    return s


def world_sky(s, a, disc):
    w = bpy.data.worlds.new("sky")
    s.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_disc = disc
    sky.sun_size = math.radians(SUN_ANGLE_DEG)
    sky.sun_intensity = 1.0
    sky.sun_elevation = math.radians(a["sun-elev"])
    # Nishita's sun stands at (cos e sin r, cos e cos r, sin e) in Blender 4.5 (checked by
    # `calibrate`: its camera on `sun_dir` must see the disc): r is the azimuth from +y, clockwise
    sky.sun_rotation = math.radians(a["sun-az"]) % (2 * math.pi)
    sky.altitude = 30.0
    sky.air_density = 1.0
    sky.dust_density = a["dust"]
    sky.ozone_density = 1.0
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.0
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return sky


def render_pixels(s, w, h, samples):
    """Render and read the linear result back (through a temporary EXR)."""
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = False
    s.render.image_settings.file_format = "OPEN_EXR"
    s.render.image_settings.color_depth = "32"
    tmp = os.path.join(bpy.app.tempdir or "/tmp", f"gt-cal-{os.getpid()}.exr")
    s.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    px = list(img.pixels)
    bpy.data.images.remove(img)
    os.remove(tmp)
    return px


def calibrate(a):
    """The Nishita sun's irradiance and colour (a 2-degree camera on the disc, disc on minus off) and the
    sky's horizontal irradiance (a white Lambertian plane seen from above, disc off)."""
    sd = sun_dir(a["sun-elev"], a["sun-az"])
    res = {}
    for disc in (True, False):
        s = reset_scene(a)
        world_sky(s, a, disc)
        cam = bpy.data.cameras.new("cal")
        cam.sensor_fit = "VERTICAL"
        cam.angle_y = math.radians(2.0)
        cam.clip_start = 0.01
        o = bpy.data.objects.new("cal", cam)
        s.collection.objects.link(o)
        s.camera = o
        o.location = (0, 0, 0)
        o.rotation_euler = sd.to_track_quat("-Z", "Y").to_euler()
        n = 128
        res[disc] = render_pixels(s, n, n, 16)
    n = 128
    pix_omega = (2.0 * math.tan(math.radians(1.0)) / n) ** 2
    e_sun = [0.0, 0.0, 0.0]
    cx = cy = wsum = 0.0
    for i in range(n * n):
        for k in range(3):
            d = res[True][i * 4 + k] - res[False][i * 4 + k]
            e_sun[k] += d * pix_omega
        y = 0.2126 * (res[True][i * 4] - res[False][i * 4]) + 0.7152 * (res[True][i * 4 + 1] - res[False][i * 4 + 1]) + 0.0722 * (res[True][i * 4 + 2] - res[False][i * 4 + 2])
        cx += (i % n) * y
        cy += (i // n) * y
        wsum += y
    if wsum <= 0:
        raise SystemExit("calibration: no sun disc where the sun should be (Nishita's rotation convention?)")
    off_px = math.hypot(cx / wsum - (n - 1) / 2, cy / wsum - (n - 1) / 2)
    if off_px > 6:
        raise SystemExit(f"calibration: the sun disc is {off_px:.1f} px off the camera's axis")
    # the sky's horizontal irradiance: a white Lambertian plane from above, disc off (radiance x pi)
    s = reset_scene(a)
    world_sky(s, a, False)
    bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0, 0, 0))
    plane = bpy.context.active_object
    m = bpy.data.materials.new("white")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    d = nt.nodes.new("ShaderNodeBsdfDiffuse")
    d.inputs["Color"].default_value = (1, 1, 1, 1)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(d.outputs["BSDF"], out.inputs["Surface"])
    plane.data.materials.append(m)
    cam = bpy.data.cameras.new("top")
    cam.type = "ORTHO"
    cam.ortho_scale = 0.5
    o = bpy.data.objects.new("top", cam)
    s.collection.objects.link(o)
    s.camera = o
    o.location = (0, 0, 1.0)
    o.rotation_euler = (0, 0, 0)
    s.cycles.max_bounces = 1
    px = render_pixels(s, 16, 16, 512)
    e_sky = [math.pi * sum(px[i * 4 + k] for i in range(256)) / 256 for k in range(3)]
    lum = lambda c: 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    sin_e = math.sin(math.radians(a["sun-elev"]))
    e_h = [e_sky[k] + e_sun[k] * sin_e for k in range(3)]
    cal = {
        "sun_irradiance_normal_rgb": e_sun,
        "sun_disc_offset_px": off_px,
        "sky_irradiance_horizontal_rgb": e_sky,
        "horizontal_irradiance_rgb": e_h,
        "sun_over_sky_horizontal": lum(e_sun) * sin_e / lum(e_sky),
        "film_exposure": math.pi / lum(e_h),
        "units": "Blender Nishita sky units (W/m^2 per unit strength); film_exposure makes an 18 % grey card lying flat in the sun read 0.18",
    }
    return cal


def parse_obj(path):
    """Positions, colours, UVs, normals and per-object faces of the exporter's OBJ."""
    v, c, vt, vn = [], [], [], []
    objects = {}
    cur = None
    with open(path) as f:
        for line in f:
            if line.startswith("v "):
                p = line.split()
                v.append((float(p[1]), float(p[2]), float(p[3])))
                c.append((float(p[4]), float(p[5]), float(p[6])) if len(p) >= 7 else (1.0, 1.0, 1.0))
            elif line.startswith("vt "):
                p = line.split()
                vt.append((float(p[1]), float(p[2])))
            elif line.startswith("vn "):
                p = line.split()
                vn.append((float(p[1]), float(p[2]), float(p[3])))
            elif line.startswith("o "):
                cur = line.split()[1]
                objects[cur] = []
            elif line.startswith("f "):
                objects[cur].append([tuple(int(x) - 1 for x in t.split("/")) for t in line.split()[1:]])
    return v, c, vt, vn, objects


def to_blender(p):
    # the game's y-up (x, y, z) to Blender's z-up: (x, -z, y), a rotation (winding kept)
    return (p[0], -p[2], p[1])


def build_mesh(name, v, c, vt, vn, faces, smooth, custom_normals):
    used = sorted({i[0] for f in faces for i in f})
    remap = {g: k for k, g in enumerate(used)}
    me = bpy.data.meshes.new(name)
    me.from_pydata([to_blender(v[g]) for g in used], [], [[remap[i[0]] for i in f] for f in faces])
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    col = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    for k, g in enumerate(used):
        col.data[k].color = (c[g][0], c[g][1], c[g][2], 1.0)
    loop_normals = []
    for poly, f in zip(me.polygons, faces):
        poly.use_smooth = smooth
        for j, idx in enumerate(f):
            uv.data[poly.loop_start + j].uv = vt[idx[1]]
            loop_normals.append(to_blender(vn[idx[2]]))
    if custom_normals:
        me.normals_split_custom_set(loop_normals)
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def img(path, colorspace):
    im = bpy.data.images.load(path, check_existing=True)
    im.colorspace_settings.name = colorspace
    im.alpha_mode = "CHANNEL_PACKED"
    return im


class G:
    """A little node-graph helper (nodes looked up by type, sockets by index or unique name)."""

    def __init__(self, nt):
        self.nt = nt
        self.y = 0

    def n(self, kind, **props):
        node = self.nt.nodes.new(kind)
        for k, val in props.items():
            setattr(node, k, val)
        node.location = (0, self.y)
        self.y -= 160
        return node

    def link(self, a, b):
        self.nt.links.new(a, b)

    def tex(self, image, interp="Linear", ext="EXTEND"):
        t = self.n("ShaderNodeTexImage")
        t.image = image
        t.interpolation = interp
        t.extension = ext
        return t

    def rgb(self, c):
        r = self.n("ShaderNodeRGB")
        r.outputs[0].default_value = (c[0], c[1], c[2], 1.0)
        return r.outputs[0]

    def vmath(self, op, a, b=None, scale=None):
        m = self.n("ShaderNodeVectorMath", operation=op)
        for sock, val in ((m.inputs[0], a), (m.inputs[1], b)):
            if val is None:
                continue
            if isinstance(val, (tuple, list)):
                sock.default_value = val
            else:
                self.link(val, sock)
        if scale is not None:
            if isinstance(scale, (int, float)):
                m.inputs["Scale"].default_value = scale
            else:
                self.link(scale, m.inputs["Scale"])
        return m.outputs["Vector"]

    def math(self, op, a, b=None):
        m = self.n("ShaderNodeMath", operation=op)
        for sock, val in ((m.inputs[0], a), (m.inputs[1], b)):
            if val is None:
                continue
            if isinstance(val, (int, float)):
                sock.default_value = val
            else:
                self.link(val, sock)
        return m.outputs[0]

    def lerp_v(self, a, b, f):
        return self.vmath("ADD", a, self.vmath("SCALE", self.vmath("SUBTRACT", b, a), scale=f))

    def lerp_f(self, a, b, f):
        return self.math("ADD", a, self.math("MULTIPLY", self.math("SUBTRACT", b, a), f))


def leaf_material(key, sp, tint, mats, ex, ablate=frozenset()):
    lp = mats["leaf_shader"]["constants"]
    fed = sp["fed_to_shader"]
    m = bpy.data.materials.new(f"leaf_{key}")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    g = G(nt)
    ta = g.tex(img(os.path.join(ex, sp["maps"]["albedo"]), "sRGB"))
    tn = g.tex(img(os.path.join(ex, sp["maps"]["normal"]), "Non-Color"))
    to = g.tex(img(os.path.join(ex, sp["maps"]["orm"]), "Non-Color"))
    sep = g.n("ShaderNodeSeparateColor")
    g.link(to.outputs["Color"], sep.inputs[0])
    under, rough_front = sep.outputs[0], sep.outputs[1]
    geo = g.n("ShaderNodeNewGeometry")
    back = geo.outputs["Backfacing"]
    ratio = fed["emissive_rgb_lower_over_upper"]
    inv = [1.0 / r for r in ratio]
    base = g.vmath("MULTIPLY", ta.outputs["Color"], g.rgb(tint))
    # seen from behind: the other face (props_leaf_pbr.wgsl `pr_leaf_pbr`)
    back_k = g.lerp_v(g.rgb(ratio), g.rgb(inv), under)
    albedo = base if "under" in ablate else g.lerp_v(base, g.vmath("MULTIPLY", base, back_k), back)
    upper = g.vmath("MULTIPLY", base, g.lerp_v(g.rgb((1, 1, 1)), g.rgb(inv), under))
    rough_back = g.lerp_f(fed["emissive_w_lower_roughness"], fed["params_x_upper_roughness"], under)
    rough = g.lerp_f(rough_front, rough_back, back)
    # transmittance: upper x LP_T_OVER_R x transmission x exp(-max(thick - blade, 0) / LP_T_MM)
    thick = g.math("MULTIPLY", to.outputs["Alpha"], lp["LP_THICK_FULL_MM"])
    excess = g.math("MAXIMUM", g.math("SUBTRACT", thick, fed["thin_absorption_mm"]), 0.0)
    absorb = g.math("EXPONENT", g.math("MULTIPLY", excess, -1.0 / lp["LP_T_MM"]))
    t_rgb = [lp["LP_T_OVER_R"][k] * fed["rough_flatten_transmission"] for k in range(3)]
    trans = g.vmath("SCALE", g.vmath("MULTIPLY", upper, g.rgb(t_rgb)), scale=absorb)
    nmap = g.n("ShaderNodeNormalMap", space="TANGENT", uv_map="UVMap")
    g.link(tn.outputs["Color"], nmap.inputs["Color"])
    f0 = mats["leaf_shader"]["dielectric_f0"]
    ior = (1 + math.sqrt(f0)) / (1 - math.sqrt(f0))
    p = g.n("ShaderNodeBsdfPrincipled")
    p.distribution = "MULTI_GGX"
    p.inputs["Metallic"].default_value = 0.0
    p.inputs["IOR"].default_value = ior
    p.inputs["Specular IOR Level"].default_value = 0.0 if "spec" in ablate else 0.5
    g.link(albedo, p.inputs["Base Color"])
    g.link(rough, p.inputs["Roughness"])
    g.link(nmap.outputs["Normal"], p.inputs["Normal"])
    tl = g.n("ShaderNodeBsdfTranslucent")
    if "trans" in ablate:
        tl.inputs["Color"].default_value = (0, 0, 0, 1)
    else:
        g.link(trans, tl.inputs["Color"])
    g.link(nmap.outputs["Normal"], tl.inputs["Normal"])
    add = g.n("ShaderNodeAddShader")
    g.link(p.outputs[0], add.inputs[0])
    g.link(tl.outputs[0], add.inputs[1])
    clear = g.n("ShaderNodeBsdfTransparent")
    cut = g.math("GREATER_THAN", ta.outputs["Alpha"], mats["alpha_test_props"] - 1e-4)
    mix = g.n("ShaderNodeMixShader")
    g.link(cut, mix.inputs[0])
    g.link(clear.outputs[0], mix.inputs[1])
    g.link(add.outputs[0], mix.inputs[2])
    out = g.n("ShaderNodeOutputMaterial")
    g.link(mix.outputs[0], out.inputs["Surface"])
    m.pass_index = 1
    return m


def bark_material(mats, ex):
    b = mats["bark"]
    m = bpy.data.materials.new("bark")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    g = G(nt)
    t = g.tex(img(os.path.join(ex, b["map"]), "sRGB"), ext="REPEAT")
    va = g.n("ShaderNodeVertexColor", layer_name="Col")
    base = g.vmath("MULTIPLY", t.outputs["Color"], va.outputs["Color"])
    p = g.n("ShaderNodeBsdfPrincipled")
    p.inputs["Roughness"].default_value = b["roughness"]
    p.inputs["Metallic"].default_value = b["metal"]
    p.inputs["IOR"].default_value = 1.5
    g.link(base, p.inputs["Base Color"])
    out = g.n("ShaderNodeOutputMaterial")
    g.link(p.outputs[0], out.inputs["Surface"])
    return m


def ground(s):
    bpy.ops.mesh.primitive_plane_add(size=2 * GROUND_HALF_M, location=(0, 0, 0))
    gp = bpy.context.active_object
    gp.name = "ground"
    m = bpy.data.materials.new("ground")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    d = nt.nodes.new("ShaderNodeBsdfDiffuse")
    d.inputs["Color"].default_value = (GROUND_ALBEDO, GROUND_ALBEDO, GROUND_ALBEDO, 1)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(d.outputs["BSDF"], out.inputs["Surface"])
    gp.data.materials.append(m)
    return gp


def sun_lamp(s, a, cal):
    e = cal["sun_irradiance_normal_rgb"]
    peak = max(e)
    l = bpy.data.lights.new("sun", "SUN")
    l.energy = peak
    l.color = (e[0] / peak, e[1] / peak, e[2] / peak)
    l.angle = math.radians(SUN_ANGLE_DEG)
    o = bpy.data.objects.new("sun", l)
    s.collection.objects.link(o)
    # a sun lamp shines down its -z: its +z toward the sun
    o.rotation_euler = sun_dir(a["sun-elev"], a["sun-az"]).to_track_quat("Z", "Y").to_euler()
    return o


def masks_compositor(s, out_dir, stem):
    s.use_nodes = True
    nt = s.node_tree
    nt.nodes.clear()
    rl = nt.nodes.new("CompositorNodeRLayers")
    comp = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(rl.outputs["Image"], comp.inputs["Image"])
    fo = nt.nodes.new("CompositorNodeOutputFile")
    fo.base_path = out_dir
    fo.format.file_format = "PNG"
    fo.format.color_mode = "BW"
    fo.format.color_depth = "8"
    fo.file_slots.clear()
    for idx, name in ((1, "leaves"), (2, "wood")):
        idm = nt.nodes.new("CompositorNodeIDMask")
        idm.index = idx
        idm.use_antialiasing = True
        nt.links.new(rl.outputs["IndexOB"], idm.inputs["ID value"])
        fo.file_slots.new(f"{stem}-{name}-")
        nt.links.new(idm.outputs["Alpha"], fo.inputs[-1])


def render_tree(a, mats, cal, tree):
    ex = a["in"]
    key = tree["species"]
    sp = mats["species"][key]
    stem = os.path.splitext(tree["obj"])[0]
    v, c, vt, vn, objects = parse_obj(os.path.join(ex, tree["obj"]))
    views = []
    for view in a["views"].split(","):
        dist = a["distance"] if view == "crown" else float(view.split(":")[1])
        views.append((view.replace(":", ""), dist))
    for view, dist in views:
        s = reset_scene(a)
        world_sky(s, a, False)
        sun_lamp(s, a, cal)
        ground(s)
        wood = build_mesh("wood", v, c, vt, vn, objects["wood"], True, True)
        wood.data.materials.append(bark_material(mats, ex))
        wood.pass_index = 2
        game = a["normals"] == "game"
        leaves = build_mesh("leaves", v, c, vt, vn, objects["leaves"], game, game)
        leaves.data.materials.append(leaf_material(key, sp, tree["leaf_tint_over_green"], mats, ex, a["ablate"]))
        leaves.pass_index = 1
        s.view_layers[0].use_pass_object_index = True
        s.cycles.film_exposure = cal["film_exposure"]
        # the crown's middle (leaf bounds, Blender frame)
        zs = [to_blender(v[i[0]])[2] for f in objects["leaves"] for i in f]
        z0, z1 = min(zs), max(zs)
        aim = Vector((0.0, 0.0, 0.5 * (z0 + z1)))
        h = math.radians(HEADINGS.get(key, 0.0))
        fwd = Vector((math.sin(h), math.cos(h), 0.0))
        cam_at = aim - fwd * dist
        cam_at.z = EYE_M
        cam = bpy.data.cameras.new("eye")
        cam.sensor_fit = "VERTICAL"
        cam.angle_y = math.radians(FOV_Y_DEG)
        cam.clip_start = 0.05
        cam.clip_end = 5000.0
        co = bpy.data.objects.new("eye", cam)
        s.collection.objects.link(co)
        s.camera = co
        co.location = cam_at
        co.rotation_euler = (aim - cam_at).to_track_quat("-Z", "Y").to_euler()
        pitch = math.degrees(math.atan2(aim.z - EYE_M, dist))
        s.render.resolution_x, s.render.resolution_y = a["res"]
        s.render.resolution_percentage = 100
        s.cycles.samples = a["samples"]
        s.cycles.use_adaptive_sampling = True
        name = f"{stem}-{view}" + ("-gamenormals" if game else "") + "".join(f"-no{x}" for x in sorted(a["ablate"]))
        masks_compositor(s, a["out"], name)
        t0 = time.time()
        bpy.ops.render.render(write_still=False)
        secs = time.time() - t0
        rr = bpy.data.images["Render Result"]
        st = s.render.image_settings
        st.file_format, st.color_mode, st.color_depth = "PNG", "RGB", "8"
        rr.save_render(os.path.join(a["out"], name + ".png"), scene=s)
        st.file_format, st.color_mode, st.color_depth, st.exr_codec = "OPEN_EXR", "RGB", "32", "ZIP"
        rr.save_render(os.path.join(a["out"], name + ".exr"), scene=s)
        for part in ("leaves", "wood"):
            src = os.path.join(a["out"], f"{name}-{part}-{s.frame_current:04d}.png")
            if os.path.exists(src):
                os.replace(src, os.path.join(a["out"], f"{name}-{part}.png"))
        meta = {
            "tree": tree, "view": view, "distance_m": dist, "eye_m": EYE_M, "heading_deg": HEADINGS.get(key, 0.0),
            "pitch_deg": pitch, "fov_y_deg": FOV_Y_DEG, "resolution": a["res"], "camera_at": list(cam_at), "aim": list(aim),
            "crown_z": [z0, z1], "leaf_normals": a["normals"], "ablate": sorted(a["ablate"]), "sun_elev_deg": a["sun-elev"], "sun_az_deg": a["sun-az"],
            "sun_angle_deg": SUN_ANGLE_DEG, "sky": {"model": "Nishita", "altitude_m": 30.0, "air": 1.0, "dust": a["dust"], "ozone": 1.0},
            "ground_albedo": GROUND_ALBEDO, "calibration": cal, "samples": a["samples"], "adaptive_threshold": a["noise"],
            "denoise": False, "view_transform": "AgX", "look": "None", "seconds": secs, "blender": bpy.app.version_string,
        }
        with open(os.path.join(a["out"], name + ".json"), "w") as f:
            json.dump(meta, f, indent=1)
        print(f"{name}: {secs:.0f} s", flush=True)


def main():
    a = parse_args()
    os.makedirs(a["out"], exist_ok=True)
    with open(os.path.join(a["in"], "materials.json")) as f:
        mats = json.load(f)
    cal_path = os.path.join(a["out"], "calibration.json")
    want = {"sun-elev": a["sun-elev"], "sun-az": a["sun-az"], "dust": a["dust"]}
    cal = None
    if os.path.exists(cal_path):
        with open(cal_path) as f:
            old = json.load(f)
        if old.get("for") == want:
            cal = old
    if cal is None:
        cal = calibrate(a)
        cal["for"] = want
        with open(cal_path, "w") as f:
            json.dump(cal, f, indent=1)
    print("calibration", json.dumps(cal), flush=True)
    names = a["trees"].split(",") if a["trees"] else None
    for tree in mats["trees"]:
        stem = os.path.splitext(tree["obj"])[0]
        if names is None or stem in names:
            render_tree(a, mats, cal, tree)


main()
