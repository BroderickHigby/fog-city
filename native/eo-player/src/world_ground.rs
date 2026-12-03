//! Composite world ground provider (`WorldGround`):
//!
//! Combines the city's high-resolution ground (`StreetGround` or `ElevationGround`)
//! inside the local elevation grid with a regional/planetary DEM fallback
//! (`RegionalDem`, by default `FarshoreDem` wrapping `eo_farshore::FarTerrain`)
//! outside the grid and across coastal nodata holes, with a smooth C1 border
//! blend over the outer two grid cells so no cliff seam forms between San
//! Francisco and surrounding mountains (Marin Headlands, Mount Tamalpais,
//! Angel Island, East Bay hills, San Bruno Mountain).
//!
//! `RegionalDem` is intentionally minimal so future planetary DEM tile streaming
//! (e.g. Copernicus GLO-30 / national LiDAR tiles) plugs into the exact same
//! `WorldGround` pipeline.

use std::sync::{Arc, OnceLock};

use eo_data::{ElevationGrid, SEA_FLOOR_Y};

use crate::world::{GroundProvider, SurfaceMesh, TileKey};

/// Width of the border blend band inside the city elevation grid's outermost
/// cell centres, in grid cells.
pub const BORDER_BLEND_CELLS: f64 = 2.0;

/// Diagnostic kill switch (`--no-mountain-collision`) that restores the legacy
/// SF-grid-only ground provider for A/B measurement and verification.
pub fn mountain_collision_enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| !std::env::args().any(|a| a == "--no-mountain-collision"))
}

/// Regional or planetary DEM height source beyond the local city elevation grid.
///
/// Implementations return drawn game `y` (plan scale and height scale already
/// applied) at game `(x, z)`, or `None` outside the source's coverage.
pub trait RegionalDem: Send + Sync {
    fn sample_game(&self, x: f64, z: f64) -> Option<f64>;
}

/// Cooked USGS 3DEP regional terrain (`eo_farshore::FarTerrain`) as a
/// [`RegionalDem`], matching `farshore.wgsl`'s `fs_lift(fs_height)` sampling.
pub struct FarshoreDem {
    terrain: Arc<eo_farshore::FarTerrain>,
    plan_scale: f64,
    height_scale: f64,
    /// Extent in game metres: `[min_x, min_z, max_x, max_z]`.
    extent: [f64; 4],
}

impl FarshoreDem {
    /// Wrap a cooked farshore terrain at the process's current ground plan and
    /// height scales (`eo_data::groundscale`).
    pub fn new(terrain: Arc<eo_farshore::FarTerrain>) -> Self {
        Self::with_scales(
            terrain,
            eo_data::groundscale::scale(),
            eo_data::groundscale::height_scale(),
        )
    }

    /// Wrap a cooked farshore terrain with explicit plan and height scales.
    pub fn with_scales(
        terrain: Arc<eo_farshore::FarTerrain>,
        plan_scale: f64,
        height_scale: f64,
    ) -> Self {
        let h = &terrain.header;
        let extent = [
            h.origin_x * plan_scale,
            h.origin_z * plan_scale,
            (h.origin_x + h.width as f64 * h.texel_m) * plan_scale,
            (h.origin_z + h.height as f64 * h.texel_m) * plan_scale,
        ];
        Self { terrain, plan_scale, height_scale, extent }
    }

    pub fn terrain(&self) -> &Arc<eo_farshore::FarTerrain> {
        &self.terrain
    }

    pub fn extent(&self) -> [f64; 4] {
        self.extent
    }
}

impl RegionalDem for FarshoreDem {
    fn sample_game(&self, x: f64, z: f64) -> Option<f64> {
        if !(x >= self.extent[0]
            && x <= self.extent[2]
            && z >= self.extent[1]
            && z <= self.extent[3])
        {
            return None;
        }
        let y = self.terrain.sample_game(x, z, self.plan_scale, self.height_scale);
        y.is_finite().then_some(y)
    }
}

fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Composite collision ground uniting the city's ground provider with regional
/// mountain DEMs beyond the city elevation grid and across coastal nodata holes.
pub struct WorldGround {
    inner: Arc<dyn GroundProvider>,
    elevation: Arc<ElevationGrid>,
    regional: Option<Arc<dyn RegionalDem>>,
    /// Inner valid cell-centre rectangle `[ix0, iz0, ix1, iz1]` in game metres,
    /// where `StreetWorld::carpet_y` samples only in-bounds grid vertices.
    inner_box: [f64; 4],
    /// Width of the smooth border handoff band inward from `inner_box`, metres.
    blend_m: f64,
}

impl WorldGround {
    pub fn new(
        inner: Arc<dyn GroundProvider>,
        elevation: Arc<ElevationGrid>,
        regional: Option<Arc<dyn RegionalDem>>,
    ) -> Self {
        let m = &elevation.meta;
        let half = 0.5 * m.cell_size;
        let inner_box = [
            m.origin_x + half,
            m.origin_z + half,
            elevation.max_x() - half,
            elevation.max_z() - half,
        ];
        let blend_m = (BORDER_BLEND_CELLS * m.cell_size).max(1.0);
        Self { inner, elevation, regional, inner_box, blend_m }
    }

    /// Convenience constructor wrapping `eo_farshore::FarTerrain` when present.
    pub fn with_farshore(
        inner: Arc<dyn GroundProvider>,
        elevation: Arc<ElevationGrid>,
        farshore: Option<Arc<eo_farshore::FarTerrain>>,
    ) -> Self {
        let regional = farshore.map(|t| Arc::new(FarshoreDem::new(t)) as Arc<dyn RegionalDem>);
        Self::new(inner, elevation, regional)
    }

    /// Signed distance inward from the outermost valid city cell centres:
    /// positive inside the city grid, `<= 0` on or outside its rim.
    fn distance_inside_city(&self, x: f64, z: f64) -> f64 {
        let [x0, z0, x1, z1] = self.inner_box;
        (x - x0).min(x1 - x).min(z - z0).min(z1 - z)
    }

    /// Sample `inner.ground_y` with `(x, z)` safely clamped strictly inside
    /// `inner_box` so `StreetWorld::carpet_y` never reads an out-of-bounds
    /// `SEA_FLOOR_Y` neighbour vertex.
    fn sample_inner_safe(&self, x: f64, z: f64) -> f64 {
        let [x0, z0, x1, z1] = self.inner_box;
        let eps = 1e-4;
        let sx = x.clamp(x0 + eps, (x1 - eps).max(x0 + eps));
        let sz = z.clamp(z0 + eps, (z1 - eps).max(z0 + eps));
        self.inner.ground_y(sx, sz)
    }
}

impl GroundProvider for WorldGround {
    fn ground_y(&self, x: f64, z: f64) -> f64 {
        let Some(regional) = &self.regional else {
            return self.inner.ground_y(x, z);
        };
        let d_in = self.distance_inside_city(x, z);
        if d_in <= 0.0 {
            return regional.sample_game(x, z).unwrap_or_else(|| self.inner.ground_y(x, z));
        }
        let has_city_data = self.elevation.has_data(x, z);
        if d_in >= self.blend_m {
            if has_city_data {
                return self.inner.ground_y(x, z);
            }
            if let Some(far_y) = regional.sample_game(x, z)
                && far_y > SEA_FLOOR_Y + 0.5
            {
                return far_y;
            }
            return self.inner.ground_y(x, z);
        }
        let Some(far_y) = regional.sample_game(x, z) else {
            return self.sample_inner_safe(x, z);
        };
        if !has_city_data && far_y > SEA_FLOOR_Y + 0.5 {
            return far_y;
        }
        let city_y = self.sample_inner_safe(x, z);
        let t = smoothstep(0.0, self.blend_m, d_in);
        far_y + (city_y - far_y) * t
    }

    fn traffic_plan(&self) -> eo_data::sim_source::TrafficPlan {
        self.inner.traffic_plan()
    }

    fn arrival_road_y(&self, x: f64, z: f64, near_y: f64) -> Option<f64> {
        self.inner.arrival_road_y(x, z, near_y)
    }

    fn arrival_on_ground_skirt(&self, x: f64, z: f64, y: f64) -> bool {
        self.inner.arrival_on_ground_skirt(x, z, y)
    }

