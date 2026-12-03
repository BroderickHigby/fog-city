//! Golden Gate Park's historic silhouettes, authored in physical metres.
//! Placement comes from the existing city footprints. Dimensions and form
//! are from the National Register nominations and SF Planning case 2014.0690A.

use crate::geometry::{ALL, MeshArrays, NO_BOTTOM, Rgb, V3, cross, normalise, shade, srgb_hex, sub};
use crate::ground_cover::tree_hash;
use crate::set::{Structure, plain_material};
use anyhow::{Context, Result};
use eo_data::City;
use std::f64::consts::{FRAC_PI_2, FRAC_PI_4, PI, TAU};

pub const RECORDS: [&str; 3] = ["287921407", "287927026", "30675038"];
pub const DUTCH_WINDMILL_ID: &str = RECORDS[0];
pub const MURPHY_WINDMILL_ID: &str = RECORDS[1];

const FOOT_M: f64 = 0.3048;
const WALL_THICKNESS_M: f64 = 0.50;
const ARCH_SEGMENTS: usize = 10;

/// Walkable floor, approach ramp, solid walls/columns/shaft barriers, and
/// test waypoints for one historic Golden Gate Park windmill ground chamber.
#[derive(Clone, Debug)]
pub struct WindmillInteriorCollision {
    pub name: &'static str,
    pub record_id: &'static str,
    pub walk: Vec<[V3; 3]>,
    pub barrier: Vec<[V3; 3]>,
    pub floor_y: f64,
    pub entry_outside: V3,
    pub entry_threshold: V3,
    pub chamber_south: V3,
    pub chamber_west: V3,
    pub chamber_north: V3,
}

/// Eye-level showcase camera inside the Dutch Windmill ground chamber.
#[derive(Clone, Copy, Debug)]
pub struct WindmillCamera {
    pub eye: V3,
    pub target: V3,
}

#[derive(Clone, Copy)]
struct WindmillSpec {
    name: &'static str,
    record_id: &'static str,
    height_ft: f64,
    span_ft: f64,
    base_ft: f64,
    murphy: bool,
    /// Outward doorway heading in radians (0 = south +Z, +PI/2 = east +X).
    door_yaw: f64,
}

const DUTCH_SPEC: WindmillSpec = WindmillSpec {
    name: "dutch-windmill",
    record_id: DUTCH_WINDMILL_ID,
    height_ft: 75.0,
    span_ft: 102.0,
    base_ft: 33.0,
    murphy: false,
    // Faces south (+Z) straight toward Queen Wilhelmina Tulip Garden & park paths.
    door_yaw: 0.0,
};

const MURPHY_SPEC: WindmillSpec = WindmillSpec {
    name: "murphy-windmill",
    record_id: MURPHY_WINDMILL_ID,
    height_ft: 95.0,
    span_ft: 114.0,
    base_ft: 30.0,
    murphy: true,
    // Faces east (+X) toward the Millwright's Cottage & park paths, clear of the west sails.
    door_yaw: FRAC_PI_2,
};

pub fn build(city: &City, ground: &dyn Fn(f64, f64) -> f64) -> Result<Vec<Structure>> {
    build_exteriors(city, ground, false)
}

pub fn build_exteriors(
    city: &City,
    ground: &dyn Fn(f64, f64) -> f64,
    glasshouse: bool,
) -> Result<Vec<Structure>> {
    build_exteriors_with_grounds(city, ground, ground, glasshouse)
}

pub fn build_exteriors_with_grounds(
    city: &City,
    conservatory_ground: &dyn Fn(f64, f64) -> f64,
    windmill_ground: &dyn Fn(f64, f64) -> f64,
    glasshouse: bool,
) -> Result<Vec<Structure>> {
    let ring = |id| building_ring(city, id);
    let mut result = windmill_structures(DUTCH_SPEC, &ring(RECORDS[0])?, windmill_ground);
    result.extend(windmill_structures(
        MURPHY_SPEC,
        &ring(RECORDS[1])?,
        windmill_ground,
    ));
    let conservatory_ring = ring(RECORDS[2])?;
    if glasshouse {
        result.extend(crate::conservatory::build(
            &conservatory_ring,
            conservatory_ground,
        ));
        for id in crate::conservatory::KIOSKS {
            result.push(crate::conservatory::kiosk(
                &format!("conservatory:projection-kiosk-{id}"),
                &ring(id)?,
                conservatory_ground,
            ));
        }
    } else {
        let (frame, glass) = conservatory(&conservatory_ring, conservatory_ground);
        result.extend([structure(frame, 0.69), structure(glass, 0.23)]);
    }
    Ok(result)
}

/// Build walkable ground-chamber collision meshes & waypoints for both historic windmills.
pub fn windmill_interiors(
    city: &City,
    ground: &dyn Fn(f64, f64) -> f64,
) -> Result<Vec<WindmillInteriorCollision>> {
    let mut out = Vec::with_capacity(2);
    for spec in [DUTCH_SPEC, MURPHY_SPEC] {
        let ring = building_ring(city, spec.record_id)?;
        out.push(build_windmill_collision(spec, &ring, ground));
    }
    Ok(out)
}

/// Eye-level interior camera inside the Dutch Windmill ground chamber looking
/// past the foreground oak posts toward the central drive shaft, spoked wooden
/// crown gearwheel, brick hearth, timber staircase, and sunlit arched windows.
pub fn dutch_windmill_camera(
    city: &City,
    ground: &dyn Fn(f64, f64) -> f64,
) -> Result<WindmillCamera> {
    let ring = building_ring(city, DUTCH_SPEC.record_id)?;
    let frame = WindmillFrame::new(DUTCH_SPEC, &ring, ground);
    Ok(frame.showcase_camera())
}

fn building_ring(city: &City, id: &str) -> Result<Vec<[f64; 2]>> {
    let record = city
        .buildings
        .iter()
        .find(|b| b.id.trim_start_matches("sf-building-") == id)
        .with_context(|| format!("cannot place Golden Gate Park building {id}"))?;
    Ok(record.ring.iter().map(|p| p.map(f64::from)).collect())
}

fn structure(mesh: MeshArrays, roughness: f64) -> Structure {
    Structure {
        name: mesh.name.clone(),
        cast: true,
        footway: false,
        kit: None,
        material: plain_material(roughness, 0.0, "facade-masonry"),
        mesh: mesh.freeze(),
    }
}

fn kit_structure(mesh: MeshArrays, kit: &str, roughness: f64, metalness: f64) -> Structure {
    Structure {
        name: mesh.name.clone(),
        cast: true,
        footway: false,
        kit: Some(kit.into()),
        material: plain_material(roughness, metalness, "facade-masonry"),
        mesh: mesh.freeze(),
    }
}

fn glass_structure(mesh: MeshArrays, opacity: f64) -> Structure {
    let mut mat = plain_material(0.04, 0.0, "facade-masonry");
    mat.draw = Some("glass-pane".into());
    mat.surface_options = Some(serde_json::json!({ "opacity": opacity }));
    Structure {
        name: mesh.name.clone(),
        cast: false,
        footway: false,
        kit: None,
        material: mat,
        mesh: mesh.freeze(),
    }
}

fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn oriented_quad(mesh: &mut MeshArrays, a: V3, b: V3, c: V3, d: V3, want: V3, color: Rgb) {
    let n = cross(sub(b, a), sub(d, a));
    if dot(n, want) >= 0.0 {
        mesh.quad(a, b, c, d, color);
    } else {
        mesh.quad(a, d, c, b, color);
    }
}

fn shaded_oriented_quad(
    mesh: &mut MeshArrays,
    a: V3,
    b: V3,
    c: V3,
    d: V3,
    want: V3,
    colors: [Rgb; 4],
) {
    let g = cross(sub(b, a), sub(d, a));
    let n = normalise(if dot(g, want) >= 0.0 {
        g
    } else {
        [-g[0], -g[1], -g[2]]
    });
    let (pts, cols) = if dot(g, want) >= 0.0 {
        ([a, b, c, d], colors)
    } else {
        ([a, d, c, b], [colors[0], colors[3], colors[2], colors[1]])
    };
    let idx: [u32; 4] = std::array::from_fn(|k| mesh.vertex(pts[k], n, cols[k]));
    mesh.tri_idx(idx[0], idx[1], idx[2]);
    mesh.tri_idx(idx[0], idx[2], idx[3]);
}

fn oriented_tri(mesh: &mut MeshArrays, a: V3, b: V3, c: V3, want: V3, color: Rgb) {
    let n = cross(sub(b, a), sub(c, a));
    if dot(n, want) >= 0.0 {
        mesh.tri(a, b, c, color);
    } else {
        mesh.tri(a, c, b, color);
    }
}

fn push_walk_quad(walk: &mut Vec<[V3; 3]>, a: V3, b: V3, c: V3, d: V3) {
    let n = cross(sub(b, a), sub(c, a));
    if n[1] >= 0.0 {
        walk.extend([[a, b, c], [a, c, d]]);
    } else {
        walk.extend([[a, c, b], [a, d, c]]);
    }
}

fn push_barrier_quad(barrier: &mut Vec<[V3; 3]>, a: V3, b: V3, c: V3, d: V3) {
    barrier.extend([[a, b, c], [a, c, d]]);
}

fn push_barrier_box(barrier: &mut Vec<[V3; 3]>, p: &[V3; 8]) {
    // Bottom 0..4, top 4..8
    for i in 0..4 {
        let j = (i + 1) % 4;
        push_barrier_quad(barrier, p[i], p[j], p[4 + j], p[4 + i]);
    }
    push_barrier_quad(barrier, p[4], p[5], p[6], p[7]);
    push_barrier_quad(barrier, p[3], p[2], p[1], p[0]);
}

