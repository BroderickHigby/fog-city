//! Fit the selected demo body's own skeleton to the commuter's physical controls.
use super::{Pose, RestNode, Rig};
use glam::{Mat4, Quat, Vec3};

#[derive(Clone, Debug)]
struct Bone {
    joint: usize,
    descendants: Vec<usize>,
}

impl Bone {
    fn new(joint: usize, nodes: &[RestNode], order: &[usize]) -> Self {
        let mut inside = vec![false; nodes.len()];
        for &i in order {
            inside[i] = i == joint || nodes[i].parent.is_some_and(|p| inside[p]);
        }
        Self {
            joint,
            descendants: order.iter().copied().filter(|&i| inside[i]).collect(),
        }
    }

    fn turn(&self, world: &mut [Mat4], turn: Quat) {
        let pivot = world[self.joint].w_axis.truncate();
        let rotation = Mat4::from_rotation_translation(turn, pivot - turn * pivot);
        for &i in &self.descendants {
            world[i] = rotation * world[i];
        }
    }
}

#[derive(Clone, Debug)]
struct Limb {
    upper: Bone,
    lower: Bone,
    end: Bone,
    tip: usize,
    tip_bind: Vec3,
    end_bind: Mat4,
}

impl Limb {
    fn reach(&self, world: &mut [Mat4], target: Vec3, pole: Vec3, blend: f32) {
        let root = world[self.upper.joint].w_axis.truncate();
        let middle = world[self.lower.joint].w_axis.truncate();
        let end = world[self.end.joint].w_axis.truncate();
        let upper = root.distance(middle);
        let lower = end.distance(middle);
        let target = end.lerp(target, blend) - root;
        let axis = target.normalize_or(Vec3::Z);
        let span = target
            .length()
            .clamp((upper - lower).abs() + 1e-4, upper + lower - 1e-4);
        let projected = (upper * upper - lower * lower + span * span) / (2.0 * span);
        let preferred = (pole - axis * axis.dot(pole)).normalize_or(Vec3::X);
        let current = middle - root;
        let previous = (current - axis * axis.dot(current)).normalize_or(preferred);
        let toward = previous.lerp(preferred, blend).normalize_or(preferred);
        let bend =
            axis * projected + toward * (upper * upper - projected * projected).max(0.0).sqrt();
        let upper_turn = Quat::from_rotation_arc((middle - root).normalize(), bend.normalize());
        self.upper.turn(world, upper_turn);
        let middle = world[self.lower.joint].w_axis.truncate();
        let end = world[self.end.joint].w_axis.truncate();
        self.lower.turn(
            world,
            Quat::from_rotation_arc(
                (end - middle).normalize(),
                (root + axis * span - middle).normalize(),
            ),
        );
    }
}

#[derive(Clone, Debug)]
pub(super) struct CycleRig {
    hip: usize,
    waist: Bone,
    neck: Bone,
    arms: [Limb; 2],
    legs: [Limb; 2],
}

impl CycleRig {
    pub(super) fn new(nodes: &[RestNode], order: &[usize], skin: &[(usize, Mat4)]) -> Option<Self> {
        let named =
            |ue: &str, other: &str| nodes.iter().position(|n| n.name == ue || n.name == other);
        let bind = |node| {
            skin.iter()
                .find(|(n, _)| *n == node)
                .map(|(_, m)| m.inverse())
        };
        let bone = |j| Bone::new(j, nodes, order);
        let limb = |left: bool, arm: bool| -> Option<Limb> {
            let suffix = if left { "l" } else { "r" };
            let prefix = if left { "Left" } else { "Right" };
            let joint =
                |ue: &str, mix: &str| named(&format!("{ue}_{suffix}"), &format!("{prefix}{mix}"));
            let [upper, lower, end, tip] = if arm {
                [
                    joint("upperarm", "Arm")?,
                    joint("lowerarm", "ForeArm")?,
                    joint("hand", "Hand")?,
                    joint("middle_01", "HandMiddle1")?,
                ]
            } else {
                [
                    joint("thigh", "UpLeg")?,
                    joint("calf", "Leg")?,
                    joint("foot", "Foot")?,
                    joint("ball", "ToeBase")?,
                ]
            };
            Some(Limb {
                upper: bone(upper),
                lower: bone(lower),
                end: bone(end),
                tip,
                tip_bind: bind(tip)?.w_axis.truncate(),
                end_bind: bind(end)?,
            })
        };
        Some(Self {
            hip: named("pelvis", "Hips")?,
            waist: bone(named("spine_01", "Spine")?),
            neck: bone(named("neck_01", "Neck")?),
            arms: [limb(true, true)?, limb(false, true)?],
            legs: [limb(true, false)?, limb(false, false)?],
        })
    }
}

