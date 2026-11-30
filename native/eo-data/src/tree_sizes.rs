//! The DataSF street trees' trunk sizes (`sf-tree-sizes.json.gz`) and the USDA
//! Forest Service Urban Tree Database allometry that sizes a tree from its
//! trunk (`sf-tree-allometry.json`), both written by
//! `scripts/world-data/build-sf-tree-sizes.py` (sources, digests and licences
//! in their NOTICE files).
//!
//! Positions are the city data's local metres (the sf-city.json frame: x east,
//! z south) before the ground-plan scale. `TreeSizes::size` gives a tree's
//! crown diameter and height (metres) from its recorded DBH with the equations
//! of the database record its species is matched to (McPherson, van Doorn and
//! Peper 2016, PSW-GTR-253): the DBH held to that species' measured range, the
//! prediction to the equation's application range. A tree with no DBH, or a
//! palm, has no size here (the caller keeps what it had).
//!
//! Two corrections apply only when asked (`SizeOptions`, `TreeSizes::sizer`):
//! `overrides` (eo-app `--allometry-fix`), the file's cited `overrides`, which
//! size a few list species with another record and hold them to their published
//! mature size; and `young` (`--young-trees`), which sizes a tree whose DBH is
//! the list's placeholder from its planting date, its block's measured trees of
//! the same species, or a young prior (`SizeSource`), by the file's `young` rule.
//! With neither, `Sizer::size` is `TreeSizes::size`.

use anyhow::{Context, Result, bail, ensure};
use serde::Deserialize;
use std::collections::HashMap;

/// One DBH equation (`TS6_Growth_coefficients.csv`; forms in `TS4_Growth_eqn_forms.csv`).
#[derive(Clone, Debug, Deserialize)]
pub struct Equation {
    pub eq: String,
    #[serde(default)]
    pub a: f64,
    #[serde(default)]
    pub b: f64,
    #[serde(default)]
    pub c: f64,
    #[serde(default)]
    pub d: f64,
    #[serde(default)]
    pub e: f64,
    /// The equation's application range (the predicted value's).
    pub min: Option<f64>,
    pub max: Option<f64>,
}

impl Equation {
    /// The prediction at `x` (DBH, cm; or age, years), held to `[min, max]`.
    pub fn eval(&self, x: f64) -> f64 {
        let (a, b, c, d, e) = (self.a, self.b, self.c, self.d, self.e);
        let ll = |x: f64| (x + 1.0).ln().ln();
        // the log forms' bias correction: mse (the `c` column) / 2, weighted.
        let w = |k: &str| match k {
            "1" => 1.0,
            "2" => x.sqrt(),
            "3" => x,
            _ => x * x,
        };
        let v = match self.eq.as_str() {
            "lin" => a + b * x,
            "quad" => a + b * x + c * x * x,
            "cub" => a + b * x + c * x * x + d * x * x * x,
            "quart" => a + b * x + c * x * x + d * x * x * x + e * x * x * x * x,
            q if q.starts_with("loglogw") => (a + b * ll(x) + w(&q[7..]) * c / 2.0).exp(),
            q if q.starts_with("expow") => (a + b * x + w(&q[5..]) * c / 2.0).exp(),
            _ => f64::NAN,
        };
        let lo = self.min.unwrap_or(f64::NEG_INFINITY);
        let hi = self.max.unwrap_or(f64::INFINITY);
        if v.is_finite() { v.clamp(lo, hi) } else { v }
    }
}

/// One database record: the crown diameter and tree height equations of a species in a region.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeciesAllometry {
    /// "<region>/<scientific name>", e.g. "NoCalC/Ulmus parvifolia".
    pub key: String,
    pub crown: Equation,
    pub height: Equation,
    pub age_dbh: Option<Equation>,
    /// The species' measured DBH range (cm).
    pub dbh_cm: [Option<f64>; 2],
}

impl SpeciesAllometry {
    /// (crown diameter, height), metres, at `dbh_cm` held to the measured range.
    pub fn size(&self, dbh_cm: f64) -> (f64, f64) {
        let x = dbh_cm.clamp(self.dbh_cm[0].unwrap_or(0.0), self.dbh_cm[1].unwrap_or(f64::INFINITY));
        (self.crown.eval(x), self.height.eval(x))
    }
}

