#!/usr/bin/env python3
"""The switch registry and its inert census (plan steps EN12 and QA12).

One table, generated from code, of every command-line switch the game's
crates name: its on and off forms, the crates and lines that name it, the
stream it belongs to, the date of the oldest line naming it, whether the
play look turns it on, and what eo-app's parsers say about each form.

    python3 native/tools/switch_registry.py scan            # sources only, no eo-app
    python3 native/tools/switch_registry.py build [--eo-app PATH]
    python3 native/tools/switch_registry.py check [--eo-app PATH]

`build` writes `native/tools/registry/switches.json` (the registry) and
`native/tools/registry/inert-census.md` (QA12's static census). `check`
rebuilds into a temporary folder and fails when the tracked files are stale
or when a planted inert switch is not caught.

How a name is found (non-test code under `native/*/src` only):
- a string literal `"--name"`;
- a bare name passed to a switch helper (`last_switch("lot-cars")`,
  `group_switch(sub, group)`, `opt_street_switch`, `on_unless_off`,
  `last_switch_in`), which reads `--name` and `--no-name`;
- a bare name in a `(name, bit)` row of a `*_SWITCHES` list.
Code under `#[cfg(test)]` modules and test files is left out.

The census categories (QA12, static half):
- refused: every form is refused by every eo-app parser, so the code that
  reads it cannot be reached from eo-app's command line;
- accepted_unread: a parser takes it, but no line outside a parser's no-op
  arm names it, so nothing reads it (a switch wired to nothing);
- documented_refused: a document names it as an eo-app switch and every
  parser refuses it.
The dynamic half of QA12 (a matched on/off capture per switch) runs through
the capture queue; this file only lists what to test first.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import re
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NATIVE = ROOT / "native"
OUT_DIR = NATIVE / "tools" / "registry"
RUN_EO = Path(os.environ.get("EO_RUN_EO", str(Path.home() / "Code/earth/eo-critic/tools/run-eo.sh")))

LIT = re.compile(r'"(--[a-z0-9][a-z0-9-]*[a-z0-9])"')
# Switch helpers: functions that build `--name` / `--no-name` from a bare name. Found by
# reading the sources (a fn whose body builds "--{..}" or strips "--no-"), plus these.
HELPERS = ("last_switch_in", "last_switch", "group_switch", "opt_street_switch", "on_unless_off")
FN_DEF = re.compile(r"\bfn\s+([a-z_][a-z0-9_]*)\s*[(<]")
BUILDS_NAME = re.compile(r'format!\(\s*"--(?:no-)?\{|strip_prefix\(\s*"--(?:no-)?"\s*\)')
# names in code that are another program's arguments (git, run-eo.sh), not eo-app switches
OTHER_PROGRAM_NAMES = {"--porcelain", "--release"}
# names main.rs takes before any parser runs (each starts its own mode)
INTERCEPTS = {"--switch-census", "--audio-render", "--list-test-clips"}


def helper_names(files: list[Path]) -> set[str]:
    """The switch helpers: HELPERS and every fn whose body builds a switch name."""
    names = set(HELPERS)
    for f in files:
        current = None
        for _, line in non_test_lines(f.read_text(errors="replace")):
            m = FN_DEF.search(line)
            if m:
                current = m.group(1)
            if current and BUILDS_NAME.search(line):
                names.add(current)
    return names


def helper_call_re(names: set[str]) -> re.Pattern:
    # the rest of the line after the call: arguments may hold calls
    return re.compile(r"\b(" + "|".join(sorted(names, key=len, reverse=True)) + r")\s*\((.*)$")
BARE = re.compile(r'"([a-z][a-z0-9-]*[a-z0-9])"')
NAME_BIT_ROW = re.compile(r'\(\s*"([a-z][a-z0-9-]*[a-z0-9])"\s*,\s*[A-Z_0-9]+\s*\)')
PREFIX_READ = re.compile(r'(?:strip_prefix|starts_with)\(\s*"(--[a-z0-9][a-z0-9-]*-)"\s*\)')
NOOP_ARM = re.compile(r"=>\s*\{\s*\}")
CONST_LIST = re.compile(r"\bconst\s+[A-Z0-9_]+\s*:\s*&?\[")

# The stream of a switch: by words in its name first, then by its crate.
NAME_STREAMS = [
    ("VG", r"tree|leaf|leaves|lawn|grass|flora|foliage|crown|canopy|shrub|plant|sward|arbor|turf|hedge|bark|vegetation"),
    ("WA", r"water|ocean|sea\b|sea-|surf|underwater|kelp|reef|wave|tide|intertidal|dive|swim|coastal|bathym"),
    ("SK", r"sky|cloud|fog|aerosol|cirrus|haze|weather|rain|wet|drizzle|cumulus|moon|star|season|daylight|photo-date"),
    ("LI", r"light|lamp|shade|\bgi\b|-gi\b|screen-gi|shadow|bounce|probe|glow|emissive|dark|sun|ambient|occluder|ao\b|rt-|-rt\b|reflect|path-trace"),
    ("CA", r"camera|exposure|tonemap|tone|bloom|taa|dof|lens|meter|white-balance|cine|grade|optics|vignette|colour|color|sharpen|post"),
    ("CH", r"npc|crowd|people|person|dog|pigeon|bird|hero|character|skin|hair|cloth|animal|fauna|beaver"),
    ("LF", r"traffic|signal|crossing|pedestrian-life|street-life|litter"),
    ("VH", r"car\b|cars\b|-car|vehicle|wheel|bicycle|bike-ride|boat|rail|train|tram|streetcar|subway|station|ferry|bus"),
    ("ST", r"street|kerb|curb|sidewalk|crosswalk|paving|lane|asphalt|road|pavement|plaza|driveway|bikeway|parking|stall|setts|aggregate|marking|bridge-deck|deck"),
    ("BU", r"house|garage|kit|facade|wall|roof|stucco|window|glass|building|pane|joinery|interior|room|door|porch|market|supermarket|gas-station|bridge|tunnel|pylon|tower|landmark"),
    ("AU", r"audio|sound|sfx|music|radio"),
    ("GA", r"map-|\bmap\b|hud|ui\b|menu|settings|play\b|fly-mode|photo-mode|prompt|panel"),
    ("PF", r"bench|perf|occlusion|draw|cull|pace|frame|budget|upload|submit|thread|indirect|lod|cache|streaming|vsync|quality|tier"),
    ("TE", r"terrain|ground|hill|rock|outcrop|relief|elevation|farshore|shore|cliff|sand|beach"),
    ("SU", r"pbr|cc0|material|texture|decal|patina|grime|age|aged|weather|crack|stain|matte|uv0"),
]
# crates that build their own program, not eo-app
OTHER_BINARIES = {"eo-server"}
CRATE_STREAMS = {
    "eo-water": "WA", "eo-sky": "SK", "eo-farshore": "TE", "eo-hills": "TE", "eo-street": "ST",
    "eo-streetscape": "ST", "eo-structures": "BU", "eo-landmarks": "BU", "eo-props": "PR", "eo-kit": "BU",
    "eo-sim": "LF", "eo-agents": "CH", "eo-audio": "AU", "eo-net": "ON", "eo-server": "ON",
    "eo-player": "PH", "eo-look": "CA", "eo-ui": "GA", "eo-data": "DA", "eo-assets": "SU",
    "eo-render": "LI", "eo-app": "GA", "eo-builtin": "DA",
}


def git(*args: str, cwd: Path = ROOT) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


def test_module_files(src_files: list[Path]) -> set[Path]:
    """Files declared as `#[cfg(test)] mod x;` (their own test modules)."""
    out: set[Path] = set()
    decl = re.compile(r"#\[cfg\(test\)\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?mod\s+([a-z0-9_]+)\s*;")
    for f in src_files:
        try:
            text = f.read_text(errors="replace")
        except OSError:
            continue
        for m in decl.finditer(text):
            name = m.group(1)
            base = f.parent if f.name in ("mod.rs", "lib.rs", "main.rs") else f.parent / f.stem
            for cand in (base / f"{name}.rs", base / name / "mod.rs"):
                out.add(cand.resolve())
    return out


def non_test_lines(text: str) -> list[tuple[int, str]]:
    """The file's lines outside `#[cfg(test)]` inline modules, with 1-based numbers."""
    lines = text.splitlines()
    keep: list[tuple[int, str]] = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        if re.match(r"\s*#\[cfg\(test\)\]", line):
            # the item it guards: skip to its end by brace depth (strings ignored: good enough here)
            j = i + 1
            while j < n and re.match(r"\s*#\[", lines[j]):
                j += 1
            if j < n and re.search(r"\bmod\s+\w+\s*;", lines[j]):
                i = j + 1
                continue
            depth = 0
            opened = False
            while j < n:
                depth += lines[j].count("{") - lines[j].count("}")
                if "{" in lines[j]:
                    opened = True
                if opened and depth <= 0:
                    break
                if not opened and lines[j].rstrip().endswith(";"):
                    break
                j += 1
            i = j + 1
            continue
        keep.append((i + 1, line))
        i += 1
    return keep


