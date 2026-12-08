//! The station's street wells as built (subway_well.rs): an escalator beside a
//! stair at the cited slope and widths, the mapped wall's width, headroom under
//! the portal, the flight landing in the box, and the sky through the opening
//! falling off down the well and into the covered run.

use eo_landmarks::access_sky::Room;
use eo_landmarks::subway::{self, Station};
use eo_landmarks::subway_deck::{self, StationBuild};
use eo_landmarks::subway_well::{WALL_M, Well};

const STREET_Y: f64 = 3.0;

fn build() -> (&'static Station, StationBuild) {
    let s = subway::station("Embarcadero").unwrap();
    let b = subway_deck::build(s, subway::dimensions().unwrap(), &|_, _| STREET_Y).unwrap();
    (s, b)
}

fn inside(p: [f64; 2], poly: &[[f64; 2]]) -> bool {
    let mut c = false;
    let n = poly.len();
    for i in 0..n {
        let (a, b) = (poly[i], poly[(i + n - 1) % n]);
        if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
            c = !c;
        }
    }
    c
}

#[test]
fn each_well_holds_an_escalator_beside_a_stair_at_the_cited_slope() {
    let (_, b) = build();
    let d = subway::dimensions().unwrap();
    assert_eq!(b.wells.len(), 6);
    let clear = d.get("escalatorWidth").unwrap() + 2.0 * 0.2 + 0.1 + d.get("publicStairMinWidth").unwrap();
    for (w, r) in b.wells.iter().zip(b.ramps.iter().filter(|r| r.upper == 0)) {
        assert!((w.width() - clear).abs() < 1e-9 && (r.width - clear).abs() < 1e-9);
        // OSM way 128479073 (the Drumm Street well's retaining wall): 3.68 m centre to centre
        assert!((w.width() + WALL_M - 3.68).abs() < 0.05, "{:.2} m clear", w.width());
        // a landing at the street, the incline at the cited slope, a landing on the concourse
        let l = &r.line;
        assert_eq!(l.len(), 4);
        assert!((l[0][1] - STREET_Y).abs() < 1e-9 && (l[1][1] - STREET_Y).abs() < 1e-9);
        let run = (l[2][0] - l[1][0]).hypot(l[2][2] - l[1][2]);
        let deg = ((l[1][1] - l[2][1]) / run).atan().to_degrees();
        assert!((deg - d.get("escalatorSlopeDeg").unwrap()).abs() < 1e-6, "{deg:.3} degrees");
        assert!((l[3][1] - b.level_y[&-1]).abs() < 1e-9 && (l[2][1] - b.level_y[&-1]).abs() < 1e-9);
    }
}

#[test]
fn the_covered_run_keeps_its_headroom_and_lands_in_the_box() {
    let (_, b) = build();
    let local_min = subway::dimensions().unwrap().get("ceilingClearLocalMin").unwrap();
    for w in &b.wells {
        // under the portal head and wherever the soffit covers the flight
        for k in 0..=20 {
            let s = w.arc_s() + (w.s_end - w.arc_s()) * k as f64 / 20.0;
            assert!(w.head_at(s) - w.flight_y(s) >= local_min - 1e-9, "{:.2} m clear at {s:.1} m", w.head_at(s) - w.flight_y(s));
            assert!(w.head_at(s) <= w.top_y - 0.5 + 1e-9 && w.head_at(s) >= w.head_y);
        }
        // under the bulkhead where the covered run meets the concourse
        let d = subway::dimensions().unwrap();
        assert!(d.get("ceilingClearMin").unwrap() - (w.flight_y(w.s_body() - 0.4) - w.floor_y) >= local_min - 1e-9);
        assert!(w.s_body() - 0.4 >= w.open && w.s_body() <= w.s_end, "the bulkhead under the soffit, before the landing's end");
        let end = w.xz(w.s_end, 0.0);
        assert!(inside(end, &b.outline), "a flight's foot lands outside the box");
    }
}

/// The station's room as the deck bakes it: every well's portals and occluders.
fn room(b: &StationBuild) -> Room {
    Room { portals: b.wells.iter().flat_map(|w| w.portals()).collect(), transmit: vec![], occluders: b.wells.iter().flat_map(|w| w.occluders()).collect(), fill: 0.0, open: b.wells.iter().map(|w| (w.ring(), w.top_y)).collect() }
}

