"""The reference-photo library: licence policy, the manifest, HTTP and dates.

The library lives at EO_PHOTOREF_DIR (default ~/Code/earth/eo-photoref),
outside every repository. Nothing in a tracked file names a photo.
"""

import datetime as dt
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import common  # noqa: E402

USER_AGENT = "eo-photoref/1.0 (reference photo metadata tool; python urllib)"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
GBIF_API = "https://api.gbif.org/v1"
INAT_DATASET = "50c9509d-22c7-4a22-a47d-8c48425ef4a7"  # iNaturalist research-grade observations on GBIF
SF_BOX = {"lat": (37.700, 37.840), "lon": (-122.520, -122.350)}
MAX_BYTES = 40 * 1024 * 1024
ALLOWED_MIME = {"image/jpeg", "image/png"}


# ---------------------------------------------------------------------------
# Licences: CC0, public domain and CC BY 2.0-4.0 only.

def licence_verdict(raw, url=None):
    """(accepted, canonical name, reason) for a licence string or URL."""
    s = " ".join(x for x in (raw or "", url or "") if x).strip()
    low = s.lower().replace("_", " ")
    if not low:
        return False, None, "no licence given"
    # anything share-alike, non-commercial, no-derivatives, GFDL or reserved is out, whatever else it says
    if re.search(r"(\bsa\b|-sa\b|by-sa|sharealike|share alike)", low):
        return False, s, "share-alike"
    if re.search(r"(\bnc\b|-nc\b|by-nc|noncommercial|non-commercial)", low):
        return False, s, "non-commercial"
    if re.search(r"(\bnd\b|-nd\b|by-nd|noderiv|no derivatives)", low):
        return False, s, "no derivatives"
    if "gfdl" in low or "all rights reserved" in low or "copyrighted" in low and "free" not in low:
        return False, s, "not an accepted licence"
    if re.search(r"\bcc0\b|cc-zero|publicdomain/zero", low):
        return True, "CC0 1.0", "accepted"
    if re.search(r"public ?domain|publicdomain/mark|\bpd\b|pd-", low):
        return True, "Public domain", "accepted"
    m = re.search(r"cc[ -]by[ -]?(\d\.\d)?|licenses/by/(\d\.\d)", low)
    if m:
        ver = m.group(1) or m.group(2)
        if ver is None:
            return False, s, "CC BY without a version"
        if ver not in ("2.0", "2.5", "3.0", "4.0"):
            return False, s, f"CC BY {ver} (2.0 to 4.0 only)"
        port = re.search(r"licenses/by/\d\.\d/([a-z]{2})/|cc[ -]by[ -]\d\.\d[ -]([a-z]{2})\b", low)
        return True, f"CC BY {ver}" + (f" ({(port.group(1) or port.group(2))})" if port else ""), "accepted"
    return False, s, "not recognised"


# ---------------------------------------------------------------------------
# HTTP (metadata only here; downloads in photoref_fetch.py).

_last = [0.0]
PAUSE_S = 1.0  # between requests to one API (Wikimedia asks automated clients to go slowly)


def _cache_path(url):
    d = os.path.join(common.photoref_dir(), "cache", "api")
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, common.sha256_bytes(url.encode())[:32] + ".json")


def get_json(url, params=None, pause=PAUSE_S, cache=True):
    """GET a JSON API (metadata only), cached in the library's cache/api folder; 429 and 5xx back off (Retry-After honoured)."""
    import urllib.error
    if params:
        url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    cp = _cache_path(url) if cache else None
    if cp and os.path.exists(cp):
        return common.load_json(cp)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    for attempt in range(7):
        wait = pause - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                _last[0] = time.time()
                v = json.loads(r.read().decode("utf-8"))
            if isinstance(v, dict) and v.get("error"):
                # an API error in a 200 reply (Wikimedia's rate limit, maxlag): back off, never cache it
                if attempt == 6:
                    raise RuntimeError(f"API error from {url}: {v['error']}")
                time.sleep(min(120, 5 * 2 ** attempt))
                continue
            if cp:
                common.save_json(cp, v)
            return v
        except urllib.error.HTTPError as e:
            _last[0] = time.time()
            if e.code not in (429, 500, 502, 503, 504) or attempt == 6:
                raise
            ra = e.headers.get("Retry-After") if e.headers else None
            time.sleep(float(ra) if ra and ra.isdigit() else min(120, 5 * 2 ** attempt))
        except (urllib.error.URLError, TimeoutError):
            if attempt == 6:
                raise
            time.sleep(min(60, 2 ** attempt))
    return None


def head_size(url):
    """The Content-Length and Content-Type a HEAD request reports (no body is fetched)."""
    wait = 0.5 - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()
    import urllib.error
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": USER_AGENT})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                n = r.headers.get("Content-Length")
                return (int(n) if n and n.isdigit() else None), r.headers.get("Content-Type")
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504):
                return None, None
            ra = e.headers.get("Retry-After") if e.headers else None
            time.sleep(float(ra) if ra and ra.isdigit() else 3 * 2 ** attempt)
        except Exception:
            time.sleep(2 ** attempt)
    return None, None