def rust_sources() -> list[Path]:
    files = []
    for crate in sorted(NATIVE.glob("eo-*")):
        src = crate / "src"
        if src.is_dir():
            files.extend(sorted(src.rglob("*.rs")))
    tests = test_module_files(files)
    return [f for f in files if f.resolve() not in tests and not f.name.endswith("_tests.rs") and "/tests/" not in str(f)]


def scan(files: list[Path] | None = None) -> dict:
    """Every switch name in non-test code: name -> list of sites."""
    files = rust_sources() if files is None else files
    HELPER_CALL = helper_call_re(helper_names(files))
    sites: dict[str, list[dict]] = defaultdict(list)
    prefixes: list[tuple[str, dict]] = []
    for f in files:
        try:
            rel = f.relative_to(ROOT).as_posix()
            crate = f.relative_to(NATIVE).parts[0]
        except ValueError:  # a file outside the tree (tests)
            rel, crate = f.as_posix(), f.parent.parent.name
        text = f.read_text(errors="replace")
        in_list = False
        for no, line in non_test_lines(text):
            code = line.split("//", 1)[0] if not line.lstrip().startswith("//") else ""
            if not code.strip():
                continue
            if CONST_LIST.search(code):
                in_list = True
            if NOOP_ARM.search(code):
                kind = "noop_arm"
            elif re.search(r"\.args?\(|Command::new", code):
                kind = "arg"  # an argument eo-app passes to another program
            else:
                kind = "list" if in_list else "read"
            for m in PREFIX_READ.finditer(code):
                if m.group(1) in ("--no-",):  # a generic form reader (`shore_ground_in`), not a family
                    continue
                prefixes.append((m.group(1), {"file": rel, "line": no, "crate": crate}))
            for m in LIT.finditer(code):
                sites[m.group(1)].append({"file": rel, "line": no, "crate": crate, "kind": kind})
            for m in HELPER_CALL.finditer(code):
                for b in BARE.finditer(m.group(2)):
                    for form in (f"--{b.group(1)}", f"--no-{b.group(1)}"):
                        sites[form].append({"file": rel, "line": no, "crate": crate, "kind": "read"})
            if in_list and re.search(r"[A-Z0-9_]*SWITCHES\s*:\s*\[&str", code):
                # a `[&str; N]` list of bare names a helper reads (`SHORE_GROUND_SWITCHES`)
                for b in BARE.finditer(code.split("=", 1)[-1]):
                    for form in (f"--{b.group(1)}", f"--no-{b.group(1)}"):
                        sites[form].append({"file": rel, "line": no, "crate": crate, "kind": "list"})
            if in_list:
                for m in NAME_BIT_ROW.finditer(code):
                    for form in (f"--{m.group(1)}", f"--no-{m.group(1)}"):
                        sites[form].append({"file": rel, "line": no, "crate": crate, "kind": "list"})
            if in_list and "];" in code:
                in_list = False
    # a prefix reader (`a.strip_prefix("--map-palette-")`) reads every name under it
    for prefix, where in prefixes:
        for name in list(sites):
            if name.startswith(prefix) and name != prefix.rstrip("-"):
                sites[name].append({**where, "kind": "read"})
    return {k: v for k, v in sorted(sites.items())}


