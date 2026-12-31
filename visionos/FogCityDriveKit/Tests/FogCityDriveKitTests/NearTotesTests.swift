import XCTest
import simd
@testable import FogCityDriveKit

/// The canvas totes the web game hangs from shoppers' hands (waterfront/promenade/market-bags.js,
/// which view.js calls for each near body whose person carries one, after the head's glance): the
/// middle of the straps at the fingers of the hand on the person's side, the bag turned with the
/// body and canted out from the thigh, its size and colour by the id. The drive core says who
/// carries one (nearTotes); NearPoser hangs the bag from the hand it poses (NearTote). Here: the bag
/// hangs where the game's own market-bags.js hung it on the game's own body along the reference
/// cruise (Fixtures/reference-near-bodies.json `totes`, export-reference.mjs); the hanging follows
/// market-bags.js's sums; the carriers are read as the core packs them; the scene's totes are the
/// game's sewn bag in its five colours. visionos/tests/near-totes.spec-node.mjs holds the same
/// (tools/near-pose.mjs nearTote) to the game's bags along a whole drive.
final class NearTotesTests: XCTestCase {
    struct Reference: Decodable {
        struct Totes: Decodable {
            struct Sample: Decodable {
                var tick: Int
                var row: [Double]
                /// The game's bag (three.js's instance matrix, float32, column-major).
                var matrix: [Double]
                var colour: [Double]
                /// The grip bone in the world.
                var hand: [Double]
            }
            var colours: [String]
            var samples: [Sample]
        }
        var totes: Totes?
    }

    func totes() throws -> Reference.Totes {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-near-bodies.json")))
        return try XCTUnwrap(ref.totes, "no totes in the near bodies' reference: run node visionos/tools/export-reference.mjs")
    }

    func scene() throws -> SceneManifest.NearBodies {
        try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
    }

    func testATotesBagHangsWhereTheGamesOwnMarketBagsHungItOnTheGamesOwnBody() throws {
        let totes = try totes(), scene = try scene()
        XCTAssertEqual(totes.colours, NearTote.colours)
        let file = try NearClipFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let skins = try scene.bodies.map { try SkinFile(contentsOf: Paths.scene.appendingPathComponent($0.skin)) }
        let poser = NearPoser(file: file, skins: skins, clearance: scene.feet.clearance, most: scene.feet.most)
        XCTAssertGreaterThan(totes.samples.count, 6)
        var worst = (hand: 0.0, turn: 0.0, place: 0.0, colour: 0.0)
        var sides: Set<Int> = []
        for s in totes.samples {
            let id = Int(s.row[0])
            let near = try XCTUnwrap(NearBody.bodies(packed: s.row, falls: [:], totes: [id]).first)
            XCTAssertTrue(near.tote, "tick \(s.tick): \(id) carries one")
            let pose = try XCTUnwrap(poser.posed(near)?.pose)
            let tote = try XCTUnwrap(pose.tote, "tick \(s.tick): \(id)'s body has the hand the game hangs the bag from")
            worst.hand = max(worst.hand, simd_length(tote.position - SIMD3(s.hand[0], s.hand[1], s.hand[2])))
            let m = tote.matrix
            for c in 0..<3 {
                let column = SIMD3(m[c].x, m[c].y, m[c].z), wanted = SIMD3(s.matrix[c * 4], s.matrix[c * 4 + 1], s.matrix[c * 4 + 2])
                worst.turn = max(worst.turn, simd_length(column - wanted))
            }
            worst.place = max(worst.place, abs(m[3].x - s.matrix[12]), abs(m[3].y - s.matrix[13]), abs(m[3].z - s.matrix[14]))
            worst.colour = max(worst.colour, simd_length(NearTote.linear(tote.colour) - SIMD3(s.colour[0], s.colour[1], s.colour[2])))
            XCTAssertEqual(tote.colour, id % 5)
            sides.insert(id % 2)
            // (and without the tote, none)
            var bare = near
            bare.tote = false
            XCTAssertNil(poser.posed(bare)?.pose.tote)
        }
        XCTAssertLessThan(worst.hand, 1e-6, "the grip bone where the game's is")
        // (three.js keeps its instance matrices in float32: its turns to a few parts in ten million, its places to a fraction of a millimetre)
        XCTAssertLessThan(worst.turn, 1e-6, "the bag turned and sized as the game's")
        XCTAssertLessThan(worst.place, 1e-3, "the bag where the game's hangs")
        XCTAssertLessThan(worst.colour, 1e-6, "the bag's colour")
        XCTAssertEqual(sides, [0, 1], "bags in both hands")
    }

