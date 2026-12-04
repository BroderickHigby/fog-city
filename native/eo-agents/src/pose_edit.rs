//! Bake-time edits of a standing loop's poses (`motion::Edit`): what the
//! players' emotes need that no Rocketbox take holds as it is. A pose here
//! is every `rocketbox::JOINTS` entry's position and rotation in the cooked
//! frame (the avatar facing +Z, feet on y = 0), one frame of a loop, before
//! it becomes skinning matrices. Every edit is a rigid turn of a joint and
//! everything hanging from it, so a limb keeps its bone lengths and the
//! skin follows as it follows any take.
//!
//! * `Edit::Wave`: the right arm (clavicle to fingertips) as it is at one
//!   instant of another take, set on this loop's torso (the arm's own local
//!   rotations, so it hangs from wherever the idle's shoulder is), and the
//!   forearm swung about the elbow across the body's front.
//! * `Edit::Point`: the pointing hand's index finger as at bind (straight),
//!   the other fingers and the thumb curled toward the palm, the head and
//!   neck turned toward where the arm points.
//! * `Edit::Selfie`: the right hand reaches out, up and to the side of the face
//!   (an analytic two-bone IK, the elbow down and out), the hand turned so
//!   the palm faces the face with the index side up (a phone held upright
//!   in it, screen toward the face), the fingers round it, the head toward it.
//!
//! Angles and reaches are a person's ordinary ones: a finger's three joints
//! flex up to about 90, 100 and 80 degrees (a loose fist is about 70 / 85 /
//! 50); a selfie is taken at most of an arm's reach (the hand about 0.4 m
//! from the eyes, about their height, off to the side).

use crate::motion::Edit;
use crate::rocketbox::{BipSkeleton, JOINTS};
use glam::{Mat3, Quat, Vec3};

/// A joint's index in `JOINTS` (the names are this crate's own table).
pub fn joint(name: &str) -> usize {
    JOINTS.iter().position(|(b, _)| *b == name).unwrap_or_else(|| panic!("no joint {name}"))
}

/// Interpolate each joint in its parent's frame so bent limbs keep their length.
pub(crate) fn blend(sk: &BipSkeleton, from: &crate::rocketbox::Pose, to: &crate::rocketbox::Pose, t: f32) -> crate::rocketbox::Pose {
    let mut pose = from.clone();
    for (j, parent) in sk.parent.iter().enumerate() {
        if let Some(parent) = *parent {
            let offset = |p: &crate::rocketbox::Pose| p.1[parent].inverse() * (p.0[j] - p.0[parent]);
            let rotation = |p: &crate::rocketbox::Pose| p.1[parent].inverse() * p.1[j];
            pose.0[j] = pose.0[parent] + pose.1[parent] * offset(from).lerp(offset(to), t);
            pose.1[j] = (pose.1[parent] * rotation(from).slerp(rotation(to), t)).normalize();
        } else {
            pose.0[j] = from.0[j].lerp(to.0[j], t);
            pose.1[j] = from.1[j].slerp(to.1[j], t);
        }
    }
    pose
}

pub(crate) fn sole(sk: &BipSkeleton, pose: &crate::rocketbox::Pose, side: Side) -> Vec3 {
    let toe = side.j("Toe0");
    pose.0[toe] - Vec3::Y * sk.pos[toe].y.max(0.015)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
}

impl Side {
    fn tag(self) -> &'static str {
        match self {
            Side::Left => "L",
            Side::Right => "R",
        }
    }
    /// The palm normal's sign (`hand_frame`): the right hand's is cross(lateral, fingers).
    fn sign(self) -> f32 {
        match self {
            Side::Left => -1.0,
            Side::Right => 1.0,
        }
    }
    pub fn j(self, part: &str) -> usize {
        joint(&format!("Bip01 {} {part}", self.tag()))
    }
}

/// `k` and every joint hanging from it, parents first.
fn subtree(sk: &BipSkeleton, k: usize) -> Vec<usize> {
    let mut out = vec![k];
    let mut i = 0;
    while i < out.len() {
        let p = out[i];
        for c in 0..JOINTS.len() {
            if sk.parent[c] == Some(p) && !out.contains(&c) {
                out.push(c);
            }
        }
        i += 1;
    }
    out
}

/// Turn joint `k` and everything hanging from it by `d` about `pivot`.
pub fn rotate(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], k: usize, pivot: Vec3, d: Quat) {
    for c in subtree(sk, k) {
        p[c] = pivot + d * (p[c] - pivot);
        q[c] = (d * q[c]).normalize();
    }
}

/// Set `k`'s rotation relative to its parent to `local` (in the bind's
/// terms: identity is the bind's own relation), carrying its subtree.
fn set_local(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], k: usize, local: Quat) {
    let Some(par) = sk.parent[k] else { return };
    let bind_rel = sk.rot[par].inverse() * sk.rot[k];
    let want = (q[par] * local * bind_rel).normalize();
    let d = (want * q[k].inverse()).normalize();
    let at = p[k];
    rotate(sk, p, q, k, at, d);
}

/// The local rotations of `root`'s subtree (root's own, relative to its
/// parent, included) copied from another pose of the same skeleton.
pub fn copy_chain(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], src_q: &[Quat], root: usize) {
    for k in subtree(sk, root) {
        let Some(par) = sk.parent[k] else { continue };
        let want = (q[par] * (src_q[par].inverse() * src_q[k])).normalize();
        let d = (want * q[k].inverse()).normalize();
        // The joint itself stays where it hangs from its parent (bind offset in the parent's frame).
        let at = p[par] + q[par] * (sk.rot[par].inverse() * (sk.pos[k] - sk.pos[par]));
        let shift = at - p[k];
        for c in subtree(sk, k) {
            p[c] += shift;
        }
        rotate(sk, p, q, k, at, d);
    }
}

/// The hand's frame: the fingers' direction (wrist to the middle finger's
/// knuckle), the palm normal (toward the palm side) and the lateral axis
/// (pinky to index knuckle).
pub fn hand_frame(p: &[Vec3], side: Side) -> (Vec3, Vec3, Vec3) {
    let h = p[side.j("Hand")];
    let f = (p[side.j("Finger2")] - h).normalize_or(Vec3::NEG_Y);
    let l = (p[side.j("Finger1")] - p[side.j("Finger4")]).normalize_or(Vec3::Z);
    let n = (side.sign() * l.cross(f)).normalize_or(Vec3::X);
    (f, n, f.cross(n).normalize_or(l) * side.sign())
}

/// Flex finger `finger` (0 the thumb .. 4 the pinky) by `deg` at each of its
/// three joints, toward the palm.
pub fn curl(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, finger: usize, deg: [f32; 3]) {
    let names = if finger == 0 { ["Finger0".to_string(), "Finger01".to_string(), "Finger02".to_string()] } else { [format!("Finger{finger}"), format!("Finger{finger}1"), format!("Finger{finger}2")] };
    for (i, n) in names.iter().enumerate() {
        let k = side.j(n);
        let (_, normal, _) = hand_frame(p, side);
        // The segment's direction: to the next joint, or the last segment's own.
        let d = if i < 2 { p[side.j(&names[i + 1])] - p[k] } else { p[k] - p[side.j(&names[i - 1])] };
        let axis = d.normalize_or(Vec3::Y).cross(normal).normalize_or(Vec3::X);
        let at = p[k];
        rotate(sk, p, q, k, at, Quat::from_axis_angle(axis, deg[i].to_radians()));
    }
}

