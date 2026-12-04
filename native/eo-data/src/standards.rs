//! California street standards, read from the same cited source the browser
//! game's table is generated from: `scripts/world-data/sources/california-street-standards.json`.
//! There are no street dimensions written as literals in this crate; every
//! width comes from an entry id here (the `caMetric()` rule of CLAUDE.md).

use anyhow::{Context, Result, anyhow};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use crate::{DataPaths, Road};

#[derive(Deserialize)]
struct Entry {
    id: String,
    #[serde(rename = "metricValue", default)]
    metric_value: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct Source {
    entries: Vec<Entry>,
}

#[derive(Clone)]
pub struct CaStandards {
    metric: HashMap<String, serde_json::Value>,
    /// Every id the table lists, verified or not: what a deviation may name.
    known: HashSet<String>,
}

/// Lane of an SF city street with no survey: SF Better Streets' 10 ft
/// (`SF_CITY_LANE_MIN_M` / `SURVEY_TRAVEL_LANE_M` in src/citygen/sf-data.js).
pub const CITY_LANE_ID: &str = "travel-lane-clearance-at-bulbout-auto-sf";
/// HDM 301.1 State route lane, 12 ft.
pub const STATE_LANE_ID: &str = "travel-lane-width-state-highway-min";
/// HDM 301.1 urban conventional State route posted <= 40 mph, 11 ft.
pub const STATE_URBAN_LANE_ID: &str = "travel-lane-width-state-highway-urban-low-speed-min";

impl CaStandards {
    pub fn load(paths: &DataPaths) -> Result<Self> {
        let p = paths.repo_root.join("scripts/world-data/sources/california-street-standards.json");
        let bytes = std::fs::read(&p).with_context(|| format!("reading {}", p.display()))?;
        Self::from_bytes(&bytes)
    }

    /// The same verified table for geometry built from embedded street inputs.
    pub fn bundled() -> Result<Self> {
        Self::from_bytes(include_bytes!("../../../scripts/world-data/sources/california-street-standards.json"))
    }

    fn from_bytes(bytes: &[u8]) -> Result<Self> {
        let src: Source = serde_json::from_slice(bytes)?;
        let known = src.entries.iter().map(|e| e.id.clone()).collect();
        let metric = src
            .entries
            .into_iter()
            .filter_map(|e| e.metric_value.filter(|v| !v.is_null()).map(|v| (e.id, v)))
            .collect();
        Ok(Self { metric, known })
    }

    /// `caMetric(id)` for a scalar entry. Errors when the source has no verified number.
    pub fn metric(&self, id: &str) -> Result<f64> {
        self.metric
            .get(id)
            .and_then(|v| v.as_f64())
            .ok_or_else(|| anyhow!("California street standard \"{id}\" has no verified scalar metric value"))
    }

    /// `caMetric(id, key)` for an entry whose metric is an object: the number under `key`.
    pub fn metric_key(&self, id: &str, key: &str) -> Result<f64> {
        self.metric
            .get(id)
            .and_then(|v| v.get(key))
            .and_then(|v| v.as_f64())
            .ok_or_else(|| anyhow!("California street standard \"{id}\" [{key}] has no verified scalar metric value"))
    }

    /// The metric value of an entry as the table holds it (an object or an
    /// array, for values no scalar accessor reads), or an error when the
    /// table has no verified value for it.
    pub fn metric_value(&self, id: &str) -> Result<&serde_json::Value> {
        self.metric.get(id).ok_or_else(|| anyhow!("California street standard \"{id}\" has no verified metric value"))
    }

    /// `caMetric(id, key)` for a `[lo, hi]` range under `key`.
    pub fn metric_range(&self, id: &str, key: &str) -> Result<[f64; 2]> {
        let v = self
            .metric
            .get(id)
            .and_then(|v| v.get(key))
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("California street standard \"{id}\" [{key}] is not a range"))?;
        match (v.first().and_then(|x| x.as_f64()), v.get(1).and_then(|x| x.as_f64())) {
            (Some(a), Some(b)) => Ok([a, b]),
            _ => Err(anyhow!("California street standard \"{id}\" [{key}] is not a numeric range")),
        }
    }

    /// `caMetric(id, key)` for a table row: the numbers of the array under `key` (one per row).
    pub fn metric_list(&self, id: &str, key: &str) -> Result<Vec<f64>> {
        let v = self
            .metric
            .get(id)
            .and_then(|v| v.get(key))
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("California street standard \"{id}\" [{key}] is not a list"))?;
        v.iter().map(|x| x.as_f64().ok_or_else(|| anyhow!("California street standard \"{id}\" [{key}] has a value that is not a number"))).collect()
    }

    /// `ceilToCm` in sf-data.js: a width drawn to the centimetre, never under its standard.
    pub fn ceil_to_cm(m: f64) -> f64 {
        (m * 100.0 - 1e-6).ceil() / 100.0
    }

    /// Class-model lane width of one way (`classLaneWidthOf` in sf-data.js):
    /// the HDM lane on a State route, else the 10 ft city lane.
    pub fn class_lane_width(&self, road: &Road) -> Result<f64> {
        let state = self.state_route_lane_min(road)?;
        Ok(if state > 0.0 { Self::ceil_to_cm(state) } else { Self::ceil_to_cm(self.metric(CITY_LANE_ID)?) })
    }

    /// `sfStateRouteLaneMin` in sf-data.js.
    pub fn state_route_lane_min(&self, road: &Road) -> Result<f64> {
        let hw = road.highway.trim().to_ascii_lowercase();
        if !is_sf_state_route(&hw, &road.name) {
            return Ok(0.0);
        }
        if hw == "motorway" || hw == "motorway_link" {
            return self.metric(STATE_LANE_ID);
        }
        let posted = if road.maxspeed.is_empty() { 0 } else { parse_speed_limit_kmh(&road.maxspeed) };
        if posted > parse_speed_limit_kmh("40 mph") {
            self.metric(STATE_LANE_ID)
        } else {
            self.metric(STATE_URBAN_LANE_ID)
        }
    }
}

/// `isSfStateRoute` in src/world/streets/california-street-standards.js.
pub fn is_sf_state_route(highway: &str, name: &str) -> bool {
    matches!(highway, "motorway" | "motorway_link" | "trunk" | "trunk_link") || {
        let n = name.trim().to_ascii_lowercase();
        highway == "primary" && (n == "sloat boulevard" || n == "skyline boulevard")
    }
}

/// `parseSpeedLimitKmh` in src/citygen/street-geometry.js.
pub fn parse_speed_limit_kmh(raw: &str) -> i64 {
    let v = raw.trim();
    if v.is_empty() {
        return 0;
    }
    let b = v.as_bytes();
    if b.len() >= 3 && b[0].is_ascii_uppercase() && b[1].is_ascii_uppercase() && b[2] == b':' {
        return 0;
    }
    let num_end = v.find(|c: char| !(c.is_ascii_digit() || c == '.')).unwrap_or(v.len());
    let Ok(speed) = v[..num_end].parse::<f64>() else { return 0 };
    let unit = v[num_end..].trim().to_ascii_lowercase();
    match unit.as_str() {
        "mph" => (speed * 1.609).round() as i64,
        "knots" => (speed * 1.852).round() as i64,
        "" | "km/h" | "kph" => speed.round() as i64,
        _ => 0,
    }
}

/// OSM highway classes this slice draws as carriageway ribbons. Footways,
/// paths, cycleways, pedestrian ways and steps are not drawn.
pub fn is_vehicle_way(highway: &str) -> bool {
    matches!(
        highway,
        "motorway"
            | "trunk"
            | "primary"
            | "secondary"
            | "tertiary"
            | "unclassified"
            | "residential"
            | "service"
            | "living_street"
            | "motorway_link"
            | "trunk_link"
            | "primary_link"
            | "secondary_link"
            | "tertiary_link"
            | "residential_link"
    )
}

// ---------------------------------------------------------------------------
// Game deviations (`CALIFORNIA_STREET_DEVIATIONS` / `caDeviation` in
// src/world/streets/california-street-standards.js, under the rules of
// Docs/CALIFORNIA-STREET-STANDARDS.md): a value that departs from the
// standard and from the survey is used only once the user has approved it in
// chat. An entry names the standard it departs from, the game value, the
// reason and the status; an approved entry also says who approved it and
// when. `deviation()` refuses anything else.
// ---------------------------------------------------------------------------

