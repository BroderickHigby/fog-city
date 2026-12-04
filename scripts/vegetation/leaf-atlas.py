"""The grown trees' leaf atlas (`--arbor3`): leaf-gen's maps of one species' variants at the
game's size, one atlas per map, and a provenance file beside them.

    <Blender 4.5.3>/Contents/Resources/4.5/python/bin/python3.11 -I scripts/vegetation/leaf-atlas.py \\
        [--species london-plane] [--variants 4] [--tile 512] [--out public/assets/vegetation/arbor/leaves]

It loads `leaf-gen.py` beside it unchanged and draws each variant exactly as `leaf-gen.py --size
<2 tile> --variants <n>` does (the same seeds, so the same leaves), then box-filters each map to
the tile. The tiles sit in rows of two, variant 0 top left; within a tile x runs across the blade
and y from the tip (row 0) toward the stalk, as leaf-gen draws them.

Maps (`<species>-leaves-*.png`):

  * `albedo`        sRGB upper face, alpha = blade coverage (the game's alpha test at 0.5);
  * `albedo-lower`  sRGB lower face, the same alpha (the upper face where the species has one
                    face only);
  * `normal`        linear upper-face normal, OpenGL tangent frame (x across, y toward the tip);
  * `trans`         sRGB diffuse transmission colour;
  * `rough`         linear: R the upper face's GGX roughness, G the lower face's, B 0.

The provenance gives each variant's leaf class, its scale (mm a texel at leaf-gen's size, and
the tile's side in metres) and, measured on its alpha: the stalk's foot, the blade's base (where
the drawn stalk meets the blade, so a renderer can cut the painted stalk off and draw its own
from the foot of a bud) and the blade's width as a share of the tile. Every file's SHA-256 is
recorded with the generator's and this script's.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import platform

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))


def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def load_leaf_gen():
    spec = importlib.util.spec_from_file_location("leaf_gen", os.path.join(HERE, "leaf-gen.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def measure(alpha):
    """The stalk's foot, the blade's base and the blade's width on a leaf's alpha (row 0 = tip),
    as shares of its side: (foot x, foot y), (base x, base y), width."""
    n = alpha.shape[0]
    op = alpha > 0.5
    rows = np.nonzero(op.any(axis=1))[0]
    foot_row = int(rows.max())
    foot_x = float(np.nonzero(op[max(foot_row - 2, 0)])[0].mean())
    widths = op.sum(axis=1)
    # the blade's base: below the last row wider than a sixth of the leaf, a little toward the stalk
    base_row = min(int(np.nonzero(widths > n / 6)[0].max()) + 12, foot_row - 2)
    xs = np.nonzero(op[min(base_row + 10, foot_row - 2)])[0]
    runs = np.split(xs, np.nonzero(np.diff(xs) > 1)[0] + 1) if len(xs) else [np.array([foot_x])]
    base_x = float(min((r.mean() for r in runs), key=lambda c: abs(c - foot_x)))
    return (foot_x / n, foot_row / n), (base_x / n, base_row / n), float(widths.max()) / n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--species", default="london-plane")
    ap.add_argument("--variants", type=int, default=4)
    ap.add_argument("--tile", type=int, default=512)
    ap.add_argument("--out", default=os.path.join(REPO, "public/assets/vegetation/arbor/leaves"))
    args = ap.parse_args()
    lg = load_leaf_gen()
    sp = next(s for s in lg.SPECIES if s["key"] == args.species)
    n, tile = args.variants, args.tile
    size = 2 * tile
    cols, rows = 2, (n + 1) // 2
    maps = {
        "albedo": np.zeros((rows * tile, cols * tile, 4)),
        "albedo-lower": np.zeros((rows * tile, cols * tile, 4)),
        "normal": np.zeros((rows * tile, cols * tile, 3)),
        "trans": np.zeros((rows * tile, cols * tile, 3)),
        "rough": np.zeros((rows * tile, cols * tile, 3)),
    }
    maps["normal"][..., 2] = 1.0
    classes = lg.variant_classes(sp, n)
    variants = []
    for vi in range(n):
        var = lg.variant_params(lg.variant_seed(sp["key"], vi), sp, classes[vi], vi)
        leaf = lg.make_leaf(sp, size, var, False)
        down = lambda a: lg.box_down(a, 2)  # noqa: E731
        y0, x0 = (vi // cols) * tile, (vi % cols) * tile
        at = (slice(y0, y0 + tile), slice(x0, x0 + tile))
        alpha = down(leaf["alpha"])
        maps["albedo"][at] = np.dstack([lg.srgb(down(leaf["albedo"])), alpha])
        lower = leaf["lower"]
        maps["albedo-lower"][at] = np.dstack([lg.srgb(down((lower or leaf)["albedo"])), alpha])
        nm = down(leaf["normal"])
        nm = nm / np.maximum(np.linalg.norm(nm, axis=-1, keepdims=True), 1e-6)
        maps["normal"][at] = nm * 0.5 + 0.5
        maps["trans"][at] = lg.srgb(down(leaf["trans"]))
        maps["rough"][at] = np.dstack([down(leaf["rough"]), down((lower or leaf)["rough"]), np.zeros((tile, tile))])
        foot, base, width = measure(leaf["alpha"])
        variants.append({
            "variant": vi,
            "class": leaf["cls"],
            "tile": [vi % cols, vi // cols],
            "mmPerTexelAtGenSize": round(float(leaf["px_mm"]), 5),
            "tileMetres": round(float(leaf["px_mm"]) * size / 1000.0, 5),
            "stalkFoot": [round(foot[0], 5), round(foot[1], 5)],
            "bladeBase": [round(base[0], 5), round(base[1], 5)],
            "bladeWidth": round(width, 5),
            "lowerSharesUpper": lower is None,
        })
        print(f"{sp['key']} v{vi} {leaf['cls']}: foot {foot}, blade base {base}, width {width:.3f}", flush=True)
    os.makedirs(args.out, exist_ok=True)
    files = []
    for name, img in maps.items():
        path = os.path.join(args.out, f"{sp['key']}-leaves-{name}.png")
        lg.write_png(path, img)
        files.append({"path": os.path.relpath(path, REPO), "sha256": sha(path), "bytes": os.path.getsize(path)})
    prov = {
        "version": "arbor-leaves-v1",
        "generator": "scripts/vegetation/leaf-gen.py",
        "generatorSha256": sha(os.path.join(HERE, "leaf-gen.py")),
        "generatorVersion": lg.VERSION,
        "seed": lg.SEED,
        "packer": "scripts/vegetation/leaf-atlas.py",
        "packerSha256": sha(os.path.abspath(__file__)),
        "args": {"species": sp["key"], "variants": n, "tile": tile, "genSize": size, "cupInGeometry": False},
        "python": platform.python_version(),
        "numpy": np.__version__,
        "licence": "CC0-1.0 (procedural; made by the generator above from botanical descriptors, no outside image or model)",
        "species": {"key": sp["key"], "latin": sp["latin"], "lengthMm": sp["L_mm"]},
        "layout": {"tile": tile, "cols": cols, "rows": rows, "uv": "x across the blade, y from the tip (row 0) toward the stalk; tiles in rows of two, variant 0 top left"},
        "channels": {
            "albedo": "sRGB upper face, alpha = coverage (test at 0.5)",
            "albedo-lower": "sRGB lower face, the same alpha",
            "normal": "linear, OpenGL tangent frame (x across, y toward the tip)",
            "trans": "sRGB diffuse transmission",
            "rough": "linear: R upper-face roughness, G lower-face roughness, B 0",
        },
        "variants": variants,
        "files": files,
    }
    path = os.path.join(args.out, f"{sp['key']}-leaves.provenance.json")
    with open(path, "w") as f:
        json.dump(prov, f, indent=1)
        f.write("\n")
    print("wrote", path)


if __name__ == "__main__":
    main()
