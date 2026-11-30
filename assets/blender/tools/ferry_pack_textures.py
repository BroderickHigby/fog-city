"""Pack the final single-buffer Ferry GLB for the native Three.js WebP loader.

Only embedded, unprofiled 8-bit PNGs are candidates. For each texture, take the
smaller lossless representation after checking every RGBA byte. Keep image and
buffer-view indices stable, including texture samplers shared by many materials.
"""
from io import BytesIO
import json
from pathlib import Path
import struct
import sys
from tempfile import NamedTemporaryFile

from PIL import Image


EXTENSION = "EXT_texture_webp"


def smaller_webp(png):
    if len(png) < 4096 or png[24] != 8:
        return None
    with Image.open(BytesIO(png)) as source:
        if source.format != "PNG" or source.info.keys() - {"transparency"}:
            return None
        rgba = source.convert("RGBA")
    encoded = BytesIO()
    rgba.save(encoded, format="WEBP", lossless=True, method=6, exact=True)
    webp = encoded.getvalue()
    if len(webp) + 96 >= len(png):
        return None
    with Image.open(BytesIO(webp)) as check:
        if check.size != rgba.size or check.convert("RGBA").tobytes() != rgba.tobytes():
            raise ValueError("WebP changed the decoded texture")
    return webp


def pack(path, destination):
    raw = path.read_bytes()
    magic, version, length, json_size, json_type = struct.unpack_from("<4sIII4s", raw)
    if (magic, version, length, json_type) != (b"glTF", 2, len(raw), b"JSON"):
        raise ValueError("Expected a glTF 2 binary with a JSON header")
    doc = json.loads(raw[20:20 + json_size])
    bin_size, bin_type = struct.unpack_from("<I4s", raw, 20 + json_size)
    binary = memoryview(raw)[28 + json_size:]
    if bin_type != b"BIN\x00" or len(binary) != bin_size or len(doc["buffers"]) != 1:
        raise ValueError("Expected one embedded Ferry binary buffer")

    replacements = {}
    packed_images = set()
    views = doc["bufferViews"]
    for index, image in enumerate(doc["images"]):
        if image["mimeType"] != "image/png":
            continue
        view_id = image["bufferView"]
        view = views[view_id]
        start = view.get("byteOffset", 0)
        png = bytes(binary[start:start + view["byteLength"]])
        webp = smaller_webp(png)
        if webp is not None:
            image["mimeType"] = "image/webp"
            replacements[view_id] = webp
            packed_images.add(index)

    if not packed_images:
        if path != destination:
            destination.write_bytes(raw)
        return
    for texture in doc["textures"]:
        if texture.get("source") in packed_images:
            source = texture.pop("source")
            texture.setdefault("extensions", {})[EXTENSION] = {"source": source}
    for key in ("extensionsUsed", "extensionsRequired"):
        names = doc.setdefault(key, [])
        if EXTENSION not in names:
            names.append(EXTENSION)

    packed = bytearray()
    for index, view in enumerate(views):
        start = view.get("byteOffset", 0)
        payload = replacements.get(index, binary[start:start + view["byteLength"]])
        packed.extend(bytes(-len(packed) % 4))
        view.update(byteOffset=len(packed), byteLength=len(payload))
        packed.extend(payload)
    packed.extend(bytes(-len(packed) % 4))
    doc["buffers"][0]["byteLength"] = len(packed)
    description = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    description += b" " * (-len(description) % 4)
    with NamedTemporaryFile(dir=destination.parent, delete=False) as temporary:
        tmp = Path(temporary.name)
    try:
        with tmp.open("wb") as output:
            output.write(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(description) + len(packed),
                                     len(description), b"JSON"))
            output.write(description)
            output.write(struct.pack("<I4s", len(packed), b"BIN\x00"))
            output.write(packed)
        tmp.chmod(path.stat().st_mode & 0o777)
        tmp.replace(destination)
    finally:
        tmp.unlink(missing_ok=True)
    print(f"Ferry textures: {len(packed_images)} lossless WebPs, {len(raw):,} -> {destination.stat().st_size:,} bytes")


if __name__ == "__main__":
    source = Path(sys.argv[1])
    pack(source, Path(sys.argv[2]) if len(sys.argv) > 2 else source)
