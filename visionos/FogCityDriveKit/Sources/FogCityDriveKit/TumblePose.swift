import Foundation
import simd

/// A person near the cab who is knocked over, leaps or gets up (waterfront/promenade/tumble.mjs,
/// run by the drive core with the game's crowd): the fourteen joints the tumble puts their body at
/// (skateboard/points.mjs `J`: crown, neck, shoulders, hips, elbows, hands, knees, ankles), where
/// their eyes go and the way their shoes point, as promenade/tumble-body.js hands them to the
/// body's pose (core/near-bodies.mjs NEAR_FALL, drive-core.mjs nearFallsPacked).
public struct NearFall: Equatable {
    /// A fall's numbers before its joints: the id, whether it has a look and the look, whether the
    /// shoes are set and their way; then NearFall.joints joints of three numbers each.
    public static let head = 9
    public static let joints = 14
    public static var width: Int { head + joints * 3 }

    /// The fourteen joints in the world (skateboard/points.mjs `J`'s order).
    public var points: [SIMD3<Double>]
    /// Where the eyes go (the fall's `look`), or nil: with the trunk.
    public var look: SIMD3<Double>?
    /// The way both shoes point (on their feet: ahead), or nil: with the shins (in the air, on the
    /// ground and while they get up from it).
    public var shoes: SIMD3<Double>?

    public init(points: [SIMD3<Double>], look: SIMD3<Double>?, shoes: SIMD3<Double>?) {
        self.points = points
        self.look = look
        self.shoes = shoes
    }

    /// The falls of a packed list (drive-core.mjs nearFallsPacked: NearFall.width numbers each), by
    /// the person's id. A cut-off last fall, or one with a number that is not finite, is not read.
    public static func falls(packed values: [Double]) -> [Int: NearFall] {
        var out: [Int: NearFall] = [:]
        var at = 0
        while at + width <= values.count {
            let row = Array(values[at..<(at + width)])
            at += width
            guard row.allSatisfy({ $0.isFinite }) else { continue }
            var points: [SIMD3<Double>] = []
            points.reserveCapacity(joints)
            for j in 0..<joints {
                let p = head + j * 3
                points.append(SIMD3(row[p], row[p + 1], row[p + 2]))
            }
            let look: SIMD3<Double>? = row[1] > 0.5 ? SIMD3(row[2], row[3], row[4]) : nil
            let shoes: SIMD3<Double>? = row[5] > 0.5 ? SIMD3(row[6], row[7], row[8]) : nil
            out[Int(row[0].rounded())] = NearFall(points: points, look: look, shoes: shoes)
        }
        return out
    }
}

/// The tumble's pose on a skinned body as the web game puts it there (promenade/tumble-body.js over
/// skateboard/body.js `pose`, which view.js and run-club.js call after the body's clips): the trunk
/// set by the hips and the shoulders, each limb aimed at its next joint, the head looking where the
/// fall says and the shoes pointing their way. visionos/tools/near-pose.mjs `nearTumble` is the same
/// in JavaScript, held to the game's own bodies by visionos/tests/near-falls.spec-node.mjs; this
/// follows it line for line, three.js's own sums (Quaternion.setFromUnitVectors,
/// setFromRotationMatrix, Matrix4.decompose) included.
public enum TumblePose {
    /// skateboard/points.mjs `J`.
    public static let shL = 2, shR = 3, hipL = 4, hipR = 5, elL = 6, haL = 7, elR = 8, haR = 9, knL = 10, anL = 11, knR = 12, anR = 13

    /// skateboard/body.js `LIMBS`: each limb's bone, the bone at its end, the joint it is aimed at
    /// and the joint it starts from (an elbow or a knee is aimed from its shoulder or hip as drawn;
    /// a hand or an ankle from where its bone is now).
    public static let limbs: [(bone: String, end: String, to: Int, from: Int)] = [
        ("L_UpperArm", "L_Forearm", elL, shL), ("L_Forearm", "L_Hand", haL, elL), ("R_UpperArm", "R_Forearm", elR, shR), ("R_Forearm", "R_Hand", haR, elR),
        ("L_Thigh", "L_Calf", knL, hipL), ("L_Calf", "L_Foot", anL, knL), ("R_Thigh", "R_Calf", knR, hipR), ("R_Calf", "R_Foot", anR, knR)]

