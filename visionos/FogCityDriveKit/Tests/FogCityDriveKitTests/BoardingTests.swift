import XCTest
import simd
@testable import FogCityDriveKit

/// The fare getting into and out of the cab as the web game draws it (waterfront/boarding): the
/// drive core runs the game's own createBoarding on the bodies the game seats (core/boarding.mjs;
/// visionos/tests/boarding.spec-node.mjs holds every bone to the game's own, body for body and way
/// for way, and to the game's own shift). Here: the scene's record goes with the riders' skins; the
/// bundle under Apple's engine poses the reference shift's rider as Node did
/// (Fixtures/reference-boarding.json, export-reference.mjs); the rider's skin posed by those joints
/// lies where three.js draws the game's own body; a pose reads and mixes between ticks; and the
/// drive's loop carries it on a shift.
final class BoardingTests: XCTestCase {
    struct Reference: Decodable {
        struct Row: Decodable {
            var tick: Int
            var pose: [Double]
            /// [part, vertex, x, y, z]: where three.js draws the game's own body's vertex, in the cab body's frame.
            var picks: [[Double]]?
        }
        var source: String
        var row: [String]
        var joint: Int
        var modes: [String]
        var bodies: Int
        var call: [Double]
        var ticks: Int
        var every: Int
        /// [tick, body, mode, t] of every tick the rider is posed.
        var heads: [[Double]]
        var rows: [Row]
        /// The walker handed over last before getting in (after tick `tick`): the passenger's near
        /// row that tick (NEAR_ROW, then NEAR_PLAY each) and the numbers handed over for it.
        struct Handoff: Decodable {
            var tick: Int
            var id: Int
            var body: Int
            var row: [Double]
            var walker: [Double]
        }
        var handoff: Handoff
    }
    /// What the app reads of the record: the door the hands follow, and each body's joints.
    struct Record: Decodable {
        struct Door: Decodable {
            var node: String
            var openAngle: Double
        }
        struct Body: Decodable {
            var file: String
            var joints: [String]
        }
        var format: String
        var door: Door
        var bodies: [Body]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-boarding.json")))
    }

    func scene() throws -> (manifest: SceneManifest, boarding: SceneManifest.Boarding, rider: SceneManifest.Rider) {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let boarding = try XCTUnwrap(manifest.boarding, "a scene exported with the boarding")
        return (manifest, boarding, try XCTUnwrap(manifest.rider))
    }

    func recordText() throws -> String {
        try String(contentsOf: Paths.scene.appendingPathComponent(try scene().boarding.file), encoding: .utf8)
    }

    func skin(_ body: Int) throws -> SkinFile {
        let name = try XCTUnwrap(try scene().rider.bodies[body].skin, "the rider's skin")
        return try SkinFile(contentsOf: Paths.scene.appendingPathComponent(name))
    }

    func testTheScenesBoardingIsTheRidersBodiesAndTheCabsDoor() throws {
        let (manifest, boarding, rider) = try scene()
        XCTAssertEqual(boarding.row, ["body", "mode", "t", "joints"])
        XCTAssertEqual(boarding.joint, BoardingPose.jointWidth)
        XCTAssertEqual(boarding.modes, ["board", "alight", "door-in", "door-out"])
        let doorOutCode: Int = try XCTUnwrap(boarding.modes.firstIndex(of: "door-out")) + 1
        XCTAssertEqual(BoardingPose.Mode.doorOut.rawValue, doorOutCode)
        let doorInCode: Int = try XCTUnwrap(boarding.modes.firstIndex(of: "door-in")) + 1
        XCTAssertEqual(BoardingPose.Mode.doorIn.rawValue, doorInCode)
        XCTAssertEqual(boarding.bodies, rider.bodies.count)
        let record = try JSONDecoder().decode(Record.self, from: Data(try recordText().utf8))
        XCTAssertEqual(record.format, "fog-city-boarding")
        // (the door the hands follow is the one the app swings, by the model's own angle)
        let door = try XCTUnwrap(manifest.cab.door)
        XCTAssertEqual(record.door.node, door.node)
        XCTAssertEqual(record.door.openAngle, door.openAngle)
        XCTAssertEqual(record.bodies.count, rider.bodies.count)
        for (i, body) in record.bodies.enumerated() {
            XCTAssertEqual("public/" + body.file, rider.bodies[i].source)
            XCTAssertEqual(body.joints, try skin(i).header.joints.map(\.name), body.file)
        }
    }

