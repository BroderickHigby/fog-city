#!/usr/bin/env python3
"""Reveal and aggregate a round's locked critic forms.

  aggregate.py --round ID

Refuses to reveal unless every form it reads is locked in `<round>/locks.json`
and its SHA-256 still matches. Writes `<round>/aggregate.json`:

- rubric means (and medians) per item per role (photo, before, after,
  sentinel), over all cards and per card;
- the photo-detection rate (critics who found the real photograph);
- the blind before/after preference (sets where the after scored higher,
  lower or equal, with a two-sided sign test);
- Krippendorff's alpha (interval) between critics, per item and overall;
- defect frequencies by tag and role, and the defects themselves for the report;
- the sentinel check: a critic who scores the known-bad capture at or above
  their best before/after image is dropped, and every number is given for
  the kept critics (and for all, beside it).

These are the panel's numbers, not the visual gate's: the gate verdict stays
REJECT until a review under Docs/VISUAL_QUALITY_GATE.md passes.
"""

import argparse
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import blind_pack as bp  # noqa: E402
import common  # noqa: E402

GATE_WEIGHTS = {"street_road": 18, "architecture_materials": 18, "lighting_atmosphere": 14, "water_weather": 10,
                "character_grounding": 10, "npc_traffic": 10, "composition_place": 8, "technical_integrity": 12}
VEG_KEYS = [k for k, _ in bp.VEG_ITEMS]
ALL_KEYS = [k for k, _ in bp.ITEMS]


# ---------------------------------------------------------------------------
# Statistics.


def mean(v):
    v = [x for x in v if x is not None]
    return sum(v) / len(v) if v else None


def median(v):
    v = sorted(x for x in v if x is not None)
    if not v:
        return None
    m = len(v) // 2
    return v[m] if len(v) % 2 else (v[m - 1] + v[m]) / 2.0


def krippendorff_alpha(units, metric="interval"):
    """Krippendorff's alpha for units given as lists of the values the coders gave (missing values left out).

    metric: "interval" (squared difference) or "nominal". Units with fewer than
    two values are not pairable and are dropped.
    """
    delta = (lambda a, b: (a - b) ** 2) if metric == "interval" else (lambda a, b: 0.0 if a == b else 1.0)
    pairable = [u for u in units if len(u) >= 2]
    n = sum(len(u) for u in pairable)
    if n <= 1:
        return None
    do = 0.0
    for u in pairable:
        cnt = {}
        for v in u:
            cnt[v] = cnt.get(v, 0) + 1
        s = sum(ca * cb * delta(a, b) for a, ca in cnt.items() for b, cb in cnt.items() if a != b)
        do += s / (len(u) - 1)
    do /= n
    tot = {}
    for u in pairable:
        for v in u:
            tot[v] = tot.get(v, 0) + 1
    de = sum(ca * cb * delta(a, b) for a, ca in tot.items() for b, cb in tot.items() if a != b) / (n * (n - 1))
    if de == 0:
        return None
    return 1.0 - do / de


def sign_test(wins, losses):
    """Two-sided exact sign test p-value (ties left out)."""
    n = wins + losses
    if n == 0:
        return None
    k = min(wins, losses)
    p = sum(math.comb(n, i) for i in range(0, k + 1)) / 2.0 ** n
    return min(1.0, 2 * p)


def overall(scores):
    """Unweighted mean of an image's items, the gate's weighted score (0-100, nulls renormalised) and the vegetation mean."""
    vals = [scores.get(k) for k in ALL_KEYS if scores.get(k) is not None]
    gw = [(GATE_WEIGHTS[k], scores.get(k)) for k in GATE_WEIGHTS if scores.get(k) is not None]
    gate = sum(w * v for w, v in gw) / sum(w for w, _ in gw) * 20.0 if gw else None
    return {"mean": mean(vals), "gate_100": gate, "veg_mean": mean([scores.get(k) for k in VEG_KEYS])}


# ---------------------------------------------------------------------------
# Reveal.


