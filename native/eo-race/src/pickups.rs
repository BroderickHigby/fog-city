//! Boost cells and gold cells on a course (the browser game's `race/pickups.mjs`).
//!
//! Boost cells (+25, one pip) stand in rows of three across the road (one in
//! the race lane where the road is too narrow); gold cells fill the meter and
//! stand on a risky line: inside a bend, or on a straight the far side from
//! the race lane. A car collects a cell by driving within 2.2 m of it; rivals
//! collect them too. A boost cell is back 8 s later, a gold cell 20 s later.
//!
//! The rows are laid out from the course itself (every [`PICKUPS`]`.row_every`
//! metres from `first` after the line), not from a hand list. A row slides up
//! to 45 m along the line until no cell stands in a collider (the host's
//! `blocked` callback: building footprints).

use crate::course::Course;
use crate::route::Route;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Boost,
    Gold,
}

impl Kind {
    /// Boost units a cell pays.
    pub fn units(self) -> f64 {
        match self {
            Kind::Boost => 25.0,
            Kind::Gold => 100.0,
        }
    }
    /// Ticks until a taken cell is back.
    pub fn respawn(self) -> i64 {
        match self {
            Kind::Boost => 8 * 60,
            Kind::Gold => 20 * 60,
        }
    }
}

pub struct PickupRule {
    pub radius: f64,
    pub offsets: [f64; 3],
    /// Metres from the line to the first row.
    pub first: f64,
    pub row_every: f64,
    /// No row this close before the finish.
    pub last_gap: f64,
    /// Gold cells at these shares of the race.
    pub gold_at: [f64; 3],
    /// Kept from each edge of the carriageway.
    pub kerb: f64,
    /// Gold cells at most this far from the centre line.
    pub gold_reach: f64,
    /// How far a row may move along the line to clear a collider.
    pub slide: f64,
}

pub const PICKUPS: PickupRule = PickupRule {
    radius: 2.2,
    offsets: [-3.2, 0.0, 3.2],
    first: 420.0,
    row_every: 380.0,
    last_gap: 150.0,
    gold_at: [0.3, 0.55, 0.8],
    kerb: 1.2,
    gold_reach: 5.5,
    slide: 45.0,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cell {
    pub id: usize,
    pub kind: Kind,
    pub s: f64,
    pub offset: f64,
    pub x: f64,
    pub z: f64,
    pub heading: f64,
}

/// The row metres of a course.
pub fn row_metres(course: &Course) -> Vec<f64> {
    let mut out = vec![];
    let mut s = course.start + PICKUPS.first;
    while s < course.finish - PICKUPS.last_gap {
        out.push(s);
        s += PICKUPS.row_every;
    }
    out
}

/// The gold metres of a course.
pub fn gold_metres(course: &Course) -> Vec<f64> {
    PICKUPS.gold_at.iter().map(|k| course.start + k * course.length()).collect()
}

/// The cells on `route` at `rows` and `gold`. `blocked(x, z)`: true where a cell
/// would stand in a collider.
pub fn layout(route: &Route, rows: &[f64], gold: &[f64], blocked: &dyn Fn(f64, f64) -> bool) -> Vec<Cell> {
    let mut cells: Vec<Cell> = vec![];
    let at = |s: f64, offset: f64, kind: Kind| {
        let p = route.at(s, offset);
        Cell { id: 0, kind, s, offset, x: p.x, z: p.z, heading: p.heading }
    };
    let row_at = |s: f64| -> Vec<Cell> {
        let room = route.width(s) / 2.0 - PICKUPS.kerb;
        let widest = PICKUPS.offsets.iter().fold(0.0f64, |m, o| m.max(o.abs()));
        if room >= widest {
            PICKUPS.offsets.iter().map(|&o| at(s, o, Kind::Boost)).collect()
        } else {
            vec![at(s, route.lane(s).clamp(-room.max(0.0), room.max(0.0)), Kind::Boost)]
        }
    };
    let gold_at = |s: f64| -> Vec<Cell> {
        let room = PICKUPS.gold_reach.min(route.width(s) / 2.0 - PICKUPS.kerb - 1.0).max(0.0);
        let turn = route.turn(s, 25.0);
        // inside a bend (+ right); on a straight, the far side from the race lane
        let side = if turn.abs() > 0.15 { turn.signum() } else { -route.lane(s).signum() };
        vec![at(s, side * room, Kind::Gold)]
    };
    let clear = |s0: f64, make: &dyn Fn(f64) -> Vec<Cell>| -> Option<Vec<Cell>> {
        let mut d = 0.0;
        while d <= PICKUPS.slide {
            for s in if d == 0.0 { [s0, f64::NAN] } else { [s0 + d, s0 - d] } {
                if s.is_nan() || s < 0.0 || s > route.length {
                    continue;
                }
                let row = make(s);
                if row.iter().all(|c| !blocked(c.x, c.z)) {
                    return Some(row);
                }
            }
            d += 1.0;
        }
        None
    };
    for &s in rows {
        cells.extend(clear(s, &row_at).unwrap_or_default());
    }
    for &s in gold {
        cells.extend(clear(s, &gold_at).unwrap_or_else(|| gold_at(s)));
    }
    for (i, c) in cells.iter_mut().enumerate() {
        c.id = i;
    }
    cells
}

/// The cells of a course (rows from the course, three gold cells).
pub fn layout_course(course: &Course, blocked: &dyn Fn(f64, f64) -> bool) -> Vec<Cell> {
    layout(&course.route, &row_metres(course), &gold_metres(course), blocked)
}

/// A cell taken this tick.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Taken {
    pub id: usize,
    pub kind: Kind,
    /// The car: 0 the player, 1.. the rivals.
    pub who: usize,
    pub units: f64,
    pub x: f64,
    pub z: f64,
}

