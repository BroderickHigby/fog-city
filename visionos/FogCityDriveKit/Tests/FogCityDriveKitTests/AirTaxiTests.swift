import XCTest
import simd
@testable import FogCityDriveKit

/// The game's electric air taxis (waterfront/air-taxis: its own routes flown by the drive core,
/// picked and detailed as index.js and model.js pick and draw them: visionos/core/air-taxis.mjs;
/// visionos/tests/air-taxis.spec-node.mjs holds the core to the game's own view, batch for batch).
/// Here: the rows read as the core wrote them, each aircraft's matrix against the matrix the
/// game's view gave its instance (Fixtures/reference-air-taxis.json), the same rows under
/// JavaScriptCore, how one is drawn between two ticks, the propeller discs' turn and the scene.
final class AirTaxiTests: XCTestCase {
    struct Reference: Decodable {
        struct Eye: Decodable { var x: Double; var y: Double; var z: Double }
        struct Call: Decodable { var call: Int; var t: Double; var eye: Eye; var rows: [Double]; var matrices: [[Double]]; var spin: Double }
        var source: String
        var row: [String]
        var eyeM: Double
        var calls: [Call]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-air-taxis.json")))
    }

    static func row(_ taxi: AirTaxiInSight) -> [Double] {
        [Double(taxi.lane), Double(taxi.index), taxi.position.x, taxi.position.y, taxi.position.z,
         taxi.euler.x, taxi.euler.y, taxi.euler.z, taxi.near ? 1 : 0, Double(taxi.livery), taxi.lit ? 1 : 0, taxi.spin]
    }

    static func close(_ a: Double, _ b: Double, _ tolerance: Double = 1e-9) -> Bool { abs(a - b) <= tolerance * max(1, abs(b)) }

    func testTheRowsReadAsTheCoreWroteThemAndPlaceEachAircraftAsTheGamesViewDoes() throws {
        let ref = try reference()
        XCTAssertEqual(ref.source, "waterfront/air-taxis/index.js, waterfront/air-taxis/model.js")
        XCTAssertEqual(ref.row, ["lane", "index", "x", "y", "z", "ex", "ey", "ez", "near", "livery", "lit", "spin"])
        XCTAssertEqual(AirTaxiPoses.width, ref.row.count)
        XCTAssertEqual(ref.calls.map(\.call), [1, 600, 3600])
        var near = 0
        for call in ref.calls {
            let taxis = AirTaxiPoses.taxis(packed: call.rows)
            XCTAssertEqual(taxis.count * AirTaxiPoses.width, call.rows.count)
            XCTAssertEqual(taxis.count, call.matrices.count)
            XCTAssertGreaterThan(taxis.count, 0, "call \(call.call): one or more in sight from the start")
            for (k, taxi) in taxis.enumerated() {
                XCTAssertEqual(Self.row(taxi), Array(call.rows[(k * AirTaxiPoses.width)..<((k + 1) * AirTaxiPoses.width)]))
                XCTAssertEqual(taxi.livery, taxi.index % 2, "every other aircraft of a loop in the orange livery")
                XCTAssertEqual(taxi.spin, taxi.near ? call.spin : 0, "the discs turn as the game's picture turns")
                if taxi.near { near += 1 }
                let eye = SIMD3(call.eye.x, call.eye.y, call.eye.z)
                XCTAssertLessThan(simd_distance(taxi.position, eye), 2300, "drawn within the view's reach")
                XCTAssertEqual(taxi.near, simd_distance(taxi.position, eye) < 440)
                // (three's Object3D updateMatrix of the place and the 'YXZ' turn, as the game's batch has it)
                let m = taxi.matrix(), want = call.matrices[k]
                XCTAssertEqual(want.count, 16)
                for c in 0..<4 {
                    for r in 0..<4 {
                        let b = want[c * 4 + r]
                        XCTAssertEqual(Double(m[c][r]), b, accuracy: max(1e-5, abs(b) * 1e-6), "call \(call.call), aircraft \(k), column \(c) row \(r)")
                    }
                }
            }
        }
        XCTAssertGreaterThan(near, 0, "one near enough for the detailed body")
        // (the game's README: at zero seconds the lead Bay aircraft is near (-158.67, 111.67, -179.83), just left of the clock from the start)
        let lead = try XCTUnwrap(AirTaxiPoses.taxis(packed: ref.calls[0].rows).first)
        XCTAssertEqual(lead.lane, 0)
        XCTAssertEqual(lead.index, 0)
        XCTAssertTrue(lead.near)
        XCTAssertEqual(lead.position.x, -158.67, accuracy: 2, "a sixtieth of a second on")
    }

