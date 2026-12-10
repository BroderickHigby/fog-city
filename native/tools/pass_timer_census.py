#!/usr/bin/env python3
"""Which GPU passes carry a timer (plan step PF2, the census before the work).

    python3 native/tools/pass_timer_census.py            # prints the counts
    python3 native/tools/pass_timer_census.py --write    # also writes native/tools/registry/pass-timers.json
    python3 native/tools/pass_timer_census.py --check    # fails when the tracked file is stale

The tracked file holds no line numbers (an edit that moves a pass does not
make it stale); a site is named by its file, kind, label and its place among
that file's sites.

Every `begin_render_pass(` and `begin_compute_pass(` in the crates' non-test
code is a pass site. A site is timed when its descriptor's
`timestamp_writes` is anything but `None` (an `Option` that the bench fills
counts as timed: whether it is filled at run time is the bench's to show).
A site with no `timestamp_writes` field in the descriptor it was given (a
descriptor built elsewhere) is listed as `unknown`.

PF2's proof (pass times sum to the frame within 5 %) needs every pass timed;
this file lists the ones that are not.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NATIVE = ROOT / "native"
SITE = re.compile(r"\bbegin_(render|compute)_pass\s*\(")


def strip_tests(text: str) -> str:
    m = re.search(r"^#\[cfg\(test\)\]\s*\n\s*mod tests", text, re.M)
    return text[: m.start()] if m else text


def census() -> dict:
    sites = []
    for crate in sorted(NATIVE.glob("eo-*")):
        src = crate / "src"
        if not src.is_dir():
            continue
        for f in sorted(src.rglob("*.rs")):
            text = strip_tests(f.read_text(errors="replace"))
            for m in SITE.finditer(text):
                # the call's argument: up to the matching close paren
                i, depth = m.end(), 1
                while i < len(text) and depth:
                    depth += {"(": 1, ")": -1}.get(text[i], 0)
                    i += 1
                arg = text[m.end(): i - 1]
                label = re.search(r'label:\s*Some\(\s*"([^"]+)"', arg)
                tw = re.search(r"timestamp_writes\s*(?::\s*([^,}]+))?", arg)
                if tw is None:
                    state = "unknown"
                else:
                    val = (tw.group(1) or "timestamp_writes").strip()
                    state = "untimed" if val == "None" else "timed"
                sites.append({
                    "file": f.relative_to(ROOT).as_posix(),
                    "n": sum(1 for s in sites if s["file"] == f.relative_to(ROOT).as_posix()) + 1,
                    "kind": m.group(1),
                    "label": label.group(1) if label else None,
                    "timer": state,
                })
    counts = {k: sum(s["timer"] == k for s in sites) for k in ("timed", "untimed", "unknown")}
    by_file: dict[str, dict] = {}
    for s in sites:
        c = by_file.setdefault(s["file"], {"timed": 0, "untimed": 0, "unknown": 0})
        c[s["timer"]] += 1
    return {
        "generated_by": "native/tools/pass_timer_census.py --write",
        "note": "static: a site is one place in code that begins a pass; a site may run many times a frame or not at all.",
        "counts": {"sites": len(sites), **counts},
        "by_file": dict(sorted(by_file.items(), key=lambda kv: -kv[1]["untimed"])),
        "sites": sites,
    }


OUT = NATIVE / "tools" / "registry" / "pass-timers.json"


def main(argv: list[str]) -> int:
    c = census()
    print(json.dumps(c["counts"]))
    if "--write" in argv:
        OUT.write_text(json.dumps(c, indent=1) + "\n")
        print(f"written {OUT.relative_to(ROOT)}")
    if "--check" in argv:
        old = json.loads(OUT.read_text()) if OUT.exists() else None
        if old != c:
            print(f"{OUT.relative_to(ROOT)} is stale: run pass_timer_census.py --write", file=sys.stderr)
            return 1
        print("pass-timer census fresh")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
