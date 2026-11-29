//! The street trees' sizes before and after the vegetation plan's V2 corrections, by species
//! row (`arbor::species`): the list trees joined to a DataSF record (`tree_survey`), sized as
//! shipped (`--tree-sizes`) and with `--allometry-fix --young-trees`, the commonest rows first.
//!
//!   cargo run --release -p eo-props --example tree_size_stats [rows]
//!
//! Prints, per row: joined trees, the median and 90th-percentile crown diameter and height
//! (metres) before and after, and how many trees changed. Markdown, for a report.
use std::collections::BTreeMap;
use std::sync::Arc;

use eo_props::arbor::species::SpeciesTable;
use eo_props::tree_survey::{JoinOptions, TreeJoin};

fn q(v: &mut [f32], p: f64) -> f32 {
    v.sort_by(|a, b| a.total_cmp(b));
    if v.is_empty() {
        return f32::NAN;
    }
    v[((v.len() - 1) as f64 * p).round() as usize]
}

fn main() {
    let rows: usize = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(20);
    let p = eo_data::DataPaths::discover().unwrap();
    let street = eo_props::load_street_world(&p).unwrap();
    let std = eo_props::Standards::load(&eo_data::CaStandards::load(&p).unwrap()).unwrap();
    let w = eo_props::PropsWorld::new(street, Arc::new(eo_props::JsProps::load().unwrap()), std);
    let t0 = std::time::Instant::now();
    let before = TreeJoin::new(&w, eo_data::tree_sizes::TreeSizes::load(&p).unwrap());
    let t1 = std::time::Instant::now();
    let after = TreeJoin::new_with(&w, eo_data::tree_sizes::TreeSizes::load(&p).unwrap(), JoinOptions { allometry_fix: true, young_trees: true });
    eprintln!("join {:.0} ms as shipped, {:.0} ms with the corrections (load and join)", (t1 - t0).as_secs_f64() * 1e3, t1.elapsed().as_secs_f64() * 1e3);
    let table = SpeciesTable::get().unwrap();
    // list tree -> row key
    let mut by: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
    for i in 0..before.record.len() {
        if let Some((row, _)) = before.species(i as u32).and_then(|s| table.of_name(s)) {
            by.entry(row.key.as_str()).or_default().push(i);
        }
    }
    let mut order: Vec<(&str, Vec<usize>)> = by.into_iter().collect();
    order.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then(a.0.cmp(b.0)));
    println!("| Species row | joined | sized | crown p50 before -> after (m) | crown p90 | height p50 | height p90 | changed |");
    println!("| --- | ---: | ---: | --- | --- | --- | --- | ---: |");
    for (key, ids) in order.iter().take(rows) {
        let sized: Vec<usize> = ids.iter().copied().filter(|&i| before.size[i].is_some() && after.size[i].is_some()).collect();
        let col = |j: &TreeJoin, k: usize| sized.iter().map(|&i| j.size[i].unwrap()[k]).collect::<Vec<f32>>();
        let (mut cb, mut ca, mut hb, mut ha) = (col(&before, 0), col(&after, 0), col(&before, 1), col(&after, 1));
        let changed = sized.iter().filter(|&&i| before.size[i] != after.size[i]).count();
        let pair = |b: &mut Vec<f32>, a: &mut Vec<f32>, p: f64| format!("{:.1} -> {:.1}", q(&mut b.clone(), p), q(&mut a.clone(), p));
        println!("| {key} | {} | {} | {} | {} | {} | {} | {changed} |", ids.len(), sized.len(), pair(&mut cb, &mut ca, 0.5), pair(&mut cb, &mut ca, 0.9), pair(&mut hb, &mut ha, 0.5), pair(&mut hb, &mut ha, 0.9));
    }
}
