use crate::consts::{JUNCTION_SWEEP_STEP_M, PRESENTED_LENGTH, PRESENTED_WIDTH, TURN_RADIUS_MIN, TURN_SETBACK_MAX};
use crate::geom::{self, Plan, PlanKind};
use crate::vehicle_catalogue::{Bounds, ScaleReport};

use super::{JunctionSurface, Lane};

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
