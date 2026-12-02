use crate::consts::{
    JUNCTION_SWEEP_STEP_M, PRESENTED_LENGTH, PRESENTED_WIDTH, TURN_RADIUS_MAX, TURN_RADIUS_MIN,
    TURN_RADIUS_WANT, TURN_SETBACK_MAX,
};
use crate::geom::{self, P2, Plan, PlanKind};
use crate::vehicle_catalogue::{Bounds, ChassisGeometry, ScaleReport};

use super::{JunctionSurface, Lane, MovementPose};

/// Wheel-track geometry expressed as symmetric fractions of presented body size
/// (matches standard automotive wheelbase ~62% of body length and track ~90% of
/// body width when no cooked `ScaleReport` chassis is supplied).
const WHEEL_TRACK_FRAC: f64 = 0.45;
const WHEELBASE_HALF_FRAC: f64 = 0.31;
/// Fillet radius search increment when tightening a curb-cutting arc (m).
const FILLET_SEARCH_STEP_M: f64 = 0.25;
/// Fillet radius search increment when widening an outer-clipping arc (m).
const FILLET_WIDEN_STEP_M: f64 = 0.50;

fn footprint(report: Option<&ScaleReport>) -> Bounds {
    let half_width = f64::from(PRESENTED_WIDTH.into_iter().fold(0., f32::max)) / 2.;
    let half_length = f64::from(PRESENTED_LENGTH.into_iter().fold(0., f32::max)) / 2.;
    let mut bounds = Bounds { min_xz_m: [-half_width, -half_length], max_xz_m: [half_width, half_length] };
    if let Some(report) = report {
        for b in report.chassis_bounds() {
            for axis in 0..2 {
                bounds.min_xz_m[axis] = bounds.min_xz_m[axis].min(b.min_xz_m[axis]);
                bounds.max_xz_m[axis] = bounds.max_xz_m[axis].max(b.max_xz_m[axis]);
            }
        }
    }
    bounds
}

fn sedan_footprint(report: Option<&ScaleReport>) -> Bounds {
    let half_width = f64::from(PRESENTED_WIDTH[0]) / 2.;
    let half_length = f64::from(PRESENTED_LENGTH[0]) / 2.;
    if let Some(b) = report
        .and_then(|r| r.vehicle(crate::vehicle_catalogue::RENDERED_SEED, 0, 0))
        .and_then(|v| v.chassis_contact)
    {
        return b;
    }
    Bounds { min_xz_m: [-half_width, -half_length], max_xz_m: [half_width, half_length] }
}

fn wheel_bounds(body: Bounds) -> Bounds {
    let [left, back] = body.min_xz_m;
    let [right, front] = body.max_xz_m;
    let cx = left.midpoint(right);
    let cz = back.midpoint(front);
    let half_track = (right - left) * WHEEL_TRACK_FRAC;
    let half_wb = (front - back) * WHEELBASE_HALF_FRAC;
    Bounds {
        min_xz_m: [cx - half_track, cz - half_wb],
        max_xz_m: [cx + half_track, cz + half_wb],
    }
}

fn chassis_wheel_bounds(chassis: ChassisGeometry) -> Bounds {
    let mut min_xz_m = [f64::INFINITY; 2];
    let mut max_xz_m = [f64::NEG_INFINITY; 2];
    for wheel in chassis.wheels_xz_m {
        for axis in 0..2 {
            let v = f64::from(wheel[axis]);
            min_xz_m[axis] = min_xz_m[axis].min(v);
            max_xz_m[axis] = max_xz_m[axis].max(v);
        }
    }
    Bounds { min_xz_m, max_xz_m }
}

fn sedan_wheel_bounds(report: Option<&ScaleReport>, body: Bounds) -> Bounds {
    report
        .and_then(|r| r.vehicle(crate::vehicle_catalogue::RENDERED_SEED, 0, 0))
        .and_then(|v| v.physical_chassis)
        .map(chassis_wheel_bounds)
        .unwrap_or_else(|| wheel_bounds(body))
}

fn fleet_wheel_bounds(report: Option<&ScaleReport>, body: Bounds) -> Bounds {
    let Some(report) = report else {
        return wheel_bounds(body);
    };
    let mut any = false;
    let mut bounds = Bounds { min_xz_m: [f64::INFINITY; 2], max_xz_m: [f64::NEG_INFINITY; 2] };
    for (_, chassis) in report.physical_chassis() {
        let w = chassis_wheel_bounds(chassis);
        any = true;
        for axis in 0..2 {
            bounds.min_xz_m[axis] = bounds.min_xz_m[axis].min(w.min_xz_m[axis]);
            bounds.max_xz_m[axis] = bounds.max_xz_m[axis].max(w.max_xz_m[axis]);
        }
    }
    if any { bounds } else { wheel_bounds(body) }
}