def feature_of(name: str) -> str:
    return name[len("--no-"):] if name.startswith("--no-") else name[2:]


def stream_of(feature: str, crates: list[str]) -> tuple[str, str]:
    for stream, pat in NAME_STREAMS:
        if re.search(pat, feature):
            return stream, "name"
    for c in crates:
        if c in CRATE_STREAMS:
            return CRATE_STREAMS[c], "crate"
    return "EN", "fallback"


def blame_dates(sites: dict[str, list[dict]]) -> dict[tuple[str, int], tuple[str, str]]:
    """(file, line) -> (author date, short commit) from git blame, one call per file."""
    by_file: dict[str, set[int]] = defaultdict(set)
    for ss in sites.values():
        for s in ss:
            by_file[s["file"]].add(s["line"])
    out: dict[tuple[str, int], tuple[str, str]] = {}
    for f, lines in by_file.items():
        args = ["blame", "--line-porcelain"]
        for ln in sorted(lines):
            args += ["-L", f"{ln},{ln}"]
        try:
            text = git(*args, "--", f)
        except subprocess.CalledProcessError:
            continue
        commit = None
        final_line = None
        for row in text.splitlines():
            m = re.match(r"^([0-9a-f]{40}) \d+ (\d+)", row)
            if m:
                commit, final_line = m.group(1), int(m.group(2))
            elif row.startswith("author-time ") and commit is not None:
                ts = int(row.split()[1])
                day = _dt.datetime.fromtimestamp(ts, _dt.timezone.utc).date().isoformat()
                out[(f, final_line)] = (day, commit[:8])
    return out