impl Rig {
    /// Hand and shoe contact markers reconstructed from the live rows uploaded
    /// for this selected avatar, in its own model coordinates.
    pub fn bicycle_contacts(&self, rows: &[[f32; 4]]) -> Option<[(Vec3, Vec3); 2]> {
        let cycle = self.cyclist.as_ref()?;
        let point = |joint, bind: Vec3| -> Option<Vec3> {
            let slot = self.skin.iter().position(|(j, _)| *j == joint)? * 3;
            let p = bind.extend(1.0);
            let r = rows.get(slot..slot + 3)?;
            Some(Vec3::new(
                glam::Vec4::from(r[0]).dot(p),
                glam::Vec4::from(r[1]).dot(p),
                glam::Vec4::from(r[2]).dot(p),
            ))
        };
        let measure = |i: usize| -> Option<(Vec3, Vec3)> {
            let arm = &cycle.arms[i];
            let palm = point(arm.end.joint, arm.end_bind.w_axis.truncate())?
                .lerp(point(arm.tip, arm.tip_bind)?, 0.65);
            let leg = &cycle.legs[i];
            let sole = point(leg.end.joint, leg.tip_bind - Vec3::Y * leg.tip_bind.y)?;
            Some((palm, sole))
        };
        Some([measure(0)?, measure(1)?])
    }
}

