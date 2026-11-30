#!/usr/bin/env python3
"""Orchestrator: build all 8 standalone fresh produce, bakery, and deli GLBs,
512x512 RGBA8 PBR texture sets, and `.provenance.json` files for Bay Market.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python-exit-code 1 --python scripts/blender-buildings/supermarket/assets/fresh/build_all_fresh.py
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import fresh_geom as fg
import build_produce_crates as produce
import build_bakery_deli as bakery


def build_all(out_dir: Path = fg.OUT_DIR) -> list[dict[str, Any]]:
    results = []
    results.extend(produce.build_all_produce_crates(out_dir=out_dir))
    results.extend(bakery.build_all_bakery_deli(out_dir=out_dir))
    return results


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="Build all 8 Bay Market fresh produce/bakery/deli assets.")
    ap.add_argument("--out", type=Path, default=fg.OUT_DIR, help="Output directory for GLBs, PNGs, and provenance.")
    args = ap.parse_args(argv)

    res = build_all(out_dir=args.out)
    total_tris = sum(r["triangles"] for r in res)
    print(f"\n=== Bay Market Fresh Goods Built ({len(res)} assets, {total_tris} total unique tris) ===")
    for r in res:
        print(f"  - {r['name']:26s} | {r['triangles']:4d} tris | bounds={r['bounds_m']} | mats={r['materials']}")


if __name__ == "__main__":
    main()