def run_census(eo_app: Path, names: list[str]) -> dict:
    with tempfile.TemporaryDirectory() as tmp:
        inp = Path(tmp) / "names.txt"
        out = Path(tmp) / "census.json"
        inp.write_text("\n".join(names) + "\n")
        cmd = [str(eo_app), "--switch-census", str(inp), str(out)]
        if RUN_EO.exists():
            cmd = [str(RUN_EO), *cmd]
        r = subprocess.run(cmd, capture_output=True, text=True, env={**os.environ, "EO_RUN_CLASS": "free"})
        if r.returncode != 0 or not out.exists():
            sys.exit(f"switch census failed ({r.returncode}): {r.stderr[-2000:]}")
        return json.loads(out.read_text())


def doc_names() -> dict[str, list[str]]:
    """Switch names the eo-app docs name: native/README.md and the root README."""
    out: dict[str, list[str]] = defaultdict(list)
    for doc in (NATIVE / "README.md", ROOT / "README.md"):
        if not doc.exists():
            continue
        for no, line in enumerate(doc.read_text(errors="replace").splitlines(), 1):
            for m in re.finditer(r"`(--[a-z0-9][a-z0-9-]*[a-z0-9])(?=[`\s])", line):
                out[m.group(1)].append(f"{doc.relative_to(ROOT).as_posix()}:{no}")
    return out


def accepted(c: dict | None) -> bool | None:
    if not c:
        return None
    if "skipped" in c:
        return True
    return any(c[k]["verdict"] in ("accepted", "error") for k in ("main", "main_play_look", "play", "net", "ui") if k in c)


