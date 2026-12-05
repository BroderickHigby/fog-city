//! A course's line through the city (the browser game's `route.mjs`): a
//! polyline resampled every [`STEP_M`], its arc length, and the carriageway
//! width and street name at each sample.
//!
//! Frame: game metres, x east, z south. A heading is the player's yaw:
//! forward = (sin h, cos h). An offset is metres to the right of travel
//! (traffic keeps right: the race lane is a positive offset).

use crate::wrap;

/// Samples along the line, metres apart.
pub const STEP_M: f64 = 2.0;

/// A point on the line and the way it runs.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub x: f64,
    pub z: f64,
    pub heading: f64,
}

impl Pose {
    /// Unit forward (x, z).
    pub fn forward(&self) -> (f64, f64) {
        (self.heading.sin(), self.heading.cos())
    }
    /// Unit right of travel (x, z).
    pub fn right(&self) -> (f64, f64) {
        let (fx, fz) = self.forward();
        (-fz, fx)
    }
}

/// The nearest point of the line to a place: arc length `s`, signed offset
/// `d` (+ right of travel) and the distance `dist`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Near {
    pub s: f64,
    pub d: f64,
    pub dist: f64,
}

/// A car's window on a course: from this far behind its own counted metre to
/// this far ahead (a hairpin's other leg, or the same street on the next lap,
/// lies outside it).
pub const WINDOW_BACK_M: f64 = 40.0;
pub const WINDOW_AHEAD_M: f64 = 160.0;

#[derive(Clone, Debug)]
pub struct Route {
    pub xs: Vec<f64>,
    pub zs: Vec<f64>,
    pub cum: Vec<f64>,
    /// Carriageway width at each sample (m).
    pub widths: Vec<f64>,
    /// Index into `names` at each sample.
    pub street: Vec<u16>,
    pub names: Vec<String>,
    pub length: f64,
}

impl Route {
    /// A line through `points` (two or more), `widths[i]` and `street[i]` for
    /// the segment from point i to i + 1, resampled every [`STEP_M`].
    pub fn new(points: &[[f64; 2]], widths: &[f64], street: &[u16], names: Vec<String>) -> Route {
        assert!(points.len() >= 2, "a route needs two points");
        let (mut xs, mut zs, mut cum, mut ws, mut st) = (vec![points[0][0]], vec![points[0][1]], vec![0.0], vec![], vec![]);
        let mut carry = 0.0; // metres since the last sample
        let mut total = 0.0;
        for i in 0..points.len() - 1 {
            let (a, b) = (points[i], points[i + 1]);
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            if l < 1e-6 {
                continue;
            }
            let w = widths.get(i).copied().unwrap_or(7.0);
            let n = street.get(i).copied().unwrap_or(0);
            let mut t = STEP_M - carry;
            while t <= l + 1e-9 {
                let k = t / l;
                xs.push(a[0] + (b[0] - a[0]) * k);
                zs.push(a[1] + (b[1] - a[1]) * k);
                cum.push(total + t);
                ws.push(w);
                st.push(n);
                t += STEP_M;
            }
            carry = l - (t - STEP_M);
            total += l;
        }
        let last = points[points.len() - 1];
        if carry > 1e-6 {
            xs.push(last[0]);
            zs.push(last[1]);
            cum.push(total);
            ws.push(*ws.last().unwrap_or(&7.0));
            st.push(*st.last().unwrap_or(&0));
        }
        // widths and streets per sample (the first sample takes the second's)
        ws.insert(0, *ws.first().unwrap_or(&7.0));
        st.insert(0, *st.first().unwrap_or(&0));
        let length = *cum.last().unwrap();
        Route { xs, zs, cum, widths: ws, street: st, names, length }
    }

    fn index(&self, s: f64) -> (usize, f64) {
        let s = s.clamp(0.0, self.length);
        let n = self.cum.len();
        let mut i = ((s / STEP_M) as usize).min(n - 2);
        while i > 0 && self.cum[i] > s {
            i -= 1;
        }
        while i + 2 < n && self.cum[i + 1] < s {
            i += 1;
        }
        let l = self.cum[i + 1] - self.cum[i];
        (i, if l > 0.0 { ((s - self.cum[i]) / l).clamp(0.0, 1.0) } else { 0.0 })
    }

    /// The centre line at `s` (clamped to the line).
    pub fn point(&self, s: f64) -> (f64, f64) {
        let (i, t) = self.index(s);
        (self.xs[i] + (self.xs[i + 1] - self.xs[i]) * t, self.zs[i] + (self.zs[i + 1] - self.zs[i]) * t)
    }

    /// The way the line runs at `s` (over 3 m either side).
    pub fn heading(&self, s: f64) -> f64 {
        let (a, b) = (self.point(s - 3.0), self.point(s + 3.0));
        (b.0 - a.0).atan2(b.1 - a.1)
    }

    /// The pose at `s`, `offset` metres right of the centre line.
    pub fn at(&self, s: f64, offset: f64) -> Pose {
        let (x, z) = self.point(s);
        let heading = self.heading(s);
        let p = Pose { x, z, heading };
        let (rx, rz) = p.right();
        Pose { x: x + rx * offset, z: z + rz * offset, heading }
    }

