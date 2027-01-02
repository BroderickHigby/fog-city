import Foundation
import simd

/// A person drawn near the cab as the web game draws those nearest its camera: one of the game's
/// skinned crowd bodies (waterfront/promenade/view.js's near tier: CrowdHumans, RIDER_FILES) whose
/// PlayerBodies mixer plays its clips. The drive core runs the game's own CrowdHumans and
/// PlayerBodies (core/near-bodies.mjs) and says, each tick, which clips weigh on the body, at what
/// time in each and how heavily, where its root stands and the way it faces, the floor under it
/// and the head's glance (drive-core.mjs nearPacked: NEAR_ROW, then NEAR_PLAY a clip). NearPoser
/// poses the bones from that and the clips' keyframes as three.js's mixer, the game's HumanFeet
/// and glances.mjs do (visionos/tools/near-pose.mjs is the same in JavaScript, held to the game's
/// own bones by visionos/tests/near-bodies.spec-node.mjs). One knocked over, leaping or getting up
/// carries the tumble's joints (`fall`), which its skeleton follows after the clips (TumblePose);
/// one whose person carries a canvas tote (`tote`) has it hung from the hand on their side (NearTote);
/// one who cheers or films a car going by fast (`gesture`) has the arms laid over the clips (GesturePose).
public struct NearBody: Equatable {
    /// A clip weighing on the pose: its place in the body's clips (NearClipFile.Body.clips), the
    /// clip's time (s) and its weight, in the order the mixer mixes them.
    public struct Play: Equatable {
        public var clip: Int
        public var time: Double
        public var weight: Double
        public init(clip: Int, time: Double, weight: Double) {
            self.clip = clip
            self.time = time
            self.weight = weight
        }
    }
    /// The person's id in the crowd.
    public var id: Int
    /// The body (its place in the scene's nearBodies.bodies: RIDER_FILES' order, then the joggers' runner bodies).
    public var body: Int
    /// Where the body's root stands: x, y (the feet, with a dodge's hop), z.
    public var position: SIMD3<Double>
    /// The way it faces (PlayerBodies' eased yaw, a compass heading: the root turns by -yaw about up).
    public var yaw: Double
    /// The floor HumanFeet keeps the shoes above.
    public var floor: Double
    /// The head's turn about up as its parent sees it (glances.mjs, rad; 0 for none).
    public var glance: Double
    public var plays: [Play]
    /// The tumble the body follows after its clips (drive-core.mjs nearFallsPacked), or nil.
    public var fall: NearFall?
    /// Whether the person carries a canvas tote (drive-core.mjs nearTotesPacked).
    public var tote: Bool
    /// The arms' gesture laid over the clips (drive-core.mjs nearGesturesPacked), or nil.
    public var gesture: NearGesture?
    /// A Marina Green visitor's activity laid over the clips (drive-core.mjs nearGreenPacked), or nil.
    public var green: GreenMove?

    /// A row's numbers before its plays (NEAR_ROW in core/near-bodies.mjs), and each play's (NEAR_PLAY).
    public static let width = 9
    public static let playWidth = 3

    public init(id: Int, body: Int, position: SIMD3<Double>, yaw: Double, floor: Double, glance: Double, plays: [Play], fall: NearFall? = nil, tote: Bool = false, gesture: NearGesture? = nil, green: GreenMove? = nil) {
        self.id = id
        self.body = body
        self.position = position
        self.yaw = yaw
        self.floor = floor
        self.glance = glance
        self.plays = plays
        self.fall = fall
        self.tote = tote
        self.gesture = gesture
        self.green = green
    }

    /// The bodies of a packed list with their falls, totes, gestures and green visitors' moves (GreenMove.moves(packed:), by id).
    public static func bodies(packed values: [Double], falls: [Int: NearFall], totes: Set<Int>, gestures: [Int: NearGesture], greens: [Int: GreenMove]) -> [NearBody] {
        var out = bodies(packed: values, falls: falls, totes: totes, gestures: gestures)
        if greens.isEmpty { return out }
        for i in out.indices { out[i].green = greens[out[i].id] }
        return out
    }

    /// The bodies of a packed list with their falls, totes and gestures (NearGesture.gestures(packed:), by id).
    public static func bodies(packed values: [Double], falls: [Int: NearFall], totes: Set<Int>, gestures: [Int: NearGesture]) -> [NearBody] {
        var out = bodies(packed: values, falls: falls, totes: totes)
        if gestures.isEmpty { return out }
        for i in out.indices { out[i].gesture = gestures[out[i].id] }
        return out
    }

    /// The bodies of a packed list, each with its fall among `falls` (by id) and whether its person
    /// carries a tote (`totes`, NearTote.carriers(packed:)).
    public static func bodies(packed values: [Double], falls: [Int: NearFall], totes: Set<Int>) -> [NearBody] {
        var out = bodies(packed: values, falls: falls)
        if totes.isEmpty { return out }
        for i in out.indices { out[i].tote = totes.contains(out[i].id) }
        return out
    }

