import XCTest
import simd
@testable import FogCityDriveKit

/// The Marina trail's riders (the web game's waterfront/marina-trail: view.js createTrailLife rides
/// them, bikes.js builds the bikes and pedals the riders; the drive core rides them with
/// visionos/core/trail-life.mjs, which visionos/tests/trail-life.spec-node.mjs holds to the game's
/// own tick for tick). Here: the scene's bikes and bodies, each cyclist posed by CyclistPose from
/// the scene's pedalling keys and skinned by its skin where the game's own bike poses and skins it
/// (Fixtures/reference-trail-life.json: joints' places, skinned vertices, the helmet, the pedals,
/// the wheels' and cranks' turns, from bikes.js run in Node), the drive's packed bikes read, and
/// the drive taking the record and drawing no bikes at the Ferry Building.
final class TrailRidersTests: XCTestCase {
    struct Reference: Decodable {
        struct Turns: Decodable {
            var wheels: [Double]
            var cranks: Double
        }
        struct Pose: Decodable {
            var body: Int
            var phase: Double
            var roll: Double
            /// [joint, 16 numbers column-major]: its place in the bike's frame.
            var joints: [[Double]]
            /// [part, vertex, x, y, z]: skinned, in the bike's frame.
            var vertices: [[Double]]
            var helmet: [Double]
            var pedals: [[Double]]
            var turns: Turns
        }
        /// A rider thrown off (bikes.js `fallen` on the game's own bike, beside core/trail-falls.mjs):
        /// the bike at the frame's origin, unturned, its pedals stopped at `phase`; some ticks of the
        /// fall, each with the drive's packed fall and the game's machine, helmet and joints.
        struct Falls: Decodable {
            struct Sample: Decodable {
                var tick: Int
                var phase: String
                var packed: [Double]
                var tilt: Double
                var machine: [Double]
                var helmet: [Double]
                var helmetTurn: [Double]
                /// [joint, 16 numbers column-major]: its place in the bike's frame.
                var joints: [[Double]]
            }
            var place: Int
            var body: Int
            var phase: Double
            var samples: [Sample]
        }
        var source: String
        var poses: [Pose]
        var packed: [Double]
        var row: Int
        var falls: Falls?
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-trail-life.json")))
    }

    func scene() throws -> SceneManifest.TrailLife {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        return try XCTUnwrap(manifest.trailLife, "the scene has no trail riders: run node visionos/tools/export-scene.mjs")
    }

