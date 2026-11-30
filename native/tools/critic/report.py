#!/usr/bin/env python3
"""A round's report: `<round>/report.md` and `<round>/report.html`.

  report.py --round ID [--not-run "TEXT" ...] [--top-defects 8]

Per card the photo, the before and the after with the photo's attribution;
the metrics against the target bands; the per-pass timing table from the
round's bench runs; the panel's numbers (after the reveal); the top defects
with crops; the commits and switches; what was not run; and the line
"Visual gate verdict: REJECT (unchanged)". The report is for the owner: it
lives in the round folder, outside every repository, and is never committed.
"""

import argparse
import html
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


import common  # noqa: E402
from PIL import Image  # noqa: E402
import imaging as im  # noqa: E402

VERDICT = "Visual gate verdict: REJECT (unchanged)"
THUMB = 640
KEY_METRICS = [
    ("veg", "ratios.b_g", "veg b/g"), ("veg", "ratios.r_g", "veg r/g"), ("veg", "saturation.of_mean", "veg saturation"),
    ("veg_sun", "saturation.of_mean", "sunlit veg saturation"), ("veg_shade", "ratios.b_g", "shaded veg b/g"),
    ("veg", "oklab.of_mean.C", "veg Oklab C"), ("veg", "oklab.of_mean.h_deg", "veg Oklab h"),
    ("veg_shade", "over_sky.value", "shaded veg / sky"), ("veg_sun", "over_sky.value", "sunlit veg / sky"),
    ("veg", "crown.sky_gap_fraction", "crown sky gaps"),
]


def thumb(src, dst_dir, name, box=None, edge=THUMB):
    os.makedirs(dst_dir, exist_ok=True)
    img = im.open_image(src)
    if box:
        img = img.crop(tuple(box))
    w, h = img.size
    s = edge / float(max(w, h))
    if s < 1:
        img = img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    out = os.path.join(dst_dir, name)
    img.convert("RGB").save(out, "JPEG", quality=85)
    return out


def region_box(aspect_box, size, region):
    """The source pixels of a 3 x 3 cell (`r2c3`) of a packet image cut from `aspect_box`."""
    x0, y0, x1, y1 = aspect_box
    r, c = int(region[1]) - 1, int(region[3]) - 1
    w, h = (x1 - x0) / 3.0, (y1 - y0) / 3.0
    return [int(x0 + c * w), int(y0 + r * h), int(x0 + (c + 1) * w), int(y0 + (r + 1) * h)]


def fmt(v, nd=3):
    if v is None:
        return "–"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, float):
        return f"{v:.{nd}f}"
    return str(v)


def bench_rows(rd):
    """[(side, file, segment, metric, median)] from the round's bench JSON files."""
    out = []
    bdir = os.path.join(rd, "bench")
    if not os.path.isdir(bdir):
        return out
    for side in sorted(os.listdir(bdir)):
        for f in sorted(os.listdir(os.path.join(bdir, side))):
            if not f.endswith(".json"):
                continue
            try:
                j = common.load_json(os.path.join(bdir, side, f))
            except ValueError:
                continue
            segs = j.get("segments") if isinstance(j.get("segments"), list) else [j]
            for seg in segs:
                name = seg.get("name") or seg.get("segment") or "?"

                def walk(d, path):
                    for k, v in d.items():
                        if isinstance(v, dict) and "median" in v and "n" in v and ("ms" in k or "pass" in k):
                            out.append((side, f, name, path + k, v["median"]))
                        elif isinstance(v, dict) and len(path) < 80:
                            walk(v, path + k + ".")
                walk(seg, "")
    return out