    /// The bodies of a packed list, each with its fall among `falls` (NearFall.falls(packed:), by id).
    public static func bodies(packed values: [Double], falls: [Int: NearFall]) -> [NearBody] {
        var out = bodies(packed: values)
        if falls.isEmpty { return out }
        for i in out.indices { out[i].fall = falls[out[i].id] }
        return out
    }

    /// The bodies of a packed list (drive-core.mjs nearPacked); an unfinished last row is left out.
    public static func bodies(packed values: [Double]) -> [NearBody] {
        var out: [NearBody] = []
        var at = 0
        while at + width <= values.count {
            let n = values[at + 8]
            guard n.isFinite, n >= 0, n < 1000 else { break }
            let count = Int(n.rounded()), end = at + width + count * playWidth
            guard end <= values.count else { break }
            let id = values[at], body = values[at + 1]
            let place = SIMD3<Double>(values[at + 2], values[at + 3], values[at + 4])
            if id.isFinite, body.isFinite, body >= 0, place.x.isFinite, place.y.isFinite, place.z.isFinite {
                let plays = (0..<count).map { k -> Play in
                    let p = at + width + k * playWidth
                    let clip = values[p]
                    return Play(clip: clip.isFinite ? max(Int(clip.rounded()), 0) : 0, time: values[p + 1], weight: values[p + 2])
                }
                out.append(NearBody(id: Int(id.rounded()), body: Int(body.rounded()), position: place, yaw: values[at + 5],
                                    floor: values[at + 6], glance: values[at + 7], plays: plays))
            }
            at = end
        }
        return out
    }
}

/// The near bodies' clips, written by visionos/tools/game-near-bodies.mjs writeNearClips: the
/// game's own AnimationClips for each of RIDER_FILES (its own clips, then the activity bank's
/// re-based for it) and each of the joggers' runner bodies (promenade/runners: its own clips),
/// their keyframes as three.js has them (float32).
///
///   'FCC1' | u32 header length | header JSON | Int32 track table (6 a track: bone (in `bones`),
///   property (0 position, 1 turn, 2 scale), interpolation (0 a step, 1 linear), keys, the offset
///   of its times and of its values, in floats) | Float32 keys
public struct NearClipFile {
    public struct Clip: Decodable {
        public var name: String
        public var duration: Double
        /// Its tracks (rows of the table).
        public var tracks: [Int]
    }
    public struct Content: Decodable {
        public var t: [Double]
        public var r: [Double]
        public var s: [Double]
    }
    public struct Body: Decodable {
        public var file: String
        /// Each of its bones (its skin's joint order) as a place in `bones`.
        public var skeleton: [Int]
        /// Each bone's parent (in the body's own order; -1 for the top bone).
        public var parents: [Int]
        /// The body's scene within its root (HumanFeet lifts it).
        public var content: Content
        /// The scene's own nodes above the top bone, column-major.
        public var chain: [Double]
        /// The last of those nodes, `Bip01` (the one park-life/near-bodies.js moves to stand the
        /// pelvis on the solved hips), as its own place, turn and scale; nil for a body without one.
        public var root: Content?
        /// Each bone's rest: position x, y, z, turn x, y, z, w, scale x, y, z.
        public var rest: [[Double]]
        public var clips: [Clip]
    }
    public struct Header: Decodable {
        public var format: String
        public var version: Int
        public var source: String
        public var bones: [String]
        public var tracks: Int
        public var keys: Int
        public var bodies: [Body]
    }
    public struct Track {
        public var bone: Int
        public var property: Int
        public var interpolation: Int
        public var count: Int
        public var times: Int
        public var values: Int
        public var size: Int { property == 1 ? 4 : 3 }
    }
    public enum ReadError: Error { case notClips, truncated, badTrack(Int), badBody(String) }

    public let header: Header
    public let tracks: [Track]
    public let keys: [Float]