/// A finger's three joints as at bind (the bind hand is open, fingers nearly straight).
pub fn straighten(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, finger: usize) {
    let names = if finger == 0 { ["Finger0".to_string(), "Finger01".to_string(), "Finger02".to_string()] } else { [format!("Finger{finger}"), format!("Finger{finger}1"), format!("Finger{finger}2")] };
    for n in &names {
        set_local(sk, p, q, side.j(n), Quat::IDENTITY);
    }
}

/// Aim the ball of the shoe at a footrest or pedal, bending the knee forwards.
pub(crate) fn plant_shoe(sk: &BipSkeleton, pose: &mut crate::rocketbox::Pose, side: Side, contact: Vec3, sign: f32) {
    let (p, q) = pose;
    let (hip, knee, foot) = (side.j("Thigh"), side.j("Calf"), side.j("Foot"));
    // Toe0 lies near the ball of the shoe, just above the platform.
    let toe = side.j("Toe0");
    let shoe_to_ankle = sk.pos[foot] - sk.pos[toe];
    let target = contact + shoe_to_ankle + Vec3::Y * sk.pos[toe].y.max(0.015);
    let (l1, l2) = (p[hip].distance(p[knee]), p[knee].distance(p[foot]));
    let axis = (target - p[hip]).normalize_or(Vec3::NEG_Y);
    let dist = p[hip]
        .distance(target)
        .clamp((l1 - l2).abs() + 0.001, (l1 + l2) * 0.999);
    let adj = (l1 * l1 + dist * dist - l2 * l2) / (2.0 * dist);
    let pole = Vec3::new(sign * 0.14, 0.0, 1.0);
    let bend = (pole - axis * pole.dot(axis)).normalize_or(Vec3::Z);
    let k = p[hip] + axis * adj + bend * (l1 * l1 - adj * adj).max(0.0).sqrt();
    let at = p[hip];
    let turn = Quat::from_rotation_arc((p[knee] - at).normalize(), (k - at).normalize());
    rotate(sk, p, q, hip, at, turn);
    let at = p[knee];
    let end = p[hip] + axis * dist;
    let turn = Quat::from_rotation_arc((p[foot] - at).normalize(), (end - at).normalize());
    rotate(sk, p, q, knee, at, turn);
    let at = p[foot];
    let level = sk.rot[foot] * q[foot].inverse();
    rotate(sk, p, q, foot, at, level);
}

/// Two-bone IK: the hand of `side` to `target`, the elbow toward `pole`.
pub fn reach(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, target: Vec3, pole: Vec3) {
    let (u, e, h) = (side.j("UpperArm"), side.j("Forearm"), side.j("Hand"));
    let a = (p[e] - p[u]).length();
    let b = (p[h] - p[e]).length();
    let c = (target - p[u]).length().clamp(0.05, (a + b) * 0.999);
    // The elbow's interior angle for that reach.
    let want = ((a * a + b * b - c * c) / (2.0 * a * b)).clamp(-1.0, 1.0).acos();
    let (ue, he) = (p[u] - p[e], p[h] - p[e]);
    let now = ue.angle_between(he);
    let mut axis = ue.cross(he);
    if axis.length_squared() < 1e-8 {
        axis = ue.cross(pole);
    }
    let axis = axis.normalize_or(Vec3::X);
    let pe = p[e];
    rotate(sk, p, q, e, pe, Quat::from_axis_angle(axis, want - now));
    // Aim the arm at the target.
    let pu = p[u];
    let d = Quat::from_rotation_arc((p[h] - pu).normalize(), (target - pu).normalize());
    rotate(sk, p, q, u, pu, d);
    // Swing the elbow about the shoulder-target line toward the pole.
    let w = (target - pu).normalize();
    let flat = |v: Vec3| (v - w * v.dot(w)).normalize_or_zero();
    let (now_e, want_e) = (flat(p[e] - pu), flat(pole));
    if now_e != Vec3::ZERO && want_e != Vec3::ZERO {
        let ang = now_e.angle_between(want_e);
        let sign = if now_e.cross(want_e).dot(w) < 0.0 { -1.0 } else { 1.0 };
        rotate(sk, p, q, u, pu, Quat::from_axis_angle(w, sign * ang));
    }
}

/// Turn the hand of `side` (and the fingers) so its fingers point along
/// `fingers` and its palm faces `normal` (both re-made orthogonal).
pub fn orient_hand(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, fingers: Vec3, normal: Vec3) {
    let h = side.j("Hand");
    let (f0, n0, _) = hand_frame(p, side);
    let n1 = normal.normalize();
    let f1 = (fingers - n1 * fingers.dot(n1)).normalize_or(f0);
    let m0 = Mat3::from_cols(f0, n0, f0.cross(n0));
    let m1 = Mat3::from_cols(f1, n1, f1.cross(n1));
    let d = Quat::from_mat3(&(m1 * m0.transpose())).normalize();
    let at = p[h];
    rotate(sk, p, q, h, at, d);
}

/// Where the face points (the bind faces +Z), from the head's rotation.
fn face_dir(sk: &BipSkeleton, q: &[Quat]) -> Vec3 {
    let hd = joint("Bip01 Head");
    (q[hd] * sk.rot[hd].inverse() * Vec3::Z).normalize_or(Vec3::Z)
}

/// The eyes' midpoint (the head joint's, raised to eye height, where the skeleton has no eyes).
pub fn eyes(p: &[Vec3]) -> Vec3 {
    (p[joint("Bip01 LEye")] + p[joint("Bip01 REye")]) * 0.5
}

/// Turn the neck and head a share `weight` of the way to look at `target`
/// (the turn at most `max_deg`), 40 % at the neck and 60 % at the head.
pub fn look_at(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], target: Vec3, weight: f32, max_deg: f32) {
    let (neck, head) = (joint("Bip01 Neck"), joint("Bip01 Head"));
    let from = face_dir(sk, q);
    let to = (target - eyes(p)).normalize_or(from);
    let full = Quat::from_rotation_arc(from, to);
    let (axis, ang) = full.to_axis_angle();
    let ang = (ang * weight).min(max_deg.to_radians());
    if ang < 1e-4 {
        return;
    }
    let pn = p[neck];
    rotate(sk, p, q, neck, pn, Quat::from_axis_angle(axis, ang * 0.4));
    let ph = p[head];
    rotate(sk, p, q, head, ph, Quat::from_axis_angle(axis, ang * 0.6));
}

/// The chest's facing, level (the bind faces +Z), and its right.
fn body_frame(sk: &BipSkeleton, q: &[Quat]) -> (Vec3, Vec3) {
    let s2 = joint("Bip01 Spine2");
    let f = q[s2] * sk.rot[s2].inverse() * Vec3::Z;
    let f = Vec3::new(f.x, 0.0, f.z).normalize_or(Vec3::Z);
    (f, f.cross(Vec3::Y))
}

