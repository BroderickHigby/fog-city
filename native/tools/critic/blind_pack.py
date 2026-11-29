#!/usr/bin/env python3
"""Blind packets for the critic panel, and the lock on their forms.

  blind_pack.py pack --round ID [--critics 5] [--photo CARD=PHOTO_ID] [--sentinel-card CARD]
  blind_pack.py check DIR            # audit one packet folder for anything that gives a label away
  blind_pack.py lock --round ID      # validate every filled form and lock its SHA-256 in locks.json

Each critic gets its own folder `EO_CRITIC_DIR/blind/<random>/` (no round id
in the path) holding only `brief.md`, `form.json` and `images/<uuid>.jpg`:
per card a set of three images (the reference photo, the before and the after
capture) in random order labelled X, Y, Z, each with a square crop at the
packet's own scale round its densest vegetation. Every image is decoded,
cropped to one aspect, resized to 1568 px on the long edge and re-encoded at
one JPEG quality with no metadata. The label key stays in the round folder
(`blind-key.json`), never in a packet; no contact sheet, metrics or history
go in. One extra set swaps in the sentinel (a known-bad capture) for the
before. Forms are locked by SHA-256 in `<round>/locks.json` before anything
is revealed (aggregate.py refuses a form that changed).
"""

import argparse
import os
import random
import shutil
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


import common  # noqa: E402
from PIL import Image  # noqa: E402
import imaging as im  # noqa: E402

LONG_EDGE = 1568
JPEG_QUALITY = 88
CROP = 512
LABELS = ["X", "Y", "Z"]

GATE_ITEMS = [
    ("street_road", "Street and road realism: lanes, kerbs, markings, drainage, correct scale, no planar or ribbon look"),
    ("architecture_materials", "Architecture and materials: facade variety, construction depth, fine detail, plausible materials and weathering"),
    ("lighting_atmosphere", "Lighting and atmosphere: sun and sky balance, local shadows, exposure"),
    ("water_weather", "Water and weather (null when the scene has none)"),
    ("character_grounding", "Character grounding: feet, contact, shadows (null when no person is visible)"),
    ("npc_traffic", "People and traffic life (null when none is visible)"),
    ("composition_place", "Composition and place identity: reads as this part of the city at human scale"),
    ("technical_integrity", "Technical integrity: no z-fighting, popping, seams, intersections, aliasing, broken shadows"),
]
VEG_ITEMS = [
    ("crown_form", "Crown form: silhouette, branching, density and size right for the species and setting"),
    ("leaf_colour_sun", "Sunlit leaf colour: hue, saturation and brightness of leaves in sun"),
    ("leaf_colour_shade", "Shaded leaf colour: hue, saturation and brightness of leaves in shade and inside the crown"),
    ("leaf_material", "Leaf material: translucency, sheen, leaf-scale detail, no flat cards or plastic look"),
    ("canopy_gaps", "Canopy gaps: sky and light through the crown, clumping, no solid blob or uniform noise"),
    ("trunk_ground_contact", "Trunk and ground contact: bark, flare, basin, roots, contact shadow"),
    ("understorey", "Understorey and ground plants: shrubs, weeds, lawn, leaf litter where real streets have them"),
    ("stability", "Stability (in a still: aliasing, sparkle, noisy or crawling leaf edges)"),
]
ITEMS = GATE_ITEMS + VEG_ITEMS
NULLABLE = {"water_weather", "character_grounding", "npc_traffic"}
REGIONS = [f"r{r}c{c}" for r in (1, 2, 3) for c in (1, 2, 3)]

PERSONAS = [
    ("vegetation-artist", "a senior vegetation artist who builds trees, shrubs and ground cover for open-world productions"),
    ("lighting-lead", "a lighting and colour lead who judges sun, sky, shade and exposure"),
    ("photographer", "a street photographer and colourist who knows how cameras record San Francisco daylight"),
    ("technical-artist", "a technical artist who hunts image artefacts: aliasing, popping, seams, broken shadows"),
    ("urban-forester", "a San Francisco urban forester who knows the city's street and park trees by species"),
]

# words a packet must never contain (they would name a role, the program or the round)
FORBIDDEN_WORDS = ["before", "after", "sentinel", "render", "capture", "game", "eo-app", "earth online", "photo.jpg", "screenshot", "baseline"]