    public init(data: Data) throws {
        guard data.count >= 8, String(data: data.prefix(4), encoding: .ascii) == "FCC1" else { throw ReadError.notClips }
        let length = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self).littleEndian })
        guard data.count >= 8 + length else { throw ReadError.truncated }
        let header = try JSONDecoder().decode(Header.self, from: data.subdata(in: 8..<(8 + length)))
        let table = 8 + length, keyStart = table + header.tracks * 24
        guard header.tracks >= 0, header.keys >= 0, data.count >= keyStart + header.keys * 4 else { throw ReadError.truncated }
        var tracks: [Track] = []
        var keys: [Float] = []
        let h = header.tracks, n = header.keys
        data.withUnsafeBytes { raw in
            tracks.reserveCapacity(h)
            for r in 0..<h {
                func int(_ k: Int) -> Int { Int(Int32(littleEndian: raw.loadUnaligned(fromByteOffset: table + r * 24 + k * 4, as: Int32.self))) }
                tracks.append(Track(bone: int(0), property: int(1), interpolation: int(2), count: int(3), times: int(4), values: int(5)))
            }
            keys = (0..<n).map { Float(bitPattern: UInt32(littleEndian: raw.loadUnaligned(fromByteOffset: keyStart + $0 * 4, as: UInt32.self))) }
        }
        for (r, t) in tracks.enumerated() {
            guard t.bone >= 0, t.bone < header.bones.count, (0...2).contains(t.property), (0...1).contains(t.interpolation), t.count > 0,
                  t.times >= 0, t.times + t.count <= n, t.values >= 0, t.values + t.count * t.size <= n else { throw ReadError.badTrack(r) }
        }
        for b in header.bodies {
            let count = b.skeleton.count
            guard b.parents.count == count, b.rest.count == count, b.rest.allSatisfy({ $0.count == 10 }), b.chain.count == 16,
                  b.parents.enumerated().allSatisfy({ $0.element < $0.offset }), b.skeleton.allSatisfy({ header.bones.indices.contains($0) }),
                  b.clips.allSatisfy({ clip in clip.tracks.allSatisfy { row in tracks.indices.contains(row) } }),
                  b.content.t.count == 3 else { throw ReadError.badBody(b.file) }
        }
        self.header = header
        self.tracks = tracks
        self.keys = keys
    }

    public init(contentsOf url: URL) throws {
        try self.init(data: Data(contentsOf: url, options: .mappedIfSafe))
    }

    /// three.js Quaternion.slerpFlat (src/math/Quaternion.js), as it is: `t` of the way from `a` to
    /// `b` (x, y, z, w), by the shorter way; a straight mix, normalised, where they are close.
    public static func slerpFlat(_ a: SIMD4<Double>, _ b: SIMD4<Double>, _ t: Double) -> SIMD4<Double> {
        var x0 = a.x, y0 = a.y, z0 = a.z, w0 = a.w
        var x1 = b.x, y1 = b.y, z1 = b.z, w1 = b.w
        guard w0 != w1 || x0 != x1 || y0 != y1 || z0 != z1 else { return a }
        var dot = x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1
        if dot < 0 { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1; dot = -dot }
        var s = 1 - t, u = t
        if dot < 0.9995 {
            let theta = acos(dot), sine = sin(theta)
            s = sin(s * theta) / sine
            u = sin(u * theta) / sine
            x0 = x0 * s + x1 * u; y0 = y0 * s + y1 * u; z0 = z0 * s + z1 * u; w0 = w0 * s + w1 * u
        } else {
            x0 = x0 * s + x1 * u; y0 = y0 * s + y1 * u; z0 = z0 * s + z1 * u; w0 = w0 * s + w1 * u
            let f = 1 / (x0 * x0 + y0 * y0 + z0 * z0 + w0 * w0).squareRoot()
            x0 *= f; y0 *= f; z0 *= f; w0 *= f
        }
        return SIMD4(x0, y0, z0, w0)
    }

    /// Track `row`'s value at time `t`, as three.js's Interpolant reads it (evaluate: the key
    /// before t and the key after; before the first key the first, from the last key on the
    /// last; a step track the key before, a linear one the two mixed, a turn's by slerpFlat).
    public func sample(_ row: Int, at t: Double) -> SIMD4<Double> {
        let track = tracks[row], n = track.count, size = track.size
        // (the first key after t: times[i1 - 1] <= t < times[i1])
        var lo = 0, hi = n
        while lo < hi {
            let mid = (lo + hi) >> 1
            if t < Double(keys[track.times + mid]) { hi = mid } else { lo = mid + 1 }
        }
        let i1 = lo
        func key(_ k: Int) -> SIMD4<Double> {
            let at = track.values + k * size
            return SIMD4(Double(keys[at]), Double(keys[at + 1]), Double(keys[at + 2]), size == 4 ? Double(keys[at + 3]) : 0)
        }
        if i1 == 0 { return key(0) }
        if i1 == n { return key(n - 1) }
        if track.interpolation == 0 { return key(i1 - 1) }
        let t0 = Double(keys[track.times + i1 - 1]), t1 = Double(keys[track.times + i1])
        if track.property == 1 { return Self.slerpFlat(key(i1 - 1), key(i1), (t - t0) / (t1 - t0)) }
        let weight1 = (t - t0) / (t1 - t0), weight0 = 1 - weight1
        return key(i1 - 1) * weight0 + key(i1) * weight1
    }
}

/// A bone's place in its parent's frame: position, turn (x, y, z, w) and scale.
public struct BonePose: Equatable {
    public var position: SIMD3<Double>
    public var turn: SIMD4<Double>
    public var scale: SIMD3<Double>
    public init(position: SIMD3<Double>, turn: SIMD4<Double>, scale: SIMD3<Double>) {
        self.position = position
        self.turn = turn
        self.scale = scale
    }
    /// three.js Matrix4.compose.
    public var matrix: simd_double4x4 {
        let x = turn.x, y = turn.y, z = turn.z, w = turn.w
        let x2 = x + x, y2 = y + y, z2 = z + z
        let xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2
        return simd_double4x4(columns: (
            SIMD4((1 - (yy + zz)) * scale.x, (xy + wz) * scale.x, (xz - wy) * scale.x, 0),
            SIMD4((xy - wz) * scale.y, (1 - (xx + zz)) * scale.y, (yz + wx) * scale.y, 0),
            SIMD4((xz + wy) * scale.z, (yz - wx) * scale.z, (1 - (xx + yy)) * scale.z, 0),
            SIMD4(position.x, position.y, position.z, 1)))
    }
}

