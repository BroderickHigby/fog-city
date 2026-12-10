//! (V0, structural tools) The attachment check: on a drawn tree mesh, how far each leaf card's
//! stalk point hangs from the nearest drawn wood (Docs/VEGETATION-PLAN.md section 2.2: "every
//! leaf stalk ends on drawn wood within 5 mm at the nearest level"; a signal that can fail a
//! step, never pass one; V3 holds its forms to it).
//!
//! It reads only what is drawn, any `EzMesh` (part 0 wood, 1 leaf; `eztree::EzMesh`):
//!
//! * a card is a connected set of leaf triangles (shared vertex indices; the arbor forms write
//!   each card's own vertices, `form::FormOut::leaf`);
//! * its stalk point is the middle of its lowest edge in texture space: the card's texture runs
//!   up its stem (`cards::CardOptics::card_uv`, y-up; `hull`, "y up its stem"), so the stem
//!   enters at the bottom edge's middle (u halfway between the bottom vertices' least and
//!   greatest u, along that edge);
//! * its gap is the distance from that point to the nearest wood triangle, 0 where the point is
//!   inside the wood (behind the nearest triangle's interpolated vertex normal, which the arbor
//!   wood points out of its tube);
//! * a card that reaches farther from its stalk point than the species' longest leaf blade (the
//!   species table's `leaf.lengthCm`, cited there) is leaves painted on a card: those leaves have
//!   no drawn stalk at all, so a card whose stalk point sits on the wood still does not pass.
//!
//! `check` measures a mesh; `arbor2_census` every grown (`--arbor2`) variant's near level at the
//! play look's cook flags. Today's grown trees fail by design: their near cards are clumps
//! re-hung to within `mesh::REHOME_REACH_M` (0.35 m) of the drawn bark (`mesh::rehome`), so the
//! census reports and does not fail until V3 grows leaves on their own twig nodes.
//!
//! Declared in the crate root (`lib.rs`), not in `arbor/mod.rs`: the arbor cook's key hashes
//! `mod.rs` (`cook::SOURCES`), and a check that only reads forms must not re-key their cache.

use crate::arbor::{CookFlags, Level, TAXA, Taxon, VARIANTS, build_forms_with, species};
use crate::eztree::EzMesh;
use anyhow::{Context, Result};
use std::collections::HashMap;

/// The most a stalk may end from drawn wood (m): the plan's 5 mm (VEGETATION-PLAN.md section 2.2).
pub const MAX_GAP_M: f64 = 0.005;
/// The wood grid's cell (m): the nearest-wood search's step.
const GRID_M: f64 = 0.1;

/// One card's attachment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CardAttach {
    /// The card's stalk point (the mesh's frame, m).
    pub stalk: [f64; 3],
    /// From the stalk point to the nearest drawn wood (m; 0 inside the wood; infinite with no wood).
    pub gap_m: f64,
    /// The card's farthest vertex from its stalk point (m).
    pub reach_m: f64,
    /// Longer than one leaf blade: leaves painted on a card, with no drawn stalk.
    pub painted: bool,
}

/// What `check` found on one mesh.
#[derive(Clone, Debug, Default)]
pub struct Report {
    pub cards: Vec<CardAttach>,
    pub wood_triangles: usize,
}

impl Report {
    /// Cards whose stalk point is more than `max_m` from drawn wood.
    pub fn over(&self, max_m: f64) -> usize {
        self.cards.iter().filter(|c| c.gap_m > max_m).count()
    }
    pub fn painted(&self) -> usize {
        self.cards.iter().filter(|c| c.painted).count()
    }
    pub fn worst_m(&self) -> f64 {
        self.cards.iter().map(|c| c.gap_m).fold(0.0, f64::max)
    }
    /// The gaps sorted (m).
    pub fn gaps(&self) -> Vec<f64> {
        let mut g: Vec<f64> = self.cards.iter().map(|c| c.gap_m).collect();
        g.sort_by(f64::total_cmp);
        g
    }
    /// Every stalk within `MAX_GAP_M` of drawn wood and no leaves painted on a card.
    pub fn passes(&self) -> bool {
        self.over(MAX_GAP_M) == 0 && self.painted() == 0
    }
}