    /// The carriageway width at `s`.
    pub fn width(&self, s: f64) -> f64 {
        self.widths[self.index(s).0 + 1]
    }

    /// The street the line follows at `s`.
    pub fn street_name(&self, s: f64) -> &str {
        self.names.get(self.street[self.index(s).0 + 1] as usize).map_or("", String::as_str)
    }

    /// The race lane's centre at `s`: the right half of the carriageway.
    pub fn lane(&self, s: f64) -> f64 {
        (self.width(s) * 0.25).clamp(1.4, 4.5)
    }

    /// How far the line turns over `span` metres either side of `s` (rad, + right).
    pub fn turn(&self, s: f64, span: f64) -> f64 {
        // (yaw grows to the left, so a right turn lowers it)
        -wrap(self.heading(s + span) - self.heading(s - span))
    }

    /// The nearest point among the samples from `s0` to `s1`.
    pub fn nearest_in(&self, x: f64, z: f64, s0: f64, s1: f64) -> Near {
        let n = self.cum.len();
        let lo = self.index(s0.max(0.0)).0;
        let mut best = Near { s: s0.max(0.0), d: 0.0, dist: f64::INFINITY };
        let mut i = lo;
        while i + 1 < n && self.cum[i] <= s1 {
            let (ax, az) = (self.xs[i], self.zs[i]);
            let (ex, ez) = (self.xs[i + 1] - ax, self.zs[i + 1] - az);
            let l2 = ex * ex + ez * ez;
            let t = if l2 > 0.0 { (((x - ax) * ex + (z - az) * ez) / l2).clamp(0.0, 1.0) } else { 0.0 };
            let (px, pz) = (ax + ex * t, az + ez * t);
            let dist = (x - px).hypot(z - pz);
            if dist < best.dist {
                let l = l2.sqrt();
                // (right of travel: (-ez, ex) / l)
                let d = if l > 0.0 { ((x - px) * -ez + (z - pz) * ex) / l } else { 0.0 };
                best = Near { s: self.cum[i] + t * l, d, dist };
            }
            i += 1;
        }
        best
    }

    /// The nearest point of the whole line.
    pub fn nearest(&self, x: f64, z: f64) -> Near {
        self.nearest_in(x, z, 0.0, self.length)
    }

    /// The nearest point in a car's window about `hint` (its counted metre).
    pub fn nearest_from(&self, x: f64, z: f64, hint: f64) -> Near {
        self.nearest_in(x, z, hint - WINDOW_BACK_M, hint + WINDOW_AHEAD_M)
    }

    /// The line's curvature at `s` (1/m, unsigned) over `span` metres either side.
    pub fn curvature(&self, s: f64, span: f64) -> f64 {
        self.turn(s, span).abs() / (2.0 * span)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::FRAC_PI_2;

    /// 100 m east, then 100 m south.
    fn corner() -> Route {
        Route::new(&[[0.0, 0.0], [100.0, 0.0], [100.0, 100.0]], &[10.0, 8.0], &[0, 1], vec!["A".into(), "B".into()])
    }

    #[test]
    fn resamples_with_the_length_kept() {
        let r = corner();
        assert!((r.length - 200.0).abs() < 1e-6);
        assert!(r.cum.windows(2).all(|w| w[1] > w[0] && w[1] - w[0] <= STEP_M + 1e-9));
        assert_eq!(r.street_name(50.0), "A");
        assert_eq!(r.street_name(150.0), "B");
        assert_eq!(r.width(50.0), 10.0);
    }

    #[test]
    fn headings_and_offsets_follow_the_yaw_convention() {
        let r = corner();
        // east: yaw +pi/2; south: yaw 0
        assert!((r.heading(50.0) - FRAC_PI_2).abs() < 1e-6);
        assert!(r.heading(150.0).abs() < 1e-6);
        // right of an eastbound driver is south (+z)
        let p = r.at(50.0, 2.0);
        assert!((p.x - 50.0).abs() < 1e-6 && (p.z - 2.0).abs() < 1e-6, "{p:?}");
        // right of a southbound driver is west (-x)
        let q = r.at(150.0, 2.0);
        assert!((q.x - 98.0).abs() < 1e-6, "{q:?}");
        // the corner turns right
        assert!(r.turn(100.0, 20.0) > 1.0);
    }

    #[test]
    fn nearest_point_and_signed_offset() {
        let r = corner();
        let n = r.nearest(40.0, 3.0);
        assert!((n.s - 40.0).abs() < 1e-6 && (n.d - 3.0).abs() < 1e-6 && (n.dist - 3.0).abs() < 1e-6, "{n:?}");
        let m = r.nearest(40.0, -3.0);
        assert!((m.d + 3.0).abs() < 1e-6);
        // the window keeps a car on its own leg
        let w = r.nearest_from(100.0, 50.0, 140.0);
        assert!((w.s - 150.0).abs() < 1e-6, "{w:?}");
    }
}
