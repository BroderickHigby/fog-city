"""Publish a checked standalone waterfront build into one or more existing local previews."""
import argparse
import filecmp
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile


def entry(directory):
    html = (directory / "index.html").read_text()
    return re.search(r'\bsrc="(?:\./)?(assets/game-[\w-]+\.js)"', html)[1]


def copy_changed(source, destination):
    if destination.is_file() and filecmp.cmp(source, destination, shallow=False):
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=destination.parent, prefix=".fog-city-", delete=False) as stream:
        temporary = Path(stream.name)
    try:
        shutil.copy2(source, temporary)
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)


def accepted_visual_review(qa, path):
    """Bind each independent visual decision to the actual two captured runs."""
    review = json.loads(path.read_text())
    for key in ("reference/capture.json", "candidate/capture.json", "comparison/results.json"):
        if review.get("hashes", {}).get(key) != hashlib.sha256((qa / key).read_bytes()).hexdigest():
            return False
    result = json.loads((qa / "comparison/results.json").read_text())
    flagged = {(scene, region) for scene, regions in result["regions"].items()
               for region, details in regions.items() if details["review"]}
    rows = review.get("accepted", [])
    if not flagged or not review.get("reviewer") or not all(row.get("observation") for row in rows):
        return False
    accepted = {(row["scene"], row["region"]) for row in rows}
    if len(rows) != len(flagged) or accepted != flagged:
        return False
    for side in ("reference", "candidate"):
        manifest = json.loads((qa / side / "capture.json").read_text())
        if manifest["entry"] != result[side]:
            return False
        for scene in {scene for scene, _ in flagged}:
            frame = (qa / side / (scene + ".png")).read_bytes()
            if hashlib.sha256(frame).hexdigest() != manifest["views"][scene]["pngSha256"]:
                return False
    return True


def publish(stage, qa, destinations, visual_review=None):
    report = json.loads((qa / "summary.json").read_text())
    checks = report["checks"]
    failures = [(check.get("name"), check["exit"]) for check in checks if check["exit"] != 0]
    if failures == [("Protected image regions", 1)] and visual_review is not None:
        if accepted_visual_review(qa, visual_review):
            failures = []
    if not checks or report["frameReview"] or failures:
        raise ValueError("The captured build has outstanding QA checks")
    def captured(side):
        return json.loads((qa / side / "capture.json").read_text())["entry"].removeprefix("./")

    reference, candidate = captured("reference"), captured("candidate")
    if entry(stage) != candidate or not (stage / candidate).is_file():
        raise ValueError("The staged bundle differs from the QA capture")
    previews = list(dict.fromkeys(path.resolve(strict=True) for path in destinations))
    assets = (stage / "city-assets").resolve(strict=True)
    def verify_preview(preview):
        if entry(preview) not in (reference, candidate):
            raise ValueError(f"Another build is already serving from {preview}")
        if (preview / "city-assets").resolve(strict=True) != assets:
            raise ValueError(f"{preview} uses a different city asset directory")

    for preview in previews:
        verify_preview(preview)
    # Install the hashed bundle and all linked pages before switching the game entry.
    files = [p for p in (stage / "assets").rglob("*") if p.is_file()]
    files += [p for directory in ("landmark-studies", "north-beach") for p in (stage / directory).rglob("*.html")]
    for preview in previews:
        for source in files:
            copy_changed(source, preview / source.relative_to(stage))
        verify_preview(preview)
        copy_changed(stage / "index.html", preview / "index.html")
    return candidate


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", type=Path)
    parser.add_argument("qa", type=Path)
    parser.add_argument("preview", type=Path, nargs="+")
    parser.add_argument("--visual-review", type=Path, help="Independent decisions on intentional visual changes in these captures")
    args = parser.parse_args()
    print("Published", publish(args.stage, args.qa, args.preview, args.visual_review))
