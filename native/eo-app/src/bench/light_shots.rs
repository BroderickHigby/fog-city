//! Bench JSON stats helpers for lighting passes (`--probe-grid`, `--lit-fog`, `--light-shadows`).

use eo_render::Renderer;

/// The probe grid's numbers for the bench JSON (`--probe-grid`, only when attached).
pub fn probe_grid_json(renderer: &Renderer) -> serde_json::Value {
    let g = &renderer.probe_grid;
    let s = g.stats();
    let lv = g.level();
    serde_json::json!({
        "probes": lv.map(|l| l.probes), "slots": lv.map(|l| l.slots), "face_px": lv.map(|l| l.face), "levels": lv.map(|l| l.mips),
        "bytes": g.bytes(), "anchors": g.anchors(), "anchor_spacing_m": eo_render::probe_grid::ANCHOR_SPACING_M, "fade_s": eo_render::probe_grid::FADE_S,
        "captures": s.captures, "recaptures": s.recaptures, "faces": s.faces, "deferred": s.deferred, "restarted": s.restarted, "abandoned": s.abandoned,
        "frames_per_capture_last": s.last_capture_frames,
        "frames_per_capture_mean": if s.captures > 0 { s.capture_frames_sum as f64 / s.captures as f64 } else { 0.0 },
    })
}

/// (lighting) The light shadows' atlas and what they did over a run (the bench JSON; no GPU wait).
pub fn light_shadows_stats_json(renderer: &Renderer) -> serde_json::Value {
    let st = renderer.light_shadow.stats();
    serde_json::json!({
        "layout": st.layout.map(|l| serde_json::json!({ "lamps": l.lamps, "moving": l.moving, "headlights": l.heads, "columns": l.cols, "rows": l.rows, "atlas_px": l.atlas_px() })),
        "bytes": st.bytes, "frames": st.frames, "skipped": st.skipped,
        "new_maps_per_frame_max": eo_render::light_shadow::NEW_MAPS_PER_FRAME,
    })
}

pub fn lit_fog_json(renderer: &Renderer) -> serde_json::Value {
    let s = renderer.lit_fog.stats();
    serde_json::json!({ "level": s.level, "froxels": s.dims, "bytes": s.bytes, "frames": s.frames, "skipped": s.skipped })
}