/// (`--allometry-fix`) A cited correction to a list species' match (`sf-tree-allometry.json`
/// `overrides`, written from `build-sf-tree-sizes.py`'s `OVERRIDES`): the record it is sized
/// with instead, and the published mature size it is held to.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Override {
    /// The scientific name it corrects ("Tristaniopsis laurina").
    pub species: String,
    /// The list species (`TreeSizes::species`, whole names) it applies to.
    pub applies: Vec<String>,
    pub record: SpeciesAllometry,
    pub height_max_m: Option<f64>,
    pub crown_max_m: Option<f64>,
    /// [lo, hi] on crown / height (`hold_form`); None or a null bound: no hold.
    #[serde(default)]
    pub crown_per_height: Option<[Option<f64>; 2]>,
}

impl Override {
    /// (crown diameter, height), metres, at `dbh_cm`: the record's, held to the maxima, then to the form.
    pub fn size(&self, dbh_cm: f64) -> (f64, f64) {
        let (c, h) = self.record.size(dbh_cm);
        let c = self.crown_max_m.map_or(c, |m| c.min(m));
        let h = self.height_max_m.map_or(h, |m| h.min(m));
        let [lo, hi] = self.crown_per_height.unwrap_or([None, None]);
        hold_form(c, h, lo, hi)
    }
}

/// A crown and height held to a form, crown / height in [`lo`, `hi`]: a crown wider than `hi` x
/// the height is cut to that; one narrower than `lo` x the height cuts the height to crown / `lo`.
/// The dimension out of form shrinks; nothing grows. A missing or non-positive bound holds nothing.
pub fn hold_form(crown: f64, height: f64, lo: Option<f64>, hi: Option<f64>) -> (f64, f64) {
    let (mut c, mut h) = (crown, height);
    if let Some(hi) = hi.filter(|v| *v > 0.0) {
        if c > hi * h {
            c = hi * h;
        }
    }
    if let Some(lo) = lo.filter(|v| *v > 0.0) {
        if c < lo * h {
            h = c / lo;
        }
    }
    (c, h)
}

/// (`--young-trees`) The placeholder rule (`sf-tree-allometry.json` `young`, written from
/// `build-sf-tree-sizes.py`'s `YOUNG`, sources there).
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Young {
    /// The list's placeholder DBH (inches): a record reading exactly this is not a measurement.
    pub placeholder_dbh_in: f64,
    /// The DBH at planting (cm): the trunk of San Francisco's planting stock (a 24-inch box).
    pub planted_dbh_cm: f64,
    /// The years the database's young trees (`by_age`) take to reach `planted_dbh_cm`: a young
    /// tree's age-DBH equation is read at its years since planting plus these.
    pub nursery_years: f64,
    /// A placeholder planted this many years before the list's date or more takes its block's median.
    pub neighbour_after_years: f64,
    /// The block: the same species' measured trees within this distance (city metres), at least `neighbour_min`.
    pub neighbour_m: f64,
    pub neighbour_min: usize,
    /// A placeholder with no planting date: an age drawn evenly in [0, `prior_years`) by tree id.
    pub prior_years: f64,
    /// The database's measured young trees by years since planting: quartiles of DBH, height, crown.
    pub by_age: Vec<YoungAge>,
}

/// One year of the database's measured young trees (`TS3_Raw_tree_data.csv`, every region).
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YoungAge {
    pub age: f64,
    pub n: usize,
    /// [lower quartile, median, upper quartile].
    pub dbh_cm: [f64; 3],
    pub height_m: [f64; 3],
    pub crown_m: [f64; 3],
}

impl Young {
    /// (crown diameter, height), metres: the measured young trees' upper quartile `years` after
    /// planting (linear between years), the most a young tree is drawn; None past the table.
    pub fn hold(&self, years: f64) -> Option<(f64, f64)> {
        let a = &self.by_age;
        let (first, last) = (a.first()?, a.last()?);
        if years > last.age {
            return None;
        }
        if years <= first.age {
            return Some((first.crown_m[2], first.height_m[2]));
        }
        let k = a.windows(2).position(|w| years <= w[1].age)?;
        let (p, q) = (&a[k], &a[k + 1]);
        let f = (years - p.age) / (q.age - p.age);
        Some((p.crown_m[2] + f * (q.crown_m[2] - p.crown_m[2]), p.height_m[2] + f * (q.height_m[2] - p.height_m[2])))
    }
}

