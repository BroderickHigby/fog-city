//! The courses (the browser game's `course.mjs` and `courses.mjs`): which
//! streets each follows, its start and finish metres, laps and gates; a
//! car's counted progress; who leads; where a car is put back on the course;
//! and the help rule that puts a stuck or lost car back by itself.

use anyhow::{Result, anyhow};

use crate::route::{Near, Pose, Route};
use crate::router::{Graph, Stop};
use crate::{DT, wrap};

/// A course as data.
#[derive(Clone, Copy, Debug)]
pub struct CourseDef {
    pub id: &'static str,
    pub name: &'static str,
    /// The streets it runs, for the HUD.
    pub short: &'static str,
    pub laps: u32,
    /// A loop: the last stop is the first, the lap is driven `laps` times.
    pub closed: bool,
    /// The line, metres from the first stop (room for the grid behind it).
    pub start: f64,
    /// Metres of road past the line.
    pub run_out: f64,
    /// The field's pace on it (a share of each rival's own).
    pub pace: f64,
    pub stops: &'static [Stop],
    /// On an open course, the stop the finish line stands at (later stops are the run-out).
    pub finish_stop: usize,
}

const fn stop(on: &'static str, cross: Option<&'static str>, lat: f64, lon: f64) -> Stop {
    Stop { on, cross, near: (lat, lon) }
}

/// The opening race of the browser game (its first race, polished in its
/// PR 186): Beach St at Powell St by Pier 39, east to The Embarcadero, then
/// south past the piers to the Ferry Building clock tower.
pub const OPENING: CourseDef = CourseDef {
    id: "opening",
    name: "Pier 39 to the Ferry Building",
    short: "Pier 39 \u{b7} The Embarcadero \u{b7} Ferry Building",
    laps: 1,
    closed: false,
    start: 60.0,
    run_out: 0.0,
    pace: 0.72,
    stops: &[
        stop("Beach Street", Some("Powell Street"), 37.80770, -122.41235),
        stop("Beach Street", Some("The Embarcadero"), 37.80816, -122.40939),
        stop("The Embarcadero", None, 37.79548, -122.39412),
        stop("The Embarcadero", Some("Mission Street"), 37.79372, -122.39261),
    ],
    finish_stop: 2,
};

/// The race the owner first asked for: the Ferry Building to Marina Green.
pub const NORTH: CourseDef = CourseDef {
    id: "north",
    name: "Ferry Building to the Marina",
    short: "The Embarcadero \u{b7} Bay St \u{b7} Laguna St \u{b7} Marina Blvd",
    laps: 1,
    closed: false,
    start: 40.0,
    run_out: 0.0,
    pace: 0.95,
    stops: &[
        stop("The Embarcadero", None, 37.79505, -122.39373),
        stop("The Embarcadero", Some("Bay Street"), 37.80669, -122.40563),
        stop("Bay Street", Some("Laguna Street"), 37.80327, -122.43171),
        stop("Laguna Street", Some("Marina Boulevard"), 37.80518, -122.43209),
        stop("Marina Boulevard", None, 37.80611, -122.43988),
        stop("Marina Boulevard", Some("Divisadero Street"), 37.80559, -122.44400),
    ],
    finish_stop: 4,
};

/// Russian Hill: Bay St, up Polk St, over Filbert St's crest at Hyde St and
/// down the steepest block, then down Taylor St. The crests throw a car.
pub const HILLS: CourseDef = CourseDef {
    id: "hills",
    name: "Russian Hill",
    short: "Bay \u{b7} Polk \u{b7} Filbert over Hyde \u{b7} Taylor",
    laps: 1,
    closed: true,
    start: 40.0,
    run_out: 180.0,
    pace: 0.9,
    stops: &[
        stop("Bay Street", Some("Taylor Street"), 37.80542, -122.41526),
        stop("Bay Street", Some("Polk Street"), 37.80436, -122.42348),
        stop("Polk Street", Some("Filbert Street"), 37.79970, -122.42255),
        stop("Filbert Street", Some("Taylor Street"), 37.80076, -122.41432),
        stop("Taylor Street", Some("Bay Street"), 37.80542, -122.41526),
    ],
    finish_stop: 0,
};

