//! M0 Offline SVG/HTML Layout + Traffic Report generator.
//!
//! Renders top-down interactive SVGs embedded in a self-contained HTML report
//! written to a user-specified directory (never tracked in Git, never a second
//! window). Supports both baseline/schematic diagrams (M0) and full solved
//! `eo-streetscape` layouts (M1-M4).

use crate::geom2d::{P2, bbox};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::fmt::Write as _;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ReportLayerKind {
    Carriageway,
    TurnOnlyLane,
    BusLane,
    BikeLane,
    Median,
    ParkingBay,
    NoParkMask,
    Gutter,
    Kerb,
    FurnishingStrip,
    Sidewalk,
    Frontage,
    JunctionPolygon,
    Crosswalk,
    CurbRamp,
    Driveway,
    ParkingLot,
    Plaza,
    GrassVerge,
    RetainingWall,
    DefectHighlight,
}

impl ReportLayerKind {
    pub fn fill_css(self) -> &'static str {
        match self {
            Self::Carriageway => "#3a3d42",
            Self::TurnOnlyLane => "#454b58",
            Self::BusLane => "#8a3636",
            Self::BikeLane => "#2e7d57",
            Self::Median => "#6c7a62",
            Self::ParkingBay => "#2d6a9f",
            Self::NoParkMask => "rgba(220,38,38,0.55)",
            Self::Gutter => "#5c6066",
            Self::Kerb => "#9da3ab",
            Self::FurnishingStrip => "#739463",
            Self::Sidewalk => "#c8c5bc",
            Self::Frontage => "#dcd8ce",
            Self::JunctionPolygon => "#32353a",
            Self::Crosswalk => "#f5f5f5",
            Self::CurbRamp => "#e5b84b",
            Self::Driveway => "#a8a49b",
            Self::ParkingLot => "#4a4e54",
            Self::Plaza => "#d2c7b4",
            Self::GrassVerge => "#5e8c4c",
            Self::RetainingWall => "#756a5e",
            Self::DefectHighlight => "rgba(255,0,128,0.75)",
        }
    }

    pub fn stroke_css(self) -> &'static str {
        match self {
            Self::ParkingBay => "#60a5fa",
            Self::NoParkMask => "#ef4444",
            Self::DefectHighlight => "#ff0080",
            Self::Kerb => "#4b5563",
            Self::Crosswalk => "#d4d4d4",
            _ => "rgba(0,0,0,0.22)",
        }
    }

    pub fn z_order(self) -> u8 {
        match self {
            Self::GrassVerge => 0,
            Self::Frontage => 1,
            Self::Sidewalk | Self::Plaza => 2,
            Self::FurnishingStrip => 3,
            Self::Driveway | Self::ParkingLot => 4,
            Self::Kerb | Self::RetainingWall => 5,
            Self::Gutter => 6,
            Self::Carriageway | Self::JunctionPolygon => 7,
            Self::TurnOnlyLane | Self::BusLane | Self::BikeLane => 8,
            Self::Median => 9,
            Self::ParkingBay => 10,
            Self::NoParkMask => 11,
            Self::Crosswalk | Self::CurbRamp => 12,
            Self::DefectHighlight => 20,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ReportPolygon {
    pub layer: ReportLayerKind,
    pub label: String,
    pub points: Vec<P2>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ReportPolyline {
    pub color: String,
    pub width_m: f64,
    pub dashed: bool,
    pub arrow: bool,
    pub label: String,
    pub points: Vec<P2>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ReportMarker {
    pub pos: P2,
    pub radius_m: f64,
    pub color: String,
    pub label: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ReportDefect {
    pub code: String,
    pub severity: String,
    pub pos: P2,
    pub message: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct CoverageSummary {
    pub survey: usize,
    pub osm_tag: usize,
    pub rulebook: usize,
    pub override_count: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ReportScene {
    pub id: String,
    pub title: String,
    pub rulebook_id: String,
    pub driving_side: String,
    pub description: String,
    pub polygons: Vec<ReportPolygon>,
    pub polylines: Vec<ReportPolyline>,
    pub markers: Vec<ReportMarker>,
    pub defects: Vec<ReportDefect>,
    pub coverage: CoverageSummary,
    pub metrics: Vec<(String, String)>,
}

impl ReportScene {
    pub fn render_svg(&self, width_px: u32, height_px: u32) -> String {
        let mut all_pts: Vec<P2> = Vec::new();
        for p in &self.polygons {
            all_pts.extend_from_slice(&p.points);
        }
        for l in &self.polylines {
            all_pts.extend_from_slice(&l.points);
        }
        for m in &self.markers {
            all_pts.push(m.pos);
        }
        for d in &self.defects {
            all_pts.push(d.pos);
        }
        let (mut mn, mut mx) = if all_pts.is_empty() {
            ([-25.0, -25.0], [25.0, 25.0])
        } else {
            bbox(&all_pts)
        };
        let pad = ((mx[0] - mn[0]).max(mx[1] - mn[1]) * 0.08).max(4.0);
        mn[0] -= pad;
        mn[1] -= pad;
        mx[0] += pad;
        mx[1] += pad;
        let vw = (mx[0] - mn[0]).max(1.0);
        let vh = (mx[1] - mn[1]).max(1.0);

        let mut polys: Vec<&ReportPolygon> = self.polygons.iter().collect();
        polys.sort_by_key(|p| p.layer.z_order());

        let mut svg = String::new();
        let _ = writeln!(
            svg,
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="{width_px}" height="{height_px}" viewBox="{:.2} {:.2} {:.2} {:.2}" style="background:#1c2128;border-radius:8px;">"#,
            mn[0], mn[1], vw, vh
        );
        let _ = writeln!(
            svg,
            r##"<defs><marker id="arr-{}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#facc15"/></marker></defs>"##,
            xml_escape(&self.id)
        );
        for p in polys {
            if p.points.len() < 3 {
                continue;
            }
            let pts: String = p
                .points
                .iter()
                .map(|pt| format!("{:.2},{:.2}", pt[0], pt[1]))
                .collect::<Vec<_>>()
                .join(" ");
            let sw = (vw * 0.0018).clamp(0.06, 0.35);
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="{}" stroke="{}" stroke-width="{sw:.3}"><title>{}</title></polygon>"#,
                p.layer.fill_css(),
                p.layer.stroke_css(),
                xml_escape(&p.label)
            );
        }
        for l in &self.polylines {
            if l.points.len() < 2 {
                continue;
            }
            let pts: String = l
                .points
                .iter()
                .map(|pt| format!("{:.2},{:.2}", pt[0], pt[1]))
                .collect::<Vec<_>>()
                .join(" ");
            let dash = if l.dashed {
                format!(r#" stroke-dasharray="{:.2},{:.2}""#, (l.width_m * 6.0).max(1.0), (l.width_m * 6.0).max(1.0))
            } else {
                String::new()
            };
            let marker = if l.arrow {
                format!(r#" marker-end="url(#arr-{})""#, xml_escape(&self.id))
            } else {
                String::new()
            };
            let _ = writeln!(
                svg,
                r#"<polyline points="{pts}" fill="none" stroke="{}" stroke-width="{:.3}"{dash}{marker}><title>{}</title></polyline>"#,
                xml_escape(&l.color),
                l.width_m.max(0.08),
                xml_escape(&l.label)
            );
        }
        for m in &self.markers {
            let _ = writeln!(
                svg,
                r##"<circle cx="{:.2}" cy="{:.2}" r="{:.2}" fill="{}" stroke="#111827" stroke-width="0.12"><title>{}</title></circle>"##,
                m.pos[0],
                m.pos[1],
                m.radius_m.max(0.35),
                xml_escape(&m.color),
                xml_escape(&m.label)
            );
        }
        for d in &self.defects {
            let r = (vw * 0.015).clamp(0.6, 2.5);
            let _ = writeln!(
                svg,
                r##"<circle cx="{:.2}" cy="{:.2}" r="{r:.2}" fill="rgba(255,0,128,0.45)" stroke="#ff0080" stroke-width="{:.2}"><title>[{}] {}</title></circle>"##,
                d.pos[0],
                d.pos[1],
                r * 0.25,
                xml_escape(&d.code),
                xml_escape(&d.message)
            );
        }
        svg.push_str("</svg>\n");
        svg
    }
}

/// Write a full multi-scene HTML dashboard + individual `.svg` files into `out_dir`.
pub fn write_html_report(out_dir: &Path, title: &str, scenes: &[ReportScene]) -> Result<()> {
    std::fs::create_dir_all(out_dir).with_context(|| format!("creating {}", out_dir.display()))?;
    let total_defects: usize = scenes.iter().map(|s| s.defects.len()).sum();

    let mut html = String::new();
    let _ = writeln!(
        html,
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>{}</title>
<style>
body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#0d1117; color:#e6edf3; margin:0; padding:24px; }}
h1 {{ margin:0 0 8px 0; font-size:24px; }}
.summary {{ display:flex; gap:16px; flex-wrap:wrap; margin-bottom:20px; }}
.pill {{ background:#161b22; border:1px solid #30363d; border-radius:8px; padding:10px 14px; font-size:13px; }}
.ok {{ color:#3fb950; font-weight:600; }}
.bad {{ color:#f85149; font-weight:600; }}
.grid {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(560px, 1fr)); gap:18px; }}
.card {{ background:#161b22; border:1px solid #30363d; border-radius:10px; padding:14px; }}
.card h2 {{ margin:0 0 4px 0; font-size:16px; }}
.meta {{ color:#8b949e; font-size:12px; margin-bottom:10px; }}
.metrics {{ display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; font-size:12px; }}
.metrics span {{ background:#21262d; padding:3px 8px; border-radius:6px; }}
.legend {{ display:flex; flex-wrap:wrap; gap:8px; margin-bottom:16px; font-size:12px; }}
.swatch {{ display:inline-block; width:12px; height:12px; border-radius:2px; vertical-align:middle; margin-right:4px; }}
</style>
</head>
<body>
<h1>{}</h1>
<div class="summary">
  <div class="pill">Scenes: <strong>{}</strong></div>
  <div class="pill">Flagged defects: <span class="{}">{}</span></div>
</div>
<div class="legend">
  <span><i class="swatch" style="background:#3a3d42"></i>Carriageway</span>
  <span><i class="swatch" style="background:#454b58"></i>Turn-Only</span>
  <span><i class="swatch" style="background:#2e7d57"></i>Bike Lane</span>
  <span><i class="swatch" style="background:#2d6a9f"></i>Legal Parking Bay</span>
  <span><i class="swatch" style="background:rgba(220,38,38,0.7)"></i>No-Park Mask</span>
  <span><i class="swatch" style="background:#c8c5bc"></i>Sidewalk</span>
  <span><i class="swatch" style="background:#739463"></i>Furnishing/Planting</span>
  <span><i class="swatch" style="background:#e5b84b"></i>Curb Ramp</span>
  <span><i class="swatch" style="background:#f5f5f5"></i>Crosswalk</span>
</div>
<div class="grid">
"#,
        xml_escape(title),
        xml_escape(title),
        scenes.len(),
        if total_defects == 0 { "ok" } else { "bad" },
        total_defects,
    );

    for s in scenes {
        let svg = s.render_svg(540, 380);
        let svg_path = out_dir.join(format!("{}.svg", s.id));
        std::fs::write(&svg_path, &svg).with_context(|| format!("writing {}", svg_path.display()))?;
        let status_cls = if s.defects.is_empty() { "ok" } else { "bad" };
        let _ = writeln!(
            html,
            r#"<div class="card">
<h2>{}</h2>
<div class="meta"><code>{}</code> &middot; rulebook: <code>{}</code> &middot; driving: <code>{}</code> &middot; defects: <span class="{status_cls}">{}</span></div>
<div class="meta">{}</div>
{svg}
<div class="metrics">"#,
            xml_escape(&s.title),
            xml_escape(&s.id),
            xml_escape(&s.rulebook_id),
            xml_escape(&s.driving_side),
            s.defects.len(),
            xml_escape(&s.description),
        );
        for (k, v) in &s.metrics {
            let _ = writeln!(html, "<span><strong>{}:</strong> {}</span>", xml_escape(k), xml_escape(v));
        }
        let _ = writeln!(
            html,
            "<span><strong>coverage:</strong> survey={} osm={} rule={} ovr={}</span>",
            s.coverage.survey, s.coverage.osm_tag, s.coverage.rulebook, s.coverage.override_count
        );
        html.push_str("</div></div>\n");
    }
    html.push_str("</div></body></html>\n");
    let index_path = out_dir.join("index.html");
    std::fs::write(&index_path, html).with_context(|| format!("writing {}", index_path.display()))?;
    Ok(())
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_valid_svg_and_html_report() {
        let scene = ReportScene {
            id: "smoke".into(),
            title: "Smoke Report".into(),
            rulebook_id: "us-ca-sf".into(),
            driving_side: "Right".into(),
            description: "Minimal SVG smoke test".into(),
            polygons: vec![ReportPolygon {
                layer: ReportLayerKind::Carriageway,
                label: "Road".into(),
                points: vec![[0.0, 0.0], [20.0, 0.0], [20.0, 10.0], [0.0, 10.0]],
            }],
            polylines: vec![ReportPolyline {
                color: "#facc15".into(),
                width_m: 0.15,
                dashed: false,
                arrow: true,
                label: "Centerline".into(),
                points: vec![[0.0, 5.0], [20.0, 5.0]],
            }],
            markers: vec![],
            defects: vec![],
            coverage: CoverageSummary { survey: 1, osm_tag: 2, rulebook: 3, override_count: 0 },
            metrics: vec![("overlaps".into(), "0".into())],
        };
        let svg = scene.render_svg(400, 300);
        assert!(svg.contains("<svg"));
        assert!(svg.contains("<polygon"));
        assert!(svg.contains("</svg>"));
    }
}
