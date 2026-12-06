//! A course's line kept on the drawn carriageway. The street graph joins
//! the ways' centre lines, and at a junction with a planted median or a
//! kerbed island that join can run over the kerb: a car following it hangs
//! there. Where the line or its race lane leaves the carriageway, the line
//! is replaced, from good line before the stretch to good line after it, by
//! the shortest way over the carriageway that keeps clear of the kerbs.
//!
//! The street surface is the host's (`road(x, z)`: drawn carriageway);
//! nothing here reads the city itself.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

use crate::route::Route;

/// The host's street surface: true where (x, z) is drawn carriageway.
pub type Road<'a> = &'a dyn Fn(f64, f64) -> bool;

/// The search grid's cell (m).
const CELL_M: f64 = 1.0;
/// Room searched round a bad stretch (m).
const PAD_M: f64 = 25.0;
/// Good line kept off either side of a bad stretch: the new way joins the
/// old line this many samples away from it.
const JOIN_SAMPLES: usize = 8;
/// A cell a car's middle may pass: this much carriageway round it (m).
const MIN_CLEAR_M: f64 = 1.0;
/// The way keeps this far from the kerbs where the road is wide enough (m).
const WANT_CLEAR_M: f64 = 3.5;
/// Half a car's width, and half its length (m): the room a car put back
/// on the line needs on the carriageway.
pub const CAR_HALF_WIDTH_M: f64 = 1.0;
pub const CAR_HALF_LENGTH_M: f64 = 2.4;

/// The line and its race lane are on the carriageway at sample `i`.
fn sample_ok(route: &Route, i: usize, road: Road) -> bool {
    let s = route.cum[i];
    let (c, l) = (route.at(s, 0.0), route.at(s, route.lane(s)));
    road(c.x, c.z) && road(l.x, l.z)
}

/// `route` kept on the carriageway: first moved sideways where the street
/// is there beside it, then, where no such move puts it on the street (a
/// planted median, a kerbed island across it), the stretch replaced by a
/// way over the carriageway, which is moved sideways in turn.
pub fn keep_on_carriageway(route: &Route, road: Road) -> Route {
    let r = shift_onto_carriageway(route, road);
    let r = detour_bad_stretches(&r, road);
    shift_onto_carriageway(&r, road)
}

/// Sideways moves tried, metres either way, and their step.
const SHIFT_MAX_M: f64 = 5.0;
const SHIFT_STEP_M: f64 = 0.25;
/// A move holds over this many samples either side, and eases in and out
/// over as many again (no kink in the line).
const SHIFT_HOLD: usize = 4;

/// A car on the race lane `shift` m right of sample `i` is on the
/// carriageway, and so is the line itself.
fn shifted_ok(route: &Route, i: usize, shift: f64, road: Road) -> bool {
    let s = route.cum[i];
    let lane = route.lane(s);
    [0.0, lane - CAR_HALF_WIDTH_M * 0.9, lane, lane + CAR_HALF_WIDTH_M * 0.9].iter().all(|&o| {
        let p = route.at(s, o + shift);
        road(p.x, p.z)
    })
}

/// Each sample whose line, race lane or car is off the carriageway moved
/// sideways by the least that puts them on it (none found: left).
fn shift_onto_carriageway(route: &Route, road: Road) -> Route {
    let n = route.xs.len();
    let mut want = vec![0.0f64; n];
    let mut any = false;
    for (i, w) in want.iter_mut().enumerate() {
        if shifted_ok(route, i, 0.0, road) {
            continue;
        }
        let steps = (SHIFT_MAX_M / SHIFT_STEP_M) as i32;
        if let Some(d) = (1..=steps).flat_map(|k| [k, -k]).map(|k| k as f64 * SHIFT_STEP_M).find(|&d| shifted_ok(route, i, d, road)) {
            *w = d;
            any = true;
        }
    }
    if !any {
        return route.clone();
    }
    // held over the neighbours (the largest move near each sample), then eased
    let held: Vec<f64> = (0..n)
        .map(|i| (i.saturating_sub(SHIFT_HOLD)..=(i + SHIFT_HOLD).min(n - 1)).map(|k| want[k]).fold(0.0, |a: f64, b| if b.abs() > a.abs() { b } else { a }))
        .collect();
    let eased: Vec<f64> = (0..n)
        .map(|i| {
            let (lo, hi) = (i.saturating_sub(SHIFT_HOLD), (i + SHIFT_HOLD).min(n - 1));
            let avg = held[lo..=hi].iter().sum::<f64>() / (hi - lo + 1) as f64;
            // (never less than the sample's own move)
            if want[i] != 0.0 && avg.abs() < want[i].abs() { want[i] } else { avg }
        })
        .collect();
    let pts: Vec<[f64; 2]> = (0..n)
        .map(|i| {
            let p = route.at(route.cum[i], eased[i]);
            [p.x, p.z]
        })
        .collect();
    Route::new(&pts, &route.widths[1..], &route.street[1..], route.names.clone())
}