#[derive(Deserialize)]
struct AllometryFile {
    equations: Vec<SpeciesAllometry>,
    broadleaf: Vec<usize>,
    #[serde(default)]
    overrides: Vec<Override>,
    #[serde(default)]
    young: Option<Young>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SizesFile {
    #[serde(default)]
    meta: serde_json::Value,
    species: Vec<String>,
    species_allometry: Vec<i32>,
    species_match: Vec<String>,
    plots: Vec<String>,
    sites: Vec<String>,
    treeid: Vec<i64>,
    x: Vec<i32>,
    z: Vec<i32>,
    sp: Vec<u32>,
    dbh: Vec<i32>,
    plot: Vec<i32>,
    site: Vec<i32>,
    planted: Vec<u32>,
}

/// One list record.
#[derive(Clone, Copy, Debug)]
pub struct TreeRow {
    pub treeid: i64,
    /// City data metres (x east, z south), before the ground-plan scale.
    pub x: f64,
    pub z: f64,
    /// Index into `TreeSizes::species`.
    pub species: u32,
    /// Trunk diameter at breast height, inches, as recorded.
    pub dbh_in: Option<f64>,
    pub plot: Option<u32>,
    pub site: Option<u32>,
    /// Planting date as yyyymmdd.
    pub planted: Option<u32>,
}

/// How a list species is sized.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sizing {
    /// A database record (index into `TreeSizes::allometry`).
    Record(usize),
    /// The median over the region's broadleaf records.
    BroadleafMedian,
    /// Not sized (a palm, a record with no name).
    None,
}

pub struct TreeSizes {
    pub species: Vec<String>,
    /// Per species: how it was matched ("species/NoCalC", "genus/SoCalC", "family-myrtaceae", ...).
    pub species_match: Vec<String>,
    pub sizing: Vec<Sizing>,
    pub plots: Vec<String>,
    pub sites: Vec<String>,
    pub trees: Vec<TreeRow>,
    pub allometry: Vec<SpeciesAllometry>,
    broadleaf: Vec<usize>,
    cells: HashMap<(i32, i32), Vec<u32>>,
    /// (`--allometry-fix`) the cited overrides, and per list species the one that applies.
    pub overrides: Vec<Override>,
    species_override: Vec<Option<usize>>,
    /// (`--young-trees`) the placeholder rule, where the file has one.
    pub young: Option<Young>,
    /// The list's date (yyyymmdd): its latest `data_as_of`, the date young trees are aged to.
    pub as_of: Option<u32>,
}

/// Where a tree's sizing DBH came from (`Sizer::dbh`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum SizeSource {
    /// The recorded DBH (every tree without `--young-trees`, and every measured one with it).
    Dbh,
    /// (`--young-trees`) a placeholder sized from its planting date by its record's `ageDbh`.
    Planted,
    /// (`--young-trees`) a placeholder with no date: an age drawn by its tree id.
    YoungPrior,
    /// (`--young-trees`) a placeholder planted long ago: its block's median for its species.
    Neighbour,
    /// No DBH.
    None,
}

/// The corrections a `Sizer` applies; the default applies none.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SizeOptions {
    /// (`--allometry-fix`) the file's cited `overrides`.
    pub overrides: bool,
    /// (`--young-trees`) placeholder DBHs sized by the file's `young` rule.
    pub young: bool,
}

/// The spatial index's cell (metres).
const CELL_M: f64 = 2.0;

impl TreeSizes {
    pub fn load(paths: &crate::DataPaths) -> Result<Self> {
        let raw = crate::read_maybe_gzip(&paths.sf("sf-tree-sizes.json.gz"))?;
        let s: SizesFile = serde_json::from_slice(&raw).context("sf-tree-sizes.json.gz")?;
        let a: AllometryFile = serde_json::from_slice(&std::fs::read(paths.sf("sf-tree-allometry.json")).context("sf-tree-allometry.json")?).context("sf-tree-allometry.json")?;
        Self::from_parts(s, a)
    }

