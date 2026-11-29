//! Opt-in seeded living-city traffic incidents & post-crash NPC state machine.
//!
//! Strictly gated behind [`IncidentConfig::incidents`] (`--traffic-incidents`,
//! OFF by default) so baseline traffic preserves zero unintended collisions and
//! zero frame-time cost. Runs strictly on the single 60 Hz `eo-sim` clock with
//! deterministic [`Mulberry32`] seeding.

use crate::geom::{self, P2};
use crate::network::{LaneId, Network};
use crate::output::{KIND_AMBULANCE, KIND_POLICE, KIND_TOW_TRUCK};
use crate::rng::Mulberry32;
use crate::vehicles::Fleet;

/// Configuration for opt-in living-city incidents and emergency services.
/// All active flags default to `false` (strictly opt-in).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct IncidentConfig {
    /// `--traffic-incidents` / `--no-traffic-incidents` (default: `false`).
    pub incidents: bool,
    /// `--traffic-emergencies` / `--no-traffic-emergencies` (default: `false`).
    pub emergencies: bool,
    /// `--no-injury-fx` sets this to `false` (suppresses smoke/debris/injury visual cues).
    pub injury_fx: bool,
    /// Deterministic RNG seed for living-city incident scheduling.
    pub seed: u32,
    /// Upper bound on simultaneously active incidents per region.
    pub max_concurrent: usize,
    /// Mean seeded interval between ambient incidents when enabled (s).
    pub spawn_interval_s: f64,
}

impl Default for IncidentConfig {
    fn default() -> Self {
        Self {
            incidents: false,
            emergencies: false,
            injury_fx: true,
            seed: 1,
            max_concurrent: 2,
            spawn_interval_s: 45.0,
        }
    }
}

/// Typed traffic incident categories spawned by [`IncidentDirector`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum IncidentKind {
    MinorFenderBender,
    SevereCrash,
    MidRoadBreakdown,
    TemporaryLaneObstruction,
}

impl IncidentKind {
    /// Whether this incident requires police dispatch (traffic control / de-escalation).
    pub const fn needs_police(self, escalated: bool) -> bool {
        matches!(self, IncidentKind::SevereCrash) || escalated
    }

    /// Whether this incident requires ambulance / EMS dispatch.
    pub const fn needs_ambulance(self) -> bool {
        matches!(self, IncidentKind::SevereCrash)
    }

    /// Whether this incident requires a tow / clearance unit to reopen the lane.
    pub const fn needs_tow(self) -> bool {
        matches!(
            self,
            IncidentKind::SevereCrash | IncidentKind::MidRoadBreakdown | IncidentKind::TemporaryLaneObstruction
        )
    }
}

/// Deterministic post-crash / breakdown NPC state machine.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum IncidentNpcState {
    InVehicle,
    CheckingDoorClearance,
    ExitingVehicle,
    InspectingDamage,
    Confronting,
    CallingDispatch,
    EscalatedAltercation,
    DazedInjured,
    WaitingForResponders,
    DeEscalated,
    Triaged,
    Cleared,
}

/// One driver or witness NPC attached to an active traffic incident.
#[derive(Clone, Debug, PartialEq)]
pub struct IncidentNpc {
    pub npc_id: u32,
    pub vehicle_id: u32,
    pub pos: P2,
    pub yaw: f64,
    pub state: IncidentNpcState,
    pub state_timer_s: f64,
    pub injured: bool,
    pub escalated: bool,
}

/// Active carriageway lane obstruction read by upstream traffic for dynamic bypass
/// and by [`crate::emergency::EmergencyDirector`] for scene clearance.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LaneBlockage {
    pub incident_id: u32,
    pub lane: LaneId,
    pub arc_start: f64,
    pub arc_end: f64,
    pub pos: P2,
    pub level: i8,
    pub smoke_fx: bool,
    pub debris_fx: bool,
    pub cleared: bool,
}

/// Typed spatial audio events emitted on incident transitions (consumed by `eo-audio`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum IncidentAudioEvent {
    CrashImpact { pos: P2, severe: bool },
    TireScreech { pos: P2 },
    HazardBeep { pos: P2 },
    DriverArgument { pos: P2, escalated: bool },
    SirenActive { pos: P2, kind: u16 },
    SceneCleared { pos: P2 },
}

/// Dispatch requirements emitted when an incident requests emergency response.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DispatchNeed {
    pub incident_id: u32,
    pub lane: LaneId,
    pub needs_police: bool,
    pub needs_ambulance: bool,
    pub needs_tow: bool,
}

