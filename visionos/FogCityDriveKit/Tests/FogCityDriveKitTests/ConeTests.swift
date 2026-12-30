import XCTest
import simd
@testable import FogCityDriveKit

/// The work zone's three cones by the kerb just past the start (the web game's waterfront/
/// roadside.js; visionos/tests/cones.spec-node.mjs holds the core's cones to the game's whole
/// city and to its collision code). Here: the same under Apple's JavaScript engine, the events as
/// Swift reads them, and the model turned as the game turns it. The numbers are Node's, through
/// the same bridge calls on the bundle.
final class ConeTests: XCTestCase {
    func makeCore() throws -> DriveCore {
        try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
    }

    /// Where the three stand at the start of a drive (Node's numbers).
    static let home: [ConePose] = [
        ConePose(index: 0, x: 79.07310038587258, y: 3.280258980631749, z: 137.68581264275184, heading: 0),
        ConePose(index: 1, x: 76.47792513774448, y: 3.3576163876615026, z: 134.64195564356424, heading: -2.4),
        ConePose(index: 2, x: 73.88274988961638, y: 3.355934567499319, z: 131.59809864437665, heading: -4.8),
    ]

    static func assertStanding(_ events: [DriveEvent], _ message: String, file: StaticString = #filePath, line: UInt = #line) {
        let told = events.compactMap { ConePose($0) }
        XCTAssertEqual(told.count, 3, message, file: file, line: line)
        for (pose, want) in zip(told, home) {
            XCTAssertEqual(pose.index, want.index, message, file: file, line: line)
            XCTAssertEqual(pose.x, want.x, accuracy: 1e-9, message, file: file, line: line)
            XCTAssertEqual(pose.y, want.y, accuracy: 1e-9, message, file: file, line: line)
            XCTAssertEqual(pose.z, want.z, accuracy: 1e-9, message, file: file, line: line)
            XCTAssertEqual(pose.heading, want.heading, accuracy: 1e-12, message, file: file, line: line)
            XCTAssertEqual(pose.tilt, 0, message, file: file, line: line)
            XCTAssertTrue(pose.rest, message, file: file, line: line)
        }
    }

    func testANewDriveAndTheRacesGridTellTheThreeCones() throws {
        let core = try makeCore()
        let first = core.takeEvents()
        Self.assertStanding(first, "a new drive")
        XCTAssertEqual(first.filter { $0.type == "cone" }.map(\.id), ["cone-0", "cone-1", "cone-2"])
        try core.startRace(rivals: 3, seed: 7)
        Self.assertStanding(core.takeEvents(), "the race at its grid")
        core.reset()
        Self.assertStanding(core.takeEvents(), "a free drive again")
    }

