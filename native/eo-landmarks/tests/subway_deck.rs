//! The station's walkable blockout (subway_deck.rs): levels at their derived
//! depths, ramps that join them, street openings, and a walkable path from the
//! street to both platforms.

use eo_landmarks::subway::{self, Station};
use eo_landmarks::subway_deck::{self, Ramp, StationBuild, walk_height};
use std::collections::BTreeSet;

const STREET_Y: f64 = 3.0;

fn build() -> (&'static Station, StationBuild) {
    let s = subway::station("Embarcadero").unwrap();
    let b = subway_deck::build(s, subway::dimensions().unwrap(), &|_, _| STREET_Y).unwrap();
    (s, b)
}

/// A point `d` m out past a ramp's end, along its run (the floor a body steps onto).
fn past(r: &Ramp, top: bool, d: f64) -> [f64; 2] {
    let n = r.line.len();
    let (a, b) = if top { (r.line[1], r.line[0]) } else { (r.line[n - 2], r.line[n - 1]) };
    let (dx, dz) = (b[0] - a[0], b[2] - a[2]);
    let l = dx.hypot(dz).max(1e-9);
    [b[0] + dx / l * d, b[2] + dz / l * d]
}

#[test]
fn levels_stand_at_their_depths_on_the_scaled_plan() {
    let (_, b) = build();
    let k = eo_data::groundscale::scale();
    let d = subway::dimensions().unwrap();
    let depths = subway::station("Embarcadero").unwrap().level_depths(d.get("escalatorSlopeDeg").unwrap()).unwrap();
    for (l, depth) in depths {
        assert!((b.level_y[&l] - (b.datum_y - depth * k)).abs() < 1e-9, "level {l}");
    }
    assert!(b.level_y[&-1] > b.level_y[&-2] && b.level_y[&-2] > b.level_y[&-3]);
    // track beds a platform's height under the platform, by railway
    assert!((b.level_y[&-3] - b.trackbed_y[&-3] - d.get("bartPlatformAboveRail").unwrap()).abs() < 1e-9);
    assert!((b.level_y[&-2] - b.trackbed_y[&-2] - d.get("muniPlatformAboveRail").unwrap()).abs() < 1e-9);
}

#[test]
fn every_ramp_runs_at_thirty_degrees_between_its_levels() {
    let (_, b) = build();
    assert!(b.ramps.len() >= 20, "{} ramps", b.ramps.len());
    for r in &b.ramps {
        let (top, bot) = (r.line[0], r.line[r.line.len() - 1]);
        let run: f64 = r.line.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][2] - w[0][2])).sum();
        let deg = ((top[1] - bot[1]) / run).atan().to_degrees();
        let want_top = if r.upper == 0 { STREET_Y } else { b.level_y[&r.upper] };
        assert!((top[1] - want_top).abs() < 1e-9 && (bot[1] - b.level_y[&r.lower]).abs() < 1e-9, "ramp {} ends", r.osm);
        // a flat street: the derived depths make each mapped run's slope near 30 degrees
        assert!((20.0..=40.0).contains(&deg), "ramp {} ({}) runs at {deg:.1} degrees", r.osm, r.kind);
    }
}

#[test]
fn the_street_entrances_open_over_their_stairs() {
    let (s, b) = build();
    let street_ramps = b.ramps.iter().filter(|r| r.upper == 0).count();
    assert_eq!(b.openings.len(), street_ramps);
    let lettered: BTreeSet<&str> = s.entrances.iter().map(|e| e.reference.as_str()).filter(|r| !r.is_empty()).collect();
    let opened: BTreeSet<&str> = b.openings.iter().map(|o| o.entrance.as_str()).collect();
    assert_eq!(lettered, opened, "every lettered entrance has an opening");
    for o in &b.openings {
        assert_eq!(o.ring.len(), 4);
        assert!((o.top_y - STREET_Y).abs() < 1e-9 && (o.floor_y - b.level_y[&-1]).abs() < 1e-9);
    }
}

#[test]
fn a_walker_reaches_both_platforms_from_the_street() {
    let (_, b) = build();
    // floor pieces reachable from the street through the ramps (either way: stairs and escalators are walkable both ways here)
    let mut reach: BTreeSet<(i32, u32)> = BTreeSet::new();
    for r in b.ramps.iter().filter(|r| r.upper == 0) {
        let p = past(r, false, 0.6);
        if let Some(c) = b.component(r.lower, p[0], p[1]) {
            reach.insert((r.lower, c));
        }
    }
    assert!(!reach.is_empty(), "no street stair lands on the concourse");
    loop {
        let before = reach.len();
        for r in b.ramps.iter().filter(|r| r.upper < 0) {
            let (t, d) = (past(r, true, 0.6), past(r, false, 0.6));
            let (ct, cd) = (b.component(r.upper, t[0], t[1]), b.component(r.lower, d[0], d[1]));
            if let (Some(ct), Some(cd)) = (ct, cd) {
                if reach.contains(&(r.upper, ct)) {
                    reach.insert((r.lower, cd));
                }
                if reach.contains(&(r.lower, cd)) {
                    reach.insert((r.upper, ct));
                }
            }
        }
        if reach.len() == before {
            break;
        }
    }
    for level in [-2, -3] {
        let biggest = b.components(level).into_iter().max_by_key(|c| c.1).unwrap();
        assert!(reach.contains(&(level, biggest.0)), "level {level}'s platform ({} cells) is not reachable; reached {reach:?}", biggest.1);
    }
}

#[test]
fn the_walk_surface_carries_each_level() {
    let (s, b) = build();
    let k = eo_data::groundscale::scale();
    for level in [-2, -3] {
        let p = s.platforms_on(level).next().unwrap().points();
        let c = p.iter().fold([0.0, 0.0], |a, q| [a[0] + q[0], a[1] + q[1]]);
        let (x, z) = (c[0] / p.len() as f64 * k, c[1] / p.len() as f64 * k);
        let y = walk_height(&b.deck.walk, x, z, b.level_y[&level] + 0.01).unwrap();
        assert!((y - b.level_y[&level]).abs() < 1e-6, "platform {level} walks at {y:.2}");
    }
    assert!(!b.deck.barrier.is_empty() && !b.deck.structures.is_empty() && !b.deck.lights.is_empty());
}