    func testTheScenesBikesAndRidersAreThere() throws {
        let scene = try scene()
        XCTAssertEqual(scene.pool, 8)
        XCTAssertEqual(scene.riders, 26)
        let bikes = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.bikes))
        let names = Set(bikes.header.nodes.map(\.name))
        for name in scene.frames + scene.helmets + [scene.wheel, scene.cranks, scene.pedalNode, scene.shadow] { XCTAssertTrue(names.contains(name), name) }
        XCTAssertEqual(bikes.header.materials.map(\.name), ["bike", "bike-shadow"])
        XCTAssertEqual(bikes.header.materials[1].unlit, true)
        XCTAssertEqual(bikes.header.materials[1].alpha, "blend")
        let pedal = try TrailPedalFile(contentsOf: Paths.scene.appendingPathComponent(scene.pedal))
        XCTAssertEqual(pedal.bodies.count, scene.bodies.count)
        for (n, body) in scene.bodies.enumerated() {
            let skin = try SkinFile(contentsOf: Paths.scene.appendingPathComponent(body.skin))
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(body.file))
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == scene.node })
            XCTAssertEqual(skin.header.node, scene.node)
            XCTAssertEqual(skin.header.joints.count, body.joints)
            XCTAssertEqual(skin.header.parts.count, node.parts.count)
            XCTAssertEqual(pedal.bodies[n].times.count, 21)
            XCTAssertEqual(pedal.bodies[n].turns.count, 16)
            XCTAssertLessThan(skin.header.joints[pedal.bodies[n].top.joint].parent, 0, "the pedalling's top is the skeleton's")
        }
    }

    func testEachCyclistIsPosedAndSkinnedWhereTheGamesOwnBikeIs() throws {
        let ref = try reference(), scene = try scene()
        let pedal = try TrailPedalFile(contentsOf: Paths.scene.appendingPathComponent(scene.pedal))
        let skins = try scene.bodies.map { try SkinFile(contentsOf: Paths.scene.appendingPathComponent($0.skin)) }
        XCTAssertEqual(ref.poses.count, 24)
        for pose in ref.poses {
            let skin = skins[pose.body], keys = pedal.bodies[pose.body]
            let locals = CyclistPose.locals(pedal: keys, joints: skin.header.joints, phase: pose.phase)
            let places = CyclistPose.places(joints: skin.header.joints, locals: locals)
            for j in pose.joints {
                let place = places[Int(j[0])]
                for c in 0..<4 { for r in 0..<4 { XCTAssertEqual(place[c][r], j[1 + c * 4 + r], accuracy: 1e-6, "body \(pose.body) phase \(pose.phase) joint \(Int(j[0]))") } }
            }
            var skinned: [Int: [SIMD3<Double>]] = [:]
            for v in pose.vertices {
                let part = Int(v[0])
                if skinned[part] == nil { skinned[part] = skin.skinned(part, places: places) }
                let at = skinned[part]![Int(v[1])]
                for k in 0..<3 { XCTAssertEqual(at[k], v[2 + k], accuracy: 2e-6, "body \(pose.body) phase \(pose.phase) part \(part) vertex \(Int(v[1]))") }
            }
            let parts = CyclistPose.parts(scene.parts, phase: pose.phase, roll: pose.roll, head: places[keys.head.joint], point: keys.head.point)
            for k in 0..<3 {
                XCTAssertEqual(parts.helmet[k], pose.helmet[k], accuracy: 1e-6, "the helmet at phase \(pose.phase)")
                for p in 0..<2 { XCTAssertEqual(parts.pedals[p][k], pose.pedals[p][k], accuracy: 1e-9, "pedal \(p) at phase \(pose.phase)") }
            }
            XCTAssertEqual(parts.wheels.map { $0.turn }, pose.turns.wheels)
            XCTAssertEqual(parts.cranks.turn, pose.turns.cranks)
            XCTAssertEqual(parts.wheels.count, 2)
        }
    }

    func testTheDrivesPackedBikesAreRead() throws {
        let ref = try reference()
        XCTAssertEqual(ref.row, TrailBike.row)
        let bikes = TrailBike.bikes(packed: ref.packed)
        XCTAssertEqual(bikes.count, ref.packed.count / ref.row)
        XCTAssertGreaterThan(bikes.count, 0)
        for (i, b) in bikes.enumerated() {
            let o = i * ref.row
            XCTAssertEqual(Double(b.place), ref.packed[o])
            XCTAssertEqual(Double(b.rider), ref.packed[o + 1])
            XCTAssertEqual(b.position, SIMD3(ref.packed[o + 2], ref.packed[o + 3], ref.packed[o + 4]))
            XCTAssertEqual([b.heading, b.phase, b.roll], Array(ref.packed[(o + 5)...(o + 7)]))
            XCTAssertTrue((0..<8).contains(b.place))
        }
        XCTAssertEqual(Set(bikes.map(\.place)).count, bikes.count, "a bike each")
        XCTAssertEqual(CyclistPose.time(phase: -.pi / 2), 0.75, accuracy: 1e-15)
        XCTAssertEqual(CyclistPose.time(phase: 9 * .pi), 0.5, accuracy: 1e-12)
    }

    /// A rider the cab throws off (bikes.js `fallen`, run by the drive core on the rider's skeleton:
    /// core/trail-falls.mjs): the drive's packed fall read, the machine tipped and the helmet where
    /// the game's own bike has them, and the body posed from the fall's joints over the pedalling
    /// pose its pedals stopped at, every reference joint where the game's fallen body has it, through
    /// the fall from the throw to the walk back to the bike.
    func testAThrownRidersBikeIsDrawnAsTheGamesOwnFallenBike() throws {
        let ref = try reference(), scene = try scene()
        let falls = try XCTUnwrap(ref.falls, "no thrown rider in the reference: run node visionos/tools/export-reference.mjs")
        let pedal = try TrailPedalFile(contentsOf: Paths.scene.appendingPathComponent(scene.pedal))
        let skin = try SkinFile(contentsOf: Paths.scene.appendingPathComponent(scene.bodies[falls.body].skin))
        let joints = skin.header.joints
        let riding = CyclistPose.locals(pedal: pedal.bodies[falls.body], joints: joints, phase: falls.phase)
        XCTAssertGreaterThan(falls.samples.count, 3)
        var phases: Set<String> = []
        for s in falls.samples {
            phases.insert(s.phase)
            let byPlace = TrailFall.falls(packed: s.packed)
            XCTAssertEqual(Array(byPlace.keys), [falls.place], "tick \(s.tick): one fall, on its bike's place")
            let fall = try XCTUnwrap(byPlace[falls.place])
            XCTAssertEqual(fall.joints.count, joints.count)
            XCTAssertEqual(fall.tilt, s.tilt, accuracy: 1e-8, "tick \(s.tick): the machine's tip")
            for k in 0..<3 {
                XCTAssertEqual(fall.machine[k], s.machine[k], accuracy: 1e-8, "tick \(s.tick): the machine's place")
                XCTAssertEqual(fall.helmet[k], s.helmet[k], accuracy: 1e-6, "tick \(s.tick): the helmet's place")
            }
            for k in 0..<4 { XCTAssertEqual(fall.helmetTurn[k], s.helmetTurn[k], accuracy: 1e-6, "tick \(s.tick): the helmet's turn") }
            let posed = CyclistPose.fallen(riding, fall: fall)
            let places = CyclistPose.places(joints: joints, locals: posed)
            for j in s.joints {
                let place = places[Int(j[0])]
                for c in 0..<4 { for r in 0..<4 { XCTAssertEqual(place[c][r], j[1 + c * 4 + r], accuracy: 1e-5, "tick \(s.tick) (\(s.phase)) joint \(Int(j[0]))") } }
            }
            XCTAssertEqual(posed.map(\.scale), riding.map(\.scale), "the joints keep their own scale")
        }
        for phase in ["air", "lie", "up", "back"] { XCTAssertTrue(phases.contains(phase), "the reference's fall goes through \(phase)") }
        // (a list of two bikes with the one fall: it goes on the bike of its place, the other rides)
        let packed: [Double] = [0, 5, 1, 2, 3, 0.1, 0.2, 0.3, Double(falls.place), 6, 4, 5, 6, 0.4, 0.5, 0.6]
        let bikes = TrailBike.bikes(packed: packed, falls: falls.samples[0].packed)
        XCTAssertEqual(bikes.map(\.place), [0, falls.place])
        XCTAssertNil(bikes[0].fall)
        XCTAssertEqual(bikes[1].fall, TrailFall.falls(packed: falls.samples[0].packed)[falls.place])
        XCTAssertEqual(TrailBike.bikes(packed: packed, falls: []), TrailBike.bikes(packed: packed))
        // (a fall of another skeleton leaves the pose as it is; a cut-off row is not read)
        XCTAssertEqual(CyclistPose.fallen(Array(riding.prefix(3)), fall: try XCTUnwrap(bikes[1].fall)), Array(riding.prefix(3)))
        XCTAssertTrue(TrailFall.falls(packed: Array(falls.samples[0].packed.dropLast())).isEmpty)
    }

    /// The trail's two kite fliers' kites (view.js createKites; trail-life.spec-node.mjs holds the
    /// drive's swing and lines to the game's own): the scene's wings and line piece in their
    /// finishes, and a kite and a line piece posed where their basis and place put them.
    func testTheTrailsKitesAreTheGamesShapesAndArePosedByTheirBasis() throws {
        let scene = try XCTUnwrap(try scene().kites, "the scene has no trail kites: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(scene.file, "trail-kites.fcm")
        XCTAssertEqual(scene.pieces.kinds, ["kite-0", "kite-1", "line"])
        XCTAssertEqual(scene.pieces.part, 14)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let shapes = try ParkPropShapes(file: file, scene: scene.pieces)
        let materials = file.header.materials
        XCTAssertEqual(materials.map(\.name), ["trail-kite-cloth", "trail-kite-line"])
        XCTAssertEqual(materials[0].roughness ?? 0, 0.8, accuracy: 1e-6)
        XCTAssertEqual(materials[0].doubleSided, true)
        XCTAssertEqual(Double(materials[0].emissive?.max() ?? 0), 0, accuracy: 1e-9, "the trail's kites do not glow")
        XCTAssertEqual(materials[1].unlit, true)
        XCTAssertEqual(materials[1].alpha, "blend")
        XCTAssertEqual(Double(materials[1].base[3]), 0.7, accuracy: 1e-6)
        XCTAssertEqual(shapes.coloured, [true, false])
        let kite = shapes.shapes[0], line = shapes.shapes[2]
        XCTAssertEqual(kite.positions.count, 12)
        XCTAssertEqual(kite.indices.count, 12)
        // (a kite rolled a little about the view's z, and a piece of its line 3 m up from its foot)
        let roll: Double = 0.2
        let c: Double = cos(roll), s: Double = sin(roll)
        let place = SIMD3<Double>(-3894, 10.45, -1241)
        let foot = SIMD3<Double>(-3896.82, 5.05, -1235.18)
        var poses: [Double] = [0, 0, c, s, 0, -s, c, 0, 0, 0, 1, place.x, place.y, place.z]
        poses += [2, 0, 1, 0, 0, 0, 3, 0, 0, 0, 1, foot.x, foot.y, foot.z]
        let palette = ParkPropPalette(shapes: shapes)
        let corners = kite.positions.count + line.positions.count
        var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: corners)
        var uvs = [SIMD2<Float>](repeating: .zero, count: corners)
        var indices = [UInt32](repeating: 0, count: 1_000)
        let origin = place
        let drawn = poses.withUnsafeBufferPointer { p in
            vertices.withUnsafeMutableBufferPointer { v in uvs.withUnsafeMutableBufferPointer { u in indices.withUnsafeMutableBufferPointer { i in
                ParkPropMesh.pose(p, propSize: 14, origin: origin, shapes: shapes, palette: palette, vertices: v, uvs: u, indices: i)
            } } }
        }
        XCTAssertEqual(drawn.props, 2)
        XCTAssertEqual(drawn.vertices, corners)
        for v in 0..<kite.positions.count {
            let local = SIMD3<Double>(kite.positions[v])
            let x: Double = c * local.x - s * local.y
            let y: Double = s * local.x + c * local.y
            let want = place + SIMD3<Double>(x, y, local.z)
            let got = SIMD3<Double>(vertices[v].position) + origin
            XCTAssertLessThan(simd_length(got - want), 1e-3, "kite corner \(v)")
        }
        // (the line's piece runs from its foot 3 m up, its corners within its thickness of that run)
        for v in 0..<line.positions.count {
            let got = SIMD3<Double>(vertices[kite.positions.count + v].position) + origin
            let rise: Double = got.y - foot.y
            XCTAssertGreaterThan(rise, -1e-3)
            XCTAssertLessThan(rise, 3 + 1e-3)
            XCTAssertLessThan(simd_length(SIMD2<Double>(got.x - foot.x, got.z - foot.z)), 0.05, "line corner \(v)")
        }
    }

    /// By the Ferry Building the bikes drawn are the northbound Embarcadero's bike lane riders (ids from
    /// 100: marina-trail/lane.mjs createLaneRiders, which main.js hands the trail's view since the Dec 29
    /// game), never the Marina trail's 26, kilometres off, nor its kite fliers.
    func testTheDriveTakesTheRecordAndDrawsOnlyTheBikeLanesRidersAtTheFerryBuilding() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertTrue(core.trailBikes().isEmpty)
        XCTAssertTrue(core.trailKitePoses().isEmpty)
        let record = try String(contentsOf: Paths.scene.appendingPathComponent(try scene().core), encoding: .utf8)
        XCTAssertEqual(core.trailLife(record: record), 26)
        XCTAssertEqual(core.trailLife(record: record), 26, "a second record is not taken")
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: SIMD3(-0.37, 1.155, 0.855), plan: .cruise)
        XCTAssertTrue(loop.standing().trailBikes.isEmpty)
        for _ in 0..<30 {
            let out = loop.update(dt: 1.0 / 90, inputs: DriveLoop.Inputs())
            XCTAssertTrue(out.trailBikes.allSatisfy { $0.rider >= 100 }, "the trail is kilometres off: \(out.trailBikes.map(\.rider))")
            XCTAssertTrue(out.trailKites.isEmpty, "and its kite fliers too")
        }
    }
}