    func testTheSceneHasTheGamesConeModel() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let cones = try XCTUnwrap(manifest.cones)
        XCTAssertEqual(cones.file, "traffic-cone.fcm")
        XCTAssertEqual(cones.source, "public/models/traffic-cone.glb")
        XCTAssertEqual(cones.count, 3)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(cones.file))
        let triangles = file.header.nodes.reduce(0) { $0 + $1.parts.reduce(0) { $0 + $1.indexCount / 3 } }
        XCTAssertEqual(triangles, cones.triangles)
        XCTAssertEqual(triangles, 346)
    }

    /// The model stands on its foot, turned about the vertical by `-heading`; tipped, it leans
    /// about the level x axis whichever way it is turned (three.js Rx Ry, as roadside.js sets it).
    func testAConeIsTurnedThenTipped() {
        let standing = ConePose(index: 1, x: 10, y: 2, z: -30, heading: -2.4).matrix
        XCTAssertEqual(standing.columns.3, SIMD4<Float>(10, 2, -30, 1))
        XCTAssertEqual(standing.columns.1.x, 0, accuracy: 1e-6)
        XCTAssertEqual(standing.columns.1.y, 1, accuracy: 1e-6)
        // (the model's own +x after a turn of 2.4 rad about +y)
        XCTAssertEqual(standing.columns.0.x, Float(cos(2.4)), accuracy: 1e-6)
        XCTAssertEqual(standing.columns.0.z, Float(-sin(2.4)), accuracy: 1e-6)
        let lying = ConePose(index: 0, x: 0, y: 0, z: 0, heading: 1.1, tilt: 1.24).matrix
        // (its tip goes over toward +z, however it is turned)
        XCTAssertEqual(lying.columns.1.x, 0, accuracy: 1e-6)
        XCTAssertEqual(lying.columns.1.y, Float(cos(1.24)), accuracy: 1e-6)
        XCTAssertEqual(lying.columns.1.z, Float(sin(1.24)), accuracy: 1e-6)
        XCTAssertEqual(simd_determinant(lying), 1, accuracy: 1e-5)

        var other = DriveEvent(type: "knock")
        other.index = 0; other.x = 1; other.y = 2; other.z = 3
        XCTAssertNil(ConePose(other), "only a cone event")
        var half = DriveEvent(type: "cone")
        half.index = 2; half.x = 1
        XCTAssertNil(ConePose(half), "a cone event that does not say where")
        var a = DriveEvent(type: "cone"), b = DriveEvent(type: "cone")
        a.index = 2; a.x = 1; a.y = 2; a.z = 3; a.tilt = 0.2; a.rest = false
        b.index = 2; b.x = 4; b.y = 5; b.z = 6; b.tilt = 0.4; b.heading = 0.5; b.rest = true
        XCTAssertEqual(ConePose.latest([a, other, b]), [2: ConePose(index: 2, x: 4, y: 5, z: 6, heading: 0.5, tilt: 0.4, rest: true)])
    }

    /// The cab driven along the kerb by hand (the car's own controls, steered by its distance from
    /// the route's line) strikes all three: each slides, tips over and lies still, the knock is
    /// heard as the game's cone, and a new drive stands them up again.
    func testTheCabSendsTheConesSkiddingAndANewDriveStandsThemUp() throws {
        let core = try makeCore()
        Self.assertStanding(core.takeEvents(), "at the start")
        var frame = core.frame
        var last = frame[.routeD]
        var struck: [Int: Int] = [:], lies: [Int: (tick: Int, pose: ConePose)] = [:], lastTold: [Int: ConePose] = [:]
        var knocks: [String] = [], told = 0
        for tick in 0..<(60 * 16) {
            let d = frame[.routeD], rate = (d - last) * 60
            last = d
            let steer = max(-1, min(1, (6.7 - d) * 0.25 - rate * 0.35))
            frame = core.step(.raw(throttle: frame.speed < 9 ? 0.7 : 0, steer: steer, handbrake: 0, kickdown: false))
            for event in core.takeEvents() {
                if let pose = ConePose(event) {
                    told += 1
                    if struck[pose.index] == nil { struck[pose.index] = tick }
                    if let was = lastTold[pose.index] { XCTAssertGreaterThanOrEqual(pose.tilt, was.tilt, "a cone never stands up again by itself") }
                    lastTold[pose.index] = pose
                    if pose.rest { lies[pose.index] = (tick, pose) }
                }
                if event.type == "sound", event.kind == "cone", let clip = event.layers?.first?.clip { knocks.append(clip) }
            }
        }
        print("JSC cones: struck at ticks \(struck.sorted { $0.key < $1.key }.map { "\($0.key): \($0.value)" }), lying since \(lies.sorted { $0.key < $1.key }.map { "\($0.key): \($0.value.tick)" }); \(told) events, knocks \(knocks) (Node: struck 137, 163 and 190 on; lying since 183, 351, 486; 533 events)")
        XCTAssertEqual(Set(struck.keys), [0, 1, 2], "all three were struck")
        XCTAssertLessThanOrEqual(abs((struck[0] ?? -99) - 137), 3, "the first is touched at tick 137 in Node")
        // (every one is told until it lies still, and the last word on each is that it rests)
        for index in 0..<3 {
            let end = try XCTUnwrap(lies[index], "cone \(index) came to rest")
            XCTAssertEqual(lastTold[index], end.pose)
            XCTAssertLessThanOrEqual(end.pose.tilt, 1.24 + 1e-12)
        }
        // (the first is only brushed aside; the other two go over and lie tens of metres on: Node's places)
        let second = try XCTUnwrap(lies[1]).pose, third = try XCTUnwrap(lies[2]).pose
        XCTAssertEqual(second.tilt, 1.24, accuracy: 1e-9)
        XCTAssertEqual(third.tilt, 1.24, accuracy: 1e-9)
        XCTAssertEqual(second.x, 66.466, accuracy: 0.5)
        XCTAssertEqual(second.z, 120.123, accuracy: 0.5)
        XCTAssertEqual(third.x, 53.507, accuracy: 0.5)
        XCTAssertEqual(third.z, 105.332, accuracy: 0.5)
        XCTAssertFalse(knocks.isEmpty, "a cone going over is heard")
        XCTAssertTrue(knocks.allSatisfy { $0 == "cone" }, "as the sound bank's own recording, as the game plays it: \(knocks)")
        XCTAssertEqual(frame[.routeD], 6.7, accuracy: 0.2, "the cab along the kerb")
        core.reset()
        Self.assertStanding(core.takeEvents(), "a new drive stands them up")
    }
}