    fn water_column(&self, x: f64, z: f64) -> Option<(f64, f64)> {
        self.inner.water_column(x, z)
    }

    fn surface_tile(&self, key: TileKey) -> Option<SurfaceMesh> {
        self.inner.surface_tile(key)
    }

    fn multi_level(&self) -> bool {
        self.inner.multi_level()
    }

    fn has_landmark_roads(&self) -> bool {
        self.inner.has_landmark_roads()
    }

    fn terrain_cuts_in(&self, min: [f64; 2], max: [f64; 2]) -> Vec<&eo_structures::TerrainCut> {
        self.inner.terrain_cuts_in(min, max)
    }

    fn terrain_cut(&self, x: f64, z: f64) -> Option<f64> {
        self.inner.terrain_cut(x, z)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::ElevationGround;
    use eo_data::ElevationMeta;

    struct ConstDem(f64);
    impl RegionalDem for ConstDem {
        fn sample_game(&self, _x: f64, _z: f64) -> Option<f64> {
            Some(self.0)
        }
    }

    fn synthetic_grid(w: usize, h: usize, val: f32) -> Arc<ElevationGrid> {
        let nodata = -32768i32;
        Arc::new(ElevationGrid {
            meta: ElevationMeta {
                version: eo_data::SF_ELEVATION_GRID_VERSION.into(),
                origin_x: 0.0,
                origin_z: 0.0,
                cell_size: 8.0,
                width: w,
                height: h,
                nodata,
            },
            lidar: vec![val; w * h],
            topobathy: vec![nodata as i16; w * h],
            height_scale: 1.0,
        })
    }

    #[test]
    fn blends_smoothly_across_city_border_and_falls_back_to_regional_dem() {
        let grid = synthetic_grid(16, 16, 10.0);
        let inner: Arc<dyn GroundProvider> = Arc::new(ElevationGround(grid.clone()));
        let wg = WorldGround::new(inner, grid, Some(Arc::new(ConstDem(50.0))));
        // Deep interior: exact city elevation.
        assert!((wg.ground_y(64.0, 64.0) - 10.0).abs() < 1e-6);
        // Outside city grid: exact regional DEM (not SEA_FLOOR_Y).
        assert!((wg.ground_y(-100.0, 64.0) - 50.0).abs() < 1e-6);
        assert!((wg.ground_y(200.0, 64.0) - 50.0).abs() < 1e-6);
        // Midpoint of the 16 m blend band (inner_box x0 = 4.0 -> midpoint at x = 12.0): halfway.
        let mid = wg.ground_y(12.0, 64.0);
        assert!((mid - 30.0).abs() < 1e-6, "expected 30.0, got {mid}");
        // Monotonic across the border with zero discontinuity.
        let mut prev = wg.ground_y(0.0, 64.0);
        for i in 1..=40 {
            let x = i as f64 * 0.5;
            let cur = wg.ground_y(x, 64.0);
            assert!(cur <= prev + 1e-9, "non-monotonic at x={x}: {prev} -> {cur}");
            assert!((prev - cur).abs() < 3.0, "cliff seam at x={x}: {prev} -> {cur}");
            prev = cur;
        }
    }

    #[test]
    fn coastal_nodata_hole_inside_grid_uses_regional_dem() {
        let mut grid = (*synthetic_grid(16, 16, 12.0)).clone();
        // Carve a 2x2 nodata hole in the interior.
        for cz in 7..=8 {
            for cx in 7..=8 {
                grid.lidar[cz * 16 + cx] = f32::NAN;
            }
        }
        let grid = Arc::new(grid);
        let inner: Arc<dyn GroundProvider> = Arc::new(ElevationGround(grid.clone()));
        let wg = WorldGround::new(inner, grid, Some(Arc::new(ConstDem(42.0))));
        // Centre of the 2x2 NaN block at (64.0, 64.0) would have returned SEA_FLOOR_Y.
        assert!((wg.ground_y(64.0, 64.0) - 42.0).abs() < 1e-6);
        // Neighbouring valid cell stays at city elevation.
        assert!((wg.ground_y(40.0, 40.0) - 12.0).abs() < 1e-6);
    }
}