    func testATotesHangsFromTheHandOnThePersonsSideTurnedWithTheBodyAndCantedOutAsMarketBagsHangsIt() throws {
        // (a body facing yaw 0.7 standing at (10, 2, -4): its left hand's grip 0.2 m to its left, its right's 0.2 m to its right)
        let yaw = 0.7, at = SIMD3(10.0, 2.0, -4.0)
        let right = SIMD3(cos(yaw), 0, sin(yaw)) // (the body's right in the world: market-bags.js's `across` is measured along it)
        let grips = NearTote.grips(names: ["Bip01", "Bip01_L_Finger2", "Bip01_L_Finger21", "Bip01_R_Finger2"])
        XCTAssertEqual(grips.left, 2, "the finger's tip bone where there is one")
        XCTAssertEqual(grips.right, 3, "else the finger")
        let hand: (Int) -> SIMD3<Double> = { j in j == 2 ? at - right * 0.2 + SIMD3(0, 0.75, 0) : at + right * 0.2 + SIMD3(0, 0.75, 0) }
        let left = try XCTUnwrap(NearTote.hung(id: 3, rootAt: at, yaw: yaw, grips: grips, hand: hand))
        XCTAssertEqual(left.position, hand(2), "an odd id: the left hand")
        XCTAssertEqual(left.cant, -NearTote.cantAngle, "canted out to the left")
        XCTAssertEqual(left.turn, -yaw)
        XCTAssertEqual(left.scale, 0.93 + 3 * 0.025, accuracy: 1e-12)
        XCTAssertEqual(left.colour, 3)
        let other = try XCTUnwrap(NearTote.hung(id: 8, rootAt: at, yaw: yaw, grips: grips, hand: hand))
        XCTAssertEqual(other.position, hand(3), "an even id: the right hand")
        XCTAssertEqual(other.cant, NearTote.cantAngle)
        XCTAssertEqual(other.colour, 3)
        XCTAssertEqual(other.scale, left.scale)
        XCTAssertNil(NearTote.hung(id: 4, rootAt: at, yaw: yaw, grips: (left: 2, right: nil), hand: hand), "no grip on that side: no bag")
        // (the matrix: the bag's place, its up canted out from the body's up toward the hand's side, its long seam the way the body faces)
        let m = left.matrix
        XCTAssertEqual(SIMD3(m[3].x, m[3].y, m[3].z), hand(2))
        let up = SIMD3(m[1].x, m[1].y, m[1].z) / left.scale, seam = SIMD3(m[2].x, m[2].y, m[2].z) / left.scale
        XCTAssertEqual(up.y, cos(NearTote.cantAngle), accuracy: 1e-12)
        XCTAssertEqual(simd_dot(up, right), sin(NearTote.cantAngle), accuracy: 1e-12, "the bag's top leans in over the hand, its bottom out from the thigh")
        XCTAssertEqual(simd_length(simd_cross(seam, SIMD3(sin(yaw), 0, -cos(yaw)))), 0, accuracy: 1e-12, "the long seam fore and aft")
        let f = left.transform
        XCTAssertEqual(Double(f[3].x), m[3].x, accuracy: 1e-5)
        // (two ticks' bags: halfway, the place and the turn halfway, the shorter way round)
        var a = left, b = left
        a.turn = 3.1; b.turn = -3.1; b.position += SIMD3(0.2, 0, 0)
        let mid = NearTote.between(a, b, 0.5)
        XCTAssertEqual(mid.position.x, a.position.x + 0.1, accuracy: 1e-12)
        XCTAssertEqual(abs(mid.turn), Double.pi, accuracy: 1e-9)
    }

    func testTheCarriersAreReadAsTheCorePacksThemAndGoOnTheirBodies() {
        XCTAssertEqual(NearTote.carriers(packed: [3, 761001, .nan, 12]), [3, 761001, 12])
        var rows: [Double] = [3, 0, 1, 2, 3, 0.5, 2, 0, 1, 0, 0.25, 1]
        rows += [5, 1, 4, 5, 6, -0.5, 5, 0.1, 0]
        let bodies = NearBody.bodies(packed: rows, falls: [:], totes: [5])
        XCTAssertEqual(bodies.map(\.id), [3, 5])
        XCTAssertEqual(bodies.map(\.tote), [false, true])
        XCTAssertEqual(NearBody.bodies(packed: rows, falls: [:], totes: []).map(\.tote), [false, false])
        XCTAssertEqual(NearTote.linear(0), NearTote.linear(5), "the colours by the id, round and round")
        XCTAssertEqual(NearTote.linear(1).y, pow((0xa6 / 255.0 + 0.055) / 1.055, 2.4), accuracy: 1e-9, "three.js's sRGB to linear")
    }

    func testTheScenesTotesAreTheGamesSewnBagInItsFiveColours() throws {
        let totes = try XCTUnwrap(try scene().totes, "the scene's totes (export-scene.mjs exportTotes)")
        XCTAssertEqual(totes.colours, NearTote.colours)
        XCTAssertEqual(totes.nodes, (0..<5).map { "tote:\($0)" })
        XCTAssertEqual(totes.cant, NearTote.cantAngle)
        for (k, scale) in totes.scales.enumerated() { XCTAssertEqual(scale, 0.93 + Double(k) * 0.025, accuracy: 1e-6) }
        XCTAssertGreaterThan(totes.gripped, 0, "bodies with a grip in each hand")
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(totes.file))
        for name in totes.nodes {
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == name }, name)
            let triangles = node.parts.reduce(0) { $0 + $1.indexCount / 3 }
            XCTAssertEqual(triangles, totes.triangles, "\(name): the whole bag")
            for part in node.parts {
                let material = file.header.materials[part.material]
                XCTAssertEqual(material.doubleSided, true, "\(name): two-sided as the game's")
                XCTAssertEqual(Double(material.roughness ?? 1), 0.98, accuracy: 1e-6)
            }
        }
    }
}
