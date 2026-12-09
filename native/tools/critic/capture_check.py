#!/usr/bin/env python3
"""The capture log check (plan step TL7): no pair is judged from a bad capture.

    python3 native/tools/critic/capture_check.py CAPTURE_DIR
    python3 native/tools/critic/capture_check.py BEFORE_DIR AFTER_DIR --feature=--my-switch [--feature=...]

A capture folder holds PNGs with a JSON beside each (eo-app `--shots` or
`--scene-cards`), their logs (`*.log`), and optionally `DONE`, `flags.txt`
and `commit.txt` as the engine loop's capture script writes them. It may hold
sub-folders of shots (`cards/`, `corridor/`); every JSON with a `settle`
record anywhere under it is a shot.

One capture is refused when:
- a log says `panicked`, `did not settle` or `props settled false`;
- a shot's `settle.settled` is not true, or it says the eye is blocked or
  inside a building (`blocked_view`, `eye_inside_building`, or a note);
- a shot has no picture, or a picture no record;
- its shots disagree on the build commit or the image size;
- `DONE` exists and does not say `exit 0`.

A pair is refused when either capture is refused, or when they differ in
image size, in the list and order of shots, in a shot's place, time, asked
weather (the sky's measured values, such as the drawn exposure, may differ),
in the people's clock (`agents.sim_time_s`, the crowd's warm-up: where it
differs every walker has moved; a pose's `agent_sim_time_s` does not pin it), in the sky's switches when no feature is named, or
in the command line other than the binary, the output folder and the
switches named with `--feature`.

It prints a JSON report and exits 0 (accepted) or 1 (refused, with reasons).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

LOG_FAULTS = [
    ("panicked", re.compile(r"panicked")),
    ("did not settle", re.compile(r"did not settle")),
    ("props settled false", re.compile(r"props settled false")),
]
# command-line words whose value is a path that differs between any two runs
PATH_VALUED = {"--out", "--shots", "--scene-cards-out", "--label"}


def shots(root: Path) -> list[Path]:
    out = []
    for j in sorted(root.rglob("*.json")):
        if j.parent.name == "bin":
            continue
        try:
            d = json.loads(j.read_text())
        except (OSError, ValueError):
            continue
        if isinstance(d, dict) and "settle" in d:
            out.append(j)
    return out


def normalise_cmd(cmd: list[str], features: set[str]) -> list[str]:
    """The command line without the binary, path values, and the pair's own switches."""
    out = []
    skip_next = False
    for i, a in enumerate(cmd):
        if i == 0:
            continue  # the binary (a per-capture clone)
        if skip_next:
            skip_next = False
            continue
        if a in PATH_VALUED:
            out.append(a)
            skip_next = True
            continue
        if a in features:
            continue
        out.append(a)
    return out


def check_one(root: Path) -> dict:
    reasons: list[str] = []
    counts = {"shots": 0, "pngs": 0, "logs": 0}
    if not root.is_dir():
        return {"dir": str(root), "accepted": False, "reasons": [f"no folder {root}"], "counts": counts}
    for log in sorted(root.rglob("*.log")):
        if log.parent.name == "bin":
            continue
        counts["logs"] += 1
        text = log.read_text(errors="replace")
        for label, pat in LOG_FAULTS:
            n = len(pat.findall(text))
            if n:
                reasons.append(f"{log.relative_to(root)}: {n}x {label}")
    done = root / "DONE"
    if done.exists() and "exit 0" not in done.read_text():
        reasons.append(f"DONE does not say exit 0: {done.read_text().strip()[:200]}")
    commits, sizes = set(), set()
    records = {}
    for j in shots(root):
        d = json.loads(j.read_text())
        counts["shots"] += 1
        rel = j.relative_to(root).with_suffix("").as_posix()
        s = d.get("settle") or {}
        if s.get("settled") is not True:
            reasons.append(f"{rel}: not settled ({s.get('unsettled')})")
        if d.get("blocked_view"):
            reasons.append(f"{rel}: blocked view {d['blocked_view']}")
        if d.get("eye_inside_building"):
            reasons.append(f"{rel}: eye inside a building {d['eye_inside_building']}")
        for n in d.get("notes") or []:
            if re.search(r"blocked|inside a building", str(n)):
                reasons.append(f"{rel}: note: {n}")
        png = j.with_suffix(".png")
        frames_dir = j.with_suffix("")
        if not png.exists() and not (frames_dir.is_dir() and any(frames_dir.glob("*.png"))):
            reasons.append(f"{rel}: no picture")
        commits.add((d.get("build") or {}).get("commit"))
        sizes.add((d.get("width"), d.get("height")))
        sky = d.get("sky") if isinstance(d.get("sky"), dict) else {}
        records[rel] = {
            "cmd": d.get("command_line") or [],
            # what was asked for: never what the frame measured (the sky record also holds the
            # drawn exposure, the lamp count and the bytes, which vary run to run)
            "where": {**{k: d.get(k) for k in ("input", "card", "time_of_day", "weather")}, "sky_weather": sky.get("weather")},
            # the sky's switches: these may differ only when the pair names its features
            "sky_options": sky.get("options"),
            # the people's clock as the shot's warm-up left it (recorded before any `agent_sim_time_s`
            # override, which sets the clock but not where the crowd stands): it varies run to run,
            # and where it differs every walker has moved
            "people_s": (d.get("agents") or {}).get("sim_time_s") if isinstance(d.get("agents"), dict) else None,
        }
    for png in sorted(root.rglob("*.png")):
        if png.parent.name == "bin":
            continue
        counts["pngs"] += 1
        if not png.with_suffix(".json").exists() and not png.parent.with_suffix(".json").exists():
            if png.parent != root:  # contact sheets at the top are fine
                reasons.append(f"{png.relative_to(root)}: picture with no record")
    if counts["shots"] == 0:
        reasons.append("no shots")
    if len(commits) > 1:
        reasons.append(f"shots from {len(commits)} builds: {sorted(map(str, commits))}")
    if len(sizes) > 1:
        reasons.append(f"shots at {len(sizes)} sizes: {sorted(map(str, sizes))}")
    return {
        "dir": str(root),
        "accepted": not reasons,
        "reasons": reasons,
        "counts": counts,
        "commit": next(iter(commits)) if len(commits) == 1 else None,
        "size": list(next(iter(sizes))) if len(sizes) == 1 else None,
        "_records": records,
    }


