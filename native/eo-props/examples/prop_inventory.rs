//! PR1: the props inventory against the survey (see `eo_props::inventory`).
//!
//!   cargo run --release -p eo-props --example prop_inventory -- [--json out.json] [--md out.md]
//!       [--at LAT,LON,RADIUS_M] [threads]
//!
//! Plans every street tile of the city as the game does (street props v2 on, as in
//! eo-app), and counts per model: the instances placed citywide and inside the
//! corridor disc (`--at`, default the Ferry Building hero corridor, 300 m round
//! 37.7952, -122.3940), where their positions come from and what draws them. For
//! the furniture walk, per kind, the items each placement phase seated and how
//! many a survey marked as recorded. Every stand-in kind and every rule without a
//! source is listed, with its instance count.
use eo_props::furniture::Phase;
use eo_props::inventory::{self, DrawnAs, PositionSource};
use eo_props::{Model, PropsWorld};
use std::collections::BTreeMap;
use std::sync::Arc;

#[derive(Default, Clone)]
struct Tally {
    city: BTreeMap<u32, usize>,
    near: BTreeMap<u32, usize>,
    /// (kind id, phase, surveyed) -> (city, near)
    items: BTreeMap<(String, Phase, bool), (usize, usize)>,
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let opt = |k: &str| args.iter().position(|a| a == k).and_then(|i| args.get(i + 1)).cloned();
    let threads: usize = args.iter().filter_map(|a| a.parse().ok()).last().unwrap_or(6);
    let at: Vec<f64> = opt("--at").unwrap_or_else(|| "37.7952,-122.3940,300".into()).split(',').map(|s| s.parse().unwrap()).collect();
    eo_props::props_v2::set_street_props_v2(true);
    let t0 = std::time::Instant::now();
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let geo = eo_data::geo::GeoFrame::of_city(&city.meta);
    let c = geo.plan_xz(at[0], at[1]);
    let r2 = at[2] * at[2];
    let near = move |x: f64, z: f64| (x - c[0]).powi(2) + (z - c[1]).powi(2) <= r2;
    let w: Arc<PropsWorld> = Arc::new(eo_props::load_world(&paths).unwrap());
    eprintln!("world {:.1} s; corridor centre game ({:.0}, {:.0}) r {} m", t0.elapsed().as_secs_f64(), c[0], c[1], at[2]);
    let f = w.furniture().clone();
    let keys = w.tile_keys();
    let t1 = std::time::Instant::now();
    let chunk = keys.len().div_ceil(threads);
    let parts: Vec<Tally> = std::thread::scope(|s| {
        keys.chunks(chunk)
            .map(|ks| {
                let w = w.clone();
                s.spawn(move || {
                    let mut t = Tally::default();
                    for &k in ks {
                        for p in w.plan_tile(k).props {
                            *t.city.entry(p.model as u32).or_default() += 1;
                            if near(p.pos[0], p.pos[2]) {
                                *t.near.entry(p.model as u32).or_default() += 1;
                            }
                        }
                    }
                    t
                })
            })
            .collect::<Vec<_>>()
            .into_iter()
            .map(|h| h.join().unwrap())
            .collect()
    });
    eprintln!("{} tiles planned in {:.1} s", keys.len(), t1.elapsed().as_secs_f64());
    let mut t = Tally::default();
    for p in parts {
        for (k, v) in p.city {
            *t.city.entry(k).or_default() += v;
        }
        for (k, v) in p.near {
            *t.near.entry(k).or_default() += v;
        }
    }
    // the furniture items per phase (each ribbon's plan is cached by plan_tile above)
    for ei in 0..w.street.plan.entries.len() {
        let fe = f.entry(&w, ei);
        for it in &fe.items {
            let e = t.items.entry((f.kind_id(it.kind).to_string(), it.phase, it.surveyed)).or_default();
            e.0 += 1;
            if near(it.x, it.z) {
                e.1 += 1;
            }
        }
    }
    // ---- the table
    let mut rows = vec![];
    let (mut stand_city, mut stand_near, mut unsourced_city, mut unsourced_near) = (0usize, 0usize, 0usize, 0usize);
    for m in inventory::all_models() {
        let r = inventory::row(m);
        let (nc, nn) = (t.city.get(&(m as u32)).copied().unwrap_or(0), t.near.get(&(m as u32)).copied().unwrap_or(0));
        if r.drawn.is_stand_in() {
            stand_city += nc;
            stand_near += nn;
        }
        if matches!(r.position, PositionSource::UnsourcedRule(_)) {
            unsourced_city += nc;
            unsourced_near += nn;
        }
        rows.push(serde_json::json!({
            "model": format!("{m:?}"),
            "placed_city": nc,
            "placed_corridor": nn,
            "position_source": r.position.label(),
            "drawn_as": r.drawn.label(),
            "model_stand_in": r.drawn.is_stand_in(),
        }));
    }
    let mut items = vec![];
    for ((kind, phase, surveyed), (nc, nn)) in &t.items {
        let unsourced = matches!(phase, Phase::Walk | Phase::Corner) || (!*surveyed && matches!(phase, Phase::Observed));
        if unsourced {
            unsourced_city += nc;
            unsourced_near += nn;
        }
        let m = Model::from_furniture_kind(kind);
        let drawn = m.map(|m| inventory::row(m).drawn);
        items.push(serde_json::json!({
            "kind": kind,
            "phase": phase.name(),
            "surveyed": surveyed,
            "items_city": nc,
            "items_corridor": nn,
            "position_unsourced": unsourced,
            "drawn_as": drawn.map(DrawnAs::label),
        }));
    }
    let out = serde_json::json!({
        "what": "PR1 props inventory: per model, where its positions come from and what draws it (eo-props examples/prop_inventory.rs)",
        "corridor": { "lat": at[0], "lon": at[1], "radius_m": at[2], "game_xz": c },
        "street_props_v2": true,
        "tiles": keys.len(),
        "models": rows,
        "furniture_items": items,
        "stand_ins": {
            "model_stand_in_instances_city": stand_city,
            "model_stand_in_instances_corridor": stand_near,
            "unsourced_position_instances_city": unsourced_city,
            "unsourced_position_instances_corridor": unsourced_near,
        },
    });
    let text = serde_json::to_string_pretty(&out).unwrap();
    if let Some(p) = opt("--json") {
        std::fs::write(&p, &text).unwrap();
        eprintln!("wrote {p}");
    }
    if let Some(p) = opt("--md") {
        std::fs::write(&p, markdown(&out)).unwrap();
        eprintln!("wrote {p}");
    }
    println!("{}", serde_json::to_string_pretty(&out["stand_ins"]).unwrap());
    for r in out["models"].as_array().unwrap() {
        println!("{:<22} city {:>7}  corridor {:>5}  {} | {}", r["model"].as_str().unwrap(), r["placed_city"], r["placed_corridor"], r["drawn_as"].as_str().unwrap(), r["position_source"].as_str().unwrap());
    }
}