/// A near body posed: where its frame is in the world and each bone in its parent's frame (its
/// skin's joint order; the top bone in the body's frame, under the scene's own nodes: a
/// RealityKit skeleton's root joint is in its model's frame), with the head's glance.
public struct NearPose {
    public var id: Int
    public var body: Int
    /// The body's frame in the world: the root where it stands, lifted by HumanFeet's `lift`.
    public var position: SIMD3<Double>
    /// The root turns by -yaw about up.
    public var yaw: Double
    public var lift: Double
    public var joints: [BonePose]
    /// The canvas tote hung from the hand on the person's side, or nil (NearTote).
    public var tote: NearTote? = nil
    /// Where a filming person's phone is in the world (GesturePose), or nil.
    public var phone: simd_double4x4? = nil

    /// The body's frame as a matrix: translate, then turn about up by -yaw.
    public var root: simd_double4x4 {
        let c = cos(-yaw), s = sin(-yaw)
        return simd_double4x4(columns: (SIMD4(c, 0, -s, 0), SIMD4(0, 1, 0, 0), SIMD4(s, 0, c, 0), SIMD4(position.x, position.y, position.z, 1)))
    }
}

/// The poses of near bodies between two ticks.
public enum NearPoses {
    /// Someone further than this from where they were a tick ago was put there, not walked there.
    public static let jumpM = 2.0

    /// The bodies a share `t` (0...1) of the way from one tick's to the next: the later tick's,
    /// each also posed a tick before (the same person in the same body) on its way from there:
    /// where it stands, the way it faces (by the shorter turn), its lift, and each bone (positions
    /// and scales mixed straight, turns by the shorter way).
    public static func between(_ a: [NearPose], _ b: [NearPose], _ t: Double) -> [NearPose] {
        guard t < 1, !a.isEmpty, !b.isEmpty else { return b }
        var before: [Int: NearPose] = [:]
        for pose in a { before[pose.id] = pose }
        let share = max(t, 0)
        return b.map { pose in
            guard let was = before[pose.id], was.body == pose.body, was.joints.count == pose.joints.count else { return pose }
            let gone = pose.position - was.position
            guard gone.x * gone.x + gone.z * gone.z < jumpM * jumpM else { return pose }
            var mixed = pose
            mixed.position = was.position + gone * share
            let turn = pose.yaw - was.yaw
            mixed.yaw = was.yaw + atan2(sin(turn), cos(turn)) * share
            mixed.lift = was.lift + (pose.lift - was.lift) * share
            for j in pose.joints.indices {
                let p = was.joints[j], q = pose.joints[j]
                mixed.joints[j].position = p.position + (q.position - p.position) * share
                mixed.joints[j].scale = p.scale + (q.scale - p.scale) * share
                mixed.joints[j].turn = NearClipFile.slerpFlat(p.turn, q.turn, share)
            }
            if let a = was.tote, let b = pose.tote { mixed.tote = NearTote.between(a, b, share) }
            if let a = was.phone, let b = pose.phone {
                var m = b
                m.columns.3 = a.columns.3 + (b.columns.3 - a.columns.3) * share
                mixed.phone = m
            }
            return mixed
        }
    }
}

/// Poses near bodies as the web game does (visionos/tools/near-pose.mjs is the same in JavaScript):
///  - each bone as three.js's AnimationMixer leaves it: each clip's track read at the clip's time
///    (NearClipFile.sample), the clips mixed as PropertyMixer mixes them (accumulate: the first
///    taken as it is, each next mixed in by its weight over the weights so far; apply: where the
///    weights come to less than one, the rest is the bone's rest), turns by slerpFlat;
///  - the body lifted as the game's HumanFeet lifts it (update(false, support)): its shoes'
///    vertices (those weighted at least half to a foot or toe bone) skinned, and the body raised
///    by what keeps the lowest `clearance` above the floor, at most `most`;
///  - the head turned by the glance as glances.mjs turns it: about up as its parent sees it,
///    before its own turn.
public final class NearPoser {
    public let file: NearClipFile
    public let clearance: Double
    public let most: Double
    /// For each body and clip: (bone in the body's order) * 3 + property -> track row, or -1.
    private let tables: [[[Int32]]]
    private let feet: [Feet?]
    private let heads: [Int]
    /// Each body's bones the tumble turns (nil for a body without them: it is not posed so).
    private let tumbles: [TumblePose.Bones?]
    /// Each body's grip bones, a hand each, that a tote hangs from (NearTote.grips).
    private let grips: [(left: Int?, right: Int?)]
    /// Each body's arms that a gesture aims (GesturePose.arms; nil for a body without them).
    private let arms: [[GesturePose.Arm]?]
    /// Each body as green-poses.js createGreenActor makes it, from its idle clip's first pose (GreenPose.actor).
    private var greens: [GreenPose.Actor?] = []
    /// Each body's own height (the scene's; nil for a runner's body), which scales a figure crowd's person wearing it.
    public let heights: [Double?]
    /// Each body as park-life/near-bodies.js makeBody measures it (CrowdBodyPose.actor; nil for one short of a limb bone).
    private var figures: [CrowdBodyPose.Actor?] = []

