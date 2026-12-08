//! The marks the map draws over its cartography (`eo-ui` `MapPois`): the city's
//! parking garages and the underground railway.
//!
//! What is marked follows what the world draws: the garages only with
//! `--garage-structures` (the registry's every kind, at each building's
//! footprint), the stations and the tunnel ways only with `--subway`.
//! `--no-map-pois` leaves the map as before.

use eo_data::{City, DataPaths};
use eo_ui::map::{GarageMark, MapPois, RailWay, StationMark};
use std::collections::HashMap;

/// `--no-map-pois`: the pause map and the HUD radar without the garages, the
/// stations and the underground railway's ways. On by default; the last of it
/// and `--map-pois` wins.
pub fn enabled() -> bool {
    crate::last_switch("map-pois").unwrap_or(true)
}

/// The marks for this process's switches, from the city the map is drawn from.
pub fn build(paths: &DataPaths, city: &City) -> MapPois {
    let mut pois = MapPois::default();
    if !enabled() {
        return pois;
    }
    let k = eo_data::groundscale::scale();
    if eo_kit::garages::enabled() {
        pois.garages = garages(city, k);
    }
    if eo_landmarks::features::subway() {
        pois.stations = stations(k);
        pois.rails = rails(paths, k);
    }
    pois
}

/// Every garage of the registry at its footprint's centre: the drawn building's
/// where the city carries the record, else the registry's own centroid (a
/// record the footprint pack supersedes is no longer in the merged set).
fn garages(city: &City, k: f64) -> Vec<GarageMark> {
    let Some(records) = eo_kit::garages::records() else { return Vec::new() };
    let mut centres: HashMap<&str, [f32; 2]> = HashMap::new();
    for b in &city.buildings {
        if b.ring.is_empty() {
            continue;
        }
        let n = b.ring.len() as f32;
        let c = b.ring.iter().fold([0.0, 0.0], |a, p| [a[0] + p[0] / n, a[1] + p[1] / n]);
        centres.insert(b.id.as_str(), c);
    }
    records
        .iter()
        .map(|g| GarageMark {
            at: centres
                .get(g.key.as_str())
                .copied()
                .unwrap_or([(g.centroid[0] * k) as f32, (g.centroid[1] * k) as f32]),
            kind: g.kind.clone(),
            name: g.name.clone(),
            capacity: g.capacity,
        })
        .collect()
}

/// The underground stations of `eo-landmarks`' plan: the box under the street,
/// its entrances at the street and the lines its platforms serve, deepest first.
fn stations(k: f64) -> Vec<StationMark> {
    let Ok(all) = eo_landmarks::subway::stations() else { return Vec::new() };
    all.iter()
        .map(|st| {
            let mut levels: Vec<i32> = st.outline_levels.iter().map(|l| *l as i32).collect();
            levels.sort_unstable();
            let mut lines: Vec<String> = Vec::new();
            for l in levels {
                if st.platforms_on(l).next().is_none() {
                    continue; // a level with no platform (the concourse) serves no line
                }
                let line = if st.railway_of(l) == "subway" { "BART" } else { "Muni Metro" };
                if !lines.iter().any(|x| x == line) {
                    lines.push(line.to_string());
                }
            }
            StationMark {
                name: st.name.clone(),
                outline: st.outline_points().iter().map(|p| [(p[0] * k) as f32, (p[1] * k) as f32]).collect(),
                entrances: st.entrances.iter().filter(|e| e.levels.contains(&0.0)).map(|e| [(e.x * k) as f32, (e.z * k) as f32]).collect(),
                lines,
            }
        })
        .collect()
}

