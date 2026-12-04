//! World-space distances to exposed trail and natural lake edges. Both sides of a
//! material boundary sample the same field, including the dry side of island rings.
use crate::park_verges::Edges;
use crate::plaza::Bounds;

#[derive(Clone)]
pub struct Margins {
    pub origin: [f64; 2],
    pub cell: f64,
    pub width: u32,
    pub height: u32,
    /// Trail distance, bank distance, and the nearest lake's height in centimetres.
    pub rgba: Vec<u8>,
}

impl Margins {
    pub const TRAIL_RANGE: f64 = 3.0;
    pub const BANK_RANGE: f64 = 9.0;

    pub fn new(bounds: Bounds) -> Self {
        let cell = eo_data::groundscale::scale();
        let origin = [bounds.min_x, bounds.min_z].map(|p| (p / cell).floor() * cell - 12.0 * cell);
        let width = ((bounds.max_x - origin[0]) / cell).ceil() as u32 + 12;
        let height = ((bounds.max_z - origin[1]) / cell).ceil() as u32 + 12;
        Self {
            origin,
            cell,
            width,
            height,
            rgba: vec![255; width as usize * height as usize * 4],
        }
    }

    pub fn trails(&mut self, edges: &Edges) {
        for (a, b) in edges.segments() {
            self.segment(a, b, None);
        }
    }

    pub fn trail_edge(&mut self, a: [f64; 2], b: [f64; 2]) {
        self.segment(a, b, None);
    }

    /// A soft bank profile, sampled at the same vertices for render and collision.
    /// Blend back into the elevation survey away from the waterline.
    pub fn bank_ground(
        &self,
        x: f64,
        z: f64,
        ground: f64,
        submerged: impl FnOnce() -> bool,
    ) -> f64 {
        let u = (x - self.origin[0]) / self.cell - 0.5;
        let v = (z - self.origin[1]) / self.cell - 0.5;
        if u < 0.0 || v < 0.0 || u >= f64::from(self.width - 1) || v >= f64::from(self.height - 1) {
            return ground;
        }
        let mut weight = 0.0;
        let mut distance = 0.0;
        let mut level = 0.0;
        for (dx, dz, w) in [
            (0, 0, (1.0 - u.fract()) * (1.0 - v.fract())),
            (1, 0, u.fract() * (1.0 - v.fract())),
            (0, 1, (1.0 - u.fract()) * v.fract()),
            (1, 1, u.fract() * v.fract()),
        ] {
            let i = 4 * ((v as usize + dz) * self.width as usize + u as usize + dx);
            if self.rgba[i + 1] == 255 {
                continue;
            }
            weight += w;
            level += w
                * (f64::from(u16::from_le_bytes([self.rgba[i + 2], self.rgba[i + 3]])) * 0.01
                    - 128.0);
            distance += w * f64::from(self.rgba[i + 1]) * Self::BANK_RANGE / 255.0;
        }
        if weight < 0.99 {
            return ground;
        }
        let d = distance / weight;
        let t = (d / 4.5).clamp(0.0, 1.0);
        if d >= 4.5 {
            return ground;
        }
        let submerged = submerged();
        let profile = level / weight - 0.07 + if submerged { -0.24 * d } else { 0.24 * d };
        if submerged {
            return ground.min(profile);
        }
        ground + (profile - ground) * (1.0 - t * t * (3.0 - 2.0 * t))
    }

    /// Whether `(x, z)` lies within `BANK_RANGE` of any natural lake bank where
    /// `bank_ground` and `ParkPatches` own the sculpted shoreline relief.
    pub fn near_bank(&self, x: f64, z: f64) -> bool {
        let u = ((x - self.origin[0]) / self.cell).floor() as i64;
        let v = ((z - self.origin[1]) / self.cell).floor() as i64;
        if u < 0 || v < 0 || u >= i64::from(self.width) || v >= i64::from(self.height) {
            return false;
        }
        let i = 4 * (v as usize * self.width as usize + u as usize);
        self.rgba[i + 1] < 255
    }

