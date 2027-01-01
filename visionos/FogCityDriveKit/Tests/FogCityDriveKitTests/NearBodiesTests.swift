import XCTest
import simd
@testable import FogCityDriveKit

/// The people nearest the cab drawn as the web game draws those nearest its camera: its skinned
/// crowd bodies (waterfront/promenade/view.js's near tier). The drive core runs the game's own
/// CrowdHumans and PlayerBodies and says which clips weigh on each body (nearPoses); NearPoser
/// poses the bones from the scene's clips (near-clips.fcclip) as three.js's mixer, HumanFeet and
/// glances.mjs do. Here: the scene's files go together; the bundle in JavaScriptCore picks the
/// bodies and clips Node does (Fixtures/reference-near-bodies.json, export-reference.mjs); the
/// poser leaves each bone, the lift and the skinned vertices where the game's own bodies have them
/// in that drive; the loop hands the poses on, mixed between ticks.
/// visionos/tests/near-bodies.spec-node.mjs holds the same posing (tools/near-pose.mjs) to the
/// game's bodies over every bone of every body for ten seconds.
final class NearBodiesTests: XCTestCase {
    struct Reference: Decodable {
        struct Rows: Decodable {
            var tick: Int
            var rows: [Double]
        }
        struct Pose: Decodable {
            var tick: Int
            var row: [Double]
            var lift: Double
            var bones: [String: [Double]]
            var picks: [[Double]]
        }
        var source: String
        var row: [String]
        var play: [String]
        var bodies: Int
        /// The first jogger's body (the view's runners, after the riders' bodies).
        var runnersFrom: Int
        var call: [Double]
        var ticks: Int
        var every: Int
        var rows: [Rows]
        var poses: [Pose]
        var boneNames: [String]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-near-bodies.json")))
    }

    func scene() throws -> SceneManifest.NearBodies {
        try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
    }

    func poser() throws -> NearPoser {
        let scene = try scene()
        let file = try NearClipFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let skins = try scene.bodies.map { try SkinFile(contentsOf: Paths.scene.appendingPathComponent($0.skin)) }
        return NearPoser(file: file, skins: skins, clearance: scene.feet.clearance, most: scene.feet.most)
    }

    /// The same turn whichever sign the quaternion has: the angle between them (rad).
    static func angle(_ a: SIMD4<Double>, _ b: [Double]) -> Double {
        let dot = abs(a.x * b[0] + a.y * b[1] + a.z * b[2] + a.w * b[3]) / simd_length(a) / simd_length(SIMD4(b[0], b[1], b[2], b[3]))
        return 2 * acos(min(1, dot))
    }