def _fresh(img):
    """A copy with no metadata at all (no EXIF, ICC profile, comments or DPI)."""
    out = Image.new("RGB", img.size)
    out.paste(img.convert("RGB"))
    return out


def center_crop_to_aspect(img, aspect):
    w, h = img.size
    if abs(w / float(h) - aspect) < 1e-3:
        return img, (0, 0, w, h)
    if w / float(h) > aspect:
        nw = int(round(h * aspect))
        x0 = (w - nw) // 2
        box = (x0, 0, x0 + nw, h)
    else:
        nh = int(round(w / aspect))
        y0 = (h - nh) // 2
        box = (0, y0, w, y0 + nh)
    return img.crop(box), box


def resize_long(img, long_edge=LONG_EDGE):
    w, h = img.size
    s = long_edge / float(max(w, h))
    return img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)


def save_jpeg(img, path, quality=JPEG_QUALITY):
    _fresh(img).save(path, "JPEG", quality=quality, subsampling=2, optimize=False, progressive=False)


def densest_veg_window(img, side=CROP):
    """The top-left corner of the `side` square holding the most vegetation (automatic mask at 1/8 scale)."""
    w, h = img.size
    side = min(side, w, h)
    k = 8
    fr = im.frame_from_image(img, max(1, max(w, h) // k))
    veg = im.auto_masks(fr)["veg"]
    fw, fh = fr.w, fr.h
    sx, sy = w / float(fw), h / float(fh)
    win_w, win_h = max(1, int(side / sx)), max(1, int(side / sy))
    # summed-area table
    sat = [[0] * (fw + 1) for _ in range(fh + 1)]
    for y in range(fh):
        row = 0
        for x in range(fw):
            row += veg[y * fw + x]
            sat[y + 1][x + 1] = sat[y][x + 1] + row
    best, bx, by = -1, 0, 0
    for y in range(0, max(1, fh - win_h + 1)):
        for x in range(0, max(1, fw - win_w + 1)):
            y2, x2 = min(fh, y + win_h), min(fw, x + win_w)
            s = sat[y2][x2] - sat[y][x2] - sat[y2][x] + sat[y][x]
            if s > best:
                best, bx, by = s, x, y
    x0 = min(max(0, int(bx * sx)), w - side)
    y0 = min(max(0, int(by * sy)), h - side)
    return (x0, y0, x0 + side, y0 + side), best / float(win_w * win_h)


def prepare(src_path, aspect, out_dir, quality, long_edge):
    """The packet's image and its crop from one source: (image name, crop name, record for the key)."""
    img = im.open_image(src_path)
    img, box = center_crop_to_aspect(img, aspect)
    img = resize_long(img, long_edge)
    name = uuid.uuid4().hex + ".jpg"
    save_jpeg(img, os.path.join(out_dir, name), quality)
    cbox, density = densest_veg_window(img)
    cname = uuid.uuid4().hex + ".jpg"
    save_jpeg(img.crop(cbox), os.path.join(out_dir, cname), quality)
    return name, cname, {"source": src_path, "source_sha256": common.sha256_file(src_path), "aspect_crop_box": list(box), "size": list(img.size),
                         "crop_box": list(cbox), "crop_veg_density": round(density, 3)}


def photo_rank(p):
    """The set's photo: a scene near the card's place in landscape first, then species photos, then leaf close-ups."""
    kind = {"scene": 0, "species": 1, "leaf": 2}.get(p.get("kind"), 3)
    w, h = p.get("file_size") or [p.get("width") or 1, p.get("height") or 1]
    portrait = 1 if h > w else 0
    return (kind, portrait, p.get("distance_m") if p.get("distance_m") is not None else 1e9, p["id"])


def brief_text(persona, n_sets):
    rub = "\n".join(f"- `{k}`: {d}" for k, d in ITEMS)
    return f"""# Image review

You review as {persona}.

This folder holds {n_sets} sets of three images labelled X, Y and Z, each
set with a one-line description of the kind of place in San Francisco it
shows, and a square detail crop of each image at the same scale. In every
set exactly one image is a real photograph and the others are not. All
images were cropped, resized and re-encoded the same way.

For every set, fill in `form.json` in this folder:

1. `photo_pick`: the label you believe is the real photograph, and
   `photo_confidence` from 0.34 (a guess) to 1.0 (certain).
2. `scores`: every image, every item, an integer 0 to 5: 0 absent or broken,
   1 placeholder, 2 prototype, 3 credible independent production,
   4 high-end production, 5 indistinguishable from a real photograph.
   Score the image you picked as the photograph too. `null` only where the
   item says so.
3. `earned`: for any score of 4 or 5, name the visible feature that earns it,
   under the image label, then the item: `{{"X": {{"crown_form": "..."}}}}`.
4. `defects`: every defect you can see, one entry each: the image label, the
   region of a 3 x 3 grid (`r1c1` top left to `r3c3` bottom right), an item
   from the list below (or `other`) as `tag`, and the visible evidence.
   Be harsh and specific; a vague defect is not evidence.

Rubric items:

{rub}

Use only the files in this folder. Do not search elsewhere for these
images, their source or any earlier review. Write nothing else in the
folder.
"""


def empty_scores():
    return {lab: {k: None for k, _ in ITEMS} for lab in LABELS}


def cmd_pack(a):
    rd = common.round_dir(a.round, create=False)
    man = common.load_json(os.path.join(rd, "round.json"))
    ref = common.photoref_dir()
    lib = common.load_json(os.path.join(ref, "manifest.json")) if os.path.exists(os.path.join(ref, "manifest.json")) else {"photos": []}
    chosen = dict(s.split("=", 1) for s in (a.photo or []))
    sets = []
    for card, sides in sorted(man["captures"].items()):
        b, f = sides.get("before"), sides.get("after")
        if not (b and f and b.get("valid") and f.get("valid")):
            print(f"skip {card}: no valid before and after")
            continue
        photos = [p for p in lib.get("photos", []) if p.get("card") == card and p.get("approved") is True and p.get("file")]
        if card in chosen:
            photos = [p for p in photos if p["id"] == chosen[card]]
        photos.sort(key=photo_rank)
        if not photos:
            print(f"skip {card}: no approved reference photo")
            continue
        sets.append({"card": card, "photo": photos[0], "before": b, "after": f, "sentinel": sides.get("sentinel")})
    if not sets:
        raise common.Refused("nothing to pack: no card has valid before and after captures and an approved photo")
    sent_card = a.sentinel_card or next((s["card"] for s in sets if s["sentinel"] and s["sentinel"].get("valid")), None)
    rng = random.SystemRandom()
    blind_root = os.path.join(common.critic_dir(), "blind")
    key = {"round": a.round, "made": common.now_iso(), "quality": a.quality, "long_edge": a.long_edge, "critics": {}}
    personas = PERSONAS[: a.critics] if a.critics <= len(PERSONAS) else PERSONAS + [(f"critic-{i}", "an experienced image reviewer") for i in range(len(PERSONAS), a.critics)]
    for pid, persona in personas:
        folder = os.path.join(blind_root, uuid.uuid4().hex)
        imgs = os.path.join(folder, "images")
        os.makedirs(imgs)
        units = []
        for s in sets:
            units.append((s, {"photo": s["photo"], "before": s["before"], "after": s["after"]}))
            if s["card"] == sent_card and s["sentinel"] and s["sentinel"].get("valid"):
                units.append((s, {"photo": s["photo"], "sentinel": s["sentinel"], "after": s["after"]}))
        rng.shuffle(units)
        form_sets, key_sets = [], []
        for s, roles in units:
            card = man["cards"][s["card"]]
            cap = s["after"]
            w, h = (man["sides"].get("after") or {}).get("size") or [16, 9]
            aspect = w / float(h)
            labels = LABELS[:]
            rng.shuffle(labels)
            set_id = uuid.uuid4().hex
            images, crops, keyrow = {}, {}, {}
            for lab, (role, item) in zip(labels, roles.items()):
                src = os.path.join(ref, item["file"]) if role == "photo" else os.path.join(rd, item["png"])
                if role != "photo" and common.sha256_file(src) != item["sha256"]:
                    raise common.Refused(f"{src}: digest differs from round.json")
                n, c, rec = prepare(src, aspect, imgs, a.quality, a.long_edge)
                images[lab], crops[lab] = "images/" + n, "images/" + c
                keyrow[lab] = {"role": role, **({"photo_id": item["id"]} if role == "photo" else {"side": role, "capture_sha256": item["sha256"]}), **rec}
            form_sets.append({"set": set_id, "description": card.get("_brief", ""), "images": dict(sorted(images.items())), "crops": dict(sorted(crops.items())),
                              "photo_pick": None, "photo_confidence": None, "scores": empty_scores(), "earned": {}, "defects": []})
            key_sets.append({"set": set_id, "card": s["card"], "labels": keyrow, "sentinel_set": "sentinel" in roles, "capture_size": [w, h]})
        cid = os.path.basename(folder)
        with open(os.path.join(folder, "brief.md"), "w") as f:
            f.write(brief_text(persona, len(form_sets)))
        common.save_json(os.path.join(folder, "form.json"), {"form_version": 1, "critic": cid, "sets": form_sets})
        key["critics"][cid] = {"folder": folder, "persona_id": pid, "persona": persona, "sets": key_sets}
        problems = audit(folder)
        if problems:
            raise common.Refused(f"packet {folder} gives labels away: {problems}")
        print(f"{pid}: {folder} ({len(form_sets)} sets)")
    common.save_json(os.path.join(rd, "blind-key.json"), key)
    common.save_json(os.path.join(rd, "blind.json"), {"round": a.round, "made": key["made"],
                                                      "critics": {cid: {"folder": c["folder"], "persona_id": c["persona_id"]} for cid, c in key["critics"].items()}})
    print(f"key in {os.path.join(rd, 'blind-key.json')} (never give it to a critic)")
    return 0


def audit(folder):
    """What in a packet folder could give a label or a source away (empty: clean)."""
    problems = []
    allowed_top = {"brief.md", "form.json", "images"}
    for n in os.listdir(folder):
        if n not in allowed_top:
            problems.append(f"unexpected file {n}")
    imgs = os.path.join(folder, "images")
    qtables, sizes = set(), set()
    for n in sorted(os.listdir(imgs)) if os.path.isdir(imgs) else []:
        base, ext = os.path.splitext(n)
        if ext != ".jpg" or len(base) != 32 or any(ch not in "0123456789abcdef" for ch in base):
            problems.append(f"image name {n} is not a UUID")
            continue
        with Image.open(os.path.join(imgs, n)) as j:
            if j.format != "JPEG":
                problems.append(f"{n} is not a JPEG")
            leak = [k for k in j.info if k in ("exif", "icc_profile", "comment", "photoshop", "xmp", "XML:com.adobe.xmp")]
            if leak or len(j.getexif()):
                problems.append(f"{n} carries metadata {leak or 'exif'}")
            qtables.add(repr(sorted((k, tuple(v)) for k, v in j.quantization.items())))
            if max(j.size) != CROP:
                sizes.add(max(j.size))
    if len(qtables) > 1:
        problems.append(f"images use {len(qtables)} JPEG quantisation tables (one quality for all)")
    if len(sizes) > 1:
        problems.append(f"images have {len(sizes)} different long edges {sorted(sizes)}")
    for n in ("brief.md", "form.json"):
        p = os.path.join(folder, n)
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                text = f.read().lower()
            for w in FORBIDDEN_WORDS:
                if w in text:
                    problems.append(f"{n} contains {w!r}")
            if os.sep + "rounds" + os.sep in text or "eo-critic" in text or "eo-photoref" in text:
                problems.append(f"{n} contains a path to the round or library")
    return problems



def earned_for(earned, lab):
    """A form's `earned` reasons for image `lab`: {"X": {item: why}}, or flat {"X.item": why} as some critics write it."""
    earned = earned or {}
    out = dict(earned.get(lab) or {}) if isinstance(earned.get(lab), dict) else {}
    for k, v in earned.items():
        if isinstance(k, str) and k.startswith(lab + ".") and k[len(lab) + 1:] not in out:
            out[k[len(lab) + 1:]] = v
    return out

def validate_form(form, key_c):
    """Problems with one filled form (empty: complete)."""
    problems = []
    sets = {s["set"]: s for s in form.get("sets", [])}
    for ks in key_c["sets"]:
        s = sets.get(ks["set"])
        if s is None:
            problems.append(f"set {ks['set'][:8]} missing")
            continue
        if s.get("photo_pick") not in LABELS:
            problems.append(f"set {ks['set'][:8]}: photo_pick")
        c = s.get("photo_confidence")
        if not isinstance(c, (int, float)) or not 0.0 <= c <= 1.0:
            problems.append(f"set {ks['set'][:8]}: photo_confidence")
        for lab in LABELS:
            for k, _ in ITEMS:
                v = (s.get("scores") or {}).get(lab, {}).get(k)
                if v is None and k in NULLABLE:
                    continue
                if not isinstance(v, int) or isinstance(v, bool) or not 0 <= v <= 5:
                    problems.append(f"set {ks['set'][:8]} {lab}.{k}: {v!r} is not an integer 0-5")
                elif v >= 4 and not str(earned_for(s.get("earned"), lab).get(k) or "").strip():
                    problems.append(f"set {ks['set'][:8]} {lab}.{k} = {v} names no feature that earns it")
        for d in s.get("defects") or []:
            if d.get("image") not in LABELS or d.get("region") not in REGIONS or not str(d.get("evidence") or "").strip():
                problems.append(f"set {ks['set'][:8]}: a defect without image, region or evidence: {d}")
    return problems


def cmd_lock(a):
    """Lock every complete form by SHA-256. Append-only: a locked form is never relocked or changed, and a form
    completed later is added with its own time, marked when the round was aggregated before it."""
    rd = common.round_dir(a.round, create=False)
    key = common.load_json(os.path.join(rd, "blind-key.json"))
    lp = os.path.join(rd, "locks.json")
    locks = common.load_json(lp) if os.path.exists(lp) else {"round": a.round, "locked": common.now_iso(), "forms": {}}
    aggregated = os.path.exists(os.path.join(rd, "aggregate.json"))
    bad, added = {}, []
    os.makedirs(os.path.join(rd, "forms"), exist_ok=True)
    for cid, c in key["critics"].items():
        if cid in locks["forms"]:
            continue
        fp = os.path.join(c["folder"], "form.json")
        form = common.load_json(fp)
        problems = validate_form(form, c)
        if problems:
            bad[cid] = problems
            continue
        dst = os.path.join(rd, "forms", cid + ".json")
        shutil.copyfile(fp, dst)
        entry = {"packet_form": fp, "copy": os.path.relpath(dst, rd), "sha256": common.sha256_file(dst), "locked": common.now_iso()}
        if aggregated:
            entry["after_an_aggregate"] = a.note or "locked after the round was aggregated from the forms locked earlier"
        locks["forms"][cid] = entry
        added.append(cid)
    locks["incomplete"] = bad
    common.save_json(lp, locks)
    for cid, p in bad.items():
        print(f"{cid}: NOT locked ({len(p)} problems): {p[:4]}")
    print(f"locked {len(added)} more forms, {len(locks['forms'])} in all, in {lp}")
    return 0 if not bad else 1


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pack")
    p.add_argument("--round", required=True)
    p.add_argument("--critics", type=int, default=5)
    p.add_argument("--photo", action="append", help="CARD=PHOTO_ID: the reference photo to use for a card")
    p.add_argument("--sentinel-card")
    p.add_argument("--quality", type=int, default=JPEG_QUALITY)
    p.add_argument("--long-edge", type=int, default=LONG_EDGE)
    p.set_defaults(fn=cmd_pack)
    p = sub.add_parser("check")
    p.add_argument("folder")
    p.set_defaults(fn=lambda a: (print("\n".join(audit(a.folder)) or "clean"), 0)[1])
    p = sub.add_parser("lock")
    p.add_argument("--round", required=True)
    p.add_argument("--note", help="recorded on forms locked after the round was aggregated (how they were checked)")
    p.set_defaults(fn=cmd_lock)
    a = ap.parse_args(argv)
    try:
        return a.fn(a)
    except common.Refused as e:
        common.die(str(e))


if __name__ == "__main__":
    sys.exit(main())