/// Containment evaluation result for a candidate junction turn fillet.
pub(super) struct TurnFit {
    pub plan: Plan,
    pub sedan_wheels_ok: bool,
    pub bus_wheels_ok: bool,
}

#[derive(Clone, Copy)]
struct FitMetrics {
    sedan_wheels_ok: bool,
    sedan_body_ok: bool,
    bus_wheels_ok: bool,
    bus_body_ok: bool,
    sedan_off_wheels: usize,
    bus_off_wheels: usize,
}

impl FitMetrics {
    fn tier(self) -> u8 {
        if self.bus_body_ok && self.sedan_body_ok {
            4
        } else if self.bus_wheels_ok && self.sedan_body_ok {
            3
        } else if self.sedan_wheels_ok && self.sedan_body_ok {
            2
        } else if self.sedan_wheels_ok {
            1
        } else {
            0
        }
    }

    fn better_than(self, radius: f64, other: Self, other_radius: f64) -> bool {
        let ta = self.tier();
        let tb = other.tier();
        if ta != tb {
            return ta > tb;
        }
        if ta == 0 && self.sedan_off_wheels != other.sedan_off_wheels {
            return self.sedan_off_wheels < other.sedan_off_wheels;
        }
        if ta <= 2 && self.bus_off_wheels != other.bus_off_wheels {
            return self.bus_off_wheels < other.bus_off_wheels;
        }
        let da = (radius - TURN_RADIUS_WANT).abs();
        let db = (other_radius - TURN_RADIUS_WANT).abs();
        if (da - db).abs() > 1e-6 {
            da < db
        } else {
            radius > other_radius
        }
    }
}

fn on_carriageway(
    pt: P2,
    from: &Lane,
    exit: &Lane,
    pad: &JunctionSurface,
    in_mouth: Option<f64>,
    out_mouth: Option<f64>,
) -> bool {
    if pad.supports_carriageway_at(pt) {
        return true;
    }
    if !pad.has_approach_pavement() {
        // Synthetic fixtures without TrafficSection ribbons: outside the pad's
        // mouth, fall back to the lane's own straight half-width while letting
        // the pad rim strictly govern the corner itself.
        if let Some(mouth) = in_mouth {
            let (arc, lat) = geom::project_arc(&from.pts, &from.cum, pt);
            if arc <= mouth + 1e-3 && lat.abs() <= from.width / 2.0 + 1e-3 {
                return true;
            }
        }
        if let Some(mouth) = out_mouth {
            let (arc, lat) = geom::project_arc(&exit.pts, &exit.cum, pt);
            if arc >= mouth - 1e-3 && lat.abs() <= exit.width / 2.0 + 1e-3 {
                return true;
            }
        }
    }
    false
}

fn pose_probes_ok(
    x: f64,
    z: f64,
    yaw: f64,
    bounds: Bounds,
    check: &impl Fn(P2) -> bool,
) -> bool {
    let [left, back] = bounds.min_xz_m;
    let [right, front] = bounds.max_xz_m;
    let (sin, cos) = yaw.sin_cos();
    [left, left.midpoint(right), right].into_iter().all(|side| {
        [back, back.midpoint(front), front].into_iter().all(|along| {
            check([x + cos * side + sin * along, z - sin * side + cos * along])
        })
    })
}

fn eval_bounds_along(
    from: &Lane,
    exit: &Lane,
    plan: &Plan,
    body: Bounds,
    wheels: Bounds,
    check: &impl Fn(P2) -> bool,
) -> (bool, bool, usize) {
    let [_, back] = body.min_xz_m;
    let [_, front] = body.max_xz_m;
    let length = front - back;
    let before = front.min((from.length - plan.entry_setback).max(0.0)).max(0.0);
    let after = (-back).min((exit.length - plan.exit_arc).max(0.0)).max(0.0);
    let (bx, bz, byaw) = from.vehicle_pose((from.length - plan.entry_setback - before).clamp(0.0, from.length), length);
    let (ax, az, ayaw) = exit.vehicle_pose((plan.exit_arc + after).clamp(0.0, exit.length), length);
    let check_before = before > 0.0 && pose_probes_ok(bx, bz, byaw, wheels, check);
    let check_after = after > 0.0 && pose_probes_ok(ax, az, ayaw, wheels, check);
    let start_s = if check_before { -before } else { 0.0 };
    let end_s = if check_after { plan.arc_len + after } else { plan.arc_len };
    let span = (end_s - start_s).max(0.0);
    let count = ((2.0 * span / JUNCTION_SWEEP_STEP_M).ceil() as usize).max(1);
    let motion = MovementPose::new(from, exit, plan, length);
    let mut off_wheels = 0usize;
    let mut body_ok = true;
    for i in 0..=count {
        let station = start_s + span * i as f64 / count as f64;
        let (x, z, yaw) = if station < 0.0 {
            from.vehicle_pose((from.length - plan.entry_setback + station).clamp(0.0, from.length), length)
        } else if station > plan.arc_len {
            exit.vehicle_pose((plan.exit_arc + station - plan.arc_len).clamp(0.0, exit.length), length)
        } else {
            motion.at(station)
        };
        if !pose_probes_ok(x, z, yaw, wheels, check) {
            off_wheels += 1;
            body_ok = false;
        } else if body_ok && !pose_probes_ok(x, z, yaw, body, check) {
            body_ok = false;
        }
    }
    (off_wheels == 0, body_ok, off_wheels)
}