/// Apply `edit` to frame `i` of a closed loop of `n` frames (`layer`: the
/// edit's other take's pose, for the wave).
pub fn apply(sk: &BipSkeleton, edit: &Edit, p: &mut [Vec3], q: &mut [Quat], i: usize, n: usize, layer: Option<&[Quat]>) {
    let u = if n > 1 { i as f32 / (n - 1) as f32 } else { 0.0 };
    match *edit {
        Edit::None => {}
        Edit::Wave { cycles, swing_deg, .. } => {
            let r = Side::Right;
            if let Some(src) = layer {
                copy_chain(sk, p, q, src, r.j("Clavicle"));
            }
            // The forearm swings across the body's front about the elbow.
            let (f, _) = body_frame(sk, q);
            let ang = swing_deg.to_radians() * (std::f32::consts::TAU * cycles as f32 * u).sin();
            let e = r.j("Forearm");
            let pe = p[e];
            rotate(sk, p, q, e, pe, Quat::from_axis_angle(f, ang));
            // A wave is open-handed: the fingers as at bind.
            for k in 1..5 {
                straighten(sk, p, q, r, k);
            }
        }
        Edit::Point => {
            let r = Side::Right;
            straighten(sk, p, q, r, 1);
            for (k, deg) in [(2, [72.0, 88.0, 55.0]), (3, [76.0, 90.0, 55.0]), (4, [80.0, 90.0, 55.0])] {
                curl(sk, p, q, r, k, deg);
            }
            curl(sk, p, q, r, 0, [10.0, 25.0, 20.0]);
            // The gaze along the arm, 3 m out.
            let (sh, hd) = (p[r.j("UpperArm")], p[r.j("Hand")]);
            let dir = (hd - sh).normalize_or(Vec3::Z);
            let target = sh + dir * 3.0;
            look_at(sk, p, q, target, 0.75, 60.0);
        }
        Edit::Selfie => {
            let r = Side::Right;
            let (f, right) = body_frame(sk, q);
            let sh = p[r.j("UpperArm")];
            let reach_m = (p[r.j("Forearm")] - sh).length() + (p[r.j("Hand")] - p[r.j("Forearm")]).length();
            // Out in front, up and to the right: the hand a little over eye
            // height, about 0.4 m from the eyes and 60 degrees off the face's
            // line (the face stays clear of the phone from the front).
            let dir = (f * 0.70 + Vec3::Y * 0.55 + right * 0.46).normalize();
            let target = sh + dir * reach_m * 0.93;
            reach(sk, p, q, r, target, Vec3::NEG_Y * 0.7 + right * 0.7);
            // The palm toward the face, the index side up (a phone upright in it).
            let face = eyes(p);
            let hd = p[r.j("Hand")];
            let normal = (face - hd).normalize_or(-f);
            let lateral = (Vec3::Y - normal * Vec3::Y.dot(normal)).normalize_or(Vec3::Y);
            orient_hand(sk, p, q, r, normal.cross(lateral), normal);
            for k in 1..5 {
                curl(sk, p, q, r, k, [38.0, 42.0, 25.0]);
            }
            curl(sk, p, q, r, 0, [5.0, 12.0, 10.0]);
            let phone = p[r.j("Hand")] + (p[r.j("Finger2")] - p[r.j("Hand")]) * 0.6;
            look_at(sk, p, q, phone, 0.55, 30.0);
        }
        Edit::LieBack => apply_lie_back(sk, p, q, u),
        Edit::LieSide => apply_lie_side(sk, p, q, u),
        Edit::LieStomach => apply_lie_stomach(sk, p, q, u),
        Edit::SitLounge => apply_sit_lounge(sk, p, q, u),
    }
}

// ------------------------------------------------------------------ park lounging

/// True torso forward vector in `sk`'s bind space (Rocketbox bind feet are
/// slightly duck-footed so `L Foot -> L Toe0` sits ~14 deg off hip symmetry).
fn bind_forward(sk: &BipSkeleton) -> Vec3 {
    let hl = sk.pos[Side::Left.j("Thigh")] - sk.pos[Side::Right.j("Thigh")];
    let left = Vec3::new(hl.x, 0.0, hl.z).normalize_or(Vec3::X);
    left.cross(Vec3::Y).normalize_or(Vec3::Z)
}

/// Reset `(p, q)` to `sk`'s rigid bind pose, de-yawed so hips/shoulders are
/// strictly aligned to `+-X`, torso faces `+Z`, and pelvis sits at `(0, y, 0)`.
/// Returns `bind_forward(sk)` for anatomical anterior references.
fn reset_canonical(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat]) -> Vec3 {
    let bfwd = bind_forward(sk);
    let de_yaw = Quat::from_rotation_arc(bfwd, Vec3::Z);
    let pelv = joint("Bip01 Pelvis");
    let origin = Vec3::new(sk.pos[pelv].x, 0.0, sk.pos[pelv].z);
    for k in 0..JOINTS.len() {
        p[k] = de_yaw * (sk.pos[k] - origin);
        q[k] = (de_yaw * sk.rot[k]).normalize();
    }
    bfwd
}

/// Rigidly translate every joint by `delta`.
fn translate_all(p: &mut [Vec3], delta: Vec3) {
    for v in p.iter_mut() {
        *v += delta;
    }
}

/// Rotate joint `k` and its subtree about `p[k]` by `deg` degrees around `axis`.
fn rotate_deg(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], k: usize, axis: Vec3, deg: f32) {
    if deg.abs() < 1e-4 {
        return;
    }
    let ax = axis.normalize_or(Vec3::X);
    let at = p[k];
    rotate(sk, p, q, k, at, Quat::from_axis_angle(ax, deg.to_radians()));
}

/// Smooth closed-loop resting breath wave in `[0, 1]` (inhale ~42%, relaxed exhale ~58%).
/// Periodic over `u in [0, 1]` with `cycles` full breaths so `u = 0` and `u = 1` match identically.
fn breath_wave(u: f32, cycles: f32) -> f32 {
    let t = std::f32::consts::TAU * cycles * u;
    (0.5 - 0.5 * (t + 0.22 * t.sin()).cos()).clamp(0.0, 1.0)
}

/// Two-bone arm IK with soft reach clamp (keeps a subtle >= 7 deg bend so arms
/// never snap straight or hit singular elbow flip). Assumes `p`/`q` start from
/// canonical bind arm where the elbow is pre-flexed ~21-23 deg anatomically.
fn reach_arm(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, target: Vec3, pole: Vec3) {
    let (u, e, h) = (side.j("UpperArm"), side.j("Forearm"), side.j("Hand"));
    let a = (p[e] - p[u]).length();
    let b = (p[h] - p[e]).length();
    let c = (target - p[u]).length().clamp(0.10, (a + b) * 0.992);
    let want = ((a * a + b * b - c * c) / (2.0 * a * b)).clamp(-1.0, 1.0).acos();
    let (ue, he) = (p[u] - p[e], p[h] - p[e]);
    let now = ue.angle_between(he);
    let mut axis = ue.cross(he);
    if axis.length_squared() < 1e-8 {
        axis = ue.cross(pole);
    }
    let axis = axis.normalize_or(Vec3::X);
    let pe = p[e];
    rotate(sk, p, q, e, pe, Quat::from_axis_angle(axis, want - now));
    let pu = p[u];
    let d = Quat::from_rotation_arc((p[h] - pu).normalize_or(Vec3::NEG_Y), (target - pu).normalize_or(Vec3::NEG_Y));
    rotate(sk, p, q, u, pu, d);
    let w = (target - pu).normalize_or(Vec3::NEG_Y);
    let flat = |v: Vec3| (v - w * v.dot(w)).normalize_or_zero();
    let (now_e, want_e) = (flat(p[e] - pu), flat(pole));
    if now_e != Vec3::ZERO && want_e != Vec3::ZERO {
        let ang = now_e.angle_between(want_e);
        let sign = if now_e.cross(want_e).dot(w) < 0.0 { -1.0 } else { 1.0 };
        rotate(sk, p, q, u, pu, Quat::from_axis_angle(w, sign * ang));
    }
}