/// Every stretch where the line or its race lane leaves the carriageway
/// replaced by a way over the carriageway (unchanged where no such way is
/// found in reach).
fn detour_bad_stretches(route: &Route, road: Road) -> Route {
    let n = route.xs.len();
    let ok: Vec<bool> = (0..n).map(|i| sample_ok(route, i, road)).collect();
    // the bad stretches, each widened to its joins and merged where they meet
    let mut spans: Vec<(usize, usize)> = vec![];
    let mut i = 0;
    while i < n {
        if ok[i] {
            i += 1;
            continue;
        }
        let first = i;
        while i < n && !ok[i] {
            i += 1;
        }
        let mut a = first.saturating_sub(JOIN_SAMPLES);
        let mut b = (i - 1 + JOIN_SAMPLES).min(n - 1);
        while a > 0 && !ok[a] {
            a -= 1;
        }
        while b + 1 < n && !ok[b] {
            b += 1;
        }
        match spans.last_mut() {
            Some(last) if a <= last.1 => last.1 = last.1.max(b),
            _ => spans.push((a, b)),
        }
    }
    if spans.is_empty() {
        return route.clone();
    }
    // the new points, each with the width and street of the line it replaces
    let (mut pts, mut ws, mut st): (Vec<[f64; 2]>, Vec<f64>, Vec<u16>) = (vec![], vec![], vec![]);
    let keep = |k: usize, pts: &mut Vec<[f64; 2]>, ws: &mut Vec<f64>, st: &mut Vec<u16>| {
        pts.push([route.xs[k], route.zs[k]]);
        ws.push(route.widths[k]);
        st.push(route.street[k]);
    };
    let mut next = 0;
    for &(a, b) in &spans {
        for k in next..a {
            keep(k, &mut pts, &mut ws, &mut st);
        }
        match detour(route, a, b, road) {
            Some(way) => {
                let m = way.len().max(2) - 1;
                for (j, p) in way.iter().enumerate() {
                    // (the replaced samples' widths and streets, spread along the new way)
                    let k = a + ((b - a) * j + m / 2) / m;
                    pts.push(*p);
                    ws.push(route.widths[k]);
                    st.push(route.street[k]);
                }
            }
            None => {
                for k in a..=b {
                    keep(k, &mut pts, &mut ws, &mut st);
                }
            }
        }
        next = b + 1;
    }
    for k in next..n {
        keep(k, &mut pts, &mut ws, &mut st);
    }
    // (Route::new takes a segment's width and street: the point it ends at)
    Route::new(&pts, &ws[1..], &st[1..], route.names.clone())
}

/// The carriageway beside the line at `s` over a car's length: the left and
/// right edges (metres right of the line) that hold on every cross-section
/// from `s - CAR_HALF_LENGTH_M` to `s + CAR_HALF_LENGTH_M`, found going out
/// sideways from `from`. None when `from` itself is off the carriageway.
pub fn room_at(route: &Route, s: f64, from: f64, road: Road) -> Option<[f64; 2]> {
    const STEP_M: f64 = 0.1;
    const REACH_M: f64 = 20.0;
    const ALONG: usize = 8;
    let mut out = [f64::MIN, f64::MAX];
    for k in 0..=ALONG {
        let along = -CAR_HALF_LENGTH_M + 2.0 * CAR_HALF_LENGTH_M * k as f64 / ALONG as f64;
        let on = |d: f64| {
            let p = route.at(s + along, d);
            road(p.x, p.z)
        };
        if !on(from) {
            return None;
        }
        let (mut l, mut r) = (from, from);
        while l - STEP_M >= from - REACH_M && on(l - STEP_M) {
            l -= STEP_M;
        }
        while r + STEP_M <= from + REACH_M && on(r + STEP_M) {
            r += STEP_M;
        }
        out = [out[0].max(l), out[1].min(r)];
    }
    Some(out)
}