    func testAPoseReadsAsTheCoreWroteItAndMixesOnItsWayBetweenTwoTicks() throws {
        // body 2 stepping out through the door, 1.5 s in, two joints: the first a top joint, the second under it
        let packed: [Double] = [2, 4, 1.5, 2, 1, 2, 3, 0, 0, 0, 1, 1, 1, 1, 0, 0.5, 0, 0, 0, sin(0.25), cos(0.25), 1, 1, 1]
        let pose = try XCTUnwrap(BoardingPose.pose(packed: packed))
        XCTAssertEqual(pose.body, 2)
        XCTAssertEqual(pose.mode, .doorOut)
        XCTAssertFalse(pose.mode.entering)
        XCTAssertTrue(BoardingPose.Mode.board.entering)
        XCTAssertTrue(BoardingPose.Mode.doorIn.entering)
        XCTAssertEqual(pose.t, 1.5)
        XCTAssertEqual(pose.joints.count, 2)
        XCTAssertEqual(pose.joints[1].position, SIMD3(0, 0.5, 0))
        XCTAssertEqual(pose.joints[1].turn, SIMD4(0, 0, sin(0.25), cos(0.25)))
        // (nothing, or numbers that are not a pose: none)
        XCTAssertNil(BoardingPose.pose(packed: []))
        XCTAssertNil(BoardingPose.pose(packed: Array(packed.dropLast())))
        XCTAssertNil(BoardingPose.pose(packed: [Double(2), 9] + packed.dropFirst(2)), "no such motion")
        XCTAssertNil(BoardingPose.pose(packed: [2, 4, Double.nan] + packed.dropFirst(3)))
        // (the joints' places: the second under the first)
        let places = try XCTUnwrap(pose.places(parents: [-1, 0]))
        XCTAssertEqual(places[1].columns.3, SIMD4(1, 2.5, 3, 1))
        XCTAssertNil(pose.places(parents: [-1]))
        XCTAssertNil(pose.places(parents: [1, -1]), "a joint after its parent")

        // between two ticks of the same motion: on its way, turns the shorter way
        var later = pose
        later.t = 1.5 + 1.0 / 60
        later.joints[0].position = SIMD3(1.3, 2, 3)
        later.joints[1].turn = SIMD4(0, 0, -sin(0.25), -cos(0.25))
        let half = try XCTUnwrap(BoardingPose.between(pose, later, 0.5))
        XCTAssertEqual(half.t, 1.5 + 0.5 / 60, accuracy: 1e-12)
        XCTAssertEqual(half.joints[0].position.x, 1.15, accuracy: 1e-12)
        XCTAssertEqual(half.joints[1].turn.z, sin(0.25), accuracy: 1e-12, "-q is q's turn: no turn to make")
        XCTAssertEqual(BoardingPose.between(pose, later, 1), later)
        // (a motion begun, changed or ended, or another body, shows as the later tick has it)
        var other = later
        other.mode = .board
        XCTAssertEqual(BoardingPose.between(pose, other, 0.5), other)
        other = later
        other.body = 3
        XCTAssertEqual(BoardingPose.between(pose, other, 0.5), other)
        other = later
        other.t = 0
        XCTAssertEqual(BoardingPose.between(pose, other, 0.5), other, "the motion began again")
        XCTAssertNil(BoardingPose.between(pose, nil, 0.5))
        XCTAssertEqual(BoardingPose.between(nil, later, 0.5), later)
    }

