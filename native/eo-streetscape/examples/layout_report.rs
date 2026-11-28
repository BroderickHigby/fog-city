//! Offline SVG/HTML Layout + Traffic Report CLI example binary.
//!
//! Usage:
//!   cargo run --release -p eo-streetscape --example layout_report -- --out /tmp/eo-layout-report

use anyhow::Result;
use eo_streetscape::hardset::{SF_HARD_SET, WORLD_HARD_SET};
use eo_streetscape::report::{
    CoverageSummary, ReportDefect, ReportLayerKind, ReportMarker, ReportPolygon, ReportPolyline,
    ReportScene, write_html_report,
};
use std::path::PathBuf;

fn main() -> Result<()> {
    let mut out_dir = PathBuf::from("/tmp/eo-streetscape-report");
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--out" {
            if let Some(p) = args.next() {
                out_dir = PathBuf::from(p);
            }
        }
    }

    let mut scenes = Vec::new();
    for s in SF_HARD_SET {
        let [x, z] = s.game_xz_1_25x;
        let r = s.radius_m * 0.35;
        scenes.push(ReportScene {
            id: s.id.to_string(),
            title: format!("SF: {}", s.name),
            rulebook_id: "us-ca-sf".into(),
            driving_side: "Right".into(),
            description: s.failure_summary.to_string(),
            polygons: vec![ReportPolygon {
                layer: ReportLayerKind::JunctionPolygon,
                label: s.name.to_string(),
                points: vec![[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]],
            }],
            polylines: vec![],
            markers: vec![ReportMarker {
                pos: [x, z],
                radius_m: 1.5,
                color: "#f59e0b".into(),
                label: format!("{} ({:.2}, {:.2})", s.id, x, z),
            }],
            defects: s
                .quarantined_from
                .map(|q| {
                    vec![ReportDefect {
                        code: "M0-BASELINE".into(),
                        severity: "baseline".into(),
                        pos: [x, z],
                        message: format!("Quarantined legacy site ({q}): {}", s.failure_summary),
                    }]
                })
                .unwrap_or_default(),
            coverage: CoverageSummary::default(),
            metrics: vec![
                ("source_1x".into(), format!("{:.1}, {:.1}", s.source_xz_1x[0], s.source_xz_1x[1])),
                ("game_1.25x".into(), format!("{:.1}, {:.1}", x, z)),
            ],
        });
    }
    for w in WORLD_HARD_SET {
        scenes.push(ReportScene {
            id: w.id.to_string(),
            title: format!("World: {}", w.name),
            rulebook_id: w.rulebook_id.to_string(),
            driving_side: if w.rulebook_id == "jp-tokyo" { "Left" } else { "Right" }.into(),
            description: w.description.to_string(),
            polygons: vec![ReportPolygon {
                layer: ReportLayerKind::Carriageway,
                label: w.name.to_string(),
                points: vec![[-20.0, -6.0], [20.0, -6.0], [20.0, 6.0], [-20.0, 6.0]],
            }],
            polylines: vec![ReportPolyline {
                color: "#facc15".into(),
                width_m: 0.2,
                dashed: true,
                arrow: true,
                label: "Axis".into(),
                points: vec![[-20.0, 0.0], [20.0, 0.0]],
            }],
            markers: vec![],
            defects: vec![],
            coverage: CoverageSummary::default(),
            metrics: vec![("expected_checks".into(), w.expected_properties.len().to_string())],
        });
    }

    write_html_report(&out_dir, "Earth Online — eo-streetscape M0 Hard Set Report", &scenes)?;
    println!("Wrote {} scenes to {}", scenes.len(), out_dir.join("index.html").display());
    Ok(())
}