type V3 = [f64; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn len(a: V3) -> f64 {
    dot(a, a).sqrt()
}
fn lerp(a: V3, b: V3, t: f64) -> V3 {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}
fn v3(p: [f32; 3]) -> V3 {
    [p[0] as f64, p[1] as f64, p[2] as f64]
}

/// The point of triangle (a, b, c) nearest `p`, and its barycentric weights (Ericson, Real-Time
/// Collision Detection, 5.1.5).
fn closest_on_triangle(p: V3, a: V3, b: V3, c: V3) -> (V3, [f64; 3]) {
    let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
    let (d1, d2) = (dot(ab, ap), dot(ac, ap));
    if d1 <= 0.0 && d2 <= 0.0 {
        return (a, [1.0, 0.0, 0.0]);
    }
    let bp = sub(p, b);
    let (d3, d4) = (dot(ab, bp), dot(ac, bp));
    if d3 >= 0.0 && d4 <= d3 {
        return (b, [0.0, 1.0, 0.0]);
    }
    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        let v = d1 / (d1 - d3);
        return (lerp(a, b, v), [1.0 - v, v, 0.0]);
    }
    let cp = sub(p, c);
    let (d5, d6) = (dot(ab, cp), dot(ac, cp));
    if d6 >= 0.0 && d5 <= d6 {
        return (c, [0.0, 0.0, 1.0]);
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        let w = d2 / (d2 - d6);
        return (lerp(a, c, w), [1.0 - w, 0.0, w]);
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0 {
        let w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
        return (lerp(b, c, w), [0.0, 1.0 - w, w]);
    }
    let denom = 1.0 / (va + vb + vc);
    let (v, w) = (vb * denom, vc * denom);
    ([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w], [1.0 - v - w, v, w])
}

/// The wood's triangles in a uniform grid.
struct WoodGrid<'a> {
    m: &'a EzMesh,
    tris: Vec<[u32; 3]>,
    cells: HashMap<[i32; 3], Vec<u32>>,
    lo: [i32; 3],
    hi: [i32; 3],
}

impl<'a> WoodGrid<'a> {
    fn new(m: &'a EzMesh) -> Self {
        let tris: Vec<[u32; 3]> = m.indices.chunks_exact(3).filter(|t| m.part[t[0] as usize] == 0).map(|t| [t[0], t[1], t[2]]).collect();
        let cell = |v: f64| (v / GRID_M).floor() as i32;
        let (mut lo, mut hi) = ([i32::MAX; 3], [i32::MIN; 3]);
        let mut cells: HashMap<[i32; 3], Vec<u32>> = HashMap::new();
        for (ti, t) in tris.iter().enumerate() {
            let p = t.map(|i| v3(m.positions[i as usize]));
            let a: [i32; 3] = std::array::from_fn(|k| cell(p[0][k].min(p[1][k]).min(p[2][k])));
            let b: [i32; 3] = std::array::from_fn(|k| cell(p[0][k].max(p[1][k]).max(p[2][k])));
            for k in 0..3 {
                lo[k] = lo[k].min(a[k]);
                hi[k] = hi[k].max(b[k]);
            }
            for x in a[0]..=b[0] {
                for y in a[1]..=b[1] {
                    for z in a[2]..=b[2] {
                        cells.entry([x, y, z]).or_default().push(ti as u32);
                    }
                }
            }
        }
        WoodGrid { m, tris, cells, lo, hi }
    }