/// One tracked living-city traffic incident.
#[derive(Clone, Debug)]
pub struct Incident {
    pub id: u32,
    pub kind: IncidentKind,
    pub lane: LaneId,
    pub arc: f64,
    pub pos: P2,
    pub level: i8,
    pub started_at: f64,
    pub vehicle_ids: Vec<u32>,
    pub npcs: Vec<IncidentNpc>,
    pub blockage: LaneBlockage,
    pub escalated: bool,
    pub dispatch_requested: bool,
    pub police_dispatched: bool,
    pub ambulance_dispatched: bool,
    pub tow_dispatched: bool,
    pub police_resolved: bool,
    pub ambulance_resolved: bool,
    pub tow_resolved: bool,
    /// Bounded self-clear timer for minor fender-benders when no tow is needed.
    pub self_clear_s: f64,
    pub resolved: bool,
}

/// Seeded deterministic traffic incident director on the single 60 Hz `eo-sim` clock.
#[derive(Clone, Debug)]
pub struct IncidentDirector {
    pub cfg: IncidentConfig,
    rng: Mulberry32,
    next_incident_id: u32,
    next_npc_id: u32,
    next_spawn_at: f64,
    pub active: Vec<Incident>,
    pub audio_events: Vec<IncidentAudioEvent>,
    pub total_triggered: u64,
    pub total_resolved: u64,
}

impl Default for IncidentDirector {
    fn default() -> Self {
        Self::new(IncidentConfig::default())
    }
}

impl IncidentDirector {
    pub fn new(cfg: IncidentConfig) -> Self {
        let mut rng = Mulberry32::new(cfg.seed ^ 0x51A7_C0DE);
        let first_wait = cfg.spawn_interval_s * (0.4 + 0.6 * rng.next_f64());
        Self {
            cfg,
            rng,
            next_incident_id: 1,
            next_npc_id: 1,
            next_spawn_at: first_wait,
            active: Vec::new(),
            audio_events: Vec::new(),
            total_triggered: 0,
            total_resolved: 0,
        }
    }

    /// Drain emitted audio events for `eo-audio`.
    pub fn drain_audio_events(&mut self) -> Vec<IncidentAudioEvent> {
        std::mem::take(&mut self.audio_events)
    }

    /// Per-vehicle sideband incident visual FX bits (`INCIDENT_FX_SMOKE` / `INCIDENT_FX_DEBRIS`).
    /// Strictly zero when `--no-injury-fx` (`!cfg.injury_fx`) or when no incident involves `vehicle_id`.
    pub fn vehicle_fx_bits(&self, vehicle_id: u32) -> u8 {
        if !self.cfg.injury_fx || self.active.is_empty() {
            return 0;
        }
        let mut bits = 0u8;
        for inc in &self.active {
            if inc.resolved || inc.blockage.cleared {
                continue;
            }
            if inc.vehicle_ids.contains(&vehicle_id) {
                if inc.blockage.smoke_fx {
                    bits |= crate::output::INCIDENT_FX_SMOKE;
                }
                if inc.blockage.debris_fx {
                    bits |= crate::output::INCIDENT_FX_DEBRIS;
                }
            }
        }
        bits
    }

    /// All currently un-cleared lane blockages (empty when incidents are off).
    pub fn active_blockages(&self) -> Vec<LaneBlockage> {
        self.active
            .iter()
            .filter(|inc| !inc.resolved && !inc.blockage.cleared)
            .map(|inc| inc.blockage)
            .collect()
    }