/// Alamo Square and the Panhandle: west on Oak St, Masonic Ave, east on Fell
/// St along the Panhandle, Steiner St past the Painted Ladies, Fulton St,
/// Scott St, two laps. The stops are junctions read from the city data.
pub const ALAMO: CourseDef = CourseDef {
    id: "alamo",
    name: "Alamo Square and the Panhandle",
    short: "Oak \u{b7} Masonic \u{b7} Fell \u{b7} Steiner \u{b7} Fulton \u{b7} Scott",
    laps: 2,
    closed: true,
    start: 40.0,
    run_out: 180.0,
    pace: 0.92,
    // (the way the one-way streets run: west on Oak, east on Fell)
    stops: &[
        stop("Oak Street", Some("Central Avenue"), 37.77231, -122.44404),
        stop("Masonic Avenue", Some("Oak Street"), 37.77209, -122.44574),
        stop("Fell Street", Some("Masonic Avenue"), 37.77300, -122.44591),
        stop("Steiner Street", Some("Fell Street"), 37.77470, -122.43267),
        stop("Fulton Street", Some("Steiner Street"), 37.77750, -122.43324),
        stop("Scott Street", Some("Fulton Street"), 37.77708, -122.43653),
        stop("Oak Street", Some("Scott Street"), 37.77335, -122.43577),
        stop("Oak Street", Some("Central Avenue"), 37.77231, -122.44404),
    ],
    finish_stop: 0,
};

pub const COURSES: [CourseDef; 4] = [OPENING, NORTH, HILLS, ALAMO];

pub fn course_def(id: &str) -> Option<&'static CourseDef> {
    COURSES.iter().find(|c| c.id == id)
}

/// Checkpoint gates: one each `GATE_EVERY_M` from `GATE_FIRST_M` after the line.
pub const GATE_EVERY_M: f64 = 700.0;
pub const GATE_FIRST_M: f64 = 400.0;

/// A built course.
#[derive(Clone, Debug)]
pub struct Course {
    pub def: CourseDef,
    pub route: Route,
    pub start: f64,
    pub finish: f64,
    pub lap_length: f64,
    pub gates: Vec<f64>,
    /// Each sample of the line where a car on the race lane stands on the
    /// carriageway (`fit::clear_samples`); empty: every sample (no surface known).
    pub clear: Vec<bool>,
    /// Each grid row's carriageway (`fit::room_at`): its left and right
    /// edges, metres right of the line; empty: the route's width (no surface known).
    pub grid_room: Vec<[f64; 2]>,
}

impl Course {
    /// Build `def` on the street graph. `plan(lat, lon)`: the drawn plan point.
    pub fn build(graph: &Graph, def: &CourseDef, plan: &dyn Fn(f64, f64) -> [f64; 2]) -> Result<Course> {
        Self::build_on(graph, def, plan, None)
    }

    /// [`Course::build`], with the line kept on the drawn carriageway
    /// (`road(x, z)`, the host's street surface; see [`crate::fit`]).
    pub fn build_on(graph: &Graph, def: &CourseDef, plan: &dyn Fn(f64, f64) -> [f64; 2], road: Option<crate::fit::Road>) -> Result<Course> {
        let lap = graph.route(def.stops, plan)?;
        let lap = match road {
            Some(road) => crate::fit::keep_on_carriageway(&lap, road),
            None => lap,
        };
        let (route, start, finish, lap_length) = if def.closed {
            // unrolled: the lap `laps` times and a run-out, one line
            let n = lap.xs.len();
            let mut pts: Vec<[f64; 2]> = vec![];
            let (mut ws, mut st) = (vec![], vec![]);
            let mut push = |i: usize, pts: &mut Vec<[f64; 2]>| {
                pts.push([lap.xs[i], lap.zs[i]]);
                ws.push(lap.widths[i]);
                st.push(lap.street[i]);
            };
            for k in 0..def.laps {
                for i in if k == 0 { 0 } else { 1 }..n {
                    push(i, &mut pts);
                }
            }
            for i in 1..n {
                if lap.cum[i] > def.run_out {
                    break;
                }
                push(i, &mut pts);
            }
            ws.remove(0);
            st.remove(0);
            let r = Route::new(&pts, &ws, &st, lap.names.clone());
            let start = def.start;
            (r, start, start + def.laps as f64 * lap.length, lap.length)
        } else {
            // the finish: where the line passes the finish stop
            let at = def.stops[def.finish_stop];
            let node = graph.resolve(&at, plan(at.near.0, at.near.1))?;
            let p = graph.nodes[node as usize];
            let finish = lap.nearest(p[0], p[1]).s;
            let finish = if finish > def.start + 200.0 { finish } else { lap.length - def.run_out.max(60.0) };
            let start = def.start;
            let len = finish - start;
            (lap, start, finish, len)
        };
        if finish <= start + 100.0 {
            return Err(anyhow!("course {} is too short ({:.0} m)", def.id, finish - start));
        }
        let mut gates = vec![];
        let mut s = start + GATE_FIRST_M;
        while s < finish - 100.0 {
            gates.push(s.round());
            s += GATE_EVERY_M;
        }
        let clear = road.map(|road| crate::fit::clear_samples(&route, road)).unwrap_or_default();
        let grid_room = road.map(|road| crate::field::grid_rooms(&route, start, road)).unwrap_or_default();
        Ok(Course { def: *def, route, start, finish, lap_length, gates, clear, grid_room })
    }

