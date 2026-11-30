#!/usr/bin/env python3
"""Overpass, the one typeface the Bay Market's labels, signs and channel letters are drawn in.

Overpass 3.0.5 (Copyright 2015 Red Hat, Inc.; SIL Open Font License 1.1, the font being
offered under OFL-1.1 or LGPL-2.1 and used here under OFL-1.1) is not in the repository.
It is the sign art's verified copy: `python3 scripts/setup-assets.py` puts it in the
git-ignored `external/sign-art/` (a worktree reaches it through its `external` link), and
the environment variable the sign art manifest names (`EO_SIGN_ART_ROOT`) points anywhere
else. Every file is checked against the size and SHA-256 that
`native/eo-props/data/sign-art-manifest.json` pins before a glyph is drawn; a missing or
different file stops the build with the reason.

The glyphs rasterised into the textures (and the letters extruded into the storefront
sign) are artwork made with the font, which the OFL leaves to its author; the font files
are never copied into the repository. Each asset drawn with them names Overpass as a
component in its provenance (`provenance_component`), with the files' digests, and the
licence text sits beside the assets (`LICENCE_FILE`).

Importable inside headless Blender and under plain Python 3; Pillow and numpy are only
imported by the helpers that need them.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
from pathlib import Path
from typing import Any, Iterable, Sequence

REPO_ROOT = Path(__file__).resolve().parents[3]
SIGN_ART_MANIFEST = REPO_ROOT / "native" / "eo-props" / "data" / "sign-art-manifest.json"
DEFAULT_SIGN_ART_DIR = REPO_ROOT / "external" / "sign-art"
TEXT_HELPER = Path(__file__).resolve().parent / "market_text.py"

# The weights the sign art ships (the manifest's `overpass-<weight>` entries).
WEIGHTS: tuple[str, ...] = ("regular", "semibold", "bold")
LICENCE_ID = "overpass-licence"
RELEASE_ID = "overpass-release-zip"

# The licence text, copied from the verified LICENSE.md by `write_licence_file`.
LICENCE_FILE = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket" / "bay-market-fonts.LICENSE.txt"


def _manifest() -> dict[str, Any]:
    try:
        return json.loads(SIGN_ART_MANIFEST.read_text(encoding="utf-8"))
    except OSError as exc:
        raise SystemExit(f"[market_fonts] cannot read {SIGN_ART_MANIFEST}: {exc}") from exc


def _entries() -> dict[str, dict[str, Any]]:
    return {e["id"]: e for e in _manifest().get("files", []) if isinstance(e, dict) and "id" in e}


def root_env() -> str:
    """The environment variable that relocates the sign art (the manifest's `rootEnv`)."""
    return str(_manifest().get("rootEnv") or "EO_SIGN_ART_ROOT")


def sign_art_dir() -> Path:
    """`$EO_SIGN_ART_ROOT`, else the repository's `external/sign-art`."""
    env = os.environ.get(root_env())
    return Path(env) if env else DEFAULT_SIGN_ART_DIR


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


_VERIFIED: dict[str, Path] = {}


def _verified_path(entry_id: str) -> Path:
    """The file the manifest entry `entry_id` names, after checking its size and SHA-256."""
    if entry_id in _VERIFIED:
        return _VERIFIED[entry_id]
    entry = _entries().get(entry_id)
    if entry is None:
        raise SystemExit(f"[market_fonts] {SIGN_ART_MANIFEST.name} has no '{entry_id}' entry")
    path = sign_art_dir() / entry["path"]
    if not path.is_file():
        raise SystemExit(
            f"[market_fonts] Overpass is missing: {path} not found. Run `python3 scripts/setup-assets.py` "
            f"(it fetches the sign art into external/sign-art) or set {root_env()} to a folder that holds it."
        )
    size = path.stat().st_size
    digest = _sha256(path)
    if size != int(entry["bytes"]) or digest != entry["sha256"]:
        raise SystemExit(
            f"[market_fonts] {path} is not the pinned Overpass file: {size} B sha256 {digest}, "
            f"expected {entry['bytes']} B sha256 {entry['sha256']} ({SIGN_ART_MANIFEST.name})"
        )
    _VERIFIED[entry_id] = path
    return path


def font_path(weight: str) -> Path:
    """The verified Overpass TrueType file for `weight` (regular, semibold or bold)."""
    if weight not in WEIGHTS:
        raise ValueError(f"Overpass weight '{weight}' is not one of {WEIGHTS}")
    return _verified_path(f"overpass-{weight}")


def font_paths() -> dict[str, str]:
    """`{weight: path}` for every weight, verified; handed to the Pillow subprocesses."""
    return {w: str(font_path(w)) for w in WEIGHTS}


def licence_path() -> Path:
    return _verified_path(LICENCE_ID)


def provenance_component(weights: Iterable[str] = WEIGHTS, used: str = "") -> dict[str, Any]:
    """The `components[]` entry naming Overpass in an asset's provenance: source, licence and
    the digest of every font file the asset was drawn with (read from the sign art manifest
    and checked against the files)."""
    entries = _entries()
    wanted = [w for w in WEIGHTS if w in set(weights)]
    if not wanted:
        raise ValueError("provenance_component needs at least one Overpass weight")
    files = []
    for w in wanted:
        font_path(w)
        e = entries[f"overpass-{w}"]
        files.append({
            "file": Path(e["path"]).name,
            "archiveEntry": e.get("archiveEntry", ""),
            "bytes": int(e["bytes"]),
            "sha256": e["sha256"],
        })
    licence = entries[LICENCE_ID]
    licence_path()
    release = entries.get(RELEASE_ID, {})
    comp: dict[str, Any] = {
        "name": "Overpass 3.0.5",
        "kind": "font",
        "copyright": "Copyright 2015 Red Hat, Inc.",
        "license": "OFL-1.1",
        "licenseNote": licence.get("licence", ""),
        "licenseUrl": licence.get("licenceUrl", ""),
        "licenseFile": "/" + LICENCE_FILE.relative_to(REPO_ROOT / "public").as_posix(),
        "source": release.get("source", entries[f"overpass-{wanted[0]}"].get("source", "")),
        "url": release.get("url", entries[f"overpass-{wanted[0]}"].get("url", "")),
        "files": files,
        "shipped": False,
    }
    if used:
        comp["used"] = used
    return comp


def write_licence_file() -> Path:
    """Write the OFL text beside the assets, copied from the verified Overpass LICENSE.md."""
    src = licence_path()
    entry = _entries()[LICENCE_ID]
    body = "\n".join(line.rstrip() for line in src.read_text(encoding="utf-8").splitlines()).strip("\n")
    header = (
        "Bay Market textures and signs: font licence\n"
        "\n"
        "The labels, price tags, signs and menus in this folder's textures, and the letters of\n"
        "parts/storefront-sign.glb, are drawn in Overpass 3.0.5 (Copyright 2015 Red Hat, Inc.),\n"
        "used under the SIL Open Font License 1.1 (Overpass is offered under OFL-1.1 or\n"
        "LGPL-2.1). The font files are not included; each asset's provenance lists the ones\n"
        "it was drawn with and their SHA-256.\n"
        "\n"
        f"Source  : {entry.get('url', '')}\n"
        f"          ({entry.get('archiveEntry', '')}, reproduced below; only the trailing\n"
        "          spaces at the ends of its lines are removed)\n"
        f"SHA-256 : {entry['sha256']}\n"
        "\n"
        "----------------------------------------------------------------------\n"
    )
    text = header + body
    if not text.endswith("\n"):
        text += "\n"
    LICENCE_FILE.write_text(text, encoding="utf-8")
    return LICENCE_FILE


def pil_font(weight: str, size: float):
    """A Pillow FreeType font of the verified Overpass `weight` at `size` px."""
    from PIL import ImageFont

    return ImageFont.truetype(str(font_path(weight)), max(1, int(round(size))))


def render_text_lines(
    width: int,
    height: int,
    lines: Sequence[tuple[str, str, float, float, tuple[float, float, float]]],
    max_width_frac: float = 0.80,
):
    """Rasterise centred lines of Overpass into a `(height, width, 4)` float32 RGBA array
    (top-down, straight alpha), for scripts that run in Blender's Python without Pillow.

    Each line is `(text, weight, size_px, y_centre_frac, (r, g, b))`; a line wider than
    `width * max_width_frac` is set smaller to fit. Pillow runs in a subprocess
    (`market_common.pillow_python()`), drawing with `market_text.py`.
    """
    import numpy as np

    try:
        import market_common as mc  # noqa: WPS433

        python = mc.pillow_python()
    except ImportError:
        python = os.environ.get("EO_PILLOW_PYTHON") or "python3"
    job = {
        "width": int(width),
        "height": int(height),
        "max_width_frac": float(max_width_frac),
        "fonts": font_paths(),
        "lines": [[str(t), str(w), float(s), float(y), [float(c) for c in rgb]] for t, w, s, y, rgb in lines],
    }
    proc = subprocess.run(
        [python, str(TEXT_HELPER)],
        input=json.dumps(job).encode("utf-8"),
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"market_text.py failed:\n{proc.stderr.decode('utf-8', 'replace')}")
    raw = proc.stdout
    if len(raw) != width * height * 4:
        raise RuntimeError(f"market_text.py returned {len(raw)} bytes, expected {width * height * 4}")
    arr = np.frombuffer(raw, dtype=np.uint8).reshape((height, width, 4)).astype(np.float32) / 255.0
    return arr