    /// Trigger a specific deterministic incident on `lane` at `arc` (using existing
    /// fleet vehicle(s) near `(lane, arc)` or stalling the targeted vehicle).
    pub fn trigger_incident(
        &mut self,
        kind: IncidentKind,
        lane: LaneId,
        arc: f64,
        fleet: &mut Fleet,
        net: &Network,
        time: f64,
        force_escalation: bool,
    ) -> Option<u32> {
        let l = net.lanes.get(lane as usize)?;
        if !l.alive {
            return None;
        }
        let arc = arc.clamp(4.0, (l.length - 4.0).max(4.0));
        let (x, z, dx, dz, _) = geom::at_arc(&l.pts, &l.cum, arc);
        let yaw = dx.atan2(dz);

        // Pick up to two vehicles on this lane (or nearest vehicle) to involve.
        let mut candidates: Vec<(f64, usize)> = fleet
            .cars
            .iter()
            .enumerate()
            .filter(|(_, c)| {
                c.lane == lane
                    && !c.cornering()
                    && !c.emergency_strobe
                    && !self.is_vehicle_involved(c.id)
            })
            .map(|(idx, c)| ((c.arc - arc).abs(), idx))
            .collect();
        candidates.sort_by(|a, b| a.0.total_cmp(&b.0));

        let need_cars = match kind {
            IncidentKind::MinorFenderBender | IncidentKind::SevereCrash => 2,
            IncidentKind::MidRoadBreakdown => 1,
            IncidentKind::TemporaryLaneObstruction => 0,
        };
        let mut vehicle_ids = Vec::new();
        for &(_, idx) in candidates.iter().take(need_cars) {
            let c = &mut fleet.cars[idx];
            c.speed = 0.0;
            c.braking = true;
            c.hazards = true;
            vehicle_ids.push(c.id);
        }

        let id = self.next_incident_id;
        self.next_incident_id += 1;
        let escalated = force_escalation
            || (kind == IncidentKind::MinorFenderBender && self.rng.next_f64() < 0.12);
        let smoke_fx = self.cfg.injury_fx
            && matches!(kind, IncidentKind::SevereCrash | IncidentKind::MidRoadBreakdown);
        let debris_fx = self.cfg.injury_fx
            && matches!(kind, IncidentKind::SevereCrash | IncidentKind::TemporaryLaneObstruction);

        // Place driver NPCs on the safe curb side of the lane.
        let side_sign = net.driving_side.curb_side_sign();
        // Right normal of (dx, dz) in (x east, z south) is (-dz, dx); left normal is (dz, -dx).
        let (cx, cz) = (-dz * side_sign, dx * side_sign);
        let mut npcs = Vec::new();
        let npc_count = match kind {
            IncidentKind::MinorFenderBender | IncidentKind::SevereCrash => vehicle_ids.len().max(2),
            IncidentKind::MidRoadBreakdown => 1,
            IncidentKind::TemporaryLaneObstruction => 0,
        };
        for k in 0..npc_count {
            let npc_id = self.next_npc_id;
            self.next_npc_id += 1;
            let vid = vehicle_ids.get(k).copied().unwrap_or(0);
            let along = if k == 0 { 1.5 } else { -2.0 };
            let injured = kind == IncidentKind::SevereCrash && k == 0;
            npcs.push(IncidentNpc {
                npc_id,
                vehicle_id: vid,
                pos: [x + dx * along + cx * 1.4, z + dz * along + cz * 1.4],
                yaw: if k == 0 { geom::wrap_pi(yaw + std::f64::consts::PI) } else { yaw },
                state: if injured {
                    IncidentNpcState::DazedInjured
                } else {
                    IncidentNpcState::InVehicle
                },
                state_timer_s: 0.0,
                injured,
                escalated: false,
            });
        }

        let blockage = LaneBlockage {
            incident_id: id,
            lane,
            arc_start: (arc - 5.0).max(0.0),
            arc_end: (arc + 5.0).min(l.length),
            pos: [x, z],
            level: l.level,
            smoke_fx,
            debris_fx,
            cleared: false,
        };

        // Emit immediate audio cue for the incident start.
        match kind {
            IncidentKind::MinorFenderBender => {
                self.audio_events.push(IncidentAudioEvent::TireScreech { pos: [x, z] });
                self.audio_events.push(IncidentAudioEvent::CrashImpact { pos: [x, z], severe: false });
            }
            IncidentKind::SevereCrash => {
                self.audio_events.push(IncidentAudioEvent::TireScreech { pos: [x, z] });
                self.audio_events.push(IncidentAudioEvent::CrashImpact { pos: [x, z], severe: true });
            }
            IncidentKind::MidRoadBreakdown | IncidentKind::TemporaryLaneObstruction => {
                self.audio_events.push(IncidentAudioEvent::HazardBeep { pos: [x, z] });
            }
        }

        let needs_police = kind.needs_police(escalated);
        let needs_ambulance = kind.needs_ambulance();
        let needs_tow = kind.needs_tow();

        self.active.push(Incident {
            id,
            kind,
            lane,
            arc,
            pos: [x, z],
            level: l.level,
            started_at: time,
            vehicle_ids,
            npcs,
            blockage,
            escalated,
            dispatch_requested: kind == IncidentKind::SevereCrash
                || kind == IncidentKind::TemporaryLaneObstruction,
            police_dispatched: false,
            ambulance_dispatched: false,
            tow_dispatched: false,
            police_resolved: !needs_police,
            ambulance_resolved: !needs_ambulance,
            tow_resolved: !needs_tow,
            self_clear_s: if kind == IncidentKind::MinorFenderBender && !escalated {
                18.0
            } else {
                f64::INFINITY
            },
            resolved: false,
        });
        self.total_triggered += 1;
        Some(id)
    }