    fn from_parts(s: SizesFile, a: AllometryFile) -> Result<Self> {
        let n = s.treeid.len();
        ensure!(
            [s.x.len(), s.z.len(), s.sp.len(), s.dbh.len(), s.plot.len(), s.site.len(), s.planted.len()].iter().all(|&l| l == n),
            "sf-tree-sizes: columns of unequal length"
        );
        ensure!(s.species_allometry.len() == s.species.len() && s.species_match.len() == s.species.len(), "sf-tree-sizes: species columns");
        let sizing = s
            .species_allometry
            .iter()
            .map(|&e| match e {
                -2 => Ok(Sizing::BroadleafMedian),
                -1 => Ok(Sizing::None),
                i if (i as usize) < a.equations.len() => Ok(Sizing::Record(i as usize)),
                i => bail!("sf-tree-sizes: equation {i} of {}", a.equations.len()),
            })
            .collect::<Result<Vec<_>>>()?;
        ensure!(a.broadleaf.iter().all(|&i| i < a.equations.len()) && !a.broadleaf.is_empty(), "sf-tree-allometry: broadleaf list");
        let mut trees = Vec::with_capacity(n);
        let mut cells: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        for i in 0..n {
            ensure!((s.sp[i] as usize) < s.species.len(), "sf-tree-sizes: species index");
            let t = TreeRow {
                treeid: s.treeid[i],
                x: s.x[i] as f64 / 10.0,
                z: s.z[i] as f64 / 10.0,
                species: s.sp[i],
                dbh_in: (s.dbh[i] > 0).then(|| s.dbh[i] as f64 / 10.0),
                plot: (s.plot[i] >= 0).then_some(s.plot[i] as u32),
                site: (s.site[i] >= 0).then_some(s.site[i] as u32),
                planted: (s.planted[i] > 0).then_some(s.planted[i]),
            };
            cells.entry(((t.x / CELL_M).floor() as i32, (t.z / CELL_M).floor() as i32)).or_default().push(i as u32);
            trees.push(t);
        }
        let mut species_override = vec![None; s.species.len()];
        for (k, o) in a.overrides.iter().enumerate() {
            for name in &o.applies {
                let i = s.species.iter().position(|x| x == name).with_context(|| format!("sf-tree-allometry: override {} names list species {name:?}, not in the list", o.species))?;
                ensure!(species_override[i].is_none(), "sf-tree-allometry: two overrides for {name:?}");
                species_override[i] = Some(k);
            }
        }
        let as_of = s.meta.pointer("/source/dataAsOf").and_then(|v| v.as_array()).and_then(|v| v.iter().filter_map(|d| d.as_str()).filter_map(yyyymmdd).max());
        Ok(Self {
            species: s.species,
            species_match: s.species_match,
            sizing,
            plots: s.plots,
            sites: s.sites,
            trees,
            allometry: a.equations,
            broadleaf: a.broadleaf,
            cells,
            overrides: a.overrides,
            species_override,
            young: a.young,
            as_of,
        })
    }

    /// The list record nearest (x, z) (city data metres) within `r` (at most `CELL_M`).
    pub fn nearest(&self, x: f64, z: f64, r: f64) -> Option<usize> {
        let r = r.min(CELL_M);
        let (cx, cz) = ((x / CELL_M).floor() as i32, (z / CELL_M).floor() as i32);
        let mut best: Option<(f64, usize)> = None;
        for gx in cx - 1..=cx + 1 {
            for gz in cz - 1..=cz + 1 {
                for &i in self.cells.get(&(gx, gz)).map(|v| v.as_slice()).unwrap_or(&[]) {
                    let t = &self.trees[i as usize];
                    let d = (t.x - x).hypot(t.z - z);
                    if d <= r && best.is_none_or(|b| d < b.0 || (d == b.0 && (i as usize) < b.1)) {
                        best = Some((d, i as usize));
                    }
                }
            }
        }
        best.map(|b| b.1)
    }

    /// (crown diameter, height), metres, of a species at `dbh_in` inches; None where the species is not sized.
    pub fn species_size(&self, species: u32, dbh_in: f64) -> Option<(f64, f64)> {
        let cm = dbh_in * 2.54;
        match self.sizing.get(species as usize)? {
            Sizing::Record(i) => Some(self.allometry[*i].size(cm)),
            Sizing::BroadleafMedian => {
                let mut c: Vec<f64> = vec![];
                let mut h: Vec<f64> = vec![];
                for &i in &self.broadleaf {
                    let (a, b) = self.allometry[i].size(cm);
                    c.push(a);
                    h.push(b);
                }
                Some((median(&mut c), median(&mut h)))
            }
            Sizing::None => None,
        }
    }

    /// (crown diameter, height), metres, of list record `i` from its recorded DBH; None with
    /// no DBH or where its species is not sized.
    pub fn size(&self, i: usize) -> Option<(f64, f64)> {
        let t = self.trees.get(i)?;
        self.species_size(t.species, t.dbh_in?).filter(|(c, h)| c.is_finite() && h.is_finite() && *c > 0.0 && *h > 0.0)
    }

    /// The genus of list record `i` (the first word of its scientific name), or "".
    pub fn genus(&self, i: usize) -> &str {
        self.trees.get(i).and_then(|t| self.species.get(t.species as usize)).and_then(|s| s.split_whitespace().next()).unwrap_or("")
    }

