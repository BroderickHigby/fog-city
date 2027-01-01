import Foundation
import simd

/// What a visitor on Marina Green is doing over their clips, as the drive core hands it over
/// (core/green-visitors.mjs GREEN_MOVE, drive-core.mjs nearGreenPacked): the web game's
/// waterfront/marina-trail/green-visitors.js walks its couples and soloists in and out
/// (green-social.mjs greenMoment), and for an activity green-poses.js lays a pose over the idle
/// and walk clips: a push-up rolls the body about its toes with the palms planted, a dance sways
/// the spine and bends the knees, a laugh shakes the ribcage with a hand to the mouth or the belly,
/// and a hug or a kiss leans in with both arms round the partner. Only one who is neither walking
/// nor standing, at some intensity, has one.
public struct GreenMove: Equatable {
    /// The person's id in the crowd (GREEN.personId and on).
    public var id: Int
    /// Which of `activities`.
    public var activity: Int
    /// The activity's beat, 0 to 1.
    public var phase: Double
    /// How far into it they are, 0 to 1 (the pose eased in and out).
    public var intensity: Double
    /// Their place in the pair, 0 or 1 (a soloist's is 0).
    public var role: Int
    /// How much higher the partner's head is (m).
    public var partnerHeightDelta: Double

    public init(id: Int, activity: Int, phase: Double, intensity: Double, role: Int, partnerHeightDelta: Double) {
        self.id = id
        self.activity = activity
        self.phase = phase
        self.intensity = intensity
        self.role = role
        self.partnerHeightDelta = partnerHeightDelta
    }

    /// green-poses.js `activities`, in GREEN.activities' order.
    public static let activities = ["walk", "idle", "dance", "pushup", "laugh", "hug", "kiss"]
    /// A move's numbers (GREEN_MOVE): id, activity, phase, intensity, role, partnerHeightDelta.
    public static let width = 6

    /// The moves of a packed list (drive-core.mjs nearGreenPacked), by id; an unfinished last one is left out.
    public static func moves(packed values: [Double]) -> [Int: GreenMove] {
        var out: [Int: GreenMove] = [:]
        var at = 0
        while at + width <= values.count {
            let id = values[at], kind = values[at + 1]
            if id.isFinite, kind.isFinite, kind >= 0, Int(kind.rounded()) < activities.count,
               values[at + 2].isFinite, values[at + 3].isFinite, values[at + 4].isFinite, values[at + 5].isFinite {
                out[Int(id.rounded())] = GreenMove(id: Int(id.rounded()), activity: Int(kind.rounded()), phase: values[at + 2], intensity: values[at + 3],
                                                   role: Int(values[at + 4].rounded()), partnerHeightDelta: values[at + 5])
            }
            at += width
        }
        return out
    }
}

/// Lays a green visitor's activity over a near body's bones as green-poses.js createGreenActor's
/// update does after its mixer (see GreenMove). Everything is worked in the actor's own frame (the
/// page's `point()`: a bone's place under the anchor), with the body under the actor's pivot, which
/// the pose rolls for a push-up, lowers for a dance or moves for a hug; the pose returns the pivot,
/// under which the skeleton's top bone hangs with the scene's own nodes. visionos/tools/near-pose.mjs
/// `nearGreen` is the same in JavaScript, held to the game's own poses on its own bodies by
/// visionos/tests/green-visitors.spec-node.mjs.
public enum GreenPose {
    /// What createGreenActor works out from a body as made (the idle clip's first pose): its bones by
    /// their names less `Bip01_`, whether it has both arms and feet, the head's height, which way is
    /// left, each palm's planted spot for a push-up with the arm's length, the lips and the torso.
    public struct Actor: Equatable {
        /// A push-up's planted palm: across (x) and ahead (z) in the actor's frame, and the arm's length as made.
        public struct Palm: Equatable {
            public var x: Double
            public var z: Double
            public var arm: Double
        }
        public var bones: [String: Int]
        public var limbs: Bool
        public var headHeight: Double
        public var leftSign: Double
        /// Each side's ("L", "R") planted palm.
        public var planted: [String: Palm]
        public var hasMouth: Bool
        public var torso: Int?

        /// green-poses.js toeName(side): the toe where the body has one, else the foot.
        func toe(_ side: String) -> String { bones["\(side)_Toe0"] != nil ? "\(side)_Toe0" : "\(side)_Foot" }
    }