    /// Racing metres from the line to the finish.
    pub fn length(&self) -> f64 {
        self.finish - self.start
    }

    /// A car on the race lane at `s` stands on the carriageway.
    pub fn clear_at(&self, s: f64) -> bool {
        if self.clear.is_empty() {
            return true;
        }
        let i = ((s.clamp(0.0, self.route.length) / crate::route::STEP_M).round() as usize).min(self.clear.len() - 1);
        self.clear[i]
    }

    /// The lap a counted metre is on (1-based).
    pub fn lap_of(&self, s: f64) -> u32 {
        if !self.def.closed {
            return 1;
        }
        (((s - self.start) / self.lap_length).floor() as i64 + 1).clamp(1, self.def.laps as i64) as u32
    }
}

// ------------------------------------------------------------------ progress

/// Progress counts only this close to the line (m), in steps no longer than
/// `JUMP_M`: a shortcut or a snap to another part of the line does not count.
pub const ON_ROUTE_M: f64 = 25.0;
pub const JUMP_M: f64 = 60.0;
/// "Wrong way" after this much backward travel (m).
pub const WRONG_WAY_M: f64 = 60.0;

/// A car's progress: `s` where it is, `best` the counted metre, `gate` the
/// next gate to pass, `back` backward travel, `dist` from the line.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Progress {
    pub s: f64,
    pub best: f64,
    pub gate: usize,
    pub back: f64,
    pub dist: f64,
}

impl Progress {
    pub fn at(s: f64) -> Self {
        Progress { s, best: s, gate: 0, back: 0.0, dist: 0.0 }
    }

    /// One tick: `near` is the car's nearest point (in its window).
    pub fn advance(&self, near: Near, gates: &[f64]) -> Progress {
        let counts = near.dist <= ON_ROUTE_M && (near.s - self.s).abs() <= JUMP_M;
        if !counts {
            return Progress { dist: near.dist, ..*self };
        }
        let back = if near.s < self.s { self.back + (self.s - near.s) } else { (self.back - (near.s - self.s)).max(0.0) };
        let mut best = self.best.max(near.s);
        let mut gate = self.gate;
        // a gate counts when reached in order; a car cannot count past a gate it skipped
        while gate < gates.len() && best >= gates[gate] {
            gate += 1;
        }
        if gate < gates.len() {
            best = best.min(gates[gate] + JUMP_M);
        }
        Progress { s: near.s, best, gate, back, dist: near.dist }
    }

    pub fn wrong_way(&self) -> bool {
        self.back > WRONG_WAY_M
    }

    /// Every gate passed and the finish metre reached.
    pub fn crossed(&self, course: &Course) -> bool {
        self.gate >= course.gates.len() && self.best >= course.finish
    }
}

/// The gap between two cars in seconds: route metres over the speed of the
/// car behind (at least 8 m/s), as the HUD shows it.
pub fn gap_seconds(ahead_s: f64, behind_s: f64, behind_speed: f64) -> f64 {
    (ahead_s - behind_s).abs() / behind_speed.abs().max(8.0)
}