fn evaluate_turn(
    from: &Lane,
    exit: &Lane,
    plan: &Plan,
    pad: &JunctionSurface,
    in_mouth: Option<f64>,
    out_mouth: Option<f64>,
    sedan_body: Bounds,
    sedan_wheels: Bounds,
    bus_body: Bounds,
    bus_wheels: Bounds,
) -> FitMetrics {
    let check = |pt: P2| on_carriageway(pt, from, exit, pad, in_mouth, out_mouth);
    let (sedan_wheels_ok, sedan_body_ok, sedan_off_wheels) =
        eval_bounds_along(from, exit, plan, sedan_body, sedan_wheels, &check);
    let (bus_wheels_ok, bus_body_ok, bus_off_wheels) =
        eval_bounds_along(from, exit, plan, bus_body, bus_wheels, &check);
    FitMetrics {
        sedan_wheels_ok,
        sedan_body_ok,
        bus_wheels_ok,
        bus_body_ok,
        sedan_off_wheels,
        bus_off_wheels,
    }
}

/// Search candidate fillet radii for a curb turn or sharp bend at a drawn
/// `JunctionSurface`, choosing the smoothest drivable arc whose wheel tracks
/// and body overhangs stay on the paved carriageway.
pub(super) fn select_contained_turn(
    from: &Lane,
    exit: &Lane,
    ordinary: &Plan,
    pad: &JunctionSurface,
    report: Option<&ScaleReport>,
) -> TurnFit {
    let sedan_body = sedan_footprint(report);
    let sedan_wheels = sedan_wheel_bounds(report, sedan_body);
    let bus_body = footprint(report);
    let bus_wheels = fleet_wheel_bounds(report, bus_body);
    let in_mouth = (!pad.has_approach_pavement())
        .then(|| pad.lane_span(&from.pts, &from.cum).map(|span| span[0]))
        .flatten();
    let out_mouth = (!pad.has_approach_pavement())
        .then(|| pad.lane_span(&exit.pts, &exit.cum).map(|span| span[1]))
        .flatten();

    let mut best_plan = ordinary.clone();
    let mut best = evaluate_turn(
        from, exit, ordinary, pad, in_mouth, out_mouth,
        sedan_body, sedan_wheels, bus_body, bus_wheels,
    );
    if best.tier() == 4 || ordinary.kind != PlanKind::Arc || !ordinary.drivable() {
        return TurnFit {
            plan: best_plan,
            sedan_wheels_ok: best.sedan_wheels_ok,
            bus_wheels_ok: best.bus_wheels_ok,
        };
    }

    let try_radius = |wanted_r: f64, best_plan: &mut Plan, best: &mut FitMetrics| {
        let Some(cand) = geom::corner_fillet_with_radius(
            &from.pts, from.length, &exit.pts, exit.length, wanted_r, f64::INFINITY,
        ) else {
            return;
        };
        if cand.kind != PlanKind::Arc || !cand.drivable() || (cand.radius - best_plan.radius).abs() < 1e-4 {
            return;
        }
        let metrics = evaluate_turn(
            from, exit, &cand, pad, in_mouth, out_mouth,
            sedan_body, sedan_wheels, bus_body, bus_wheels,
        );
        if metrics.better_than(cand.radius, *best, best_plan.radius) {
            *best_plan = cand;
            *best = metrics;
        }
    };

    // Tighten from the nominal radius down to TURN_RADIUS_MIN to clear inside curbs.
    let mut r = ordinary.radius - FILLET_SEARCH_STEP_M;
    while r > TURN_RADIUS_MIN + 1e-6 {
        try_radius(r, &mut best_plan, &mut best);
        r -= FILLET_SEARCH_STEP_M;
    }
    try_radius(TURN_RADIUS_MIN, &mut best_plan, &mut best);

    // Also try widening up to TURN_RADIUS_MAX when the nominal arc clipped an outer edge.
    if best.tier() < 4 {
        let mut r = ordinary.radius + FILLET_WIDEN_STEP_M;
        while r < TURN_RADIUS_MAX - 1e-6 {
            try_radius(r, &mut best_plan, &mut best);
            r += FILLET_WIDEN_STEP_M;
        }
        try_radius(TURN_RADIUS_MAX, &mut best_plan, &mut best);
    }

    TurnFit {
        plan: best_plan,
        sedan_wheels_ok: best.sedan_wheels_ok,
        bus_wheels_ok: best.bus_wheels_ok,
    }
}