    pub fn bank(&mut self, ring: &[[f64; 2]], level: f64) {
        for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
            self.segment(*a, *b, Some(level));
        }
    }

    /// Signed cross-track distance. Trail triangles wind clockwise in XZ,
    /// so the left side of a directed boundary is the grassy shoulder.
    fn segment(&mut self, a: [f64; 2], b: [f64; 2], level: Option<f64>) {
        let reach = if level.is_some() {
            Self::BANK_RANGE
        } else {
            Self::TRAIL_RANGE
        };
        self.segment_cells(a, b, reach, |cell, distance, cross| {
            if let Some(h) = level {
                let v = (255.0 * distance / reach).round() as u8;
                if v < cell[1] {
                    cell[1] = v;
                    let cm = ((h + 128.0) * 100.0).round().clamp(0.0, 65534.0) as u16;
                    cell[2..4].copy_from_slice(&cm.to_le_bytes());
                }
            } else {
                let sign = if cross < 0.0 { -1.0 } else { 1.0 };
                let v = (127.0 * distance / reach).round() as i16;
                if v < (i16::from(cell[0]) - 128).abs() {
                    cell[0] = (128 + if sign < 0.0 { -v } else { v }) as u8;
                }
            }
        });
    }

    /// Preserve the negative side of the distance field deep inside a wide
    /// paved strip. Bilinear filtering must not mix the unassigned outdoor
    /// value (+range) back into the centre of the pavement.
    pub fn paved_interior(&mut self, a: [f64; 2], b: [f64; 2], half_width: f64) {
        self.segment_cells(a, b, half_width, |cell, _, _| {
            if cell[0] == 255 {
                cell[0] = 1; // 128 - 127, saturated on the paved side
            }
        });
    }

    /// Cells beyond a lake bank have no elevation. Tag the managed turf in
    /// that unused word, preserving both distances and all measured lake heights.
    pub fn mown_shoulder(&mut self, a: [f64; 2], b: [f64; 2]) {
        // One extra texel supports bilinear sampling at the distance limit.
        let reach = Self::TRAIL_RANGE + self.cell;
        self.segment_cells(a, b, reach, |cell, _, _| {
            if cell[1] == 255 {
                cell[2..4].copy_from_slice(&[0, 255]);
            }
        });
    }

    fn segment_cells(
        &mut self,
        a: [f64; 2],
        b: [f64; 2],
        reach: f64,
        mut visit: impl FnMut(&mut [u8], f64, f64),
    ) {
        let dx = b[0] - a[0];
        let dz = b[1] - a[1];
        let denom = dx * dx + dz * dz;
        if denom < 1e-8 {
            return;
        }
        let range = |k: usize, limit: u32| {
            let index = |v: f64| ((v - self.origin[k]) / self.cell).floor() as i32;
            index(a[k].min(b[k]) - reach).max(0)
                ..=index(a[k].max(b[k]) + reach).min(limit as i32 - 1)
        };
        for z in range(1, self.height) {
            for x in range(0, self.width) {
                let px = self.origin[0] + (f64::from(x) + 0.5) * self.cell - a[0];
                let pz = self.origin[1] + (f64::from(z) + 0.5) * self.cell - a[1];
                let t = ((px * dx + pz * dz) / denom).clamp(0.0, 1.0);
                let distance = (px - t * dx).hypot(pz - t * dz);
                if distance >= reach {
                    continue;
                }
                let i = 4 * (z as usize * self.width as usize + x as usize);
                visit(&mut self.rgba[i..i + 4], distance, dx * pz - dz * px);
            }
        }
    }

    pub fn transform(&self) -> [f32; 4] {
        [
            self.origin[0] as f32,
            self.origin[1] as f32,
            1.0 / (self.cell as f32 * self.width as f32),
            1.0 / (self.cell as f32 * self.height as f32),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wide_track_keeps_its_shoulder_and_a_continuous_paved_interior() {
        let mut field = Margins {
            origin: [0.0, 0.0],
            cell: 1.0,
            width: 32,
            height: 32,
            rgba: vec![255; 32 * 32 * 4],
        };
        field.trail_edge([25.0, 8.0], [3.0, 8.0]);
        field.trail_edge([3.0, 17.0], [25.0, 17.0]);
        let prior = field.rgba.clone();
        field.paved_interior([3.0, 12.5], [25.0, 12.5], 4.5);
        for z in 0..32 {
            let i = 4 * (z * 32 + 13);
            if (11..14).contains(&z) {
                assert_eq!((prior[i], field.rgba[i]), (255, 1));
            } else {
                assert_eq!(field.rgba[i], prior[i], "row {z}");
            }
            assert_eq!(field.rgba[i + 1..i + 4], prior[i + 1..i + 4]);
        }
    }

    #[test]
    fn managed_turf_marks_both_sides_without_replacing_lake_heights_or_distances() {
        let mut field = Margins::new(Bounds {
            min_x: 0.0, min_z: 0.0, max_x: 48.0, max_z: 48.0,
        });
        let a = [4.0, 14.0];
        let b = [40.0, 14.0];
        field.trail_edge(a,b);
        field.bank(&[[25.0, 14.0], [34.0, 14.0], [34.0, 23.0]], 15.0);
        let original = field.rgba.clone();
        field.mown_shoulder(a,b);
        let mut sides = [false; 2];
        let mut lake_cells = 0;
        for (old, new) in original.chunks_exact(4).zip(field.rgba.chunks_exact(4)) {
            assert_eq!(&old[..2], &new[..2]);
            if old[1] < 255 {
                lake_cells += 1;
                assert_eq!(old, new);
            } else if old != new {
                assert_eq!(&new[2..], &[0, 255]);
                sides[usize::from(old[0] >= 128)] = true;
            }
        }
        assert!(lake_cells > 0 && sides == [true, true]);
    }

    #[test]
    fn tread_has_two_sides_and_lake_level_is_local() {
        let mut m = Margins {
            origin: [0.0, 0.0],
            cell: 1.0,
            width: 32,
            height: 32,
            rgba: vec![255; 32 * 32 * 4],
        };
        m.trail_edge([3.0, 6.0], [24.0, 6.0]);
        let i = |x: usize, z: usize| 4 * (32 * z + x);
        assert!(m.rgba[i(12, 5)] < 128 && m.rgba[i(12, 6)] > 128);
        assert_eq!(m.rgba[i(12, 12)], 255);
        let ring = [[3.0, 12.0], [24.0, 12.0], [24.0, 24.0], [3.0, 24.0]];
        m.bank(&ring, 86.25);
        let a = i(13, 12);
        assert!(m.rgba[a + 1] < 20);
        assert_eq!(u16::from_le_bytes([m.rgba[a + 2], m.rgba[a + 3]]), 21425);
        let dry = m.bank_ground(13.5, 11.5, 89.0, || false);
        let wet = m.bank_ground(13.5, 12.5, 89.0, || true);
        assert!(wet < 86.25 && dry > 86.25 && dry < 87.0);
        assert!(m.near_bank(13.5, 11.5) && m.near_bank(13.5, 12.5));
        assert!(!m.near_bank(-10.0, 0.0) && !m.near_bank(13.5, 1.5));
        assert_eq!(m.bank_ground(-10.0, 0.0, 93.0, || panic!()), 93.0);
        assert_eq!(m.bank_ground(13.5, 5.5, 89.0, || panic!()), 89.0);
    }
}
