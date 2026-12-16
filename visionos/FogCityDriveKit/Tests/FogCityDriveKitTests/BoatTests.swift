import XCTest
import simd
@testable import FogCityDriveKit

/// The bay's boats and the catamaran at the Ferry Building's float (the web game's
/// waterfront/bay-water/boats.js update and ferries/index.js, run by the drive core:
/// visionos/core/boats.mjs; visionos/tests/boats.spec-node.mjs holds the core to the game's own
/// views, matrix for matrix). Here: the rows read as the core wrote them, each boat's matrix
/// against the matrix the game's view gave its instance (Fixtures/reference-boats.json), the same
/// rows under JavaScriptCore, how a boat is drawn between two ticks, and the scene's shapes.
final class BoatTests: XCTestCase {
    struct Reference: Decodable {
        struct Eye: Decodable { var x: Double; var y: Double; var z: Double }
        struct Call: Decodable { var call: Int; var t: Double; var eye: Eye; var rows: [Double]; var matrices: [[Double]] }
        var source: String
        var row: [String]
        var eyeM: Double
        var docked: Int
        var calls: [Call]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-boats.json")))
    }

    static func row(_ boat: BoatInSight) -> [Double] {
        [Double(boat.kind.rawValue), Double(boat.lane), boat.position.x, boat.position.y, boat.position.z,
         boat.euler.x, boat.euler.y, boat.euler.z, boat.scale, Double(boat.tack)]
    }

    static func close(_ a: Double, _ b: Double, _ tolerance: Double = 1e-9) -> Bool { abs(a - b) <= tolerance * max(1, abs(b)) }

    func testTheRowsReadAsTheCoreWroteThemAndPlaceEachBoatAsTheGamesViewDoes() throws {
        let ref = try reference()
        XCTAssertEqual(ref.source, "waterfront/bay-water/boats.js, waterfront/ferries/index.js")
        XCTAssertEqual(ref.row, ["kind", "lane", "x", "y", "z", "ex", "ey", "ez", "scale", "tack"])
        XCTAssertEqual(BoatPoses.width, ref.row.count)
        XCTAssertEqual(ref.docked, 23)
        XCTAssertEqual(ref.calls.map(\.call), [1, 600, 3600])
        for call in ref.calls {
            let boats = BoatPoses.boats(packed: call.rows)
            XCTAssertEqual(boats.count, 24, "call \(call.call): the 23 lanes' boats and the float's catamaran")
            XCTAssertEqual(boats.count, call.matrices.count)
            XCTAssertEqual(boats.map(\.lane), Array(0...23), "in the game's LANES order, the float's last")
            XCTAssertEqual(boats.last?.kind, .ferry)
            var kinds: [BoatKind: Int] = [:]
            for boat in boats { kinds[boat.kind, default: 0] += 1 }
            XCTAssertEqual(kinds, [.ferry: 3, .ship: 2, .sail: 15, .motor: 4])
            XCTAssertTrue(boats.allSatisfy { $0.kind == .sail ? abs($0.tack) == 1 : $0.tack == 0 }, "only a sloop has a tack")
            XCTAssertTrue(boats.allSatisfy { $0.scale >= 1 && $0.scale <= 1.8 }, "the view grows a far boat up to 1.8 times")
            for (k, boat) in boats.enumerated() {
                XCTAssertEqual(Self.row(boat), Array(call.rows[(k * BoatPoses.width)..<((k + 1) * BoatPoses.width)]))
                // (three's compose of the 'YXZ' turn, the place and the grow, as the game's instance or the float's catamaran has it)
                let m = boat.matrix(), want = call.matrices[k]
                XCTAssertEqual(want.count, 16)
                for c in 0..<4 {
                    for r in 0..<4 {
                        let b = want[c * 4 + r]
                        XCTAssertEqual(Double(m[c][r]), b, accuracy: max(1e-5, abs(b) * 1e-6), "call \(call.call), boat \(k), column \(c) row \(r)")
                    }
                }
            }
        }
        // (the catamaran lies at the float, turned as ferries/index.js has it, bobbing and rolling a little)
        let docked = try XCTUnwrap(BoatPoses.boats(packed: ref.calls[0].rows).last)
        XCTAssertEqual(docked.position.x, 182, accuracy: 1e-9)
        XCTAssertEqual(docked.position.z, 29, accuracy: 1e-9)
        XCTAssertEqual(docked.euler.y, -0.92, accuracy: 1e-9)
        XCTAssertEqual(docked.position.y, 0.09, accuracy: 0.05)
    }