/// Shared geometric frame & elevation survey for one octagonal windmill.
struct WindmillFrame {
    cx: f64,
    cz: f64,
    /// Local +u (right) unit vector in world XZ.
    right: [f64; 2],
    /// Local +v (doorway outward) unit vector in world XZ.
    fwd: [f64; 2],
    /// Terrain height at centroid (for exterior upper tower/sail datum).
    center_y: f64,
    /// Lowest terrain sample around footprint perimeter (for buried footing).
    min_g: f64,
    /// Terrain height right outside the stone approach steps.
    door_ground: f64,
    /// Interior chamber walkable floor elevation (strictly above terrain everywhere).
    floor_y: f64,
    /// Interior chamber ceiling soffit elevation.
    ceil_y: f64,
    /// Total windmill height in metres.
    h_total: f64,
    /// Outer octagon circumradius at ground level.
    r_out: f64,
    /// Outer octagon apothem (center to outer wall face).
    a_out: f64,
    /// Inner octagon apothem (center to inner plaster wall face).
    a_in: f64,
    /// Outer facet half-width.
    hw_out: f64,
    /// Inner facet half-width.
    hw_in: f64,
    /// Structural oak post ring radius.
    r_post: f64,
    /// Central octagonal brick hearth circumradius.
    r_brick: f64,
    /// Spoked wooden crown gearwheel outer radius.
    r_gear: f64,
}