    /// A body's actor from its bones' names (in its skeleton's order), its parents, the scene's own
    /// nodes above the top bone (`chain`) and its bones as made (`creation`: the idle clip's first
    /// pose, NearPoser.locals); nil for a body without bones.
    public static func actor(names: [String], parents: [Int], chain: simd_double4x4, creation: [BonePose]) -> Actor? {
        guard !names.isEmpty, names.count == parents.count, creation.count == names.count else { return nil }
        var bones: [String: Int] = [:]
        for (j, name) in names.enumerated() {
            let short = name.replacingOccurrences(of: "^Bip01[ _]", with: "", options: .regularExpression).replacingOccurrences(of: " ", with: "_")
            if bones[short] == nil { bones[short] = j }
        }
        var places = [simd_double4x4](repeating: matrix_identity_double4x4, count: names.count)
        for j in names.indices { places[j] = (parents[j] < 0 ? chain : places[parents[j]]) * creation[j].matrix }
        func point(_ name: String) -> SIMD3<Double> { let m = places[bones[name]!]; return SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z) }
        let sides = ["L", "R"]
        let limbs = sides.allSatisfy { s in ["UpperArm", "Forearm", "Hand", "Foot"].allSatisfy { bones["\(s)_\($0)"] != nil } }
        let headHeight = bones["Head"] != nil ? point("Head").y : 1.55
        var leftSign = 1.0
        if limbs { let s = signum(point("L_UpperArm").x); leftSign = s == 0 ? 1 : s }
        var actor = Actor(bones: bones, limbs: limbs, headHeight: headHeight, leftSign: leftSign, planted: [:],
                          hasMouth: bones["MUpperLip"] != nil && bones["MBottomLip"] != nil, torso: bones["Spine1"])
        if limbs {
            // (each palm over a patch of grass through the repetition, from the rig's proportions)
            for side in sides {
                let toe = point(actor.toe(side)), shoulder = point("\(side)_UpperArm"), elbow = point("\(side)_Forearm")
                let arm = length(shoulder - elbow) + length(point("\(side)_Hand") - elbow)
                let reach = hypot(shoulder.y - toe.y, shoulder.z - toe.z)
                let across = signum(shoulder.x)
                actor.planted[side] = Actor.Palm(x: shoulder.x + (across == 0 ? 1 : across) * 0.042,
                                                 z: toe.z - max(0, reach * reach - (arm * 0.51) * (arm * 0.51)).squareRoot(), arm: arm)
            }
        }
        return actor
    }

    /// Math.sign (NaN and -0 as 0: the page's `||1` takes either as 1).
    static func signum(_ v: Double) -> Double { v > 0 ? 1 : v < 0 ? -1 : 0 }
    /// Vector3.length / distanceTo: the root of the sum.
    static func length(_ v: SIMD3<Double>) -> Double { (v.x * v.x + v.y * v.y + v.z * v.z).squareRoot() }
    /// three.js MathUtils.clamp, lerp.
    static func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double { max(lo, min(hi, v)) }
    static func lerp(_ x: Double, _ y: Double, _ t: Double) -> Double { (1 - t) * x + t * y }

    /// The move laid over the bones (`locals`, each in its parent's frame; changed in place):
    /// `parents` the skeleton's parents (-1 for the top bone, under `chain`). Returns the pivot's
    /// matrix: identity for one walking or standing, or a body that cannot do the activity.
    public static func pose(_ actor: Actor, parents: [Int], chain: simd_double4x4, locals: inout [BonePose], move: GreenMove) -> simd_double4x4 {
        let count = locals.count
        guard count == parents.count, GreenMove.activities.indices.contains(move.activity) else { return matrix_identity_double4x4 }
        let activity = GreenMove.activities[move.activity]
        // (green-poses.js: `previousCustom=activity!=='walk'&&activity!=='idle'&&intensity>0`; supports(name): limbs and a head)
        guard activity != "walk", activity != "idle", move.intensity > 0, actor.limbs, actor.bones["Head"] != nil else { return matrix_identity_double4x4 }
        var world = [simd_double4x4](repeating: matrix_identity_double4x4, count: count)
        var pivotX = 0.0, pivotPosition = SIMD3<Double>(0, 0, 0), pivot = matrix_identity_double4x4, top = chain
        // (Object3D.updateMatrixWorld: the pivot turned 'XYZ' by (pivotX, 0, 0), the top bone under it and the chain, each other under its parent)
        func update() {
            pivot = BonePose(position: pivotPosition, turn: TumblePose.fromAxisAngle(SIMD3(1, 0, 0), pivotX), scale: SIMD3(repeating: 1)).matrix
            top = pivot * chain
            for j in 0..<count { world[j] = (parents[j] < 0 ? top : world[parents[j]]) * locals[j].matrix }
        }
        func has(_ name: String) -> Bool { actor.bones[name] != nil }
        func parentOf(_ j: Int) -> simd_double4x4 { parents[j] < 0 ? top : world[parents[j]] }
        func point(_ name: String) -> SIMD3<Double> { let m = world[actor.bones[name]!]; return SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z) }
        // green-poses.js turn(name, direction, radians)
        func turn(_ name: String, _ direction: SIMD3<Double>, _ radians: Double) {
            guard let j = actor.bones[name] else { return }
            let axis = TumblePose.rotate(direction, TumblePose.conjugate(TumblePose.worldTurn(parentOf(j))))
            locals[j].turn = TumblePose.normalize(TumblePose.multiply(TumblePose.fromAxisAngle(axis, radians), locals[j].turn))
            update()
        }
        // green-poses.js aim(name, child, goal)
        func aim(_ name: String, _ child: String, _ goal: SIMD3<Double>) {
            let j = actor.bones[name]!, from0 = point(name)
            let to = TumblePose.unit(point(child) - from0), from = TumblePose.unit(goal - from0)
            let parentQ = TumblePose.conjugate(TumblePose.worldTurn(parentOf(j)))
            locals[j].turn = TumblePose.normalize(TumblePose.multiply(TumblePose.fromUnitVectors(TumblePose.rotate(to, parentQ), TumblePose.rotate(from, parentQ)), locals[j].turn))
            update()
        }
        // green-poses.js reach(side, x, y, z, poleX, poleY, poleZ): both arm segments solved to put the wrist there
        func reach(_ side: String, _ goal: SIMD3<Double>, _ pole: SIMD3<Double>) {
            let a = "\(side)_UpperArm", f = "\(side)_Forearm", h = "\(side)_Hand"
            let origin = point(a), upper = point(f), lower = point(h)
            let l1 = length(upper - origin), l2 = length(lower - upper)
            var offset = goal - origin
            let d = clamp(length(offset), abs(l1 - l2) + 0.001, l1 + l2 - 0.001)
            offset = TumblePose.unit(offset)
            let bend = TumblePose.unit(pole - offset * simd_dot(pole, offset))
            let along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
            let elbow = origin + offset * along + bend * max(0, l1 * l1 - along * along).squareRoot()
            aim(a, f, elbow)
            aim(f, h, origin + offset * d)
        }
        let up = SIMD3<Double>(0, 1, 0), sideways = SIMD3<Double>(1, 0, 0), forward = SIMD3<Double>(0, 0, 1)
        update()
        let k = clamp(move.intensity, 0, 1), tau = Double.pi * 2
        let beat = sin(tau * move.phase), accent = cos(tau * move.phase), role = move.role
        let chuckle = activity == "laugh" ? 0.5 + 0.32 * beat + 0.18 * sin(2 * tau * move.phase + 0.35) : 0
        switch activity {
        case "pushup":
            // (rolled about the toes while the chest lowers; the wrists follow the shoulder down, then stay planted)
            let toe = actor.toe("L")
            let t0 = point(toe), toeY = t0.y, toeZ = t0.z
            let shoulder = point("L_UpperArm"), dy = shoulder.y - toeY, dz = shoulder.z - toeZ
            let stretch = (0.54 - 0.24 * beat) * (actor.planted["L"]?.arm ?? 0) // (the page's `extension`: a word Swift keeps)
            let tilt = atan2(dz, dy) + acos(clamp(stretch / hypot(dy, dz), 0, 1))
            pivotX = -tilt * k
            update()
            let t1 = point(toe), newToeZ = t1.z, lowToe = min(t1.y, point(actor.toe("R")).y)
            pivotPosition = SIMD3(0, (0.022 - lowToe) * k, toeZ - newToeZ)
            update()
            turn("Head", sideways, 0.25 * k)
        case "dance":
            turn("Spine1", up, 0.22 * beat * k)
            turn("Spine2", forward, 0.12 * accent * k)
            pivotPosition.y = -0.028 * (1 - accent * accent) * k
            update()
        case "laugh":
            // (a double chuckle through the ribcage; the feet stay planted)
            turn("Spine1", sideways, -(0.10 + 0.27 * chuckle) * k)
            turn("Spine2", forward, (role != 0 ? 1 : -1) * (0.025 + 0.075 * chuckle) * k)
            turn("Head", sideways, (0.04 + 0.15 * accent) * k)
            turn("MJaw", sideways, -(0.09 + 0.20 * chuckle) * k)
        default:
            let isKiss = activity == "kiss", delta = clamp(move.partnerHeightDelta, -0.27, 0.27)
            turn("Spine1", sideways, -(isKiss ? 0.16 : 0.19) * k)
            turn("Head", forward, (isKiss ? 0.50 : 0.11) * k)
            if isKiss { turn("Head", up, -0.10 * k) }
            turn("Head", sideways, (-delta * 0.7 + 0.05) * k)
            if isKiss, actor.hasMouth, let torso = actor.torso {
                // (both meet at the average head height: only the upper body moves, the torso's bone in its parent's frame)
                let mouth = point("MUpperLip") + (point("MBottomLip") - point("MUpperLip")) * 0.5
                let dx = (-0.003 - mouth.x) * k, dy = clamp(actor.headHeight + delta * 0.5 - 0.004 - mouth.y, -0.085, 0.085) * k
                let inverse = parentOf(torso).inverse
                let origin = TumblePose.transform(SIMD3(0, 0, 0), inverse), moved = TumblePose.transform(SIMD3(dx, dy, 0), inverse)
                locals[torso].position += moved - origin
                update()
            } else {
                pivotPosition.y = (delta < 0 ? delta * 0.46 : min(0.035, delta * 0.3)) * k
                pivotPosition.x = 0.065 * k
                update()
            }
        }
        for side in ["L", "R"] {
            let sign = side == "L" ? actor.leftSign : -actor.leftSign
            let hand = "\(side)_Hand", h = point(hand), sy = point("\(side)_UpperArm").y
            switch activity {
            case "pushup":
                let support = clamp((k - 0.42) / 0.58, 0, 1), palm = actor.planted[side] ?? Actor.Palm(x: 0, z: 0, arm: 0)
                reach(side, SIMD3(lerp(h.x, palm.x, k), lerp(h.y, 0.042, support), lerp(h.z, palm.z, k)), SIMD3(sign * 0.65, 0.1, 1))
                let finger = "\(side)_Finger22"
                if has(finger) {
                    let origin = point(hand), upper = point(finger)
                    var target = origin + (upper - origin) * (1 - k)
                    target.y -= 0.023 * k
                    target.z -= 0.16 * k
                    aim(hand, finger, target)
                }
            case "hug", "kiss":
                let hug = activity == "hug"
                let targetY = sy - (hug ? 0.085 : 0.16) + (role == 0 ? 0.035 : -0.035) + clamp(move.partnerHeightDelta, -0.24, 0.24) * 0.45
                reach(side, SIMD3(lerp(h.x, sign * (hug ? 0.15 : 0.20), k), lerp(h.y, targetY, k), lerp(h.z, hug ? -0.53 : -0.33, k)), SIMD3(sign, 0, -0.12))
            case "dance":
                let wave = beat * sign
                turn("\(side)_Thigh", sideways, -(0.13 + 0.12 * wave) * k)
                turn("\(side)_Calf", sideways, (0.24 + 0.22 * wave) * k)
                reach(side, SIMD3(lerp(h.x, sign * (0.40 + 0.07 * accent), k), lerp(h.y, sy - 0.16 + 0.25 * wave, k), lerp(h.z, -0.20 - 0.13 * accent * sign, k)),
                      SIMD3(sign, -0.3, 0.2))
            default:
                // (one stifles a laugh, the other laughs openly toward the first; the spare hand across the belly)
                let gesturing = side == (role != 0 ? "R" : "L")
                let mouth = gesturing && role == 0
                let landmark = mouth && has("MUpperLip") ? "MUpperLip" : mouth ? "Head" : "Spine1"
                let l = point(landmark)
                var goal = SIMD3(l.x + sign * 0.10, l.y - 0.025, l.z - 0.18)
                if mouth { goal = SIMD3(l.x + sign * 0.095, l.y - 0.10, l.z - 0.065) }
                else if gesturing { goal = SIMD3(sign * (0.28 + 0.09 * chuckle), sy - 0.27 + 0.17 * chuckle, -0.28 - 0.09 * chuckle) }
                reach(side, SIMD3(lerp(h.x, goal.x, k), lerp(h.y, goal.y, k), lerp(h.z, goal.z, k)), SIMD3(sign, -0.65, 0.20))
                let finger = "\(side)_Finger22"
                if has(finger), !gesturing || mouth {
                    var target = point(finger)
                    let upper = SIMD3(mouth ? l.x + sign * 0.018 : l.x - sign * 0.045, mouth ? l.y + 0.005 : l.y - 0.035, l.z - (mouth ? 0.028 : 0.19))
                    target += (upper - target) * k
                    aim(hand, finger, target)
                }
            }
        }
        return pivot
    }
}
