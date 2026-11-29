#!/usr/bin/env python3
"""The owner's two approvals of reference photos, and the library's backup.

  photoref_approve.py download --batch NAME --owner-words "TEXT" [--exclude id,id]
      record the owner's yes to download a batch (after they saw its list)
  python3 -I photoref_approve.py sheet --batch NAME
      an owner-only contact sheet of the downloaded files (numbered, with attribution)
  photoref_approve.py photos --batch NAME --approve 1,2,5 | all --reject 3,4 --owner-words "TEXT"
      per-photo approval (numbers from the sheet, or ids); only approved photos are ever used
  photoref_approve.py backup
  photoref_approve.py show [--batch NAME]

Only the owner's words in chat approve anything; this tool records them.
"""

import argparse
import html
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


import common  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
import imaging as im  # noqa: E402
import photoref_lib as pl  # noqa: E402

SHEET_THUMB = 360


def batch_rows(man, batch):
    b = man["batches"].get(batch)
    if not b:
        raise common.Refused(f"no batch {batch}")
    ids = pl.by_id(man)
    return b, [ids[i] for i in b["photo_ids"]]


def cmd_download(a):
    ref = common.photoref_dir()
    man = pl.load_manifest(ref)
    b, rows = batch_rows(man, a.batch)
    if not a.owner_words.strip():
        raise common.Refused("--owner-words: the owner's own words approving the download")
    excl = set(x for x in (a.exclude or "").split(",") if x)
    ids = [r["id"] for r in rows if r["id"] not in excl]
    b["download_approval"] = {"at": common.now_iso(), "owner_words": a.owner_words, "photo_ids": ids, "excluded": sorted(excl),
                              "bytes": sum(r.get("bytes") or 0 for r in rows if r["id"] in ids)}
    pl.save_manifest(man, ref)
    print(f"batch {a.batch}: download approved for {len(ids)} files")
    return 0