    /// The distance from `p` to the nearest wood (0 inside it); infinite with no wood.
    fn gap(&self, p: V3) -> f64 {
        if self.tris.is_empty() {
            return f64::INFINITY;
        }
        let c: [i32; 3] = std::array::from_fn(|k| (p[k] / GRID_M).floor() as i32);
        // shells of cells round p's, until no unsearched cell can hold a nearer triangle
        let reach = (0..3).map(|k| (c[k] - self.lo[k]).abs().max((self.hi[k] - c[k]).abs())).max().unwrap_or(0);
        let mut best: Option<(f64, V3, V3)> = None;
        for r in 0..=reach {
            if let Some((d, _, _)) = best {
                if d <= (r - 1).max(0) as f64 * GRID_M {
                    break;
                }
            }
            for x in c[0] - r..=c[0] + r {
                for y in c[1] - r..=c[1] + r {
                    for z in c[2] - r..=c[2] + r {
                        if (x - c[0]).abs().max((y - c[1]).abs()).max((z - c[2]).abs()) != r {
                            continue;
                        }
                        for &ti in self.cells.get(&[x, y, z]).map(Vec::as_slice).unwrap_or(&[]) {
                            let t = self.tris[ti as usize];
                            let q = t.map(|i| v3(self.m.positions[i as usize]));
                            let (on, w) = closest_on_triangle(p, q[0], q[1], q[2]);
                            let d = len(sub(p, on));
                            if best.is_none_or(|b| d < b.0) {
                                let n = t.map(|i| v3(self.m.normals[i as usize]));
                                let nn = [0, 1, 2].map(|k| n[0][k] * w[0] + n[1][k] * w[1] + n[2][k] * w[2]);
                                best = Some((d, on, nn));
                            }
                        }
                    }
                }
            }
        }
        match best {
            Some((_, on, n)) if dot(sub(p, on), n) < 0.0 => 0.0,
            Some((d, _, _)) => d,
            None => f64::INFINITY,
        }
    }
}

/// A card's stalk point (the middle of its lowest texture edge) and its farthest vertex from it.
fn stalk_of(m: &EzMesh, verts: &[u32]) -> (V3, f64) {
    let v_min = verts.iter().map(|&i| m.uvs[i as usize][1]).fold(f32::INFINITY, f32::min);
    let mut bottom: Vec<(f32, V3)> = verts.iter().filter(|&&i| m.uvs[i as usize][1] <= v_min + 1e-5).map(|&i| (m.uvs[i as usize][0], v3(m.positions[i as usize]))).collect();
    bottom.sort_by(|a, b| a.0.total_cmp(&b.0));
    bottom.dedup_by(|a, b| a.0 == b.0 && a.1 == b.1);
    let (u0, u1) = (bottom[0].0, bottom[bottom.len() - 1].0);
    let stalk = if u1 - u0 <= 1e-7 {
        let n = bottom.len() as f64;
        bottom.iter().fold([0.0; 3], |s, b| [s[0] + b.1[0] / n, s[1] + b.1[1] / n, s[2] + b.1[2] / n])
    } else {
        let um = 0.5 * (u0 + u1);
        let k = bottom.windows(2).position(|w| w[0].0 <= um && um <= w[1].0).unwrap_or(0);
        let (a, b) = (bottom[k], bottom[k + 1]);
        lerp(a.1, b.1, ((um - a.0) / (b.0 - a.0).max(1e-12)) as f64)
    };
    let reach = verts.iter().map(|&i| len(sub(v3(m.positions[i as usize]), stalk))).fold(0.0, f64::max);
    (stalk, reach)
}

