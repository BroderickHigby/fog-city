import XCTest
import simd
@testable import FogCityDriveKit

/// The fare's rider looks about while seated, as the web game's does (waterfront/occupants/
/// seat-pose.mjs pose: the head turned about the cab's up by a sum of slow sines of the seconds
/// since they sat). The app draws each body the game seats skinned (`rider-<body>.skin`, SkinFile)
/// and turns its head joint by the scene's look (read from the game's own line). Here: the scene's
/// look and skins, and the game's first seated body drawn over a minute of the game's frames
/// (Fixtures/reference-rider-look.json, export-reference.mjs) as the skin and the look draw it;
/// visionos/tests/rider-look.spec-node.mjs holds every body to the game frame after frame.
final class RiderLookTests: XCTestCase {
    struct Reference: Decodable {
        struct Frame: Decodable {
            var t: Double
            var look: Double
            var head: [Double]
            var vertices: [[Double]]
        }
        var source: String
        var body: String
        var joint: String
        var picks: [[Int]]
        var frames: [Frame]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-rider-look.json")))
    }

    func rider() throws -> SceneManifest.Rider {
        try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).rider)
    }

    /// The same turn whichever sign the quaternion has.
    func gap(_ q: simd_quatd, _ xyzw: [Double]) -> Double {
        let mine = [q.imag.x, q.imag.y, q.imag.z, q.real]
        return [1.0, -1.0].map { sign in zip(mine, xyzw).map { abs(sign * $0 - $1) }.max() ?? 0 }.min() ?? 0
    }

    func testTheSceneCarriesTheGamesLookAbout() throws {
        let look = try XCTUnwrap(rider().look, "a scene exported with the rider's look")
        XCTAssertEqual(look.source, "waterfront/occupants/seat-pose.mjs pose")
        XCTAssertEqual(look.terms, [[0.28, 0.21, 0], [0.14, 0.57, 1.3]])
        XCTAssertEqual(look.offset, -0.18)
        // (seat-pose.mjs: look=.28*Math.sin(t*.21)+.14*Math.sin(t*.57+1.3)-.18)
        for t in stride(from: 0.0, to: 600, by: 7.3) {
            XCTAssertEqual(look.angle(at: t), 0.28 * sin(t * 0.21) + 0.14 * sin(t * 0.57 + 1.3) - 0.18, accuracy: 1e-12)
        }
    }

    func testEveryBodysSkinGoesWithItsNodeAndAtRestIsTheSeatedBody() throws {
        let rider = try rider()
        let look = try XCTUnwrap(rider.look)
        for body in rider.bodies {
            let name = try XCTUnwrap(body.skin, "\(body.file) has a skin")
            let skin = try SkinFile(contentsOf: Paths.scene.appendingPathComponent(name))
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(body.file))
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == rider.node })
            XCTAssertEqual(skin.header.format, "fog-city-skin")
            XCTAssertEqual(skin.header.node, rider.node)
            XCTAssertEqual(skin.header.parts.count, node.parts.count, body.file)
            XCTAssertEqual(skin.header.parts.map(\.vertexCount), node.parts.map(\.vertexCount), body.file)
            let head = try XCTUnwrap(skin.header.look)
            XCTAssertEqual(head.name, "Bip01_Head")
            XCTAssertEqual(skin.inverseBinds.count, skin.header.joints.count)
            XCTAssertEqual(skin.rests.count, skin.header.joints.count)
            // (its first seated frame: the head turned by the look at 0 s, as the posed node has it)
            let places = skin.places(turns: [head.joint: SkinFile.turn(head, angle: look.angle(at: 0))])
            for (i, part) in node.parts.enumerated() {
                let posed = file.positions(part)
                let skinned = skin.skinned(i, places: places)
                let worst = zip(posed, skinned).map { simd_length(SIMD3<Double>(Double($0.x), Double($0.y), Double($0.z)) - $1) }.max() ?? 0
                XCTAssertLessThan(worst, 3e-5, "\(body.file) part \(i)")
                XCTAssertEqual(skin.tangents(i) != nil, file.tangents(part) != nil, "\(body.file) part \(i): tangents where the node has them")
                let w = skin.weights(i)
                for v in stride(from: 0, to: part.vertexCount, by: 97) {
                    XCTAssertEqual(w[v * 4] + w[v * 4 + 1] + w[v * 4 + 2] + w[v * 4 + 3], 1, accuracy: 0.01)
                }
                XCTAssertTrue(skin.joints(i).allSatisfy { Int($0) < skin.header.joints.count })
            }
        }
    }

    func testTheFirstSeatedBodyLooksAboutAsTheGamesDoes() throws {
        let rider = try rider()
        let look = try XCTUnwrap(rider.look)
        let ref = try reference()
        XCTAssertEqual(ref.source, "waterfront/occupants/seat-pose.mjs pose")
        let body = try XCTUnwrap(rider.bodies.first { $0.source == ref.body })
        let skin = try SkinFile(contentsOf: Paths.scene.appendingPathComponent(try XCTUnwrap(body.skin)))
        let head = try XCTUnwrap(skin.header.look)
        XCTAssertEqual(head.name, ref.joint)
        XCTAssertEqual(ref.frames.count, 9)
        var face: [Double] = []
        for f in ref.frames {
            XCTAssertEqual(look.angle(at: f.t), f.look, accuracy: 1e-9, "\(f.t) s")
            let turn = SkinFile.turn(head, angle: look.angle(at: f.t))
            XCTAssertLessThan(gap(turn, f.head), 1e-6, "\(f.t) s: the head's turn")
            let places = skin.places(turns: [head.joint: turn])
            for (k, pick) in ref.picks.enumerated() {
                let at = skin.skinned(pick[0], places: places)[pick[1]]
                for c in 0..<3 { XCTAssertEqual(at[c], f.vertices[k][c], accuracy: 2e-6, "\(f.t) s, pick \(k)") }
                if k == 0 { face.append(at.x) }
                if k == 2 {
                    for c in 0..<3 { XCTAssertEqual(f.vertices[k][c], ref.frames[0].vertices[k][c], accuracy: 1e-9, "the body below the head stays put") }
                }
            }
        }
        XCTAssertGreaterThan((face.max() ?? 0) - (face.min() ?? 0), 0.05, "the face swings several centimetres as the rider looks about")
    }
}