def cmd_sheet(a):
    ref = common.photoref_dir()
    man = pl.load_manifest(ref)
    b, rows = batch_rows(man, a.batch)
    rows = [r for r in rows if r.get("status") == "downloaded"]
    if not rows:
        raise common.Refused("nothing downloaded in this batch")
    out_dir = os.path.join(ref, "review", a.batch)
    os.makedirs(os.path.join(out_dir, "t"), exist_ok=True)
    cols, per_page = 6, 30
    cell_w, cell_h = SHEET_THUMB, SHEET_THUMB * 3 // 4 + 28
    items = []
    for n, r in enumerate(rows, 1):
        img = im.open_image(os.path.join(ref, r["file"]))
        img.thumbnail((SHEET_THUMB, SHEET_THUMB * 3 // 4))
        t = os.path.join(out_dir, "t", f"{n:03d}.jpg")
        img.save(t, "JPEG", quality=85)
        r["sheet_number"] = n
        items.append((n, r, os.path.relpath(t, out_dir)))
    pages = []
    for p0 in range(0, len(items), per_page):
        page = items[p0:p0 + per_page]
        sheet = Image.new("RGB", (cols * cell_w, ((len(page) + cols - 1) // cols) * cell_h), (24, 24, 24))
        d = ImageDraw.Draw(sheet)
        for k, (n, r, t) in enumerate(page):
            img = Image.open(os.path.join(out_dir, t))
            x, y = (k % cols) * cell_w, (k // cols) * cell_h
            sheet.paste(img, (x, y))
            d.rectangle([x, y + cell_h - 28, x + cell_w - 1, y + cell_h - 1], fill=(24, 24, 24))
            d.text((x + 4, y + cell_h - 24), f"{n}  {r['card']}  {r['kind']}  {r.get('licence') or ''}", fill=(240, 240, 240))
        sp = os.path.join(out_dir, f"contact-sheet-{len(pages) + 1:02d}.jpg")
        sheet.save(sp, "JPEG", quality=85)
        pages.append(sp)
    sp = ", ".join(pages)
    css = "body{font:13px -apple-system,sans-serif;background:#181818;color:#eee;margin:16px}.g{display:flex;flex-wrap:wrap;gap:10px}figure{margin:0;width:360px}img{width:100%}figcaption{font-size:11px;opacity:.85}a{color:#9cf}"
    figs = "".join(
        f"<figure><img src='{html.escape(t)}'><figcaption><b>{n}</b> {html.escape(r['card'])} ({r['kind']}) · {html.escape(r.get('licence') or '')} · "
        f"{html.escape((r.get('artist') or '')[:60])} · {html.escape(str(r.get('date_original') or ''))} · game hour {r.get('hour_game')} · "
        f"{html.escape(str(r.get('focal_35mm') or r.get('focal_mm') or ''))} mm · <a href='{html.escape(r.get('page_url') or '')}'>source</a></figcaption></figure>"
        for n, r, t in items)
    hp = os.path.join(out_dir, "contact-sheet.html")
    with open(hp, "w") as f:
        f.write(f"<!doctype html><meta charset=utf-8><title>Photos {html.escape(a.batch)}</title><style>{css}</style><h1>Reference photos, batch {html.escape(a.batch)}: owner review only</h1><div class=g>{figs}</div>")
    pl.save_manifest(man, ref)
    print(f"sheet: {sp}\n       {hp}")
    return 0


def cmd_photos(a):
    ref = common.photoref_dir()
    man = pl.load_manifest(ref)
    _, rows = batch_rows(man, a.batch)
    if not a.owner_words.strip():
        raise common.Refused("--owner-words: the owner's own words approving these photos")
    by_n = {r.get("sheet_number"): r for r in rows if r.get("sheet_number")}
    ids = pl.by_id(man)

    def resolve(spec):
        if spec == "all":
            return [r for r in rows if r.get("status") == "downloaded"]
        out = []
        for s in (spec or "").split(","):
            s = s.strip()
            if not s:
                continue
            r = by_n.get(int(s)) if s.isdigit() else ids.get(s)
            if r is None:
                raise common.Refused(f"no photo {s} in batch {a.batch}")
            out.append(r)
        return out

    acc, rej = resolve(a.approve), resolve(a.reject)
    if {r["id"] for r in acc} & {r["id"] for r in rej}:
        raise common.Refused("a photo is both approved and rejected")
    for r in acc:
        if r.get("status") != "downloaded":
            raise common.Refused(f"{r['id']} is not downloaded")
        r.update({"approved": True, "approved_at": common.now_iso(), "approval_note": a.owner_words})
    for r in rej:
        r.update({"approved": False, "approved_at": common.now_iso(), "approval_note": a.owner_words})
    pl.save_manifest(man, ref)
    print(f"approved {len(acc)}, rejected {len(rej)}")
    return 0


def cmd_backup(a):
    ref = common.photoref_dir()
    man = pl.load_manifest(ref)
    pl.save_manifest(man, ref)
    print(f"backup written beside {pl.manifest_path(ref)} and in {os.path.join(common.critic_dir(), 'photoref-backup')}")
    return 0


def cmd_show(a):
    man = pl.load_manifest()
    rows = man["photos"] if not a.batch else batch_rows(man, a.batch)[1]
    by = {}
    for r in rows:
        k = (r["card"], r["kind"])
        by.setdefault(k, {"candidate": 0, "downloaded": 0, "approved": 0, "rejected": 0, "failed": 0})
        by[k][r.get("status", "candidate")] = by[k].get(r.get("status", "candidate"), 0) + 1
        if r.get("approved") is True:
            by[k]["approved"] += 1
        if r.get("approved") is False:
            by[k]["rejected"] += 1
    for (card, kind), c in sorted(by.items()):
        print(f"{card:26s} {kind:6s} " + "  ".join(f"{k} {v}" for k, v in c.items()))
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("download")
    p.add_argument("--batch", required=True)
    p.add_argument("--owner-words", required=True)
    p.add_argument("--exclude")
    p.set_defaults(fn=cmd_download)
    p = sub.add_parser("sheet")
    p.add_argument("--batch", required=True)
    p.set_defaults(fn=cmd_sheet)
    p = sub.add_parser("photos")
    p.add_argument("--batch", required=True)
    p.add_argument("--approve")
    p.add_argument("--reject")
    p.add_argument("--owner-words", required=True)
    p.set_defaults(fn=cmd_photos)
    p = sub.add_parser("backup")
    p.set_defaults(fn=cmd_backup)
    p = sub.add_parser("show")
    p.add_argument("--batch")
    p.set_defaults(fn=cmd_show)
    a = ap.parse_args(argv)
    try:
        return a.fn(a)
    except common.Refused as e:
        common.die(str(e))


if __name__ == "__main__":
    sys.exit(main())
