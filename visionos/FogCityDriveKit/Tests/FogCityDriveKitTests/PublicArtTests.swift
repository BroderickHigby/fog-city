import XCTest
import simd
@testable import FogCityDriveKit

/// The public art beside the course (waterfront/public-art: the Promenade Ribbon, Coralee at Pier ½,
/// Got Framed at Pier 7 and the works of the city's art loop within the drive's sight). The drive
/// core gives the cab what the game's art gives it to meet and picks each piece's model as the
/// game's art does (visionos/core/public-art.mjs; visionos/tests/public-art.spec-node.mjs holds
/// both to the game's own art, call for call). Here: the levels as the core gave them and as the
/// game's art chose them along the reference drive (Fixtures/reference-public-art.json), the same
/// levels under JavaScriptCore, the loop carrying them, and the scene's pieces where the game puts them.
final class PublicArtTests: XCTestCase {
    struct Reference: Decodable {
        struct Call: Decodable {
            var call: Int
            var eye: [Double]
            var levels: [Double]
            var game: [Int]
        }
        struct Place: Decodable {
            var id: String
            var matrix: [Double]
        }
        var source: String
        var ids: [String]
        var levels: [String]
        var cruise: Double
        var calls: [Call]
        var places: [Place]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-public-art.json")))
    }

    /// From the start: the ribbon in sight, the sculptures at Pier ½ and Pier 7 at their far models,
    /// Echoes and Corpus by the ferry plaza near, the loop's works up the Embarcadero and those along
    /// the park ride (Golden Gate Park's, from Tires to Totems to Seed of Self) out of sight.
    static let atTheStart: [ArtLevel] = [.near, .far, .far, .off, .off, .off, .off, .off, .off, .off, .off, .off, .near, .near]

    func testTheLevelsReadAsTheCoreGaveThemAndAsTheGamesArtChoseThem() throws {
        let ref = try reference()
        XCTAssertEqual(ref.source, "waterfront/public-art/index.js, waterfront/public-art/loop-gallery.js")
        XCTAssertEqual(ref.ids, ["promenade-ribbon", "coralee", "got-framed", "tires-to-totems", "the-jax", "smile", "kind", "naga", "seed-of-self",
                                 "launch-intention", "desert-shark", "pulse-portal", "echoes", "corpus"])
        XCTAssertEqual(ref.levels, ["off", "far", "near"])
        XCTAssertEqual([ArtLevel.off, .far, .near].map(\.rawValue), [0, 1, 2])
        XCTAssertEqual(ref.calls.first?.call, 1)
        var seen = Set<String>()
        for call in ref.calls {
            let levels = ArtLevel.levels(packed: call.levels)
            XCTAssertEqual(levels.count, ref.ids.count, "call \(call.call): a level for every piece")
            XCTAssertEqual(levels.map(\.rawValue), call.game, "call \(call.call): the game's art's choice")
            for (id, level) in zip(ref.ids, levels) { seen.insert("\(id) \(level)") }
        }
        XCTAssertEqual(ArtLevel.levels(packed: ref.calls[0].levels), Self.atTheStart)
        // (along the Embarcadero the cab passes Coralee and Got Framed close enough for their near
        // models, and leaves Corpus and Echoes behind)
        for want in ["coralee near", "got-framed near", "corpus off", "echoes off", "promenade-ribbon near"] {
            XCTAssertTrue(seen.contains(want), want)
        }
        // (anything that is not a level the core gives hides the piece)
        XCTAssertEqual(ArtLevel.levels(packed: [2, 1, 0, 7, -1, .nan, 1.5]), [.near, .far, .off, .off, .off, .off, .off])
    }

