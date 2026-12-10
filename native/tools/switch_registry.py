#!/usr/bin/env python3
"""The switch registry and its inert census (plan steps EN12 and QA12).

One table, generated from committed code, of every command-line switch the
game's crates name: its on and off forms, the crates and files that name it,
whether any line outside a parser reads it, the stream it belongs to, the
date and commit of the oldest line naming it, whether the play look turns it
on, and what each of eo-app's parsers says about each form.

    python3 native/tools/switch_registry.py scan              # sources only, no eo-app
    python3 native/tools/switch_registry.py build [--eo-app PATH]
    python3 native/tools/switch_registry.py check             # static: no eo-app (CI)
    python3 native/tools/switch_registry.py check --census [--eo-app PATH]

`build` writes `native/tools/registry/switches.json` (the registry) and
`native/tools/registry/inert-census.md` (QA12's static census). It refuses
to run while a crate's sources have uncommitted changes, so the registry is
always made from code that a commit holds. A row's `added` and
`added_commit` are kept from the tracked registry once written (git blame
moves them later whenever the line is edited); a new switch takes them from
git blame. The registry stores no line numbers, so an edit that only moves
lines does not make it stale.

`check` rebuilds the registry from the working tree's sources with the
parser verdicts the tracked registry records, and fails when:
- a switch named in code is not in the registry, or a row names none;
- a row's forms, crates, files, reader, stream or status differ from a
  fresh scan (the status is recomputed from the recorded verdicts);
- a row has no `added` date, or (in a full clone) its `added_commit` is
  not a commit of the repository;
- the census page differs from a fresh build.
With `--census` it also asks a built eo-app (`--switch-census`) about every
name and fails when a parser's verdict or a play-look default differs from
the recorded one. eo-app's test `switch_census_registry_matches_the_parsers`
does the same from inside the binary, so CI checks the verdicts too.

How a name is found (non-test code under `native/*/src` only):
- a string literal `"--name"`;
- a bare name passed to a switch helper (`last_switch("lot-cars")`,
  `group_switch(sub, group)`, `opt_street_switch`, `on_unless_off`,
  `last_switch_in`), which reads `--name` and `--no-name`;
- a bare name in a `(name, CONST)` row or a `[&str; N]` list of a const
  whose name ends in `SWITCHES` (other const tables, such as the bench's
  pass list, hold names that are not switches).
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
CONST_LIST = re.compile(r"\b(?:const|static)\s+([A-Z0-9_]+)\s*:\s*&?\[")

# The stream of a switch: by the words of its name first, then by its crate. A
# word matches a whole word of the name (`age` is not in `agent-density`), with
# an optional plural s; a pair of words matches two words in a row.
NAME_STREAMS = [
    ("VG", "tree leaf leaves lawn grass flora foliage crown canopy shrub plant sward arbor arbor2 turf hedge bark vegetation veg"),
    ("WA", "water ocean sea surf underwater kelp reef wave tide intertidal dive swim coastal bathymetry"),
    ("SK", "sky cloud fog aerosol cirrus haze weather rain wet drizzle cumulus moon star season daylight photo-date"),
    ("LI", "light lamp shade gi screen-gi shadow bounce probe glow emissive dark sun ambient occluder ao rt reflect reflection path-trace"),
    ("CA", "camera exposure tonemap tone bloom taa dof lens meter white-balance cine grade optics vignette colour color sharpen post"),
    ("CH", "npc crowd people person dog pigeon bird hero character skin hair cloth animal fauna beaver agent"),
    ("LF", "traffic signal crossing pedestrian-life street-life litter"),
    ("VH", "car vehicle wheel bicycle bike-ride boat rail train tram streetcar subway station ferry bus"),
    ("ST", "street kerb curb sidewalk crosswalk paving lane asphalt road pavement plaza driveway bikeway parking stall setts aggregate marking bridge-deck deck"),
    ("BU", "house garage kit facade wall roof stucco window glass building pane joinery interior room door porch market supermarket gas-station bridge tunnel pylon tower landmark"),
    ("AU", "audio sound sfx music radio"),
    ("GA", "map hud ui menu settings play fly-mode photo-mode prompt panel"),
    ("PF", "bench perf occlusion draw cull pace frame budget upload submit thread indirect lod cache streaming vsync quality tier"),
    ("TE", "terrain ground hill rock outcrop relief elevation farshore shore cliff sand beach"),
    ("SU", "pbr cc0 material texture decal patina grime age aged crack stain matte uv0"),
]
NAME_STREAM_RES = [
    (s, re.compile(r"(?:^|-)(?:" + "|".join(re.escape(w) for w in words.split()) + r")s?(?:-|$)")) for s, words in NAME_STREAMS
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
        switch_list = False  # the open const list's name ends in SWITCHES
        for no, line in non_test_lines(text):
            code = line.split("//", 1)[0] if not line.lstrip().startswith("//") else ""
            if not code.strip():
                continue
            cl = CONST_LIST.search(code)
            if cl:
                in_list = True
                switch_list = cl.group(1).endswith("SWITCHES")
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
            if switch_list and re.search(r"[A-Z0-9_]*SWITCHES\s*:\s*\[&str", code):
                # a `[&str; N]` list of bare names a helper reads (`SHORE_GROUND_SWITCHES`)
                for b in BARE.finditer(code.split("=", 1)[-1]):
                    for form in (f"--{b.group(1)}", f"--no-{b.group(1)}"):
                        sites[form].append({"file": rel, "line": no, "crate": crate, "kind": "list"})
            if switch_list:
                for m in NAME_BIT_ROW.finditer(code):
                    for form in (f"--{m.group(1)}", f"--no-{m.group(1)}"):
                        sites[form].append({"file": rel, "line": no, "crate": crate, "kind": "list"})
            if in_list and "];" in code:
                in_list = switch_list = False
    # a prefix reader (`a.strip_prefix("--map-palette-")`) reads every name under it
    for prefix, where in prefixes:
        for name in list(sites):
            if name.startswith(prefix) and name != prefix.rstrip("-"):
                sites[name].append({**where, "kind": "read"})
    return {k: v for k, v in sorted(sites.items())}


def feature_of(name: str) -> str:
    return name[len("--no-"):] if name.startswith("--no-") else name[2:]


def stream_of(feature: str, crates: list[str]) -> tuple[str, str]:
    for stream, pat in NAME_STREAM_RES:
        if pat.search(feature):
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


PARSERS = ("main", "main_play_look", "play", "net", "ui")


def accepted(c: dict | None) -> bool | None:
    if not c:
        return None
    if "skipped" in c:
        return True
    return any(c[k]["verdict"] in ("accepted", "error") for k in PARSERS if k in c)


def recorded_census(reg: dict) -> dict:
    """The census the tracked registry records, in `--switch-census`'s shape (for `check`)."""
    names, play_look = [], []
    for r in reg.get("switches", []):
        for n, v in (r.get("parser") or {}).items():
            if v is None:
                continue
            names.append({"name": n, "skipped": "ends the process"} if v == {} else {"name": n, **{k: {"verdict": x} for k, x in v.items()}})
        if r.get("play_look_default") is not None:
            play_look.append({"on": r["on"] or r["off"], "off": r["off"] or r["on"], "on_in_play_look": r["play_look_default"] == "on"})
    for d in reg.get("documented", []):
        if d.get("parser") is not None:
            names.append({"name": d["name"], **{k: {"verdict": x} for k, x in d["parser"].items()}})
    return {"names": names, "play_look_defaults": play_look}