    /// A body's shoes: their vertices before skinning with their joints and weights, and each joint's inverse bind.
    struct Feet {
        var positions: [SIMD4<Double>] = []
        var joints: [SIMD4<Int32>] = []
        var weights: [SIMD4<Double>] = []
        var inverseBinds: [simd_double4x4] = []
    }

    /// `skins`: each body's skin (rider-<body>.skin, then runner-<id>.skin, in the clips' body
    /// order: its joints are the body's bones), for the shoes; a body without one is not lifted. `clearance`, `most`: the
    /// scene's nearBodies.feet. `heights`: each body's own height (the scene's bodies' `height`), for the figure crowds.
    public init(file: NearClipFile, skins: [SkinFile?], clearance: Double, most: Double, heights: [Double?] = []) {
        self.file = file
        self.clearance = clearance
        self.most = most
        self.heights = heights
        tables = file.header.bodies.map { body in
            body.clips.map { clip in
                var table = [Int32](repeating: -1, count: body.skeleton.count * 3)
                let own = Dictionary(body.skeleton.enumerated().map { ($0.element, $0.offset) }, uniquingKeysWith: { a, _ in a })
                for row in clip.tracks {
                    let t = file.tracks[row]
                    if let j = own[t.bone] { table[j * 3 + t.property] = Int32(row) }
                }
                return table
            }
        }
        heads = file.header.bodies.map { body in body.skeleton.firstIndex { file.header.bones[$0] == "Bip01_Head" } ?? -1 }
        tumbles = file.header.bodies.map { body in TumblePose.bones(names: body.skeleton.map { file.header.bones[$0] }) }
        grips = file.header.bodies.map { body in NearTote.grips(names: body.skeleton.map { file.header.bones[$0] }) }
        arms = file.header.bodies.map { body in GesturePose.arms(names: body.skeleton.map { file.header.bones[$0] }) }
        feet = file.header.bodies.enumerated().map { b, body in
            guard b < skins.count, let skin = skins[b], skin.header.joints.count == body.skeleton.count else { return nil }
            return NearPoser.shoes(skin)
        }
        // (createGreenActor: `idle?.setEffectiveWeight(1);mixer.update(0);` before it measures the body)
        greens = file.header.bodies.enumerated().map { b, body in
            let idle = body.clips.firstIndex { $0.name == "idle" }
            let creation = self.locals(body: b, plays: idle.map { [NearBody.Play(clip: $0, time: 0, weight: 1)] } ?? [])
            return GreenPose.actor(names: body.skeleton.map { file.header.bones[$0] }, parents: body.parents, chain: NearPoser.chain(body), creation: creation)
        }
        // (makeBody: `mixer.clipAction(idle).play(); mixer.update(0);` with the file's own idle clip, whose first
        // frame is the file's rest, to 5e-8 m: the clips file's idle is the crowd's bank's)
        figures = file.header.bodies.enumerated().map { b, body in
            CrowdBodyPose.actor(body: body, names: body.skeleton.map { file.header.bones[$0] }, creation: self.locals(body: b, plays: []))
        }
    }

    /// The scene's own nodes above a body's top bone (its `chain`) as a matrix.
    static func chain(_ body: NearClipFile.Body) -> simd_double4x4 {
        let c = body.chain
        return simd_double4x4(columns: (SIMD4(c[0], c[1], c[2], c[3]), SIMD4(c[4], c[5], c[6], c[7]), SIMD4(c[8], c[9], c[10], c[11]), SIMD4(c[12], c[13], c[14], c[15])))
    }

    /// Body `b` as near-bodies.js makeBody measures it (CrowdBodyPose.actor), or nil.
    public func figureActor(body b: Int) -> CrowdBodyPose.Actor? { figures.indices.contains(b) ? figures[b] : nil }

    /// Body `b` as the green's actor sees it (GreenPose.actor), or nil.
    public func greenActor(body b: Int) -> GreenPose.Actor? { greens.indices.contains(b) ? greens[b] : nil }

    /// The poser for a scene's near bodies: its clips file and the bodies' skins, in `dir`.
    public static func load(_ scene: SceneManifest.NearBodies, dir: URL) throws -> NearPoser {
        let file = try NearClipFile(contentsOf: dir.appendingPathComponent(scene.file))
        let skins = try scene.bodies.map { try SkinFile(contentsOf: dir.appendingPathComponent($0.skin)) }
        return NearPoser(file: file, skins: skins, clearance: scene.feet.clearance, most: scene.feet.most, heights: scene.bodies.map { $0.height })
    }

