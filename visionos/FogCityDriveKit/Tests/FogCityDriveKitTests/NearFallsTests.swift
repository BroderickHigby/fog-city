import XCTest
import simd
@testable import FogCityDriveKit

/// A person near the cab knocked over, as the web game draws them: their skinned body follows the
/// tumble's fourteen joints after its clips (promenade/tumble-body.js over skateboard/body.js, as
/// view.js and run-club.js pose it), in the air over the bonnet, on the ground and getting up. The
/// drive core runs the game's tumble and hands each fall over (nearFalls: NearFall); NearPoser poses
/// the bones from it (TumblePose). Here: the poser leaves the bones and the skinned body where the
/// game's own tumble-body.js left the game's own body at each phase of a fall
/// (Fixtures/reference-near-bodies.json `falls`, export-reference.mjs); the falls are read as the
/// core packs them. visionos/tests/near-falls.spec-node.mjs holds the same pose (tools/near-pose.mjs
/// nearTumble) to the game's bodies on every bone through whole falls.
final class NearFallsTests: XCTestCase {
    struct Reference: Decodable {
        struct Falls: Decodable {
            struct Sample: Decodable {
                var tick: Int
                var phase: String
                var row: [Double]
                var fall: [Double]
                /// Each of `bones`' place in the world (16 numbers, column-major) as the game's pose left it.
                var places: [Double]
                var picks: [[Double]]
            }
            var head: [String]
            var joints: Int
            var bones: [String]
            var samples: [Sample]
        }
        var falls: Falls?
    }

    func falls() throws -> Reference.Falls {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-near-bodies.json")))
        return try XCTUnwrap(ref.falls, "no falls in the near bodies' reference: run node visionos/tools/export-reference.mjs")
    }

    func scene() throws -> SceneManifest.NearBodies {
        try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
    }