/// Orient the hand toward `(fingers_want, normal_want)` while sharing 78 % of
/// axial forearm pronation/supination twist onto `Forearm` (keeping elbow and
/// wrist positions fixed) so wrists never pinch like a candy wrapper.
fn orient_hand_smooth(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, fingers_want: Vec3, normal_want: Vec3) {
    let e = side.j("Forearm");
    let h = side.j("Hand");
    let compute_delta = |p: &[Vec3]| -> Quat {
        let (f0, n0, _) = hand_frame(p, side);
        let n1 = normal_want.normalize_or(n0);
        let f1 = (fingers_want - n1 * fingers_want.dot(n1)).normalize_or(f0);
        let m0 = Mat3::from_cols(f0, n0, f0.cross(n0));
        let m1 = Mat3::from_cols(f1, n1, f1.cross(n1));
        Quat::from_mat3(&(m1 * m0.transpose())).normalize()
    };
    let mut d = compute_delta(p);
    if d.w < 0.0 {
        d = -d;
    }
    let a = (p[h] - p[e]).normalize_or(Vec3::Y);
    let proj = a * d.xyz().dot(a);
    let twist = Quat::from_xyzw(proj.x, proj.y, proj.z, d.w);
    if twist.length_squared() > 1e-8 {
        let twist = twist.normalize();
        let ang = 2.0 * twist.xyz().dot(a).atan2(twist.w);
        let pe = p[e];
        rotate(sk, p, q, e, pe, Quat::from_axis_angle(a, ang * 0.85));
    }
    let d2 = compute_delta(p);
    let ph = p[h];
    rotate(sk, p, q, h, ph, d2);
}

/// Relaxed progressive anatomical finger curl (`curl_finger_chain`), scaled by `scale`.
/// `thumb_scale` lets planted-palm poses keep the thumb clear of the ground plane.
fn curl_relaxed_hand_ex(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, scale: f32, thumb_scale: f32) {
    for (f, deg, s) in [
        (1, [18.0, 22.0, 12.0], scale),
        (2, [22.0, 26.0, 14.0], scale),
        (3, [26.0, 30.0, 16.0], scale),
        (4, [30.0, 34.0, 18.0], scale),
        (0, [10.0, 14.0, 8.0], thumb_scale),
    ] {
        curl_finger_chain(sk, p, q, side, f, [deg[0] * s, deg[1] * s, deg[2] * s]);
    }
}

fn curl_relaxed_hand(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, scale: f32) {
    curl_relaxed_hand_ex(sk, p, q, side, scale, scale);
}

/// Canonical bind spine forward pitch in degrees (`< 0` when the bind neck sits
/// behind the pelvis, e.g. `-7.3 deg` on Rocketbox female vs `-1.1 deg` on male).
fn canonical_spine_pitch_deg(p: &[Vec3]) -> f32 {
    let d = p[joint("Bip01 Neck")] - p[joint("Bip01 Pelvis")];
    d.z.atan2(d.y).to_degrees()
}

/// Analytic two-bone leg IK with anatomical kneecap alignment (guarantees the
/// knee bends purely posteriorly toward the hamstring and never twists or flips
/// backwards on either female or male bind skeletons).
fn reach_leg(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, ankle_target: Vec3, knee_pole: Vec3, bind_fwd: Vec3) {
    let (hip, knee, ankle) = (side.j("Thigh"), side.j("Calf"), side.j("Foot"));
    let l1 = (p[knee] - p[hip]).length();
    let l2 = (p[ankle] - p[knee]).length();
    let d = ankle_target - p[hip];
    let dist = d.length().clamp((l1 - l2).abs() + 0.04, (l1 + l2) * 0.995);
    let dn = d.normalize_or(Vec3::NEG_Y);
    let pole = (knee_pole - dn * knee_pole.dot(dn)).normalize_or(Vec3::Z);
    let cos_a = ((l1 * l1 + dist * dist - l2 * l2) / (2.0 * l1 * dist)).clamp(-1.0, 1.0);
    let sin_a = (1.0 - cos_a * cos_a).max(0.0).sqrt();
    let knee_want = p[hip] + dn * (l1 * cos_a) + pole * (l1 * sin_a);
    let ankle_want = p[hip] + dn * dist;

    // 1. Aim thigh toward knee_want.
    let ph = p[hip];
    let thigh_now = (p[knee] - ph).normalize_or(Vec3::NEG_Y);
    let thigh_want = (knee_want - ph).normalize_or(Vec3::NEG_Y);
    rotate(sk, p, q, hip, ph, Quat::from_rotation_arc(thigh_now, thigh_want));

    // 2. Align thigh's anatomical anterior direction (kneecap) with knee_pole.
    let kc_now = q[hip] * sk.rot[hip].inverse() * bind_fwd;
    let flat = |v: Vec3| (v - thigh_want * v.dot(thigh_want)).normalize_or_zero();
    let (kc, kp) = (flat(kc_now), flat(pole));
    if kc != Vec3::ZERO && kp != Vec3::ZERO {
        let ang = kc.angle_between(kp);
        let sign = if kc.cross(kp).dot(thigh_want) < 0.0 { -1.0 } else { 1.0 };
        rotate(sk, p, q, hip, ph, Quat::from_axis_angle(thigh_want, sign * ang));
    }

    // 3. Hinge calf purely in the knee's sagittal flexion plane.
    let pk = p[knee];
    let calf_now = (p[ankle] - pk).normalize_or(Vec3::NEG_Y);
    let calf_want = (ankle_want - pk).normalize_or(Vec3::NEG_Y);
    rotate(sk, p, q, knee, pk, Quat::from_rotation_arc(calf_now, calf_want));
}

/// Orient `side`'s foot so its sole normal (toward shin/head at bind) aligns to
/// `sole_up_want` and its toe direction aligns to `sole_fwd_want`.
fn orient_foot(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, sole_fwd_want: Vec3, sole_up_want: Vec3) {
    let foot = side.j("Foot");
    let toe = side.j("Toe0");
    let df = sk.pos[toe] - sk.pos[foot];
    let bind_sole_fwd = Vec3::new(df.x, 0.0, df.z).normalize_or(Vec3::Z);
    let delta_bind = q[foot] * sk.rot[foot].inverse();
    let u0 = (delta_bind * Vec3::Y).normalize_or(Vec3::Y);
    let f_cur = (delta_bind * bind_sole_fwd).normalize_or(Vec3::Z);
    let f0 = (f_cur - u0 * f_cur.dot(u0)).normalize_or(f_cur);
    let r0 = u0.cross(f0);

    let u1 = sole_up_want.normalize_or(u0);
    let f1 = (sole_fwd_want - u1 * sole_fwd_want.dot(u1)).normalize_or(f0);
    let r1 = u1.cross(f1);

    let m0 = Mat3::from_cols(r0, u0, f0);
    let m1 = Mat3::from_cols(r1, u1, f1);
    let d = Quat::from_mat3(&(m1 * m0.transpose())).normalize();
    let pf = p[foot];
    rotate(sk, p, q, foot, pf, d);
}

