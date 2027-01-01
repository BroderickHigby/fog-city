import Foundation
import simd

/// One of a place's crowd (Jefferson Street's sidewalks, Aquatic Park, the turnaround's queue, the
/// cable car line's waiting lines), or of the park's groups and street acts (park-life/index.js's one
/// pool: the core's park-bodies.mjs, the same rows, their group the park group's id, below 9000, with
/// the hand that holds a cup), in one of the game's skinned crowd bodies, as the web game's
/// park-life/near-crowd.js createNearCrowd draws the nearest of each crowd on a computer (the core's
/// crowd-bodies.mjs: 14 a crowd at most, everybody within 12 m and at most 8 more within 45 m, all
/// round the cab). The core's row (CROWD_BODY_ROW): their crowd (its park group's id) and place in
/// its cast, the near body they wear (-1 for one the scene lacks), where they stand and face,
/// bodyDims's H, the mouth, the switches near-bodies.js pose reads (FanSkinned's flags) and the joints
/// their figure takes (FanJoints, in their own frame).
public struct CrowdSkinned: Equatable {
    public var group: Int
    public var member: Int
    public var body: Int
    public var position: SIMD3<Double>
    public var heading: Double
    public var H: Double
    public var mouth: Double
    public var flags: Int
    public var joints: FanJoints

    public var upright: Bool { flags & 1 != 0 }
    public var pointL: Bool { flags & 2 != 0 }
    public var pointR: Bool { flags & 4 != 0 }
    /// Down (fallen, or lying): not stood on the ground.
    public var ground: Bool { flags & 8 != 0 }
    /// The look is a print, which near-bodies.js fits to the body: the headset keeps the figure.
    public var print: Bool { flags & 16 != 0 }
    /// The figure's hand that holds a cup, which grip closes (park-bodies.mjs PARK_BODY_FLAGS: holdL 32, holdR 64), or nil.
    public var holds: String? { flags & 32 != 0 ? "wrL" : flags & 64 != 0 ? "wrR" : nil }
    /// One of the park's groups or street acts (their group ids are apart from the places' crowds' 9000s).
    public var park: Bool { group < 9000 || group >= 10000 }
    /// The near people's id of their body (crowd-bodies.mjs crowdBodyId; park-bodies.mjs parkBodyId for the
    /// park's), apart from every other person's.
    public var id: Int { park ? Self.parkBase + group * 64 + member : Self.idBase + (group - 9000) * 1000 + member }
    public static let idBase = 10_000_000
    public static let parkBase = 11_000_000

    /// A chosen person's numbers in a packed list (core/crowd-bodies.mjs CROWD_BODY_ROW).
    public static let width = 88

    /// The chosen people of a packed list (DriveCore.crowdBodies; an unfinished last row is left out).
    public static func bodies(packed v: [Double]) -> [CrowdSkinned] {
        var out: [CrowdSkinned] = []
        var at = 0
        while at + width <= v.count {
            var n = at
            func next() -> Double { defer { n += 1 }; return v[n] }
            func three() -> SIMD3<Double> { SIMD3(next(), next(), next()) }
            func nine() -> [Double] { (0..<9).map { _ in next() } }
            let group = Int(next()), member = Int(next()), body = Int(next())
            let position = three(), heading = next(), H = next(), mouth = next(), flags = Int(next())
            var j = FanJoints()
            j.P = three(); j.Rp = nine(); j.Rc = nine(); j.Rh = nine()
            j.hipL = three(); j.hipR = three(); j.neck = three(); j.shL = three(); j.shR = three(); j.head = three()
            j.elL = three(); j.elR = three(); j.wrL = three(); j.wrR = three()
            j.knL = three(); j.knR = three(); j.anL = three(); j.anR = three(); j.toL = three(); j.toR = three()
            out.append(CrowdSkinned(group: group, member: member, body: body, position: position, heading: heading, H: H,
                                    mouth: mouth, flags: flags, joints: j))
            at += width
        }
        return out
    }

    /// The figure near-bodies.js poses, in a body `height` tall.
    public func figure(height: Double) -> CrowdBodyPose.Figure {
        CrowdBodyPose.Figure(position: position, heading: heading, H: H, height: height, joints: joints, mouth: mouth,
                          upright: upright, ground: ground, pointL: pointL, pointR: pointR, holds: holds)
    }

    /// Which members of each crowd are in bodies (their figures not drawn), by park group id.
    public static func members(_ list: [CrowdSkinned]) -> [Int: Set<Int>] {
        var out: [Int: Set<Int>] = [:]
        for c in list where !c.print && c.body >= 0 { out[c.group, default: []].insert(c.member) }
        return out
    }
}

extension NearPoser {
    /// A crowd's member the core chose, posed in their body as near-crowd.js draws them (near.draw(e, j)):
    /// nil for one whose body the scene lacks or has no height for, or whose look is a print (drawn as the figure).
    public func crowd(_ c: CrowdSkinned) -> NearPose? {
        crowdPosed(c)?.pose
    }

    /// The same with each bone's place in the world and the body as makeBody measures it, where what the
    /// person holds is placed (ParkBodyProps).
    public func crowdPosed(_ c: CrowdSkinned) -> PosedBody? {
        guard !c.print, heights.indices.contains(c.body), let height = heights[c.body], let actor = figureActor(body: c.body),
              let posed = figure(id: c.id, body: c.body, c.figure(height: height)) else { return nil }
        return PosedBody(pose: posed.pose, world: posed.world, actor: actor)
    }
}

/// A figure crowd's person posed in their body (NearPoser.crowdPosed): the pose the app draws, each
/// bone's place in the world and the body as makeBody measures it.
public struct PosedBody {
    public var pose: NearPose
    public var world: [simd_double4x4]
    public var actor: CrowdBodyPose.Actor
}

extension ParkLifeInfo {
    /// `poses` (DriveCore.parkLifePoses) with the parts of `members` (by group id) all zeros, as the core
    /// packs a member not drawn: near-crowd.js draws no figure for one drawn in a body.
    public func hiding(_ members: [Int: Set<Int>], in poses: [Double]) -> [Double] {
        guard !members.isEmpty else { return poses }
        var out = poses
        let offsets = ParkGroupMesh.offsets(self)
        for group in groups {
            guard let hidden = members[group.id], !hidden.isEmpty, var at = offsets[group.id] else { continue }
            for (i, member) in group.members.enumerated() {
                let size = member.count * part
                if hidden.contains(i), at + size <= out.count {
                    for k in at..<(at + size) { out[k] = 0 }
                }
                at += size
            }
        }
        return out
    }
}