    /// True if vehicle `vid` is pinned to an active unresolved incident.
    pub fn is_vehicle_involved(&self, vid: u32) -> bool {
        self.active
            .iter()
            .any(|inc| !inc.resolved && inc.vehicle_ids.contains(&vid))
    }

    /// List of active incidents awaiting emergency dispatch.
    pub fn pending_dispatches(&self) -> Vec<DispatchNeed> {
        self.active
            .iter()
            .filter(|inc| !inc.resolved && inc.dispatch_requested)
            .filter_map(|inc| {
                let np = inc.kind.needs_police(inc.escalated) && !inc.police_dispatched && !inc.police_resolved;
                let na = inc.kind.needs_ambulance() && !inc.ambulance_dispatched && !inc.ambulance_resolved;
                let nt = inc.kind.needs_tow() && !inc.tow_dispatched && !inc.tow_resolved;
                (np || na || nt).then_some(DispatchNeed {
                    incident_id: inc.id,
                    lane: inc.lane,
                    needs_police: np,
                    needs_ambulance: na,
                    needs_tow: nt,
                })
            })
            .collect()
    }

    /// Record that an emergency unit of `unit_kind` has been dispatched to `incident_id`.
    pub fn mark_dispatched(&mut self, incident_id: u32, unit_kind: u16) {
        if let Some(inc) = self.active.iter_mut().find(|i| i.id == incident_id) {
            match unit_kind {
                KIND_POLICE => inc.police_dispatched = true,
                KIND_AMBULANCE => inc.ambulance_dispatched = true,
                KIND_TOW_TRUCK => inc.tow_dispatched = true,
                _ => {}
            }
        }
    }

    /// Apply on-scene responder action (`KIND_POLICE`, `KIND_AMBULANCE`, `KIND_TOW_TRUCK`).
    /// Returns `true` once that responder's task at the scene is complete.
    pub fn complete_responder_task(&mut self, incident_id: u32, unit_kind: u16, fleet: &mut Fleet) -> bool {
        let Some(inc) = self.active.iter_mut().find(|i| i.id == incident_id) else {
            return true;
        };
        match unit_kind {
            KIND_POLICE => {
                inc.police_resolved = true;
                for npc in &mut inc.npcs {
                    if matches!(
                        npc.state,
                        IncidentNpcState::Confronting | IncidentNpcState::EscalatedAltercation
                    ) {
                        npc.state = IncidentNpcState::DeEscalated;
                        npc.state_timer_s = 0.0;
                    }
                }
            }
            KIND_AMBULANCE => {
                inc.ambulance_resolved = true;
                for npc in &mut inc.npcs {
                    if npc.injured {
                        npc.state = IncidentNpcState::Triaged;
                        npc.state_timer_s = 0.0;
                    }
                }
            }
            KIND_TOW_TRUCK => {
                inc.tow_resolved = true;
                inc.blockage.cleared = true;
                inc.blockage.smoke_fx = false;
                inc.blockage.debris_fx = false;
                // Release involved vehicles cleanly once towed/cleared.
                for &vid in &inc.vehicle_ids {
                    if let Some(car) = fleet.cars.iter_mut().find(|c| c.id == vid) {
                        car.hazards = false;
                    }
                }
            }
            _ => {}
        }
        if inc.police_resolved && inc.ambulance_resolved && inc.tow_resolved && !inc.resolved {
            Self::finalize_incident(inc, fleet, &mut self.audio_events);
            self.total_resolved += 1;
        }
        true
    }

    fn finalize_incident(inc: &mut Incident, fleet: &mut Fleet, audio: &mut Vec<IncidentAudioEvent>) {
        inc.resolved = true;
        inc.blockage.cleared = true;
        inc.blockage.smoke_fx = false;
        inc.blockage.debris_fx = false;
        for npc in &mut inc.npcs {
            npc.state = IncidentNpcState::Cleared;
        }
        for &vid in &inc.vehicle_ids {
            if let Some(car) = fleet.cars.iter_mut().find(|c| c.id == vid) {
                car.hazards = false;
                car.braking = false;
            }
        }
        audio.push(IncidentAudioEvent::SceneCleared { pos: inc.pos });
    }