/// "1:02.4"
pub fn race_clock(seconds: f64) -> String {
    let whole = seconds.max(0.0);
    let m = (whole / 60.0).floor();
    let rest = whole - m * 60.0;
    format!("{}:{:04.1}", m as u32, rest)
}

// ------------------------------------------------------------------ respawn

/// The respawn steps back out of a sharp turn: the line may turn at most
/// `turn` rad over the next `ahead` m, stepping back at most `back` m.
pub const RESPAWN_TURN: (f64, f64, f64) = (30.0, 0.35, 60.0);

/// A car stuck at its counted metre is put back this far past it at the
/// least, and at most this far (m): past what holds it.
pub const PAST_OBSTACLE_M: (f64, f64) = (8.0, 60.0);

/// Where a car is put back: the last counted metre less 15 m, in the race
/// lane, facing along the line, never in a sharp turn, and only where the
/// car stands on the carriageway (`Course::clear_at`). `past`: the car is
/// stuck where it is (on a kerb, against something), so the first such
/// place past it instead, when there is one in reach.
pub fn respawn_pose(course: &Course, best: f64, past: bool) -> (f64, Pose) {
    let r = &course.route;
    let (ahead, turn, back) = RESPAWN_TURN;
    let turn_at = |s: f64| wrap(r.heading(s + ahead) - r.heading(s)).abs();
    let good = |s: f64| turn_at(s) <= turn && course.clear_at(s);
    if past {
        let (near, far) = PAST_OBSTACLE_M;
        let mut s = best + near;
        while s <= (best + far).min(r.length - ahead) {
            if good(s) {
                return (s, r.at(s, r.lane(s)));
            }
            s += crate::route::STEP_M;
        }
    }
    let s0 = (best - 15.0).max(course.start.min(best));
    let mut s = s0;
    while s > (s0 - back).max(0.0) && !good(s) {
        s -= 5.0;
    }
    if !good(s) {
        s = s0;
    }
    (s, r.at(s, r.lane(s)))
}

/// A put-back car rolls at the larger of 12 m/s and 60% of its speed one
/// second before, and has no car contact for 1.5 s.
pub fn respawn_speed(speed_before: f64) -> f64 {
    (0.6 * speed_before.abs()).max(12.0)
}
pub const RESPAWN_GRACE_TICKS: u32 = 90;

// ------------------------------------------------------------------ help

