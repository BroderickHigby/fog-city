//! Inferred wet-bank colonies at the North Lake restoration site. Positions
//! follow the mapped shore and actual floor, including breaks between stands.
use super::Park;
use crate::vegetation::{BankForm, Kind, Plant, TIP_NONE, field, hash};

impl Park {
    pub fn north_bank_plants(
        &self,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
    ) -> Vec<Plant> {
        let Some(lake) = self
            .lakes
            .iter()
            .find(|l| l.outline.area.id == "osm-water-r2165709")
        else {
            return vec![];
        };
        let ring = &lake.outline.area.polygon;
        let scale = eo_data::groundscale::scale();
        let wet_side = ring
            .iter()
            .zip(ring.iter().cycle().skip(1))
            .map(|(a, b)| a[0] * b[1] - a[1] * b[0])
            .sum::<f64>()
            .signum();
        let mut plants = Vec::new();
        let mut station = 0i64;
        let step = 0.83 * scale;
        let mut next = 0.5 * step;
        for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
            let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
            let length = dx.hypot(dz);
            if length < f64::EPSILON {
                continue;
            }
            let (ux, uz) = (dx / length, dz / length);
            while next < length {
                let r = |k| hash(station, 27, k);
                let along = (next + (r(4) - 0.5) * 0.52 * step).clamp(0.0, length);
                let (sx, sz) = (a[0] + ux * along, a[1] + uz * along);
                let patch = field(sx / scale, sz / scale, 8.5, 832);
                // Rush roots occupy the shallow shelf. Monkeyflower occupies
                // damp soil in loose colonies toward the land side of the cut.
                for rush in [true, false] {
                    let local = if rush {
                        patch
                    } else {
                        0.6 * patch + 0.4 * field(sx / scale, sz / scale, 3.8, 919)
                    };
                    let chance = if rush {
                        (local - 0.29) * 1.65
                    } else {
                        (local - 0.31) * 1.38
                    };
                    let salt = if rush { 20 } else { 40 };
                    if r(salt) >= chance {
                        continue;
                    }
                    let offset = if rush {
                        0.18 + 1.38 * r(salt + 1)
                    } else {
                        -0.12 - 1.08 * r(salt + 1)
                    };
                    let x = sx - uz * wet_side * offset * scale;
                    let z = sz + ux * wet_side * offset * scale;
                    if blocked(x, z) || self.blocks_planting(x, z) {
                        continue;
                    }
                    let y = ground(x, z);
                    let relative = y - lake.level;
                    if rush {
                        if !(-0.67..=0.19).contains(&relative) {
                            continue;
                        }
                    } else if !(-0.07..=0.91).contains(&relative) || lake.outline.contains(x, z) {
                        continue;
                    }
                    let kind = if rush {
                        Kind::Bank(BankForm::Rush)
                    } else {
                        Kind::SeepMonkeyflower((r(81) * 3.0) as u8)
                    };
                    let width = if rush {
                        0.82 + 0.56 * r(salt + 2)
                    } else {
                        0.76 + 0.42 * r(salt + 2)
                    };
                    let height = if rush {
                        1.13 + 0.54 * r(salt + 3)
                    } else {
                        0.72 + 0.43 * r(salt + 3)
                    };
                    let tint = (0.82 + 0.21 * r(salt + 4)) as f32;
                    plants.push(Plant {
                        kind,
                        pos: [x, y - 0.012, z],
                        yaw: r(salt + 5) * std::f64::consts::TAU,
                        scale: [width as f32, height as f32, width as f32],
                        rank: r(salt + 6) as f32,
                        tint: [tint; 3],
                        grad: [
                            ((ground(x + 0.12, z) - ground(x - 0.12, z)) / 0.24) as f32,
                            ((ground(x, z + 0.12) - ground(x, z - 0.12)) / 0.24) as f32,
                        ],
                        tip: TIP_NONE,
                    });
                }
                station += 1;
                next += step;
            }
            next -= length;
        }
        plants
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn north_lake_colonies_follow_damp_soil_and_clear_blocked_ground() {
        let root = eo_data::DataPaths::discover().unwrap();
        let grid = eo_data::ElevationGrid::load(&root).unwrap();
        let park = Park::load(&root.repo_root, &grid, vec![], vec![]).unwrap();
        let margins = park.bank_margins();
        let ground = |x, z| {
            let y = park.ground_under_water(x, z, grid.ground(x, z));
            margins.bank_ground(x, z, y, || park.lake_level_at(x, z).is_some())
        };
        let all = park.north_bank_plants(&ground, &|_, _| false);
        let north = park
            .lakes
            .iter()
            .find(|l| l.outline.area.id == "osm-water-r2165709")
            .unwrap();
        let mut forms = [0; 3];
        for plant in &all {
            let [x, y, z] = plant.pos;
            assert!(
                (y + 0.012 - ground(x, z)).abs() < 1e-4 && plant.grad.iter().all(|v| v.is_finite())
            );
            if let Kind::SeepMonkeyflower(form) = plant.kind {
                assert!(
                    !north.outline.contains(x, z)
                        && (-0.071..=0.911).contains(&(ground(x, z) - north.level))
                );
                forms[form as usize] += 1;
            }
        }
        assert!(forms.into_iter().all(|n| n > 10));
        assert!(
            all.iter()
                .any(|p| matches!(p.kind, Kind::Bank(BankForm::Rush)))
        );
        assert!(park.north_bank_plants(&ground, &|_, _| true).is_empty());
    }
}