/// Every card of `m` (connected leaf triangles) and how far its stalk point hangs from the drawn
/// wood; `leaf_max_m` the species' longest leaf blade (None: no card counted as painted).
pub fn check(m: &EzMesh, leaf_max_m: Option<f64>) -> Report {
    let n = m.positions.len();
    let mut parent: Vec<u32> = (0..n as u32).collect();
    fn find(p: &mut [u32], mut i: u32) -> u32 {
        while p[i as usize] != i {
            p[i as usize] = p[p[i as usize] as usize];
            i = p[i as usize];
        }
        i
    }
    let leaf: Vec<&[u32]> = m.indices.chunks_exact(3).filter(|t| m.part[t[0] as usize] == 1).collect();
    for t in &leaf {
        let r = find(&mut parent, t[0]);
        for &v in &t[1..] {
            let s = find(&mut parent, v);
            parent[s as usize] = r;
        }
    }
    // the cards in the order their first triangle is drawn
    let mut order: Vec<u32> = vec![];
    let mut verts: HashMap<u32, Vec<u32>> = HashMap::new();
    for t in &leaf {
        let r = find(&mut parent, t[0]);
        let e = verts.entry(r).or_insert_with(|| {
            order.push(r);
            vec![]
        });
        for &v in t.iter() {
            if !e.contains(&v) {
                e.push(v);
            }
        }
    }
    let wood = WoodGrid::new(m);
    let cards = order
        .iter()
        .map(|r| {
            let (stalk, reach_m) = stalk_of(m, &verts[r]);
            CardAttach { stalk, gap_m: wood.gap(stalk), reach_m, painted: leaf_max_m.is_some_and(|l| reach_m > l) }
        })
        .collect();
    Report { cards, wood_triangles: wood.tris.len() }
}

/// The species' longest leaf blade (m): the species table's `leaf.lengthCm` upper value for its
/// scientific name (`data/sf-tree-species-v1.json`, cited per row there).
pub fn leaf_max_m(t: Taxon) -> Option<f64> {
    static TABLE: std::sync::OnceLock<Option<serde_json::Value>> = std::sync::OnceLock::new();
    let v = TABLE.get_or_init(|| serde_json::from_str(crate::arbor::species::SPECIES_TABLE_JSON).ok()).as_ref()?;
    let latin = species(t).latin;
    let row = v["rows"].as_array()?.iter().find(|r| r["key"].as_str() == Some(latin))?;
    row["leaf"]["lengthCm"].as_array()?.iter().filter_map(|x| x.as_f64()).fold(None, |m: Option<f64>, x| Some(m.map_or(x, |m| m.max(x)))).map(|cm| cm / 100.0)
}

/// One grown variant's near level, measured.
#[derive(Clone, Debug)]
pub struct VariantAttach {
    pub taxon: Taxon,
    pub variant: usize,
    pub height_m: f64,
    /// The near level's cards' scale over their true size (the crown search's; a scaled card's
    /// base drops half its added height below its stem, `card_geo::card_geo`).
    pub leaf_scale: f64,
    pub leaf_max_m: Option<f64>,
    pub report: Report,
}

/// The cook flags of the play look (`--crown-v2 --crown-bake --trunk-base --leaf-cards2
/// --arbor2`, eo-app play.rs), as the cook acts on them (`CookFlags::effective`).
pub fn play_look_flags() -> CookFlags {
    CookFlags { crown_v2: true, crown_bake: true, trunk_base: true, cards_v2: true, arbor2: true }.effective()
}

/// Every grown (`--arbor2`) variant's near level at the play look's cook flags, measured (on
/// `threads` worker threads), in species then variant order.
pub fn arbor2_census(threads: usize) -> Result<Vec<VariantAttach>> {
    let flags = play_look_flags();
    let jobs: Vec<(Taxon, usize)> = TAXA.iter().flat_map(|&t| (0..VARIANTS).map(move |v| (t, v))).collect();
    let next = std::sync::atomic::AtomicUsize::new(0);
    let out: std::sync::Mutex<Vec<Option<Result<VariantAttach>>>> = std::sync::Mutex::new((0..jobs.len()).map(|_| None).collect());
    std::thread::scope(|s| {
        for _ in 0..threads.max(1) {
            s.spawn(|| {
                loop {
                    let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    let Some(&(t, v)) = jobs.get(i) else { break };
                    let got = build_forms_with(t, v, &flags).with_context(|| format!("{t:?} v{v}")).and_then(|forms| {
                        let near = forms.iter().find(|f| f.level == Level::Near).context("no near level")?;
                        let leaf = leaf_max_m(t);
                        Ok(VariantAttach { taxon: t, variant: v, height_m: near.height_m, leaf_scale: near.leaf_scale, leaf_max_m: leaf, report: check(&near.mesh, leaf) })
                    });
                    out.lock().unwrap()[i] = Some(got);
                }
            });
        }
    });
    out.into_inner().unwrap().into_iter().map(|r| r.expect("every job ran")).collect()
}