    /// The game's routes and the view's choices under JavaScriptCore give the rows Node gave, on
    /// the drive's clock.
    func testTheAirTaxisReplayInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertGreaterThan(core.airTaxiPoses().count, 0, "posed at the start, before the first tick")
        var calls = 0, worst = 0.0
        var firstDifferent: Int?
        for want in ref.calls {
            while calls < want.call {
                core.step(.idle)
                calls += 1
                if calls % 60 == 0 { _ = core.takeEvents() }
            }
            let taxis = core.airTaxiPoses()
            XCTAssertEqual(taxis.count * AirTaxiPoses.width, want.rows.count, "call \(want.call): as many in sight")
            for (k, taxi) in taxis.enumerated() {
                for (a, b) in zip(Self.row(taxi), want.rows[(k * AirTaxiPoses.width)..<((k + 1) * AirTaxiPoses.width)]) {
                    worst = max(worst, abs(a - b) / max(1, abs(b)))
                    if !Self.close(a, b), firstDifferent == nil { firstDifferent = want.call }
                }
            }
        }
        print("JSC air taxis replay: \(ref.calls.count) calls; worst relative difference \(worst), first call past 1e-9 \(firstDifferent.map { "\($0)" } ?? "none")")
        XCTAssertNil(firstDifferent, "the same poses as Node's")
        // (a new drive does not set the page's clock back: they fly on)
        let before = core.airTaxiPoses()
        core.reset()
        XCTAssertEqual(core.airTaxiPoses().map(\.position), before.map(\.position))
    }

    func testAnAircraftIsReadAndDrawnOnItsWayBetweenTwoTicks() {
        let rows: [Double] = [
            0, 0, -158, 111, -179, -0.01, 3.1, -0.15, 1, 0, 1, 6.8,
            2, 3, .nan, 220, -1300, 0, 0, 0, 0, 1, 0, 0,
            2, 4, 928, 224, -1348, -0.02, -1.5, 0.04, 0, 0, 0, 0,
            1, 2,
        ]
        let read = AirTaxiPoses.taxis(packed: rows)
        XCTAssertEqual(read.count, 2, "a row that is not finite and an unfinished one are left out")
        XCTAssertEqual(read[0], AirTaxiInSight(lane: 0, index: 0, position: SIMD3(-158, 111, -179), euler: SIMD3(-0.01, 3.1, -0.15), near: true, livery: 0, lit: true, spin: 6.8))
        XCTAssertEqual(read[1].key, 2 * 64 + 4)
        XCTAssertFalse(read[1].near)
        XCTAssertFalse(read[1].lit)
        XCTAssertEqual(AirTaxiPoses.taxis(packed: [0, 0, 1]), [])
        // (on its way: place, climb and bank between; the heading the shorter way round; the discs on)
        var later = read
        later[0].position.x -= 0.8
        later[0].euler.y = -3.1
        later[0].euler.z = -0.05
        later[0].spin = 6.8 + 0.1133
        later[1].near = true
        later[1].spin = 7
        let half = AirTaxiPoses.between(read, later, 0.5)
        XCTAssertEqual(half[0].position.x, -158.4, accuracy: 1e-12)
        XCTAssertEqual(half[0].euler.y, 3.1 + (2 * Double.pi - 6.2) / 2, accuracy: 1e-12, "3.1 to -3.1 goes by the half turn, not back round")
        XCTAssertEqual(half[0].euler.z, -0.1, accuracy: 1e-12)
        XCTAssertEqual(half[0].spin, 6.8 + 0.1133 / 2, accuracy: 1e-12)
        XCTAssertTrue(half[1].near, "which body as the later tick has it")
        XCTAssertEqual(half[1].spin, 7, "discs just shown turn from where the later tick has them, not from nothing")
        XCTAssertEqual(AirTaxiPoses.between(read, later, 1), later)
        XCTAssertEqual(AirTaxiPoses.between([], later, 0.5), later)
    }

    /// The turn is three's 'YXZ' Euler, with the place; the nose, along -z in the model, points along
    /// the heading; a disc turns about its motor's axis by the spin, the shorter equivalent kept.
    func testTheMatrixIsThreesAndTheDiscsTurnAsThePicture() {
        let taxi = AirTaxiInSight(lane: 1, index: 3, position: SIMD3(10, 200, 20), euler: SIMD3(0.05, -1.1, -0.2), near: true, livery: 1, lit: true, spin: 0)
        func rx(_ a: Double) -> simd_double3x3 { simd_double3x3(rows: [SIMD3(1, 0, 0), SIMD3(0, cos(a), -sin(a)), SIMD3(0, sin(a), cos(a))]) }
        func ry(_ a: Double) -> simd_double3x3 { simd_double3x3(rows: [SIMD3(cos(a), 0, sin(a)), SIMD3(0, 1, 0), SIMD3(-sin(a), 0, cos(a))]) }
        func rz(_ a: Double) -> simd_double3x3 { simd_double3x3(rows: [SIMD3(cos(a), -sin(a), 0), SIMD3(sin(a), cos(a), 0), SIMD3(0, 0, 1)]) }
        let turn = ry(taxi.euler.y) * rx(taxi.euler.x) * rz(taxi.euler.z)
        let m = taxi.matrix()
        for c in 0..<3 {
            for r in 0..<3 { XCTAssertEqual(Double(m[c][r]), turn[c][r], accuracy: 1e-6, "column \(c) row \(r)") }
        }
        XCTAssertEqual(m.columns.3, SIMD4<Float>(10, 200, 20, 1))
        let heading = 0.5
        let ahead = AirTaxiInSight(lane: 0, index: 0, position: .zero, euler: SIMD3(0, -heading, 0), near: false, livery: 0, lit: false, spin: 0).matrix() * SIMD4<Float>(0, 0, -1, 0)
        XCTAssertEqual(Double(ahead.x), sin(heading), accuracy: 1e-6, "a heading of 0.5 points east of north")
        XCTAssertEqual(Double(ahead.z), -cos(heading), accuracy: 1e-6)
        // (three turns the picture by +spin about its centre: a point of it at +u goes toward +v, the model's +x toward +y)
        let quarter = AirTaxiInSight.disc(spin: Double.pi / 2).act(SIMD3<Float>(1, 0, 0))
        XCTAssertEqual(quarter.x, 0, accuracy: 1e-6)
        XCTAssertEqual(quarter.y, 1, accuracy: 1e-6)
        let late = AirTaxiInSight.disc(spin: 6.8 * 3600 + 0.3).act(SIMD3<Float>(1, 0, 0))
        let want = SIMD3<Float>(Float(cos(6.8 * 3600 + 0.3)), Float(sin(6.8 * 3600 + 0.3)), 0)
        XCTAssertEqual(simd_distance(late, want), 0, accuracy: 1e-4, "an hour on, the turn kept exact")
    }

    /// The loop hands the app the aircraft in sight every frame, read again after each tick.
    func testTheLoopCarriesTheAirTaxis() throws {
        let display = 1.0 / 90, eye = SIMD3<Double>(-0.37, 1.155, 0.855)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: eye, plan: .cruise)
        let standing = loop.standing().airTaxis
        XCTAssertGreaterThan(standing.count, 0, "drawn before the game's first tick")
        XCTAssertTrue(standing.contains { $0.lane == 0 && $0.index == 0 && $0.near }, "the lead Bay aircraft near at the start")
        var first: [AirTaxiInSight] = [], last: [AirTaxiInSight] = []
        for frame in 0..<Int(2 / display) {
            let out = loop.update(dt: display, inputs: DriveLoop.Inputs())
            XCTAssertGreaterThan(out.airTaxis.count, 0)
            if frame == 0 { first = out.airTaxis }
            last = out.airTaxis
        }
        let lead = try XCTUnwrap(first.first { $0.key == 0 }), later = try XCTUnwrap(last.first { $0.key == 0 })
        XCTAssertGreaterThan(simd_distance(lead.position, later.position), 20, "it has flown on in two seconds")
    }

    func testTheScenesAirTaxisAreTheGamesShapes() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.airTaxis, "the scene has no air taxis: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(scene.file, "air-taxis.fcm")
        XCTAssertNotNil(manifest.files[scene.file])
        XCTAssertEqual(scene.bodies, [["far-0", "near-0"], ["far-1", "near-1"]])
        XCTAssertEqual(scene.lamps, "lamps")
        XCTAssertEqual(scene.prop, "prop")
        XCTAssertEqual(scene.propCentres.count, 6)
        XCTAssertEqual(scene.paint, .init(roughness: 0.32, metalness: 0.19))
        XCTAssertEqual(scene.meshes.mapValues(\.triangles), ["far-0": 576, "far-1": 576, "near-0": 5032, "near-1": 5032, "lamps": 240, "prop": 2])
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let nodes = Dictionary(uniqueKeysWithValues: file.header.nodes.map { ($0.name, $0) })
        XCTAssertEqual(Set(nodes.keys), Set(scene.meshes.keys))
        for (name, listed) in scene.meshes {
            let node = try XCTUnwrap(nodes[name])
            XCTAssertEqual(node.parent, -1, name)
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, listed.triangles, name)
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.vertexCount }, listed.vertices, name)
            let part = try XCTUnwrap(node.parts.first)
            let material = file.header.materials[part.material]
            switch name {
            case "lamps": XCTAssertEqual(material.unlit, true)
            case "prop":
                XCTAssertEqual(material.unlit, true)
                XCTAssertEqual(material.alpha, "blend")
                XCTAssertEqual(material.doubleSided, true)
            default:
                XCTAssertEqual(Double(material.roughness ?? 0), 0.32, accuracy: 1e-6, name)
                XCTAssertEqual(Double(material.metallic ?? 0), 0.19, accuracy: 1e-6, name)
            }
        }
        // (the propeller picture: square, with its see-through)
        let prop = try XCTUnwrap(nodes["prop"]?.parts.first)
        let picture = try XCTUnwrap(file.header.materials[prop.material].baseTex)
        XCTAssertEqual(file.header.images[picture].mime, "image/png")
    }
}