    /// (`--allometry-fix`) The override that applies to list species `species`, if any.
    pub fn override_of(&self, species: u32) -> Option<&Override> {
        self.species_override.get(species as usize).copied().flatten().map(|k| &self.overrides[k])
    }

    /// `species_size`, with the species' override where `overrides` and it has one.
    pub fn species_size_with(&self, species: u32, dbh_in: f64, overrides: bool) -> Option<(f64, f64)> {
        match self.override_of(species).filter(|_| overrides) {
            Some(o) => Some(o.size(dbh_in * 2.54)),
            None => self.species_size(species, dbh_in),
        }
    }

    /// The DBH (cm) list species `species` reaches `years` after planting by its record's
    /// age-DBH equation (`ageDbh`; the override's record where `overrides`; the median of the
    /// region's broadleaf records for the broadleaf median); None where it has none.
    pub fn age_dbh_cm(&self, species: u32, years: f64, overrides: bool) -> Option<f64> {
        let of = |a: &SpeciesAllometry| a.age_dbh.as_ref().map(|e| e.eval(years.max(0.0))).filter(|v| v.is_finite() && *v > 0.0);
        if let Some(o) = self.override_of(species).filter(|_| overrides) {
            return of(&o.record);
        }
        match self.sizing.get(species as usize)? {
            Sizing::Record(i) => of(&self.allometry[*i]),
            Sizing::BroadleafMedian => {
                let mut v: Vec<f64> = self.broadleaf.iter().filter_map(|&i| of(&self.allometry[i])).collect();
                (!v.is_empty()).then(|| median(&mut v))
            }
            Sizing::None => None,
        }
    }

    /// The sizer for `opts` (with `young`, every placeholder's DBH worked out once, here).
    pub fn sizer(&self, opts: SizeOptions) -> Sizer<'_> {
        let young = match (opts.young, self.young.as_ref()) {
            (true, Some(y)) => young_dbh(self, y, opts.overrides),
            _ => vec![],
        };
        Sizer { t: self, opts, young }
    }
}

/// Sizes the list's trees with the corrections `opts` asks for (`TreeSizes::sizer`).
pub struct Sizer<'a> {
    t: &'a TreeSizes,
    pub opts: SizeOptions,
    /// (`young`) per list record: the DBH it is sized from (inches), where it came from, and
    /// for a young tree its years since planting (drawn for a `YoungPrior`).
    young: Vec<(Option<f64>, SizeSource, Option<f32>)>,
}

impl Sizer<'_> {
    /// The DBH (inches) list record `i` is sized from and where it came from.
    pub fn dbh(&self, i: usize) -> (Option<f64>, SizeSource) {
        if let Some(&(d, s, _)) = self.young.get(i) {
            return (d, s);
        }
        match self.t.trees.get(i).and_then(|r| r.dbh_in) {
            Some(d) => (Some(d), SizeSource::Dbh),
            None => (None, SizeSource::None),
        }
    }

    /// (crown diameter, height), metres, of list record `i`, and where its DBH came from; with
    /// the default options exactly `TreeSizes::size`.
    pub fn size(&self, i: usize) -> (Option<(f64, f64)>, SizeSource) {
        let (dbh, source) = self.dbh(i);
        let Some(t) = self.t.trees.get(i) else { return (None, SizeSource::None) };
        let mut s = dbh.and_then(|d| self.t.species_size_with(t.species, d, self.opts.overrides)).filter(|(c, h)| c.is_finite() && h.is_finite() && *c > 0.0 && *h > 0.0);
        // a young tree: no larger than the database's young trees grow in its years since planting.
        if let (Some((c, h)), Some(age), Some(y)) = (s, self.age(i), self.t.young.as_ref()) {
            if let Some((hc, hh)) = y.hold(age) {
                s = Some((c.min(hc), h.min(hh)));
            }
        }
        (s, source)
    }

    /// (`young`) The years since planting list record `i` is sized at, where it is sized as a
    /// young tree (`Planted`, `YoungPrior`).
    pub fn age(&self, i: usize) -> Option<f64> {
        self.young.get(i).and_then(|y| y.2).map(|a| a as f64)
    }

    /// Whether list record `i`'s species is sized by a cited override here.
    pub fn overridden(&self, i: usize) -> bool {
        self.opts.overrides && self.t.trees.get(i).is_some_and(|r| self.t.override_of(r.species).is_some())
    }
}