#[derive(Clone, Debug)]
pub struct Pickups {
    pub cells: Vec<Cell>,
    /// The tick each cell is back.
    pub ready: Vec<i64>,
    pub taken_player: u32,
    pub gold_player: u32,
}

impl Pickups {
    pub fn new(cells: Vec<Cell>) -> Pickups {
        let n = cells.len();
        Pickups { cells, ready: vec![0; n], taken_player: 0, gold_player: 0 }
    }

    pub fn available(&self, i: usize, tick: i64) -> bool {
        self.ready[i] <= tick
    }

    /// Every cell back (a new race).
    pub fn reset(&mut self) {
        self.ready.iter_mut().for_each(|r| *r = 0);
        self.taken_player = 0;
        self.gold_player = 0;
    }

    /// One tick. `cars`: (who, x, z) in priority order (the player first).
    /// What was taken goes to `out` (cleared first).
    pub fn step(&mut self, cars: &[(usize, f64, f64)], tick: i64, out: &mut Vec<Taken>) {
        out.clear();
        let r2 = PICKUPS.radius * PICKUPS.radius;
        for &(who, x, z) in cars {
            for (i, c) in self.cells.iter().enumerate() {
                if self.ready[i] > tick {
                    continue;
                }
                let (dx, dz) = (c.x - x, c.z - z);
                if dx * dx + dz * dz > r2 {
                    continue;
                }
                self.ready[i] = tick + c.kind.respawn();
                if who == 0 {
                    self.taken_player += 1;
                    if c.kind == Kind::Gold {
                        self.gold_player += 1;
                    }
                }
                out.push(Taken { id: c.id, kind: c.kind, who, units: c.kind.units(), x: c.x, z: c.z });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn straight_then_right(width: f64) -> Route {
        // 1 km south (heading 0), then a right turn to the west (x falls)
        let pts = [[0.0, 0.0], [0.0, 1000.0], [-1000.0, 1000.0]];
        Route::new(&pts, &[width, width], &[0, 0], vec!["A".into()])
    }

    #[test]
    fn rows_of_three_on_a_wide_road_one_in_the_lane_on_a_narrow_one() {
        let r = straight_then_right(14.0);
        let cells = layout(&r, &[100.0, 500.0], &[], &|_, _| false);
        assert_eq!(cells.len(), 6);
        assert!(cells.iter().all(|c| c.kind == Kind::Boost && c.offset.abs() <= 7.0 - PICKUPS.kerb + 1e-9));
        let narrow = straight_then_right(7.0);
        let cells = layout(&narrow, &[100.0], &[], &|_, _| false);
        assert_eq!(cells.len(), 1);
        assert!((cells[0].offset - narrow.lane(100.0)).abs() < 1e-9 || cells[0].offset.abs() <= 3.5 - PICKUPS.kerb + 1e-9);
    }

    #[test]
    fn a_row_slides_along_the_line_off_a_collider_and_gold_takes_the_inside_of_a_bend() {
        let r = straight_then_right(14.0);
        // a block across z 95..105
        let cells = layout(&r, &[100.0], &[], &|_, z| (95.0..=105.0).contains(&z));
        assert_eq!(cells.len(), 3);
        assert!(cells.iter().all(|c| !(95.0..=105.0).contains(&c.z)));
        assert!(cells.iter().all(|c| (c.s - 100.0).abs() <= PICKUPS.slide));
        // the bend at 1000 m turns right: the inside is + offset
        let gold = layout(&r, &[], &[1000.0], &|_, _| false);
        assert_eq!(gold.len(), 1);
        assert!(gold[0].offset >= 3.0, "{}", gold[0].offset);
        // on a straight: the far side from the race lane (left)
        let gold = layout(&r, &[], &[400.0], &|_, _| false);
        assert!(gold[0].offset <= -3.0, "{}", gold[0].offset);
    }

    #[test]
    fn collecting_within_2_2_m_back_after_8_s_or_20_s_the_player_first() {
        let cell = |id, kind, x| Cell { id, kind, s: 0.0, offset: 0.0, x, z: 0.0, heading: 0.0 };
        let mut p = Pickups::new(vec![cell(0, Kind::Boost, 0.0), cell(1, Kind::Gold, 10.0)]);
        let mut out = vec![];
        p.step(&[(0, 2.3, 0.0)], 0, &mut out);
        assert!(out.is_empty(), "outside 2.2 m");
        p.step(&[(0, 2.1, 0.0), (1, 0.0, 0.0)], 5, &mut out);
        assert_eq!(out.iter().map(|t| (t.who, t.kind, t.units)).collect::<Vec<_>>(), [(0, Kind::Boost, 25.0)]);
        assert!(!p.available(0, 5 + 8 * 60 - 1));
        assert!(p.available(0, 5 + 8 * 60));
        p.step(&[(1, 10.0, 1.0)], 10, &mut out);
        assert_eq!(out.iter().map(|t| (t.who, t.kind, t.units)).collect::<Vec<_>>(), [(1, Kind::Gold, 100.0)]);
        assert!(!p.available(1, 10 + 20 * 60 - 1));
        assert!(p.available(1, 10 + 20 * 60));
        assert_eq!((p.taken_player, p.gold_player), (1, 0));
        p.reset();
        assert!(p.available(1, 0));
    }
}