    /// The shoes of a skin, as HumanFeet's constructor picks them: for each side, the vertices
    /// weighted at least half to that side's foot and toe bones (`Bip01_<side>_…Foot`, `…Toe…`).
    static func shoes(_ skin: SkinFile) -> Feet {
        var out = Feet()
        out.inverseBinds = skin.header.joints.map { j in simd_double4x4(columns: (
            SIMD4(j.inverseBind[0], j.inverseBind[1], j.inverseBind[2], j.inverseBind[3]),
            SIMD4(j.inverseBind[4], j.inverseBind[5], j.inverseBind[6], j.inverseBind[7]),
            SIMD4(j.inverseBind[8], j.inverseBind[9], j.inverseBind[10], j.inverseBind[11]),
            SIMD4(j.inverseBind[12], j.inverseBind[13], j.inverseBind[14], j.inverseBind[15]))) }
        for side in ["L", "R"] {
            let bones = Set(skin.header.joints.indices.filter { i in
                let name = skin.header.joints[i].name
                return name.hasPrefix("Bip01_\(side)_") && (name.hasSuffix("_Foot") || name.contains("_Toe"))
            })
            for p in skin.header.parts.indices {
                let positions = skin.positions(p), joints = skin.joints(p), weights = skin.weights(p)
                for v in positions.indices {
                    var weight: Float = 0
                    for k in 0..<4 where bones.contains(Int(joints[v * 4 + k])) { weight += weights[v * 4 + k] }
                    if weight < 0.5 { continue }
                    out.positions.append(SIMD4(Double(positions[v].x), Double(positions[v].y), Double(positions[v].z), 1))
                    out.joints.append(SIMD4(Int32(joints[v * 4]), Int32(joints[v * 4 + 1]), Int32(joints[v * 4 + 2]), Int32(joints[v * 4 + 3])))
                    out.weights.append(SIMD4(Double(weights[v * 4]), Double(weights[v * 4 + 1]), Double(weights[v * 4 + 2]), Double(weights[v * 4 + 3])))
                }
            }
        }
        return out
    }

    /// Each bone of body `b` in its parent's frame as the mixer leaves it with `plays` weighing on it.
    public func locals(body b: Int, plays: [NearBody.Play]) -> [BonePose] {
        let body = file.header.bodies[b], table = tables[b]
        return body.skeleton.indices.map { j in
            let rest = body.rest[j]
            var out = BonePose(position: SIMD3(rest[0], rest[1], rest[2]), turn: SIMD4(rest[3], rest[4], rest[5], rest[6]), scale: SIMD3(rest[7], rest[8], rest[9]))
            for property in 0..<3 {
                let restValue = property == 0 ? SIMD4(rest[0], rest[1], rest[2], 0) : property == 1 ? SIMD4(rest[3], rest[4], rest[5], rest[6]) : SIMD4(rest[7], rest[8], rest[9], 0)
                var cumulative = 0.0, acc = SIMD4<Double>(repeating: 0)
                for play in plays where play.clip >= 0 && play.clip < table.count {
                    let row = Int(table[play.clip][j * 3 + property])
                    if row < 0 { continue }
                    let incoming = file.sample(row, at: play.time)
                    if cumulative == 0 {
                        acc = incoming
                        cumulative = play.weight
                    } else {
                        cumulative += play.weight
                        let mix = play.weight / cumulative
                        acc = property == 1 ? NearClipFile.slerpFlat(acc, incoming, mix) : acc * (1 - mix) + incoming * mix
                    }
                }
                if cumulative == 0 { continue }
                if cumulative < 1 {
                    let mix = 1 - cumulative
                    acc = property == 1 ? NearClipFile.slerpFlat(acc, restValue, mix) : acc * (1 - mix) + restValue * mix
                }
                switch property {
                case 0: out.position = SIMD3(acc.x, acc.y, acc.z)
                case 1: out.turn = acc
                default: out.scale = SIMD3(acc.x, acc.y, acc.z)
                }
            }
            return out
        }
    }

    /// Each bone's place in the body's frame (before HumanFeet's lift): the top bone under the
    /// scene's own nodes (`chain`), each other under its parent.
    public func places(body b: Int, locals: [BonePose]) -> [simd_double4x4] {
        let body = file.header.bodies[b], c = body.chain
        let chain = simd_double4x4(columns: (SIMD4(c[0], c[1], c[2], c[3]), SIMD4(c[4], c[5], c[6], c[7]), SIMD4(c[8], c[9], c[10], c[11]), SIMD4(c[12], c[13], c[14], c[15])))
        var out: [simd_double4x4] = []
        out.reserveCapacity(locals.count)
        for (j, local) in locals.enumerated() {
            let parent = body.parents[j]
            out.append((parent < 0 ? chain : out[parent]) * local.matrix)
        }
        return out
    }

    /// The lift HumanFeet gives body `b` with its bones at `places`, its root at height `y` over
    /// `floor`: its shoes' lowest skinned vertex above the floor, and the body raised by what keeps
    /// it `clearance` up, at most `most`; 0 when it is high enough (or the body has no skin here).
    public func lift(body b: Int, places: [simd_double4x4], y: Double, floor: Double) -> Double {
        guard let feet = feet[b], !feet.positions.isEmpty else { return 0 }
        let contentY = file.header.bodies[b].content.t[1]
        let skinning = zip(places, feet.inverseBinds).map { $0 * $1 }
        var low = Double.infinity
        for v in feet.positions.indices {
            let p = feet.positions[v], js = feet.joints[v], ws = feet.weights[v]
            var vy = 0.0
            for k in 0..<4 where ws[k] != 0 {
                let m = skinning[Int(js[k])]
                vy += (m.columns.0.y * p.x + m.columns.1.y * p.y + m.columns.2.y * p.z + m.columns.3.y) * ws[k]
            }
            low = min(low, y + contentY + vy - floor)
        }
        return low.isFinite && low < clearance ? min(most, clearance - low) : 0
    }