pub(super) fn turn_wheels_fit(
    from: &Lane,
    exit: &Lane,
    plan: &Plan,
    pad: &JunctionSurface,
    report: Option<&ScaleReport>,
) -> bool {
    let sedan_body = sedan_footprint(report);
    let sedan_wheels = sedan_wheel_bounds(report, sedan_body);
    let in_mouth = (!pad.has_approach_pavement())
        .then(|| pad.lane_span(&from.pts, &from.cum).map(|span| span[0]))
        .flatten();
    let out_mouth = (!pad.has_approach_pavement())
        .then(|| pad.lane_span(&exit.pts, &exit.cum).map(|span| span[1]))
        .flatten();
    let check = |pt: P2| on_carriageway(pt, from, exit, pad, in_mouth, out_mouth);
    eval_bounds_along(from, exit, plan, sedan_body, sedan_wheels, &check).0
}

fn fits(from: &Lane, exit: &Lane, plan: &Plan, pavement: &JunctionSurface, body: Bounds) -> bool {
    let [left, back] = body.min_xz_m;
    let [right, front] = body.max_xz_m;
    let length = front - back;
    // Check the whole steering interval and the poses which can put an
    // overhang into it before the reference point enters or after it leaves.
    let before = front.min(from.length - plan.entry_setback);
    let after = (-back).min(exit.length - plan.exit_arc);
    let span = before + plan.arc_len + after;
    let count = (2.0 * span / JUNCTION_SWEEP_STEP_M).ceil() as usize;
    (0..=count).all(|i| {
        let station = span * i as f64 / count as f64 - before;
        let (x, z, yaw) = if station < 0. {
            from.vehicle_pose(from.length - plan.entry_setback + station, length)
        } else if station > plan.arc_len {
            exit.vehicle_pose(plan.exit_arc + station - plan.arc_len, length)
        } else {
            plan.pose_at(station)
        };
        let (sin, cos) = yaw.sin_cos();
        [left, left.midpoint(right), right].into_iter().all(|side| {
            [back, back.midpoint(front), front].into_iter().all(|along| {
                pavement.supports_through_body_at([x + cos * side + sin * along, z - sin * side + cos * along])
            })
        })
    })
}

fn curve(from: &Lane, exit: &Lane, original: &Plan, span: f64, cap: f64) -> Option<Plan> {
    geom::smooth_through_bend(&from.pts, from.length, &exit.pts, exit.length, original, span, cap)
}

pub(super) fn select(
    from: &Lane, exit: &Lane, original: &Plan, pavement: &JunctionSurface, report: Option<&ScaleReport>,
) -> Option<Plan> {
    if original.kind != PlanKind::Arc || !original.drivable() {
        return None;
    }
    let nominal = original.radius;
    if pavement.has_through_ribbons() {
        let body = footprint(report);
        let steps = ((TURN_SETBACK_MAX - TURN_RADIUS_MIN) / JUNCTION_SWEEP_STEP_M).ceil() as usize;
        // Search around the existing fillet's radius. The outside of a bend
        // can need more room while its inner lane needs a shorter transition.
        let spans = std::iter::once(nominal).chain((1..=steps).flat_map(|i| {
            let offset = i as f64 * JUNCTION_SWEEP_STEP_M;
            [nominal - offset, nominal + offset]
        }));
        for span in spans.filter(|span| (TURN_RADIUS_MIN..=TURN_SETBACK_MAX).contains(span)) {
            let Some(plan) = curve(from, exit, original, span, f64::INFINITY) else { continue };
            if fits(from, exit, &plan, pavement, body)
                && curve(from, exit, original, span, plan.entry_setback - JUNCTION_SWEEP_STEP_M)
                    .is_some_and(|late| fits(from, exit, &late, pavement, body))
            {
                return Some(plan);
            }
        }
    }
    curve(from, exit, original, nominal, f64::INFINITY)
}

pub(super) fn replan(
    from: &Lane, exit: &Lane, ordinary: &Plan, selected: &Plan, remaining: f64,
    pavement: &JunctionSurface, report: Option<&ScaleReport>,
) -> Option<Plan> {
    let span = selected.entry_setback.max(selected.exit_arc);
    let adjusted = curve(from, exit, ordinary, span, remaining)?;
    if (adjusted.entry_setback - remaining).abs() <= 1e-6
        && (!pavement.has_through_ribbons() || fits(from, exit, &adjusted, pavement, footprint(report)))
    {
        Some(adjusted)
    } else {
        None
    }
}