/// Arm segment lengths `(upper_arm, forearm)` of `side` from bind positions.
fn arm_lengths(sk: &BipSkeleton, side: Side) -> (f32, f32) {
    let (u, e, h) = (side.j("UpperArm"), side.j("Forearm"), side.j("Hand"));
    ((sk.pos[e] - sk.pos[u]).length(), (sk.pos[h] - sk.pos[e]).length())
}

/// Leg segment lengths `(thigh, calf)` of `side` from bind positions.
fn leg_lengths(sk: &BipSkeleton, side: Side) -> (f32, f32) {
    let (h, k, f) = (side.j("Thigh"), side.j("Calf"), side.j("Foot"));
    ((sk.pos[k] - sk.pos[h]).length(), (sk.pos[f] - sk.pos[k]).length())
}

/// `Edit::LieBack` — Supine cloud-watching resting heavily flat on the blanket (`y = 0`),
/// hands cupped behind the head with elbows settled down onto the blanket, left knee lazily
/// bent up with sole flat on the blanket, right leg stretched heavy and relaxed along the ground.
fn apply_lie_back(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], u: f32) {
    let bfwd = reset_canonical(sk, p, q);
    let bind_pitch = canonical_spine_pitch_deg(p);
    let tau = std::f32::consts::TAU;
    let br = breath_wave(u, 2.0);
    let gaze_yaw = (tau * u).sin();
    let gaze_pitch = (tau * u + 1.1).sin();

    let (pelv, s0, s1, s2, neck, head) = (
        joint("Bip01 Pelvis"),
        joint("Bip01 Spine"),
        joint("Bip01 Spine1"),
        joint("Bip01 Spine2"),
        joint("Bip01 Neck"),
        joint("Bip01 Head"),
    );

    // 1. Lay pelvis truly flat supine (-90 deg about +X, compensating bind lordosis
    //    so glutes, upper back, shoulder blades, and skull all rest heavily on the blanket).
    rotate_deg(sk, p, q, pelv, Vec3::X, -90.5 - bind_pitch);
    let target_pelv = Vec3::new(0.0, 0.125, 0.04);
    translate_all(p, target_pelv - p[pelv]);

    // 2. Flat grounded supine torso with gentle organic ribcage breathing rise (no ab-crunch lift).
    rotate_deg(sk, p, q, s0, Vec3::X, -0.5);
    rotate_deg(sk, p, q, s1, Vec3::X, 0.6 + 2.0 * br);
    rotate_deg(sk, p, q, s2, Vec3::X, 0.8 + 2.0 * br);

    // 3. Relaxed head cradled gently ~14-18 deg on cupped hands, gazing peacefully at the sky.
    rotate_deg(sk, p, q, neck, Vec3::X, 5.0 + 1.2 * gaze_pitch);
    rotate_deg(sk, p, q, head, Vec3::X, 7.0 + 1.8 * gaze_pitch);
    // Turning head left/right while supine rotates about the body's -Z spine axis.
    rotate_deg(sk, p, q, neck, Vec3::NEG_Z, 4.0 * gaze_yaw);
    rotate_deg(sk, p, q, head, Vec3::NEG_Z, 6.0 * gaze_yaw);

    // 4. Both hands cupped softly behind the head with wide elbows resting DOWN ON the blanket.
    rotate_deg(sk, p, q, Side::Left.j("Clavicle"), Vec3::Y, 17.0);
    rotate_deg(sk, p, q, Side::Left.j("Clavicle"), Vec3::Z, -6.0 + 1.6 * br);
    rotate_deg(sk, p, q, Side::Right.j("Clavicle"), Vec3::Y, -17.0);
    rotate_deg(sk, p, q, Side::Right.j("Clavicle"), Vec3::Z, 6.0 - 1.6 * br);

    let hd = p[head];
    for (side, sx) in [(Side::Left, 1.0f32), (Side::Right, -1.0f32)] {
        let hand_y = (hd.y - 0.095).clamp(0.046, 0.080);
        let hand_target = Vec3::new(hd.x + sx * 0.068, hand_y, hd.z - 0.045);
        // Nearly horizontal outward pole settles both elbows cleanly ON the blanket (y ~ 0.055..0.075 m).
        let elbow_pole = Vec3::new(sx * 0.97, 0.02, -0.22);
        reach_arm(sk, p, q, side, hand_target, elbow_pole);
        // Palms facing up (+Y) cradling the back of the skull, fingers inward.
        let fingers_dir = Vec3::new(-sx * 0.92, 0.12, -0.37);
        orient_hand_smooth(sk, p, q, side, fingers_dir, Vec3::Y);
        curl_relaxed_hand_ex(sk, p, q, side, 0.72 + 0.06 * br, 0.40);
    }

    // 5. Legs: left knee bent lazily up with flat sole on y = 0; right leg stretched
    //    heavy and relaxed along the blanket (soft ~10 deg knee rolled casually outward, heel grounded).
    let (ll1, ll2) = leg_lengths(sk, Side::Left);
    let l_hip = p[Side::Left.j("Thigh")];
    let l_ankle = Vec3::new(l_hip.x + 0.055, sk.pos[Side::Left.j("Foot")].y, l_hip.z + (ll1 + ll2) * 0.62);
    reach_leg(sk, p, q, Side::Left, l_ankle, Vec3::new(0.20, 0.98, 0.0), bfwd);
    orient_foot(sk, p, q, Side::Left, Vec3::new(0.16, 0.0, 0.99), Vec3::Y);

    let (rl1, rl2) = leg_lengths(sk, Side::Right);
    let r_hip = p[Side::Right.j("Thigh")];
    let r_ankle = Vec3::new(r_hip.x - 0.105, 0.074, r_hip.z + (rl1 + rl2) * 0.990);
    reach_leg(sk, p, q, Side::Right, r_ankle, Vec3::new(-0.52, 0.85, 0.0), bfwd);
    let ankle_sway = 0.06 * (tau * u + 0.5).sin();
    orient_foot(
        sk,
        p,
        q,
        Side::Right,
        Vec3::new(-0.38 + ankle_sway, 0.82, 0.42),
        Vec3::new(-0.22, 0.36, -0.91),
    );
}