    /// Advance the incident director on the single 60 Hz `eo-sim` clock.
    /// Zero-cost no-op when `!self.cfg.incidents`.
    pub fn step(&mut self, net: &Network, fleet: &mut Fleet, time: f64, dt: f64) {
        if !self.cfg.incidents {
            return;
        }

        // 1. Seeded living-city ambient incident scheduler.
        let active_count = self.active.iter().filter(|i| !i.resolved).count();
        if active_count < self.cfg.max_concurrent && time >= self.next_spawn_at && !fleet.cars.is_empty() {
            let pick = (self.rng.next_f64() * fleet.cars.len() as f64) as usize;
            let car = &fleet.cars[pick.min(fleet.cars.len() - 1)];
            if !car.cornering() && !car.emergency_strobe && !self.is_vehicle_involved(car.id) {
                let lane = car.lane;
                let arc = car.arc;
                let roll = self.rng.next_f64();
                let kind = if roll < 0.45 {
                    IncidentKind::MinorFenderBender
                } else if roll < 0.75 {
                    IncidentKind::MidRoadBreakdown
                } else if roll < 0.90 {
                    IncidentKind::TemporaryLaneObstruction
                } else {
                    IncidentKind::SevereCrash
                };
                self.trigger_incident(kind, lane, arc, fleet, net, time, false);
            }
            self.next_spawn_at = time + self.cfg.spawn_interval_s * (0.6 + 0.8 * self.rng.next_f64());
        }

        // 2. Pin involved vehicles (hazards flashing, speed 0) and step NPC state machines.
        for inc in &mut self.active {
            if inc.resolved {
                continue;
            }
            for &vid in &inc.vehicle_ids {
                if let Some(car) = fleet.cars.iter_mut().find(|c| c.id == vid) {
                    car.speed = 0.0;
                    car.braking = true;
                    car.hazards = true;
                }
            }
            let elapsed = time - inc.started_at;
            for npc in &mut inc.npcs {
                npc.state_timer_s += dt;
                match npc.state {
                    IncidentNpcState::InVehicle if npc.state_timer_s >= 1.0 => {
                        npc.state = IncidentNpcState::CheckingDoorClearance;
                        npc.state_timer_s = 0.0;
                    }
                    IncidentNpcState::CheckingDoorClearance if npc.state_timer_s >= 0.8 => {
                        npc.state = IncidentNpcState::ExitingVehicle;
                        npc.state_timer_s = 0.0;
                    }
                    IncidentNpcState::ExitingVehicle if npc.state_timer_s >= 1.2 => {
                        npc.state = IncidentNpcState::InspectingDamage;
                        npc.state_timer_s = 0.0;
                    }
                    IncidentNpcState::InspectingDamage if npc.state_timer_s >= 2.0 => {
                        if inc.kind == IncidentKind::MinorFenderBender {
                            npc.state = IncidentNpcState::Confronting;
                            npc.state_timer_s = 0.0;
                            self.audio_events.push(IncidentAudioEvent::DriverArgument {
                                pos: npc.pos,
                                escalated: false,
                            });
                        } else {
                            npc.state = IncidentNpcState::CallingDispatch;
                            npc.state_timer_s = 0.0;
                            inc.dispatch_requested = true;
                        }
                    }
                    IncidentNpcState::Confronting if npc.state_timer_s >= 3.0 => {
                        if inc.escalated {
                            npc.state = IncidentNpcState::EscalatedAltercation;
                            npc.escalated = true;
                            npc.state_timer_s = 0.0;
                            inc.dispatch_requested = true;
                            self.audio_events.push(IncidentAudioEvent::DriverArgument {
                                pos: npc.pos,
                                escalated: true,
                            });
                        } else {
                            npc.state = IncidentNpcState::CallingDispatch;
                            npc.state_timer_s = 0.0;
                            inc.dispatch_requested = true;
                        }
                    }
                    IncidentNpcState::CallingDispatch if npc.state_timer_s >= 2.0 => {
                        inc.dispatch_requested = true;
                        npc.state = IncidentNpcState::WaitingForResponders;
                        npc.state_timer_s = 0.0;
                    }
                    _ => {}
                }
            }

            // Self-clear minor non-escalated fender-bender after detail exchange.
            if elapsed >= inc.self_clear_s && inc.police_resolved && inc.ambulance_resolved && inc.tow_resolved {
                Self::finalize_incident(inc, fleet, &mut self.audio_events);
                self.total_resolved += 1;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::consts::FIXED_STEP_S;
    use crate::geom::LaneRole;
    use crate::network::{ControlKind, LaneBuild, NetworkBuild};
    use crate::standards::{SignalTiming, Standards};

    fn test_net() -> Network {
        let paths = eo_data::DataPaths::discover().unwrap();
        let standards = Standards::load(&paths).unwrap();
        let dims = crate::standards::StreetDims::from_standards(&standards).unwrap();
        let mut net = Network::new(SignalTiming::from_standards(&standards).unwrap());
        net.add(NetworkBuild {
            lanes: vec![LaneBuild {
                key: "main".into(),
                segment: "main".into(),
                street: "Main".into(),
                highway: "secondary".into(),
                role: LaneRole::Through,
                painted_through_mapped: false,
                width: dims.city_lane_m,
                points: vec![[0.0, 0.0], [160.0, 0.0]],
                start_node: [0.0, 0.0],
                end_node: [160.0, 0.0],
                max_speed: 11.0,
                control: ControlKind::None,
                outgoing: None,
                legal: None,
                tile: None,
                level: 0,
            }],
            ..Default::default()
        });
        net
    }

    #[test]
    fn default_config_is_strictly_off_with_zero_incidents() {
        let net = test_net();
        let mut fleet = Fleet::default();
        fleet.spawn_kind(&net, 0, 40.0, 8.0, crate::output::KIND_SEDAN, 1).unwrap();
        let mut dir = IncidentDirector::default();
        assert!(!dir.cfg.incidents);
        assert!(!dir.cfg.emergencies);
        for step in 1..=3600 {
            dir.step(&net, &mut fleet, step as f64 * FIXED_STEP_S, FIXED_STEP_S);
        }
        assert!(dir.active.is_empty());
        assert_eq!(dir.total_triggered, 0);
    }

    #[test]
    fn fender_bender_escalation_and_no_injury_fx_behave_deterministically() {
        let net = test_net();
        let mut fleet = Fleet::default();
        fleet.spawn_kind(&net, 0, 60.0, 6.0, crate::output::KIND_SEDAN, 7).unwrap();
        fleet.spawn_kind(&net, 0, 52.0, 6.0, crate::output::KIND_TAXI, 7).unwrap();

        let cfg = IncidentConfig { incidents: true, emergencies: true, injury_fx: false, seed: 7, ..Default::default() };
        let mut dir = IncidentDirector::new(cfg);
        let id = dir
            .trigger_incident(IncidentKind::MinorFenderBender, 0, 56.0, &mut fleet, &net, 0.0, true)
            .unwrap();
        assert!(fleet.cars[0].hazards && fleet.cars[1].hazards);

        // Step 10 s -> NPCs check door, exit, inspect, confront, escalate, and request police dispatch!
        let mut saw_escalated = false;
        for step in 1..=600 {
            dir.step(&net, &mut fleet, step as f64 * FIXED_STEP_S, FIXED_STEP_S);
            if dir.active[0].npcs.iter().any(|n| n.state == IncidentNpcState::EscalatedAltercation) {
                saw_escalated = true;
            }
        }
        assert!(saw_escalated, "escalated fender-bender must reach EscalatedAltercation");
        let dispatches = dir.pending_dispatches();
        assert_eq!(dispatches.len(), 1);
        assert!(dispatches[0].needs_police);

        // Police de-escalates -> incident resolves & hazards turn off.
        dir.mark_dispatched(id, KIND_POLICE);
        dir.complete_responder_task(id, KIND_POLICE, &mut fleet);
        assert!(dir.active[0].resolved);
        assert!(dir.active_blockages().is_empty());
        assert!(!fleet.cars[0].hazards && !fleet.cars[1].hazards);

        // Severe crash with injury_fx == false MUST suppress smoke/debris flags while keeping dispatch.
        let id2 = dir
            .trigger_incident(IncidentKind::SevereCrash, 0, 80.0, &mut fleet, &net, 12.0, false)
            .unwrap();
        let inc2 = dir.active.iter().find(|i| i.id == id2).unwrap();
        assert!(!inc2.blockage.smoke_fx && !inc2.blockage.debris_fx, "--no-injury-fx must suppress smoke & debris");
        let d2 = dir.pending_dispatches();
        assert!(d2.iter().any(|d| d.incident_id == id2 && d.needs_police && d.needs_ambulance && d.needs_tow));
    }
}