/// Every rail way of the city file that runs underground, on the scaled plan.
fn rails(paths: &DataPaths, k: f64) -> Vec<RailWay> {
    match eo_landmarks::tram::underground_ways(&paths.repo_root) {
        Ok(ways) => ways
            .into_iter()
            .map(|w| RailWay { railway: w.railway, points: w.points.iter().map(|p| [(p[0] * k) as f32, (p[1] * k) as f32]).collect() })
            .collect(),
        Err(e) => {
            eprintln!("map: the underground railway's ways are not marked: {e:#}");
            Vec::new()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn world() -> (DataPaths, City) {
        let paths = DataPaths::discover().unwrap();
        let city = City::load(&paths).unwrap();
        (paths, city)
    }

    #[test]
    fn the_garage_marks_are_every_registry_garage_at_its_footprint() {
        let (_, city) = world();
        let k = eo_data::groundscale::scale();
        let marks = garages(&city, k);
        let records = eo_kit::garages::records().expect("the registry loads");
        assert_eq!(marks.len(), 154, "every garage of the registry (sf-garages.NOTICE.txt)");
        assert_eq!(marks.len(), records.len());
        // The registry's own tally: 103 multi-storey, 8 rooftop, 7 underground, 36 unknown.
        let mut count: std::collections::BTreeMap<&str, usize> = Default::default();
        for g in &marks {
            *count.entry(g.kind.as_str()).or_default() += 1;
        }
        assert_eq!(count.get("multi-storey"), Some(&103));
        assert_eq!(count.get("rooftop"), Some(&8));
        assert_eq!(count.get("underground"), Some(&7));
        assert_eq!(count.get("unknown"), Some(&36));
        // The Fifth and Mission garage (833 Mission St) is marked at its own building, named.
        let fifth = marks.iter().find(|g| g.name.as_deref() == Some("Fifth and Mission Garage")).expect("833 Mission St");
        assert_eq!(fifth.capacity, Some(2585));
        let b = city.buildings.iter().find(|b| b.id == "156123224").expect("the building");
        let n = b.ring.len() as f32;
        let c = b.ring.iter().fold([0.0, 0.0], |a, p| [a[0] + p[0] / n, a[1] + p[1] / n]);
        assert!((fifth.at[0] - c[0]).abs() < 1e-3 && (fifth.at[1] - c[1]).abs() < 1e-3, "at its footprint's centre: {:?} vs {c:?}", fifth.at);
        // Its registry centroid is that same footprint.
        let r = records.iter().find(|r| r.key == "156123224").expect("the record");
        assert!((r.centroid[0] - c[0] as f64).abs() < 1.0 && (r.centroid[1] - c[1] as f64).abs() < 1.0, "the registry's centroid {:?} vs {c:?}", r.centroid);
        // The one garage the merged city no longer carries (its record is superseded by the footprint
        // pack) is still marked, at the registry's own centroid.
        let ids: std::collections::HashSet<&str> = city.buildings.iter().map(|b| b.id.as_str()).collect();
        let gone: Vec<&eo_kit::garages::Record> = records.iter().filter(|g| !ids.contains(g.key.as_str())).collect();
        assert_eq!(gone.len(), 1, "one superseded record: {:?}", gone.iter().map(|g| &g.key).collect::<Vec<_>>());
        let at = [(gone[0].centroid[0] * k) as f32, (gone[0].centroid[1] * k) as f32];
        assert!(marks.iter().any(|m| m.at == at), "marked at the registry's centroid {at:?}");
    }

    #[test]
    fn the_station_marks_are_the_plan_s_stations_with_their_entrances() {
        let marks = stations(eo_data::groundscale::scale());
        assert_eq!(marks.len(), eo_landmarks::subway::stations().unwrap().len());
        let e = marks.iter().find(|s| s.name == "Embarcadero").expect("Embarcadero");
        assert_eq!(e.lines, ["BART", "Muni Metro"], "deepest first: the BART platform, then Muni Metro's");
        assert_eq!(e.entrances.len(), 7, "six street entrances and the lift");
        assert!(e.outline.len() >= 3 && e.outline.first() != e.outline.last(), "the box, open: the mesh closes it");
    }

    #[test]
    fn the_rail_marks_are_every_underground_way_of_the_city_file() {
        let (paths, _) = world();
        let ways = rails(&paths, eo_data::groundscale::scale());
        let table = eo_landmarks::tram::tunnel_ways().unwrap();
        assert_eq!(ways.len(), table.len(), "every way of the underground table (98)");
        assert!(ways.iter().all(|w| w.points.len() >= 2));
        let mut kinds: std::collections::BTreeMap<&str, usize> = Default::default();
        for w in &ways {
            *kinds.entry(w.railway.as_str()).or_default() += 1;
        }
        assert_eq!(kinds.get("subway"), Some(&23), "BART's ways");
        assert_eq!(kinds.get("light_rail"), Some(&67), "Muni's");
        assert_eq!(kinds.get("rail"), Some(&8));
    }
}