/// `Edit::LieSide` — Relaxed right-side recline propped cleanly on the right elbow
/// (planted directly beneath the right shoulder, ~90-100 deg bend) and forearm lying
/// flat forward on the blanket, chest & head facing `+Z`, upper left arm draped low
/// along the waist/thigh (no chicken-wing elbow), legs staggered heavy on `y = 0`.
fn apply_lie_side(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], u: f32) {
    let bfwd = reset_canonical(sk, p, q);
    let tau = std::f32::consts::TAU;
    let br = breath_wave(u, 2.0);
    let gaze_yaw = (tau * u).sin();
    let gaze_pitch = (tau * u + 1.2).sin();

    let (pelv, s0, s1, s2, neck, head) = (
        joint("Bip01 Pelvis"),
        joint("Bip01 Spine"),
        joint("Bip01 Spine1"),
        joint("Bip01 Spine2"),
        joint("Bip01 Neck"),
        joint("Bip01 Head"),
    );

    // 1. Snug right hip cleanly ON the blanket (+83 deg about +Z -> lying on right hip,
    //    gently rolled -6 deg back onto right glute so chest opens toward +Z).
    rotate_deg(sk, p, q, pelv, Vec3::Z, 83.0);
    rotate_deg(sk, p, q, pelv, Vec3::X, -6.0);
    let pelv_y = if (sk.pos[neck] - sk.pos[pelv]).length() > 0.58 { 0.166 } else { 0.156 };
    let target_pelv = Vec3::new(0.08, pelv_y, -0.02);
    translate_all(p, target_pelv - p[pelv]);

    // 2. Smooth lateral curve lifting the ribcage cleanly (~48 deg above ground)
    //    so the right shoulder sits ~24-27 cm above the blanket directly over the right elbow!
    rotate_deg(sk, p, q, s0, Vec3::Z, -14.0);
    rotate_deg(sk, p, q, s1, Vec3::Z, -16.0 - 2.2 * br);
    rotate_deg(sk, p, q, s2, Vec3::Z, -15.0 - 2.2 * br);
    rotate_deg(sk, p, q, s1, Vec3::X, -2.0);
    rotate_deg(sk, p, q, s2, Vec3::X, -2.0);

    // 3. Level neck and head comfortably (~10 deg relaxed tilt) looking out at +Z.
    rotate_deg(sk, p, q, neck, Vec3::Z, -12.0);
    rotate_deg(sk, p, q, head, Vec3::Z, -14.0);
    rotate_deg(sk, p, q, neck, Vec3::Y, 4.5 * gaze_yaw);
    rotate_deg(sk, p, q, head, Vec3::Y, 6.5 * gaze_yaw);
    rotate_deg(sk, p, q, neck, Vec3::X, 1.2 * gaze_pitch);
    rotate_deg(sk, p, q, head, Vec3::X, 1.8 * gaze_pitch);

    // 4. Right arm: supporting elbow planted directly beneath the right shoulder (y = 0.058 m),
    //    humerus nearly vertical, elbow bent ~92-102 deg with forearm flat forward on the blanket.
    rotate_deg(sk, p, q, Side::Right.j("Clavicle"), Vec3::Z, -6.0);
    let (r_upper, r_fore) = arm_lengths(sk, Side::Right);
    let r_sh = p[Side::Right.j("UpperArm")];
    let elbow_y = 0.058;
    let dy = (r_sh.y - elbow_y).clamp(0.05, r_upper * 0.985);
    let horiz = (r_upper * r_upper - dy * dy).max(0.0).sqrt();
    let r_elbow_want = Vec3::new(r_sh.x - horiz * 0.97, r_sh.y - dy, r_sh.z + horiz * 0.24);
    let r_hand_y = 0.048;
    let fdy = r_hand_y - r_elbow_want.y;
    let fhor = (r_fore * r_fore - fdy * fdy).max(0.01).sqrt();
    // Forearm lies flat forward-and-inward on the blanket (~95 deg elbow prop).
    let r_hand_target = Vec3::new(r_elbow_want.x + fhor * 0.56, r_hand_y, r_elbow_want.z + fhor * 0.83);
    reach_arm(sk, p, q, Side::Right, r_hand_target, r_elbow_want - r_sh);
    orient_hand_smooth(sk, p, q, Side::Right, Vec3::new(0.56, 0.0, 0.83), Vec3::NEG_Y);
    curl_relaxed_hand_ex(sk, p, q, Side::Right, 0.32, 0.14);

    // 5. Legs: heavy, staggered relaxed side-recline on the blanket (lower knee soft ~25 deg,
    //    upper leg bent ~55 deg resting forward on the blanket ahead of the lower shin).
    let (rl1, rl2) = leg_lengths(sk, Side::Right);
    let r_hip = p[Side::Right.j("Thigh")];
    let r_ankle = Vec3::new(r_hip.x + (rl1 + rl2) * 0.935, 0.068, r_hip.z + 0.06);
    reach_leg(sk, p, q, Side::Right, r_ankle, Vec3::new(0.0, 0.14, 0.99), bfwd);
    orient_foot(sk, p, q, Side::Right, Vec3::new(0.24, 0.04, 0.97), Vec3::new(-0.92, 0.34, 0.20));

    let (ll1, ll2) = leg_lengths(sk, Side::Left);
    let l_hip = p[Side::Left.j("Thigh")];
    let l_ankle = Vec3::new(l_hip.x + (ll1 + ll2) * 0.70, 0.092, l_hip.z + 0.24);
    reach_leg(sk, p, q, Side::Left, l_ankle, Vec3::new(0.08, 0.06, 0.99), bfwd);
    orient_foot(sk, p, q, Side::Left, Vec3::new(0.32, -0.06, 0.94), Vec3::new(-0.88, 0.42, 0.22));

    // 6. Upper (left) arm: relaxed low along the ribcage/waist with elbow dropped down
    //    beside the side (never poking up!) and hand resting casually along the upper hip/thigh.
    rotate_deg(sk, p, q, Side::Left.j("Clavicle"), Vec3::Z, -10.0 - 1.4 * br);
    let l_knee = p[Side::Left.j("Calf")];
    let thigh_dir = (l_knee - l_hip).normalize_or(Vec3::X);
    let l_hand_target = l_hip.lerp(l_knee, 0.22) + Vec3::new(0.02, 0.095 + 0.008 * br, 0.055);
    let l_elbow_pole = Vec3::new(0.10, -0.35, -0.93);
    reach_arm(sk, p, q, Side::Left, l_hand_target, l_elbow_pole);
    orient_hand_smooth(sk, p, q, Side::Left, thigh_dir, Vec3::new(0.0, -0.82, -0.57));
    curl_relaxed_hand(sk, p, q, Side::Left, 0.80);
}