# ---------------------------------------------------------------------------
# The manifest.


def manifest_path(ref=None):
    return os.path.join(ref or common.photoref_dir(), "manifest.json")


def load_manifest(ref=None):
    p = manifest_path(ref)
    if os.path.exists(p):
        return common.load_json(p)
    return {"version": 1, "made": common.now_iso(), "photos": [], "batches": {}}


def save_manifest(man, ref=None):
    ref = ref or common.photoref_dir()
    man["updated"] = common.now_iso()
    common.save_json(manifest_path(ref), man)
    write_backup(man, ref)


def write_backup(man, ref):
    """The SHA-256s and URLs, twice: beside the manifest and in the critic folder (so one lost folder cannot lose the library)."""
    rows = [{"id": p["id"], "sha256": p.get("sha256"), "original_sha1": p.get("original_sha1"), "url": p.get("url"), "page_url": p.get("page_url"),
             "licence": p.get("licence"), "artist": p.get("artist"), "card": p.get("card"), "approved": p.get("approved"), "status": p.get("status")}
            for p in man["photos"]]
    tsv = "id\tsha256\toriginal_sha1\turl\tpage_url\tlicence\tartist\tcard\tapproved\tstatus\n" + "".join(
        "\t".join("" if r[k] is None else str(r[k]).replace("\t", " ").replace("\n", " ") for k in ("id", "sha256", "original_sha1", "url", "page_url", "licence", "artist", "card", "approved", "status")) + "\n"
        for r in rows)
    for d in (ref, os.path.join(common.critic_dir(), "photoref-backup")):
        os.makedirs(d, exist_ok=True)
        common.save_json(os.path.join(d, "manifest.backup.json"), {"saved": common.now_iso(), "photos": rows})
        with open(os.path.join(d, "manifest.backup.tsv"), "w", encoding="utf-8") as f:
            f.write(tsv)


def by_id(man):
    return {p["id"]: p for p in man["photos"]}


# ---------------------------------------------------------------------------
# Dates: a photo's local time to the game's fixed UTC-7.


def us_pacific_offset(d):
    """UTC offset (hours) of US Pacific time on a naive local datetime (DST rules since 2007, and 1987-2006 before)."""
    y = d.year

    def nth_sunday(month, n):
        first = dt.date(y, month, 1)
        k = (6 - first.weekday()) % 7
        return first + dt.timedelta(days=k + 7 * (n - 1))

    def last_sunday(month):
        nxt = dt.date(y + (month == 12), month % 12 + 1, 1) - dt.timedelta(days=1)
        return nxt - dt.timedelta(days=(nxt.weekday() + 1) % 7)

    if y >= 2007:
        start, end = nth_sunday(3, 2), nth_sunday(11, 1)
    else:
        start, end = nth_sunday(4, 1), last_sunday(10)
    s = dt.datetime.combine(start, dt.time(2, 0))
    e = dt.datetime.combine(end, dt.time(2, 0))
    return -7.0 if s <= d < e else -8.0


def parse_exif_datetime(s):
    """'2019:06:02 13:05:11' or '2019-06-02 13:05:11' (possibly inside HTML) -> naive datetime, else None."""
    if not s:
        return None
    m = re.search(r"(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?", str(s))
    if not m:
        return None
    y, mo, d, h, mi, se = (int(x) if x else 0 for x in m.groups())
    try:
        return dt.datetime(y, mo, d, h, mi, se)
    except ValueError:
        return None


def parse_offset(s):
    m = re.fullmatch(r"\s*([+-])(\d{2}):?(\d{2})\s*", s or "")
    if not m:
        return None
    sign = -1 if m.group(1) == "-" else 1
    return sign * (int(m.group(2)) + int(m.group(3)) / 60.0)


def to_game_time(local=None, offset_h=None, utc=None):
    """A photo's time as the game's (hour in UTC-7, day of year): from UTC, or local time with its offset, or local time assumed US Pacific."""
    how = None
    if utc is not None:
        t, how = utc, "GPS UTC time"
    elif local is not None:
        if offset_h is None:
            offset_h = us_pacific_offset(local)
            how = f"camera local time, assumed US Pacific (UTC{offset_h:+.0f})"
        else:
            how = f"camera local time with its offset UTC{offset_h:+.1f}"
        t = local - dt.timedelta(hours=offset_h)
    else:
        return None
    g = t + dt.timedelta(hours=common.GAME_UTC_OFFSET_H)
    return {"hour": round(g.hour + g.minute / 60.0 + g.second / 3600.0, 3), "day_of_year": g.timetuple().tm_yday,
            "date_game": g.strftime("%Y-%m-%d %H:%M"), "from": how}


def haversine_m(lat1, lon1, lat2, lon2):
    import math
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def in_sf(lat, lon):
    return lat is not None and lon is not None and SF_BOX["lat"][0] <= lat <= SF_BOX["lat"][1] and SF_BOX["lon"][0] <= lon <= SF_BOX["lon"][1]


def strip_html(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", str(s or ""))).strip()