def check_pair(before: Path, after: Path, features: list[str]) -> dict:
    a, b = check_one(before), check_one(after)
    reasons = [f"before: {r}" for r in a["reasons"]] + [f"after: {r}" for r in b["reasons"]]
    if a["size"] != b["size"]:
        reasons.append(f"sizes differ: {a['size']} vs {b['size']}")
    ra, rb = a.pop("_records"), b.pop("_records")
    if list(ra) != list(rb):
        reasons.append(f"shot lists differ: only before {sorted(set(ra) - set(rb))}, only after {sorted(set(rb) - set(ra))}")
    fs = set(features)
    for k in ra:
        if k not in rb:
            continue
        if ra[k]["where"] != rb[k]["where"]:
            reasons.append(f"{k}: place, time, weather or sky differ")
        pa, pb = ra[k]["people_s"], rb[k]["people_s"]
        if pa is not None and pb is not None and abs(pa - pb) > 1e-6:
            reasons.append(f"{k}: the people's clock differs ({pa:.3f} s vs {pb:.3f} s): the crowd stands elsewhere, so this shot cannot show a switch's effect")
        if not fs and ra[k]["sky_options"] != rb[k]["sky_options"]:
            reasons.append(f"{k}: sky switches differ and the pair names no feature")
        ca, cb = normalise_cmd(ra[k]["cmd"], fs), normalise_cmd(rb[k]["cmd"], fs)
        if ca != cb:
            only_a = [x for x in ca if x not in cb]
            only_b = [x for x in cb if x not in ca]
            reasons.append(f"{k}: command lines differ beyond the feature: before {only_a}, after {only_b}")
    for side, root in (("before", before), ("after", after)):
        fl = root / "flags.txt"
        if fl.exists():
            env = [ln for ln in fl.read_text().splitlines() if ln.startswith("EO_NATIVE_CACHE")]
            if env:
                (a if side == "before" else b)["env"] = re.sub(r"EO_NATIVE_CACHE=\S+ ?", "", env[0])
    if a.get("env") is not None and b.get("env") is not None and a["env"] != b["env"]:
        reasons.append(f"capture settings differ: {a['env']} vs {b['env']}")
    return {"pair": True, "features": features, "accepted": not reasons, "reasons": reasons, "before": a, "after": b,
            "same_build": a.get("commit") == b.get("commit")}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("dirs", nargs="+", type=Path)
    ap.add_argument("--feature", action="append", default=[], help="a switch the pair differs by, as --feature=--name (repeatable)")
    a = ap.parse_args(argv)
    if len(a.dirs) == 1:
        rep = check_one(a.dirs[0])
        rep.pop("_records", None)
    elif len(a.dirs) == 2:
        rep = check_pair(a.dirs[0], a.dirs[1], a.feature)
    else:
        ap.error("one capture folder, or a before and an after")
    print(json.dumps(rep, indent=1))
    return 0 if rep["accepted"] else 1


if __name__ == "__main__":
    sys.exit(main())