def build(rd, not_run, top_n):
    man = common.load_json(os.path.join(rd, "round.json"))
    ref = common.photoref_dir()
    lib_p = os.path.join(ref, "manifest.json")
    lib = {p["id"]: p for p in (common.load_json(lib_p).get("photos", []) if os.path.exists(lib_p) else [])}
    summ_p = os.path.join(rd, "metrics", "summary.json")
    summ = common.load_json(summ_p) if os.path.exists(summ_p) else None
    agg_p = os.path.join(rd, "aggregate.json")
    agg = common.load_json(agg_p) if os.path.exists(agg_p) else None
    key_p = os.path.join(rd, "blind-key.json")
    key = common.load_json(key_p) if os.path.exists(key_p) else None
    img_dir = os.path.join(rd, "report-img")
    missing = list(not_run)
    md, ht = [], []

    def both(m, h=None):
        md.append(m)
        ht.append(h if h is not None else f"<p>{html.escape(m)}</p>")

    both(f"# Critic round {man['id']}", f"<h1>Critic round {html.escape(man['id'])}</h1>")
    both(f"**{VERDICT}**", f"<p class=verdict><b>{VERDICT}</b></p>")
    both("Automated metrics are regression signals only; the panel's scores are not the visual gate's review.")
    # game sides: before, after, then any further one (after2, ...), the sentinel last
    game_sides = ["before", "after"] + sorted(x for x in man.get("sides", {}) if x not in ("before", "after", "sentinel"))
    # sides
    md.append("\n## Commits and switches\n")
    ht.append("<h2>Commits and switches</h2><table><tr><th>side</th><th>commit</th><th>checkout</th><th>play look</th><th>switches</th><th>binary sha256</th></tr>")
    md.append("| side | commit | checkout | play look | switches | binary sha256 |\n|---|---|---|---|---|---|")
    for side, s in man.get("sides", {}).items():
        co = s.get("checkout", {})
        pl = s["play_look"] + (" (provisional)" if s.get("provisional") else "")
        sw = " ".join((s.get("workarounds") or []) + (s.get("switches") or [])) or "(none)"
        md.append(f"| {side} | {co.get('commit', '')[:10]} | {co.get('branch')}, {co.get('changed_tracked_files')} changed | {pl} | `{sw}` | {s['binary_sha256'][:12]} |")
        ht.append(f"<tr><td>{side}</td><td>{co.get('commit', '')[:10]}</td><td>{html.escape(str(co.get('branch')))}, {co.get('changed_tracked_files')} changed</td><td>{pl}</td><td><code>{html.escape(sw)}</code></td><td>{s['binary_sha256'][:12]}</td></tr>")
        if s.get("provisional"):
            missing.append(f"side {side}: {s.get('provisional_reason')}")
    ht.append("</table>")
    # cards
    md.append("\n## Cards\n")
    ht.append("<h2>Cards</h2>")
    photo_for = {}
    if key:
        for c in key["critics"].values():
            for s in c["sets"]:
                for lab, r in s["labels"].items():
                    if r["role"] == "photo":
                        photo_for.setdefault(s["card"], r["photo_id"])
    for card, sides in man["captures"].items():
        cm = man["cards"][card]
        md.append(f"### {card}: {cm.get('_subject', '')}, {cm.get('_where', '')}\n")
        ht.append(f"<h3>{html.escape(card)}: {html.escape(cm.get('_subject', ''))}, {html.escape(cm.get('_where', ''))}</h3><div class=row>")
        pid = photo_for.get(card) or next((p["id"] for p in lib.values() if p.get("card") == card and p.get("approved") is True), None)
        cells = []
        if pid and pid in lib and lib[pid].get("file"):
            p = lib[pid]
            t = thumb(os.path.join(ref, p["file"]), img_dir, f"{card}-photo.jpg")
            attr = f"{p.get('title', pid)}, {p.get('artist', 'unknown')}, {p.get('licence')}, {p.get('page_url') or p.get('url')}"
            cells.append(("photo", t, attr))
        else:
            missing.append(f"{card}: no approved reference photo")
        for side in game_sides + ["sentinel"]:
            e = sides.get(side)
            if e and e.get("png"):
                t = thumb(os.path.join(rd, e["png"]), img_dir, f"{card}-{side}.jpg")
                cells.append((side, t, f"{'valid' if e['valid'] else 'REFUSED: ' + '; '.join(e['problems'])}; sha256 {e['sha256'][:12]}; " + (f"{e['run_s']} s run, {e['queued_s']} s queued" if e.get("run_s") is not None else f"{e.get('seconds')} s")
                                       + (f"; {e['overlap_accepted']}" if e.get("overlap_accepted") else "")))
                if e.get("overlap_accepted"):
                    missing.append(f"{card} {side}: not on an idle GPU ({e['overlap_accepted']})")
        md.append(" | ".join(c[0] for c in cells) + "\n" + "|".join("---" for _ in cells) + "\n" + " | ".join(f"![{c[0]}]({os.path.relpath(c[1], rd)})" for c in cells) + "\n")
        for c in cells:
            md.append(f"- {c[0]}: {c[2]}")
            ht.append(f"<figure><img src='{html.escape(os.path.relpath(c[1], rd))}'><figcaption><b>{c[0]}</b><br>{html.escape(c[2])}</figcaption></figure>")
        ht.append("</div>")
        # metrics against bands
        cs = (summ or {}).get("cards", {}).get(card)
        if cs:
            cols = [x for x in game_sides if x in cs["sides"]]
            md.append("\n| metric | space | photos | band median [IQR] | " + " | ".join(cols) + " |\n|---|---|---|---|" + "---|" * len(cols))
            ht.append("<table><tr><th>metric</th><th>space</th><th>photos</th><th>band median [IQR]</th>" + "".join(f"<th>{x}</th>" for x in cols) + "</tr>")
            for cls, k, label in KEY_METRICS:
                vals = {}
                band = None
                space = ""
                for side in cols:
                    row = cs["sides"].get(side, {})
                    vals[side] = row.get("flat", {}).get(cls, {}).get(k)
                    ab = ((row.get("against_bands") or {}).get(cls) or {}).get("metrics", {}).get(k)
                    if ab:
                        band = ab
                        space = ab["space"]
                ph = [p["flat"].get(cls, {}).get(k) for p in cs.get("photos", [])]
                ph_s = ", ".join(fmt(v) for v in ph if v is not None) or "–"
                bs = f"{fmt(band['median'])} [{fmt(band['q25'])}, {fmt(band['q75'])}] n={band['n']}" if band else "–"

                def mark(v):
                    if v is None or not band:
                        return fmt(v)
                    return fmt(v) + (" ✓" if band["q25"] <= v <= band["q75"] else " ✗")
                md.append(f"| {label} | {space} | {ph_s} | {bs} | " + " | ".join(mark(vals[x]) for x in cols) + " |")
                ht.append(f"<tr><td>{label}</td><td>{html.escape(space)}</td><td>{ph_s}</td><td>{bs}</td>" + "".join(f"<td>{mark(vals[x])}</td>" for x in cols) + "</tr>")
            scope = next((r.get("band_scope") for r in cs["sides"].values() if r.get("band_scope")), None)
            if scope:
                both(f"Bands: {'this card' if scope == 'card' else 'city-wide (fewer than 5 approved photos of this card)'}; ✓ inside the IQR, ✗ outside.")
            ba = cs.get("before_after")
            ht.append("</table>")
            if ba:
                both(f"Before vs after: SSIM {fmt(ba['ssim'])} (sRGB-encoded luma), ΔE2000 mean {fmt(ba['delta_e2000_mean'], 2)}, p95 {fmt(ba['delta_e2000_p95'], 2)} (CIELAB D65).")
        else:
            missing.append(f"{card}: metrics not computed (metrics.py round)")
    if summ and not summ.get("bands"):
        missing.append("target bands: none measured yet (metrics.py bands needs approved photos)")
    # timings
    md.append("\n## Per-pass timing\n")
    ht.append("<h2>Per-pass timing</h2>")
    rows = bench_rows(rd)
    if rows:
        md.append("| side | path | pass | median ms |\n|---|---|---|---|")
        ht.append("<table><tr><th>side</th><th>path</th><th>pass</th><th>median ms</th></tr>")
        for side, f, seg, metric, med in rows:
            md.append(f"| {side} | {seg} | {metric} | {fmt(med)} |")
            ht.append(f"<tr><td>{side}</td><td>{html.escape(seg)}</td><td>{html.escape(metric)}</td><td>{fmt(med)}</td></tr>")
        ht.append("</table>")
        for side, b in (man.get("bench") or {}).items():
            if not b["overlap"]["valid"]:
                both(f"Bench {side} is INVALID: another eo-app overlapped it ({[o['pid'] for o in b['overlap']['overlapping_eo_app']]}).")
    else:
        both("Not run: no bench in this round.")
        missing.append("per-pass timing: no bench run in this round (capture_round.py bench)")
    # panel
    md.append("\n## Blind panel\n")
    ht.append("<h2>Blind panel</h2>")
    if agg:
        k = agg["kept"] or agg["all_critics"]
        both(f"Forms locked: {agg['forms_locked']}; dropped by the sentinel: {agg['sentinel']['dropped'] or 'none'}.")
        md.append("| role | mean (0-5) | gate-weighted /100 | vegetation mean |\n|---|---|---|---|")
        ht.append("<table><tr><th>role</th><th>mean (0-5)</th><th>gate-weighted /100</th><th>vegetation mean</th></tr>")
        for role, items in k["rubric"].items():
            o = items["_overall"]
            md.append(f"| {role} | {fmt(o['mean'], 2)} | {fmt(o['gate_100'], 1)} | {fmt(o['veg_mean'], 2)} |")
            ht.append(f"<tr><td>{role}</td><td>{fmt(o['mean'], 2)}</td><td>{fmt(o['gate_100'], 1)}</td><td>{fmt(o['veg_mean'], 2)}</td></tr>")
        ht.append("</table>")
        md.append("\n| item | " + " | ".join(k["rubric"].keys()) + " |\n|---|" + "---|" * len(k["rubric"]))
        ht.append("<table><tr><th>item (median)</th>" + "".join(f"<th>{r}</th>" for r in k["rubric"]) + "</tr>")
        for item in next(iter(k["rubric"].values())):
            if item.startswith("_"):
                continue
            md.append(f"| {item} | " + " | ".join(f"{fmt(v[item]['median'], 1)}" for v in k["rubric"].values()) + " |")
            ht.append(f"<tr><td>{item}</td>" + "".join(f"<td>{fmt(v[item]['median'], 1)}</td>" for v in k["rubric"].values()) + "</tr>")
        ht.append("</table>")
        pd, pr, ag = k["photo_detection"], k["preference"], k["agreement"]
        both(f"Photo found in {pd['found']} of {pd['trials']} sets (rate {fmt(pd['rate'], 2)}; mean confidence {fmt(pd['mean_confidence_found'], 2)} when found).")
        both(f"Blind preference: after better {pr['after_better']}, before better {pr['before_better']}, tie {pr['tie']} (sign test p {fmt(pr['sign_test_p'], 3)}).")
        both(f"Agreement: Krippendorff's alpha (interval) {fmt(ag['all_items'], 3)} over all items; {fmt(ag.get('game_images_only'), 3)} on the game images alone "
             f"(the photo-versus-game split inflates the first); {fmt(ag['overall_score'], 3)} on each image's mean.")
        # top defects with crops
        md.append("\n## Top defects\n")
        ht.append("<h2>Top defects</h2>")
        listing = k["defects"]["listing"]
        for tag, f in list(k["defects"]["by_tag"].items())[:top_n]:
            md.append(f"**{tag}**: {f['total']} ({', '.join(f'{r} {n}' for r, n in f.items() if r != 'total')})\n")
            ht.append(f"<h3>{html.escape(tag)}: {f['total']}</h3><div class=row>")
            for i, d in enumerate([d for d in listing if d["tag"] == tag and d["role"] != "photo"][:3]):
                if d.get("source") and d.get("aspect_crop_box") and d.get("region"):
                    t = thumb(d["source"], img_dir, f"defect-{tag}-{i}.jpg", region_box(d["aspect_crop_box"], d["size"], d["region"]), 420)
                    md.append(f"- {d['card']} {d['role']} {d['region']} ({d['persona']}): {d['evidence']}  \n  ![]({os.path.relpath(t, rd)})")
                    ht.append(f"<figure><img src='{html.escape(os.path.relpath(t, rd))}'><figcaption>{html.escape(d['card'])} <b>{d['role']}</b> {d['region']} ({html.escape(d['persona'])}): {html.escape(str(d['evidence']))}</figcaption></figure>")
            ht.append("</div>")
    else:
        both("Not run: no revealed panel in this round.")
        missing.append("blind panel: not revealed (blind_pack.py pack, the critics, blind_pack.py lock, aggregate.py)")
    md.append("\n## Not run\n")
    ht.append("<h2>Not run</h2><ul>")
    for m in missing or ["nothing"]:
        md.append(f"- {m}")
        ht.append(f"<li>{html.escape(m)}</li>")
    ht.append("</ul>")
    both(f"**{VERDICT}**", f"<p class=verdict><b>{VERDICT}</b></p>")
    css = ("body{font:14px/1.45 -apple-system,system-ui,sans-serif;margin:24px;max-width:1500px;background:#fff;color:#111}"
           "@media(prefers-color-scheme:dark){body{background:#121212;color:#eee}th,td{border-color:#444!important}}"
           ".row{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0;max-width:480px}figure img{width:100%;display:block}"
           "figcaption{font-size:12px;opacity:.8}table{border-collapse:collapse;margin:8px 0}th,td{border:1px solid #ccc;padding:3px 8px;text-align:left}"
           ".verdict{font-size:16px}")
    page = f"<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Critic round {html.escape(man['id'])}</title><style>{css}</style></head><body>" + "\n".join(ht) + "</body></html>"
    with open(os.path.join(rd, "report.md"), "w") as f:
        f.write("\n".join(md) + "\n")
    with open(os.path.join(rd, "report.html"), "w") as f:
        f.write(page)
    return os.path.join(rd, "report.md"), os.path.join(rd, "report.html")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--round", required=True)
    ap.add_argument("--not-run", action="append", default=[])
    ap.add_argument("--top-defects", type=int, default=8)
    a = ap.parse_args(argv)
    try:
        paths = build(common.round_dir(a.round, create=False), a.not_run, a.top_defects)
    except common.Refused as e:
        common.die(str(e))
    print("wrote", *paths)
    return 0


if __name__ == "__main__":
    sys.exit(main())
