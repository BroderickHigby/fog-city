"""Optional acquisition for the three committed CC0 material inputs.

Usage: python prepare.py [--from-dir DIRECTORY]
The ordinary Blender build reads the committed lossless WebPs and runs offline.
"""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from urllib.request import urlopen

from PIL import Image

HERE = Path(__file__).resolve().parent
DEST = HERE.parents[2] / "public" / "textures" / "ferry-sandstone"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-dir", type=Path, help="Use previously acquired, unmodified Poly Haven files")
    args = parser.parse_args()
    manifest = json.loads((HERE / "manifest.json").read_text())
    DEST.mkdir(exist_ok=True, parents=True)
    for entry in manifest["maps"].values():
        source_file = entry["upstreamFile"]
        if args.from_dir:
            raw = (args.from_dir / source_file).read_bytes()
        else:
            with urlopen(manifest["downloadBase"] + source_file, timeout=40) as response:
                raw = response.read()
        if sha256(raw).hexdigest() != entry["upstreamSha256"]:
            raise ValueError(f"{source_file} differs from the credited scan")
        with Image.open(BytesIO(raw)) as decoded:
            rgb = decoded.convert("RGB")
        rgb.info.clear()
        if sha256(rgb.tobytes()).hexdigest() != entry["rgbSha256"]:
            raise ValueError(f"Unexpected decoded RGB for {source_file}")
        encoded = BytesIO()
        rgb.save(encoded, format="WEBP", lossless=True, exact=True, method=6)
        blob = encoded.getvalue()
        if sha256(blob).hexdigest() != entry["webpSha256"]:
            raise ValueError(f"WebP encoder differs from the one recorded for {source_file}")
        with Image.open(BytesIO(blob)) as image:
            if image.convert("RGB").tobytes() != rgb.tobytes():
                raise ValueError(f"Lossless conversion did not preserve {source_file}")
        (DEST / entry["webp"]).write_bytes(blob)


if __name__ == "__main__":
    main()