def uncommitted_sources() -> list[str]:
    """Crate sources with changes no commit holds (tracked or not)."""
    out = git("status", "--porcelain", "--", "native")
    return [ln[3:] for ln in out.splitlines() if re.match(r"native/eo-[^/]+/src/.*\.rs$", ln[3:])]


def build(eo_app: Path | None, files: list[Path] | None = None, census: dict | None = None, old: dict | None = None) -> tuple[dict, str]:
    """The registry and the census page. `old` is the tracked registry: its rows keep their
    `added` and `added_commit`. With files given (tests), no git and no README is read."""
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
    kept = {r["feature"]: r for r in (old or {}).get("switches", []) if r.get("added") and (r.get("added_commit") or "0").strip("0")}

    feats: dict[str, dict] = {}
    for name in sorted(set(sites)):
        f = feature_of(name)
        feats.setdefault(f, {"feature": f, "on": None, "off": None, "sites": []})
        feats[f]["off" if name.startswith("--no-") else "on"] = name
        for s in sites[name]:
            feats[f]["sites"].append({**s, "form": name})
    new = [f for f in feats if f not in kept]
    if files is None and new:
        dates = blame_dates({f: feats[f]["sites"] for f in new})
    else:
        dates = {}

    rows = []
    census_rows = {"refused": [], "other_program": [], "accepted_unread": [], "documented_refused": []}
    for f, row in sorted(feats.items()):
        crates = sorted({s["crate"] for s in row["sites"]})
        stream, by = stream_of(f, crates)
        forms = [n for n in (row["on"], row["off"]) if n]
        reads = [s for s in row["sites"] if s["kind"] == "read"]
        lists = [s for s in row["sites"] if s["kind"] == "list"]
        acc = {n: accepted(verdicts.get(n)) for n in forms}
        if f in kept:
            added, added_commit = kept[f]["added"], kept[f].get("added_commit")
        else:
            when = [dates[(s["file"], s["line"])] for s in row["sites"] if (s["file"], s["line"]) in dates]
            when = [w for w in when if w[1] != "00000000"]  # git blame's mark for an uncommitted line
            added, added_commit = min(when) if when else (None, None)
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
            "files": sorted({s["file"] for s in row["sites"]}),
            "read": bool(reads or lists),
            "play_look_default": None if pl is None else ("on" if pl else "off"),
            "added": added,
            "added_commit": added_commit,
            "parser": {n: (None if not verdicts.get(n) else {k: verdicts[n][k]["verdict"] for k in PARSERS if k in verdicts[n]}) for n in forms},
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

    documented = []
    for name, where in sorted(docs.items()):
        if name in sites:
            continue
        v = verdicts.get(name)
        # the documents that name it, never their line numbers (any edit above would move them)
        documented.append({"name": name, "docs": sorted({w.split(":")[0] for w in where}), "parser": None if not v else {k: v[k]["verdict"] for k in PARSERS if k in v}})
    if census:
        for name, where in sorted(docs.items()):
            v = verdicts.get(name)
            if v and accepted(v) is False and name not in INTERCEPTS and name not in OTHER_PROGRAM_NAMES:
                census_rows["documented_refused"].append({"name": name, "docs": sorted({w.split(":")[0] for w in where}), "in_code": name in sites})

    reg = {
        "generated_by": "native/tools/switch_registry.py build",
        "census_ran": bool(census),
        "note": "Generated from committed code; no line numbers are stored. added = author date of the oldest non-test line naming the switch when the row was first written, kept after (git blame moves it later whenever a line is edited). stream_by name/crate is a keyword rule, not an owner's assignment. play_look_default comes from eo-app's play_look_defaults; tiers set fields, not names, and are not listed yet. documented: names a README gives that no code names.",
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
        "documented": documented,
    }
    return reg, census_md(reg, census_rows)