/// The census as a table: per variant and per species, cards, painted cards, stalks over 5 mm,
/// gap p50 / p90 / worst (mm), the cards' reach and the near level's leaf scale.
pub fn census_table(rows: &[VariantAttach]) -> String {
    let q = |g: &[f64], p: f64| if g.is_empty() { f64::NAN } else { g[((g.len() - 1) as f64 * p).round() as usize] };
    let mut s = String::from("| species | variant | height m | leaf scale | cards | painted | over 5 mm | gap p50 mm | gap p90 mm | worst mm | reach p50 m | leaf max m |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n");
    let mut line = |name: &str, v: &str, h: String, scale: String, g: &[f64], cards: usize, painted: usize, reach: &[f64], leaf: Option<f64>| {
        let over = g.iter().filter(|x| **x > MAX_GAP_M).count();
        s += &format!(
            "| {name} | {v} | {h} | {scale} | {cards} | {painted} | {over} | {:.1} | {:.1} | {:.1} | {:.2} | {} |\n",
            1e3 * q(g, 0.5),
            1e3 * q(g, 0.9),
            1e3 * g.last().copied().unwrap_or(f64::NAN),
            q(reach, 0.5),
            leaf.map_or("-".into(), |l| format!("{l:.2}"))
        );
    };
    for &t in &TAXA {
        let of: Vec<&VariantAttach> = rows.iter().filter(|r| r.taxon == t).collect();
        let (mut all_g, mut all_r) = (vec![], vec![]);
        for r in &of {
            let g = r.report.gaps();
            let mut reach: Vec<f64> = r.report.cards.iter().map(|c| c.reach_m).collect();
            reach.sort_by(f64::total_cmp);
            line(species(t).key, &format!("v{}", r.variant), format!("{:.1}", r.height_m), format!("{:.2}", r.leaf_scale), &g, r.report.cards.len(), r.report.painted(), &reach, r.leaf_max_m);
            all_g.extend(g);
            all_r.extend(reach);
        }
        all_g.sort_by(f64::total_cmp);
        all_r.sort_by(f64::total_cmp);
        let (cards, painted) = of.iter().fold((0, 0), |a, r| (a.0 + r.report.cards.len(), a.1 + r.report.painted()));
        line(species(t).key, "**all**", "-".into(), "-".into(), &all_g, cards, painted, &all_r, of.first().and_then(|r| r.leaf_max_m));
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A closed wood tube (radius `r`, 16 sides, along y from 0 to 2 m, outward vertex normals),
    /// then each card a flat quad (u across, v up its stem) standing on (x, y, 0), `w` wide and
    /// `h` tall.
    fn tube_with_cards(r: f64, cards: &[(f64, f64, f64, f64)]) -> EzMesh {
        let mut m = EzMesh::default();
        let vert = |m: &mut EzMesh, p: V3, n: V3, uv: [f64; 2], part: u8| {
            m.positions.push(p.map(|v| v as f32));
            m.normals.push(n.map(|v| v as f32));
            m.uvs.push(uv.map(|v| v as f32));
            m.colors.push([1.0; 3]);
            m.part.push(part);
            m.positions.len() as u32 - 1
        };
        let sides = 16;
        for ring in 0..2 {
            for k in 0..=sides {
                let a = std::f64::consts::TAU * k as f64 / sides as f64;
                let (s, c) = a.sin_cos();
                vert(&mut m, [r * c, 2.0 * ring as f64, r * s], [c, 0.0, s], [k as f64 / sides as f64, ring as f64], 0);
            }
        }
        for k in 0..sides as u32 {
            let (a, b) = (k, k + sides as u32 + 1);
            m.indices.extend_from_slice(&[a, b, a + 1, a + 1, b, b + 1]);
        }
        for &(x, y, w, h) in cards {
            let base = m.positions.len() as u32;
            for (p, uv) in [([x - w / 2.0, y, 0.0], [0.0, 0.0]), ([x + w / 2.0, y, 0.0], [1.0, 0.0]), ([x + w / 2.0, y + h, 0.0], [1.0, 1.0]), ([x - w / 2.0, y + h, 0.0], [0.0, 1.0])] {
                vert(&mut m, p, [0.0, 0.0, 1.0], uv, 1);
            }
            m.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
        m
    }

    /// Cards whose stalks stand 0, 3 and 10 mm off the bark of a 5 cm tube measure that (the
    /// tube's 16 flat sides are within 0.2 mm of the circle at those points), one inside the wood
    /// measures 0, and only the 10 mm one is over 5 mm.
    #[test]
    fn stalk_gaps_are_measured_to_the_drawn_bark() {
        let r = 0.05;
        // on the +x side, at a vertex of the 16-gon (angle 0), so the side's flat is not in play
        let cards = [(r, 1.0, 0.04, 0.06), (r + 0.003, 1.0, 0.04, 0.06), (r + 0.010, 1.2, 0.04, 0.06), (0.0, 1.5, 0.04, 0.06)];
        let rep = check(&tube_with_cards(r, &cards), Some(0.18));
        assert_eq!(rep.cards.len(), 4);
        assert_eq!(rep.wood_triangles, 32);
        let g: Vec<f64> = rep.cards.iter().map(|c| c.gap_m).collect();
        assert!(g[0] < 1e-6, "on the bark: {:.4} mm", g[0] * 1e3);
        assert!((g[1] - 0.003).abs() < 2e-4, "3 mm: {:.4} mm", g[1] * 1e3);
        assert!((g[2] - 0.010).abs() < 2e-4, "10 mm: {:.4} mm", g[2] * 1e3);
        assert_eq!(g[3], 0.0, "inside the wood");
        let s = rep.cards[0].stalk;
        assert!(len(sub(s, [r, 1.0, 0.0])) < 1e-6, "the bottom edge's middle: {s:?}");
        assert_eq!((rep.over(MAX_GAP_M), rep.painted()), (1, 0));
        assert!(!rep.passes());
        let ok = check(&tube_with_cards(r, &cards[..2]), Some(0.18));
        assert!(ok.passes());
    }

    /// A card 0.5 m wide whose stalk point sits on the bark has no gap but still reports as leaves
    /// painted on a card (it reaches past the longest leaf); with no leaf size, it is not judged.
    #[test]
    fn a_wide_card_on_the_wood_is_painted_leaves() {
        let rep = check(&tube_with_cards(0.05, &[(0.05, 1.0, 0.5, 0.4)]), Some(0.18));
        let c = rep.cards[0];
        assert!(c.gap_m < 1e-6 && c.painted && c.reach_m > 0.4);
        assert_eq!(rep.painted(), 1);
        assert!(!rep.passes());
        assert!(!check(&tube_with_cards(0.05, &[(0.05, 1.0, 0.5, 0.4)]), None).cards[0].painted);
    }

    /// A card far from any wood measures its true distance (the grid search goes past its first
    /// shells); a mesh with no wood measures infinity.
    #[test]
    fn far_cards_and_no_wood() {
        let rep = check(&tube_with_cards(0.05, &[(1.05, 1.0, 0.04, 0.06)]), None);
        assert!((rep.cards[0].gap_m - 1.0).abs() < 1e-3, "{}", rep.cards[0].gap_m);
        let mut leaves = tube_with_cards(0.05, &[(0.0, 0.0, 0.1, 0.1)]);
        leaves.indices.drain(..32 * 3);
        assert_eq!(check(&leaves, None).cards[0].gap_m, f64::INFINITY);
    }

    #[test]
    fn the_hero_species_have_a_cited_leaf_length() {
        for t in TAXA {
            let l = leaf_max_m(t).unwrap_or_else(|| panic!("{t:?}: no leaf length in the species table"));
            assert!((0.02..0.4).contains(&l), "{t:?}: {l} m");
        }
        assert_eq!(leaf_max_m(Taxon::LondonPlane), Some(0.18));
    }

    /// (`EO_ATTACH_OUT=<dir>` writes the table and a JSON of every variant there.)
    /// The census of every grown variant's near level: it reports and does not fail on the 5 mm
    /// rule until V3 (today's clump cards hang to within `mesh::REHOME_REACH_M` of the bark and
    /// paint their leaves). It fails only when the check cannot measure: a variant with no
    /// cards, no wood, or a gap it could not find.
    #[test]
    fn arbor2_attachment_census_reports() {
        let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
        let rows = arbor2_census(threads).unwrap();
        assert_eq!(rows.len(), TAXA.len() * VARIANTS);
        for r in &rows {
            assert!(!r.report.cards.is_empty() && r.report.wood_triangles > 0, "{:?} v{}", r.taxon, r.variant);
            assert!(r.report.cards.iter().all(|c| c.gap_m.is_finite() && c.reach_m > 0.0), "{:?} v{}", r.taxon, r.variant);
        }
        let table = census_table(&rows);
        eprintln!("{table}");
        let (cards, over, painted) = rows.iter().fold((0, 0, 0), |a, r| (a.0 + r.report.cards.len(), a.1 + r.report.over(MAX_GAP_M), a.2 + r.report.painted()));
        let worst = rows.iter().map(|r| r.report.worst_m()).fold(0.0, f64::max);
        eprintln!("arbor2 near: {cards} cards, {over} stalks over 5 mm, {painted} painted, worst {:.1} mm, {} of {} variants pass", worst * 1e3, rows.iter().filter(|r| r.report.passes()).count(), rows.len());
        if let Some(dir) = std::env::var_os("EO_ATTACH_OUT").filter(|v| !v.is_empty()) {
            let dir = std::path::PathBuf::from(dir);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("arbor2-attachment.md"), &table).unwrap();
            let json: Vec<serde_json::Value> = rows
                .iter()
                .map(|r| {
                    let g = r.report.gaps();
                    serde_json::json!({
                        "species": species(r.taxon).key, "variant": r.variant, "height_m": r.height_m, "leaf_scale": r.leaf_scale, "leaf_max_m": r.leaf_max_m,
                        "cards": r.report.cards.len(), "painted": r.report.painted(), "over_5mm": r.report.over(MAX_GAP_M),
                        "gap_p50_m": g[g.len() / 2], "gap_p90_m": g[(g.len() - 1) * 9 / 10], "gap_max_m": r.report.worst_m(),
                        "wood_triangles": r.report.wood_triangles, "passes": r.report.passes(),
                    })
                })
                .collect();
            std::fs::write(dir.join("arbor2-attachment.json"), serde_json::to_string_pretty(&json).unwrap()).unwrap();
        }
    }

    /// The rule itself: every grown variant's near stalks within 5 mm of drawn wood, no leaves
    /// painted on cards.
    #[test]
    #[ignore = "V3: today's grown trees hang clump cards to within mesh::REHOME_REACH_M (0.35 m) of the bark and paint their leaves on the cards; the 5 mm rule holds from V3 (leaves on their own twig nodes). The census test reports the numbers."]
    fn arbor2_near_stalks_end_on_drawn_wood() {
        let rows = arbor2_census(8).unwrap();
        let fails: Vec<String> = rows
            .iter()
            .filter(|r| !r.report.passes())
            .map(|r| format!("{} v{}: {} of {} stalks over 5 mm (worst {:.0} mm), {} painted", species(r.taxon).key, r.variant, r.report.over(MAX_GAP_M), r.report.cards.len(), r.report.worst_m() * 1e3, r.report.painted()))
            .collect();
        assert!(fails.is_empty(), "{} of {} variants fail:\n{}", fails.len(), rows.len(), fails.join("\n"));
    }
}