/// Days since 1970-01-01 of a yyyymmdd date (proleptic Gregorian).
fn days(ymd: u32) -> i64 {
    let (y, m, d) = ((ymd / 10000) as i64, ((ymd / 100) % 100) as i64, (ymd % 100) as i64);
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/// "2026-11-26" (or "2026-11-26T...") as yyyymmdd.
fn yyyymmdd(s: &str) -> Option<u32> {
    let d = s.get(..10)?;
    let (y, m, dd) = (d.get(..4)?.parse::<u32>().ok()?, d.get(5..7)?.parse::<u32>().ok()?, d.get(8..10)?.parse::<u32>().ok()?);
    ((1..=12).contains(&m) && (1..=31).contains(&dd)).then_some(y * 10000 + m * 100 + dd)
}

/// Years from `from` to `to` (yyyymmdd), 0 when `from` is later.
pub fn years_between(from: u32, to: u32) -> f64 {
    ((days(to) - days(from)) as f64 / 365.2425).max(0.0)
}

/// A tree id's draw in [0, 1): splitmix64.
fn unit_of(id: i64) -> f64 {
    let mut z = (id as u64).wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^= z >> 31;
    (z >> 11) as f64 / (1u64 << 53) as f64
}

/// (`--young-trees`) Every list record's sizing DBH by the `young` rule, where it came from, and
/// a young tree's years since planting.
fn young_dbh(t: &TreeSizes, y: &Young, overrides: bool) -> Vec<(Option<f64>, SizeSource, Option<f32>)> {
    let placeholder = |d: Option<f64>| d.is_some_and(|d| (d - y.placeholder_dbh_in).abs() < 1e-9);
    // the measured trees of each species, by block cell.
    let cell = y.neighbour_m.max(1.0);
    let mut measured: HashMap<(u32, i32, i32), Vec<(f64, f64, f64)>> = HashMap::new();
    for r in &t.trees {
        if let Some(d) = r.dbh_in.filter(|_| !placeholder(r.dbh_in)) {
            measured.entry((r.species, (r.x / cell).floor() as i32, (r.z / cell).floor() as i32)).or_default().push((r.x, r.z, d));
        }
    }
    let block_median = |r: &TreeRow| -> Option<f64> {
        let (cx, cz) = ((r.x / cell).floor() as i32, (r.z / cell).floor() as i32);
        let mut v = vec![];
        for gx in cx - 1..=cx + 1 {
            for gz in cz - 1..=cz + 1 {
                for &(x, z, d) in measured.get(&(r.species, gx, gz)).map(|v| v.as_slice()).unwrap_or(&[]) {
                    if (x - r.x).hypot(z - r.z) <= y.neighbour_m {
                        v.push(d);
                    }
                }
            }
        }
        (v.len() >= y.neighbour_min.max(1)).then(|| median(&mut v))
    };
    // a young tree's DBH: its species' age-DBH equation at its years since planting plus the nursery's.
    let from_age = |r: &TreeRow, years: f64, source: SizeSource| t.age_dbh_cm(r.species, years + y.nursery_years, overrides).map(|cm| (Some(cm / 2.54), source, Some(years as f32)));
    t.trees
        .iter()
        .map(|r| {
            if !placeholder(r.dbh_in) {
                return match r.dbh_in {
                    Some(d) => (Some(d), SizeSource::Dbh, None),
                    None => (None, SizeSource::None, None),
                };
            }
            let aged = match (r.planted, t.as_of) {
                (Some(p), Some(date)) => {
                    let age = years_between(p, date);
                    if age >= y.neighbour_after_years {
                        if let Some(d) = block_median(r) {
                            return (Some(d), SizeSource::Neighbour, None);
                        }
                    }
                    from_age(r, age, SizeSource::Planted)
                }
                _ => from_age(r, unit_of(r.treeid) * y.prior_years, SizeSource::YoungPrior),
            };
            // no age-DBH equation (or no list date): the record as it reads.
            aged.unwrap_or((r.dbh_in, SizeSource::Dbh, None))
        })
        .collect()
}

fn median(v: &mut [f64]) -> f64 {
    v.sort_by(|a, b| a.total_cmp(b));
    let n = v.len();
    if n == 0 {
        return f64::NAN;
    }
    if n % 2 == 1 { v[n / 2] } else { 0.5 * (v[n / 2 - 1] + v[n / 2]) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eq(eq: &str, a: f64, b: f64, c: f64, d: f64) -> Equation {
        Equation { eq: eq.into(), a, b, c, d, e: 0.0, min: None, max: None }
    }

    #[test]
    fn equation_forms_match_the_database_definitions() {
        // TS6, NoCalC Ulmus parvifolia: crown dia loglogw1 (a -0.37252, b 2.26842, mse 0.02963);
        // tree ht quad (2.51638, 0.40448, -0.0036). At 10 cm, by hand from TS4's forms:
        let crown = eq("loglogw1", -0.37252, 2.26842, 0.02963, 0.0);
        let want = (-0.37252f64 + 2.26842 * (11.0f64).ln().ln() + 0.02963 / 2.0).exp();
        assert!((crown.eval(10.0) - want).abs() < 1e-12 && (want - 5.08).abs() < 0.01, "{}", crown.eval(10.0));
        let height = eq("quad", 2.51638, 0.40448, -0.0036, 0.0);
        assert!((height.eval(10.0) - 6.20118).abs() < 1e-9);
        // the weighted log forms add sqrt(x), x, x^2 times mse / 2.
        let w2 = eq("loglogw2", 0.1, 1.0, 0.04, 0.0);
        assert!((w2.eval(16.0) - (0.1 + (17.0f64).ln().ln() + 4.0 * 0.02).exp()).abs() < 1e-12);
        let e3 = eq("expow3", 0.5, 0.02, 0.01, 0.0);
        assert!((e3.eval(20.0) - (0.5f64 + 0.4 + 20.0 * 0.005).exp()).abs() < 1e-12);
        let cub = eq("cub", 1.0, 0.5, -0.01, 0.0001);
        assert!((cub.eval(10.0) - (1.0 + 5.0 - 1.0 + 0.1)).abs() < 1e-12);
        // held to the application range.
        let held = Equation { min: Some(2.0), max: Some(4.0), ..eq("lin", 0.0, 1.0, 0.0, 0.0) };
        assert_eq!((held.eval(1.0), held.eval(3.0), held.eval(9.0)), (2.0, 3.0, 4.0));
    }

    #[test]
    fn nearest_finds_within_radius_only() {
        let s = SizesFile {
            meta: serde_json::Value::Null,
            species: vec!["Ulmus parvifolia :: Chinese Elm".into()],
            species_allometry: vec![0],
            species_match: vec!["species/NoCalC".into()],
            plots: vec![],
            sites: vec![],
            treeid: vec![1, 2],
            x: vec![100, 130],
            z: vec![-50, -50],
            sp: vec![0, 0],
            dbh: vec![40, -1],
            plot: vec![-1, -1],
            site: vec![-1, -1],
            planted: vec![20070507, 0],
        };
        let rec = SpeciesAllometry { key: "NoCalC/Ulmus parvifolia".into(), crown: eq("lin", 1.0, 0.1, 0.0, 0.0), height: eq("lin", 2.0, 0.2, 0.0, 0.0), age_dbh: None, dbh_cm: [Some(2.5), Some(62.0)] };
        let t = TreeSizes::from_parts(s, AllometryFile { equations: vec![rec], broadleaf: vec![0], overrides: vec![], young: None }).unwrap();
        assert_eq!(t.nearest(10.05, -5.0, 1.0), Some(0));
        assert_eq!(t.nearest(11.6, -5.0, 1.0), None);
        assert_eq!(t.nearest(12.9, -5.0, 1.0), Some(1));
        let (c, h) = t.size(0).unwrap();
        assert!((c - (1.0 + 0.1 * 4.0 * 2.54)).abs() < 1e-9 && (h - (2.0 + 0.2 * 4.0 * 2.54)).abs() < 1e-9);
        assert!(t.size(1).is_none(), "no DBH: no size");
        assert_eq!(t.trees[0].planted, Some(20070507));
        assert_eq!(t.genus(0), "Ulmus");
    }

    #[test]
    fn placeholders_take_their_block_their_age_or_a_young_prior() {
        // species 0: three measured trees (10, 12, 20 in) round (0, 0); placeholders (3.0 in):
        // planted 2010 among them, planted 2010 2 km away, planted 2024, no date; one measured, one with no DBH.
        let s = SizesFile {
            meta: serde_json::json!({"source": {"dataAsOf": ["2026-10-02", "2026-11-26"]}}),
            species: vec!["Ulmus parvifolia :: Chinese Elm".into()],
            species_allometry: vec![0],
            species_match: vec!["species/NoCalC".into()],
            plots: vec![],
            sites: vec![],
            treeid: vec![1, 2, 3, 4, 5, 6, 7, 8, 9],
            x: vec![0, 300, -300, 100, 20_000, 0, 0, 50_000, 0],
            z: vec![0, 0, 0, 100, 0, 200, 300, 400, 500],
            sp: vec![0; 9],
            dbh: vec![100, 120, 200, 30, 30, 30, 30, 80, -1],
            plot: vec![-1; 9],
            site: vec![-1; 9],
            planted: vec![0, 0, 0, 20100301, 20100301, 20240601, 0, 20240601, 0],
        };
        let age = Equation { min: Some(2.84), max: Some(48.8), ..eq("lin", 2.84, 1.0, 0.0, 0.0) };
        // a height curve steeper than the young trees grow, so the hold shows.
        let rec = SpeciesAllometry { age_dbh: Some(age), ..SpeciesAllometry { key: "NoCalC/Ulmus parvifolia".into(), crown: eq("lin", 1.0, 0.1, 0.0, 0.0), height: eq("lin", 4.0, 0.5, 0.0, 0.0), age_dbh: None, dbh_cm: [Some(2.5), Some(62.0)] } };
        let young = Young {
            placeholder_dbh_in: 3.0,
            planted_dbh_cm: 4.29,
            nursery_years: 2.0,
            neighbour_after_years: 8.0,
            neighbour_m: 100.0,
            neighbour_min: 3,
            prior_years: 8.0,
            by_age: (0..=12).map(|a| YoungAge { age: a as f64, n: 100, dbh_cm: [0.0; 3], height_m: [0.0, 0.0, 3.0 + 0.5 * a as f64], crown_m: [0.0, 0.0, 1.0 + 0.4 * a as f64] }).collect(),
        };
        let t = TreeSizes::from_parts(s, AllometryFile { equations: vec![rec], broadleaf: vec![0], overrides: vec![], young: Some(young) }).unwrap();
        assert_eq!(t.as_of, Some(20261126));
        let z = t.sizer(SizeOptions { overrides: false, young: true });
        // planted 16.7 years ago among the three measured: their median.
        assert_eq!(z.dbh(3), (Some(12.0), SizeSource::Neighbour));
        // planted as long ago with nobody of its species near: its age (16.7 + 2 years) by the equation.
        let (d, src) = z.dbh(4);
        let a = years_between(20100301, 20261126);
        assert_eq!(src, SizeSource::Planted);
        assert!((d.unwrap() - (2.84 + a + 2.0) / 2.54).abs() < 1e-9, "{d:?}");
        // planted 2.5 years ago: its age, and no larger than the young trees' upper quartile at 2.5 years.
        let (d, src) = z.dbh(5);
        let a = years_between(20240601, 20261126);
        assert_eq!(src, SizeSource::Planted);
        assert!((d.unwrap() - (2.84 + a + 2.0) / 2.54).abs() < 1e-9);
        let (c, h) = z.size(5).0.unwrap();
        let cm = d.unwrap() * 2.54;
        assert!(4.0 + 0.5 * cm > 3.0 + 0.5 * a, "the curve is above the hold");
        assert!((h - (3.0 + 0.5 * a)).abs() < 1e-5 && (c - (1.0 + 0.4 * a).min(1.0 + 0.1 * cm)).abs() < 1e-5, "{c} {h}");
        // no date: a young prior from its id, the same every time, within the prior years.
        let (d, src) = z.dbh(6);
        assert_eq!((src, z.dbh(6)), (SizeSource::YoungPrior, (d, src)));
        let years = z.age(6).unwrap();
        assert!((0.0..8.0).contains(&years) && (d.unwrap() * 2.54 - (2.84 + years + 2.0)).abs() < 1e-4);
        // measured, and no DBH: as recorded.
        assert_eq!(z.dbh(7), (Some(8.0), SizeSource::Dbh));
        assert_eq!(z.dbh(8), (None, SizeSource::None));
        // without the switch every placeholder reads 3.0 in.
        let off = t.sizer(SizeOptions::default());
        assert!((3..7).all(|i| off.dbh(i) == (Some(3.0), SizeSource::Dbh)));
        assert_eq!(off.size(5).0, t.size(5));
    }

    #[test]
    fn hold_form_shrinks_the_dimension_out_of_form() {
        assert_eq!(hold_form(10.0, 5.0, None, Some(1.2)), (6.0, 5.0));
        assert_eq!(hold_form(4.0, 20.0, Some(0.5), None), (4.0, 8.0));
        assert_eq!(hold_form(4.0, 5.0, Some(0.5), Some(1.2)), (4.0, 5.0));
        assert_eq!(hold_form(4.0, 5.0, None, None), (4.0, 5.0));
    }
}
