import Foundation
import simd

/// The fare getting into and out of the cab as the web game draws it (waterfront/boarding): the
/// rider walks to the curbside rear door, swings it open, steps in through it and sits, and at the
/// drop steps out through it the same way back (the open taxi's own door move, door-move.mjs), one
/// continuous motion on the body the game seats. The drive core runs the
/// game's own createBoarding on that body (core/boarding.mjs, the scene's boarding record) and
/// says, each tick the rider is getting in or out, where each of the body's joints is
/// (drive-core.mjs boardingPacked): the app gives them to the rider's skinned body
/// (rider-<body>.skin) as its joints' transforms. The joints are the skin's, in its order; each is
/// in its parent's frame, the top joint in the frame the skin is drawn in (the cab's sprung body,
/// where the game's occupants hang).
public struct BoardingPose: Equatable {
    /// The motion (core/boarding.mjs BOARDING_MODES): main.js's entryMode while 'boarding' and
    /// exitMode while 'exiting'. The game's open crossover taxi takes its own rear door both ways
    /// (door-in, door-out); a car with a roof boards and alights.
    public enum Mode: Int, Equatable {
        case board = 1, alight, doorIn, doorOut
        /// A way in (the rest are ways out).
        public var entering: Bool { self == .board || self == .doorIn }
    }
    /// The body: its place in the scene's rider bodies (RIDER_FILES' order).
    public var body: Int
    public var mode: Mode
    /// Seconds into the motion.
    public var t: Double
    /// Each joint of the body's skin in its parent's frame (the top joint in the drawing frame).
    public var joints: [BonePose]

    /// A pose's numbers before its joints (BOARDING_ROW: body, mode, t, joints), and each joint's
    /// (BOARDING_JOINT: position x, y, z, turn x, y, z, w, scale x, y, z).
    public static let width = 4
    public static let jointWidth = 10

    public init(body: Int, mode: Mode, t: Double, joints: [BonePose]) {
        self.body = body
        self.mode = mode
        self.t = t
        self.joints = joints
    }

    /// The pose of a packed list (drive-core.mjs boardingPacked); nil for none, or for a list that
    /// does not read as one.
    public static func pose(packed values: [Double]) -> BoardingPose? {
        guard values.count >= width else { return nil }
        let body = values[0], code = values[1], t = values[2], n = values[3]
        guard values.allSatisfy({ $0.isFinite }), body >= 0, let mode = Mode(rawValue: Int(code.rounded())),
              n >= 0, n < 10_000, values.count == width + Int(n.rounded()) * jointWidth else { return nil }
        let joints = (0..<Int(n.rounded())).map { j -> BonePose in
            let a = width + j * jointWidth
            return BonePose(position: SIMD3(values[a], values[a + 1], values[a + 2]),
                            turn: SIMD4(values[a + 3], values[a + 4], values[a + 5], values[a + 6]),
                            scale: SIMD3(values[a + 7], values[a + 8], values[a + 9]))
        }
        return BoardingPose(body: Int(body.rounded()), mode: mode, t: t, joints: joints)
    }

    /// The pose a share `t` (0...1) of the way from one tick's to the next: the later tick's, mixed
    /// from the earlier one's where it is the same motion of the same body going on (each joint's
    /// position and scale mixed straight, its turn by slerpFlat, as the near bodies are); a motion
    /// begun, changed or ended shows as the later tick has it.
    public static func between(_ a: BoardingPose?, _ b: BoardingPose?, _ t: Double) -> BoardingPose? {
        guard let a, let b, t < 1, a.body == b.body, a.mode == b.mode, a.joints.count == b.joints.count, b.t >= a.t else { return b }
        let share = max(t, 0)
        var mixed = b
        mixed.t = a.t + (b.t - a.t) * share
        for j in b.joints.indices {
            let p = a.joints[j], q = b.joints[j]
            mixed.joints[j].position = p.position + (q.position - p.position) * share
            mixed.joints[j].scale = p.scale + (q.scale - p.scale) * share
            mixed.joints[j].turn = NearClipFile.slerpFlat(p.turn, q.turn, share)
        }
        return mixed
    }

    /// Each joint's place in the drawing frame, its parent's place times its own (`parents`: the
    /// skin's, SkinFile.Joint.parent, -1 for the top joint); nil if they are not the pose's joints.
    public func places(parents: [Int]) -> [simd_double4x4]? {
        guard parents.count == joints.count else { return nil }
        var out: [simd_double4x4] = []
        out.reserveCapacity(joints.count)
        for (j, parent) in parents.enumerated() {
            guard parent < j else { return nil }
            out.append(parent < 0 ? joints[j].matrix : out[parent] * joints[j].matrix)
        }
        return out
    }
}
