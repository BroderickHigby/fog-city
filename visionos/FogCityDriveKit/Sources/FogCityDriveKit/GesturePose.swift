import Foundation
import simd

/// A near body's arms while its person cheers or films a car going by fast, as the web game lays
/// them over the clips (waterfront/promenade/gestures.mjs, which view.js calls for each near body
/// but the fare's rider's, after the head's glance: `if(w.thrill&&!w.robot&&gestures.apply(root,
/// w.thrill.kind,thrillWeight(w,state.tick),-root.rotation.y,time,w.id%6,phoneAt))`). The crowd
/// decides who reacts and how (thrills.mjs: a car past 14 m/s within 13 m; some cheer with a hop,
/// some film it); the drive core hands over the gesture, its weight (the arms going up and coming
/// down), the view's clock and the person's offset (core/near-bodies.mjs NEAR_GESTURE,
/// drive-core.mjs nearGesturesPacked). GesturePose aims each upper arm and forearm as gestures.mjs
/// aims them and puts a filming person's phone between their hands. visionos/tools/near-pose.mjs
/// `nearGesture` is the same in JavaScript, held to the game's own gestures on its own bodies by
/// visionos/tests/near-gestures.spec-node.mjs.
public struct NearGesture: Equatable {
    /// The person's id in the crowd.
    public var id: Int
    /// Which of `kinds`.
    public var kind: Int
    /// thrillWeight: 0 to 1 as the arms go up and come down.
    public var weight: Double
    /// The view's clock (s), which the cheer's wave follows.
    public var time: Double
    /// The person's own offset (`w.id%6`).
    public var phase: Double

    public init(id: Int, kind: Int, weight: Double, time: Double, phase: Double) {
        self.id = id
        self.kind = kind
        self.weight = weight
        self.time = time
        self.phase = phase
    }

    /// gestures.mjs POSES, in core/near-bodies.mjs GESTURE_KINDS' order.
    public static let kinds = ["cheer", "fist", "hands", "laugh", "film"]
    public static let film = 4
    /// A gesture's numbers (NEAR_GESTURE): id, kind, weight, time, phase.
    public static let width = 5

    /// The gestures of a packed list (drive-core.mjs nearGesturesPacked), by id; an unfinished last one is left out.
    public static func gestures(packed values: [Double]) -> [Int: NearGesture] {
        var out: [Int: NearGesture] = [:]
        var at = 0
        while at + width <= values.count {
            let id = values[at], kind = values[at + 1]
            if id.isFinite, kind.isFinite, kind >= 0, Int(kind.rounded()) < kinds.count, values[at + 2].isFinite, values[at + 3].isFinite, values[at + 4].isFinite {
                out[Int(id.rounded())] = NearGesture(id: Int(id.rounded()), kind: Int(kind.rounded()), weight: values[at + 2], time: values[at + 3], phase: values[at + 4])
            }
            at += width
        }
        return out
    }

    /// gestures.mjs POSES[kind](s, t, p): the way of the upper arm and of the forearm, in the body's
    /// own frame ([right, up, forward]); `s` 1 for the right arm, -1 for the left.
    public static func ways(kind: Int, side s: Double, t: Double, p: Double) -> (upper: SIMD3<Double>, fore: SIMD3<Double>) {
        switch kind {
        case 0: // cheer
            let k = sin(t * 9 + p) * 0.16
            return (SIMD3(0.42 * s + k, 0.9, 0.12), SIMD3(0.14 * s + k * 1.6, 1, 0.1))
        case 1: // fist
            if s > 0 { return (SIMD3(0.5, 0.3, 0.62), SIMD3(0.1 + sin(t * 13 + p) * 0.22, 1, 0.3 + cos(t * 13 + p) * 0.18)) }
            return (SIMD3(-0.62, -0.72, -0.1), SIMD3(0.72, -0.35, 0.45))
        case 2: // hands
            let k = sin(t * 5 + p) * 0.14
            return (SIMD3(0.66 * s, -0.35 + k, 0.45), SIMD3(0.5 * s, 0.75 + k, 0.42))
        case 3: // laugh
            let k = sin(t * 17 + p) * 0.06
            return (SIMD3(0.34 * s, -0.85, 0.16 + k), SIMD3(-0.62 * s, -0.12 + k, 0.72))
        default: // film
            return (SIMD3(0.3 * s, -0.42, 0.8), SIMD3(-0.42 * s, 0.72, 0.62))
        }
    }
}

/// Lays a gesture over a near body's bones as gestures.mjs does (see NearGesture).
public enum GesturePose {
    /// One arm's bones: the upper arm, the forearm and the hand (by place in the skeleton).
    public struct Arm: Equatable {
        public var upper: Int
        public var fore: Int
        public var hand: Int
    }

