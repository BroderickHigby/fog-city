"""Check the drafted floor plans (plans.json) against the brief's rules.

usage: python3 validate.py <plans.json>
Prints one block per plan; exits 1 if any plan has an error.
"""
import json, sys, collections

WALL = 0.28
EPS = 0.02

def area(r):
    return max(0.0, r[2] - r[0]) * max(0.0, r[3] - r[1])

def overlap(a, b):
    return min(a[2], b[2]) - max(a[0], b[0]) > EPS and min(a[3], b[3]) - max(a[1], b[1]) > EPS

def near_rect(p, r, tol):
    return r[0] - tol <= p[0] <= r[2] + tol and r[1] - tol <= p[1] <= r[3] + tol

def check(plan):
    errs, warns = [], []
    W, D = plan["front_width_m"], plan["depth_m"]
    levels = plan["levels"]
    if len(levels) != plan.get("storeys", len(levels)):
        errs.append(f"storeys {plan.get('storeys')} but {len(levels)} levels")
    for li, lv in enumerate(levels):
        rooms = {r["id"]: r for r in lv["rooms"]}
        # inside the footprint less the outer walls
        for r in lv["rooms"]:
            x0, y0, x1, y1 = r["rect"]
            if x0 < WALL - EPS or y0 < WALL - EPS or x1 > W - WALL + EPS or y1 > D - WALL + EPS:
                if r["kind"] != "lightwell":
                    errs.append(f"L{li} {r['id']} {r['rect']} outside the footprint less walls ({W}x{D})")
            if x1 <= x0 or y1 <= y0:
                errs.append(f"L{li} {r['id']} empty rect")
        ids = list(rooms)
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)):
                a, b = rooms[ids[i]], rooms[ids[j]]
                if overlap(a["rect"], b["rect"]):
                    errs.append(f"L{li} {a['id']} overlaps {b['id']}")
        # bedrooms
        for r in lv["rooms"]:
            if r["kind"] == "bedroom":
                w, d = r["rect"][2] - r["rect"][0], r["rect"][3] - r["rect"][1]
                if area(r["rect"]) < 6.5 - 1e-6 or min(w, d) < 2.13 - 1e-6:
                    errs.append(f"L{li} bedroom {r['id']} {w:.2f}x{d:.2f} below 6.5 m2 / 2.13 m")
                if not any(wd["room"] == r["id"] for wd in lv.get("windows", [])):
                    errs.append(f"L{li} bedroom {r['id']} has no window")
            if r["kind"] == "hall":
                w, d = r["rect"][2] - r["rect"][0], r["rect"][3] - r["rect"][1]
                if min(w, d) < 0.91 - 1e-6:
                    errs.append(f"L{li} hall {r['id']} {min(w, d):.2f} m wide < 0.91")
        # doors
        adj = collections.defaultdict(set)
        for dr in lv.get("doors", []):
            f, t = dr["from"], dr["to"]
            for end in (f, t):
                if end != "outside" and end not in rooms and not end.startswith("L"):
                    errs.append(f"L{li} door names unknown room {end}")
            wdt = dr.get("width_m", 0)
            if not (0.70 <= wdt <= 2.6):
                errs.append(f"L{li} door {f}->{t} width {wdt}")
            adj[f].add(t); adj[t].add(f)
            # the door's point lies on the shared edge of its rooms
            for end in (f, t):
                if end in rooms and not near_rect(dr["at"], rooms[end]["rect"], 0.25):
                    warns.append(f"L{li} door {f}->{t} at {dr['at']} not on {end}'s edge")
        # windows: on an outside wall, never a party wall unless the plan says it has side light
        for wd in lv.get("windows", []):
            if wd["room"] not in rooms:
                errs.append(f"L{li} window names unknown room {wd['room']}")
            elif wd["wall"] in ("left", "right") and not plan.get("side_windows", False):
                warns.append(f"L{li} window on the {wd['wall']} (party) wall of {wd['room']}")
        # stairs
        for st in lv.get("stairs", []):
            rise = sum(levels[k]["height_m"] for k in [li]) if st.get("rises_from_level", li) == li else None
            n, r_, t_ = st["risers"], st["riser_m"], st["tread_m"]
            if r_ > 0.196 + 1e-6 or t_ < 0.254 - 1e-6:
                errs.append(f"L{li} stair riser {r_} / tread {t_} outside the code")
            if rise is not None and abs(n * r_ - rise) > 0.03:
                errs.append(f"L{li} stair {n} x {r_} = {n * r_:.2f} m, the storey is {rise:.2f} m")
            x0, y0, x1, y1 = st["rect"]
            run = (y1 - y0) if st["run"] in ("+y", "-y") else (x1 - x0)
            wid = (x1 - x0) if st["run"] in ("+y", "-y") else (y1 - y0)
            if (n - 1) * t_ > run + 0.05:
                errs.append(f"L{li} stair run {(n - 1) * t_:.2f} m does not fit its {run:.2f} m rect")
            if wid < 0.91 - 1e-6:
                errs.append(f"L{li} stair {wid:.2f} m wide < 0.91")
        # reachability from outside or a stair/landing
        seeds = {"outside"} | {r["id"] for r in lv["rooms"] if r["kind"] in ("stair", "landing")}
        seen, todo = set(seeds), list(seeds)
        while todo:
            c = todo.pop()
            for n_ in adj[c]:
                if n_ not in seen:
                    seen.add(n_); todo.append(n_)
        for r in lv["rooms"]:
            if r["kind"] not in ("lightwell",) and r["id"] not in seen:
                errs.append(f"L{li} {r['id']} ({r['kind']}) not reachable by doors")
    return errs, warns

def main():
    plans = json.load(open(sys.argv[1]))
    bad = 0
    for p in plans:
        errs, warns = check(p)
        rooms = sum(len(l["rooms"]) for l in p["levels"])
        print(f"== {p['id']} ({p['archetype']}, {p['storeys']} storeys, {p['front_width_m']} x {p['depth_m']} m, {rooms} rooms): {len(errs)} errors, {len(warns)} warnings")
        for e in errs[:12]:
            print("   E", e)
        for w in warns[:6]:
            print("   w", w)
        bad += bool(errs)
    sys.exit(1 if bad else 0)

if __name__ == "__main__":
    main()