    /// The bones the pose turns, by their place in a body's skeleton.
    public struct Bones {
        public var pelvis: Int, spine: Int, neck: Int, head: Int
        public var upperArmL: Int, upperArmR: Int, thighL: Int, thighR: Int
        /// Each side's foot and toe.
        public var feet: [(foot: Int, toe: Int)]
        /// LIMBS in order: the bone, the bone at its end, the joint it is aimed at, the one it starts from, and whether it is aimed from that joint.
        public var limbs: [(bone: Int, end: Int, to: Int, from: Int, fromJoint: Bool)]
    }

    /// body.js `find`: the bones of a skeleton named `names` (its order; `Bip01_…`), or nil when one is missing.
    public static func bones(names: [String]) -> Bones? {
        var index: [String: Int] = [:]
        for (j, name) in names.enumerated() where index[name] == nil { index[name] = j }
        func get(_ n: String) -> Int? { index["Bip01_" + n] }
        guard let pelvis = get("Pelvis"), let spine = get("Spine1") ?? get("Spine"), let neck = get("Neck"), let head = get("Head"),
              let footL = get("L_Foot"), let toeL = get("L_Toe0"), let footR = get("R_Foot"), let toeR = get("R_Toe0") else { return nil }
        var limbBones: [(bone: Int, end: Int, to: Int, from: Int, fromJoint: Bool)] = []
        for limb in limbs {
            guard let bone = get(limb.bone), let end = get(limb.end) else { return nil }
            let fromJoint = limb.to == elL || limb.to == elR || limb.to == knL || limb.to == knR
            limbBones.append((bone, end, limb.to, limb.from, fromJoint))
        }
        guard let armL = get("L_UpperArm"), let armR = get("R_UpperArm"), let thighL = get("L_Thigh"), let thighR = get("R_Thigh") else { return nil }
        return Bones(pelvis: pelvis, spine: spine, neck: neck, head: head, upperArmL: armL, upperArmR: armR, thighL: thighL, thighR: thighR,
                     feet: [(footL, toeL), (footR, toeR)], limbs: limbBones)
    }