    /// A skeleton's arms by its bones' names (in its order), the right one first (gestures.mjs
    /// `ARMS = ['R', 'L']`, `Bip01_<side>_UpperArm`, `_Forearm`, `_Hand`); nil if a bone is missing
    /// (its rigOf: no gesture on that body).
    public static func arms(names: [String]) -> [Arm]? {
        var out: [Arm] = []
        for side in ["R", "L"] {
            guard let upper = names.firstIndex(of: "Bip01_\(side)_UpperArm"), let fore = names.firstIndex(of: "Bip01_\(side)_Forearm"),
                  let hand = names.firstIndex(of: "Bip01_\(side)_Hand") else { return nil }
            out.append(Arm(upper: upper, fore: fore, hand: hand))
        }
        return out
    }

    /// The gesture laid over the bones (`locals`, each in its parent's frame; changed in place):
    /// `parents` the skeleton's parents (-1 for the top bone, under `chain`), `root` the matrix that
    /// puts the body's frame in the world (NearPose.root), `heading` the way the body faces
    /// (`-root.rotation.y`: its yaw). Returns where the phone is (gestures.mjs `phone`) for one who
    /// films with the arms at least 0.6 of the way up, else nil.
    public static func pose(_ arms: [Arm], parents: [Int], chain: simd_double4x4, locals: inout [BonePose], root: simd_double4x4, gesture: NearGesture, heading: Double) -> simd_double4x4? {
        guard gesture.weight > 0.01, arms.count == 2, locals.count == parents.count else { return nil }
        let count = locals.count, top = root * chain
        var world = [simd_double4x4](repeating: matrix_identity_double4x4, count: count)
        // (Object3D.updateMatrixWorld: each bone under its parent, the top one under the chain)
        func update() {
            for j in 0..<count {
                let parent = parents[j]
                world[j] = (parent < 0 ? top : world[parent]) * locals[j].matrix
            }
        }
        func at(_ j: Int) -> SIMD3<Double> { SIMD3(world[j].columns.3.x, world[j].columns.3.y, world[j].columns.3.z) }
        let sine = sin(heading), cosine = cos(heading)
        // gestures.mjs aim(bone, child, dir, heading, weight)
        func aim(_ bone: Int, _ child: Int, _ dir: SIMD3<Double>) {
            let from = TumblePose.unit(at(child) - at(bone))
            // (the body faces its compass heading: forward is (sin h, -cos h))
            let to = TumblePose.unit(SIMD3(dir.x * cosine + dir.z * sine, dir.y, dir.x * sine - dir.z * cosine))
            let turn = slerp(SIMD4(0, 0, 0, 1), TumblePose.fromUnitVectors(from, to), gesture.weight)
            let turned = TumblePose.multiply(turn, TumblePose.worldTurn(world[bone]))
            let parent = parents[bone] < 0 ? top : world[parents[bone]]
            locals[bone].turn = TumblePose.multiply(TumblePose.conjugate(TumblePose.worldTurn(parent)), turned)
            update()
        }
        update()
        for (i, arm) in arms.enumerated() {
            let ways = NearGesture.ways(kind: gesture.kind, side: i == 0 ? 1 : -1, t: gesture.time, p: gesture.phase)
            aim(arm.upper, arm.fore, ways.upper)
            aim(arm.fore, arm.hand, ways.fore)
        }
        guard gesture.kind == NearGesture.film, gesture.weight >= 0.6 else { return nil }
        // (the phone between the hands, a little up and ahead, turned with the body)
        var a = (at(arms[0].hand) + at(arms[1].hand)) * 0.5
        a.y += 0.07
        a.x += sine * 0.05
        a.z -= cosine * 0.05
        let q = TumblePose.fromAxisAngle(SIMD3(0, 1, 0), -heading)
        return BonePose(position: a, turn: q, scale: SIMD3(repeating: 1)).matrix
    }

    /// A matrix in single precision, for RealityKit's transform.
    public static func single(_ m: simd_double4x4) -> simd_float4x4 {
        func column(_ c: SIMD4<Double>) -> SIMD4<Float> { SIMD4<Float>(Float(c.x), Float(c.y), Float(c.z), Float(c.w)) }
        return simd_float4x4(columns: (column(m.columns.0), column(m.columns.1), column(m.columns.2), column(m.columns.3)))
    }

    /// three.js Quaternion.slerp (`a.slerp(b, t)`), as it is.
    static func slerp(_ a: SIMD4<Double>, _ b: SIMD4<Double>, _ t: Double) -> SIMD4<Double> {
        var q = b
        var dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w
        if dot < 0 {
            q = -q
            dot = -dot
        }
        var s = 1 - t, u = t
        if dot < 0.9995 {
            let theta = acos(dot), sine = sin(theta)
            s = sin(s * theta) / sine
            u = sin(u * theta) / sine
            return a * s + q * u
        }
        return TumblePose.normalize(a * s + q * u)
    }
}
