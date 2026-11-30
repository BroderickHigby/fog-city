//! `eo-structures` M6 Handoff Contract (coordinated byte-for-byte with `@highways` #13).
//!
//! Exports `CorridorSectionSpec`, `GoreJoinSpec`, and `LowerClearanceZone` so
//! `eo-structures` can consume `eo-streetscape` S2 highway/bridge/tunnel/ramp
//! cross-sections, merge/diverge gores, and lower-deck clearance envelopes directly.

use crate::geom2d::P2;
use crate::network::{CleanedNetwork, JunctionKind, LevelKind};
use crate::section::{CorridorSection, StripKind};
use eo_data::standards::Rulebook;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum StructureRegime {
    Ground,
    Deck,
    Tunnel,
    CutAndCover,
    Below,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum StructureBarrierKind {
    None,
    ConcreteType60,
    Guardrail,
    Parapet,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum GoreKind {
    Merge,
    Diverge,
    TollFunnel,
    BridgeTunnelPortal,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SectionLane {
    pub lane_id: u64,
    pub lateral_center_m: f64,
    pub width_m: f64,
    pub dir: i8,
    pub role: u8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SectionStation {
    pub s_m: f64,
    pub half_left_m: f64,
    pub half_right_m: f64,
    pub crown_m: f64,
    pub cross_fall: f64,
    pub lanes: Vec<SectionLane>,
    pub shoulder_left_m: f64,
    pub shoulder_right_m: f64,
    pub barrier_left: StructureBarrierKind,
    pub barrier_right: StructureBarrierKind,
    pub walkway_left_m: f64,
    pub walkway_right_m: f64,
    pub min_headroom_m: f64,
    pub max_bank_slope: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CorridorSectionSpec {
    pub way_id: String,
    pub corridor_id: u64,
    pub level_id: i8,
    pub regime: StructureRegime,
    pub driving_side_sign: i8,
    pub stations: Vec<SectionStation>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GoreJoinSpec {
    pub node_id: u64,
    pub level_id: i8,
    pub major_way: String,
    pub minor_way: String,
    pub kind: GoreKind,
    pub gore_nose_xz: P2,
    pub taper_start_s: f64,
    pub taper_end_s: f64,
    pub shared_seam_y: Option<f64>,
    pub abutment_cross_profile: Vec<[f64; 2]>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LowerClearanceZone {
    pub level_id: i8,
    pub polygon_xz: Vec<P2>,
    pub surface_y: f64,
    pub required_headroom_m: f64,
    pub forbid_columns: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct StructuresHandoff {
    pub corridors: Vec<CorridorSectionSpec>,
    pub gores: Vec<GoreJoinSpec>,
    pub lower_clearance_zones: Vec<LowerClearanceZone>,
}

/// Export `CorridorSectionSpec` and `GoreJoinSpec` from S1-S2 for `eo-structures`.
pub fn build_structures_handoff(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    rb: &Rulebook,
) -> anyhow::Result<StructuresHandoff> {
    let cross_fall = rb.carriageway_cross_slope()?;
    let headroom_fwy = rb.headroom_freeway()?;
    let headroom_loc = rb.headroom_local()?;
    let max_bank_slope = rb.ramp_running_slope_max()?;
    let side_sign = rb.driving_side().sign_i8();

    let mut handoff = StructuresHandoff::default();
    for (c, sec) in net.corridors.iter().zip(sections) {
        let regime = match c.level_kind {
            LevelKind::Ground => StructureRegime::Ground,
            LevelKind::BridgeDeck | LevelKind::Ramp => StructureRegime::Deck,
            LevelKind::TunnelBore => StructureRegime::Tunnel,
            LevelKind::CutAndCover => StructureRegime::CutAndCover,
        };
        let headroom = if c.is_motorway_or_ramp() { headroom_fwy } else { headroom_loc };
        let barrier = if c.is_motorway_or_ramp() {
            StructureBarrierKind::ConcreteType60
        } else {
            StructureBarrierKind::None
        };
        let len = c.length();
        let sample_ss = if sec.tapers.is_empty() {
            vec![0.0, len]
        } else {
            vec![0.0, len * 0.25, len * 0.5, len * 0.75, len]
        };

        let sh_l: f64 = sec
            .strips
            .iter()
            .filter(|s| s.kind == StripKind::EmergencyShoulder && s.center_u() < 0.0)
            .map(|s| s.width())
            .sum();
        let sh_r: f64 = sec
            .strips
            .iter()
            .filter(|s| s.kind == StripKind::EmergencyShoulder && s.center_u() >= 0.0)
            .map(|s| s.width())
            .sum();

        let lanes: Vec<SectionLane> = sec
            .strips
            .iter()
            .filter(|s| s.kind.is_drivable_motor_lane())
            .map(|s| SectionLane {
                lane_id: crate::stable_id("lane", &format!("{}:{}", c.id, s.ordinal)),
                lateral_center_m: s.center_u(),
                width_m: s.width(),
                dir: s.direction,
                role: s.role.map(|r| r as u8).unwrap_or(0),
            })
            .collect();

        let stations = sample_ss
            .into_iter()
            .map(|s_m| {
                let hl = sec.carriageway_half_left_at(s_m);
                let hr = sec.carriageway_half_right_at(s_m);
                let crown_m = cross_fall * hl.max(hr);
                SectionStation {
                    s_m,
                    half_left_m: hl,
                    half_right_m: hr,
                    crown_m,
                    cross_fall,
                    lanes: lanes.clone(),
                    shoulder_left_m: sh_l,
                    shoulder_right_m: sh_r,
                    barrier_left: barrier,
                    barrier_right: barrier,
                    walkway_left_m: sec.walk_left_m,
                    walkway_right_m: sec.walk_right_m,
                    min_headroom_m: headroom,
                    max_bank_slope,
                }
            })
            .collect();

        handoff.corridors.push(CorridorSectionSpec {
            way_id: c.source_way_ids.first().cloned().unwrap_or_default(),
            corridor_id: c.id,
            level_id: c.level_id,
            regime,
            driving_side_sign: side_sign,
            stations,
        });
    }

    // Export GoreJoinSpecs for merge/diverge clusters and bridge<->tunnel portal joints.
    for cl in &net.clusters {
        if matches!(cl.kind, JunctionKind::MergeGore | JunctionKind::DivergeGore) && cl.legs.len() >= 2 {
            let major = &net.corridors[cl.legs[0].corridor_idx];
            let minor = &net.corridors[cl.legs[1].corridor_idx];
            let half = sections[cl.legs[0].corridor_idx].max_carriage_half();
            let crown = cross_fall * half;
            handoff.gores.push(GoreJoinSpec {
                node_id: cl.id,
                level_id: cl.level_id,
                major_way: major.source_way_ids.first().cloned().unwrap_or_default(),
                minor_way: minor.source_way_ids.first().cloned().unwrap_or_default(),
                kind: if cl.kind == JunctionKind::MergeGore { GoreKind::Merge } else { GoreKind::Diverge },
                gore_nose_xz: cl.center,
                taper_start_s: 0.0,
                taper_end_s: rb.taper_turn_bay_urban()?,
                shared_seam_y: None,
                abutment_cross_profile: vec![[-half, 0.0], [0.0, crown], [half, 0.0]],
            });
        } else if cl.legs.len() == 2 {
            let a = &net.corridors[cl.legs[0].corridor_idx];
            let b = &net.corridors[cl.legs[1].corridor_idx];
            let is_portal = (a.level_kind == LevelKind::TunnelBore) != (b.level_kind == LevelKind::TunnelBore);
            if is_portal {
                let half = sections[cl.legs[0].corridor_idx].max_carriage_half();
                let crown = cross_fall * half;
                handoff.gores.push(GoreJoinSpec {
                    node_id: cl.id,
                    level_id: cl.level_id,
                    major_way: a.source_way_ids.first().cloned().unwrap_or_default(),
                    minor_way: b.source_way_ids.first().cloned().unwrap_or_default(),
                    kind: GoreKind::BridgeTunnelPortal,
                    gore_nose_xz: cl.center,
                    taper_start_s: 0.0,
                    taper_end_s: 0.0,
                    shared_seam_y: None,
                    abutment_cross_profile: vec![[-half, 0.0], [0.0, crown], [half, 0.0]],
                });
            }
        }
    }

    // Cross-level portal/abutment transitions: `clean_network` isolates clusters by `level_id`,
    // so a TunnelBore (level -1) meeting a Ground/BridgeDeck approach (level 0/+1) forms two
    // colocated endpoint clusters; emit a `BridgeTunnelPortal` GoreJoinSpec at their shared seam.
    let is_tunnel = |k: LevelKind| matches!(k, LevelKind::TunnelBore | LevelKind::CutAndCover);
    for i in 0..net.clusters.len() {
        let ca = &net.clusters[i];
        if ca.legs.len() != 1 {
            continue;
        }
        let corr_a = &net.corridors[ca.legs[0].corridor_idx];
        for j in (i + 1)..net.clusters.len() {
            let cb = &net.clusters[j];
            if cb.legs.len() != 1 || ca.level_id == cb.level_id {
                continue;
            }
            let d = (ca.center[0] - cb.center[0]).hypot(ca.center[1] - cb.center[1]);
            if d > 0.5 {
                continue;
            }
            let corr_b = &net.corridors[cb.legs[0].corridor_idx];
            if is_tunnel(corr_a.level_kind) != is_tunnel(corr_b.level_kind) {
                let half = sections[ca.legs[0].corridor_idx]
                    .max_carriage_half()
                    .max(sections[cb.legs[0].corridor_idx].max_carriage_half());
                let crown = cross_fall * half;
                handoff.gores.push(GoreJoinSpec {
                    node_id: ca.id,
                    level_id: corr_a.level_id.min(corr_b.level_id),
                    major_way: corr_a.source_way_ids.first().cloned().unwrap_or_default(),
                    minor_way: corr_b.source_way_ids.first().cloned().unwrap_or_default(),
                    kind: GoreKind::BridgeTunnelPortal,
                    gore_nose_xz: ca.center,
                    taper_start_s: 0.0,
                    taper_end_s: 0.0,
                    shared_seam_y: None,
                    abutment_cross_profile: vec![[-half, 0.0], [0.0, crown], [half, 0.0]],
                });
            }
        }
    }

    Ok(handoff)
}