def build(eo_app: Path | None, files: list[Path] | None = None, census: dict | None = None) -> tuple[dict, str]:
    sites = scan(files)
    docs = doc_names() if files is None else {}
    names = sorted(set(sites) | set(docs))
    if census is None and eo_app:
        census = run_census(eo_app, names)
    verdicts = {r["name"]: r for r in census["names"]} if census else {}
    play_look = {}
    if census:
        for row in census["play_look_defaults"]:
            play_look[row["on"]] = row["on_in_play_look"]
            play_look[row["off"]] = row["on_in_play_look"]
    dates = blame_dates(sites) if files is None else {}

    feats: dict[str, dict] = {}
    for name in sorted(set(sites)):
        f = feature_of(name)
        feats.setdefault(f, {"feature": f, "on": None, "off": None, "sites": []})
        feats[f]["off" if name.startswith("--no-") else "on"] = name
        for s in sites[name]:
            feats[f]["sites"].append({**s, "form": name})

    rows = []
    census_rows = {"refused": [], "other_program": [], "accepted_unread": [], "documented_refused": []}
    for f, row in sorted(feats.items()):
        crates = sorted({s["crate"] for s in row["sites"]})
        stream, by = stream_of(f, crates)
        forms = [n for n in (row["on"], row["off"]) if n]
        reads = [s for s in row["sites"] if s["kind"] == "read"]
        lists = [s for s in row["sites"] if s["kind"] == "list"]
        acc = {n: accepted(verdicts.get(n)) for n in forms}
        when = [dates[(s["file"], s["line"])] for s in row["sites"] if (s["file"], s["line"]) in dates]
        oldest = min(when) if when else None
        form = "both" if row["on"] and row["off"] else ("kill" if row["off"] else "opt-in")
        pl = next((play_look[n] for n in forms if n in play_look), None)
        entry = {
            "feature": f,
            "on": row["on"],
            "off": row["off"],
            "form": form,
            "stream": stream,
            "stream_by": by,
            "crates": crates,
            "play_look_default": None if pl is None else ("on" if pl else "off"),
            "added": oldest[0] if oldest else None,
            "added_commit": oldest[1] if oldest else None,
            "sites": len(row["sites"]),
            "read_sites": len(reads),
            "first_site": f"{row['sites'][0]['file']}:{row['sites'][0]['line']}",
            "parser": {n: (None if not verdicts.get(n) else {k: verdicts[n][k]["verdict"] for k in ("main", "main_play_look", "play", "net", "ui") if k in verdicts[n]}) for n in forms},
        }
        status = []
        if census:
            if all(v is False for v in acc.values()):
                if set(forms) <= INTERCEPTS:
                    status.append("mode")
                elif set(crates) <= OTHER_BINARIES or set(forms) <= OTHER_PROGRAM_NAMES or all(x["kind"] == "arg" for x in row["sites"]):
                    status.append("other_program")
                    census_rows["other_program"].append(entry)
                else:
                    status.append("refused")
                    census_rows["refused"].append(entry)
            elif not reads and not lists:
                status.append("accepted_unread")
                census_rows["accepted_unread"].append(entry)
        entry["status"] = status
        rows.append(entry)

    if census:
        for name, where in sorted(docs.items()):
            v = verdicts.get(name)
            if v and accepted(v) is False and name not in INTERCEPTS and name not in OTHER_PROGRAM_NAMES:
                census_rows["documented_refused"].append({"name": name, "docs": where[:3], "in_code": name in sites})

    commit = git("rev-parse", "--short=8", "HEAD").strip() if files is None else "test"
    reg = {
        "generated_by": "native/tools/switch_registry.py build",
        "commit": commit,
        "census_ran": bool(census),
        "note": "added = author date of the oldest non-test line naming the switch (git blame: a later edit of that line moves it later). stream_by name/crate is a keyword rule, not an owner's assignment. play_look_default comes from eo-app's play_look_defaults; tiers set fields, not names, and are not listed yet.",
        "counts": {
            "features": len(rows),
            "names": sum(1 for r in rows for n in (r["on"], r["off"]) if n),
            "kill_only": sum(r["form"] == "kill" for r in rows),
            "opt_in_only": sum(r["form"] == "opt-in" for r in rows),
            "both_forms": sum(r["form"] == "both" for r in rows),
            "play_look_on": sum(r["play_look_default"] == "on" for r in rows),
            "refused": len(census_rows["refused"]),
            "other_program": len(census_rows["other_program"]),
            "accepted_unread": len(census_rows["accepted_unread"]),
            "documented_refused": len(census_rows["documented_refused"]),
        },
        "by_stream": {s: sum(r["stream"] == s for r in rows) for s in sorted({r["stream"] for r in rows})},
        "switches": rows,
    }
    return reg, census_md(reg, census_rows)