def census_md(reg: dict, c: dict) -> str:
    def first_file(e):
        return e["files"][0] if e["files"] else ""

    out = [
        "# Inert switch census (static, plan QA12)",
        "",
        "Generated by `native/tools/switch_registry.py build`; `check` fails when it is stale. Do not edit by hand.",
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
        "| Feature | Forms | Crates | First file |",
        "| --- | --- | --- | --- |",
    ]
    for e in c["refused"]:
        out.append(f"| {e['feature']} | {' '.join(n for n in (e['on'], e['off']) if n)} | {', '.join(e['crates'])} | `{first_file(e)}` |")
    out += ["", "## Another program's argument", "", "Names only `eo-server` reads, or eo-app passes to another program. Not eo-app switches.", "",
            "| Feature | Forms | First file |", "| --- | --- | --- |"]
    for e in c["other_program"]:
        out.append(f"| {e['feature']} | {' '.join(n for n in (e['on'], e['off']) if n)} | `{first_file(e)}` |")
    out += ["", "## Taken but read by nothing", "", "| Feature | Forms | First file |", "| --- | --- | --- |"]
    for e in c["accepted_unread"]:
        out.append(f"| {e['feature']} | {' '.join(n for n in (e['on'], e['off']) if n)} | `{first_file(e)}` |")
    out += ["", "## Named in a README and refused", "", "| Name | Where | In code |", "| --- | --- | --- |"]
    for e in c["documented_refused"]:
        out.append(f"| `{e['name']}` | {', '.join(e['docs'])} | {'yes' if e['in_code'] else 'no'} |")
    return "\n".join(out) + "\n"