/// `Edit::LieStomach` — Prone sunbathing on the blanket propped cleanly on both
/// elbows (`y ~ 0.06 m`) and parallel forearms (`y ~ 0.055 m`) at `+Z`, smooth
/// progressive lumbar-to-thoracic arch (zero plank spine / neck kink), gazing
/// comfortably forward/slightly down, with calves lazily raised and alternating.
fn apply_lie_stomach(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], u: f32) {
    let bfwd = reset_canonical(sk, p, q);
    let bind_pitch = canonical_spine_pitch_deg(p);
    let tau = std::f32::consts::TAU;
    let br = breath_wave(u, 2.0);
    let gaze_yaw = (tau * u).sin();
    let gaze_pitch = (tau * u + 0.9).sin();

    let (pelv, s0, s1, s2, neck, head) = (
        joint("Bip01 Pelvis"),
        joint("Bip01 Spine"),
        joint("Bip01 Spine1"),
        joint("Bip01 Spine2"),
        joint("Bip01 Neck"),
        joint("Bip01 Head"),
    );

    // 1. Ground pelvis and belly flat & heavy on the blanket (+89 deg about +X) so
    //    shoulders stay within easy natural humerus reach of y = 0.06 m on both sexes.
    rotate_deg(sk, p, q, pelv, Vec3::X, 89.0 - bind_pitch * 0.55);
    let pelv_y = if (sk.pos[neck] - sk.pos[pelv]).length() > 0.58 { 0.148 } else { 0.128 };
    let target_pelv = Vec3::new(0.0, pelv_y, -0.10);
    translate_all(p, target_pelv - p[pelv]);

    // 2. Smooth progressive lumbar-to-thoracic cobra arch + calm breathing expansion.
    rotate_deg(sk, p, q, s0, Vec3::X, -7.0);
    rotate_deg(sk, p, q, s1, Vec3::X, -11.5 - 2.2 * br);
    rotate_deg(sk, p, q, s2, Vec3::X, -13.0 - 2.3 * br);

    // 3. Soft natural neck & head lift gazing gently forward/down (~12-16 deg below horizon,
    //    natural for reading a book or chatting across the blanket without any sharp neck kink).
    rotate_deg(sk, p, q, neck, Vec3::X, -19.0 + 1.0 * gaze_pitch);
    rotate_deg(sk, p, q, head, Vec3::X, -21.5 + 1.5 * gaze_pitch);
    rotate_deg(sk, p, q, neck, Vec3::Y, 4.0 * gaze_yaw);
    rotate_deg(sk, p, q, head, Vec3::Y, 6.0 * gaze_yaw);

    // 4. Both elbows planted solidly on the blanket (y = 0.062 m) with forearms lying
    //    parallel to the ground (y = 0.056 m -> hands stay cleanly above grass/blanket!).
    rotate_deg(sk, p, q, Side::Left.j("Clavicle"), Vec3::Y, -10.0);
    rotate_deg(sk, p, q, Side::Right.j("Clavicle"), Vec3::Y, 10.0);
    for (side, sx) in [(Side::Left, 1.0f32), (Side::Right, -1.0f32)] {
        let (upper_len, fore_len) = arm_lengths(sk, side);
        let sh = p[side.j("UpperArm")];
        let elbow_y = 0.062;
        let dy = (sh.y - elbow_y).clamp(0.04, upper_len * 0.94);
        let horiz = (upper_len * upper_len - dy * dy).max(0.0).sqrt();
        // Exact humerus sphere -> elbow plants cleanly at y = 0.062 m on BOTH female & male.
        let elbow_want = Vec3::new(sh.x + sx * horiz * 0.14, sh.y - dy, sh.z + horiz * 0.99);
        let hand_y = 0.056;
        let fdy = hand_y - elbow_want.y;
        let fhor = (fore_len * fore_len - fdy * fdy).max(0.01).sqrt();
        let max_inward = ((elbow_want.x.abs() - 0.072) / fhor).clamp(0.05, 0.48);
        let fwd_comp = (1.0 - max_inward * max_inward).max(0.1).sqrt();
        let hand_target = Vec3::new(elbow_want.x - sx * fhor * max_inward, hand_y, elbow_want.z + fhor * fwd_comp);
        reach_arm(sk, p, q, side, hand_target, elbow_want - sh);
        orient_hand_smooth(sk, p, q, side, Vec3::new(-sx * max_inward, 0.0, fwd_comp), Vec3::NEG_Y);
        curl_relaxed_hand_ex(sk, p, q, side, 0.34, 0.14);
    }

    // 5. Legs: thighs resting flat on blanket, knees at y = 0.088 m, calves bent
    //    lazily upward ~45-70 deg gently alternating in the sun.
    let sway_l = (58.0 + 11.0 * (tau * u).sin()).to_radians();
    let sway_r = (50.0 + 11.0 * (tau * u + 2.3).sin()).to_radians();
    for (side, sx, sway) in [(Side::Left, 1.0f32, sway_l), (Side::Right, -1.0f32, sway_r)] {
        let (l1, l2) = leg_lengths(sk, side);
        let hip = p[side.j("Thigh")];
        let knee_y = 0.088;
        let dx_k = sx * 0.035;
        let dy_k = hip.y - knee_y;
        let dz_k = (l1 * l1 - dx_k * dx_k - dy_k * dy_k).max(0.04).sqrt();
        let knee_want = Vec3::new(hip.x + dx_k, knee_y, hip.z - dz_k);
        let ankle_x = (knee_want.x - sx * 0.035).clamp(-0.35, 0.35);
        let ankle_x = if sx > 0.0 { ankle_x.max(0.085) } else { ankle_x.min(-0.085) };
        let ankle_target = Vec3::new(ankle_x, knee_want.y + l2 * sway.sin(), knee_want.z - l2 * sway.cos());
        reach_leg(sk, p, q, side, ankle_target, Vec3::NEG_Y, bfwd);

        let calf_dir = (p[side.j("Foot")] - p[side.j("Calf")]).normalize_or(Vec3::Y);
        let anterior = (Vec3::NEG_Y - calf_dir * Vec3::NEG_Y.dot(calf_dir)).normalize_or(Vec3::NEG_Y);
        let pf = 34.0f32.to_radians();
        let sole_up = (-calf_dir * pf.cos() + anterior * pf.sin()).normalize();
        let sole_fwd = (anterior * pf.cos() + calf_dir * pf.sin()).normalize();
        orient_foot(sk, p, q, side, sole_fwd, sole_up);
    }
}