    /// The game's choices under JavaScriptCore give the levels Node gave, call for call.
    func testTheArtsLevelsReplayInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertEqual(core.publicArtLevels(), Self.atTheStart, "chosen at the start, before the first tick")
        var calls = 0
        var firstDifferent: Int?
        for want in ref.calls {
            while calls < want.call {
                core.step(.assist(cruise: ref.cruise, gas: 0, brake: 0, lane: 0))
                calls += 1
                if calls % 60 == 0 { _ = core.takeEvents() }
            }
            let got = core.publicArtLevels().map { Double($0.rawValue) }
            if got != want.levels, firstDifferent == nil { firstDifferent = want.call }
        }
        print("JSC public art replay: \(ref.calls.count) calls checked to call \(calls); first call that differs \(firstDifferent.map { "\($0)" } ?? "none")")
        XCTAssertNil(firstDifferent, "the same levels as Node's")
        // (a new drive keeps the art's levels where the cab left them until its first call)
        let before = core.publicArtLevels()
        core.reset()
        XCTAssertEqual(core.publicArtLevels().count, before.count)
    }

    /// The loop hands the app the art's levels every frame, read again after each tick.
    func testTheLoopCarriesTheArtsLevels() throws {
        let display = 1.0 / 90, eye = SIMD3<Double>(-0.37, 1.155, 0.855)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: eye, plan: .cruise)
        XCTAssertEqual(loop.standing().publicArt, Self.atTheStart, "drawn before the game's first tick")
        for _ in 0..<Int(2 / display) {
            let out = loop.update(dt: display, inputs: DriveLoop.Inputs())
            XCTAssertEqual(out.publicArt.count, Self.atTheStart.count)
            XCTAssertEqual(out.publicArt.first, .near, "the ribbon in sight by the Ferry Building")
        }
    }

    /// The scene's pieces: the game's own shapes, each listed model a node of the file, each piece
    /// placed as the game places its group (three's matrix of its place and turn about +y).
    func testTheScenesArtIsTheGamesShapesInTheGamesPlaces() throws {
        let ref = try reference()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.publicArt, "the scene has no public art: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(scene.file, "public-art.fcm")
        XCTAssertNotNil(manifest.files[scene.file])
        XCTAssertEqual(scene.items.map(\.id), ref.ids, "the pieces in the order the drive gives their levels")
        XCTAssertEqual(scene.items[0].near, ["ribbon-paving", "ribbon-glass"])
        XCTAssertEqual(scene.items[0].far, [])
        XCTAssertEqual(scene.items[1].near, ["coralee-body", "coralee-scales"])
        XCTAssertEqual(scene.items[1].far, ["coralee-far"])
        XCTAssertEqual(scene.items[2].near, ["frame-gold", "frame-light"])
        XCTAssertEqual(scene.items[2].far, ["frame-far", "frame-far-light"])
        XCTAssertEqual(scene.items[3].nodes(at: .near), ["tires-to-totems-near"])
        XCTAssertEqual(scene.items[3].nodes(at: .far), ["tires-to-totems-far"])
        XCTAssertEqual(scene.items[3].nodes(at: .off), [])
        XCTAssertEqual(scene.meshes["coralee-body"]?.triangles, 8883)
        XCTAssertEqual(scene.meshes["ribbon-paving"]?.triangles, 3456)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let nodes = Dictionary(uniqueKeysWithValues: file.header.nodes.map { ($0.name, $0) })
        XCTAssertEqual(Set(nodes.keys), Set(scene.meshes.keys))
        XCTAssertEqual(Set(scene.items.flatMap { $0.near + $0.far }), Set(scene.meshes.keys), "every node a model of one piece")
        for (name, listed) in scene.meshes {
            let node = try XCTUnwrap(nodes[name])
            XCTAssertEqual(node.parent, -1, name)
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, listed.triangles, name)
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.vertexCount }, listed.vertices, name)
        }
        for (item, place) in zip(scene.items, ref.places) {
            XCTAssertEqual(item.id, place.id)
            let m = item.matrix()
            for c in 0..<4 {
                for r in 0..<4 {
                    let b = place.matrix[c * 4 + r]
                    XCTAssertEqual(Double(m[c][r]), b, accuracy: max(1e-5, abs(b) * 1e-6), "\(item.id), column \(c) row \(r)")
                }
            }
        }
        // (Coralee faces the Embarcadero: her model's -z, its front, points along her compass heading of 234 degrees)
        let front = scene.items[1].matrix() * SIMD4<Float>(0, 0, -1, 0)
        let heading = 234 * Double.pi / 180
        XCTAssertEqual(Double(front.x), sin(heading), accuracy: 1e-5)
        XCTAssertEqual(Double(front.z), -cos(heading), accuracy: 1e-5)
    }
}