fn markdown(v: &serde_json::Value) -> String {
    let mut s = String::new();
    s.push_str("# Props inventory against the survey (PR1)\n\n");
    s.push_str("Generated by `cargo run --release -p eo-props --example prop_inventory -- --md <this file> --json <json>`; do not edit by hand.\n");
    s.push_str("Each model: where its positions come from, and what draws it. A **stand-in** is an instance drawn from code primitives with no measured reference, or placed by a rule with no recorded source. The plan's proof for PR1: these counts only fall.\n\n");
    let c = &v["corridor"];
    s.push_str(&format!("Corridor: {} m round {}, {} (the Ferry Building hero corridor). Tiles planned: {}. Street props v2 on (as in eo-app).\n\n", c["radius_m"], c["lat"], c["lon"], v["tiles"]));
    let st = &v["stand_ins"];
    s.push_str("| Stand-in count | City | Corridor |\n| --- | --- | --- |\n");
    s.push_str(&format!("| Instances drawn as a stand-in model | {} | {} |\n", st["model_stand_in_instances_city"], st["model_stand_in_instances_corridor"]));
    s.push_str(&format!("| Instances placed by a rule with no source | {} | {} |\n\n", st["unsourced_position_instances_city"], st["unsourced_position_instances_corridor"]));
    s.push_str("## Per model\n\n| Model | Placed (city) | Placed (corridor) | Drawn as | Positions from |\n| --- | --- | --- | --- | --- |\n");
    for r in v["models"].as_array().unwrap() {
        s.push_str(&format!("| {} | {} | {} | {} | {} |\n", r["model"].as_str().unwrap(), r["placed_city"], r["placed_corridor"], r["drawn_as"].as_str().unwrap(), r["position_source"].as_str().unwrap()));
    }
    s.push_str("\n## Furniture walk items, per kind and placement phase\n\n`surveyed`: the phase read a record for this item. Phases `walk` (the weighted walk: weights and gaps from the lost JS exporter's kind table) and `corner` (the hashed corner kit) have no recorded source.\n\n| Kind | Phase | Surveyed | Items (city) | Items (corridor) | Unsourced |\n| --- | --- | --- | --- | --- | --- |\n");
    for r in v["furniture_items"].as_array().unwrap() {
        s.push_str(&format!("| {} | {} | {} | {} | {} | {} |\n", r["kind"].as_str().unwrap(), r["phase"].as_str().unwrap(), r["surveyed"], r["items_city"], r["items_corridor"], if r["position_unsourced"] == true { "yes" } else { "" }));
    }
    s
}