    /// The tumble's pose on a body: `locals` its bones as the clips left them (in their parents'
    /// frames; changed in place), `parents` its skeleton's parents (-1 for the top bone, which is
    /// under `chain`), `root` the matrix that puts the body's frame in the world (NearPose.root),
    /// `fall` the tumble's joints, look and shoes.
    public static func pose(_ bones: Bones, parents: [Int], chain: simd_double4x4, locals: inout [BonePose], root: simd_double4x4, fall: NearFall) {
        guard fall.points.count == NearFall.joints, locals.count == parents.count else { return }
        let P = fall.points, count = locals.count
        let top = root * chain
        var world = [simd_double4x4](repeating: matrix_identity_double4x4, count: count)
        // (Object3D.updateMatrixWorld: each bone under its parent, the top one under the chain)
        func update() {
            for j in 0..<count {
                let parent = parents[j]
                world[j] = (parent < 0 ? top : world[parent]) * locals[j].matrix
            }
        }
        func parentWorld(_ j: Int) -> simd_double4x4 { parents[j] < 0 ? top : world[parents[j]] }
        func at(_ j: Int) -> SIMD3<Double> { SIMD3(world[j].columns.3.x, world[j].columns.3.y, world[j].columns.3.z) }
        func turnOf(_ j: Int) -> SIMD4<Double> { worldTurn(world[j]) }
        // body.js turnWorld: the bone turned by `by` in the world (its children follow).
        func turnWorld(_ j: Int, _ by: SIMD4<Double>) {
            let qa = turnOf(j), qp = conjugate(worldTurn(parentWorld(j)))
            locals[j].turn = multiply(multiply(qp, by), qa)
            update()
        }
        update()
        // The face's own way before anything turns, to know later where it looks.
        let rootTurn = worldTurn(root)
        let face = rotate(SIMD3(0, 0, -1), rootTurn), faced = conjugate(turnOf(bones.head))
        let ways = bones.feet.map { rotate(at($0.toe) - at($0.foot), conjugate(turnOf($0.foot))) }
        let from = trunk(at(bones.upperArmL), at(bones.upperArmR), at(bones.thighL), at(bones.thighR))
        let to = trunk(P[shL], P[shR], P[hipL], P[hipR])
        turnWorld(bones.pelvis, multiply(to, conjugate(from)))
        // Hips where the joints say.
        let thighs = (at(bones.thighL) + at(bones.thighR)) * 0.5
        let hips = (P[hipL] + P[hipR]) * 0.5
        let goal = at(bones.pelvis) + (hips - thighs)
        locals[bones.pelvis].position = transform(goal, parentWorld(bones.pelvis).inverse)
        update()
        // The chest turns on over the hips toward the shoulders.
        let shoulders = unit(at(bones.upperArmL) - at(bones.upperArmR))
        turnWorld(bones.spine, fromUnitVectors(shoulders, unit(P[shL] - P[shR])))
        for limb in bones.limbs {
            let a = at(limb.bone), b = unit(at(limb.end) - a)
            // (aimed from the joint as drawn: small differences of measure never add up at the hands and shoes)
            let c = unit(P[limb.to] - (limb.fromJoint ? P[limb.from] : a))
            turnWorld(limb.bone, fromUnitVectors(b, c))
        }
        if let look = fall.look {
            // The neck takes half of the way there, the head the rest; never more than the neck can.
            for (bone, share) in [(bones.neck, 0.5), (bones.head, 1.0)] {
                let a = rotate(rotate(face, faced), turnOf(bones.head)), b = unit(look)
                let angle = min(1.5, angleTo(a, b)) * share
                if angle > 1e-3 { turnWorld(bone, fromAxisAngle(unit(simd_cross(a, b)), angle)) }
            }
            // Level eyes: the top of the head leans no more than a little.
            var crown = rotate(rotate(rotate(SIMD3(0, 1, 0), rootTurn), faced), turnOf(bones.head))
            let b = unit(look), k = simd_dot(crown, b)
            crown = unit(crown + b * -k)
            let c = unit(SIMD3(b.x * -b.y, 1 + b.y * -b.y, b.z * -b.y))
            let tilt = atan2(simd_dot(simd_cross(crown, c), b), simd_dot(crown, c))
            turnWorld(bones.head, fromAxisAngle(b, tilt * 0.75))
        }
        if let shoes = fall.shoes {
            for (i, foot) in bones.feet.enumerated() {
                let a = unit(rotate(ways[i], turnOf(foot.foot)))
                turnWorld(foot.foot, fromUnitVectors(a, unit(shoes)))
            }
        }
    }

    // MARK: three.js's sums

    /// body.js `trunk` and `basis`: the turn of a trunk with these shoulders and hips.
    static func trunk(_ shL: SIMD3<Double>, _ shR: SIMD3<Double>, _ hipL: SIMD3<Double>, _ hipR: SIMD3<Double>) -> SIMD4<Double> {
        let left = unit(hipL - hipR) + unit(shL - shR)
        let spine = shL + shR - hipL - hipR
        let y = unit(spine), z = unit(simd_cross(left, y)), x = simd_cross(y, z)
        return fromRotation(x, y, z)
    }

    /// Vector3.normalize: divided by its length, or left as it is when that is 0.
    static func unit(_ v: SIMD3<Double>) -> SIMD3<Double> {
        let l = (v.x * v.x + v.y * v.y + v.z * v.z).squareRoot()
        return v * (1 / (l == 0 ? 1 : l))
    }

    /// Quaternion.multiplyQuaternions(a, b) (x, y, z, w).
    static func multiply(_ a: SIMD4<Double>, _ b: SIMD4<Double>) -> SIMD4<Double> {
        let x = a.x * b.w + a.w * b.x + a.y * b.z - a.z * b.y
        let y = a.y * b.w + a.w * b.y + a.z * b.x - a.x * b.z
        let z = a.z * b.w + a.w * b.z + a.x * b.y - a.y * b.x
        let w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
        return SIMD4(x, y, z, w)
    }

    static func conjugate(_ q: SIMD4<Double>) -> SIMD4<Double> { SIMD4(-q.x, -q.y, -q.z, q.w) }

