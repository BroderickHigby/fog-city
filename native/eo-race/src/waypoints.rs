//! A course's waypoints (the browser game's `race/waypoints.mjs`): floating
//! chevron boards at the turns, arrow banners over the course between them,
//! the next-turn warning ("Left · 120 m") and the way back to the course.
//! Everything is placed from the course itself.
//!
//! - Turns: every bend of at least 26 degrees over 40 m that stays turned
//!   (20 degrees over 60 m). A turn gets a row of boards at its outside,
//!   facing the approach and pointing the way; a board that would stand in a
//!   building moves in toward the road; one a building hides from the
//!   approach rises (an arrow in the sky). The boards float: the lower edge
//!   stands 2.8 m up, over a van's roof.
//! - Banners: one over the course every 200 m between the turns.
//! - The HUD: the next turn from 4 s of travel (150 m at least) before it,
//!   and an arrow back to the course when the car is 12 m or more off it.
//!
//! Sides: + right of travel, as [`crate::route`] (a turn's `side` +1 turns
//! right, as the driver sees it).

use crate::route::Route;
use crate::wrap;
use std::f64::consts::PI;

pub struct Board {
    pub w: f64,
    pub h: f64,
    /// Centre above the ground.
    pub y: f64,
    /// A hidden board rises this far at most.
    pub rise: f64,
}

pub struct WaypointRule {
    /// A turn: at least this much (rad) over `window` m; turns closer than `merge` m are one.
    pub turn: f64,
    pub window: f64,
    pub merge: f64,
    pub sharp: f64,
    /// The turn's own angle over 60 m at least this much (a jog that turns back is none).
    pub net: f64,
    pub sharp_row: [f64; 4],
    pub bend_at: [f64; 4],
    /// Past the kerb.
    pub out: f64,
    pub board: Board,
    pub eye: f64,
    pub sight: f64,
    pub banner_every: f64,
    pub banner_min: f64,
    pub banner_clear: f64,
    pub banner: Board,
    pub warn_seconds: f64,
    pub warn_min: f64,
    pub off_dist: f64,
    pub back_ahead: f64,
}