    func testAKnockedOverBodyFollowsTheTumbleAsTheGamesOwnBodyDoes() throws {
        let falls = try falls(), scene = try scene()
        XCTAssertEqual(falls.head, ["id", "looks", "lookX", "lookY", "lookZ", "shod", "shoesX", "shoesY", "shoesZ"])
        XCTAssertEqual(falls.head.count, NearFall.head)
        XCTAssertEqual(falls.joints, NearFall.joints)
        let file = try NearClipFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let skins = try scene.bodies.map { try SkinFile(contentsOf: Paths.scene.appendingPathComponent($0.skin)) }
        let poser = NearPoser(file: file, skins: skins, clearance: scene.feet.clearance, most: scene.feet.most)
        XCTAssertGreaterThan(falls.samples.count, 4)
        var worst = (place: 0.0, turn: 0.0, vertex: 0.0)
        var phases: Set<String> = [], moved = 0.0
        for s in falls.samples {
            phases.insert(s.phase)
            let byId = NearFall.falls(packed: s.fall)
            XCTAssertEqual(byId.count, 1, "tick \(s.tick): one fall")
            let near = try XCTUnwrap(NearBody.bodies(packed: s.row, falls: byId).first)
            let fall = try XCTUnwrap(near.fall, "tick \(s.tick): the fall goes on its body")
            XCTAssertEqual(fall.points.count, NearFall.joints)
            XCTAssertEqual(near.glance, 0, "tick \(s.tick): a body in a tumble turns no head to the cab")
            let body = file.header.bodies[near.body]
            let (posed, places) = try XCTUnwrap(poser.posed(near))
            for (k, name) in falls.bones.enumerated() {
                let j = try XCTUnwrap(body.skeleton.firstIndex { file.header.bones[$0] == name }, name)
                let m = posed.root * places[j], want = Array(s.places[(k * 16)..<(k * 16 + 16)])
                for c in 0..<3 {
                    let column = SIMD3(m[c].x, m[c].y, m[c].z), wanted = SIMD3(want[c * 4], want[c * 4 + 1], want[c * 4 + 2])
                    worst.turn = max(worst.turn, simd_length(column - wanted))
                }
                worst.place = max(worst.place, abs(m[3].x - want[12]), abs(m[3].y - want[13]), abs(m[3].z - want[14]))
            }
            // (the skinned vertices in the world)
            let skin = skins[near.body], root = posed.root
            for pick in s.picks {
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
            // (the hips where the tumble puts them: midway between its two hip joints)
            let thighL = try XCTUnwrap(body.skeleton.firstIndex { file.header.bones[$0] == "Bip01_L_Thigh" })
            let thighR = try XCTUnwrap(body.skeleton.firstIndex { file.header.bones[$0] == "Bip01_R_Thigh" })
            let l = root * places[thighL], r = root * places[thighR]
            let hips = (SIMD3(l[3].x, l[3].y, l[3].z) + SIMD3(r[3].x, r[3].y, r[3].z)) * 0.5
            let wanted = (fall.points[TumblePose.hipL] + fall.points[TumblePose.hipR]) * 0.5
            XCTAssertLessThan(simd_length(hips - wanted), 1e-6, "tick \(s.tick): the hips at the tumble's")
            // (without the fall the body stands in its clips: the tumble is what lays it down)
            var standing = near
            standing.fall = nil
            let (still, stillPlaces) = try XCTUnwrap(poser.posed(standing))
            let head = try XCTUnwrap(body.skeleton.firstIndex { file.header.bones[$0] == "Bip01_Head" })
            let a = root * places[head], b = still.root * stillPlaces[head]
            moved = max(moved, simd_length(SIMD3(a[3].x - b[3].x, a[3].y - b[3].y, a[3].z - b[3].z)))
        }
        XCTAssertLessThan(worst.place, 1e-6, "the bones' places")
        XCTAssertLessThan(worst.turn, 1e-6, "the bones' turns")
        XCTAssertLessThan(worst.vertex, 1e-5, "the skinned vertices")
        XCTAssertGreaterThan(moved, 0.5, "the tumble lays the head down, far from where the clips stand it")
        for phase in ["air", "lie", "up"] { XCTAssertTrue(phases.contains(phase), "the reference's fall goes through \(phase)") }
    }

    func testTheFallsAreReadAsTheCorePacksThem() {
        var one: [Double] = [761004, 1, 0.1, -0.2, 0.97, 1, 0, 0, -1]
        for j in 0..<NearFall.joints { one += [Double(j), Double(j) * 0.5, -Double(j)] }
        var two: [Double] = [5, 0, 0, 0, 0, 0, 0, 0, 0]
        for j in 0..<NearFall.joints { two += [1, 2, Double(j)] }
        XCTAssertEqual(one.count, NearFall.width)
        let falls = NearFall.falls(packed: one + two)
        XCTAssertEqual(Set(falls.keys), [761004, 5])
        XCTAssertEqual(falls[761004]?.look, SIMD3(0.1, -0.2, 0.97))
        XCTAssertEqual(falls[761004]?.shoes, SIMD3(0, 0, -1))
        XCTAssertEqual(falls[761004]?.points[3], SIMD3(3, 1.5, -3))
        XCTAssertNil(falls[5]?.look)
        XCTAssertNil(falls[5]?.shoes)
        // (a cut-off last fall is not read; one with a number not finite is left out)
        XCTAssertEqual(Set(NearFall.falls(packed: one + Array(two.dropLast())).keys), [761004])
        var broken = one
        broken[12] = .nan
        XCTAssertTrue(NearFall.falls(packed: broken).isEmpty)
        // (a fall goes on the body of its id; the others stand in their clips)
        let rows: [Double] = [5, 0, 1, 2, 3, 0.4, 2, 0, 1, 0, 0.5, 1, 9, 1, 4, 5, 6, 0.2, 5, 0, 0]
        let bodies = NearBody.bodies(packed: rows, falls: falls)
        XCTAssertEqual(bodies.map(\.id), [5, 9])
        XCTAssertEqual(bodies[0].fall, falls[5])
        XCTAssertNil(bodies[1].fall)
        XCTAssertEqual(NearBody.bodies(packed: rows, falls: [:]), NearBody.bodies(packed: rows))
    }

    func testTheTumbleFindsTheBonesItTurnsAndLeavesABodyWithoutThem() {
        let names = ["Bip01_Pelvis", "Bip01_Spine", "Bip01_Spine1", "Bip01_Neck", "Bip01_Head", "Bip01_L_UpperArm", "Bip01_L_Forearm", "Bip01_L_Hand",
                     "Bip01_R_UpperArm", "Bip01_R_Forearm", "Bip01_R_Hand", "Bip01_L_Thigh", "Bip01_L_Calf", "Bip01_L_Foot", "Bip01_L_Toe0",
                     "Bip01_R_Thigh", "Bip01_R_Calf", "Bip01_R_Foot", "Bip01_R_Toe0"]
        let bones = TumblePose.bones(names: names)
        XCTAssertEqual(bones?.spine, 2, "the upper spine, as body.js takes it")
        XCTAssertEqual(bones?.feet.map { $0.foot }, [13, 17])
        XCTAssertEqual(bones?.limbs.map { $0.fromJoint }, [true, false, true, false, true, false, true, false])
        XCTAssertEqual(TumblePose.bones(names: names.filter { $0 != "Bip01_Spine1" })?.spine, 1, "else the spine")
        XCTAssertNil(TumblePose.bones(names: names.filter { $0 != "Bip01_R_Toe0" }), "a body without a bone the pose turns is not posed so")
        // (three.js's turn from one way to another, and from the opposite way)
        let q = TumblePose.fromUnitVectors(SIMD3(1, 0, 0), SIMD3(0, 1, 0))
        let turned = TumblePose.rotate(SIMD3(1, 0, 0), q)
        XCTAssertLessThan(simd_length(turned - SIMD3(0, 1, 0)), 1e-12)
        let back = TumblePose.fromUnitVectors(SIMD3(0, 0, 1), SIMD3(0, 0, -1))
        XCTAssertLessThan(simd_length(TumblePose.rotate(SIMD3(0, 0, 1), back) - SIMD3(0, 0, -1)), 1e-12)
        // (Matrix4.decompose's turn of a turned and scaled matrix)
        let turn = BonePose(position: SIMD3(1, 2, 3), turn: TumblePose.fromAxisAngle(SIMD3(0, 1, 0), 0.7), scale: SIMD3(2, 2, 2))
        XCTAssertLessThan(NearBodiesTests.angle(TumblePose.worldTurn(turn.matrix), [0, sin(0.35), 0, cos(0.35)]), 1e-12)
    }
}