def census_md(reg: dict, c: dict) -> str:
    out = [
        "# Inert switch census (static, plan QA12)",
        "",
        f"Generated by `native/tools/switch_registry.py build` at `{reg['commit']}`. Do not edit by hand.",
        "",
        f"{reg['counts']['features']} features, {reg['counts']['names']} names. "
        f"Refused by every eo-app parser: {len(c['refused'])} (and {len(c['other_program'])} that belong to another program). Taken but read by nothing: {len(c['accepted_unread'])}. "
        f"Named in a README and refused: {len(c['documented_refused'])}.",
        "",
        "A refused switch's code cannot be reached from eo-app's command line (it may serve another binary: the crates are listed). "
        "A switch taken and read by nothing changes nothing (it may be read through a list the scan cannot follow; each is to be checked by a matched on/off pair, the dynamic half of QA12).",
        "",
        "## Refused by every parser",
        "",
        "| Feature | Forms | Crates | First site |",
        "| --- | --- | --- | --- |",
    ]
    for e in c["refused"]:
        out.append(f"| {e['feature']} | {' '.join(n for n in (e['on'], e['off']) if n)} | {', '.join(e['crates'])} | `{e['first_site']}` |")
    out += ["", "## Another program's argument", "", "Names only `eo-server` reads, or eo-app passes to another program. Not eo-app switches.", "",
            "| Feature | Forms | First site |", "| --- | --- | --- |"]
    for e in c["other_program"]:
        out.append(f"| {e['feature']} | {' '.join(n for n in (e['on'], e['off']) if n)} | `{e['first_site']}` |")
    out += ["", "## Taken but read by nothing", "", "| Feature | Forms | First site |", "| --- | --- | --- |"]
    for e in c["accepted_unread"]:
        out.append(f"| {e['feature']} | {' '.join(n for n in (e['on'], e['off']) if n)} | `{e['first_site']}` |")
    out += ["", "## Named in a README and refused", "", "| Name | Where | In code |", "| --- | --- | --- |"]
    for e in c["documented_refused"]:
        out.append(f"| `{e['name']}` | {', '.join(e['docs'])} | {'yes' if e['in_code'] else 'no'} |")
    return "\n".join(out) + "\n"


def default_eo_app() -> Path:
    return NATIVE / "target" / "release" / "eo-app"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["scan", "build", "check"])
    ap.add_argument("--eo-app", type=Path, default=default_eo_app())
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    a = ap.parse_args(argv)
    if a.cmd == "scan":
        sites = scan()
        print(json.dumps({"names": len(sites), "features": len({feature_of(n) for n in sites})}, indent=1))
        return 0
    if not a.eo_app.exists():
        sys.exit(f"no eo-app at {a.eo_app}: build it first (cargo build --release)")
    reg, md = build(a.eo_app)
    if a.cmd == "build":
        a.out.mkdir(parents=True, exist_ok=True)
        (a.out / "switches.json").write_text(json.dumps(reg, indent=1) + "\n")
        (a.out / "inert-census.md").write_text(md)
        print(json.dumps(reg["counts"], indent=1))
        return 0
    old = json.loads((a.out / "switches.json").read_text())
    stale = [k for k in ("counts", "switches") if old.get(k) != reg.get(k)]
    if stale:
        print(f"registry stale ({', '.join(stale)}): run switch_registry.py build", file=sys.stderr)
        return 1
    print("registry fresh")
    return 0


if __name__ == "__main__":
    sys.exit(main())