    func testTheScenesNearBodiesAreTheRidersAndTheRunnersAndTheirClipsGoWithTheirSkins() throws {
        let scene = try scene()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let rider = try XCTUnwrap(manifest.rider)
        XCTAssertEqual(scene.cap, 14)
        XCTAssertEqual(scene.nearM, 64)
        XCTAssertEqual(scene.keepM, 70)
        XCTAssertEqual(scene.feet.clearance, 0.004)
        XCTAssertEqual(scene.feet.most, 0.25)
        XCTAssertEqual(scene.node, rider.node)
        // (the riders' bodies first, then the view's ten runner bodies, each with its own node, then the crowd's body the
        // riders leave out, which Marina Green's visitors wear, made as a runner's)
        let riders = rider.bodies.count
        XCTAssertEqual(scene.bodies.count, riders + 10 + 1)
        XCTAssertEqual(scene.bodies.prefix(riders).map(\.file), rider.bodies.map(\.file))
        XCTAssertEqual(scene.bodies.prefix(riders).map(\.skin), rider.bodies.map(\.skin))
        XCTAssertTrue(scene.bodies.prefix(riders).allSatisfy { $0.node == nil })
        XCTAssertTrue(scene.bodies.dropFirst(riders).prefix(10).allSatisfy { $0.node == "runner" && $0.file.hasPrefix("runner-") && $0.source.hasPrefix("waterfront/promenade/runners/models/") })
        XCTAssertEqual(scene.bodies.dropFirst(riders + 10).map(\.file), ["visitor-Male_Adult_10.fcm"])
        XCTAssertTrue(scene.bodies.dropFirst(riders + 10).allSatisfy { $0.node == "runner" && $0.source == "public/models/crowd/Male_Adult_10.glb" })
        let file = try NearClipFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        XCTAssertEqual(file.header.format, "fog-city-near-clips")
        XCTAssertEqual(file.tracks.count, scene.tracks)
        XCTAssertEqual(file.keys.count, scene.keys)
        XCTAssertEqual(file.header.bodies.count, scene.bodies.count)
        // (the record the core takes names the same clips, in the same order: the body's own, then the bank's; a runner's own,
        // then the run club's jumping jacks its outfit is baked with, at the places the record gives them)
        struct Record: Decodable {
            struct Club: Decodable { var clip: Int; var name: String }
            struct Body: Decodable { var file: String; var clips: [[ClipField]]; var runClub: [String: Club]? }
            var bodies: [Body]
            var activity: [[ClipField]]
            var runners: [Body]
            var visitors: [Body]
        }
        let record = try JSONDecoder().decode(Record.self, from: Data(contentsOf: Paths.scene.appendingPathComponent(scene.core)))
        XCTAssertEqual(record.bodies.count, riders)
        XCTAssertEqual(record.bodies.count + record.runners.count + record.visitors.count, file.header.bodies.count)
        for (b, body) in file.header.bodies.enumerated() {
            let visitor = b >= riders + record.runners.count, runner = b >= riders && !visitor
            let own = visitor ? record.visitors[b - riders - record.runners.count] : runner ? record.runners[b - riders] : record.bodies[b]
            XCTAssertEqual((runner ? "" : "public/") + body.file, scene.bodies[b].source)
            XCTAssertEqual(own.file, body.file)
            var names: [String] = own.clips.compactMap { $0.first?.name }
            if !runner && !visitor {
                for bank in record.activity {
                    if let name = bank.first?.name { names.append("activity:" + name) }
                }
            }
            let club: [Record.Club] = (own.runClub ?? [:]).values.sorted { $0.clip < $1.clip }
            for jack in club {
                XCTAssertEqual(jack.clip, names.count, body.file)
                names.append(jack.name)
            }
            XCTAssertEqual(body.clips.map(\.name), names, body.file)
            // (the skin's joints are the body's bones, in its order, hung the same way)
            let skin = try SkinFile(contentsOf: Paths.scene.appendingPathComponent(scene.bodies[b].skin))
            XCTAssertEqual(skin.header.joints.map(\.name), body.skeleton.map { file.header.bones[$0] }, body.file)
            XCTAssertEqual(skin.header.joints.map(\.parent), body.parents, body.file)
            XCTAssertEqual(body.content.t, [0, 0, 0])
            XCTAssertEqual(body.content.r, [0, 0, 0, 1])
            XCTAssertEqual(body.content.s, [1, 1, 1])
            // (and each has both shoes: HumanFeet keeps a side only with its foot and toe)
            XCTAssertTrue(["Bip01_L_Foot", "Bip01_L_Toe0", "Bip01_R_Foot", "Bip01_R_Toe0"].allSatisfy { name in skin.header.joints.contains { $0.name == name } }, body.file)
        }
    }