pub const WAYPOINTS: WaypointRule = WaypointRule {
    turn: 0.45,
    window: 40.0,
    merge: 45.0,
    sharp: 1.05,
    net: 0.35,
    sharp_row: [-6.0, -0.5, 5.0, 10.5],
    bend_at: [-16.0, -5.5, 5.0, 15.5],
    out: 1.6,
    board: Board { w: 5.0, h: 3.2, y: 4.4, rise: 7.0 },
    eye: 1.3,
    sight: 150.0,
    banner_every: 200.0,
    banner_min: 150.0,
    banner_clear: 45.0,
    banner: Board { w: 8.0, h: 2.0, y: 7.4, rise: 0.0 },
    warn_seconds: 4.0,
    warn_min: 150.0,
    off_dist: 12.0,
    back_ahead: 20.0,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Corner {
    /// The apex.
    pub s: f64,
    /// Rad, + right.
    pub angle: f64,
    /// +1 right, -1 left.
    pub side: f64,
    pub sharp: bool,
}

/// The turns of `route` from `from` to `to`.
pub fn corners(route: &Route, from: f64, to: f64) -> Vec<Corner> {
    let w = &WAYPOINTS;
    let step = 2.0;
    let h = w.window / 2.0;
    let turn_at = |s: f64| route.turn(s, h);
    // (a group's apex: the middle of the run of samples at its largest turn,
    // so a square corner's flat top gives its centre)
    struct Group {
        s: f64,
        t: f64,
        top: (f64, f64),
        from: f64,
        to: f64,
    }
    let mut groups: Vec<Group> = vec![];
    let mut s = from + h;
    while s <= to - h {
        let t = turn_at(s).abs();
        if t >= w.turn && t >= turn_at(s - step).abs() - 1e-9 && t >= turn_at(s + step).abs() - 1e-9 {
            match groups.last_mut() {
                Some(g) if s - g.to < w.merge => {
                    if t > g.t + 1e-3 {
                        g.t = t;
                        g.top = (s, s);
                    } else if t > g.t - 1e-3 && s - g.top.1 <= step + 1e-9 {
                        g.top.1 = s;
                    }
                    g.s = (g.top.0 + g.top.1) / 2.0;
                    g.to = s;
                }
                _ => groups.push(Group { s, t, top: (s, s), from: s, to: s }),
            }
        }
        s += step;
    }
    let net_at = |s: f64| route.turn(s, 30.0);
    groups
        .iter()
        .map(|g| {
            let mut angle = net_at(g.s);
            let mut s = g.from - 10.0;
            while s <= g.to + 10.0 {
                let a = net_at(s);
                if a.abs() > angle.abs() {
                    angle = a;
                }
                s += step;
            }
            Corner { s: g.s, angle, side: if angle >= 0.0 { 1.0 } else { -1.0 }, sharp: angle.abs() >= w.sharp }
        })
        .filter(|c| c.angle.abs() >= w.net)
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BoardPlace {
    pub x: f64,
    pub z: f64,
    /// Centre above the ground.
    pub y: f64,
    pub ground: f64,
    /// The way the face looks (back along the approach), as a yaw.
    pub heading: f64,
    /// +1: the arrow points right as the driver sees it.
    pub side: f64,
    pub s: f64,
    pub offset: f64,
}

/// What a board's placement asks of the city.
pub struct Ctx<'a> {
    /// True inside a building or a wall, `r` m around (x, z).
    pub inside: &'a dyn Fn(f64, f64, f64) -> bool,
    /// True when nothing hides b from a.
    pub seen: &'a dyn Fn([f64; 3], [f64; 3]) -> bool,
    pub ground: &'a dyn Fn(f64, f64) -> f64,
    /// The metre the approach starts at (the turn before, or the start).
    pub prev: f64,
}

/// The chevron boards of one turn.
pub fn corner_boards(route: &Route, c: &Corner, ctx: &Ctx) -> Vec<BoardPlace> {
    let w = &WAYPOINTS;
    let mut out = vec![];
    let approach = route.heading(c.s - 30.0);
    let from = (c.s - w.sight).max(ctx.prev + 20.0).max(0.0);
    let mut eye_s = vec![];
    for s in [c.s - 40.0, (c.s - 40.0 + from) / 2.0, from] {
        if s >= from - 1.0 && !eye_s.contains(&s) {
            eye_s.push(s);
        }
    }
    let eyes: Vec<[f64; 3]> = eye_s
        .iter()
        .map(|&s| {
            let p = route.at(s, route.lane(s));
            [p.x, (ctx.ground)(p.x, p.z) + w.eye, p.z]
        })
        .collect();
    let rise = |x: f64, z: f64, g: f64| {
        let mut y = w.board.y;
        while y < w.board.y + w.board.rise && !eyes.iter().all(|&e| (ctx.seen)(e, [x, g + y, z])) {
            y += 0.5;
        }
        y
    };
    // the board's two ends lie across its face, half its width out
    let blocked = |x: f64, z: f64, face: f64| {
        let (ex, ez) = (-face.cos() * w.board.w / 2.0, face.sin() * w.board.w / 2.0);
        (ctx.inside)(x, z, 0.6) || (ctx.inside)(x + ex, z + ez, 0.4) || (ctx.inside)(x - ex, z - ez, 0.4)
    };
    if c.sharp {
        // straight ahead of the approach, across the street it turns into, at its far kerb
        let (px, pz) = route.point(c.s);
        let exit = route.heading(c.s + 30.0);
        let half = route.width(c.s + 15.0) / 2.0;
        let (dx, dz) = (approach.sin(), approach.cos());
        let (ox, oz) = (exit.sin(), exit.cos());
        let across = wrap(exit - approach).sin().abs().max(0.5);
        for &k in &w.sharp_row {
            let mut reach = (half + w.out) / across;
            let at = |r: f64| (px + dx * r + ox * k, pz + dz * r + oz * k);
            let mut p = at(reach);
            while blocked(p.0, p.1, approach) && reach * across > half - 0.6 {
                reach -= 0.5;
                p = at(reach);
            }
            if blocked(p.0, p.1, approach) {
                continue;
            }
            let g = (ctx.ground)(p.0, p.1);
            let y = rise(p.0, p.1, g);
            out.push(BoardPlace { x: p.0, z: p.1, y, ground: g, heading: wrap(approach + PI), side: c.side, s: c.s, offset: -c.side * reach * across });
        }
        return out;
    }
    for &a in &w.bend_at {
        let s = c.s + a;
        let half = route.width(s) / 2.0;
        // the outside of the turn
        let mut off = -c.side * (half + w.out);
        let mut p = route.at(s, off);
        while blocked(p.x, p.z, p.heading) && off.abs() > half - 0.6 {
            off += c.side * 0.5;
            p = route.at(s, off);
        }
        if blocked(p.x, p.z, p.heading) {
            continue;
        }
        let g = (ctx.ground)(p.x, p.z);
        let y = rise(p.x, p.z, g);
        out.push(BoardPlace { x: p.x, z: p.z, y, ground: g, heading: wrap(p.heading + PI), side: c.side, s, offset: off });
    }
    out
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Banner {
    pub s: f64,
    pub x: f64,
    pub z: f64,
    pub heading: f64,
}

/// The arrow banners over the course: every 200 m, none near a turn's apex.
pub fn banners(route: &Route, from: f64, to: f64, corners: &[Corner]) -> Vec<Banner> {
    let w = &WAYPOINTS;
    let mut out = vec![];
    let mut s = from + w.banner_min;
    while s < to - 40.0 {
        if let Some(c) = corners.iter().find(|c| (c.s - s).abs() < w.banner_clear) {
            s = c.s + w.banner_clear;
            continue;
        }
        let p = route.at(s, 0.0);
        out.push(Banner { s, x: p.x, z: p.z, heading: p.heading });
        s += w.banner_every;
    }
    out
}

/// The next turn ahead of metre `s` and its distance.
pub fn next_corner(corners: &[Corner], s: f64) -> Option<(&Corner, f64)> {
    corners.iter().find(|c| c.s > s - 5.0).map(|c| (c, (c.s - s).max(0.0)))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Warning {
    pub side: f64,
    pub hard: bool,
    pub angle: f64,
    pub dist: f64,
    /// The distance as shown: whole tens, 10 at least.
    pub shown_m: u32,
}

impl Warning {
    /// "Left · 120 m", "Hard right · 40 m".
    pub fn text(&self) -> String {
        let word = match (self.hard, self.side > 0.0) {
            (true, true) => "Hard right",
            (true, false) => "Hard left",
            (false, true) => "Right",
            (false, false) => "Left",
        };
        format!("{word} \u{b7} {} m", self.shown_m)
    }
}

/// The turn warning for a car at metre `s` doing `speed` m/s.
pub fn turn_warning(corners: &[Corner], s: f64, speed: f64) -> Option<Warning> {
    let w = &WAYPOINTS;
    let (c, dist) = next_corner(corners, s)?;
    if dist > w.warn_min.max(speed.abs() * w.warn_seconds) {
        return None;
    }
    let shown_m = ((dist / 10.0).round() * 10.0).max(10.0) as u32;
    Some(Warning { side: c.side, hard: c.sharp && c.angle.abs() > 2.0, angle: c.angle, dist, shown_m })
}

/// The way back to the course for a car off it: (bearing in the car's own
/// frame, 0 ahead and + right; distance), or None while on it.
pub fn back_to_course(route: &Route, x: f64, z: f64, yaw: f64, best: f64) -> Option<(f64, f64)> {
    let near = route.nearest(x, z);
    if near.dist <= WAYPOINTS.off_dist {
        return None;
    }
    let (px, pz) = route.point(best.max(near.s) + WAYPOINTS.back_ahead);
    // (a yaw grows to the left: the bearing to the right is its negative)
    Some((-wrap((px - x).atan2(pz - z) - yaw), near.dist))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// South 500 m, right (west) 500 m, a gentle left back toward the south 600 m.
    fn course() -> Route {
        let mut pts = vec![[0.0, 0.0], [0.0, 500.0], [-500.0, 500.0]];
        // a 30 degree bend to the left over 40 m, then on
        let h0: f64 = -std::f64::consts::FRAC_PI_2;
        let mut p = [-500.0, 500.0];
        for i in 1..=20 {
            let h = h0 + (30.0f64).to_radians() * i as f64 / 20.0;
            p = [p[0] + 2.0 * h.sin(), p[1] + 2.0 * h.cos()];
            pts.push(p);
        }
        let h = h0 + (30.0f64).to_radians();
        pts.push([p[0] + 560.0 * h.sin(), p[1] + 560.0 * h.cos()]);
        let n = pts.len() - 1;
        Route::new(&pts, &vec![12.0; n], &vec![0; n], vec!["A".into()])
    }

    #[test]
    fn the_turns_a_sharp_right_and_a_bend_left() {
        let r = course();
        let cs = corners(&r, 0.0, r.length);
        assert_eq!(cs.len(), 2, "{cs:?}");
        assert!((cs[0].s - 500.0).abs() < 10.0 && cs[0].side > 0.0 && cs[0].sharp, "{:?}", cs[0]);
        assert!((cs[0].angle - std::f64::consts::FRAC_PI_2).abs() < 0.2);
        assert!(cs[1].side < 0.0 && !cs[1].sharp, "{:?}", cs[1]);
    }

    #[test]
    fn boards_stand_outside_the_turn_out_of_buildings_facing_the_approach() {
        let r = course();
        let cs = corners(&r, 0.0, r.length);
        let ground = |_: f64, _: f64| 0.0;
        let seen = |_: [f64; 3], _: [f64; 3]| true;
        // a building fills x > 8 near the first corner (straight ahead of the approach is +z ... none there)
        let inside = |x: f64, z: f64, _r: f64| x > 8.0 && (450.0..520.0).contains(&z);
        for (i, c) in cs.iter().enumerate() {
            let ctx = Ctx { inside: &inside, seen: &seen, ground: &ground, prev: if i > 0 { cs[i - 1].s } else { 0.0 } };
            let b = corner_boards(&r, c, &ctx);
            assert!(b.len() >= 3, "{i}: {}", b.len());
            let approach = r.heading(c.s - 30.0);
            for p in &b {
                assert!(!inside(p.x, p.z, 0.6));
                assert_eq!(p.offset.signum(), -c.side, "on the outside");
                assert!((p.heading - approach - PI).cos() > 0.2, "faces the approach");
                assert!(p.y - WAYPOINTS.board.h / 2.0 >= 2.75, "floats over a van");
            }
        }
        // the sharp right's row: straight ahead of the approach (south), past the far kerb of the street it turns into
        let ctx = Ctx { inside: &|_, _, _| false, seen: &seen, ground: &ground, prev: 0.0 };
        let b = corner_boards(&r, &cs[0], &ctx);
        assert!(b.iter().all(|p| p.z > 500.0 + 6.0), "{b:?}");
        // a hidden board rises
        let hide = |_: [f64; 3], b: [f64; 3]| b[1] > 8.0;
        let ctx = Ctx { inside: &|_, _, _| false, seen: &hide, ground: &ground, prev: 0.0 };
        assert!(corner_boards(&r, &cs[1], &ctx).iter().all(|p| p.y > 8.0 && p.y <= WAYPOINTS.board.y + WAYPOINTS.board.rise));
    }

    #[test]
    fn banners_between_the_turns_and_the_warning_early_enough() {
        let r = course();
        let cs = corners(&r, 0.0, r.length);
        let bs = banners(&r, 0.0, r.length, &cs);
        assert!(bs.len() >= 5);
        assert!(bs.iter().all(|b| cs.iter().all(|c| (c.s - b.s).abs() >= WAYPOINTS.banner_clear - 1e-6)));
        for c in &cs {
            for v in [20.0, 35.0, 45.0] {
                let s = c.s - v * 2.6;
                let w = turn_warning(std::slice::from_ref(c), s, v).unwrap_or_else(|| panic!("no warning at {v}"));
                assert!(w.text().starts_with(if c.side > 0.0 { "Hard right" } else { "Left" }) || w.text().starts_with("Right"), "{}", w.text());
                assert!(w.text().ends_with(" m"));
            }
        }
        assert_eq!(turn_warning(&cs, cs[0].s - 400.0, 20.0), None);
        let w = turn_warning(&cs, cs[1].s - 118.0, 20.0).unwrap();
        assert_eq!(w.text(), "Left \u{b7} 120 m");
    }

    #[test]
    fn off_the_course_an_arrow_points_back() {
        let r = course();
        let s = 200.0;
        let p = r.at(s, 0.0);
        assert_eq!(back_to_course(&r, p.x, p.z, p.heading, s), None);
        // 30 m right of the course, facing along it: the way back is ahead and to the left
        let off = r.at(s, 30.0);
        let (bearing, dist) = back_to_course(&r, off.x, off.z, p.heading, s).unwrap();
        assert!((dist - 30.0).abs() < 1e-6);
        assert!(bearing < -0.3 && bearing > -PI / 2.0 - 0.3, "{bearing}");
    }
}