#[test]
fn daylight_falls_off_down_the_well_and_under_the_portal() {
    let (_, b) = build();
    let room = room(&b);
    let patches = room.patches();
    let up = [0.0, 1.0, 0.0];
    for w in &b.wells {
        let sky = |s: f64| {
            let q = w.xz(s, 0.0);
            room.visibility([q[0], w.flight_y(s) + 0.01, q[1]], up, &patches)
        };
        let (landing, mid, portal, foot) = (sky(w.s_top + 0.5), sky(w.arc_s() * 0.6), sky(w.open + 0.5), sky(w.s_foot));
        assert_eq!(sky(0.3), 1.0, "the landing at the street is out under the sky");
        assert!(landing > 0.35, "the landing at the open end sees {landing:.3} of the sky");
        // (past the head the opening is seen through the portal at a lower angle: the foot no darker than under it)
        assert!(landing > mid && mid > 2.0 * portal && mid > 2.0 * foot, "{landing:.3} {mid:.3} {portal:.3} {foot:.3}");
        assert!(portal < 0.15 && foot < 0.15, "under the roof: {portal:.3} at the portal, {foot:.3} at the foot");
        // a wall faces across the well: it sees less than the landing
        let s = w.arc_s() * 0.8;
        let q = w.xz(s, -w.half);
        assert!(w.flight_y(s) + 0.5 < w.top_y - 1.0);
        let wall = room.visibility([q[0], w.flight_y(s) + 0.5, q[1]], [w.r[0], 0.0, w.r[1]], &patches);
        assert!(wall > 0.02 && wall < landing, "a wall sees {wall:.3}");
    }
    // the fill: the wells' inter-reflection and the station's light, a few per cent of the open sky
    for w in &b.wells {
        let f = w.fill();
        assert!((0.03..0.12).contains(&f), "fill {f:.3}");
    }
}

#[test]
fn the_wells_surfaces_take_the_sky_bake() {
    let (_, b) = build();
    let baked: Vec<_> = b.deck.structures.iter().filter(|s| s.name.contains(":well-") && s.name.ends_with(":interior")).collect();
    assert!(baked.len() >= 2, "{:?}", b.deck.structures.iter().map(|s| &s.name).collect::<Vec<_>>());
    for s in baked {
        let sky = s.mesh.sky.as_ref().expect("a well surface without its sky");
        let (lo, hi) = sky.iter().fold((f32::MAX, f32::MIN), |(a, c), v| (a.min(*v), c.max(*v)));
        assert!(lo < 0.1 && hi > 0.3, "{}: sky {lo:.3}..{hi:.3}", s.name);
    }
    // the coping and railing stand at the street: lit as open ground
    assert!(b.deck.structures.iter().any(|s| s.name.contains(":granite") && !s.name.ends_with(":interior") && s.mesh.sky.is_none()));
}

#[test]
fn a_well_from_its_mapped_way() {
    let d = subway::dimensions().unwrap();
    let w = Well::new([0.0, 0.0], [12.0, 0.0], 2.0, -5.0, 0.8, d).unwrap();
    // the open end across, the far end's apex at the mapped way's end plus the wall
    let ring = w.ring();
    assert!(ring.iter().all(|q| q[0] >= -1e-9 && q[0] <= 12.0 + WALL_M + 1e-9));
    assert!(w.over_flight([5.0, 0.0]) && !w.over_flight([5.0, w.half + WALL_M + 0.1]) && !w.over_flight([w.s_body() + 0.1, 0.0]));
    assert!((w.flight_y(w.s_top) - 2.0).abs() < 1e-12 && (w.flight_y(w.s_foot) + 5.0).abs() < 1e-9);
}