    /// The reference shift (the game's guide pace among the traffic and the people) from its start
    /// to its first rider out, the walker handed over as Node handed it: the bundle in JavaScriptCore
    /// poses the rider on the ticks Node did, in the same body and motion, every joint as Node had
    /// it, getting in blended out of the walker's pose.
    func testTheBundlePosesTheRiderGettingInAndOutAsNodeDoes() throws {
        let ref = try reference()
        XCTAssertEqual(ref.row, ["body", "mode", "t", "joints"])
        XCTAssertEqual(ref.joint, BoardingPose.jointWidth)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        try core.startShift()
        XCTAssertNil(core.boardingPose(), "no record: nothing posed")
        XCTAssertEqual(core.boarding(record: try recordText()), ref.bodies)
        let input = DriveCoreTests.input(ref.call)
        var heads: [Int: [Double]] = [:]
        for head in ref.heads { heads[Int(head[0])] = head }
        var rows: [Int: [Double]] = [:]
        for row in ref.rows { rows[row.tick] = row.pose }
        var posed = 0, compared = 0, wrongTicks: [Int] = []
        var worst = (position: 0.0, turn: 0.0, scale: 0.0, t: 0.0)
        let firstPosed = Int(try XCTUnwrap(ref.heads.first)[0])
        for tick in 0..<ref.ticks {
            _ = core.step(input)
            _ = core.takeEvents()
            if tick == ref.handoff.tick {
                // (the app: the walker handed over after the tick, the rider coming to the cab)
                XCTAssertEqual(core.boardingWalker(), ref.handoff.id, "the core asks for the fare's rider")
                XCTAssertTrue(core.boardingWalker(id: ref.handoff.id, body: ref.handoff.body, pose: ref.handoff.walker))
            }
            if tick == firstPosed { XCTAssertEqual(core.boardingHanded(), ref.handoff.id, "getting in started from the walker") }
            let pose = core.boardingPose()
            guard let head = heads[tick] else {
                if pose != nil { wrongTicks.append(tick) }
                continue
            }
            guard let pose, pose.body == Int(head[1]), pose.mode.rawValue == Int(head[2]) else { wrongTicks.append(tick); continue }
            posed += 1
            worst.t = max(worst.t, abs(pose.t - head[3]))
            guard let want = rows[tick], let theirs = BoardingPose.pose(packed: want), theirs.joints.count == pose.joints.count else { continue }
            for (a, b) in zip(pose.joints, theirs.joints) {
                worst.position = max(worst.position, simd_reduce_max(simd_abs(a.position - b.position)))
                worst.turn = max(worst.turn, simd_reduce_max(simd_abs(a.turn - b.turn)))
                worst.scale = max(worst.scale, simd_reduce_max(simd_abs(a.scale - b.scale)))
            }
            compared += 1
        }
        print("JSC boarding replay: \(ref.ticks) ticks, \(posed) posed (Node: \(ref.heads.count)), \(compared) compared whole; worst position \(worst.position) m, turn \(worst.turn), scale \(worst.scale), time \(worst.t) s; ticks posed otherwise than Node: \(wrongTicks.prefix(5))")
        XCTAssertEqual(wrongTicks, [], "posed on the ticks Node posed, in the same body and motion")
        XCTAssertEqual(posed, ref.heads.count)
        XCTAssertEqual(compared, ref.rows.count)
        // (the two engines' Math may differ in the last bit: within a micrometre and a millionth)
        XCTAssertLessThan(worst.position, 1e-6)
        XCTAssertLessThan(worst.turn, 1e-6)
        XCTAssertLessThan(worst.scale, 1e-6)
        XCTAssertLessThan(worst.t, 1e-9)
    }

    /// The walker handed over (NearPoser.walker) is the near body the app draws, as the game's
    /// handoff keeps it: where its root stands and each bone in its parent's frame, as Node's spec
    /// (tools/near-pose.mjs nearWalker) has it for the reference's passenger.
    func testTheWalkerHandedOverIsTheNearBodyAsTheGameKeepsIt() throws {
        let ref = try reference()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let poser = try NearPoser.load(try XCTUnwrap(manifest.nearBodies), dir: Paths.scene)
        let near = try XCTUnwrap(NearBody.bodies(packed: ref.handoff.row).first)
        XCTAssertEqual(near.id, ref.handoff.id)
        XCTAssertEqual(near.body, ref.handoff.body)
        let pose = try XCTUnwrap(poser.posed(near)).pose
        let mine = try XCTUnwrap(poser.walker(pose))
        XCTAssertEqual(mine.count, ref.handoff.walker.count)
        XCTAssertEqual((mine.count - 16) % BoardingPose.jointWidth, 0)
        var worst = 0.0, turn = 0.0
        for i in 0..<16 { worst = max(worst, abs(mine[i] - ref.handoff.walker[i])) }
        for j in 0..<(mine.count - 16) / BoardingPose.jointWidth {
            let a = 16 + j * BoardingPose.jointWidth
            for k in [0, 1, 2, 7, 8, 9] { worst = max(worst, abs(mine[a + k] - ref.handoff.walker[a + k])) }
            // (a turn either sign of its quaternion: the boarding's slerp takes the shorter way)
            turn = max(turn, NearBodiesTests.angle(SIMD4(mine[a + 3], mine[a + 4], mine[a + 5], mine[a + 6]), Array(ref.handoff.walker[(a + 3)..<(a + 7)])))
        }
        print("walker handed over: \(pose.joints.count) joints, worst number \(worst), turn \(turn) rad from Node's")
        XCTAssertLessThan(worst, 1e-8)
        XCTAssertLessThan(turn, 1e-6)
    }