/// Where an entry stands. Only `Approved` can be read through `deviation()`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeviationStatus {
    Pending,
    Approved,
    Rejected,
}

/// One recorded departure from a California street standard.
#[derive(Clone, Copy, Debug)]
pub struct Deviation {
    pub id: &'static str,
    /// The standards-table id the game value departs from (JS `standard`).
    pub standard: &'static str,
    /// Other standards-table ids of the same family the same value departs from.
    pub also: &'static [&'static str],
    /// The game value (JS `gameValue`).
    pub game_value: f64,
    /// What the game value is.
    pub unit: &'static str,
    pub reason: &'static str,
    pub status: DeviationStatus,
    /// Who approved it (JS `approvedBy`): a role, never a person's name or address.
    pub approved_by: Option<&'static str>,
    /// When (JS `approvedOn`, YYYY-MM-DD).
    pub approved_on: Option<&'static str>,
}

/// The reason every ground-plan entry carries.
const GROUND_PLAN_REASON: &str = "Street size, the street-size trial's variant (d) as chosen by the user: the city's ground plan is \
drawn 1.25 times wider about the map origin, together with the lower player camera. Every horizontal width of the street plan \
(carriageway and lanes, parking, cycle lanes and buffers, shoulders, medians, footways, right of way) and the survey's horizontal \
distances (blocks, building footprints, terrain spacing, surveyed furniture, the bridges' spans) are 1.25 times the surveyed or \
standard value; the kerb height, paint widths, crosswalk and limit-line dimensions, corner radii, every height and every model \
stay real size. Asked in chat: Whichever width you pick departs from California street standards, so only you can approve it.";

/// The game's recorded deviations. `ground-plan-*` record the one ground-plan
/// factor once per family of widths it changes, each against the standard
/// that governs that family's width where no survey exists (the JS registry
/// names one standard an entry; `also` lists the family's other table ids).
pub const CALIFORNIA_STREET_DEVIATIONS: &[Deviation] = &[
    Deviation {
        id: "ground-plan-travel-lanes",
        standard: CITY_LANE_ID,
        also: &[STATE_LANE_ID, STATE_URBAN_LANE_ID, "left-turn-lane-width-state-highway"],
        game_value: 1.25,
        unit: "times the surveyed or standard travel-lane width",
        reason: GROUND_PLAN_REASON,
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-15"),
    },
    Deviation {
        id: "ground-plan-parking-lanes",
        standard: "parking-space-marking-layout",
        also: &["parking-stall-desirable-size", "parking-shoulder-width-state-highway"],
        game_value: 1.25,
        unit: "times the surveyed or standard parking-lane width",
        reason: GROUND_PLAN_REASON,
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-15"),
    },
    Deviation {
        id: "ground-plan-bike-lanes",
        standard: "bike-lane-class-ii-width-min",
        also: &["bike-lane-class-ii-width-adjacent-parking", "bike-lane-class-ii-width-over-40mph", "bike-lane-class-iv-one-way-width"],
        game_value: 1.25,
        unit: "times the surveyed or standard bike-lane width",
        reason: GROUND_PLAN_REASON,
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-15"),
    },
    Deviation {
        id: "ground-plan-buffers",
        standard: "bike-lane-buffer",
        also: &["bike-lane-class-iv-buffer", "shoulder-width-conventional-highway"],
        game_value: 1.25,
        unit: "times the surveyed or standard buffer and shoulder width",
        reason: GROUND_PLAN_REASON,
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-15"),
    },
    Deviation {
        id: "ground-plan-medians",
        // The table's only median width is the two-way left-turn lane; a raised
        // median's width is surveyed only (the street contract's lane layout).
        standard: "twltl-width-state-highway",
        also: &[],
        game_value: 1.25,
        unit: "times the surveyed or standard median width",
        reason: GROUND_PLAN_REASON,
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-15"),
    },
    Deviation {
        id: "ground-plan-sidewalks",
        standard: "sidewalk-width-sf-commercial-throughway",
        also: &[
            "sidewalk-width-sf-neighborhood-commercial",
            "sidewalk-width-sf-downtown-residential",
            "sidewalk-width-sf-residential-throughway",
            "sidewalk-width-sf-neighborhood-residential",
            "sidewalk-width-sf-industrial",
            "sidewalk-width-sf-mixed-use",
            "sidewalk-width-sf-parkway",
            "sidewalk-width-sf-park-edge",
            "sidewalk-width-sf-multi-way-boulevard",
            "sidewalk-width-sf-alley",
            "sidewalk-throughway-zone-sf",
            "sidewalk-frontage-zone-sf",
            "sidewalk-furnishing-zone-sf",
            "sidewalk-width-state-highway",
        ],
        game_value: 1.25,
        unit: "times the surveyed or standard sidewalk width",
        reason: GROUND_PLAN_REASON,
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-15"),
    },
    // "keep the hills steep" (2026-11-16).
    Deviation {
        id: TERRAIN_HEIGHTS_DEVIATION,
        // The profile grades are what the decision keeps: with the plan 1.25 x
        // wider and the heights real, every grade was 1 / 1.25 of the surveyed
        // one; the heights above sea level follow the plan so each drawn grade
        // is the surveyed grade again (the table's grade limits are state
        // highway only; a city street's grade is surveyed only).
        standard: "ramp-profile-grade-max",
        also: &["connector-profile-grade-max", "freeway-profile-grade-max"],
        game_value: 1.25,
        unit: "times the surveyed terrain height above mean sea level (the ground-plan factor), so every drawn grade is the surveyed grade",
        reason: TERRAIN_HEIGHTS_REASON,
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-16"),
    },
    Deviation {
        id: "signal-arm-ramp-junction-level",
        standard: "signal-mast-arm-caltrans",
        also: &["signal-mast-pole-top-caltrans"],
        game_value: 0.0,
        unit: "ft of mast-arm rise at a junction that meets a State route only through a freeway ramp (`motorway_link`, `trunk_link`): the city street's level arm (signal-mast-arm-sf-city-street)",
        reason: "Freeway-ramp junctions on city streets (5th St & Harrison St, 4th St & Bryant St, ...) drew Caltrans ES-7E's rising State-route arms because one approach is a ramp. Asked in chat whether those junctions should keep the State-route arm or take the city street's level arm; the user chose the level arm.",
        status: DeviationStatus::Approved,
        approved_by: Some("user (chat)"),
        approved_on: Some("2026-11-27"),
    },
];

/// the entry that makes the terrain heights follow the ground plan.
pub const TERRAIN_HEIGHTS_DEVIATION: &str = "ground-plan-terrain-heights";

/// The reason the terrain-heights entry carries.
const TERRAIN_HEIGHTS_REASON: &str = "Keep the hills steep, as chosen by the user: with the ground plan 1.25 times wider and the \
heights real, every slope was 1 / 1.25 of the surveyed one (the steepest street drawn at 28.4 % instead of 35.5 %). The terrain \
height above mean sea level is multiplied by the ground-plan factor, so every grade equals the surveyed grade; sea level, the \
shoreline and the bay floor stay; buildings, people, vehicles, props, the kerb height and every model stay real size and stand \
on the raised ground. Asked in chat: keep the hills as steep as the real ones by raising the ground heights 1.25 times too?";

/// true when the approved terrain-heights entry makes the heights
/// follow the ground plan (its factor must equal the ground-plan factor).
pub fn terrain_heights_follow_plan() -> Result<bool> {
    terrain_heights_follow_plan_in(CALIFORNIA_STREET_DEVIATIONS)
}

/// `terrain_heights_follow_plan` over `registry`: false when the entry is
/// absent; an error when it is present but not approved, or its factor is
/// not the ground-plan factor.
pub fn terrain_heights_follow_plan_in(registry: &[Deviation]) -> Result<bool> {
    if !registry.iter().any(|d| d.id == TERRAIN_HEIGHTS_DEVIATION) {
        return Ok(false);
    }
    let v = deviation_in(registry, TERRAIN_HEIGHTS_DEVIATION)?;
    let p = ground_plan_scale_in(registry)?;
    if v != p {
        return Err(anyhow!("deviation \"{TERRAIN_HEIGHTS_DEVIATION}\" is {v}, the ground-plan factor {p}"));
    }
    Ok(true)
}