impl Pose {
    /// Adjust the local player's sampled pose. The skin, its twist bones and bind
    /// proportions stay with the selected body. NPCs continue using baked clips.
    pub fn fit_bicycle(&mut self, rig: &Rig, crank_angle: f32, steer: f32, blend: f32) {
        let Some(body) = rig.cyclist.as_ref().filter(|_| blend > 0.0) else {
            return;
        };
        let anchors = crate::bicycle::rig();
        let offset =
            self.world[body.hip].w_axis.truncate() - Vec3::Y * 0.11 - Vec3::from(anchors.saddle);
        let headset = Vec3::from(anchors.steer_lower);
        let turn = Quat::from_axis_angle(
            (Vec3::from(anchors.steer_upper) - headset).normalize(),
            steer,
        );
        let direction = turn * Vec3::new(0.0, -0.15, 1.0).normalize();
        let grips = [anchors.grip_left, anchors.grip_right]
            .map(|p| offset + headset + turn * (Vec3::from(p) - headset));
        let wrist = |i: usize| {
            grips[i]
                - direction
                    * (0.65
                        * body.arms[i]
                            .tip_bind
                            .distance(body.arms[i].end_bind.w_axis.truncate()))
        };
        let waist = self.world[body.waist.joint].w_axis.truncate();
        // Lean just far enough for this body's arms, starting with its authored seated posture.
        let tilt = (0..=36)
            .map(|s| s as f32 * 0.04)
            .find(|&a| {
                body.arms.iter().enumerate().all(|(i, arm)| {
                    let shoulder = self.world[arm.upper.joint].w_axis.truncate();
                    let elbow = self.world[arm.lower.joint].w_axis.truncate();
                    let hand = self.world[arm.end.joint].w_axis.truncate();
                    (waist + Quat::from_rotation_x(a) * (shoulder - waist)).distance(wrist(i))
                        < (shoulder.distance(elbow) + hand.distance(elbow)) * 0.97
                })
            })
            .unwrap_or(1.44)
            * blend;
        body.waist
            .turn(&mut self.world, Quat::from_rotation_x(tilt));
        body.neck
            .turn(&mut self.world, Quat::from_rotation_x(-0.7 * tilt));
        let axle = Vec3::from(anchors.crank);
        let pedals = [anchors.pedal_left, anchors.pedal_right];
        for (i, sign) in [(0, 1.0), (1, -1.0)] {
            let arm = &body.arms[i];
            arm.reach(
                &mut self.world,
                wrist(i),
                Vec3::new(sign * 0.68, -0.70, -0.26),
                blend,
            );
            let fingers =
                self.world[arm.tip].w_axis.truncate() - self.world[arm.end.joint].w_axis.truncate();
            arm.end.turn(
                &mut self.world,
                Quat::IDENTITY.slerp(
                    Quat::from_rotation_arc(fingers.normalize(), direction),
                    blend,
                ),
            );
            let leg = &body.legs[i];
            let tread = offset
                + axle
                + Quat::from_rotation_x(crank_angle) * (Vec3::from(pedals[i]) - axle)
                + Vec3::Y * 0.012;
            // Drop the toe through the lower half-turn. A shorter rider can keep the
            // ball of the shoe on the platform without locking or stretching a knee.
            let shoe = Quat::from_rotation_x(0.38 * (sign * crank_angle.sin()).max(0.0));
            let ankle = tread
                + shoe
                    * (Vec3::Y * leg.tip_bind.y - (leg.tip_bind - leg.end_bind.w_axis.truncate()));
            leg.reach(
                &mut self.world,
                ankle,
                Vec3::new(sign * 0.15, 0.0, 1.0),
                blend,
            );
            let level = shoe
                * leg.end_bind.to_scale_rotation_translation().1
                * self.world[leg.end.joint]
                    .to_scale_rotation_translation()
                    .1
                    .inverse();
            leg.end
                .turn(&mut self.world, Quat::IDENTITY.slerp(level, blend));
        }
        self.write_skin_rows(rig);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_characters::{ROOT_ENV, Selection, cook};

    #[test]
    fn limb_blends_from_the_authored_side_before_reaching_the_control() {
        let start = [
            Vec3::ZERO,
            Vec3::new(0.21, -0.31, -0.14),
            Vec3::new(0.14, -0.57, 0.0),
        ];
        let original = start.map(Mat4::from_translation);
        let make = |joint| Bone {
            joint,
            descendants: (joint..3).collect(),
        };
        let limb = Limb {
            upper: make(0),
            lower: make(1),
            end: make(2),
            tip: 2,
            tip_bind: start[2],
            end_bind: original[2],
        };
        let target = Vec3::new(-0.10, -0.35, 0.13);
        let mut world = original;
        limb.reach(&mut world, target, Vec3::Z, 0.001);
        assert!(world[1].w_axis.truncate().distance(start[1]) < 0.002);
        let mut world = original;
        limb.reach(&mut world, target, Vec3::Z, 1.0);
        assert!(world[2].w_axis.truncate().distance(target) < 1e-5);
        assert!(
            (world[1]
                .w_axis
                .truncate()
                .distance(world[2].w_axis.truncate())
                - start[1].distance(start[2]))
            .abs()
                < 1e-5
        );
    }

    #[test]
    fn selected_riders_reach_the_rotating_treads_and_steered_grips() {
        let Some(root) = std::env::var_os(ROOT_ENV) else {
            return;
        };
        let root = std::path::PathBuf::from(root);
        let anchors = crate::bicycle::rig();
        for id in [
            "civilian-m-01-player",
            "civilian-f-02-hero",
            "civilian-police-m-hero",
            "civilian-m-03-hero",
            "tripo",
            "motorcycle-rider",
            "motorcycle-passenger",
        ] {
            if id.starts_with("motorcycle-")
                && !root
                    .join("vehicles/sport_motorcycle_rider_motion.glb")
                    .is_file()
            {
                continue;
            }
            let selection = Selection::new(root.clone(), id.to_owned(), None).unwrap();
            let rig = cook(&selection).unwrap().rig;
            let body = rig.cyclist.as_ref().unwrap();
            let clip = rig
                .clip("ride_rider")
                .or_else(|| rig.clip("car-drive"))
                .unwrap();
            let mut pose = Pose::default();
            let mut max_hand = 0.0f32;
            let mut max_foot = 0.0f32;
            for angle in [-0.6, 0.0, 0.6] {
                for i in 0..24 {
                    let phase = i as f32 * std::f32::consts::TAU / 24.0;
                    pose.sample(&rig, clip, 0.0, false, 1.0);
                    pose.fit_bicycle(&rig, phase, angle, 1.0);
                    let saddle = pose.hip(&rig).unwrap() - Vec3::Y * 0.11;
                    let point = |j: usize| {
                        pose.world[j].w_axis.truncate() - saddle + Vec3::from(anchors.saddle)
                    };
                    for (side, grip, pedal) in [
                        (0, anchors.grip_left, anchors.pedal_left),
                        (1, anchors.grip_right, anchors.pedal_right),
                    ] {
                        let arm = &body.arms[side];
                        let palm = point(arm.end.joint).lerp(point(arm.tip), 0.65);
                        let axis = (Vec3::from(anchors.steer_upper)
                            - Vec3::from(anchors.steer_lower))
                        .normalize();
                        let pivot = Vec3::from(anchors.steer_lower);
                        let hand_target =
                            pivot + Quat::from_axis_angle(axis, angle) * (Vec3::from(grip) - pivot);
                        max_hand = max_hand.max(palm.distance(hand_target));
                        let leg = &body.legs[side];
                        let shoe = pose.world[leg.end.joint].to_scale_rotation_translation().1
                            * leg.end_bind.to_scale_rotation_translation().1.inverse();
                        let sole = point(leg.tip) - shoe * Vec3::Y * leg.tip_bind.y;
                        let axle = Vec3::from(anchors.crank);
                        let tread = axle
                            + Quat::from_rotation_x(phase) * (Vec3::from(pedal) - axle)
                            + Vec3::Y * 0.012;
                        max_foot = max_foot.max(sole.distance(tread));
                    }
                }
            }
            println!("{id} maximum palm/grip {max_hand:.4} m and sole/tread {max_foot:.4} m");
            assert!(
                max_hand < 0.045 && max_foot < 0.027,
                "{id} missed grip or tread"
            );
        }
    }
}