    /// A [name, duration] pair of the core's record.
    enum ClipField: Decodable {
        case name(String), number(Double)
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let s = try? c.decode(String.self) { self = .name(s) } else { self = .number(try c.decode(Double.self)) }
        }
        var name: String? { if case .name(let s) = self { return s } else { return nil } }
    }

    func testThreeJSsMixingSteps() {
        // (slerpFlat: the shorter way, a straight mix normalised where close, the ends as they are)
        let a = SIMD4<Double>(0, 0, 0, 1), b = SIMD4<Double>(0, sin(0.5), 0, cos(0.5))
        let half = NearClipFile.slerpFlat(a, b, 0.5)
        XCTAssertEqual(half.y, sin(0.25), accuracy: 1e-12)
        XCTAssertEqual(half.w, cos(0.25), accuracy: 1e-12)
        // (-b is the same turn as b: slerpFlat flips it and goes the shorter way, to b's half)
        let flipped = NearClipFile.slerpFlat(a, -b, 0.5)
        XCTAssertEqual(flipped.y, sin(0.25), accuracy: 1e-12, "the shorter way: -b is b's turn")
        XCTAssertEqual(flipped.w, cos(0.25), accuracy: 1e-12, "the shorter way: -b is b's turn")
        XCTAssertEqual(NearClipFile.slerpFlat(a, a, 0.3), a)
        // (compose then decompose: the same bone)
        let bone = BonePose(position: SIMD3(1, 2, 3), turn: SIMD4(0.1, 0.2, 0.3, 0.927361849549570), scale: SIMD3(0.01, 0.01, 0.01))
        let back = NearPoser.decompose(bone.matrix)
        XCTAssertLessThan(simd_length(back.position - bone.position), 1e-12)
        XCTAssertLessThan(simd_length(back.scale - bone.scale), 1e-12)
        XCTAssertLessThan(Self.angle(back.turn, [bone.turn.x, bone.turn.y, bone.turn.z, bone.turn.w]), 1e-7)
    }

    func testThePoserLeavesEachBoneTheLiftAndTheSkinnedBodyWhereTheGamesOwnBodiesHaveThem() throws {
        let ref = try reference()
        let poser = try poser()
        let scene = try scene()
        let skins = try scene.bodies.map { try SkinFile(contentsOf: Paths.scene.appendingPathComponent($0.skin)) }
        XCTAssertEqual(ref.row, ["id", "body", "x", "y", "z", "yaw", "floor", "glance", "plays"])
        XCTAssertEqual(ref.play, ["clip", "time", "weight"])
        XCTAssertGreaterThan(ref.poses.count, 40)
        var worst = (position: 0.0, turn: 0.0, scale: 0.0, lift: 0.0, vertex: 0.0)
        var lifted = 0, turned = 0, blended = 0, joggers = 0
        for pose in ref.poses {
            let near = try XCTUnwrap(NearBody.bodies(packed: pose.row).first)
            if near.body >= ref.runnersFrom { joggers += 1 }
            XCTAssertEqual(near.plays.count, Int(pose.row[8]))
            let body = poser.file.header.bodies[near.body]
            var locals = poser.locals(body: near.body, plays: near.plays)
            let before = poser.places(body: near.body, locals: locals)
            poser.turnHead(body: near.body, locals: &locals, places: before, glance: near.glance)
            for (name, want) in pose.bones {
                let j = try XCTUnwrap(body.skeleton.firstIndex { poser.file.header.bones[$0] == name }, name)
                let l = locals[j]
                worst.position = max(worst.position, abs(l.position.x - want[0]), abs(l.position.y - want[1]), abs(l.position.z - want[2]))
                worst.turn = max(worst.turn, Self.angle(l.turn, Array(want[3..<7])))
                worst.scale = max(worst.scale, abs(l.scale.x - want[7]), abs(l.scale.y - want[8]), abs(l.scale.z - want[9]))
            }
            let (posed, places) = try XCTUnwrap(poser.posed(near))
            worst.lift = max(worst.lift, abs(posed.lift - pose.lift))
            XCTAssertEqual(posed.position.y, near.position.y + posed.lift, accuracy: 1e-12)
            // (the skinned vertices in the world: the root where it stands, turned by -yaw, lifted)
            let skin = skins[near.body], root = posed.root
            for pick in pose.picks {
                let p = Int(pick[0]), v = Int(pick[1])
                let x = skin.positions(p)[v], js = skin.joints(p), ws = skin.weights(p)
                var at = SIMD4<Double>(repeating: 0)
                for k in 0..<4 where ws[v * 4 + k] != 0 {
                    let j = Int(js[v * 4 + k]), ib = skin.header.joints[j].inverseBind
                    let inverse = simd_double4x4(columns: (SIMD4(ib[0], ib[1], ib[2], ib[3]), SIMD4(ib[4], ib[5], ib[6], ib[7]), SIMD4(ib[8], ib[9], ib[10], ib[11]), SIMD4(ib[12], ib[13], ib[14], ib[15])))
                    at += Double(ws[v * 4 + k]) * (root * places[j] * inverse * SIMD4(Double(x.x), Double(x.y), Double(x.z), 1))
                }
                worst.vertex = max(worst.vertex, abs(at.x - pick[2]), abs(at.y - pick[3]), abs(at.z - pick[4]))
            }
            // (the top joint as the app gives it to RealityKit: under the scene's own nodes)
            let top = try XCTUnwrap(body.parents.firstIndex(of: -1))
            let c = body.chain
            let chain = simd_double4x4(columns: (SIMD4(c[0], c[1], c[2], c[3]), SIMD4(c[4], c[5], c[6], c[7]), SIMD4(c[8], c[9], c[10], c[11]), SIMD4(c[12], c[13], c[14], c[15])))
            let given = posed.joints[top].matrix, wanted = chain * locals[top].matrix
            // (to a few nanometres: the scene's nodes above it are float32's, not quite a turn and a scale, which
            // the joint's position, turn and scale give back only so nearly; first seen on the Mac at 2.6e-9)
            for col in 0..<4 { XCTAssertLessThan(simd_length(given[col] - wanted[col]), 1e-7, "the top joint") }
            if pose.lift > 0 { lifted += 1 }
            if near.glance != 0 { turned += 1 }
            if near.plays.count > 1 { blended += 1 }
        }
        XCTAssertLessThan(worst.position, 1e-6, "bone positions")
        XCTAssertLessThan(worst.turn, 1e-6, "bone turns")
        XCTAssertLessThan(worst.scale, 1e-6, "bone scales")
        XCTAssertLessThan(worst.lift, 1e-6, "the lift")
        XCTAssertLessThan(worst.vertex, 1e-5, "the skinned vertices in the world")
        XCTAssertGreaterThan(lifted, 0)
        XCTAssertGreaterThan(turned, 0)
        XCTAssertGreaterThan(blended, 0)
        XCTAssertGreaterThan(joggers, 0, "joggers posed in their runner bodies")
    }

    func testTheBundlePicksTheNearBodiesAndClipsAsNodeDoes() throws {
        let ref = try reference()
        let scene = try scene()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        XCTAssertEqual(core.nearPeople(record: try String(contentsOf: Paths.scene.appendingPathComponent(scene.core), encoding: .utf8)), ref.bodies)
        let input = DriveCoreTests.input(ref.call)
        XCTAssertEqual(input, PeopleTests.cruise)
        var sample = 0, compared = 0
        for tick in 0..<ref.ticks {
            core.step(input)
            _ = core.takeEvents()
            guard sample < ref.rows.count, ref.rows[sample].tick == tick else { continue }
            let want = NearBody.bodies(packed: ref.rows[sample].rows), got = core.nearPoses()
            XCTAssertEqual(got.map(\.id), want.map(\.id), "tick \(tick): who has a body")
            XCTAssertEqual(got.map(\.body), want.map(\.body), "tick \(tick): which body")
            for (a, b) in zip(got, want) {
                XCTAssertLessThan(simd_length(a.position - b.position), 1e-9, "tick \(tick): \(b.id) where")
                XCTAssertEqual(a.yaw, b.yaw, accuracy: 1e-9)
                XCTAssertEqual(a.floor, b.floor, accuracy: 1e-9)
                XCTAssertEqual(a.glance, b.glance, accuracy: 1e-7)
                XCTAssertEqual(a.plays.map(\.clip), b.plays.map(\.clip), "tick \(tick): \(b.id)'s clips")
                for (p, q) in zip(a.plays, b.plays) {
                    XCTAssertEqual(p.time, q.time, accuracy: 1e-9)
                    XCTAssertEqual(p.weight, q.weight, accuracy: 1e-9)
                }
                compared += 1
            }
            sample += 1
        }
        XCTAssertEqual(sample, ref.rows.count)
        // (eight bodies a sample in Dec 30's reference: 104 in its 13 samples)
        XCTAssertGreaterThan(compared, ref.rows.count * 6)
        var jogging = false
        for row in ref.rows {
            for body in NearBody.bodies(packed: row.rows) where body.body >= ref.runnersFrom { jogging = true }
        }
        XCTAssertTrue(jogging, "a jogger among them, in a runner body")
        // (and someone with a body is not among the figures: as many fewer figures as there are bodies)
        let figures = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try figures.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        for _ in 0..<ref.ticks { figures.step(input); _ = figures.takeEvents() }
        XCTAssertEqual(core.peoplePoses().count + core.nearPoses().count, figures.peoplePoses().count)
    }

    func testBetweenTwoTicksABodyMovesAndTurnsOnItsWayAndOneMovedFarIsPutThere() {
        let rest = BonePose(position: SIMD3(0, 0, 0), turn: SIMD4(0, 0, 0, 1), scale: SIMD3(1, 1, 1))
        let turned = BonePose(position: SIMD3(0, 2, 0), turn: SIMD4(0, sin(0.5), 0, cos(0.5)), scale: SIMD3(1, 1, 1))
        let a = NearPose(id: 7, body: 2, position: SIMD3(10, 0, 5), yaw: 3.1, lift: 0, joints: [rest])
        var b = NearPose(id: 7, body: 2, position: SIMD3(10.1, 0, 5), yaw: -3.1, lift: 0.02, joints: [turned])
        let half = NearPoses.between([a], [b], 0.5)[0]
        XCTAssertEqual(half.position.x, 10.05, accuracy: 1e-12)
        XCTAssertEqual(abs(half.yaw), .pi, accuracy: 0.01, "by the shorter turn")
        XCTAssertEqual(half.lift, 0.01, accuracy: 1e-12)
        XCTAssertEqual(half.joints[0].position.y, 1, accuracy: 1e-12)
        XCTAssertEqual(half.joints[0].turn.y, sin(0.25), accuracy: 1e-12)
        b.position.x = 20
        XCTAssertEqual(NearPoses.between([a], [b], 0.5)[0].position.x, 20, "put there, not walked")
        b.position.x = 10.1
        b.body = 3
        XCTAssertEqual(NearPoses.between([a], [b], 0.5)[0].joints[0].position.y, 2, "another body is not mixed with the last")
        XCTAssertEqual(NearPoses.between([], [b], 0.5)[0].position.x, 10.1)
    }

    func testTheLoopPosesTheNearBodiesEachTickOnlyWithAPoser() throws {
        let scene = try scene()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        core.nearPeople(record: try String(contentsOf: Paths.scene.appendingPathComponent(scene.core), encoding: .utf8))
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: TrafficTests.eye)
        let inputs = TrafficTests.cruising()
        let dt = core.info.dt
        var step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
        XCTAssertTrue(step.near.isEmpty, "no poser: nothing posed")
        loop.nearPoser = try poser()
        for _ in 0..<60 { step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false)) }
        let listed = core.nearPoses()
        XCTAssertFalse(listed.isEmpty)
        XCTAssertEqual(step.near.map(\.id), listed.map(\.id))
        let poser = try poser()
        for (posed, near) in zip(step.near, listed) {
            let mine = try XCTUnwrap(poser.posed(near)).pose
            XCTAssertEqual(posed.joints.count, mine.joints.count)
            XCTAssertLessThan(simd_length(posed.position - mine.position), 1e-12)
            XCTAssertEqual(posed.joints.count, poser.file.header.bodies[near.body].skeleton.count)
        }
        // (what posing a tick's bodies costs on this machine, in this build: informs, asserts nothing)
        var costs: [Double] = []
        for _ in 0..<50 {
            let start = DispatchTime.now().uptimeNanoseconds
            _ = poser.pose(listed)
            costs.append(Double(DispatchTime.now().uptimeNanoseconds - start) / 1e6)
        }
        costs.sort()
        let clips = listed.map(\.plays.count).reduce(0, +)
        print("near bodies posed: \(listed.count) bodies, \(clips) clips weighing, median \(String(format: "%.3f", costs[costs.count / 2])) ms a tick, worst \(String(format: "%.3f", costs[costs.count - 1])) ms")
    }
}