/// The entries the ground-plan factor is read through (one per width family).
pub const GROUND_PLAN_DEVIATIONS: &[&str] = &["ground-plan-travel-lanes", "ground-plan-parking-lanes", "ground-plan-bike-lanes", "ground-plan-buffers", "ground-plan-medians", "ground-plan-sidewalks"];

/// `caDeviation(id)` over `registry`: the game value of an approved entry; an
/// error for an unknown id, an entry that is not approved, or one approved
/// without `approved_by` / `approved_on`.
pub fn deviation_in(registry: &[Deviation], id: &str) -> Result<f64> {
    let d = registry.iter().find(|d| d.id == id).ok_or_else(|| anyhow!("no recorded deviation \"{id}\""))?;
    if d.status != DeviationStatus::Approved {
        return Err(anyhow!("deviation \"{id}\" is {:?}, not approved by the user", d.status));
    }
    if d.approved_by.is_none_or(|s| s.trim().is_empty()) || d.approved_on.is_none_or(|s| s.trim().is_empty()) {
        return Err(anyhow!("deviation \"{id}\" is approved without approvedBy/approvedOn"));
    }
    Ok(d.game_value)
}

/// `caDeviation(id)` over the game's registry.
pub fn deviation(id: &str) -> Result<f64> {
    deviation_in(CALIFORNIA_STREET_DEVIATIONS, id)
}

/// The ground-plan factor read through every `GROUND_PLAN_DEVIATIONS` entry of
/// `registry`: each must be approved, and all must carry the same value.
pub fn ground_plan_scale_in(registry: &[Deviation]) -> Result<f64> {
    let mut value: Option<f64> = None;
    for id in GROUND_PLAN_DEVIATIONS {
        let v = deviation_in(registry, id)?;
        if !(v.is_finite() && v > 0.0) {
            return Err(anyhow!("deviation \"{id}\" has no usable factor ({v})"));
        }
        match value {
            None => value = Some(v),
            Some(w) if w == v => {}
            Some(w) => return Err(anyhow!("ground-plan deviations disagree: \"{id}\" is {v}, the others {w}")),
        }
    }
    value.ok_or_else(|| anyhow!("no ground-plan deviation recorded"))
}

/// The approved ground-plan factor: the default of `groundscale::scale()`.
pub fn ground_plan_scale() -> Result<f64> {
    ground_plan_scale_in(CALIFORNIA_STREET_DEVIATIONS)
}