/// Every sample of `route` where a car on its race lane stands on the
/// carriageway, nose to tail and side to side (where a car may be put back).
pub fn clear_samples(route: &Route, road: Road) -> Vec<bool> {
    (0..route.xs.len())
        .map(|i| {
            let s = route.cum[i];
            let lane = route.lane(s);
            [(-CAR_HALF_LENGTH_M, 0.0), (0.0, -CAR_HALF_WIDTH_M), (0.0, 0.0), (0.0, CAR_HALF_WIDTH_M), (CAR_HALF_LENGTH_M, 0.0)].iter().all(|&(along, across)| {
                let p = route.at(s + along, lane + across);
                road(p.x, p.z)
            })
        })
        .collect()
}

/// The shortest way over the carriageway from sample `a` to sample `b`,
/// keeping clear of the kerbs (cells of [`CELL_M`]), smoothed: points from
/// `a`'s to `b`'s. None when the carriageway does not join them in reach.
fn detour(route: &Route, a: usize, b: usize, road: Road) -> Option<Vec<[f64; 2]>> {
    let (mut x0, mut z0, mut x1, mut z1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for k in a..=b {
        x0 = x0.min(route.xs[k]);
        z0 = z0.min(route.zs[k]);
        x1 = x1.max(route.xs[k]);
        z1 = z1.max(route.zs[k]);
    }
    let (x0, z0) = (x0 - PAD_M, z0 - PAD_M);
    let (w, h) = (((x1 + PAD_M - x0) / CELL_M).ceil() as usize + 1, ((z1 + PAD_M - z0) / CELL_M).ceil() as usize + 1);
    let at = |c: usize| [x0 + (c % w) as f64 * CELL_M, z0 + (c / w) as f64 * CELL_M];
    let cell = |x: f64, z: f64| {
        let (i, j) = (((x - x0) / CELL_M).round() as usize, ((z - z0) / CELL_M).round() as usize);
        (i.min(w - 1), j.min(h - 1))
    };
    // the clearance: metres from each cell to the nearest cell off the carriageway
    let mut clear = vec![f64::MAX; w * h];
    let mut heap: BinaryHeap<Reverse<(u64, usize)>> = BinaryHeap::new();
    for c in 0..w * h {
        let p = at(c);
        if !road(p[0], p[1]) {
            clear[c] = 0.0;
            heap.push(Reverse((0, c)));
        }
    }
    let steps: [(i64, i64, f64); 8] = [(1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0), (1, 1, std::f64::consts::SQRT_2), (1, -1, std::f64::consts::SQRT_2), (-1, 1, std::f64::consts::SQRT_2), (-1, -1, std::f64::consts::SQRT_2)];
    let near = |c: usize| {
        let (i, j) = ((c % w) as i64, (c / w) as i64);
        steps.iter().filter_map(move |&(di, dj, l)| {
            let (ni, nj) = (i + di, j + dj);
            (ni >= 0 && nj >= 0 && (ni as usize) < w && (nj as usize) < h).then(|| (nj as usize * w + ni as usize, l * CELL_M))
        })
    };
    let key = |d: f64| (d * 1000.0) as u64;
    while let Some(Reverse((d, c))) = heap.pop() {
        if d > key(clear[c]) {
            continue;
        }
        for (m, l) in near(c) {
            let nd = clear[c] + l;
            if nd < clear[m] && nd <= WANT_CLEAR_M + CELL_M {
                clear[m] = nd;
                heap.push(Reverse((key(nd), m)));
            }
        }
    }
    // the way: least cost from a to b, dearer near a kerb
    let (sa, sb) = (cell(route.xs[a], route.zs[a]), cell(route.xs[b], route.zs[b]));
    let (start, goal) = (sa.1 * w + sa.0, sb.1 * w + sb.0);
    let passable = |c: usize| clear[c] >= MIN_CLEAR_M || c == start || c == goal;
    let mut cost = vec![f64::MAX; w * h];
    let mut from = vec![usize::MAX; w * h];
    cost[start] = 0.0;
    heap.clear();
    heap.push(Reverse((0, start)));
    while let Some(Reverse((d, c))) = heap.pop() {
        if c == goal {
            break;
        }
        if d > key(cost[c]) {
            continue;
        }
        for (m, l) in near(c) {
            if !passable(m) {
                continue;
            }
            let tight = ((WANT_CLEAR_M - clear[m].min(WANT_CLEAR_M)) / WANT_CLEAR_M).max(0.0);
            let nc = cost[c] + l * (1.0 + 6.0 * tight * tight);
            if nc < cost[m] {
                cost[m] = nc;
                from[m] = c;
                heap.push(Reverse((key(nc), m)));
            }
        }
    }
    if from[goal] == usize::MAX {
        return None;
    }
    let mut cells = vec![goal];
    while let Some(&c) = cells.last() {
        if c == start {
            break;
        }
        cells.push(from[c]);
    }
    cells.reverse();
    let mut way: Vec<[f64; 2]> = cells.iter().map(|&c| at(c)).collect();
    let last = way.len() - 1;
    way[0] = [route.xs[a], route.zs[a]];
    way[last] = [route.xs[b], route.zs[b]];
    // smoothed (the grid's steps off), the ends held, never into a kerb's reach
    for _ in 0..6 {
        let prev = way.clone();
        for k in 2..last.saturating_sub(1) {
            let p = [(prev[k - 2][0] + prev[k - 1][0] + prev[k][0] + prev[k + 1][0] + prev[k + 2][0]) / 5.0, (prev[k - 2][1] + prev[k - 1][1] + prev[k][1] + prev[k + 1][1] + prev[k + 2][1]) / 5.0];
            let (i, j) = cell(p[0], p[1]);
            if clear[j * w + i] >= MIN_CLEAR_M {
                way[k] = p;
            }
        }
    }
    Some(way)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A street 10 m wide running east along z = 0, with a kerbed island
    /// from x = 40 to 60 over its middle and right half (z -1 .. 5); the
    /// left half (z -5 .. -1) stays open.
    fn road(x: f64, z: f64) -> bool {
        z.abs() <= 5.0 && !((40.0..=60.0).contains(&x) && z > -1.0)
    }

    fn line() -> Route {
        Route::new(&[[0.0, 0.0], [100.0, 0.0]], &[10.0], &[0], vec!["A".into()])
    }

    #[test]
    fn a_line_over_an_island_goes_round_it_on_the_carriageway() {
        let r = line();
        assert!((0..r.xs.len()).any(|i| !sample_ok(&r, i, &road)), "the old line crosses the island");
        let f = keep_on_carriageway(&r, &road);
        let bad: Vec<f64> = (0..f.xs.len()).filter(|&i| !road(f.xs[i], f.zs[i])).map(|i| f.cum[i]).collect();
        assert!(bad.is_empty(), "the line is off the carriageway at {bad:?}");
        // it starts and ends where it did
        assert!((f.xs[0], f.zs[0]) == (0.0, 0.0));
        let n = f.xs.len() - 1;
        assert!((f.xs[n] - 100.0).abs() < 1e-6 && f.zs[n].abs() < 1e-6);
        // the open half of the street, left of the island (north, -z)
        assert!(f.zs.iter().zip(&f.xs).filter(|(_, x)| (45.0..55.0).contains(*x)).all(|(z, _)| *z < -1.0));
    }

    #[test]
    fn a_line_on_the_carriageway_is_left_as_it_is() {
        let r = line();
        let open = |_: f64, z: f64| z.abs() <= 5.0;
        let f = keep_on_carriageway(&r, &open);
        assert_eq!((f.xs.len(), f.length), (r.xs.len(), r.length));
    }

    #[test]
    fn clear_samples_mark_where_a_car_can_stand() {
        let r = line();
        let c = clear_samples(&r, &road);
        let at = |s: f64| c[(s / crate::route::STEP_M) as usize];
        assert!(at(20.0) && at(80.0));
        // (the race lane is right of the line, over the island)
        assert!(!at(50.0));
    }
}
