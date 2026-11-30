//! Keep the underside of a viaduct open across the full width of any lower
//! carriageway, including when the two roadways cross or run adjacent at a
//! skew. Uses the street world's own drawn carriageway datums generically
//! without any location-specific way-ID allowlists.

use crate::index::{CELL_M, Grid, cell_of, seg_distance};
use eo_street::{StreetWorld, plan::P2};

#[derive(Default)]
pub(crate) struct LowerRoadFootprint<'a> {
    streets: Option<&'a StreetWorld>,
    grid: Grid<usize>,
    runs: Vec<(usize, P2, P2, f64, f64, f64)>, // (entry, a, b, half, s_a, s_b)
}

impl<'a> LowerRoadFootprint<'a> {
    /// Index every paved non-structure-leg carriageway run in the street plan.
    pub fn new(streets: &'a StreetWorld) -> Self {
        let mut result = Self {
            streets: Some(streets),
            grid: Grid::default(),
            runs: Vec::new(),
        };
        for (ei, e) in streets.plan.entries.iter().enumerate() {
            if e.structure_leg.is_some() || e.points.len() < 2 {
                continue;
            }
            let mut s = 0.0;
            for points in e.points.windows(2) {
                let [a, b] = [points[0], points[1]];
                let len = (b[0] - a[0]).hypot(b[1] - a[1]);
                let id = result.runs.len();
                result.runs.push((ei, a, b, e.half, s, s + len));
                result.grid.insert_seg(a, b, e.half, id);
                s += len;
            }
        }
        result
    }

    /// True if the transverse deck span `[left, right]` at elevation `soffit`
    /// overhangs a lower paved carriageway whose datum lies strictly below
    /// `soffit` (and within `max_clearance` below it, avoiding unrelated decks).
    pub fn below(&self, left: P2, right: P2, soffit: f64) -> bool {
        let Some(streets) = self.streets else {
            return false;
        };
        let cells = |i: usize| cell_of(left[i].min(right[i]))..=cell_of(left[i].max(right[i]));
        for x in cells(0) {
            for z in cells(1) {
                for &id in self
                    .grid
                    .at((f64::from(x) + 0.5) * CELL_M, (f64::from(z) + 0.5) * CELL_M)
                {
                    let (ei, a, b, half, s_a, s_b) = self.runs[id];
                    let (distance, point) = seg_distance(left, right, a, b);
                    if distance > half {
                        continue;
                    }
                    let seg_len = (b[0] - a[0]).hypot(b[1] - a[1]);
                    let t = if seg_len > 1e-9 {
                        (((point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1]))
                            / (seg_len * seg_len))
                            .clamp(0.0, 1.0)
                    } else {
                        0.0
                    };
                    let s = s_a + (s_b - s_a) * t;
                    let datum = streets
                        .geoms
                        .get(ei)
                        .and_then(|g| streets.datum_at_station(g, s))
                        .unwrap_or_else(|| streets.street_datum(point[0], point[1]));
                    if datum < soffit {
                        return true;
                    }
                }
            }
        }
        false
    }
}
