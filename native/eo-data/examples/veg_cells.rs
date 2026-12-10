//! (V0) Writes the vegetation cell layers (`eo_data::veg_cells`) and, where the lidar layer is
//! cooked, a table of the cells the lidar saw whole, every layer side by side.
//!
//! ```text
//! cargo run --release -p eo-data --example veg_cells -- --out <dir> [--lidar <file>]
//! ```
//!
//! `--lidar` reads that lidar layer (eo-hills `cook cells --out <file>`) instead of
//! `<cache>/hills/veg-cells-lidar-v1.json` (`EO_VEG_CELLS_LIDAR`). Writes
//! `veg-cells-<layer>-v1.json` for each layer read from the repository, and `veg-cells.md`.

use anyhow::{Context, Result, bail};
use eo_data::veg_cells::{self, CellKey};
use std::fmt::Write as _;
use std::path::PathBuf;

/// A lidar cell counts as seen whole from this share of its area observed.
const WHOLE: f64 = 0.9;

fn main() -> Result<()> {
    let (mut out, mut lidar) = (None, veg_cells::lidar_path());
    let mut it = std::env::args().skip(1);
    while let Some(a) = it.next() {
        match a.as_str() {
            "--out" => out = Some(PathBuf::from(it.next().context("--out needs a folder")?)),
            "--lidar" => lidar = PathBuf::from(it.next().context("--lidar needs a file")?),
            _ => bail!("usage: veg_cells --out <dir> [--lidar <file>]"),
        }
    }
    let out = out.context("--out <dir>")?;
    std::fs::create_dir_all(&out)?;
    let paths = eo_data::DataPaths::discover()?;
    let layers = vec![veg_cells::inventory(&paths)?, veg_cells::worldcover(&paths)?, veg_cells::ggp_crowns(&paths)?, veg_cells::lidar(&lidar)];
    let mut md = String::from("# Vegetation per 100 m cell (V0)\n\n| layer | state | cells | inputs |\n|---|---|---|---|\n");
    for l in &layers {
        let state = match &l.status {
            veg_cells::Status::Ready => "ready".to_string(),
            veg_cells::Status::Pending { reason } => format!("pending: {reason}"),
        };
        writeln!(md, "| {} | {state} | {} | {} |", l.name, l.cells.len(), l.inputs.len())?;
        if l.name != "lidar" {
            std::fs::write(out.join(format!("veg-cells-{}-v1.json", l.name)), l.to_json()?)?;
        }
    }
    let by = |n: &str| layers.iter().find(|l| l.name == n).unwrap();
    let (lid, inv, wc, ggp) = (by("lidar"), by("inventory"), by("worldcover"), by("ggp-crowns"));
    if lid.is_ready() {
        let f = |v: Option<f64>, k: f64| v.map_or("-".into(), |v| format!("{:.0}", v * k));
        let g = |v: Option<f64>| v.map_or("-".into(), |v| format!("{v:.1}"));
        md += &format!("\nCells the lidar observed at least {:.0} % of, each layer's cover (%), canopy height p50 / p95 (m) and stems a hectare. Lidar stems are segmented crowns (a lower bound); the inventory is the street-tree list. Lidar method: {}\n\n", 100.0 * WHOLE, lid.method);
        md += "| cell (i, j) | centre x, z m | in greens % | lidar cover | lidar h p50 / p95 | lidar stems/ha | WorldCover tree % | GGP crowns cover | GGP h p50 / p95 | GGP stems/ha | inventory stems/ha | inventory h p50 |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n";
        let (mut n, mut gap_wc, mut gap_ggp) = (0usize, vec![], vec![]);
        for r in lid.cells.iter().filter(|r| r.stats.observed.is_some_and(|o| o >= WHOLE)) {
            let k = CellKey { i: r.i, j: r.j };
            let s = &r.stats;
            let c = k.centre();
            let w = wc.cell(k);
            let p = ggp.cell(k);
            let v = inv.cell(k);
            if let (Some(a), Some(b)) = (s.cover, w.and_then(|w| w.cover)) {
                gap_wc.push(100.0 * (b - a));
            }
            if let (Some(a), Some(b)) = (s.cover, p.and_then(|p| p.cover)) {
                gap_ggp.push(100.0 * (b - a));
            }
            writeln!(
                md,
                "| ({}, {}) | {:.0}, {:.0} | {} | {} | {} / {} | {} | {} | {} | {} / {} | {} | {} | {} |",
                r.i,
                r.j,
                c[0],
                c[1],
                f(s.inside, 100.0),
                f(s.cover, 100.0),
                g(s.h_p50),
                g(s.h_p95),
                f(s.stems_per_ha(), 1.0),
                f(w.and_then(|w| w.cover), 100.0),
                f(p.and_then(|p| p.cover), 100.0),
                g(p.and_then(|p| p.h_p50)),
                g(p.and_then(|p| p.h_p95)),
                f(p.and_then(|p| p.stems_per_ha()), 1.0),
                f(v.and_then(|v| v.stems_per_ha()), 1.0),
                g(v.and_then(|v| v.h_p50)),
            )?;
            n += 1;
        }
        let med = |v: &mut Vec<f64>| {
            v.sort_by(f64::total_cmp);
            veg_cells::quantile(v, 0.5)
        };
        md += &format!(
            "\n{n} cells. Cover gap against the lidar (points, median): WorldCover {} over {} cells; GGP crowns {} over {} cells.\n",
            g(med(&mut gap_wc)),
            gap_wc.len(),
            g(med(&mut gap_ggp)),
            gap_ggp.len()
        );
    }
    std::fs::write(out.join("veg-cells.md"), &md)?;
    eprintln!("wrote {} layers and veg-cells.md to {}", layers.iter().filter(|l| l.name != "lidar").count(), out.display());
    Ok(())
}