#[test]
fn street_wells_have_clean_recessed_steps_and_no_degenerate_newel_triangles() {
    let (_, b) = build();
    for s in b.deck.structures.iter().filter(|s| s.name.contains(":stainless:") || s.name.contains(":esc-steps:") || s.name.contains(":well-wall:")) {
        let pos = &s.mesh.positions;
        for tri in s.mesh.indices.chunks_exact(3) {
            let p = |k: u32| {
                let i = k as usize * 3;
                [pos[i] as f64, pos[i + 1] as f64, pos[i + 2] as f64]
            };
            let (a, b0, c) = (p(tri[0]), p(tri[1]), p(tri[2]));
            let (e1, e2) = ([b0[0] - a[0], b0[1] - a[1], b0[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
            let area2 = (e1[1] * e2[2] - e1[2] * e2[1]).powi(2) + (e1[2] * e2[0] - e1[0] * e2[2]).powi(2) + (e1[0] * e2[1] - e1[1] * e2[0]).powi(2);
            assert!(area2 > 1e-12, "{}: degenerate zero-area triangle found", s.name);
        }
    }
    // Escalator steps sit cleanly below concourse floor_y on the bottom flat run (recessed beneath raised comb plates)
    let floor_y = b.level_y[&-1];
    let esc_steps = b.deck.structures.iter().find(|s| s.name.contains(":esc-steps:")).expect("esc-steps mesh");
    let min_step_y = esc_steps.mesh.positions.chunks_exact(3).map(|p| p[1] as f64).fold(f64::MAX, f64::min);
    assert!(min_step_y < floor_y - 0.01, "esc-steps not recessed below concourse floor ({min_step_y:.4} vs {floor_y:.4})");
    // Riser drop must meet the >= 0.250 m rigid per-step escalator shader contract
    assert!(min_step_y <= floor_y - 0.25, "esc-steps riser drop < 0.25 m ({min_step_y:.4} vs {floor_y:.4})");
    // Every esc-steps vertex must remain inside the conveyor shader's acceptance window [s0 - 1.5*pitch - 0.05, s1 + 2.15*pitch + 0.05]
    for p in esc_steps.mesh.positions.chunks_exact(3) {
        let q = [p[0] as f64, p[2] as f64];
        let matched = b.wells.iter().any(|w| {
            let (s, x) = w.local(q);
            let c = w.conveyor(0.0);
            x.abs() <= w.half && s >= c.s0 - 1.5 * c.pitch - 0.05 && s <= c.s1 + 2.15 * c.pitch + 0.05 && (p[1] as f64) >= w.floor_y - 0.65 && (p[1] as f64) <= w.top_y + 0.35
        });
        assert!(matched, "esc-steps vertex {p:?} falls outside conveyor shader acceptance window");
    }
}

/// Evaluate the highest walkable triangle height directly over plan point `q` on `walk`.
fn walk_y_at(walk: &[[[f64; 3]; 3]], q: [f64; 2]) -> Option<f64> {
    let mut best: Option<f64> = None;
    for tri in walk {
        let (a, b, c) = (tri[0], tri[1], tri[2]);
        let det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if det.abs() < 1e-12 {
            continue;
        }
        let l1 = ((b[2] - c[2]) * (q[0] - c[0]) + (c[0] - b[0]) * (q[1] - c[2])) / det;
        let l2 = ((c[2] - a[2]) * (q[0] - c[0]) + (a[0] - c[0]) * (q[1] - c[2])) / det;
        let l3 = 1.0 - l1 - l2;
        if l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6 {
            let y = l1 * a[1] + l2 * b[1] + l3 * c[1];
            best = Some(best.map_or(y, |cur| cur.max(y)));
        }
    }
    best
}

#[test]
fn street_wells_seal_entry_threshold_and_perimeter_below_sidewalk_grade() {
    let lift = subway_deck::street_footway_lift_m().expect("CA street footway lift");
    assert!(
        (0.55..=0.80).contains(&lift),
        "Market St CA footway lift {lift:.4} m outside expected [0.55, 0.80] m"
    );

    let s = subway::station("Embarcadero").unwrap();
    let d = subway::dimensions().unwrap();
    let base = subway_deck::build(s, d, &|_, _| STREET_Y).unwrap();
    let lifted = subway_deck::build_on_terrain(s, d, &|_, _| STREET_Y).unwrap();
    assert!((lifted.datum_y - (base.datum_y + lift)).abs() < 1e-9, "build_on_terrain must lift datum_y by street_footway_lift_m");
    for level in [-1, -2, -3] {
        assert!(
            ((lifted.level_y[&level] - base.level_y[&level]) - lift).abs() < 1e-9,
            "level {level} must shift cleanly with footway datum"
        );
    }

    let granite = lifted.deck.structures.iter().find(|st| st.name.contains(":granite")).expect("granite street surround");
    // Zero degenerate triangles in granite surround & threshold apron
    let pos = &granite.mesh.positions;
    for tri in granite.mesh.indices.chunks_exact(3) {
        let p = |k: u32| {
            let i = k as usize * 3;
            [pos[i] as f64, pos[i + 1] as f64, pos[i + 2] as f64]
        };
        let (a, b0, c) = (p(tri[0]), p(tri[1]), p(tri[2]));
        let (e1, e2) = ([b0[0] - a[0], b0[1] - a[1], b0[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
        let area2 = (e1[1] * e2[2] - e1[2] * e2[1]).powi(2) + (e1[2] * e2[0] - e1[0] * e2[2]).powi(2) + (e1[0] * e2[1] - e1[1] * e2[0]).powi(2);
        assert!(area2 > 1e-12, "{}: degenerate zero-area triangle in granite surround", granite.name);
    }

    for (idx, w) in lifted.wells.iter().enumerate() {
        assert!((w.top_y - (STREET_Y + lift)).abs() < 1e-9, "well {idx} top_y not lifted");
        // Continuous walkable entry threshold covering the full approach apron up to s = 0 with zero vertical gap
        let y_sill = walk_y_at(&lifted.deck.walk, w.xz(-0.08, 0.0)).expect("missing walkable entry sill");
        let y_mouth = walk_y_at(&lifted.deck.walk, w.xz(0.05, 0.0)).expect("missing walkable top landing");
        let y_apron = walk_y_at(&lifted.deck.walk, w.xz(-0.90, 0.0)).expect("missing walkable beveled entry apron");
        assert!((y_sill - w.top_y).abs() < 1e-4, "well {idx} entry sill {y_sill:.4} != top_y {:.4}", w.top_y);
        assert!((y_sill - y_mouth).abs() < 1e-4, "well {idx} vertical step at s=0: {y_sill:.4} vs {y_mouth:.4}");
        assert!(y_apron < w.top_y - 0.12 && y_apron > w.top_y - 0.25, "well {idx} entry apron {y_apron:.4} did not bevel gently below {:.4}", w.top_y);

        // Rendered granite apron extends >= 1.0 m ahead of s = 0 and drops a full-depth foundation skirt >= 0.85 m below top_y
        let mut min_s = f64::MAX;
        let mut min_y = f64::MAX;
        for p in granite.mesh.positions.chunks_exact(3) {
            let (ls, lx) = w.local([p[0] as f64, p[2] as f64]);
            if ls >= -1.5 && ls <= w.open + 1.5 && lx.abs() <= w.half + 1.2 {
                min_s = min_s.min(ls);
                min_y = min_y.min(p[1] as f64);
            }
        }
        assert!(min_s <= -1.00, "well {idx} granite threshold apron only reached s={min_s:.3}");
        assert!(min_y <= w.top_y - 0.85, "well {idx} granite foundation skirt only dropped to {min_y:.3} vs top_y {:.3}", w.top_y);
    }
}

#[test]
fn street_well_bottom_landing_seals_under_newel_and_sits_flush_with_concourse() {
    let (_, b) = build();
    let d = subway::dimensions().unwrap();
    let esc_w = d.get("escalatorWidth").unwrap();
    let floor_y = b.level_y[&-1];

    // Collect every horizontal-ish bottom-landing triangle (`well-floor` and `stainless`) in the street wells
    let mut landing_tris: Vec<(&str, [[f64; 3]; 3], [f32; 3])> = vec![];
    for st in b.deck.structures.iter().filter(|s| s.name.contains(":well-floor:") || s.name.contains(":stainless:")) {
        let pos = &st.mesh.positions;
        let col = &st.mesh.colors;
        for tri in st.mesh.indices.chunks_exact(3) {
            let p = |k: u32| {
                let i = k as usize * 3;
                [pos[i] as f64, pos[i + 1] as f64, pos[i + 2] as f64]
            };
            let (a, b0, c) = (p(tri[0]), p(tri[1]), p(tri[2]));
            let (y_min, y_max) = (a[1].min(b0[1]).min(c[1]), a[1].max(b0[1]).max(c[1]));
            if y_min >= floor_y - 0.01 && y_max <= floor_y + 0.02 && (y_max - y_min) < 0.002 {
                let i0 = tri[0] as usize * 3;
                let rgb = [col[i0], col[i0 + 1], col[i0 + 2]];
                landing_tris.push((st.name.as_str(), [a, b0, c], rgb));
            }
        }
    }

    let sample_at = |q: [f64; 2]| -> Option<(&str, f64, [f32; 3])> {
        let mut best: Option<(&str, f64, [f32; 3])> = None;
        for &(name, tri, rgb) in &landing_tris {
            let (a, b0, c) = (tri[0], tri[1], tri[2]);
            let det = (b0[2] - c[2]) * (a[0] - c[0]) + (c[0] - b0[0]) * (a[2] - c[2]);
            if det.abs() < 1e-12 {
                continue;
            }
            let l1 = ((b0[2] - c[2]) * (q[0] - c[0]) + (c[0] - b0[0]) * (q[1] - c[2])) / det;
            let l2 = ((c[2] - a[2]) * (q[0] - c[0]) + (a[0] - c[0]) * (q[1] - c[2])) / det;
            let l3 = 1.0 - l1 - l2;
            if l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6 {
                let y = l1 * a[1] + l2 * b0[1] + l3 * c[1];
                if best.is_none_or(|cur| y > cur.1) {
                    best = Some((name, y, rgb));
                }
            }
        }
        best
    };

    assert_eq!(b.wells.len(), 6);
    for (idx, w) in b.wells.iter().enumerate() {
        let xl = -w.half;
        let xs0 = xl + 0.2;
        let xs1 = xs0 + esc_w;
        let xr = xs1 + 0.2;
        // 1. ZERO black void hole under left/right escalator newels (`xl..xs0` and `xs1..xr`) or across
        //    the entire bottom access plate (`s_end - 0.90 .. s_end - 0.05`) and stair landing (`xr..+half`)!
        for &s_off in &[0.85, 0.50, 0.15] {
            let s = w.s_end - s_off;
            for xi in 0..=30 {
                let x = -w.half + 0.04 + (2.0 * w.half - 0.08) * (xi as f64 / 30.0);
                let hit = sample_at(w.xz(s, x));
                assert!(
                    hit.is_some(),
                    "well {idx}: black void hole in bottom landing at s=s_end-{s_off:.2}, x={x:.3} (under-newel zone xs1={xs1:.2}..xr={xr:.2})"
                );
            }
        }
        // Specifically verify the old 0.20 m hole under the right escalator newel (`xs1 + 0.10`) is sealed with stainless
        let newel_hit = sample_at(w.xz(w.s_end - 0.40, xs1 + 0.10)).expect("under-newel bottom stainless deck");
        assert!(newel_hit.0.contains(":stainless:"), "well {idx}: under-newel deck is {}, want stainless", newel_hit.0);
        assert!((newel_hit.1 - floor_y).abs() <= 0.005, "well {idx}: under-newel deck y={:.4} vs floor_y={floor_y:.4}", newel_hit.1);

        // 2. Stair bottom landing sits flush (`<= 2.5 mm`, not `+6 mm`) with matching light concourse tone,
        //    and meets a brushed-stainless expansion strip along `s_end`.
        let stair_x = 0.5 * (xr + w.half);
        let stair_hit = sample_at(w.xz(w.s_end - 0.40, stair_x)).expect("stair bottom landing");
        assert!(stair_hit.0.contains(":well-floor:"), "well {idx}: stair landing mesh {}", stair_hit.0);
        assert!(
            (stair_hit.1 - floor_y).abs() <= 0.0025,
            "well {idx}: stair landing raised by {:.4} m above floor_y (> 2.5 mm)",
            stair_hit.1 - floor_y
        );
        let luma = 0.2126 * stair_hit.2[0] + 0.7152 * stair_hit.2[1] + 0.0722 * stair_hit.2[2];
        assert!(luma >= 0.60, "well {idx}: stair landing too dark (luma={luma:.3} < 0.60)");
        let exp_hit = sample_at(w.xz(w.s_end + 0.015, stair_x)).expect("stair stainless expansion strip");
        assert!(exp_hit.0.contains(":stainless:"), "well {idx}: missing stainless expansion strip at s_end");
    }
}