/// The help rule ("if I crash, it's not the end"): stuck (under `slow` m/s,
/// or tipped) for `stuck` s offers the way back and `auto` s later puts the
/// car back by itself; off the course it is put back after `off_auto` s.
pub struct HelpRule {
    pub slow: f64,
    pub stuck: f64,
    pub auto: f64,
    pub off_auto: f64,
}
pub const HELP: HelpRule = HelpRule { slow: 1.0, stuck: 2.0, auto: 1.5, off_auto: 3.0 };

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Help {
    pub stuck: f64,
    pub off: f64,
    /// Seconds before the car is put back, while the help shows.
    pub rejoin_in: Option<f64>,
    pub reason: Option<HelpReason>,
    pub auto: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HelpReason {
    Stuck,
    Off,
}

impl Help {
    pub fn step(&self, speed: f64, dist: f64, upright: bool) -> Help {
        let stuck = if speed.abs() < HELP.slow || !upright { self.stuck + DT } else { 0.0 };
        let off = if dist > ON_ROUTE_M { self.off + DT } else { 0.0 };
        let left = if off > 0.0 {
            Some(HELP.off_auto - off)
        } else if stuck >= HELP.stuck {
            Some(HELP.stuck + HELP.auto - stuck)
        } else {
            None
        };
        let reason = if off > 0.0 { Some(HelpReason::Off) } else if stuck >= HELP.stuck { Some(HelpReason::Stuck) } else { None };
        Help { stuck, off, rejoin_in: left.map(|l| l.max(0.0)), reason, auto: left.is_some_and(|l| l <= 0.0) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn straight(len: f64) -> Course {
        let route = Route::new(&[[0.0, 0.0], [0.0, len]], &[12.0], &[0], vec!["A".into()]);
        let def = CourseDef { id: "t", name: "t", short: "", laps: 1, closed: false, start: 20.0, run_out: 50.0, pace: 1.0, stops: &[], finish_stop: 0 };
        let finish = len - 50.0;
        let mut gates = vec![];
        let mut s = 20.0 + GATE_FIRST_M;
        while s < finish - 100.0 {
            gates.push(s);
            s += GATE_EVERY_M;
        }
        Course { def, route, start: 20.0, finish, lap_length: finish - 20.0, gates, clear: vec![], grid_room: vec![] }
    }

    fn near(s: f64) -> Near {
        Near { s, d: 0.0, dist: 1.0 }
    }

    #[test]
    fn progress_counts_in_order_and_crosses_the_line() {
        let c = straight(2000.0);
        let mut p = Progress::at(c.start);
        let mut s = c.start;
        while s < c.finish + 10.0 {
            s += 5.0;
            p = p.advance(near(s), &c.gates);
        }
        assert!(p.crossed(&c), "{p:?}");
        assert_eq!(p.gate, c.gates.len());
    }

    #[test]
    fn a_shortcut_does_not_count() {
        let c = straight(2000.0);
        let p = Progress::at(c.start).advance(near(c.start + 500.0), &c.gates);
        assert_eq!(p.best, c.start, "a jump of 480 m must not count");
        // off the road does not count either
        let q = Progress::at(c.start).advance(Near { s: c.start + 5.0, d: 30.0, dist: 30.0 }, &c.gates);
        assert_eq!(q.best, c.start);
    }

    #[test]
    fn backward_travel_shows_wrong_way() {
        let c = straight(2000.0);
        let mut p = Progress::at(500.0);
        for k in 1..=20 {
            p = p.advance(near(500.0 - 4.0 * k as f64), &c.gates);
        }
        assert!(p.wrong_way());
    }

    #[test]
    fn the_help_rule_puts_a_stuck_car_back() {
        let mut h = Help::default();
        let mut ticks = 0;
        while !h.auto {
            h = h.step(0.0, 2.0, true);
            ticks += 1;
            assert!(ticks < 400);
        }
        assert!((ticks as f64 * DT - (HELP.stuck + HELP.auto)).abs() < 0.05);
        // off the course: sooner
        let mut h = Help::default();
        let mut ticks = 0;
        while !h.auto {
            h = h.step(20.0, 40.0, true);
            ticks += 1;
        }
        assert!((ticks as f64 * DT - HELP.off_auto).abs() < 0.05);
    }

    #[test]
    fn a_car_is_never_put_back_off_the_carriageway() {
        // a kerb across the race lane from 560 m to 640 m
        let mut c = straight(2000.0);
        c.clear = c.route.cum.iter().map(|&s| !(560.0..=640.0).contains(&s)).collect();
        // behind: back before the kerb, not 15 m back onto it
        let (s, _) = respawn_pose(&c, 600.0, false);
        assert!(s < 560.0, "{s}");
        // stuck on it: past it
        let (s, _) = respawn_pose(&c, 600.0, true);
        assert!(s > 640.0 && s <= 660.0, "{s}");
        // nothing clear in reach past it: behind it after all
        c.clear = c.route.cum.iter().map(|&s| !(560.0..=700.0).contains(&s)).collect();
        let (s, _) = respawn_pose(&c, 600.0, true);
        assert!(s < 560.0, "{s}");
    }

    #[test]
    fn clock_and_respawn() {
        assert_eq!(race_clock(62.44), "1:02.4");
        assert_eq!(race_clock(5.0), "0:05.0");
        let c = straight(2000.0);
        let (s, pose) = respawn_pose(&c, 600.0, false);
        assert!((s - 585.0).abs() < 1e-6);
        assert!(pose.x < 0.0, "in the right-hand lane of a southbound line (west)");
        assert_eq!(respawn_speed(30.0), 18.0);
        // stuck: put past the car, on the carriageway
        let (s, _) = respawn_pose(&c, 600.0, true);
        assert!((s - 608.0).abs() < 1e-6, "{s}");
        assert_eq!(respawn_speed(5.0), 12.0);
    }
}