impl CaStandards {
    /// The browser verifier's deviation check (A) over a native registry:
    /// unique ids; every entry names a standard the table has (its `also` ids
    /// too), carries a reason and a finite game value; an approved entry
    /// carries `approved_by` and `approved_on`.
    pub fn check_deviations(&self, registry: &[Deviation]) -> Result<()> {
        let mut seen = HashSet::new();
        for d in registry {
            if !seen.insert(d.id) {
                return Err(anyhow!("deviation \"{}\" is recorded twice", d.id));
            }
            for s in std::iter::once(&d.standard).chain(d.also.iter()) {
                if !self.known.contains(*s) {
                    return Err(anyhow!("deviation \"{}\" names unknown standard \"{s}\"", d.id));
                }
            }
            if d.reason.trim().is_empty() || !d.game_value.is_finite() {
                return Err(anyhow!("deviation \"{}\" needs standard, gameValue, reason, status", d.id));
            }
            if d.status == DeviationStatus::Approved && (d.approved_by.is_none_or(|s| s.trim().is_empty()) || d.approved_on.is_none_or(|s| s.trim().is_empty())) {
                return Err(anyhow!("deviation \"{}\" is approved without approvedBy/approvedOn", d.id));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod deviation_tests {
    use super::*;

    fn entry(id: &'static str, status: DeviationStatus, by: Option<&'static str>, on: Option<&'static str>, v: f64) -> Deviation {
        Deviation { id, standard: CITY_LANE_ID, also: &[], game_value: v, unit: "", reason: "test", status, approved_by: by, approved_on: on }
    }

    #[test]
    fn lookup_refuses_anything_not_approved() {
        let reg = [
            entry("a", DeviationStatus::Approved, Some("user (chat)"), Some("2026-11-15"), 1.25),
            entry("p", DeviationStatus::Pending, None, None, 1.25),
            entry("r", DeviationStatus::Rejected, None, None, 1.25),
            entry("nb", DeviationStatus::Approved, None, Some("2026-11-15"), 1.25),
            entry("no", DeviationStatus::Approved, Some("user (chat)"), None, 1.25),
        ];
        assert_eq!(deviation_in(&reg, "a").unwrap(), 1.25);
        for id in ["p", "r", "nb", "no", "missing"] {
            assert!(deviation_in(&reg, id).is_err(), "{id} must be refused");
        }
    }

    #[test]
    fn ground_plan_factor_needs_every_family_approved_and_equal() {
        assert_eq!(ground_plan_scale().unwrap(), 1.25);
        let mut reg: Vec<Deviation> = CALIFORNIA_STREET_DEVIATIONS.to_vec();
        reg[2].status = DeviationStatus::Pending;
        assert!(ground_plan_scale_in(&reg).is_err(), "one pending family refuses the factor");
        let mut reg: Vec<Deviation> = CALIFORNIA_STREET_DEVIATIONS.to_vec();
        reg[0].game_value = 1.2;
        assert!(ground_plan_scale_in(&reg).is_err(), "families that disagree refuse the factor");
        let reg: Vec<Deviation> = CALIFORNIA_STREET_DEVIATIONS.iter().copied().filter(|d| d.id != "ground-plan-medians").collect();
        assert!(ground_plan_scale_in(&reg).is_err(), "a missing family refuses the factor");
    }

    #[test]
    fn every_entry_is_well_formed_and_names_no_person() {
        for d in CALIFORNIA_STREET_DEVIATIONS {
            assert_eq!(d.status, DeviationStatus::Approved, "{}", d.id);
            assert_eq!(d.approved_by, Some("user (chat)"), "{}", d.id);
            // the six width families on 2026-11-15, the terrain heights on 2026-11-16, the level
            // arms at freeway-ramp junctions on 2026-11-27.
            let on = match d.id {
                TERRAIN_HEIGHTS_DEVIATION => "2026-11-16",
                "signal-arm-ramp-junction-level" => "2026-11-27",
                _ => "2026-11-15",
            };
            assert_eq!(d.approved_on, Some(on), "{}", d.id);
            assert!(!d.reason.contains('@'), "{}: no address in the record", d.id);
        }
        assert_eq!(CALIFORNIA_STREET_DEVIATIONS.len(), GROUND_PLAN_DEVIATIONS.len() + 2);
        assert_eq!(deviation("signal-arm-ramp-junction-level").unwrap(), 0.0, "the ramp junctions' level arm: no rise");
    }

    #[test]
    fn terrain_heights_follow_the_plan_only_when_approved_and_equal() {
        // hills
        assert!(terrain_heights_follow_plan().unwrap());
        let mut reg: Vec<Deviation> = CALIFORNIA_STREET_DEVIATIONS.to_vec();
        let i = reg.iter().position(|d| d.id == TERRAIN_HEIGHTS_DEVIATION).unwrap();
        reg[i].status = DeviationStatus::Pending;
        assert!(terrain_heights_follow_plan_in(&reg).is_err(), "a pending entry refuses");
        let mut reg: Vec<Deviation> = CALIFORNIA_STREET_DEVIATIONS.to_vec();
        reg[i].game_value = 1.2;
        assert!(terrain_heights_follow_plan_in(&reg).is_err(), "a factor other than the plan's refuses");
        let reg: Vec<Deviation> = CALIFORNIA_STREET_DEVIATIONS.iter().copied().filter(|d| d.id != TERRAIN_HEIGHTS_DEVIATION).collect();
        assert!(!terrain_heights_follow_plan_in(&reg).unwrap(), "no entry: heights stay surveyed");
    }
}

// ---------------------------------------------------------------------------
// Worldwide hierarchical multi-region street rulebook registry (D1).
// Preserves CaStandards and california-street-standards.json 100% untouched
// and binding for San Francisco, while allowing any jurisdiction worldwide
// (city -> state -> country fallback) with zero region-specific Rust branches.
// An entry with no verified metricValue across the entire parent chain returns
// an Err and never becomes a silent default.
// ---------------------------------------------------------------------------

/// Driving handedness of a jurisdiction. Mirrors lane order, turn paths, stop
/// bars, signal heads, emergency pull-over side, and curbside parking polarity.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum DrivingSide {
    #[default]
    Right,
    Left,
}

impl DrivingSide {
    /// +1.0 for Right-Hand Traffic (RHT), -1.0 for Left-Hand Traffic (LHT),
    /// matching `drivingSideSign` in street-options.
    #[inline]
    pub const fn sign(self) -> f64 {
        match self {
            DrivingSide::Right => 1.0,
            DrivingSide::Left => -1.0,
        }
    }

    #[inline]
    pub const fn sign_i8(self) -> i8 {
        match self {
            DrivingSide::Right => 1,
            DrivingSide::Left => -1,
        }
    }

    /// Lateral sign of the curbside side of forward travel (+1 right in RHT, -1 left in LHT).
    #[inline]
    pub const fn curb_side_sign(self) -> f64 {
        self.sign()
    }

    /// Lateral sign in `(dz, -dx)` left-normal coordinates toward the passing lane
    /// (`+1.0` left in RHT, `-1.0` right in LHT).
    #[inline]
    pub const fn passing_side_sign(self) -> f64 {
        self.sign()
    }

    /// Mirror a right-hand-traffic lateral offset into this jurisdiction's handedness.
    #[inline]
    pub fn mirror_lateral(self, lateral_rht: f64) -> f64 {
        lateral_rht * self.sign()
    }
}

/// Regional rule for clearing an approaching emergency vehicle corridor.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum EmergencyCorridorRule {
    /// Pull to the curb/shoulder side (`DrivingSide::curb_side_sign()`), e.g., CA CVC §21806 / Japan Art. 40.
    #[default]
    CurbPullOver,
    /// Multi-lane European emergency corridor between inner and adjacent lanes (*Rettungsgasse*).
    CenterRettungsgasse,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CenterLineColor {
    Yellow,
    White,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CrosswalkStyle {
    Continental,
    Zebra,
    Ladder,
    Transverse,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum SignalPlacementStyle {
    FarSideMastArm,
    NearSidePole,
    HorizontalOverhead,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RulebookMeta {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub parent: Option<String>,
    pub driving_side: DrivingSide,
    pub emergency_corridor_rule: EmergencyCorridorRule,
    pub center_line_color: CenterLineColor,
    pub crosswalk_style: CrosswalkStyle,
    pub signal_placement: SignalPlacementStyle,
    pub turn_on_red_allowed: bool,
}

#[derive(Deserialize)]
struct RulebookFile {
    #[serde(default)]
    jurisdiction: Option<RulebookMeta>,
    entries: Vec<Entry>,
}

/// One loaded jurisdiction layer (e.g., city, state, or country).
#[derive(Clone, Debug)]
pub struct RulebookLayer {
    pub id: String,
    pub meta: Option<RulebookMeta>,
    metric: HashMap<String, serde_json::Value>,
    known: HashSet<String>,
}

impl RulebookLayer {
    pub fn from_bytes(fallback_id: &str, bytes: &[u8]) -> Result<Self> {
        let src: RulebookFile = serde_json::from_slice(bytes)?;
        let id = src.jurisdiction.as_ref().map(|m| m.id.clone()).unwrap_or_else(|| fallback_id.to_string());
        let known = src.entries.iter().map(|e| e.id.clone()).collect();
        let metric = src
            .entries
            .into_iter()
            .filter_map(|e| e.metric_value.filter(|v| !v.is_null()).map(|v| (e.id, v)))
            .collect();
        Ok(Self { id, meta: src.jurisdiction, metric, known })
    }
}

/// Canonical ID of the international UN Vienna Convention / UNECE / ISO baseline rulebook.
pub const UN_VIENNA_BASELINE_ID: &str = "un-vienna-baseline";

/// Hierarchical worldwide street rulebook (`city -> state -> country -> un-vienna-baseline`).
/// Every lookup checks the most-specific layer first and walks up to its parent(s).
/// Missing or unverified (`null`) values return `Err` — never a silent default.
#[derive(Clone, Debug)]
pub struct Rulebook {
    pub meta: RulebookMeta,
    /// Ordered most-specific first (e.g. `[city, state, country, un-vienna-baseline]`).
    layers: Vec<RulebookLayer>,
}

impl Rulebook {
    /// California + San Francisco jurisdiction metadata (derived from CA MUTCD 2026 & CVC).
    pub fn sf_meta() -> RulebookMeta {
        RulebookMeta {
            id: "us-ca-sf".to_string(),
            name: "San Francisco / California".to_string(),
            parent: Some(UN_VIENNA_BASELINE_ID.to_string()),
            driving_side: DrivingSide::Right,
            emergency_corridor_rule: EmergencyCorridorRule::CurbPullOver,
            center_line_color: CenterLineColor::Yellow,
            crosswalk_style: CrosswalkStyle::Continental,
            signal_placement: SignalPlacementStyle::FarSideMastArm,
            turn_on_red_allowed: true,
        }
    }

    /// Bundled international UN Vienna / UNECE / ISO root baseline layer.
    pub fn un_vienna_baseline_layer() -> Result<RulebookLayer> {
        RulebookLayer::from_bytes(
            UN_VIENNA_BASELINE_ID,
            include_bytes!("../../../scripts/world-data/sources/un-vienna-baseline-street-standards.json"),
        )
    }

    /// Build a hierarchical rulebook from an ordered chain of layers (`[city, state, country, ...]`).
    pub fn from_chain(layers: Vec<RulebookLayer>, fallback_meta: Option<RulebookMeta>) -> Result<Self> {
        if layers.is_empty() {
            return Err(anyhow!("rulebook chain cannot be empty"));
        }
        let meta = layers
            .first()
            .and_then(|l| l.meta.clone())
            .or(fallback_meta)
            .or_else(|| layers.iter().find_map(|l| l.meta.clone()))
            .ok_or_else(|| anyhow!("rulebook chain has no jurisdiction metadata"))?;
        Ok(Self { meta, layers })
    }

    /// Build a hierarchical rulebook appending `un-vienna-baseline` as the root fallback layer
    /// unless it is already present in `layers`.
    pub fn from_chain_with_baseline(
        mut layers: Vec<RulebookLayer>,
        fallback_meta: Option<RulebookMeta>,
    ) -> Result<Self> {
        if !layers.iter().any(|l| l.id == UN_VIENNA_BASELINE_ID) {
            layers.push(Self::un_vienna_baseline_layer()?);
        }
        Self::from_chain(layers, fallback_meta)
    }

    /// Build a worldwide rulebook from a single city/state/country JSON layer, resolving any
    /// bundled `parent` chain and terminating at `un-vienna-baseline`.
    pub fn from_override_bytes(fallback_id: &str, bytes: &[u8]) -> Result<Self> {
        let leaf = RulebookLayer::from_bytes(fallback_id, bytes)?;
        let parent_id = leaf.meta.as_ref().and_then(|m| m.parent.clone());
        let mut layers = vec![leaf];
        if let Some(pid) = parent_id {
            if pid != UN_VIENNA_BASELINE_ID {
                let parent_rb = Self::bundled(&pid)?;
                layers.extend(parent_rb.layers);
            }
        }
        Self::from_chain_with_baseline(layers, None)
    }

    /// Load a bundled verified rulebook by jurisdiction ID
    /// (`"us-ca-sf"`, `"jp-tokyo"`, `"nl-amsterdam"`, `"un-vienna-baseline"`).
    /// All bundled jurisdictions chain cleanly to `un-vienna-baseline` at the root.
    pub fn bundled(jurisdiction_id: &str) -> Result<Self> {
        match jurisdiction_id {
            "us-ca-sf" | "sf" | "us-ca" => {
                let layer = RulebookLayer::from_bytes(
                    "us-ca-sf",
                    include_bytes!("../../../scripts/world-data/sources/california-street-standards.json"),
                )?;
                Self::from_chain_with_baseline(vec![layer], Some(Self::sf_meta()))
            }
            "jp-tokyo" | "tokyo" => {
                let layer = RulebookLayer::from_bytes(
                    "jp-tokyo",
                    include_bytes!("../../../scripts/world-data/sources/tokyo-jp-street-standards.json"),
                )?;
                Self::from_chain_with_baseline(vec![layer], None)
            }
            "nl-amsterdam" | "amsterdam" => {
                let layer = RulebookLayer::from_bytes(
                    "nl-amsterdam",
                    include_bytes!("../../../scripts/world-data/sources/amsterdam-nl-street-standards.json"),
                )?;
                Self::from_chain_with_baseline(vec![layer], None)
            }
            "un-vienna-baseline" | "un-vienna" | "vienna" => {
                let layer = Self::un_vienna_baseline_layer()?;
                Self::from_chain(vec![layer], None)
            }
            other => Err(anyhow!("unknown bundled street rulebook jurisdiction \"{other}\"")),
        }
    }

    /// Load a rulebook from `scripts/world-data/sources/` using `DataPaths`, resolving
    /// any `parent` chain recursively (`city -> state -> country -> un-vienna-baseline`).
    pub fn load(paths: &DataPaths, jurisdiction_id: &str) -> Result<Self> {
        let dir = paths.repo_root.join("scripts/world-data/sources");
        let file_for = |id: &str| -> std::path::PathBuf {
            match id {
                "us-ca-sf" | "sf" | "us-ca" => dir.join("california-street-standards.json"),
                "jp-tokyo" | "tokyo" => dir.join("tokyo-jp-street-standards.json"),
                "nl-amsterdam" | "amsterdam" => dir.join("amsterdam-nl-street-standards.json"),
                "un-vienna-baseline" | "un-vienna" | "vienna" => {
                    dir.join("un-vienna-baseline-street-standards.json")
                }
                other => dir.join(format!("{other}-street-standards.json")),
            }
        };
        let mut layers = Vec::new();
        let mut visited = HashSet::new();
        let mut current = Some(jurisdiction_id.to_string());
        while let Some(id) = current {
            if !visited.insert(id.clone()) {
                return Err(anyhow!("cycle in rulebook parent chain at \"{id}\""));
            }
            let p = file_for(&id);
            let layer = if p.exists() {
                let bytes = std::fs::read(&p).with_context(|| format!("reading rulebook {}", p.display()))?;
                RulebookLayer::from_bytes(&id, &bytes)?
            } else if id == UN_VIENNA_BASELINE_ID {
                Self::un_vienna_baseline_layer()?
            } else {
                return Err(anyhow!("reading rulebook {}: file not found", p.display()));
            };
            let parent = layer.meta.as_ref().and_then(|m| m.parent.clone());
            layers.push(layer);
            current = parent;
        }
        let fallback_meta = if matches!(jurisdiction_id, "us-ca-sf" | "sf" | "us-ca") {
            Some(Self::sf_meta())
        } else {
            None
        };
        Self::from_chain_with_baseline(layers, fallback_meta)
    }

    /// Ordered jurisdiction IDs in this rulebook's resolution chain (most-specific first).
    pub fn layer_ids(&self) -> Vec<&str> {
        self.layers.iter().map(|l| l.id.as_str()).collect()
    }

    pub fn id(&self) -> &str {
        &self.meta.id
    }

    pub fn driving_side(&self) -> DrivingSide {
        self.meta.driving_side
    }

    pub fn emergency_corridor_rule(&self) -> EmergencyCorridorRule {
        self.meta.emergency_corridor_rule
    }

    pub fn center_line_color(&self) -> CenterLineColor {
        self.meta.center_line_color
    }

    pub fn crosswalk_style(&self) -> CrosswalkStyle {
        self.meta.crosswalk_style
    }

    pub fn signal_placement(&self) -> SignalPlacementStyle {
        self.meta.signal_placement
    }

    pub fn turn_on_red_allowed(&self) -> bool {
        self.meta.turn_on_red_allowed
    }

    /// Which jurisdiction layer in the chain (`city -> state -> country`) supplied `id`.
    pub fn source_of(&self, id: &str) -> Option<&str> {
        self.layers.iter().find(|l| l.metric.contains_key(id)).map(|l| l.id.as_str())
    }

    /// True if any layer knows `id` (verified or unverified).
    pub fn knows(&self, id: &str) -> bool {
        self.layers.iter().any(|l| l.known.contains(id))
    }

    pub fn metric_value(&self, id: &str) -> Result<&serde_json::Value> {
        self.layers
            .iter()
            .find_map(|l| l.metric.get(id))
            .ok_or_else(|| anyhow!("rulebook \"{}\" has no verified metric value for \"{id}\"", self.meta.id))
    }

    pub fn metric(&self, id: &str) -> Result<f64> {
        self.metric_value(id)?
            .as_f64()
            .ok_or_else(|| anyhow!("rulebook \"{}\" entry \"{id}\" is not a verified scalar", self.meta.id))
    }

    pub fn metric_key(&self, id: &str, key: &str) -> Result<f64> {
        self.metric_value(id)?
            .get(key)
            .and_then(|v| v.as_f64())
            .ok_or_else(|| anyhow!("rulebook \"{}\" entry \"{id}\"[{key}] has no verified scalar", self.meta.id))
    }

    pub fn metric_bool(&self, id: &str, key: &str) -> Result<bool> {
        self.metric_value(id)?
            .get(key)
            .and_then(|v| v.as_bool())
            .ok_or_else(|| anyhow!("rulebook \"{}\" entry \"{id}\"[{key}] has no verified boolean", self.meta.id))
    }

    pub fn metric_range(&self, id: &str, key: &str) -> Result<[f64; 2]> {
        let arr = self
            .metric_value(id)?
            .get(key)
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("rulebook \"{}\" entry \"{id}\"[{key}] is not a range", self.meta.id))?;
        match (arr.first().and_then(|x| x.as_f64()), arr.get(1).and_then(|x| x.as_f64())) {
            (Some(a), Some(b)) => Ok([a, b]),
            _ => Err(anyhow!("rulebook \"{}\" entry \"{id}\"[{key}] is not a numeric range", self.meta.id)),
        }
    }

    pub fn metric_list(&self, id: &str, key: &str) -> Result<Vec<f64>> {
        let arr = self
            .metric_value(id)?
            .get(key)
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("rulebook \"{}\" entry \"{id}\"[{key}] is not a list", self.meta.id))?;
        arr.iter()
            .map(|x| x.as_f64().ok_or_else(|| anyhow!("rulebook \"{}\" entry \"{id}\"[{key}] has non-numeric item", self.meta.id)))
            .collect()
    }

    // --- Typed zero-literal accessors shared identically across all worldwide regions ---

    pub fn lane_width_urban(&self) -> Result<f64> {
        self.metric(CITY_LANE_ID)
    }
    pub fn lane_width_arterial(&self) -> Result<f64> {
        self.metric(STATE_URBAN_LANE_ID)
    }
    pub fn lane_width_highway(&self) -> Result<f64> {
        self.metric(STATE_LANE_ID)
    }
    pub fn lane_width_transit(&self) -> Result<f64> {
        self.metric_key("travel-lane-clearance-at-bulbout-transit-sf", "min")
    }
    pub fn lane_width_freight(&self) -> Result<f64> {
        self.metric("travel-lane-clearance-at-bulbout-freight-sf")
    }
    pub fn turn_lane_width(&self) -> Result<f64> {
        self.metric_key("left-turn-lane-width-state-highway", "urbanLowSpeedMin")
    }
    pub fn twltl_width(&self) -> Result<f64> {
        self.metric_key("twltl-width-state-highway", "min")
    }
    pub fn ramp_lane_width(&self) -> Result<f64> {
        self.metric("ramp-lane-width-min")
    }
    pub fn bike_lane_width_min(&self) -> Result<f64> {
        self.metric("bike-lane-class-ii-width-min")
    }
    pub fn bike_lane_width_adjacent_parking(&self) -> Result<f64> {
        self.metric("bike-lane-class-ii-width-adjacent-parking")
    }
    pub fn bike_lane_separated_width(&self) -> Result<f64> {
        self.metric_key("bike-lane-class-iv-one-way-width", "preferred")
    }
    pub fn bike_lane_buffer_width(&self) -> Result<f64> {
        self.metric_key("bike-lane-class-iv-buffer", "postsOrBarrierMin")
    }
    pub fn parking_parallel_width(&self) -> Result<f64> {
        self.metric_key("parking-space-marking-layout", "laneWidth")
    }
    pub fn parking_parallel_length(&self) -> Result<f64> {
        self.metric_key("parking-stall-desirable-size", "length")
    }
    pub fn parking_parallel_min_length(&self) -> Result<f64> {
        self.metric_key("parking-stall-desirable-size", "minLength")
    }
    pub fn parking_offstreet_stall(&self) -> Result<(f64, f64)> {
        Ok((
            self.metric_key("parking-stall-off-street-sf", "width")?,
            self.metric_key("parking-stall-off-street-sf", "length")?,
        ))
    }
    pub fn parking_curb_distance(&self) -> Result<f64> {
        self.metric("parking-curb-distance")
    }
    pub fn shoulder_right_width(&self) -> Result<f64> {
        self.metric_key("shoulder-width-conventional-highway", "right")
    }
    pub fn shoulder_left_median_width(&self) -> Result<f64> {
        self.metric_key("shoulder-width-conventional-highway", "leftCurbedMedianUrbanLe45")
    }
    pub fn ramp_shoulders(&self) -> Result<(f64, f64)> {
        Ok((
            self.metric_key("ramp-shoulder-width", "left")?,
            self.metric_key("ramp-shoulder-width", "right")?,
        ))
    }
    pub fn curb_height(&self) -> Result<f64> {
        self.metric("curb-height-sf-standard")
    }
    pub fn gutter_width(&self) -> Result<f64> {
        self.metric_key("gutter-pan-state-highway", "typicalWidth")
    }
    pub fn gutter_cross_slope(&self) -> Result<f64> {
        self.metric_key("gutter-pan-state-highway", "crossSlope")
    }
    pub fn carriageway_cross_slope(&self) -> Result<f64> {
        self.metric("traveled-way-cross-slope-new")
    }
    pub fn sidewalk_cross_slope(&self) -> Result<f64> {
        self.metric_key("sidewalk-cross-slope-sf", "designMax")
    }
    pub fn sidewalk_width_commercial(&self) -> Result<f64> {
        self.metric_key("sidewalk-width-sf-commercial-throughway", "minimum")
    }
    pub fn sidewalk_width_residential(&self) -> Result<f64> {
        self.metric_key("sidewalk-width-sf-neighborhood-residential", "minimum")
    }
    pub fn sidewalk_width_industrial(&self) -> Result<f64> {
        self.metric_key("sidewalk-width-sf-industrial", "minimum")
    }
    pub fn sidewalk_width_alley(&self) -> Result<f64> {
        self.metric_key("sidewalk-width-sf-alley", "minimum")
    }
    pub fn sidewalk_throughway_default(&self) -> Result<f64> {
        self.metric_key("sidewalk-throughway-zone-sf", "default")
    }
    pub fn sidewalk_throughway_min(&self) -> Result<f64> {
        self.metric_key("sidewalk-throughway-zone-sf", "alleyOrAdaMin")
    }
    pub fn sidewalk_furnishing_min(&self) -> Result<f64> {
        self.metric_key("sidewalk-furnishing-zone-sf", "withTreesMin")
    }
    pub fn sidewalk_frontage_min(&self) -> Result<f64> {
        self.metric_key("sidewalk-frontage-zone-sf", "allStreets")
    }
    pub fn sidewalk_edge_zone(&self) -> Result<f64> {
        self.metric_key("sidewalk-edge-zone-sf", "verticalElementOffsetFromCurb")
    }
    pub fn sidewalk_scoring_grid(&self) -> Result<f64> {
        self.metric("sidewalk-scoring-grid-sf")
    }
    pub fn curb_ramp_width(&self) -> Result<f64> {
        self.metric_key("curb-ramp-width", "sfMin")
    }
    pub fn curb_ramp_slope(&self) -> Result<f64> {
        self.metric_key("curb-ramp-running-slope-sf", "designMax")
    }
    pub fn curb_ramp_flare_slope(&self) -> Result<f64> {
        self.metric_key("curb-ramp-flare-slope", "sfDesignMax")
    }
    pub fn detectable_warning_depth(&self) -> Result<f64> {
        self.metric_key("detectable-warning-size", "depthMin")
    }
    pub fn corner_radius_min(&self) -> Result<f64> {
        self.metric_key("corner-radius-minor-street-state", "min")
    }
    pub fn corner_radius_max(&self) -> Result<f64> {
        self.metric_key("corner-radius-minor-street-state", "max")
    }
    pub fn driveway_width_standard(&self) -> Result<f64> {
        self.metric_key("driveway-width-sf", "standard")
    }
    pub fn driveway_wing_width(&self) -> Result<f64> {
        self.metric_key("driveway-width-sf-bsp", "wingEach")
    }
    pub fn driveway_apron_depth(&self) -> Result<f64> {
        self.metric_key("driveway-apron-sf", "apronDepthApprox")
    }
    pub fn driveway_lip_height(&self) -> Result<f64> {
        self.metric_key("driveway-apron-sf", "lip")
    }
    pub fn taper_turn_bay_urban(&self) -> Result<f64> {
        self.metric_key("left-turn-bay-taper-urban", "restricted")
    }
    pub fn turn_storage_min(&self) -> Result<f64> {
        self.metric("left-turn-storage-min-unsignalized")
    }
    /// Cited lane-reduction taper length (m) for speed `speed_mps` and lateral offset `width_change_m`.
    pub fn taper_lane_reduction(&self, speed_mps: f64, width_change_m: f64) -> Result<f64> {
        let low_div = self.metric_key("lane-reduction-taper", "lowSpeedDivisor")?;
        let high_from = self.metric_key("lane-reduction-taper", "highSpeedFrom")?;
        let high_fac = self.metric_key("lane-reduction-taper", "highSpeedFactor")?;
        let min_urban = self.metric_key("lane-reduction-taper", "minUrban")?;
        let w = width_change_m.abs();
        let computed = if speed_mps >= high_from {
            high_fac * speed_mps * w
        } else {
            (w * speed_mps * speed_mps) / low_div.max(1e-6)
        };
        Ok(computed.max(min_urban))
    }
    pub fn no_park_crosswalk_daylighting(&self) -> Result<f64> {
        self.metric_key("no-parking-crosswalk-daylighting", "approachSide")
    }
    pub fn no_park_fire_hydrant(&self) -> Result<f64> {
        self.metric("no-parking-fire-hydrant")
    }
    pub fn no_park_signalized_approach(&self) -> Result<f64> {
        self.metric_key("no-parking-signalized-approach", "nearSide")
    }
    pub fn no_park_driveway(&self) -> Result<f64> {
        self.metric("no-parking-driveway")
    }
    pub fn no_park_curb_ramp(&self) -> Result<f64> {
        self.metric("curb-ramp-no-parking")
    }
    pub fn tree_spacing_medium(&self) -> Result<f64> {
        let r = self.metric_range("street-tree-spacing-sf", "mediumOnCenter")?;
        Ok((r[0] + r[1]) * 0.5)
    }
    pub fn tree_basin_size(&self) -> Result<(f64, f64)> {
        Ok((
            self.metric_key("street-tree-basin-sf", "basinAcrossWalk11")?,
            self.metric_key("street-tree-basin-sf", "basinAlongWalk11")?,
        ))
    }
    pub fn tree_hydrant_clearance(&self) -> Result<f64> {
        self.metric_key("street-tree-spacing-sf", "hydrant")
    }
    pub fn line_width_local_min(&self) -> Result<f64> {
        self.metric_key("line-width-local", "min")
    }
    pub fn line_width_local_max(&self) -> Result<f64> {
        self.metric_key("line-width-local", "max")
    }
    pub fn double_line_spacing(&self) -> Result<f64> {
        self.metric("double-yellow-spacing")
    }
    pub fn broken_line_urban(&self) -> Result<(f64, f64)> {
        Ok((
            self.metric_key("broken-line-pattern-le40mph", "line")?,
            self.metric_key("broken-line-pattern-le40mph", "gap")?,
        ))
    }
    pub fn dotted_drop_line(&self) -> Result<(f64, f64)> {
        Ok((
            self.metric_key("dotted-line-pattern", "laneDropLine")?,
            self.metric_key("dotted-line-pattern", "laneDropGap")?,
        ))
    }
    pub fn limit_line_width(&self) -> Result<f64> {
        self.metric_key("limit-line-width", "min")
    }
    pub fn limit_line_setback(&self) -> Result<f64> {
        self.metric_key("limit-line-setback-from-crosswalk", "minFromCrosswalk")
    }
    pub fn crosswalk_min_width(&self) -> Result<f64> {
        self.metric_key("crosswalk-min-width", "general")
    }
    pub fn crosswalk_bar_width(&self) -> Result<f64> {
        Ok(self.metric_range("crosswalk-continental-bars", "barWidth")?[1])
    }
    pub fn crosswalk_bar_spacing(&self) -> Result<f64> {
        Ok(self.metric_range("crosswalk-continental-bars", "spacing")?[0])
    }
    pub fn yellow_change_s(&self, speed_mps: f64) -> Result<f64> {
        let mph = (speed_mps * 2.23693629).round() as i32;
        let bucket = match mph {
            ..=17 => "15",
            18..=22 => "20",
            23..=27 => "25",
            28..=32 => "30",
            33..=37 => "35",
            38..=42 => "40",
            43..=47 => "45",
            48..=52 => "50",
            53..=57 => "55",
            _ => "60+",
        };
        self.metric_key("yellow-change-min-by-posted-speed", bucket)
    }
    pub fn all_red_clearance_s(&self) -> Result<f64> {
        self.metric_key("red-clearance", "typicalMax")
    }
    pub fn ped_walk_min_s(&self) -> Result<f64> {
        self.metric_key("ped-walk-interval", "min")
    }
    pub fn ped_walk_speed_mps(&self) -> Result<f64> {
        self.metric_key("ped-clearance-walking-speed", "default")
    }
    pub fn ped_buffer_s(&self) -> Result<f64> {
        self.metric("ped-buffer-interval")
    }
    pub fn ped_lpi_s(&self) -> Result<f64> {
        self.metric("ped-leading-interval")
    }
    pub fn max_grade_freeway(&self) -> Result<f64> {
        self.metric_key("freeway-profile-grade-max", "mountainous")
    }
    pub fn max_grade_connector(&self) -> Result<f64> {
        self.metric("connector-profile-grade-max")
    }
    pub fn max_grade_ramp(&self) -> Result<f64> {
        self.metric("ramp-profile-grade-max")
    }
    pub fn headroom_freeway(&self) -> Result<f64> {
        self.metric("structure-vertical-clearance-freeway")
    }
    pub fn headroom_local(&self) -> Result<f64> {
        self.metric("structure-vertical-clearance-local")
    }
    pub fn vehicle_width_max(&self) -> Result<f64> {
        self.metric("vehicle-width-max")
    }
    pub fn speed_urban_mps(&self) -> Result<f64> {
        self.metric("speed-prima-facie-business-residence")
    }
    pub fn speed_highway_mps(&self) -> Result<f64> {
        self.metric_key("speed-max-statewide", "max")
    }
    pub fn barrier_height(&self) -> Result<f64> {
        self.metric("concrete-barrier-type-60m-height")
    }
    pub fn barrier_base_width(&self) -> Result<f64> {
        self.metric("concrete-barrier-type-60m-base-width")
    }
    pub fn ramp_running_slope_max(&self) -> Result<f64> {
        self.metric("ramp-running-slope-max")
    }
}

#[cfg(test)]
mod rulebook_tests {
    use super::*;

    #[test]
    fn bundled_rulebooks_resolve_all_verified_parameters_without_region_branches() {
        for (id, want_side, want_color) in [
            ("us-ca-sf", DrivingSide::Right, CenterLineColor::Yellow),
            ("jp-tokyo", DrivingSide::Left, CenterLineColor::White),
            ("nl-amsterdam", DrivingSide::Right, CenterLineColor::White),
            ("un-vienna-baseline", DrivingSide::Right, CenterLineColor::White),
        ] {
            let rb = Rulebook::bundled(id).unwrap_or_else(|e| panic!("{id} failed: {e}"));
            assert_eq!(rb.driving_side(), want_side, "{id}");
            assert_eq!(rb.center_line_color(), want_color, "{id}");
            assert_eq!(rb.layer_ids().last().copied(), Some(UN_VIENNA_BASELINE_ID), "{id}: must terminate at un-vienna-baseline");
            assert!(rb.lane_width_urban().unwrap() > 2.5, "{id}");
            assert!(rb.lane_width_arterial().unwrap() > 2.8, "{id}");
            assert!(rb.lane_width_highway().unwrap() >= 3.5, "{id}");
            assert!(rb.lane_width_transit().unwrap() >= 3.0, "{id}");
            assert!(rb.lane_width_freight().unwrap() >= 3.0, "{id}");
            assert!(rb.turn_lane_width().unwrap() > 2.5, "{id}");
            assert!(rb.twltl_width().unwrap() >= 2.5, "{id}");
            assert!(rb.ramp_lane_width().unwrap() >= 3.2, "{id}");
            assert!(rb.bike_lane_width_min().unwrap() > 1.0, "{id}");
            assert!(rb.bike_lane_width_adjacent_parking().unwrap() >= 1.5, "{id}");
            assert!(rb.bike_lane_separated_width().unwrap() >= 2.0, "{id}");
            assert!(rb.bike_lane_buffer_width().unwrap() >= 0.4, "{id}");
            assert!(rb.parking_parallel_width().unwrap() >= 2.0, "{id}");
            assert!(rb.parking_parallel_length().unwrap() >= 6.0, "{id}");
            assert!(rb.parking_parallel_min_length().unwrap() >= 5.0, "{id}");
            let (ow, ol) = rb.parking_offstreet_stall().unwrap();
            assert!(ow >= 2.4 && ol >= 4.8, "{id}");
            assert!(rb.parking_curb_distance().unwrap() >= 0.25, "{id}");
            assert!(rb.shoulder_right_width().unwrap() >= 0.75, "{id}");
            assert!(rb.shoulder_left_median_width().unwrap() >= 0.5, "{id}");
            let (rsl, rsr) = rb.ramp_shoulders().unwrap();
            assert!(rsl >= 0.5 && rsr >= 1.5, "{id}");
            assert!(rb.curb_height().unwrap() >= 0.1, "{id}");
            assert!(rb.gutter_width().unwrap() >= 0.3, "{id}");
            assert!(rb.gutter_cross_slope().unwrap() > 0.02, "{id}");
            assert!(rb.carriageway_cross_slope().unwrap() > 0.01, "{id}");
            assert!(rb.sidewalk_cross_slope().unwrap() > 0.005, "{id}");
            assert!(rb.sidewalk_width_commercial().unwrap() >= 3.0, "{id}");
            assert!(rb.sidewalk_width_residential().unwrap() >= 2.0, "{id}");
            assert!(rb.sidewalk_width_industrial().unwrap() >= 1.5, "{id}");
            assert!(rb.sidewalk_width_alley().unwrap() >= 0.75, "{id}");
            assert!(rb.sidewalk_throughway_default().unwrap() >= 1.5, "{id}");
            assert!(rb.sidewalk_throughway_min().unwrap() >= 1.2, "{id}");
            assert!(rb.sidewalk_furnishing_min().unwrap() >= 0.8, "{id}");
            assert!(rb.sidewalk_frontage_min().unwrap() >= 0.3, "{id}");
            assert!(rb.sidewalk_edge_zone().unwrap() >= 0.25, "{id}");
            assert!(rb.sidewalk_scoring_grid().unwrap() >= 0.25, "{id}");
            assert!(rb.curb_ramp_width().unwrap() >= 1.0, "{id}");
            assert!(rb.curb_ramp_slope().unwrap() > 0.03, "{id}");
            assert!(rb.curb_ramp_flare_slope().unwrap() > 0.04, "{id}");
            assert!(rb.detectable_warning_depth().unwrap() >= 0.5, "{id}");
            assert!(rb.corner_radius_min().unwrap() >= 4.0, "{id}");
            assert!(rb.corner_radius_max().unwrap() >= rb.corner_radius_min().unwrap(), "{id}");
            assert!(rb.driveway_width_standard().unwrap() >= 3.0, "{id}");
            assert!(rb.driveway_wing_width().unwrap() >= 0.4, "{id}");
            assert!(rb.driveway_apron_depth().unwrap() >= 0.5, "{id}");
            assert!(rb.driveway_lip_height().unwrap() >= 0.01, "{id}");
            assert!(rb.taper_turn_bay_urban().unwrap() >= 10.0, "{id}");
            assert!(rb.turn_storage_min().unwrap() >= 10.0, "{id}");
            assert!(rb.taper_lane_reduction(11.18, 3.0).unwrap() >= 30.0, "{id}");
            assert!(rb.no_park_crosswalk_daylighting().unwrap() >= 5.0, "{id}");
            assert!(rb.no_park_fire_hydrant().unwrap() >= 2.0, "{id}");
            assert!(rb.no_park_signalized_approach().unwrap() >= 5.0, "{id}");
            assert!(rb.no_park_driveway().unwrap() >= 0.0, "{id}");
            assert!(rb.no_park_curb_ramp().unwrap() >= 0.0, "{id}");
            assert!(rb.tree_spacing_medium().unwrap() >= 6.0, "{id}");
            let (tba, tbl) = rb.tree_basin_size().unwrap();
            assert!(tba >= 0.9 && tbl >= 1.0, "{id}");
            assert!(rb.tree_hydrant_clearance().unwrap() >= 1.0, "{id}");
            assert!(rb.line_width_local_min().unwrap() >= 0.1, "{id}");
            assert!(rb.line_width_local_max().unwrap() >= rb.line_width_local_min().unwrap(), "{id}");
            assert!(rb.double_line_spacing().unwrap() >= 0.07, "{id}");
            let (bl, bg) = rb.broken_line_urban().unwrap();
            assert!(bl > 0.5 && bg > 1.0, "{id}");
            let (dl, dg) = rb.dotted_drop_line().unwrap();
            assert!(dl > 0.3 && dg > 0.5, "{id}");
            assert!(rb.limit_line_width().unwrap() >= 0.25, "{id}");
            assert!(rb.limit_line_setback().unwrap() >= 1.0, "{id}");
            assert!(rb.crosswalk_min_width().unwrap() >= 1.8, "{id}");
            assert!(rb.crosswalk_bar_width().unwrap() >= 0.3, "{id}");
            assert!(rb.crosswalk_bar_spacing().unwrap() >= 0.3, "{id}");
            assert!(rb.yellow_change_s(11.18).unwrap() >= 3.0, "{id}");
            assert!(rb.all_red_clearance_s().unwrap() >= 1.0, "{id}");
            assert!(rb.ped_walk_min_s().unwrap() >= 4.0, "{id}");
            assert!(rb.ped_walk_speed_mps().unwrap() >= 0.8, "{id}");
            assert!(rb.ped_buffer_s().unwrap() >= 1.0, "{id}");
            assert!(rb.ped_lpi_s().unwrap() >= 0.0, "{id}");
            assert!(rb.max_grade_freeway().unwrap() >= 0.04, "{id}");
            assert!(rb.max_grade_connector().unwrap() >= 0.04, "{id}");
            assert!(rb.max_grade_ramp().unwrap() >= 0.05, "{id}");
            assert!(rb.headroom_freeway().unwrap() >= 4.5, "{id}");
            assert!(rb.headroom_local().unwrap() >= 4.0, "{id}");
            assert!(rb.vehicle_width_max().unwrap() >= 2.5, "{id}");
            assert!(rb.speed_urban_mps().unwrap() >= 8.0, "{id}");
            assert!(rb.speed_highway_mps().unwrap() >= 20.0, "{id}");
            assert!(rb.barrier_height().unwrap() >= 0.8, "{id}");
            assert!(rb.barrier_base_width().unwrap() >= 0.4, "{id}");
            assert!(rb.ramp_running_slope_max().unwrap() >= 0.05, "{id}");
            assert!(rb.metric("definitely-missing-entry").is_err(), "{id}: missing key must error");
        }
    }

    #[test]
    fn hierarchical_city_state_country_un_vienna_fallback_works_and_errors_on_null() {
        let city = RulebookLayer::from_bytes(
            "de-by-munich",
            br#"{
                "jurisdiction": {
                    "id": "de-by-munich", "name": "Munich", "parent": "de-by",
                    "drivingSide": "Right", "emergencyCorridorRule": "CenterRettungsgasse",
                    "centerLineColor": "White", "crosswalkStyle": "Zebra",
                    "signalPlacement": "NearSidePole", "turnOnRedAllowed": false
                },
                "entries": [
                    { "id": "travel-lane-clearance-at-bulbout-auto-sf", "metricValue": 3.05 },
                    { "id": "unverified-only", "metricValue": null }
                ]
            }"#,
        )
        .unwrap();
        let state = RulebookLayer::from_bytes(
            "de-by",
            br#"{
                "jurisdiction": {
                    "id": "de-by", "name": "Bavaria", "parent": "de",
                    "drivingSide": "Right", "emergencyCorridorRule": "CenterRettungsgasse",
                    "centerLineColor": "White", "crosswalkStyle": "Zebra",
                    "signalPlacement": "NearSidePole", "turnOnRedAllowed": false
                },
                "entries": [
                    { "id": "curb-height-sf-standard", "metricValue": 0.14 }
                ]
            }"#,
        )
        .unwrap();
        let country = RulebookLayer::from_bytes(
            "de",
            br#"{
                "jurisdiction": {
                    "id": "de", "name": "Germany", "parent": "un-vienna-baseline",
                    "drivingSide": "Right", "emergencyCorridorRule": "CenterRettungsgasse",
                    "centerLineColor": "White", "crosswalkStyle": "Zebra",
                    "signalPlacement": "NearSidePole", "turnOnRedAllowed": false
                },
                "entries": [
                    { "id": "bike-lane-class-ii-width-min", "metricValue": 1.85 }
                ]
            }"#,
        )
        .unwrap();
        let rb = Rulebook::from_chain_with_baseline(vec![city, state, country], None).unwrap();
        assert_eq!(rb.layer_ids(), vec!["de-by-munich", "de-by", "de", UN_VIENNA_BASELINE_ID]);
        assert_eq!(rb.lane_width_urban().unwrap(), 3.05);
        assert_eq!(rb.source_of(CITY_LANE_ID), Some("de-by-munich"));
        assert_eq!(rb.curb_height().unwrap(), 0.14);
        assert_eq!(rb.source_of("curb-height-sf-standard"), Some("de-by"));
        assert_eq!(rb.bike_lane_width_min().unwrap(), 1.85);
        assert_eq!(rb.source_of("bike-lane-class-ii-width-min"), Some("de"));
        assert_eq!(rb.headroom_freeway().unwrap(), 4.5);
        assert_eq!(rb.source_of("structure-vertical-clearance-freeway"), Some(UN_VIENNA_BASELINE_ID));
        assert!(rb.metric("unverified-only").is_err(), "null metricValue must never become a silent default");

        // Also test one-call partial city override inheriting 77 metrics from un-vienna-baseline!
        let synthetic = Rulebook::from_override_bytes(
            "au-nsw-sydney",
            br#"{
                "jurisdiction": {
                    "id": "au-nsw-sydney", "name": "Sydney (Synthetic Test)", "parent": "un-vienna-baseline",
                    "drivingSide": "Left", "emergencyCorridorRule": "CurbPullOver",
                    "centerLineColor": "White", "crosswalkStyle": "Zebra",
                    "signalPlacement": "NearSidePole", "turnOnRedAllowed": false
                },
                "entries": [
                    { "id": "travel-lane-clearance-at-bulbout-auto-sf", "metricValue": 3.1 },
                    { "id": "curb-height-sf-standard", "metricValue": 0.15 }
                ]
            }"#,
        )
        .unwrap();
        assert_eq!(synthetic.driving_side(), DrivingSide::Left);
        assert_eq!(synthetic.lane_width_urban().unwrap(), 3.1);
        assert_eq!(synthetic.source_of(CITY_LANE_ID), Some("au-nsw-sydney"));
        assert_eq!(synthetic.source_of("crosswalk-min-width"), Some(UN_VIENNA_BASELINE_ID));
        assert!(synthetic.taper_lane_reduction(11.18, 3.0).unwrap() >= 30.0);
        assert_eq!(DrivingSide::Left.mirror_lateral(1.5), -1.5);
        assert_eq!(DrivingSide::Right.mirror_lateral(1.5), 1.5);
    }
}