/// `Edit::SitLounge` — Classic Dolores Park sit: hips grounded on `y = 0`,
/// torso reclined ~35 deg supported on both palms planted flat behind the hips
/// with softly bent relaxed elbows, left knee drawn up and right leg stretched forward.
fn apply_sit_lounge(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], u: f32) {
    let bfwd = reset_canonical(sk, p, q);
    let bind_pitch = canonical_spine_pitch_deg(p);
    let tau = std::f32::consts::TAU;
    let br = breath_wave(u, 2.0);
    let gaze_yaw = (tau * u).sin();
    let gaze_pitch = (tau * u + 1.4).sin();

    let (pelv, s0, s1, s2, neck, head) = (
        joint("Bip01 Pelvis"),
        joint("Bip01 Spine"),
        joint("Bip01 Spine1"),
        joint("Bip01 Spine2"),
        joint("Bip01 Neck"),
        joint("Bip01 Head"),
    );

    // 1. Ground seated hips cleanly on blanket and recline ~37 deg back (-X) so both
    //    male & female arms plant palms flat behind hips with soft ~34-44 deg relaxed elbows.
    let pelv_y = if (sk.pos[neck] - sk.pos[pelv]).length() > 0.58 { 0.130 } else { 0.118 };
    rotate_deg(sk, p, q, pelv, Vec3::X, -37.0 - bind_pitch * 0.65);
    let target_pelv = Vec3::new(0.0, pelv_y, 0.02);
    translate_all(p, target_pelv - p[pelv]);

    // 2. Relaxed open chest & visible calm breathing expansion.
    rotate_deg(sk, p, q, s0, Vec3::X, -3.0);
    rotate_deg(sk, p, q, s1, Vec3::X, 1.5 - 2.2 * br);
    rotate_deg(sk, p, q, s2, Vec3::X, 3.0 - 2.2 * br);

    // 3. Counter-pitch neck & head so gaze sits comfortably level toward the view (+Z).
    rotate_deg(sk, p, q, neck, Vec3::X, 16.5 + 1.2 * gaze_pitch);
    rotate_deg(sk, p, q, head, Vec3::X, 17.5 + 1.8 * gaze_pitch);
    rotate_deg(sk, p, q, neck, Vec3::Y, 5.2 * gaze_yaw);
    rotate_deg(sk, p, q, head, Vec3::Y, 7.8 * gaze_yaw);

    // 4. Both arms reaching behind hips with palms planted flat on blanket (y = 0.048 m)
    //    and relaxed soft elbows (~32-40 deg bend, never locked straight!).
    rotate_deg(sk, p, q, Side::Left.j("Clavicle"), Vec3::Y, 12.0);
    rotate_deg(sk, p, q, Side::Left.j("Clavicle"), Vec3::Z, 6.0 + 1.4 * br);
    rotate_deg(sk, p, q, Side::Right.j("Clavicle"), Vec3::Y, -12.0);
    rotate_deg(sk, p, q, Side::Right.j("Clavicle"), Vec3::Z, -6.0 - 1.4 * br);

    for (side, sx) in [(Side::Left, 1.0f32), (Side::Right, -1.0f32)] {
        let (upper_len, fore_len) = arm_lengths(sk, side);
        let reach_r = (upper_len + fore_len) * 0.935;
        let sh = p[side.j("UpperArm")];
        let hand_y = 0.048;
        let dy = (sh.y - hand_y).clamp(0.05, reach_r * 0.95);
        let horiz = (reach_r * reach_r - dy * dy).max(0.0025).sqrt();
        let hand_target = Vec3::new(sh.x + sx * horiz * 0.56, hand_y, sh.z - horiz * 0.83);
        let elbow_pole = Vec3::new(sx * 0.46, 0.18, -0.87);
        reach_arm(sk, p, q, side, hand_target, elbow_pole);
        let fingers_dir = Vec3::new(sx * 0.65, 0.0, -0.76);
        orient_hand_smooth(sk, p, q, side, fingers_dir, Vec3::NEG_Y);
        curl_relaxed_hand_ex(sk, p, q, side, 0.16, 0.10);
    }

    // 5. Legs: left knee casually drawn up (flat foot on y = 0), right leg stretched forward.
    let (ll1, ll2) = leg_lengths(sk, Side::Left);
    let l_hip = p[Side::Left.j("Thigh")];
    let l_ankle = Vec3::new(l_hip.x + 0.085, sk.pos[Side::Left.j("Foot")].y, l_hip.z + (ll1 + ll2) * 0.56);
    reach_leg(sk, p, q, Side::Left, l_ankle, Vec3::new(0.28, 0.96, 0.0), bfwd);
    orient_foot(sk, p, q, Side::Left, Vec3::new(0.24, 0.0, 0.97), Vec3::Y);

    let (rl1, rl2) = leg_lengths(sk, Side::Right);
    let r_hip = p[Side::Right.j("Thigh")];
    let r_ankle = Vec3::new(r_hip.x - 0.105, 0.086, r_hip.z + (rl1 + rl2) * 0.945);
    reach_leg(sk, p, q, Side::Right, r_ankle, Vec3::new(-0.28, 0.96, 0.0), bfwd);
    let ankle_sway = 0.045 * (tau * u + 0.8).sin();
    orient_foot(
        sk,
        p,
        q,
        Side::Right,
        Vec3::new(-0.28 + ankle_sway, 0.86, 0.42),
        Vec3::new(-0.15, 0.38, -0.91),
    );
}

/// Anatomically chain-linked 3-phalanx curl (`Hand -> Finger{f} -> Finger{f}1 -> Finger{f}2`)
/// so the PIP joint (`Finger{f}1`) properly carries the DIP joint (`Finger{f}2`) at exact bind
/// bone lengths without altering `BipSkeleton::parent` for non-rich cooks.
fn curl_finger_chain(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side, finger: usize, deg: [f32; 3]) {
    let hand = side.j("Hand");
    let k0 = side.j(&format!("Finger{finger}"));
    let k1 = side.j(&format!("Finger{finger}1"));
    let k2 = side.j(&format!("Finger{finger}2"));
    let (_, normal, _) = hand_frame(p, side);

    // Re-seat the 3-phalanx chain from bind offsets relative to the current hand pose.
    let q_hand = q[hand];
    p[k0] = p[hand] + q_hand * (sk.rot[hand].inverse() * (sk.pos[k0] - sk.pos[hand]));
    q[k0] = (q_hand * (sk.rot[hand].inverse() * sk.rot[k0])).normalize();
    p[k1] = p[k0] + q[k0] * (sk.rot[k0].inverse() * (sk.pos[k1] - sk.pos[k0]));
    q[k1] = (q[k0] * (sk.rot[k0].inverse() * sk.rot[k1])).normalize();
    p[k2] = p[k1] + q[k1] * (sk.rot[k1].inverse() * (sk.pos[k2] - sk.pos[k1]));
    q[k2] = (q[k1] * (sk.rot[k1].inverse() * sk.rot[k2])).normalize();

    let rot_chain = |p: &mut [Vec3], q: &mut [Quat], chain: &[usize], pivot: Vec3, d: Quat| {
        for &c in chain {
            p[c] = pivot + d * (p[c] - pivot);
            q[c] = (d * q[c]).normalize();
        }
    };

    // MCP joint (`k0`, carries k0..k2)
    let dir0 = (p[k1] - p[k0]).normalize_or(Vec3::Y);
    let ax0 = dir0.cross(normal).normalize_or(Vec3::X);
    rot_chain(p, q, &[k0, k1, k2], p[k0], Quat::from_axis_angle(ax0, deg[0].to_radians()));

    // PIP joint (`k1`, carries k1..k2)
    let dir1 = (p[k2] - p[k1]).normalize_or(dir0);
    let ax1 = dir1.cross(normal).normalize_or(ax0);
    rot_chain(p, q, &[k1, k2], p[k1], Quat::from_axis_angle(ax1, deg[1].to_radians()));

    // DIP joint (`k2`, fingertip phalanx)
    let dir2 = (p[k2] - p[k1]).normalize_or(dir1);
    let ax2 = dir2.cross(normal).normalize_or(ax1);
    rot_chain(p, q, &[k2], p[k2], Quat::from_axis_angle(ax2, deg[2].to_radians()));
}

/// (`--npc-life`) Ergonomic curled-finger handset grip for an ear-call hand
/// (`OnPhoneLeft`, `OnPhoneRight`, `Family::Call`): replaces flat open idle
/// fingers with progressive anatomically linked inward curl cradling the smartphone rails.
pub fn apply_phone_call_grip(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat], side: Side) {
    for (k, deg) in [
        (1, [20.0, 34.0, 22.0]),
        (2, [24.0, 38.0, 24.0]),
        (3, [28.0, 42.0, 26.0]),
        (4, [32.0, 44.0, 28.0]),
        (0, [12.0, 18.0, 12.0]),
    ] {
        curl_finger_chain(sk, p, q, side, k, deg);
    }
}

/// (`--npc-life`) Cradle curl for standing texting loops (`Family::Text`):
/// curls both hands when held close together in front of the torso, or only
/// the raised texting hand when the opposite arm hangs relaxed at the side.
pub fn apply_phone_text_grip(sk: &BipSkeleton, p: &mut [Vec3], q: &mut [Quat]) {
    let lw = p[Side::Left.j("Hand")];
    let rw = p[Side::Right.j("Hand")];
    let sides: &[Side] = if (lw - rw).length() < 0.28 {
        &[Side::Left, Side::Right]
    } else if lw.y > rw.y + 0.08 {
        &[Side::Left]
    } else {
        &[Side::Right]
    };
    for &side in sides {
        for (k, deg) in [
            (1, [18.0, 32.0, 20.0]),
            (2, [22.0, 36.0, 22.0]),
            (3, [26.0, 40.0, 24.0]),
            (4, [30.0, 42.0, 26.0]),
            (0, [10.0, 16.0, 12.0]),
        ] {
            curl_finger_chain(sk, p, q, side, k, deg);
        }
    }
}