def default_eo_app() -> Path:
    return NATIVE / "target" / "release" / "eo-app"


def is_shallow() -> bool:
    return git("rev-parse", "--is-shallow-repository").strip() == "true"


def commit_exists(c: str) -> bool:
    return subprocess.run(["git", "cat-file", "-e", f"{c}^{{commit}}"], cwd=ROOT, capture_output=True).returncode == 0


def compare(old: dict, reg: dict, old_md: str | None = None, md: str | None = None) -> list[str]:
    """What differs between the tracked registry and a fresh build, row by row."""
    errs = []
    a = {r["feature"]: r for r in old.get("switches", [])}
    b = {r["feature"]: r for r in reg["switches"]}
    for f in sorted(set(b) - set(a)):
        errs.append(f"{f}: named in code ({', '.join(b[f]['files'][:2])}) and not in the registry")
    for f in sorted(set(a) - set(b)):
        errs.append(f"{f}: in the registry and named by no code")
    for f in sorted(set(a) & set(b)):
        for k in b[f]:
            if a[f].get(k) != b[f][k]:
                errs.append(f"{f}: {k} recorded {a[f].get(k)!r}, now {b[f][k]!r}")
    for k in ("counts", "by_stream", "documented"):
        if old.get(k) != reg.get(k):
            errs.append(f"{k} recorded {old.get(k)!r}, now {reg.get(k)!r}")
    if old_md is not None and old_md != md:
        errs.append("inert-census.md differs from a fresh build")
    return errs


def check(out_dir: Path, eo_app: Path | None) -> list[str]:
    old = json.loads((out_dir / "switches.json").read_text())
    census = run_census(eo_app, sorted({n for r in old["switches"] for n in (r["on"], r["off"]) if n} | {d["name"] for d in old.get("documented", [])})) if eo_app else recorded_census(old)
    reg, md = build(None, census=census, old=old)
    old_md = (out_dir / "inert-census.md").read_text() if (out_dir / "inert-census.md").exists() else ""
    errs = compare(old, reg, old_md, md)
    for r in old["switches"]:
        if not r.get("added"):
            errs.append(f"{r['feature']}: no added date (built from uncommitted code?)")
    if not is_shallow():
        for c in sorted({r["added_commit"] for r in old["switches"] if r.get("added_commit")}):
            if not commit_exists(c):
                errs.append(f"added_commit {c} is not a commit of this repository")
    return errs


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["scan", "build", "check"])
    ap.add_argument("--eo-app", type=Path, default=default_eo_app())
    ap.add_argument("--census", action="store_true", help="check: also ask a built eo-app about every name")
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    a = ap.parse_args(argv)
    if a.cmd == "scan":
        sites = scan()
        print(json.dumps({"names": len(sites), "features": len({feature_of(n) for n in sites})}, indent=1))
        return 0
    if a.cmd == "check":
        if a.census and not a.eo_app.exists():
            sys.exit(f"no eo-app at {a.eo_app}: build it first (cargo build --release)")
        errs = check(a.out, a.eo_app if a.census else None)
        for e in errs[:60]:
            print(e, file=sys.stderr)
        if errs:
            print(f"registry stale: {len(errs)} differences; commit the code, then run switch_registry.py build", file=sys.stderr)
            return 1
        print("registry fresh" + (" (parser verdicts asked of eo-app)" if a.census else " (static; parser verdicts as recorded)"))
        return 0
    dirty = uncommitted_sources()
    if dirty:
        sys.exit(f"uncommitted crate sources ({len(dirty)}, first {dirty[0]}): commit them first, so the registry describes a commit")
    if not a.eo_app.exists():
        sys.exit(f"no eo-app at {a.eo_app}: build it first (cargo build --release)")
    old_path = a.out / "switches.json"
    old = json.loads(old_path.read_text()) if old_path.exists() else None
    reg, md = build(a.eo_app, old=old)
    missing = [r["feature"] for r in reg["switches"] if not r["added"]]
    if missing:
        sys.exit(f"{len(missing)} switches with no committed line ({missing[:5]}): commit them first")
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "switches.json").write_text(json.dumps(reg, indent=1) + "\n")
    (a.out / "inert-census.md").write_text(md)
    print(json.dumps(reg["counts"], indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