    /// The head of body `b` turned by `glance` (rad) about up as its parent sees it (`places`), before its own turn.
    public func turnHead(body b: Int, locals: inout [BonePose], places: [simd_double4x4], glance: Double) {
        let head = heads[b]
        guard glance != 0, head >= 0 else { return }
        let parent = file.header.bodies[b].parents[head]
        guard parent >= 0, parent < places.count else { return }
        let m = places[parent]
        // (up in the parent's frame: the transpose of its turn applied to up, its columns unscaled)
        let s0 = simd_length(SIMD3(m.columns.0.x, m.columns.0.y, m.columns.0.z)), s1 = simd_length(SIMD3(m.columns.1.x, m.columns.1.y, m.columns.1.z))
        let s2 = simd_length(SIMD3(m.columns.2.x, m.columns.2.y, m.columns.2.z))
        let axis = simd_normalize(SIMD3(m.columns.0.y / s0, m.columns.1.y / s1, m.columns.2.y / s2))
        let h = glance / 2, s = sin(h)
        let tx = axis.x * s, ty = axis.y * s, tz = axis.z * s, tw = cos(h)
        let q = locals[head].turn, x = q.x, y = q.y, z = q.z, w = q.w
        locals[head].turn = SIMD4(tw * x + tx * w + ty * z - tz * y, tw * y - tx * z + ty * w + tz * x, tw * z + tx * y - ty * x + tz * w, tw * w - tx * x - ty * y - tz * z)
    }