    /// The game's lanes and the views' pose lines under JavaScriptCore give the rows Node gave, on
    /// the drive's clock (a tick a sixtieth of a second from the core's start).
    func testTheBoatsReplayInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertEqual(core.boatPoses().count, 24, "posed at the start, before the first tick")
        var calls = 0, worst = 0.0
        var firstDifferent: Int?
        for want in ref.calls {
            while calls < want.call {
                core.step(.idle)
                calls += 1
                if calls % 60 == 0 { _ = core.takeEvents() }
            }
            let boats = core.boatPoses()
            XCTAssertEqual(boats.count * BoatPoses.width, want.rows.count, "call \(want.call): as many boats")
            for (k, boat) in boats.enumerated() {
                for (a, b) in zip(Self.row(boat), want.rows[(k * BoatPoses.width)..<((k + 1) * BoatPoses.width)]) {
                    worst = max(worst, abs(a - b) / max(1, abs(b)))
                    if !Self.close(a, b), firstDifferent == nil { firstDifferent = want.call }
                }
            }
        }
        print("JSC boats replay: \(ref.calls.count) calls of 24 boats; worst relative difference \(worst), first call past 1e-9 \(firstDifferent.map { "\($0)" } ?? "none")")
        XCTAssertNil(firstDifferent, "the same poses as Node's")
        // (a new drive does not set the bay's clock back: the boats sail on)
        let before = core.boatPoses()
        core.reset()
        XCTAssertEqual(core.boatPoses().map(\.position), before.map(\.position))
    }

    func testABoatIsReadAndDrawnOnItsWayBetweenTwoTicks() {
        let rows: [Double] = [
            2, 5, 100, 0.05, -200, 0.004, 3.1, 0.2, 1.8, 1,
            9, 1, 0, 0, 0, 0, 0, 0, 1, 0,
            0, 23, 182, .nan, 29, 0, -0.92, 0, 1, 0,
            0, 23, 182, 0.1, 29, 0, -0.92, 0, 1, 0,
            3, 7,
        ]
        let read = BoatPoses.boats(packed: rows)
        XCTAssertEqual(read.count, 2, "a kind it does not know, a row that is not finite and an unfinished one are left out")
        XCTAssertEqual(read[0], BoatInSight(kind: .sail, lane: 5, position: SIMD3(100, 0.05, -200), euler: SIMD3(0.004, 3.1, 0.2), scale: 1.8, tack: 1))
        XCTAssertEqual(read[1].kind, .ferry)
        XCTAssertEqual(read[1].lane, 23)
        XCTAssertEqual(BoatPoses.boats(packed: [2, 5, 100]), [])
        // (on its way: the place, pitch, heel and grow between; the heading the shorter way round; the tack the later tick's)
        var later = read
        later[0].position.x += 0.1
        later[0].euler.y = -3.1
        later[0].euler.z = -0.2
        later[0].scale = 1.7
        later[0].tack = -1
        let half = BoatPoses.between(read, later, 0.5)
        XCTAssertEqual(half[0].position.x, 100.05, accuracy: 1e-12)
        XCTAssertEqual(half[0].euler.y, 3.1 + (2 * Double.pi - 6.2) / 2, accuracy: 1e-12, "3.1 to -3.1 goes by the half turn, not back round")
        XCTAssertEqual(half[0].euler.z, 0, accuracy: 1e-12)
        XCTAssertEqual(half[0].scale, 1.75, accuracy: 1e-12)
        XCTAssertEqual(half[0].tack, -1)
        XCTAssertEqual(half[1], later[1])
        XCTAssertEqual(BoatPoses.between(read, later, 1), later)
        // (a boat not there a tick before, or of another kind on the lane, is where the later tick has it)
        XCTAssertEqual(BoatPoses.between([], later, 0.5), later)
        var other = later
        other[0].kind = .motor
        XCTAssertEqual(BoatPoses.between(read, other, 0.5)[0], other[0])
    }

    /// The turn is three's 'YXZ' Euler (about y, then x, then z), with the place and the grow; a
    /// boat's bow, along -z in its model, points along its heading.
    func testTheMatrixIsThreesCompose() {
        let boat = BoatInSight(kind: .motor, lane: 3, position: SIMD3(10, 0.2, 20), euler: SIMD3(0.3, -1.1, 0.2), scale: 1.5, tack: 0)
        func rx(_ a: Double) -> simd_double3x3 { simd_double3x3(rows: [[1, 0, 0], [0, cos(a), -sin(a)], [0, sin(a), cos(a)]]) }
        func ry(_ a: Double) -> simd_double3x3 { simd_double3x3(rows: [[cos(a), 0, sin(a)], [0, 1, 0], [-sin(a), 0, cos(a)]]) }
        func rz(_ a: Double) -> simd_double3x3 { simd_double3x3(rows: [[cos(a), -sin(a), 0], [sin(a), cos(a), 0], [0, 0, 1]]) }
        let turn = ry(boat.euler.y) * rx(boat.euler.x) * rz(boat.euler.z) * boat.scale
        let m = boat.matrix()
        for c in 0..<3 {
            for r in 0..<3 { XCTAssertEqual(Double(m[c][r]), turn[c][r], accuracy: 1e-6, "column \(c) row \(r)") }
            XCTAssertEqual(m[c][3], 0)
        }
        XCTAssertEqual(m.columns.3, SIMD4<Float>(10, 0.2, 20, 1))
        let heading = 0.5
        let ahead = BoatInSight(kind: .ship, lane: 2, position: .zero, euler: SIMD3(0, -heading, 0), scale: 1, tack: 0).matrix() * SIMD4<Float>(0, 0, -1, 0)
        XCTAssertEqual(Double(ahead.x), sin(heading), accuracy: 1e-6, "a heading of 0.5 points east of north")
        XCTAssertEqual(Double(ahead.z), -cos(heading), accuracy: 1e-6)
    }

    /// The loop hands the app the boats every frame, read again after each tick.
    func testTheLoopCarriesTheBoats() throws {
        let display = 1.0 / 90, eye = SIMD3<Double>(-0.37, 1.155, 0.855)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: eye, plan: .cruise)
        XCTAssertEqual(loop.standing().boats.count, 24, "drawn before the game's first tick")
        var first: [BoatInSight] = [], last: [BoatInSight] = []
        for frame in 0..<Int(2 / display) {
            let out = loop.update(dt: display, inputs: DriveLoop.Inputs())
            XCTAssertEqual(out.boats.count, 24)
            if frame == 0 { first = out.boats }
            last = out.boats
        }
        let moved = zip(first, last).filter { simd_distance($0.position, $1.position) > 0.5 }.count
        XCTAssertGreaterThan(moved, 15, "the boats under way have moved in two seconds")
        XCTAssertEqual(first.last?.lane, 23, "the float's catamaran with them")
        XCTAssertEqual(last.last?.lane, 23)
    }

    func testTheScenesBoatsAreTheGamesShapes() throws {
        let ref = try reference()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.boats, "the scene has no boats: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(scene.file, "boats.fcm")
        XCTAssertNotNil(manifest.files[scene.file])
        XCTAssertEqual(scene.docked, ref.docked)
        XCTAssertEqual(scene.kinds, ["0": "ferry", "1": "ship", "2": "sail", "3": "motor"])
        XCTAssertEqual(scene.sails.port, "sails-port")
        XCTAssertEqual(scene.sails.starboard, "sails-starboard")
        XCTAssertEqual(scene.meshes.mapValues(\.triangles), ["ferry": 2040, "ship": 710, "sail": 462, "sails-port": 52, "sails-starboard": 52, "motor": 466])
        XCTAssertEqual(scene.meshes["ferry"]?.doubleSided, true)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let nodes = Dictionary(uniqueKeysWithValues: file.header.nodes.map { ($0.name, $0) })
        XCTAssertEqual(Set(nodes.keys), Set(scene.meshes.keys))
        for (name, listed) in scene.meshes {
            let node = try XCTUnwrap(nodes[name])
            XCTAssertEqual(node.parent, -1, "\(name): drawn on its own, placed by the boat's matrix")
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, listed.triangles, name)
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.vertexCount }, listed.vertices, name)
            for part in node.parts {
                let material = file.header.materials[part.material]
                XCTAssertEqual(Double(material.roughness ?? 1), listed.roughness, accuracy: 1e-6, name)
                XCTAssertEqual(Double(material.metallic ?? 0), listed.metalness, accuracy: 1e-6, name)
                XCTAssertEqual(material.doubleSided ?? false, listed.doubleSided, name)
            }
        }
    }
}