    /// Vector3.applyQuaternion.
    static func rotate(_ v: SIMD3<Double>, _ q: SIMD4<Double>) -> SIMD3<Double> {
        let tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x)
        let x = v.x + q.w * tx + q.y * tz - q.z * ty
        let y = v.y + q.w * ty + q.z * tx - q.x * tz
        let z = v.z + q.w * tz + q.x * ty - q.y * tx
        return SIMD3(x, y, z)
    }

    /// Quaternion.normalize.
    static func normalize(_ q: SIMD4<Double>) -> SIMD4<Double> {
        let l = (q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w).squareRoot()
        if l == 0 { return SIMD4(0, 0, 0, 1) }
        return q * (1 / l)
    }

    /// Quaternion.setFromUnitVectors.
    static func fromUnitVectors(_ f: SIMD3<Double>, _ t: SIMD3<Double>) -> SIMD4<Double> {
        let r = simd_dot(f, t) + 1
        if r < 1e-8 {
            return normalize(abs(f.x) > abs(f.z) ? SIMD4(-f.y, f.x, 0, 0) : SIMD4(0, -f.z, f.y, 0))
        }
        let x = f.y * t.z - f.z * t.y, y = f.z * t.x - f.x * t.z, z = f.x * t.y - f.y * t.x
        return normalize(SIMD4(x, y, z, r))
    }

    /// Quaternion.setFromAxisAngle.
    static func fromAxisAngle(_ axis: SIMD3<Double>, _ angle: Double) -> SIMD4<Double> {
        let h = angle / 2, s = sin(h)
        return SIMD4(axis.x * s, axis.y * s, axis.z * s, cos(h))
    }

    /// Vector3.angleTo.
    static func angleTo(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> Double {
        let d = (simd_dot(a, a) * simd_dot(b, b)).squareRoot()
        if d == 0 { return Double.pi / 2 }
        return acos(min(1, max(-1, simd_dot(a, b) / d)))
    }

    /// Quaternion.setFromRotationMatrix of the turn whose columns are `x`, `y`, `z` (Matrix4.makeBasis).
    static func fromRotation(_ x: SIMD3<Double>, _ y: SIMD3<Double>, _ z: SIMD3<Double>) -> SIMD4<Double> {
        let m11 = x.x, m12 = y.x, m13 = z.x, m21 = x.y, m22 = y.y, m23 = z.y, m31 = x.z, m32 = y.z, m33 = z.z
        let trace = m11 + m22 + m33
        if trace > 0 {
            let s = 0.5 / (trace + 1.0).squareRoot()
            return SIMD4((m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s)
        } else if m11 > m22 && m11 > m33 {
            let s = 2.0 * (1.0 + m11 - m22 - m33).squareRoot()
            return SIMD4(0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s)
        } else if m22 > m33 {
            let s = 2.0 * (1.0 + m22 - m11 - m33).squareRoot()
            return SIMD4((m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s)
        }
        let s = 2.0 * (1.0 + m33 - m11 - m22).squareRoot()
        return SIMD4((m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s)
    }

    /// Matrix4.decompose's turn (Object3D.getWorldQuaternion): the columns unscaled (the first
    /// negated when the turn mirrors), then Quaternion.setFromRotationMatrix.
    static func worldTurn(_ m: simd_double4x4) -> SIMD4<Double> {
        let c0 = SIMD3(m.columns.0.x, m.columns.0.y, m.columns.0.z), c1 = SIMD3(m.columns.1.x, m.columns.1.y, m.columns.1.z)
        let c2 = SIMD3(m.columns.2.x, m.columns.2.y, m.columns.2.z)
        let det = simd_dot(c0, simd_cross(c1, c2))
        if det == 0 { return SIMD4(0, 0, 0, 1) }
        var sx = simd_length(c0)
        let sy = simd_length(c1), sz = simd_length(c2)
        if det < 0 { sx = -sx }
        return fromRotation(c0 * (1 / sx), c1 * (1 / sy), c2 * (1 / sz))
    }

    /// Vector3.applyMatrix4 (with its divide by w).
    static func transform(_ v: SIMD3<Double>, _ m: simd_double4x4) -> SIMD3<Double> {
        let r = m * SIMD4(v.x, v.y, v.z, 1)
        let w = 1 / r.w
        return SIMD3(r.x * w, r.y * w, r.z * w)
    }
}