    /// The rider's skin posed by the boarding's joints (each in its parent's frame, the top joint in
    /// the cab body's frame, as the app gives them to RealityKit) puts its vertices where three.js
    /// draws the game's own body's, in the cab body's frame.
    func testTheSkinPosedByTheBoardingLiesWhereTheGameDrawsTheBody() throws {
        let ref = try reference()
        var checked = 0, worst = 0.0
        for row in ref.rows {
            guard let picks = row.picks else { continue }
            let pose = try XCTUnwrap(BoardingPose.pose(packed: row.pose))
            let skin = try skin(pose.body)
            let places = try XCTUnwrap(pose.places(parents: skin.header.joints.map(\.parent)), "the pose's joints are the skin's")
            for pick in picks {
                let at = skin.skinned(Int(pick[0]), places: places)[Int(pick[1])]
                worst = max(worst, abs(at.x - pick[2]), abs(at.y - pick[3]), abs(at.z - pick[4]))
                checked += 1
            }
        }
        print("boarding skin: \(checked) vertices, worst \(worst) m from where three.js draws the game's body")
        XCTAssertGreaterThanOrEqual(checked, 9)
        XCTAssertLessThan(worst, 1e-5)
    }

    /// The drive's loop on a shift reads the rider getting in each tick (its pose the core's, on the
    /// game's own thread a tick a call), has none once a new drive starts, and none without the record.
    func testTheLoopCarriesTheRiderGettingInOnAShift() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        let slice = try SliceData.load(Paths.slice)
        let loop = DriveLoop(core: core, slice: slice, eye: TrafficTests.eye, plan: .shift)
        core.boarding(record: try recordText())
        let inputs = TrafficTests.cruising(), dt = core.info.dt
        var step = loop.standing()
        XCTAssertNil(step.boarding)
        var first: Int?, posed = 0
        var costs: [Double] = []
        for tick in 0..<(60 * 90) {
            step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            let start = DispatchTime.now().uptimeNanoseconds
            let now = core.boardingPose()
            costs.append(Double(DispatchTime.now().uptimeNanoseconds - start) / 1e6)
            XCTAssertEqual(step.boarding, now, "tick \(tick): the loop's is the core's")
            if now != nil {
                if first == nil { XCTAssertNil(core.boardingHanded(), "no near bodies: no walker handed over") }
                first = first ?? tick
                posed += 1
                XCTAssertEqual(step.frame.riderState, now!.mode.entering ? .boarding : .exiting)
            }
            if posed >= 30 { break }
        }
        XCTAssertNotNil(first, "a rider got in within a minute and a half")
        XCTAssertEqual(posed, 30)
        costs.sort()
        print("boarding read: first at tick \(first ?? -1); reading a tick's pose \(String(format: "%.3f", costs[costs.count / 2])) ms median, \(String(format: "%.3f", costs[costs.count - 1])) ms worst")
        // (a new drive: no one getting in)
        step = loop.advance(dt: dt, inputs: inputs, commands: [.start(.cruise)], pace: .tick(away: false))
        XCTAssertNil(step.boarding)
        XCTAssertNil(core.boardingPose())
        // (and without the record nothing is read)
        let bare = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try bare.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        let plain = DriveLoop(core: bare, slice: slice, eye: TrafficTests.eye, plan: .shift)
        XCTAssertEqual(bare.boardingBodies, 0)
        for _ in 0..<60 { XCTAssertNil(plain.advance(dt: dt, inputs: inputs, pace: .tick(away: false)).boarding) }
    }

    /// With the near bodies posed, the loop hands the fare's rider over as they come to the cab, and
    /// getting in starts from them.
    func testTheLoopHandsTheWalkerOverForGettingInToStartFrom() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let nearScene = try XCTUnwrap(manifest.nearBodies)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        core.nearPeople(record: try String(contentsOf: Paths.scene.appendingPathComponent(nearScene.core), encoding: .utf8))
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: TrafficTests.eye, plan: .shift)
        loop.nearPoser = try NearPoser.load(nearScene, dir: Paths.scene)
        core.boarding(record: try recordText())
        let inputs = TrafficTests.cruising(), dt = core.info.dt
        var asked = 0, handed: Int? = nil, step = loop.standing()
        for _ in 0..<(60 * 90) {
            step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            if core.boardingWalker() != nil { asked += 1 }
            if step.boarding != nil { handed = core.boardingHanded(); break }
        }
        let pose = try XCTUnwrap(step.boarding, "a rider got in within a minute and a half")
        XCTAssertTrue(pose.mode.entering)
        XCTAssertGreaterThan(asked, 30, "the core asked for the walker while the rider came to the cab")
        XCTAssertNotNil(handed, "getting in started from the walker the loop handed over")
    }
}