    /// A near body posed as the game draws it, with its bones in the body's frame (`places`, for the
    /// tests; NearPose.root puts them in the world). One with a fall follows the tumble's joints
    /// after its clips and lift, as view.js and run-club.js pose it (TumblePose; its head gets no glance).
    /// A Marina Green visitor's activity is laid over the clips as green-visitors.js has its actor do
    /// (GreenPose, before the tumble's `member.body.pose`: a visitor who is down has none), the body
    /// under the actor's pivot: the top joint and `places` carry it.
    public func posed(_ near: NearBody) -> (pose: NearPose, places: [simd_double4x4])? {
        guard file.header.bodies.indices.contains(near.body) else { return nil }
        let b = near.body, body = file.header.bodies[b]
        var locals = self.locals(body: b, plays: near.plays)
        let lift = self.lift(body: b, places: places(body: b, locals: locals), y: near.position.y, floor: near.floor)
        if near.glance != 0 {
            let before = places(body: b, locals: locals)
            turnHead(body: b, locals: &locals, places: before, glance: near.glance)
        }
        let c = body.chain
        let chain = simd_double4x4(columns: (SIMD4(c[0], c[1], c[2], c[3]), SIMD4(c[4], c[5], c[6], c[7]), SIMD4(c[8], c[9], c[10], c[11]), SIMD4(c[12], c[13], c[14], c[15])))
        var pose = NearPose(id: near.id, body: b, position: SIMD3(near.position.x, near.position.y + body.content.t[1] + lift, near.position.z),
                            yaw: near.yaw, lift: lift, joints: [])
        // (view.js: `if(w.thrill&&!w.robot&&gestures.apply(root,w.thrill.kind,thrillWeight(w,state.tick),-root.rotation.y,time,w.id%6,phoneAt))`, after the glance)
        if let gesture = near.gesture, let rig = arms[b] {
            pose.phone = GesturePose.pose(rig, parents: body.parents, chain: chain, locals: &locals, root: pose.root, gesture: gesture, heading: near.yaw)
        }
        // (green-visitors.js: `member.performed=member.actor.update({...state,dt,partnerHeightDelta});`)
        var pivot: simd_double4x4? = nil
        if let move = near.green, let actor = greenActor(body: b) {
            pivot = GreenPose.pose(actor, parents: body.parents, chain: chain, locals: &locals, move: move)
        }
        if let fall = near.fall, let bones = tumbles[b] {
            TumblePose.pose(bones, parents: body.parents, chain: chain, locals: &locals, root: pose.root, fall: fall)
        }
        var joints = locals
        // (the top bone: under the scene's own nodes, as the RealityKit skeleton's root joint is in its model's frame)
        if let top = body.parents.firstIndex(of: -1) {
            joints[top] = Self.decompose((pivot ?? matrix_identity_double4x4) * chain * locals[top].matrix)
        }
        pose.joints = joints
        var placed = places(body: b, locals: locals)
        if let pivot { placed = placed.map { pivot * $0 } }
        // (view.js: `if(w.tote)bags.add(w,humans.rootOf(rigId));` after the glance: the bag from the hand on their side)
        if near.tote {
            let root = pose.root
            pose.tote = NearTote.hung(id: near.id, rootAt: near.position, yaw: near.yaw, grips: grips[b]) { j in
                let m = root * placed[j]
                return SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z)
            }
        }
        return (pose, placed)
    }

    /// The near bodies of a tick posed (those whose body the file has).
    public func pose(_ bodies: [NearBody]) -> [NearPose] {
        bodies.compactMap { posed($0)?.pose }
    }

    /// A figure crowd's person (`figure`, its `height` the body's own) in body `b`, posed as
    /// park-life/near-bodies.js poses them (CrowdBodyPose, with the body's shoes), as a near body the
    /// app draws: the root where the anchor stands, the top joint carrying the scale (the person's
    /// height over the body's), the lift HumanFeet gives the shoes; with each bone's place in the
    /// world. Nil for a body the file lacks or one short of a limb bone.
    public func figure(id: Int, body b: Int, _ figure: CrowdBodyPose.Figure) -> (pose: NearPose, world: [simd_double4x4])? {
        guard file.header.bodies.indices.contains(b), figures.indices.contains(b), let actor = figures[b], figure.height > 0 else { return nil }
        let body = file.header.bodies[b]
        let posed = CrowdBodyPose.pose(body: body, actor: actor, creation: locals(body: b, plays: []), figure: figure, feet: feet[b],
                                    clearance: clearance, most: most)
        var joints = posed.locals
        if let top = body.parents.firstIndex(of: -1) { joints[top] = Self.decompose(posed.top) }
        let pose = NearPose(id: id, body: b, position: SIMD3(posed.root.columns.3.x, posed.root.columns.3.y, posed.root.columns.3.z),
                            yaw: figure.heading, lift: posed.lift, joints: joints)
        return (pose, posed.world)
    }

    /// A fan the race's view gives a skinned body, posed in it as fans-view.js draws them (near.draw(f, joints)):
    /// nil for one whose body the scene lacks or has no height for, or whose look is a print (drawn as the figure).
    public func fan(_ fan: FanInSight, skinned: FanSkinned) -> NearPose? {
        guard !skinned.print, heights.indices.contains(skinned.body), let height = heights[skinned.body] else { return nil }
        let figure = CrowdBodyPose.Figure(position: SIMD3(fan.x, fan.y, fan.z), heading: fan.heading, H: fan.body.H, height: height,
                                       joints: fan.joints, mouth: skinned.mouth, upright: skinned.upright, ground: skinned.ground,
                                       pointL: skinned.pointL, pointR: skinned.pointR)
        return self.figure(id: skinned.id, body: skinned.body, figure)?.pose
    }

    /// A near body handed over as the walker getting into the cab starts from (core/boarding.mjs
    /// BOARDING_WALKER; tools/near-pose.mjs nearWalker; the game's boarding/handoff.mjs walker()
    /// keeps the root's matrixWorld and each bone's position, quaternion and scale): PlayerBodies'
    /// root where the body stands (its frame less the content's offset and HumanFeet's lift, turned
    /// by -yaw), 16 numbers column-major, then each bone in its parent's frame, the top one out from
    /// under the scene's own nodes. Nil for a pose that is not of a body of the file.
    public func walker(_ pose: NearPose) -> [Double]? {
        guard file.header.bodies.indices.contains(pose.body) else { return nil }
        let body = file.header.bodies[pose.body]
        guard pose.joints.count == body.skeleton.count, body.parents.count == body.skeleton.count else { return nil }
        let c = cos(-pose.yaw), s = sin(-pose.yaw)
        let y = pose.position.y - body.content.t[1] - pose.lift
        var out: [Double] = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, pose.position.x, y, pose.position.z, 1]
        out.reserveCapacity(16 + pose.joints.count * 10)
        let k = body.chain
        let unchain = simd_double4x4(columns: (SIMD4(k[0], k[1], k[2], k[3]), SIMD4(k[4], k[5], k[6], k[7]), SIMD4(k[8], k[9], k[10], k[11]), SIMD4(k[12], k[13], k[14], k[15]))).inverse
        for (j, joint) in pose.joints.enumerated() {
            let local = body.parents[j] < 0 ? Self.decompose(unchain * joint.matrix) : joint
            out += [local.position.x, local.position.y, local.position.z, local.turn.x, local.turn.y, local.turn.z, local.turn.w,
                    local.scale.x, local.scale.y, local.scale.z]
        }
        return out
    }

    /// three.js Matrix4.decompose: position, turn and scale (a negative determinant flips the first scale).
    public static func decompose(_ m: simd_double4x4) -> BonePose {
        var sx = simd_length(SIMD3(m.columns.0.x, m.columns.0.y, m.columns.0.z))
        let sy = simd_length(SIMD3(m.columns.1.x, m.columns.1.y, m.columns.1.z)), sz = simd_length(SIMD3(m.columns.2.x, m.columns.2.y, m.columns.2.z))
        let c0 = SIMD3(m.columns.0.x, m.columns.0.y, m.columns.0.z), c1 = SIMD3(m.columns.1.x, m.columns.1.y, m.columns.1.z), c2 = SIMD3(m.columns.2.x, m.columns.2.y, m.columns.2.z)
        if simd_determinant(simd_double3x3(columns: (c0, c1, c2))) < 0 { sx = -sx }
        let rotation = simd_double3x3(columns: (c0 / sx, c1 / sy, c2 / sz))
        let q = simd_quatd(rotation)
        return BonePose(position: SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z), turn: SIMD4(q.imag.x, q.imag.y, q.imag.z, q.real), scale: SIMD3(sx, sy, sz))
    }
}