impl WindmillFrame {
    fn new(spec: WindmillSpec, ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> Self {
        let [cx, cz] = crate::geometry::ring_centroid(ring);
        let (sn, cs) = spec.door_yaw.sin_cos();
        // Right-handed XZ basis: det([[right_x, fwd_x], [right_z, fwd_z]]) = cs^2 + sn^2 = +1.
        let right = [cs, -sn];
        let fwd = [sn, cs];
        let r_out = spec.base_ft * FOOT_M * 0.5;
        let a_out = r_out * (PI / 8.0).cos();
        let a_in = a_out - WALL_THICKNESS_M;
        let tan_oct = (PI / 8.0).tan();
        let hw_out = a_out * tan_oct;
        let hw_in = a_in * tan_oct;

        let to_xz = |u: f64, v: f64| [cx + right[0] * u + fwd[0] * v, cz + right[1] * u + fwd[1] * v];
        let center_y = ground(cx, cz);
        let mut min_g = center_y;
        let mut max_g = center_y;
        for k in 0..8 {
            let ang = (k as f64 + 0.5) * FRAC_PI_4;
            let [px, pz] = to_xz((r_out + 0.45) * ang.sin(), (r_out + 0.45) * ang.cos());
            let g = ground(px, pz);
            min_g = min_g.min(g);
            max_g = max_g.max(g);
        }
        let [dx, dz] = to_xz(0.0, a_out + 1.55);
        let door_ground = ground(dx, dz);
        let floor_y = max_g + 0.24;
        let h_chamber = if spec.murphy { 4.55 } else { 4.35 };
        let ceil_y = floor_y + h_chamber;
        let h_total = spec.height_ft * FOOT_M;
        let r_post = if spec.murphy { 2.15 } else { 2.48 };
        let r_brick = if spec.murphy { 1.66 } else { 1.92 };
        let r_gear = if spec.murphy { 1.10 } else { 1.24 };

        Self {
            cx,
            cz,
            right,
            fwd,
            center_y,
            min_g,
            door_ground,
            floor_y,
            ceil_y,
            h_total,
            r_out,
            a_out,
            a_in,
            hw_out,
            hw_in,
            r_post,
            r_brick,
            r_gear,
        }
    }

    fn pt(&self, u: f64, y_abs: f64, v: f64) -> V3 {
        [
            self.cx + self.right[0] * u + self.fwd[0] * v,
            y_abs,
            self.cz + self.right[1] * u + self.fwd[1] * v,
        ]
    }

    fn dir(&self, du: f64, dy: f64, dv: f64) -> V3 {
        normalise([
            self.right[0] * du + self.fwd[0] * dv,
            dy,
            self.right[1] * du + self.fwd[1] * dv,
        ])
    }

    /// Point on octagonal wall facet `k` (0 = doorway front +v, stepping CCW by 45 deg):
    /// `s` runs along the facet tangent (left to right when seen from outside),
    /// `d` is radial distance from center along the facet outward normal,
    /// `y` is absolute world elevation.
    fn facet_pt(&self, k: usize, s: f64, d: f64, y: f64) -> V3 {
        let phi = k as f64 * FRAC_PI_4;
        let (sn, cs) = phi.sin_cos();
        // Outward normal in local (u, v) = (sn, cs); tangent along facet = (cs, -sn).
        let u = d * sn + s * cs;
        let v = d * cs - s * sn;
        self.pt(u, y, v)
    }

    fn facet_out_normal(&self, k: usize) -> V3 {
        let phi = k as f64 * FRAC_PI_4;
        self.dir(phi.sin(), 0.0, phi.cos())
    }

    fn facet_tangent(&self, k: usize) -> V3 {
        let phi = k as f64 * FRAC_PI_4;
        self.dir(phi.cos(), 0.0, -phi.sin())
    }

    /// Corner vertex `k` of a concentric octagon (facet `k` spans corner `k` to `k+1`).
    fn oct_corner(&self, k: usize, apothem: f64, y: f64) -> V3 {
        let r = apothem / (PI / 8.0).cos();
        let ang = (k as f64 - 0.5) * FRAC_PI_4;
        self.pt(r * ang.sin(), y, r * ang.cos())
    }

    /// Structural post center `(u, v)` at corner `k` (`0..8`).
    fn post_uv(&self, k: usize) -> [f64; 2] {
        let ang = (k as f64 + 0.5) * FRAC_PI_4;
        [self.r_post * ang.sin(), self.r_post * ang.cos()]
    }

    fn showcase_camera(&self) -> WindmillCamera {
        // Stand at the inner threshold of the open South arched doorway looking between
        // the two symmetrical foreground oak posts across the full brick hearth, central
        // iron-banded oak drive shaft, complete spoked wooden crown gearwheel & ceiling
        // joists above, right-hand timber staircase, and sunlit arched windows.
        let eye = self.pt(-0.06, self.floor_y + 1.60, self.a_in + 0.12);
        let target = self.pt(0.16, self.floor_y + 2.12, -1.90);
        WindmillCamera { eye, target }
    }
}

struct WallOpening {
    half_w: f64,
    y_sill: f64,
    y_spring: f64,
    arch_h: f64,
    is_door: bool,
}

#[allow(clippy::too_many_arguments)]
fn build_wall_facet(
    f: &WindmillFrame,
    k: usize,
    y_outer_lo: f64,
    y_outer_hi: f64,
    opening: Option<WallOpening>,
    masonry: &mut MeshArrays,
    plaster: &mut MeshArrays,
    planks: &mut MeshArrays,
    hewn_oak: &mut MeshArrays,
    iron: &mut MeshArrays,
    glazing: &mut MeshArrays,
) {
    let n_out = f.facet_out_normal(k);
    let n_in = [-n_out[0], -n_out[1], -n_out[2]];
    let t_vec = f.facet_tangent(k);
    let neg_t = [-t_vec[0], -t_vec[1], -t_vec[2]];

    let stone_tone = 0.94 + 0.12 * tree_hash(k as i64, 1, 701);
    let stone_col = shade(srgb_hex(0xa69d8c), stone_tone);
    let stone_trim = shade(srgb_hex(0xb8b09f), stone_tone);
    let plaster_base = shade(srgb_hex(0xd6cab6), 0.96 + 0.06 * tree_hash(k as i64, 2, 702));
    let plaster_shadow = shade(plaster_base, 0.82);
    let reveal_plaster = shade(srgb_hex(0xcbc0ac), 0.96 + 0.06 * tree_hash(k as i64, 3, 703));
    let oak_dark = srgb_hex(0x68482c);
    let oak_mid = srgb_hex(0x8e6640);
    let oak_dado = shade(srgb_hex(0x7c5836), 0.94 + 0.10 * tree_hash(k as i64, 4, 704));
    let iron_col = srgb_hex(0x24262a);

    let y_dado = f.floor_y + 0.86;
    let y_in_lo = f.floor_y;
    let y_in_hi = f.ceil_y;

    let plaster_shade = |y: f64| {
        let t = ((y - y_dado) / (y_in_hi - y_dado).max(0.1)).clamp(0.0, 1.0);
        // Subtle architectural AO darkening near ceiling plate and dado rail.
        let ao = 0.86 + 0.14 * (PI * t).sin().powf(0.55);
        shade(plaster_base, ao)
    };

    let add_wall_strip = |masonry: &mut MeshArrays,
                          plaster: &mut MeshArrays,
                          planks: &mut MeshArrays,
                          s0: f64,
                          s1: f64,
                          y0: f64,
                          y1: f64,
                          outer: bool| {
        if (s1 - s0).abs() < 1e-4 || (y1 - y0).abs() < 1e-4 {
            return;
        }
        let d = if outer { f.a_out } else { f.a_in };
        let a = f.facet_pt(k, s0, d, y0);
        let b = f.facet_pt(k, s1, d, y0);
        let c = f.facet_pt(k, s1, d, y1);
        let e = f.facet_pt(k, s0, d, y1);
        if outer {
            oriented_quad(masonry, a, b, c, e, n_out, stone_col);
        } else if y1 <= y_dado + 1e-4 {
            oriented_quad(planks, a, b, c, e, n_in, oak_dado);
        } else if y0 >= y_dado - 1e-4 {
            let c0 = plaster_shade(y0);
            let c1 = plaster_shade(y1);
            shaded_oriented_quad(plaster, a, b, c, e, n_in, [c0, c0, c1, c1]);
        } else {
            let am = f.facet_pt(k, s0, d, y_dado);
            let bm = f.facet_pt(k, s1, d, y_dado);
            oriented_quad(planks, a, b, bm, am, n_in, oak_dado);
            let c0 = plaster_shade(y_dado);
            let c1 = plaster_shade(y1);
            shaded_oriented_quad(plaster, am, bm, c, e, n_in, [c0, c0, c1, c1]);
        }
    };

    // Vertical rough-hewn oak corner wall framing post & ceiling plate along inner face.
    let corner_l = f.facet_pt(k, -f.hw_in + 0.08, f.a_in - 0.07, y_in_lo);
    let corner_l_top = f.facet_pt(k, -f.hw_in + 0.08, f.a_in - 0.07, y_in_hi);
    hewn_oak.beam(corner_l, corner_l_top, 0.18, 0.16, oak_dark);
    hewn_oak.beam(
        f.facet_pt(k, -f.hw_in, f.a_in - 0.08, y_in_hi - 0.10),
        f.facet_pt(k, f.hw_in, f.a_in - 0.08, y_in_hi - 0.10),
        0.18,
        0.20,
        oak_dark,
    );

    let Some(op) = opening else {
        // Solid wall facet (e.g., Facet 3 behind upper flight of wooden staircase).
        add_wall_strip(masonry, plaster, planks, -f.hw_out, f.hw_out, y_outer_lo, y_outer_hi, true);
        add_wall_strip(masonry, plaster, planks, -f.hw_in, f.hw_in, y_in_lo, y_in_hi, false);
        // Molded wooden dado rail & baseboard along inner wall.
        hewn_oak.beam(
            f.facet_pt(k, -f.hw_in, f.a_in - 0.04, y_dado),
            f.facet_pt(k, f.hw_in, f.a_in - 0.04, y_dado),
            0.09,
            0.08,
            oak_dark,
        );
        hewn_oak.beam(
            f.facet_pt(k, -f.hw_in, f.a_in - 0.03, y_in_lo + 0.07),
            f.facet_pt(k, f.hw_in, f.a_in - 0.03, y_in_lo + 0.07),
            0.07,
            0.14,
            oak_dark,
        );
        return;
    };

    let ow = op.half_w;
    // Left and right solid piers (outer masonry + inner plaster/wainscot).
    add_wall_strip(masonry, plaster, planks, -f.hw_out, -ow, y_outer_lo, y_outer_hi, true);
    add_wall_strip(masonry, plaster, planks, ow, f.hw_out, y_outer_lo, y_outer_hi, true);
    add_wall_strip(masonry, plaster, planks, -f.hw_in, -ow, y_in_lo, y_in_hi, false);
    add_wall_strip(masonry, plaster, planks, ow, f.hw_in, y_in_lo, y_in_hi, false);

    // Baseboard and dado rail across both side piers.
    for (s0, s1) in [(-f.hw_in, -ow), (ow, f.hw_in)] {
        hewn_oak.beam(
            f.facet_pt(k, s0, f.a_in - 0.04, y_dado),
            f.facet_pt(k, s1, f.a_in - 0.04, y_dado),
            0.09,
            0.08,
            oak_dark,
        );
        hewn_oak.beam(
            f.facet_pt(k, s0, f.a_in - 0.03, y_in_lo + 0.07),
            f.facet_pt(k, s1, f.a_in - 0.03, y_in_lo + 0.07),
            0.07,
            0.14,
            oak_dark,
        );
    }

    // Wall below opening (for windows, or buried footing below doorway threshold).
    if op.is_door {
        add_wall_strip(masonry, plaster, planks, -ow, ow, y_outer_lo, f.floor_y - 0.02, true);
    } else {
        add_wall_strip(masonry, plaster, planks, -ow, ow, y_outer_lo, op.y_sill, true);
        add_wall_strip(masonry, plaster, planks, -ow, ow, y_in_lo, op.y_sill, false);
        // Sill reveal + projecting interior oak sill + exterior weathered stone sill.
        oriented_quad(
            plaster,
            f.facet_pt(k, -ow, f.a_in, op.y_sill),
            f.facet_pt(k, ow, f.a_in, op.y_sill),
            f.facet_pt(k, ow, f.a_out, op.y_sill),
            f.facet_pt(k, -ow, f.a_out, op.y_sill),
            [0.0, 1.0, 0.0],
            reveal_plaster,
        );
        hewn_oak.beam(
            f.facet_pt(k, -ow - 0.10, f.a_in - 0.04, op.y_sill - 0.02),
            f.facet_pt(k, ow + 0.10, f.a_in - 0.04, op.y_sill - 0.02),
            0.14,
            0.09,
            oak_dark,
        );
        masonry.beam(
            f.facet_pt(k, -ow - 0.12, f.a_out + 0.05, op.y_sill - 0.04),
            f.facet_pt(k, ow + 0.12, f.a_out + 0.05, op.y_sill - 0.04),
            0.18,
            0.12,
            stone_trim,
        );
        hewn_oak.beam(
            f.facet_pt(k, -ow, f.a_in - 0.03, y_in_lo + 0.07),
            f.facet_pt(k, ow, f.a_in - 0.03, y_in_lo + 0.07),
            0.07,
            0.14,
            oak_dark,
        );
    }

    // Left and right vertical masonry/plaster reveals through the 0.50 m wall thickness.
    let reveal_lo = if op.is_door { f.floor_y } else { op.y_sill };
    oriented_quad(
        plaster,
        f.facet_pt(k, -ow, f.a_in, reveal_lo),
        f.facet_pt(k, -ow, f.a_out, reveal_lo),
        f.facet_pt(k, -ow, f.a_out, op.y_spring),
        f.facet_pt(k, -ow, f.a_in, op.y_spring),
        t_vec,
        reveal_plaster,
    );
    oriented_quad(
        plaster,
        f.facet_pt(k, ow, f.a_out, reveal_lo),
        f.facet_pt(k, ow, f.a_in, reveal_lo),
        f.facet_pt(k, ow, f.a_in, op.y_spring),
        f.facet_pt(k, ow, f.a_out, op.y_spring),
        neg_t,
        reveal_plaster,
    );

    // Semicircular arch spandrels (outer masonry + inner plaster) and curved soffit reveal.
    let arch_pt = |i: usize| -> (f64, f64) {
        let theta = PI * i as f64 / ARCH_SEGMENTS as f64;
        (-ow * theta.cos(), op.y_spring + op.arch_h * theta.sin())
    };
    let d_frame = f.a_in + 0.18;
    for i in 0..ARCH_SEGMENTS {
        let (s0, y0) = arch_pt(i);
        let (s1, y1) = arch_pt(i + 1);
        // Outer spandrel strip above arch curve up to y_outer_hi.
        oriented_quad(
            masonry,
            f.facet_pt(k, s0, f.a_out, y0),
            f.facet_pt(k, s1, f.a_out, y1),
            f.facet_pt(k, s1, f.a_out, y_outer_hi),
            f.facet_pt(k, s0, f.a_out, y_outer_hi),
            n_out,
            stone_col,
        );
        // Inner plaster spandrel strip above arch curve up to ceiling (shaded softly near top).
        shaded_oriented_quad(
            plaster,
            f.facet_pt(k, s0, f.a_in, y0),
            f.facet_pt(k, s1, f.a_in, y1),
            f.facet_pt(k, s1, f.a_in, y_in_hi),
            f.facet_pt(k, s0, f.a_in, y_in_hi),
            n_in,
            [plaster_shade(y0), plaster_shade(y1), plaster_shadow, plaster_shadow],
        );
        // Curved underside soffit reveal connecting a_in to a_out.
        let mid_theta = PI * (i as f64 + 0.5) / ARCH_SEGMENTS as f64;
        let inward_arch = normalise([
            t_vec[0] * mid_theta.cos(),
            -mid_theta.sin(),
            t_vec[2] * mid_theta.cos(),
        ]);
        oriented_quad(
            plaster,
            f.facet_pt(k, s0, f.a_in, y0),
            f.facet_pt(k, s0, f.a_out, y0),
            f.facet_pt(k, s1, f.a_out, y1),
            f.facet_pt(k, s1, f.a_in, y1),
            inward_arch,
            reveal_plaster,
        );
        // Exterior arched stone voussoir hood molding + interior oak architrave.
        masonry.beam(
            f.facet_pt(k, s0, f.a_out + 0.03, y0 + 0.05),
            f.facet_pt(k, s1, f.a_out + 0.03, y1 + 0.05),
            0.12,
            0.12,
            stone_trim,
        );
        hewn_oak.beam(
            f.facet_pt(k, s0, f.a_in - 0.02, y0),
            f.facet_pt(k, s1, f.a_in - 0.02, y1),
            0.09,
            0.10,
            oak_dark,
        );
        hewn_oak.beam(
            f.facet_pt(k, s0, d_frame, y0),
            f.facet_pt(k, s1, d_frame, y1),
            0.075,
            0.085,
            oak_dark,
        );
    }

    // Timber vertical jamb casing on inner face and inset frame plane.
    for side in [-1.0, 1.0] {
        hewn_oak.beam(
            f.facet_pt(k, side * ow, f.a_in - 0.02, reveal_lo),
            f.facet_pt(k, side * ow, f.a_in - 0.02, op.y_spring),
            0.09,
            0.10,
            oak_dark,
        );
        hewn_oak.beam(
            f.facet_pt(k, side * (ow - 0.02), d_frame, reveal_lo),
            f.facet_pt(k, side * (ow - 0.02), d_frame, op.y_spring),
            0.08,
            0.09,
            oak_dark,
        );
    }

    let glass_tint = srgb_hex(0xb8ccd0);
    if op.is_door {
        // Horizontal transom beam at spring height (y_spring = floor_y + 2.34 m -> generous headroom!).
        hewn_oak.beam(
            f.facet_pt(k, -ow, d_frame, op.y_spring),
            f.facet_pt(k, ow, d_frame, op.y_spring),
            0.11,
            0.11,
            oak_dark,
        );
        // Radiating wooden fanlight spokes + clear double-glazed arched fanlight glass.
        let hub_in = f.facet_pt(k, 0.0, d_frame - 0.008, op.y_spring);
        let hub_out = f.facet_pt(k, 0.0, d_frame + 0.008, op.y_spring);
        for i in 0..ARCH_SEGMENTS {
            let (s0, y0) = arch_pt(i);
            let (s1, y1) = arch_pt(i + 1);
            if i > 0 && i % 2 == 0 {
                hewn_oak.beam(
                    f.facet_pt(k, 0.0, d_frame, op.y_spring),
                    f.facet_pt(k, s0, d_frame, y0),
                    0.042,
                    0.052,
                    oak_dark,
                );
            }
            oriented_tri(
                glazing,
                hub_out,
                f.facet_pt(k, s0, d_frame + 0.008, y0),
                f.facet_pt(k, s1, d_frame + 0.008, y1),
                n_out,
                glass_tint,
            );
            oriented_tri(
                glazing,
                hub_in,
                f.facet_pt(k, s1, d_frame - 0.008, y1),
                f.facet_pt(k, s0, d_frame - 0.008, y0),
                n_in,
                glass_tint,
            );
        }

        // Open historic double timber entrance doors: hinged at +/-0.91 m and swung WIDE
        // open inward (108 deg) so the full doorway stays completely clear for walking in!
        let leaf_w = ow - 0.04;
        let leaf_h = op.y_spring - f.floor_y - 0.04;
        let open_angle = 108.0_f64.to_radians();
        for side in [-1.0_f64, 1.0] {
            let hinge_u = side * (ow - 0.03);
            let hinge_v = f.a_in + 0.08;
            // Door swings inward (-v) and slightly outward laterally against the jamb pier.
            let dir_u = -side * open_angle.cos();
            let dir_v = -open_angle.sin();
            let norm_u = -side * dir_v;
            let norm_v = side * dir_u;
            let leaf_pt = |t_along: f64, y_rel: f64, thick: f64| {
                f.pt(
                    hinge_u + dir_u * t_along + norm_u * thick,
                    f.floor_y + 0.01 + y_rel,
                    hinge_v + dir_v * t_along + norm_v * thick,
                )
            };
            // Vertical oak planks across the door leaf.
            let n_planks = 5;
            for p_idx in 0..n_planks {
                let t0 = leaf_w * p_idx as f64 / n_planks as f64;
                let t1 = leaf_w * (p_idx + 1) as f64 / n_planks as f64;
                let col = shade(oak_mid, 0.88 + 0.20 * tree_hash(p_idx as i64, side as i64, 721));
                let n_pos = f.dir(norm_u, 0.0, norm_v);
                let n_neg = [-n_pos[0], -n_pos[1], -n_pos[2]];
                oriented_quad(
                    hewn_oak,
                    leaf_pt(t0, 0.0, 0.032),
                    leaf_pt(t1, 0.0, 0.032),
                    leaf_pt(t1, leaf_h, 0.032),
                    leaf_pt(t0, leaf_h, 0.032),
                    n_pos,
                    col,
                );
                oriented_quad(
                    hewn_oak,
                    leaf_pt(t0, 0.0, -0.032),
                    leaf_pt(t1, 0.0, -0.032),
                    leaf_pt(t1, leaf_h, -0.032),
                    leaf_pt(t0, leaf_h, -0.032),
                    n_neg,
                    col,
                );
            }
            // Heavy oak stiles, rails, diagonal Z-brace & forged-iron strap hinges.
            for y_rail in [0.10, leaf_h * 0.50, leaf_h - 0.10] {
                hewn_oak.beam(leaf_pt(0.0, y_rail, 0.0), leaf_pt(leaf_w, y_rail, 0.0), 0.10, 0.09, oak_dark);
            }
            hewn_oak.beam(leaf_pt(0.05, 0.0, 0.0), leaf_pt(0.05, leaf_h, 0.0), 0.09, 0.09, oak_dark);
            hewn_oak.beam(
                leaf_pt(leaf_w - 0.05, 0.0, 0.0),
                leaf_pt(leaf_w - 0.05, leaf_h, 0.0),
                0.09,
                0.09,
                oak_dark,
            );
            hewn_oak.beam(
                leaf_pt(0.08, 0.16, 0.0),
                leaf_pt(leaf_w - 0.08, leaf_h * 0.48, 0.0),
                0.08,
                0.085,
                oak_dark,
            );
            for y_hinge in [0.38, leaf_h - 0.42] {
                iron.beam(
                    leaf_pt(0.0, y_hinge, 0.0),
                    leaf_pt(leaf_w * 0.56, y_hinge, 0.0),
                    0.055,
                    0.105,
                    iron_col,
                );
            }
            // Forged-iron handle pull near outer stile.
            iron.beam(
                leaf_pt(leaf_w - 0.14, 1.02, 0.0),
                leaf_pt(leaf_w - 0.14, 1.24, 0.0),
                0.032,
                0.13,
                iron_col,
            );
        }
    } else {
        // Arched timber window mullions (meeting rail, vertical center mullion, 6-pane grid,
        // arched fanlight bars) + thin double-glazed clear panes letting daylight pour inside!
        let y_mid = (op.y_sill + op.y_spring) * 0.52;
        hewn_oak.beam(
            f.facet_pt(k, -ow, d_frame, op.y_spring),
            f.facet_pt(k, ow, d_frame, op.y_spring),
            0.055,
            0.070,
            oak_dark,
        );
        hewn_oak.beam(
            f.facet_pt(k, -ow, d_frame, y_mid),
            f.facet_pt(k, ow, d_frame, y_mid),
            0.058,
            0.072,
            oak_dark,
        );
        hewn_oak.beam(
            f.facet_pt(k, 0.0, d_frame, op.y_sill),
            f.facet_pt(k, 0.0, d_frame, op.y_spring),
            0.044,
            0.058,
            oak_dark,
        );
        for y_bar in [
            op.y_sill + (y_mid - op.y_sill) * 0.5,
            y_mid + (op.y_spring - y_mid) * 0.5,
        ] {
            hewn_oak.beam(
                f.facet_pt(k, -ow, d_frame, y_bar),
                f.facet_pt(k, ow, d_frame, y_bar),
                0.028,
                0.042,
                oak_dark,
            );
        }
        // Rectangular lower glazing (outer + inner thin panes).
        for (off, want) in [(0.008, n_out), (-0.008, n_in)] {
            oriented_quad(
                glazing,
                f.facet_pt(k, -ow + 0.02, d_frame + off, op.y_sill + 0.02),
                f.facet_pt(k, ow - 0.02, d_frame + off, op.y_sill + 0.02),
                f.facet_pt(k, ow - 0.02, d_frame + off, op.y_spring),
                f.facet_pt(k, -ow + 0.02, d_frame + off, op.y_spring),
                want,
                glass_tint,
            );
        }
        // Arched fanlight muntin spokes + glazing.
        let hub_out = f.facet_pt(k, 0.0, d_frame + 0.008, op.y_spring);
        let hub_in = f.facet_pt(k, 0.0, d_frame - 0.008, op.y_spring);
        for i in 0..ARCH_SEGMENTS {
            let (s0, y0) = arch_pt(i);
            let (s1, y1) = arch_pt(i + 1);
            if i == 3 || i == 5 || i == 7 {
                hewn_oak.beam(
                    f.facet_pt(k, 0.0, d_frame, op.y_spring),
                    f.facet_pt(k, s0, d_frame, y0),
                    0.028,
                    0.042,
                    oak_dark,
                );
            }
            oriented_tri(
                glazing,
                hub_out,
                f.facet_pt(k, s0, d_frame + 0.008, y0),
                f.facet_pt(k, s1, d_frame + 0.008, y1),
                n_out,
                glass_tint,
            );
            oriented_tri(
                glazing,
                hub_in,
                f.facet_pt(k, s1, d_frame - 0.008, y1),
                f.facet_pt(k, s0, d_frame - 0.008, y0),
                n_in,
                glass_tint,
            );
        }
    }
}

fn build_windmill_interior_furnishings(
    f: &WindmillFrame,
    masonry: &mut MeshArrays,
    brick: &mut MeshArrays,
    planks: &mut MeshArrays,
    hewn_oak: &mut MeshArrays,
    iron: &mut MeshArrays,
) {
    let oak_plank = srgb_hex(0xb89066);
    let oak_beam = srgb_hex(0x7e5a38);
    let oak_dark = srgb_hex(0x5e4026);
    let oak_shaft = srgb_hex(0x725030);
    let oak_check = srgb_hex(0x3a2614);
    let oak_gear = srgb_hex(0x8a643e);
    let oak_cog = srgb_hex(0xa47c50);
    let brick_base = srgb_hex(0xc8907e);
    let iron_col = srgb_hex(0x222428);
    let stone_step = srgb_hex(0xa8a090);

    // 1. Central octagonal red-brick hearth apron + mitered oak header border.
    let brick_a = f.r_brick * (PI / 8.0).cos();
    let y_brick = f.floor_y + 0.005;
    let center_top = f.pt(0.0, y_brick, 0.0);
    for k in 0..8 {
        let p0 = f.oct_corner(k, brick_a, y_brick);
        let p1 = f.oct_corner(k + 1, brick_a, y_brick);
        let col = shade(brick_base, 0.90 + 0.18 * tree_hash(k as i64, 1, 801));
        oriented_tri(brick, center_top, p0, p1, [0.0, 1.0, 0.0], col);
        // Mitered dark oak border plank framing the brick octagon.
        let b0 = f.oct_corner(k, brick_a + 0.16, f.floor_y + 0.006);
        let b1 = f.oct_corner(k + 1, brick_a + 0.16, f.floor_y + 0.006);
        oriented_quad(planks, p0, p1, b1, b0, [0.0, 1.0, 0.0], oak_beam);
    }

    // 2. Concentric heavy timber floor planks across all 8 octagonal sectors.
    let plank_bands = 7usize;
    let r_start = brick_a + 0.16;
    let r_end = f.a_in + 0.06;
    for k in 0..8 {
        for band in 0..plank_bands {
            let a0 = r_start + (r_end - r_start) * band as f64 / plank_bands as f64;
            let a1 = r_start + (r_end - r_start) * (band + 1) as f64 / plank_bands as f64;
            let tone = 0.86 + 0.24 * tree_hash(k as i64 * 17 + band as i64, band as i64, 811);
            let col = shade(oak_plank, tone);
            oriented_quad(
                planks,
                f.oct_corner(k, a0, f.floor_y),
                f.oct_corner(k + 1, a0, f.floor_y),
                f.oct_corner(k + 1, a1, f.floor_y),
                f.oct_corner(k, a1, f.floor_y),
                [0.0, 1.0, 0.0],
                col,
            );
        }
    }

    // 3. Stone entrance threshold & approach steps outside Facet 0 (+v).
    let step_hw = 1.26;
    let v_thresh_in = f.a_in - 0.04;
    let v_thresh_out = f.a_out + 0.68;
    let box_local = |mesh: &mut MeshArrays, u0: f64, u1: f64, y0: f64, y1: f64, v0: f64, v1: f64, col: Rgb| {
        let b = [
            f.pt(u0, y0, v1),
            f.pt(u1, y0, v1),
            f.pt(u1, y0, v0),
            f.pt(u0, y0, v0),
        ];
        let t = [
            f.pt(u0, y1, v1),
            f.pt(u1, y1, v1),
            f.pt(u1, y1, v0),
            f.pt(u0, y1, v0),
        ];
        mesh.hexahedron(b, t, col, NO_BOTTOM);
    };
    box_local(
        masonry,
        -step_hw,
        step_hw,
        f.min_g - 0.6,
        f.floor_y - 0.008,
        v_thresh_in,
        v_thresh_out,
        stone_step,
    );
    let rise_total = (f.floor_y - f.door_ground).max(0.08);
    let n_steps = ((rise_total / 0.16).ceil() as usize).clamp(1, 4);
    let tread_d = 0.34;
    for s_idx in 0..n_steps {
        let frac = 1.0 - (s_idx + 1) as f64 / (n_steps + 1) as f64;
        let y_top = f.door_ground + rise_total * frac;
        let v0 = v_thresh_out + s_idx as f64 * tread_d;
        let v1 = v0 + tread_d + 0.02;
        box_local(
            masonry,
            -step_hw - 0.06,
            step_hw + 0.06,
            f.min_g - 0.6,
            y_top,
            v0,
            v1,
            shade(stone_step, 0.96 - 0.03 * s_idx as f64),
        );
    }

    // 4. Eight heavy square-hewn vertical oak structural posts + base blocks + ceiling ring girder.
    let y_girder = f.ceil_y - 0.18;
    for k in 0..8 {
        let [pu, pv] = f.post_uv(k);
        let p_col = shade(oak_beam, 0.90 + 0.16 * tree_hash(k as i64, 5, 821));
        hewn_oak.beam(f.pt(pu, f.floor_y, pv), f.pt(pu, f.ceil_y, pv), 0.24, 0.24, p_col);
        // Subtle vertical adze-hewn chamfer edge strips & wood check groove along each post.
        for (du, dv) in [(-0.105, -0.105), (0.105, -0.105), (0.105, 0.105), (-0.105, 0.105)] {
            hewn_oak.beam(
                f.pt(pu + du, f.floor_y + 0.18, pv + dv),
                f.pt(pu + du, f.ceil_y - 0.18, pv + dv),
                0.028,
                0.028,
                oak_dark,
            );
        }
        // Chamfered timber post plinth collar at floor.
        hewn_oak.beam(
            f.pt(pu, f.floor_y, pv),
            f.pt(pu, f.floor_y + 0.18, pv),
            0.30,
            0.30,
            oak_dark,
        );
        // Octagonal ring girder connecting adjacent posts below ceiling deck.
        let [qu, qv] = f.post_uv((k + 1) % 8);
        hewn_oak.beam(f.pt(pu, y_girder, pv), f.pt(qu, y_girder, qv), 0.24, 0.30, oak_dark);
        // Diagonal timber knee braces stiffening post-to-girder joints.
        let mid_u = pu + (qu - pu) * 0.28;
        let mid_v = pv + (qv - pv) * 0.28;
        hewn_oak.beam(
            f.pt(pu, y_girder - 0.52, pv),
            f.pt(mid_u, y_girder - 0.06, mid_v),
            0.12,
            0.14,
            oak_dark,
        );
        // Radial main ceiling tie beam from central shaft collar out to outer wall corner.
        let outer_ang = (k as f64 + 0.5) * FRAC_PI_4;
        let r_wall = f.a_in / (PI / 8.0).cos();
        hewn_oak.beam(
            f.pt(0.24 * outer_ang.sin(), y_girder + 0.02, 0.24 * outer_ang.cos()),
            f.pt(r_wall * outer_ang.sin(), y_girder + 0.02, r_wall * outer_ang.cos()),
            0.22,
            0.28,
            oak_beam,
        );
    }

    // Secondary timber loft floor joists & planked upper loft ceiling soffit
    // (leaving an open stairwell hatch above Facet 3 NE so the staircase visibly climbs into the loft!).
    let y_soffit = f.ceil_y - 0.02;
    let center_ceil = f.pt(0.0, y_soffit, 0.0);
    for k in 0..8 {
        let p0 = f.oct_corner(k, f.a_in + 0.04, y_soffit);
        let p1 = f.oct_corner(k + 1, f.a_in + 0.04, y_soffit);
        let c_mid0 = f.oct_corner(k, f.r_post * (PI / 8.0).cos(), y_soffit);
        let c_mid1 = f.oct_corner(k + 1, f.r_post * (PI / 8.0).cos(), y_soffit);
        let ceil_col = shade(oak_dark, 0.86 + 0.18 * tree_hash(k as i64, 7, 831));
        // Inner ceiling octagon sector (always closed around central drive shaft).
        oriented_tri(planks, center_ceil, c_mid0, c_mid1, [0.0, -1.0, 0.0], ceil_col);
        // Outer ceiling sector: leave Facet 3 (NE) open as the loft stairwell hatch!
        if k != 3 {
            oriented_quad(planks, c_mid0, c_mid1, p1, p0, [0.0, -1.0, 0.0], ceil_col);
        }
        // Intermediate parallel timber ceiling joist halfway across each sector.
        let m0 = [0.5 * (c_mid0[0] + p0[0]), y_soffit - 0.12, 0.5 * (c_mid0[2] + p0[2])];
        let m1 = [0.5 * (c_mid1[0] + p1[0]), y_soffit - 0.12, 0.5 * (c_mid1[2] + p1[2])];
        if k != 3 {
            hewn_oak.beam(m0, m1, 0.14, 0.18, oak_beam);
        }
    }

    // 5. Hero centerpiece: central vertical wooden main drive shaft + vertical drying checks
    //    + forged-iron binding collars + large spoked wooden crown/spur gearwheel.
    let r_shaft = 0.22;
    hewn_oak.lathe(
        f.cx,
        f.cz,
        &[
            [r_shaft * 1.08, f.floor_y + 0.06],
            [r_shaft, f.floor_y + 0.24],
            [r_shaft * 0.96, f.ceil_y + 0.25],
        ],
        12,
        oak_shaft,
        None,
        None,
    );
    // Vertical seasoning check / longitudinal timber grain ribs on the main oak drive shaft.
    for i in 0..6 {
        let ang = (i as f64 + 0.15) * TAU / 6.0;
        let (sn, cs) = ang.sin_cos();
        let r_c = r_shaft * 0.99;
        hewn_oak.beam(
            f.pt(r_c * sn, f.floor_y + 0.36, r_c * cs),
            f.pt(r_c * sn, f.ceil_y - 0.10, r_c * cs),
            0.016,
            0.018,
            if i % 2 == 0 { oak_check } else { oak_dark },
        );
    }
    // Bolted forged-iron floor socket base plate & 4 forged-iron binding collars on the shaft.
    iron.lathe(
        f.cx,
        f.cz,
        &[
            [0.34, f.floor_y + 0.005],
            [0.34, f.floor_y + 0.08],
            [0.25, f.floor_y + 0.12],
            [0.25, f.floor_y + 0.34],
            [0.22, f.floor_y + 0.36],
        ],
        12,
        iron_col,
        None,
        None,
    );
    for h_band in [0.88, 1.82, 2.74, 3.74] {
        let yb = f.floor_y + h_band;
        iron.lathe(
            f.cx,
            f.cz,
            &[
                [r_shaft, yb - 0.065],
                [r_shaft + 0.026, yb - 0.055],
                [r_shaft + 0.026, yb + 0.055],
                [r_shaft, yb + 0.065],
            ],
            12,
            iron_col,
            None,
            None,
        );
        // Protruding iron clamp ears / bolt lugs on opposite sides of each band.
        for side in [-1.0, 1.0] {
            iron.beam(
                f.pt(side * r_shaft, yb, -0.04),
                f.pt(side * (r_shaft + 0.075), yb, -0.04),
                0.048,
                0.068,
                iron_col,
            );
        }
    }
    // Ceiling iron journal bearing flange around shaft.
    iron.lathe(
        f.cx,
        f.cz,
        &[
            [r_shaft, f.ceil_y - 0.08],
            [0.44, f.ceil_y - 0.08],
            [0.44, f.ceil_y - 0.01],
            [r_shaft, f.ceil_y - 0.01],
        ],
        12,
        iron_col,
        None,
        None,
    );

    // Large horizontal spoked wooden crown/spur gearwheel at y = floor_y + 3.18 m.
    let y_gear = f.floor_y + 3.18;
    let rim_h = 0.19;
    let r_rim_out = f.r_gear;
    let r_rim_in = r_rim_out - 0.21;
    let rim_segs = 24usize;
    for i in 0..rim_segs {
        let a0 = TAU * i as f64 / rim_segs as f64;
        let a1 = TAU * (i + 1) as f64 / rim_segs as f64;
        let ring_pt = |r: f64, ang: f64, y: f64| f.pt(r * ang.sin(), y, r * ang.cos());
        let y0 = y_gear - rim_h * 0.5;
        let y1 = y_gear + rim_h * 0.5;
        let rim_col = shade(oak_gear, 0.90 + 0.16 * tree_hash(i as i64, 9, 841));
        let b = [
            ring_pt(r_rim_in, a0, y0),
            ring_pt(r_rim_out, a0, y0),
            ring_pt(r_rim_out, a1, y0),
            ring_pt(r_rim_in, a1, y0),
        ];
        let t = [
            ring_pt(r_rim_in, a0, y1),
            ring_pt(r_rim_out, a0, y1),
            ring_pt(r_rim_out, a1, y1),
            ring_pt(r_rim_in, a1, y1),
        ];
        hewn_oak.hexahedron(b, t, rim_col, ALL);
    }
    // 8 radial oak spokes + diagonal knee braces connecting central shaft hub to gear rim.
    for i in 0..8 {
        let ang = (i as f64 + 0.25) * FRAC_PI_4;
        let (sn, cs) = ang.sin_cos();
        hewn_oak.beam(
            f.pt(0.20 * sn, y_gear, 0.20 * cs),
            f.pt((r_rim_in + 0.04) * sn, y_gear, (r_rim_in + 0.04) * cs),
            0.11,
            0.13,
            oak_beam,
        );
        hewn_oak.beam(
            f.pt(0.22 * sn, y_gear - 0.34, 0.22 * cs),
            f.pt((r_rim_in - 0.02) * sn, y_gear - 0.05, (r_rim_in - 0.02) * cs),
            0.078,
            0.088,
            oak_dark,
        );
    }
    // 48 finely spaced hardwood spur gear cogs around the outer perimeter + 36 crown pegs.
    let cogs = 48usize;
    for i in 0..cogs {
        let ang = TAU * i as f64 / cogs as f64;
        let (sn, cs) = ang.sin_cos();
        hewn_oak.beam(
            f.pt((r_rim_out - 0.02) * sn, y_gear, (r_rim_out - 0.02) * cs),
            f.pt((r_rim_out + 0.078) * sn, y_gear, (r_rim_out + 0.078) * cs),
            0.046,
            0.13,
            oak_cog,
        );
    }
    let pegs = 36usize;
    let r_peg = (r_rim_in + r_rim_out) * 0.5;
    for i in 0..pegs {
        let ang = TAU * i as f64 / pegs as f64;
        let (sn, cs) = ang.sin_cos();
        hewn_oak.beam(
            f.pt(r_peg * sn, y_gear + rim_h * 0.45, r_peg * cs),
            f.pt(r_peg * sn, y_gear + rim_h * 0.45 + 0.10, r_peg * cs),
            0.044,
            0.044,
            oak_cog,
        );
    }

    // 6. Corner wooden staircase climbing along Facet 2 (East) & Facet 3 (NE) to upper loft.
    let s_w = 0.88;
    let d_stair = f.a_in - 0.50;
    let y_landing = f.floor_y + (f.ceil_y - f.floor_y) * 0.44;
    let f1_start = f.facet_pt(2, -1.25, d_stair, f.floor_y);
    let f1_end = f.facet_pt(2, 1.05, d_stair, y_landing);
    let n2 = f.facet_out_normal(2);
    let build_flight = |hewn_oak: &mut MeshArrays,
                        a: V3,
                        b: V3,
                        out_n: V3,
                        steps: usize,
                        half_w: f64| {
        for side in [-1.0_f64, 1.0] {
            let off = [out_n[0] * side * half_w, 0.0, out_n[2] * side * half_w];
            let p0 = [a[0] + off[0], a[1] + 0.06, a[2] + off[2]];
            let p1 = [b[0] + off[0], b[1] + 0.06, b[2] + off[2]];
            hewn_oak.beam(p0, p1, 0.075, 0.24, oak_dark);
        }
        for i in 1..=steps {
            let t = i as f64 / (steps + 1) as f64;
            let cx = a[0] + (b[0] - a[0]) * t;
            let cy = a[1] + (b[1] - a[1]) * t;
            let cz = a[2] + (b[2] - a[2]) * t;
            let p0 = [cx - out_n[0] * half_w, cy, cz - out_n[2] * half_w];
            let p1 = [cx + out_n[0] * half_w, cy, cz + out_n[2] * half_w];
            hewn_oak.beam(
                p0,
                p1,
                0.26,
                0.055,
                shade(oak_plank, 0.90 + 0.14 * tree_hash(i as i64, steps as i64, 851)),
            );
        }
        let in_off = [-out_n[0] * (half_w + 0.04), 0.0, -out_n[2] * (half_w + 0.04)];
        let bot_base = [a[0] + in_off[0], a[1], a[2] + in_off[2]];
        let bot_top = [a[0] + in_off[0], a[1] + 0.96, a[2] + in_off[2]];
        let top_base = [b[0] + in_off[0], b[1], b[2] + in_off[2]];
        let top_top = [b[0] + in_off[0], b[1] + 0.96, b[2] + in_off[2]];
        hewn_oak.beam(bot_base, bot_top, 0.10, 0.10, oak_dark);
        hewn_oak.beam(top_base, top_top, 0.10, 0.10, oak_dark);
        hewn_oak.beam(bot_top, top_top, 0.075, 0.085, oak_beam);
        hewn_oak.beam(
            [bot_base[0], bot_base[1] + 0.50, bot_base[2]],
            [top_base[0], top_base[1] + 0.50, top_base[2]],
            0.05,
            0.055,
            oak_dark,
        );
    };
    build_flight(hewn_oak, f1_start, f1_end, n2, 7, s_w * 0.5);

    let f2_start = f.facet_pt(3, -1.15, d_stair, y_landing);
    let f2_end = f.facet_pt(3, 1.35, d_stair, f.ceil_y);
    let n3 = f.facet_out_normal(3);
    let land_c = [
        0.5 * (f1_end[0] + f2_start[0]),
        y_landing,
        0.5 * (f1_end[2] + f2_start[2]),
    ];
    hewn_oak.beam(
        [land_c[0] - n2[0] * 0.44, f.floor_y, land_c[2] - n2[2] * 0.44],
        [land_c[0] - n2[0] * 0.44, y_landing, land_c[2] - n2[2] * 0.44],
        0.13,
        0.13,
        oak_dark,
    );
    hewn_oak.beam(
        [f1_end[0], y_landing - 0.04, f1_end[2]],
        [f2_start[0], y_landing - 0.04, f2_start[2]],
        0.92,
        0.10,
        oak_beam,
    );
    build_flight(hewn_oak, f2_start, f2_end, n3, 8, s_w * 0.5);
}

fn windmill_structures(
    spec: WindmillSpec,
    ring: &[[f64; 2]],
    ground: &dyn Fn(f64, f64) -> f64,
) -> Vec<Structure> {
    let f = WindmillFrame::new(spec, ring, ground);
    let mut masonry = MeshArrays::new(&format!("{}:masonry", spec.name));
    let mut plaster = MeshArrays::new(&format!("{}:plaster", spec.name));
    let mut brick = MeshArrays::new(&format!("{}:brick", spec.name));
    let mut planks = MeshArrays::new(&format!("{}:planks", spec.name));
    let mut hewn_oak = MeshArrays::new(&format!("{}:hewn-oak", spec.name));
    let mut shingle = MeshArrays::new(&format!("{}:shingle", spec.name));
    let mut iron = MeshArrays::new(&format!("{}:iron", spec.name));
    let mut glazing = MeshArrays::new(&format!("{}:glazing", spec.name));

    let y_base_top = (f.center_y + f.h_total * 0.21).max(f.ceil_y + 0.30);
    let y_gallery = (f.center_y + f.h_total * 0.245).max(y_base_top + 0.55);

    // 1. Ground-floor octagonal masonry walls with real open arched entrance doorway
    //    and 6 arched mullioned windows letting daylight flood the ground chamber.
    for k in 0..8 {
        let opening = match k {
            0 => Some(WallOpening {
                half_w: 0.94,
                y_sill: f.floor_y,
                y_spring: f.floor_y + 2.34,
                arch_h: 0.78,
                is_door: true,
            }),
            // Facet 3 (NE) holds the upper flight of the corner wooden staircase.
            3 => None,
            _ => Some(WallOpening {
                half_w: 0.58,
                y_sill: f.floor_y + 0.88,
                y_spring: f.floor_y + 2.34,
                arch_h: 0.56,
                is_door: false,
            }),
        };
        build_wall_facet(
            &f,
            k,
            f.min_g - 0.85,
            y_base_top,
            opening,
            &mut masonry,
            &mut plaster,
            &mut planks,
            &mut hewn_oak,
            &mut iron,
            &mut glazing,
        );
    }

    // 2. Walkable ground-floor interior: brick hearth, timber plank floor, oak posts,
    //    heavy timber ceiling joists, central drive shaft + iron bands + spoked crown
    //    gearwheel, and corner timber staircase to the upper loft.
    build_windmill_interior_furnishings(
        &f,
        &mut masonry,
        &mut brick,
        &mut planks,
        &mut hewn_oak,
        &mut iron,
    );

    // 3. Authentic exterior upper silhouette: stone shoulder taper, cantilevered wooden
    //    gallery deck with railings, tapered shingle octagonal tower, curved domed cap,
    //    and 4 sweeping west-facing lattice sails (`cast: true`).
    let stone_col = srgb_hex(0xa29988);
    let shingle_col = srgb_hex(if spec.murphy { 0x7a786c } else { 0x8d7258 });
    let roof_col = srgb_hex(if spec.murphy { 0x6a6456 } else { 0x6c6e66 });
    let gallery_col = srgb_hex(0x6e4f34);
    let sail_timber = srgb_hex(if spec.murphy { 0x6c685c } else { 0x7c5a3e });
    let sail_trim = srgb_hex(0xd6ccb6);

    // Align the upper octagonal shoulder & tower corners with our 8 ground-floor masonry walls.
    let oct_ring = |radius: f64| -> Vec<[f64; 2]> {
        let a = radius * (PI / 8.0).cos();
        (0..8)
            .map(|k| {
                let p = f.oct_corner(k, a, 0.0);
                [p[0], p[2]]
            })
            .collect()
    };
    let r_shoulder = f.r_out * 0.78;
    masonry.loft(
        &oct_ring(f.r_out),
        y_base_top,
        &oct_ring(r_shoulder),
        y_gallery,
        stone_col,
        false,
    );
    shingle.loft(
        &oct_ring(r_shoulder),
        y_gallery,
        &oct_ring(f.r_out * 0.64),
        f.center_y + f.h_total * 0.54,
        shingle_col,
        false,
    );
    shingle.loft(
        &oct_ring(f.r_out * 0.64),
        f.center_y + f.h_total * 0.54,
        &oct_ring(f.r_out * 0.50),
        f.center_y + f.h_total * 0.83,
        shingle_col,
        false,
    );
    shingle.lathe(
        f.cx,
        f.cz,
        &[
            [f.r_out * 0.56, f.center_y + f.h_total * 0.81],
            [f.r_out * 0.54, f.center_y + f.h_total * 0.86],
            [f.r_out * 0.45, f.center_y + f.h_total * 0.91],
            [f.r_out * 0.28, f.center_y + f.h_total * 0.97],
            [0.0, f.center_y + f.h_total],
        ],
        16,
        roof_col,
        None,
        None,
    );
    // Cantilevered wooden gallery stage deck + knee brackets + perimeter timber railing.
    let r_deck = f.r_out * 1.12;
    hewn_oak.lathe(
        f.cx,
        f.cz,
        &[
            [r_shoulder, y_gallery - 0.16],
            [r_deck, y_gallery - 0.16],
            [r_deck, y_gallery + 0.18],
            [r_shoulder, y_gallery + 0.18],
        ],
        16,
        gallery_col,
        None,
        None,
    );
    for k in 0..16 {
        let a0 = TAU * k as f64 / 16.0;
        let a1 = TAU * (k + 1) as f64 / 16.0;
        let rail_pt = |r: f64, ang: f64, y: f64| [f.cx + r * ang.cos(), y, f.cz - r * ang.sin()];
        hewn_oak.beam(
            rail_pt(r_deck - 0.08, a0, y_gallery + 0.18),
            rail_pt(r_deck - 0.08, a0, y_gallery + 1.18),
            0.09,
            0.09,
            gallery_col,
        );
        hewn_oak.beam(
            rail_pt(r_deck - 0.08, a0, y_gallery + 1.14),
            rail_pt(r_deck - 0.08, a1, y_gallery + 1.14),
            0.08,
            0.08,
            gallery_col,
        );
        hewn_oak.beam(
            rail_pt(r_deck - 0.08, a0, y_gallery + 0.68),
            rail_pt(r_deck - 0.08, a1, y_gallery + 0.68),
            0.06,
            0.06,
            gallery_col,
        );
        if k % 2 == 0 {
            hewn_oak.beam(
                rail_pt(f.r_out * 0.92, a0, y_gallery - 1.05),
                rail_pt(r_deck - 0.12, a0, y_gallery - 0.14),
                0.12,
                0.14,
                gallery_col,
            );
        }
    }

    // Four west-facing historic lattice sails (authentic prevailing Ocean Beach wind).
    let hub = [f.cx - f.r_out * 0.68, f.center_y + f.h_total * 0.88, f.cz];
    let tip = spec.span_ft * FOOT_M * 0.5;
    for i in 0..4 {
        let angle = (i as f64 + 0.43) * FRAC_PI_2;
        let (s, c) = angle.sin_cos();
        let point = |rad: f64, w: f64| {
            [
                hub[0] - rad * 0.06,
                hub[1] + c * rad - s * w,
                hub[2] + s * rad + c * w,
            ]
        };
        hewn_oak.beam(hub, point(tip, 0.0), 0.29, 0.31, sail_timber);
        hewn_oak.beam(point(tip * 0.21, 0.0), point(tip * 0.22, 1.05), 0.09, 0.11, sail_trim);
        hewn_oak.beam(point(tip * 0.22, 1.05), point(tip * 0.98, 0.65), 0.10, 0.12, sail_trim);
        for slat in 0..14 {
            let t = slat as f64 / 13.0;
            let radius = tip * (0.23 + 0.74 * t);
            hewn_oak.beam(
                point(radius, 0.0),
                point(radius, 1.05 - 0.40 * t),
                0.06,
                0.08,
                sail_trim,
            );
        }
    }

    vec![
        kit_structure(masonry, "limestone-ashlar*0.8", 0.84, 0.0),
        kit_structure(plaster, "scanned-painted-plaster", 0.86, 0.0),
        kit_structure(brick, "brick-running-bond*0.5", 0.84, 0.0),
        kit_structure(planks, "wood-siding*1.6", 0.78, 0.0),
        kit_structure(hewn_oak, "wood-siding*2.8", 0.80, 0.0),
        kit_structure(shingle, "cedar-shingle", 0.84, 0.0),
        Structure {
            name: iron.name.clone(),
            cast: true,
            footway: false,
            kit: None,
            material: plain_material(0.42, 0.78, "painted-metal"),
            mesh: iron.freeze(),
        },
        glass_structure(glazing, 0.18),
    ]
}

fn build_windmill_collision(
    spec: WindmillSpec,
    ring: &[[f64; 2]],
    ground: &dyn Fn(f64, f64) -> f64,
) -> WindmillInteriorCollision {
    let f = WindmillFrame::new(spec, ring, ground);
    let mut walk = Vec::new();
    let mut barrier = Vec::new();

    // 1. Walkable octagonal interior chamber floor (brick hearth + timber floor planks).
    let center = f.pt(0.0, f.floor_y, 0.0);
    for k in 0..8 {
        let p0 = f.oct_corner(k, f.a_in + 0.18, f.floor_y);
        let p1 = f.oct_corner(k + 1, f.a_in + 0.18, f.floor_y);
        // Upward-wound triangle covering full chamber radius.
        let n = cross(sub(p1, center), sub(p0, center));
        if n[1] >= 0.0 {
            walk.push([center, p1, p0]);
        } else {
            walk.push([center, p0, p1]);
        }
    }

    // 2. Walkable threshold slab + continuous-incline approach ramp across the stone steps
    //    so a standing capsule walks smoothly up from bare park ground straight inside.
    let door_hw = 1.15;
    let v_in = f.a_in - 0.12;
    let v_land = f.a_out + 0.68;
    let rise_total = (f.floor_y - f.door_ground).max(0.08);
    let n_steps = ((rise_total / 0.16).ceil() as usize).clamp(1, 4);
    let v_foot = v_land + n_steps as f64 * 0.34 + 0.35;
    push_walk_quad(
        &mut walk,
        f.pt(-door_hw, f.floor_y, v_in),
        f.pt(door_hw, f.floor_y, v_in),
        f.pt(door_hw, f.floor_y, v_land),
        f.pt(-door_hw, f.floor_y, v_land),
    );
    push_walk_quad(
        &mut walk,
        f.pt(-door_hw, f.floor_y, v_land),
        f.pt(door_hw, f.floor_y, v_land),
        f.pt(door_hw, f.door_ground - 0.03, v_foot),
        f.pt(-door_hw, f.door_ground - 0.03, v_foot),
    );

    // 3. Solid octagonal perimeter walls (with Facet 0 entrance doorway WIDE OPEN!).
    let y_lo = f.min_g - 0.6;
    let y_hi = f.ceil_y + 2.0;
    let door_open_hw = 0.90;
    let door_head_y = f.floor_y + 2.34;
    for k in 0..8 {
        if k == 0 {
            // Left and right doorway piers + lintel above 2.34 m.
            for (s0, s1) in [(-f.hw_out, -door_open_hw), (door_open_hw, f.hw_out)] {
                let b = [
                    f.facet_pt(0, s0, f.a_in, y_lo),
                    f.facet_pt(0, s1, f.a_in, y_lo),
                    f.facet_pt(0, s1, f.a_out, y_lo),
                    f.facet_pt(0, s0, f.a_out, y_lo),
                ];
                let t = [
                    f.facet_pt(0, s0, f.a_in, y_hi),
                    f.facet_pt(0, s1, f.a_in, y_hi),
                    f.facet_pt(0, s1, f.a_out, y_hi),
                    f.facet_pt(0, s0, f.a_out, y_hi),
                ];
                push_barrier_box(&mut barrier, &[b[0], b[1], b[2], b[3], t[0], t[1], t[2], t[3]]);
            }
            // Doorway header above 2.34 m.
            let b = [
                f.facet_pt(0, -door_open_hw, f.a_in, door_head_y),
                f.facet_pt(0, door_open_hw, f.a_in, door_head_y),
                f.facet_pt(0, door_open_hw, f.a_out, door_head_y),
                f.facet_pt(0, -door_open_hw, f.a_out, door_head_y),
            ];
            let t = [
                f.facet_pt(0, -door_open_hw, f.a_in, y_hi),
                f.facet_pt(0, door_open_hw, f.a_in, y_hi),
                f.facet_pt(0, door_open_hw, f.a_out, y_hi),
                f.facet_pt(0, -door_open_hw, f.a_out, y_hi),
            ];
            push_barrier_box(&mut barrier, &[b[0], b[1], b[2], b[3], t[0], t[1], t[2], t[3]]);
        } else {
            // Solid inner & outer wall faces sealing all 7 non-doorway facets (windows are glazed).
            push_barrier_quad(
                &mut barrier,
                f.facet_pt(k, -f.hw_in, f.a_in, y_lo),
                f.facet_pt(k, f.hw_in, f.a_in, y_lo),
                f.facet_pt(k, f.hw_in, f.a_in, y_hi),
                f.facet_pt(k, -f.hw_in, f.a_in, y_hi),
            );
            push_barrier_quad(
                &mut barrier,
                f.facet_pt(k, -f.hw_out, f.a_out, y_lo),
                f.facet_pt(k, f.hw_out, f.a_out, y_lo),
                f.facet_pt(k, f.hw_out, f.a_out, y_hi),
                f.facet_pt(k, -f.hw_out, f.a_out, y_hi),
            );
        }
    }

    // 4. Central vertical drive shaft solid collider (r = 0.28 m) so the player walks around it.
    let s_r = 0.28;
    let sb = [
        f.pt(-s_r, f.floor_y, -s_r),
        f.pt(s_r, f.floor_y, -s_r),
        f.pt(s_r, f.floor_y, s_r),
        f.pt(-s_r, f.floor_y, s_r),
    ];
    let st = [
        f.pt(-s_r, f.ceil_y, -s_r),
        f.pt(s_r, f.ceil_y, -s_r),
        f.pt(s_r, f.ceil_y, s_r),
        f.pt(-s_r, f.ceil_y, s_r),
    ];
    push_barrier_box(&mut barrier, &[sb[0], sb[1], sb[2], sb[3], st[0], st[1], st[2], st[3]]);

    // 5. Eight vertical oak structural post colliders (0.24 m square, leaving >1.55 m gaps!).
    let p_h = 0.13;
    for k in 0..8 {
        let [pu, pv] = f.post_uv(k);
        let pb = [
            f.pt(pu - p_h, f.floor_y, pv - p_h),
            f.pt(pu + p_h, f.floor_y, pv - p_h),
            f.pt(pu + p_h, f.floor_y, pv + p_h),
            f.pt(pu - p_h, f.floor_y, pv + p_h),
        ];
        let pt = [
            f.pt(pu - p_h, f.ceil_y, pv - p_h),
            f.pt(pu + p_h, f.ceil_y, pv - p_h),
            f.pt(pu + p_h, f.ceil_y, pv + p_h),
            f.pt(pu - p_h, f.ceil_y, pv + p_h),
        ];
        push_barrier_box(&mut barrier, &[pb[0], pb[1], pb[2], pb[3], pt[0], pt[1], pt[2], pt[3]]);
    }

    // 6. Ceiling slab lid sealing the chamber top.
    let c_ceil = f.pt(0.0, f.ceil_y, 0.0);
    for k in 0..8 {
        barrier.push([
            c_ceil,
            f.oct_corner(k, f.a_out, f.ceil_y),
            f.oct_corner(k + 1, f.a_out, f.ceil_y),
        ]);
    }

    WindmillInteriorCollision {
        name: spec.name,
        record_id: spec.record_id,
        walk,
        barrier,
        floor_y: f.floor_y,
        entry_outside: f.pt(0.0, f.door_ground, v_foot + 0.60),
        entry_threshold: f.pt(0.0, f.floor_y, f.a_out - 0.20),
        chamber_south: f.pt(0.0, f.floor_y, 1.45),
        chamber_west: f.pt(-1.45, f.floor_y, 0.0),
        chamber_north: f.pt(0.0, f.floor_y, -1.45),
    }
}

fn conservatory(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> (MeshArrays, MeshArrays) {
    let [x, z] = crate::geometry::ring_centroid(ring);
    let y = ground(x, z);
    let (dx, dz) = ring
        .iter()
        .zip(ring.iter().cycle().skip(1))
        .map(|(a, b)| (b[0] - a[0], b[1] - a[1]))
        .max_by(|a, b| a.0.hypot(a.1).total_cmp(&b.0.hypot(b.1)))
        .unwrap();
    let direction = if dx > 0.0 { 1.0 } else { -1.0 } / dx.hypot(dz);
    let axis = [dx * direction, dz * direction];
    let point = |u: f64, h: f64, v: f64| -> V3 {
        [
            x + u * axis[0] - v * axis[1],
            y + h,
            z + u * axis[1] + v * axis[0],
        ]
    };
    let mut frame = MeshArrays::new("conservatory-of-flowers:painted-wood");
    let mut glass = MeshArrays::new("conservatory-of-flowers:glazing");
    let white = srgb_hex(0xe5e4d8);
    let green = srgb_hex(0xa8b4a8);
    let top = 67.0 * FOOT_M; // San Francisco Planning case 2014.0690A.
    let [rx, rz] = [10.8, 7.0];
    // Octagonal rotunda. The lower roofs are joined into the rotunda by the
    // two rectangular ranges and larger terminal pavilions.
    let outline = [
        [-0.65, -1.0],
        [0.65, -1.0],
        [1.0, -0.58],
        [1.0, 0.58],
        [0.65, 1.0],
        [-0.65, 1.0],
        [-1.0, 0.58],
        [-1.0, -0.58],
    ];
    let sections = [
        [1.0, 0.75],
        [1.0, 8.3],
        [0.87, 11.0],
        [0.63, 14.2],
        [0.32, 17.0],
        [0.14, 18.5],
        [0.08, top - 0.85],
    ];
    for span in sections.windows(2) {
        let [a, b] = [span[0], span[1]];
        for i in 0..8 {
            let at = |k: usize, s: [f64; 2]| {
                point(outline[k][0] * rx * s[0], s[1], outline[k][1] * rz * s[0])
            };
            let (p, q, r, s) = (at(i, a), at((i + 1) % 8, a), at((i + 1) % 8, b), at(i, b));
            glass.quad(p, q, r, s, green);
            frame.beam(p, s, 0.13, 0.15, white);
            frame.beam(q, p, 0.14, 0.16, white);
            for k in 1..4 {
                let mix =
                    |a: V3, b: V3| std::array::from_fn(|i| a[i] + (b[i] - a[i]) * k as f64 / 4.0);
                frame.beam(mix(p, q), mix(s, r), 0.065, 0.075, white);
            }
        }
    }
    frame.beam(
        point(0.0, top - 1.1, 0.0),
        point(0.0, top, 0.0),
        0.22,
        0.22,
        white,
    );
    for sign in [-1.0, 1.0] {
        for (a, b, v, peak) in [(9.5, 27.0, 4.9, 8.5), (27.0, 125.0 * FOOT_M, 6.4, 10.4)] {
            let stations = 14;
            let section = [
                [-v, 0.64],
                [-v, 4.0],
                [-v * 0.75, 6.2],
                [0.0, peak],
                [v * 0.75, 6.2],
                [v, 4.0],
                [v, 0.64],
            ];
            for i in 0..stations {
                let u0 = sign * (a + (b - a) * i as f64 / stations as f64);
                let u1 = sign * (a + (b - a) * (i + 1) as f64 / stations as f64);
                for p in section.windows(2) {
                    let (p0, p1) = (point(u0, p[0][1], p[0][0]), point(u0, p[1][1], p[1][0]));
                    let (q0, q1) = (point(u1, p[0][1], p[0][0]), point(u1, p[1][1], p[1][0]));
                    glass.quad(p0, q0, q1, p1, green);
                    frame.beam(p0, p1, 0.09, 0.10, white);
                    frame.beam(p0, q0, 0.065, 0.08, white);
                    if i + 1 == stations {
                        glass.tri(point(u1, 2.0, 0.0), q0, q1, green);
                        frame.beam(q0, q1, 0.09, 0.1, white);
                    }
                }
            }
        }
    }
    frame.prism(ring, y - 0.35, y + 0.64, white, false, NO_BOTTOM.bottom);
    (frame, glass)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_ring(cx: f64, cz: f64, r: f64) -> Vec<[f64; 2]> {
        (0..8)
            .map(|k| {
                let a = (k as f64 + 0.5) * FRAC_PI_4;
                [cx + r * a.sin(), cz + r * a.cos()]
            })
            .collect()
    }

    #[test]
    fn dutch_and_murphy_windmills_have_open_doorways_and_walkable_ground_chambers() {
        for spec in [DUTCH_SPEC, MURPHY_SPEC] {
            let ring = sample_ring(-7920.0, 836.0, 5.0);
            // Sloped terrain across the footprint (~0.36 m rise) to verify floor stays clear.
            let ground = |x: f64, z: f64| 7.7 + (z - 836.0) * 0.03 + (x + 7920.0) * 0.015;
            let parts = windmill_structures(spec, &ring, &ground);
            assert_eq!(parts.len(), 8, "{}: expected 8 material batches", spec.name);
            for part in &parts {
                assert!(!part.mesh.is_empty(), "empty windmill batch {}", part.name);
                if part.name.ends_with(":glazing") {
                    assert!(!part.cast, "glazing must not block sunbeams into the chamber");
                    assert_eq!(part.material.draw.as_deref(), Some("glass-pane"));
                } else {
                    assert!(part.cast, "opaque windmill batch {} must cast shadows", part.name);
                }
            }

            let frame = WindmillFrame::new(spec, &ring, &ground);
            assert!(
                frame.floor_y > ground(frame.cx, frame.cz) + 0.20,
                "{}: floor must clear sloped terrain everywhere",
                spec.name
            );
            let col = build_windmill_collision(spec, &ring, &ground);
            assert!(col.walk.len() >= 12);
            assert!(col.barrier.len() >= 100);

            // Verify every walkable triangle faces upward.
            for tri in &col.walk {
                let n = cross(sub(tri[1], tri[0]), sub(tri[2], tri[0]));
                assert!(n[1] > 0.0, "{}: downward-facing walkable triangle", spec.name);
            }

            // Verify zero barrier triangles cross the open doorway corridor (width +/-0.75 m,
            // height floor_y + 0.1..floor_y + 2.1) so a standing capsule walks straight inside.
            for tri in &col.barrier {
                let tri_local: [[f64; 3]; 3] = tri.map(|p| {
                    let dx = p[0] - frame.cx;
                    let dz = p[2] - frame.cz;
                    [
                        dx * frame.right[0] + dz * frame.right[1],
                        p[1] - frame.floor_y,
                        dx * frame.fwd[0] + dz * frame.fwd[1],
                    ]
                });
                let min_u = tri_local.iter().map(|p| p[0]).fold(f64::INFINITY, f64::min);
                let max_u = tri_local.iter().map(|p| p[0]).fold(f64::NEG_INFINITY, f64::max);
                let min_y = tri_local.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
                let max_y = tri_local.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max);
                let min_v = tri_local.iter().map(|p| p[2]).fold(f64::INFINITY, f64::min);
                let max_v = tri_local.iter().map(|p| p[2]).fold(f64::NEG_INFINITY, f64::max);
                let blocks_door = max_u > -0.75
                    && min_u < 0.75
                    && max_y > 0.05
                    && min_y < 2.20
                    && max_v > frame.a_in - 0.10
                    && min_v < frame.a_out + 0.10;
                assert!(
                    !blocks_door,
                    "{}: barrier triangle intrudes into doorway opening: {tri_local:?}",
                    spec.name
                );
            }

            let cam = frame.showcase_camera();
            assert!(
                (1.50..=1.75).contains(&(cam.eye[1] - frame.floor_y)),
                "{}: camera should sit at standing eye height inside chamber (got {:.2} m)",
                spec.name,
                cam.eye[1] - frame.floor_y
            );
        }
    }
}