def reveal(rd):
    key = common.load_json(os.path.join(rd, "blind-key.json"))
    lp = os.path.join(rd, "locks.json")
    if not os.path.exists(lp):
        raise common.Refused("no locks.json: lock the forms (blind_pack.py lock) before revealing")
    locks = common.load_json(lp)
    rows = []  # one per critic x set x label
    for cid, lk in locks["forms"].items():
        fp = os.path.join(rd, lk["copy"])
        if common.sha256_file(fp) != lk["sha256"]:
            raise common.Refused(f"{fp} changed after it was locked")
        if common.sha256_file(lk["packet_form"]) != lk["sha256"]:
            raise common.Refused(f"{lk['packet_form']} changed after it was locked")
        form = common.load_json(fp)
        kc = key["critics"][cid]
        sets = {s["set"]: s for s in form["sets"]}
        for ks in kc["sets"]:
            s = sets[ks["set"]]
            photo_label = next(l for l, r in ks["labels"].items() if r["role"] == "photo")
            for lab, r in ks["labels"].items():
                sc = s["scores"][lab]
                rows.append({"critic": cid, "persona": kc["persona_id"], "set": ks["set"], "card": ks["card"], "sentinel_set": ks["sentinel_set"],
                             "label": lab, "role": r["role"], "scores": sc, "overall": overall(sc),
                             "picked": s["photo_pick"] == lab, "photo_label": photo_label, "confidence": s["photo_confidence"],
                             "defects": [d for d in s.get("defects") or [] if d.get("image") == lab], "earned": (s.get("earned") or {}).get(lab) or {},
                             "source": r.get("source"), "size": r.get("size"), "aspect_crop_box": r.get("aspect_crop_box")})
    return key, locks, rows


def sentinel_check(rows):
    out = {}
    for cid in sorted({r["critic"] for r in rows}):
        mine = [r for r in rows if r["critic"] == cid]
        sent = [r["overall"]["mean"] for r in mine if r["role"] == "sentinel"]
        game = [r["overall"]["mean"] for r in mine if r["role"] in ("before", "after") and not r["sentinel_set"]]
        if not sent or not game:
            out[cid] = {"sentinel": None, "best": max(game) if game else None, "dropped": False, "why": "no sentinel scored"}
            continue
        s, best = max(sent), max(game)
        out[cid] = {"sentinel": s, "best": best, "dropped": s >= best,
                    "why": f"scored the known-bad capture {s:.2f} >= their best before/after {best:.2f}" if s >= best else None}
    return out


def summarise(rows):
    roles = ["photo", "before", "after", "sentinel"]
    main = [r for r in rows if not r["sentinel_set"] or r["role"] == "sentinel"]
    out = {"critics": sorted({r["critic"] for r in rows})}
    # rubric means per item per role
    by_item = {}
    for role in roles:
        rr = [r for r in main if r["role"] == role]
        if not rr:
            continue
        by_item[role] = {k: {"mean": mean([r["scores"].get(k) for r in rr]), "median": median([r["scores"].get(k) for r in rr]),
                             "n": sum(1 for r in rr if r["scores"].get(k) is not None)} for k in ALL_KEYS}
        by_item[role]["_overall"] = {"mean": mean([r["overall"]["mean"] for r in rr]), "gate_100": mean([r["overall"]["gate_100"] for r in rr]),
                                     "veg_mean": mean([r["overall"]["veg_mean"] for r in rr])}
    out["rubric"] = by_item
    per_card = {}
    for card in sorted({r["card"] for r in main}):
        for role in roles:
            rr = [r for r in main if r["card"] == card and r["role"] == role]
            if rr:
                per_card.setdefault(card, {})[role] = {
                    **{k: median([r["scores"].get(k) for r in rr]) for k in ALL_KEYS},
                    "_mean": mean([r["overall"]["mean"] for r in rr]), "_veg_mean": mean([r["overall"]["veg_mean"] for r in rr]),
                    "_gate_100": mean([r["overall"]["gate_100"] for r in rr])}
    out["per_card_medians"] = per_card
    # photo detection
    trials = {}
    for r in rows:
        if r["role"] == "photo":
            trials[(r["critic"], r["set"])] = (r["picked"], r["confidence"], r["sentinel_set"])
    found = [v for v in trials.values() if not v[2]]
    out["photo_detection"] = {"trials": len(found), "found": sum(1 for v in found if v[0]),
                              "rate": (sum(1 for v in found if v[0]) / len(found)) if found else None,
                              "miss_rate": (1 - sum(1 for v in found if v[0]) / len(found)) if found else None,
                              "mean_confidence_found": mean([v[1] for v in found if v[0]]),
                              "mean_confidence_missed": mean([v[1] for v in found if not v[0]]),
                              "picked_as_photo": {role: sum(1 for r in rows if r["picked"] and r["role"] == role and not r["sentinel_set"]) for role in ("before", "after")}}
    # before / after preference
    w = l = t = 0
    per = []
    for (cid, sid) in sorted({(r["critic"], r["set"]) for r in rows if not r["sentinel_set"]}):
        rr = {r["role"]: r for r in rows if r["critic"] == cid and r["set"] == sid}
        if "before" in rr and "after" in rr:
            a, b = rr["after"]["overall"]["mean"], rr["before"]["overall"]["mean"]
            if a is None or b is None:
                continue
            if a > b:
                w += 1
            elif a < b:
                l += 1
            else:
                t += 1
            per.append({"critic": cid, "card": rr["after"]["card"], "after": a, "before": b})
    out["preference"] = {"after_better": w, "before_better": l, "tie": t, "share_after": w / float(w + l + t) if (w + l + t) else None,
                         "sign_test_p": sign_test(w, l), "per_set": per}
    # agreement: units are (card, role, item) across critics
    units = {}
    for r in main:
        for k in ALL_KEYS:
            v = r["scores"].get(k)
            if v is not None:
                units.setdefault((r["card"], r["role"], k), {})[r["critic"]] = v
    alpha_all = krippendorff_alpha([list(u.values()) for u in units.values()])
    per_item = {k: krippendorff_alpha([list(u.values()) for kk, u in units.items() if kk[2] == k]) for k in ALL_KEYS}
    ov = {}
    for r in main:
        if r["overall"]["mean"] is not None:
            ov.setdefault((r["card"], r["role"]), []).append(r["overall"]["mean"])
    game = [list(u.values()) for kk, u in units.items() if kk[1] != "photo"]
    out["agreement"] = {"metric": "Krippendorff's alpha, interval", "units": "card x role x item, values from each critic",
                        "all_items": alpha_all, "per_item": per_item, "overall_score": krippendorff_alpha(list(ov.values())),
                        # the photo-versus-game split inflates alpha; agreement on the game images alone is what before/after rests on
                        "game_images_only": krippendorff_alpha(game)}
    # defects
    freq = {}
    listing = []
    for r in rows:
        for d in r["defects"]:
            tag = d.get("tag") or "other"
            f = freq.setdefault(tag, {"total": 0})
            f["total"] += 1
            f[r["role"]] = f.get(r["role"], 0) + 1
            listing.append({"critic": r["critic"], "persona": r["persona"], "card": r["card"], "role": r["role"], "tag": tag,
                            "region": d.get("region"), "evidence": d.get("evidence"), "source": r["source"], "size": r["size"],
                            "aspect_crop_box": r["aspect_crop_box"]})
    out["defects"] = {"by_tag": dict(sorted(freq.items(), key=lambda kv: -kv[1]["total"])), "listing": listing}
    return out


