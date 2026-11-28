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
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


import common  # noqa: E402
from PIL import Image  # noqa: E402
import photoref_lib as pl  # noqa: E402

EXT = {"image/jpeg": ".jpg", "image/png": ".png"}


PAUSE_S = {"upload.wikimedia.org": 6.0}  # seconds between downloads per host (Wikimedia rate-limits originals)
_last = {}


def fetch(url, dst, attempts=5):
    """One download, paced per host; 429 and 5xx back off (Retry-After honoured)."""
    import urllib.error
    host = urllib.parse.urlparse(url).hostname or ""
    for k in range(attempts):
        wait = PAUSE_S.get(host, 1.0) - (time.time() - _last.get(host, 0.0))
        if wait > 0:
            time.sleep(wait)
        _last[host] = time.time()
        try:
            return _fetch_once(url, dst)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or k == attempts - 1:
                raise
            ra = e.headers.get("Retry-After") if e.headers else None
            time.sleep(float(ra) if ra and ra.isdigit() else 30 * 2 ** k)


def _fetch_once(url, dst):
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


def rendition_url(original, width):
    """Wikimedia's standard-width rendition of an original (`.../commons/a/ab/Name.jpg` -> `.../commons/thumb/a/ab/Name.jpg/3840px-Name.jpg`): the size Wikimedia asks automated clients to fetch."""
    head, name = original.split("?", 1)[0].rsplit("/", 1)  # the API's URLs carry a tracking query
    i = head.index("/commons/") + len("/commons/")
    return f"{head[:i]}thumb/{head[i:]}/{name}/{width}px-{name}"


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
    ap.add_argument("--rendition", type=int, default=0, help="a Wikimedia standard width (e.g. 3840): originals wider than it come as that rendition (no SHA-1 check then)")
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
        url = p["url"]
        if a.rendition and p["source"] == "wikimedia-commons" and (p.get("width") or 0) > a.rendition and p.get("original_url"):
            url = rendition_url(p["original_url"], a.rendition)
            p.update({"url": url, "url_is_original": False, "rendition_px": a.rendition})
        try:
            ctype, n = fetch(url, tmp)
            size = check_image(tmp, ctype)
            if p.get("url_is_original") and p.get("original_sha1"):
                import hashlib
                with open(tmp, "rb") as f:
                    got = hashlib.sha1(f.read()).hexdigest()
                if got != p["original_sha1"]:
                    raise common.Refused(f"SHA-1 {got} is not the source's {p['original_sha1']}")
            dst = os.path.join(ref, "files", pid + EXT[ctype])
            os.replace(tmp, dst)
            os.chmod(dst, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
            p.update({"status": "downloaded", "file": os.path.relpath(dst, ref), "sha256": common.sha256_file(dst), "bytes": n,
                      "file_size": list(size), "downloaded_at": common.now_iso(), "fetch_error": None})
            ok += 1
            print(f"ok   {pid} {n / 1e6:.2f} MB {size}", flush=True)
        except Exception as e:
            p.update({"status": "failed", "fetch_error": str(e)[:300]})
            bad += 1
            print(f"FAIL {pid}: {e}", flush=True)
            if os.path.exists(tmp):
                os.unlink(tmp)
        pl.save_manifest(man, ref)
    print(f"batch {a.batch}: {ok} downloaded, {bad} failed; folder {incoming} (left for the record)")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
