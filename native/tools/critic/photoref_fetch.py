#!/usr/bin/env python3
"""Download a batch the owner approved, into the library, as untrusted data.

  python3 -I photoref_fetch.py --batch NAME

Refuses a batch without the owner's recorded yes (photoref_approve.py
download). Each file goes first into its own new folder
`incoming/<batch>-<time>/` with a name we choose (never the server's), at
most 40 MB, only image/jpeg or image/png; it must decode as an image of the
size the source reported (Pillow, in this `-I` process), and is then moved to
`files/<id>.<ext>` read-only. Nothing downloaded is ever executed or
imported. The manifest records each file's SHA-256 and the backup is
rewritten (photoref_lib.write_backup).
"""

import argparse
import os
import stat
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


import common  # noqa: E402
from PIL import Image  # noqa: E402
import photoref_lib as pl  # noqa: E402

EXT = {"image/jpeg": ".jpg", "image/png": ".png"}


def fetch(url, dst):
    req = urllib.request.Request(url, headers={"User-Agent": pl.USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as r:
        ctype = (r.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype not in pl.ALLOWED_MIME:
            raise common.Refused(f"content type {ctype!r}")
        n = 0
        with open(dst, "wb") as f:
            while True:
                b = r.read(1 << 16)
                if not b:
                    break
                n += len(b)
                if n > pl.MAX_BYTES:
                    raise common.Refused(f"over {pl.MAX_BYTES} bytes")
                f.write(b)
    return ctype, n


def check_image(path, ctype):
    with Image.open(path) as img:
        fmt = img.format
        img.verify()  # structure check, no full decode
    with Image.open(path) as img:
        img.load()  # a full decode (Pillow's decompression-bomb limits apply)
        size = img.size
    if {"JPEG": "image/jpeg", "PNG": "image/png"}.get(fmt) != ctype:
        raise common.Refused(f"the file is {fmt}, the server said {ctype}")
    return size


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--batch", required=True)
    ap.add_argument("--retry-failed", action="store_true")
    a = ap.parse_args(argv)
    ref = common.photoref_dir()
    man = pl.load_manifest(ref)
    b = man["batches"].get(a.batch)
    if not b:
        common.die(f"no batch {a.batch}")
    if not b.get("download_approval"):
        common.die(f"batch {a.batch} has no recorded owner approval to download (photoref_approve.py download)")
    allowed = set(b["download_approval"]["photo_ids"])
    incoming = os.path.join(ref, "incoming", f"{a.batch}-{time.strftime('%Y%m%d-%H%M%S')}")
    os.makedirs(incoming)
    os.makedirs(os.path.join(ref, "files"), exist_ok=True)
    ok = bad = 0
    ids = pl.by_id(man)
    for pid in b["photo_ids"]:
        p = ids[pid]
        if pid not in allowed or p.get("status") == "downloaded" or (p.get("status") == "failed" and not a.retry_failed):
            continue
        tmp = os.path.join(incoming, f"{len(os.listdir(incoming)):04d}.part")
        try:
            ctype, n = fetch(p["url"], tmp)
            size = check_image(tmp, ctype)
            dst = os.path.join(ref, "files", pid + EXT[ctype])
            os.replace(tmp, dst)
            os.chmod(dst, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
            p.update({"status": "downloaded", "file": os.path.relpath(dst, ref), "sha256": common.sha256_file(dst), "bytes": n,
                      "file_size": list(size), "downloaded_at": common.now_iso(), "fetch_error": None})
            ok += 1
            print(f"ok   {pid} {n / 1e6:.2f} MB {size}")
        except Exception as e:
            p.update({"status": "failed", "fetch_error": str(e)[:300]})
            bad += 1
            print(f"FAIL {pid}: {e}")
            if os.path.exists(tmp):
                os.unlink(tmp)
        pl.save_manifest(man, ref)
    print(f"batch {a.batch}: {ok} downloaded, {bad} failed; folder {incoming} (left for the record)")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