def aggregate(rd):
    key, locks, rows = reveal(rd)
    sent = sentinel_check(rows)
    dropped = {c for c, s in sent.items() if s["dropped"]}
    kept = [r for r in rows if r["critic"] not in dropped]
    return {
        "round": key["round"], "made": common.now_iso(), "locked": locks["locked"], "forms_locked": len(locks["forms"]),
        "forms_incomplete": sorted(locks.get("incomplete", {})),
        "sentinel": {"per_critic": sent, "dropped": sorted(dropped)},
        "kept": summarise(kept) if kept else None,
        "all_critics": summarise(rows),
        "personas": {cid: c["persona_id"] for cid, c in key["critics"].items()},
        "gate_verdict": "REJECT (unchanged): the panel's scores are not the visual gate's review",
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--round", required=True)
    a = ap.parse_args(argv)
    try:
        rd = common.round_dir(a.round, create=False)
        out = aggregate(rd)
    except common.Refused as e:
        common.die(str(e))
    common.save_json(os.path.join(rd, "aggregate.json"), out)
    k = out["kept"] or out["all_critics"]
    pd = k["photo_detection"]
    print(f"forms {out['forms_locked']}, dropped by the sentinel {out['sentinel']['dropped']}")
    for role, items in k["rubric"].items():
        print(f"  {role:9s} mean {items['_overall']['mean']:.2f}  gate {items['_overall']['gate_100'] or 0:.1f}/100  veg {items['_overall']['veg_mean'] or 0:.2f}")
    if pd["rate"] is not None:
        print(f"  photo found {pd['found']}/{pd['trials']} ({pd['rate']:.0%})")
    p = k["preference"]
    print(f"  after better {p['after_better']}, before better {p['before_better']}, tie {p['tie']} (sign test p {p['sign_test_p']})")
    print(f"  alpha {k['agreement']['all_items']} (game images only {k['agreement']['game_images_only']})")
    print(f"wrote {os.path.join(rd, 'aggregate.json')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
