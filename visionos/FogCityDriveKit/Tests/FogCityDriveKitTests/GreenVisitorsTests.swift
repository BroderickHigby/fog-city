import XCTest
import simd
@testable import FogCityDriveKit

/// The visitors on Marina Green as the web game poses them (waterfront/marina-trail/green-poses.js,
/// which green-visitors.js lays over each visitor's idle and walk clips): push-ups rolled about the
/// toes with the palms planted, dances, a laugh with a hand to the mouth, hugs and kisses leaning in.
/// The drive core hands over who does what (nearGreen: GreenMove); NearPoser lays it over the clips
/// (GreenPose) and hangs the skeleton under the actor's pivot. Here: the bones are where the game's
/// own pose put them on the game's own bodies through a visit (Fixtures/reference-green-visitors.json,
/// export-reference.mjs exportGreenReference, beside the game's module run in Node); the pivot goes
/// into the top joint the app skins with; the moves are read as the core packs them.
/// visionos/tests/green-visitors.spec-node.mjs holds the same (tools/near-pose.mjs nearGreen) to the
/// game's module tick for tick, with its visits, circles and clips.
final class GreenVisitorsTests: XCTestCase {
    struct Reference: Decodable {
        struct Sample: Decodable {
            var tick: Int
            var row: [Double]
            var move: [Double]
            /// Where `joints` are in the world on the game's body (nil for a bone the body has not).
            var joints: [[Double]?]
        }
        var activities: [String]
        var move: [String]
        var joints: [String]
        var samples: [Sample]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-green-visitors.json")))
    }

    func poser() throws -> (NearPoser, NearClipFile) {
        let scene = try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
        let file = try NearClipFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let skins = try scene.bodies.map { try SkinFile(contentsOf: Paths.scene.appendingPathComponent($0.skin)) }
        return (NearPoser(file: file, skins: skins, clearance: scene.feet.clearance, most: scene.feet.most), file)
    }

    func testEachVisitorsBonesAreWhereTheGamesOwnPosePutsThem() throws {
        let ref = try reference()
        XCTAssertEqual(ref.activities, GreenMove.activities)
        XCTAssertEqual(ref.move.count, GreenMove.width)
        let (poser, file) = try poser()
        XCTAssertGreaterThan(ref.samples.count, 40)
        var worst = 0.0, moved = 0.0, skinned = 0.0, compared = 0
        var kinds: Set<String> = []
        for s in ref.samples {
            let moves = GreenMove.moves(packed: s.move)
            XCTAssertEqual(moves.count, 1, "tick \(s.tick): one move")
            let near = try XCTUnwrap(NearBody.bodies(packed: s.row, falls: [:], totes: [], gestures: [:], greens: moves).first)
            let move = try XCTUnwrap(near.green, "tick \(s.tick): the move goes on its body")
            kinds.insert(GreenMove.activities[move.activity])
            let body = file.header.bodies[near.body]
            let (posed, places) = try XCTUnwrap(poser.posed(near))
            // (the page's visitors have no HumanFeet: the core stands them on their own ground)
            XCTAssertEqual(posed.lift, 0, "tick \(s.tick)")
            var bare = near
            bare.green = nil
            let (still, stillPlaces) = try XCTUnwrap(poser.posed(bare))
            for (k, name) in ref.joints.enumerated() {
                guard let want = s.joints[k] else { continue }
                let j = try XCTUnwrap(body.skeleton.firstIndex { file.header.bones[$0] == "Bip01_" + name }, name)
                let m = posed.root * places[j], at = SIMD3(m[3].x, m[3].y, m[3].z)
                worst = max(worst, simd_length(at - SIMD3(want[0], want[1], want[2])))
                let n = still.root * stillPlaces[j]
                moved = max(moved, simd_length(at - SIMD3(n[3].x, n[3].y, n[3].z)))
                compared += 1
            }
            // (the skeleton the app skins: the top joint in the model's frame with the pivot in it, each other in its parent's)
            var world = [simd_double4x4](repeating: matrix_identity_double4x4, count: posed.joints.count)
            for j in posed.joints.indices {
                world[j] = (body.parents[j] < 0 ? matrix_identity_double4x4 : world[body.parents[j]]) * posed.joints[j].matrix
                let a = world[j][3], b = places[j][3]
                skinned = max(skinned, simd_length(SIMD3(a.x - b.x, a.y - b.y, a.z - b.z)))
            }
        }
        // (three.js's sums in another order and its float32 keys read the same: within a hundredth of a millimetre)
        XCTAssertLessThan(worst, 1e-5, "the bones where the game's pose puts them")
        // (a joint is a place, a turn and a scale: the top one's matrix, the pivot's and chain's scales through its turns, has a
        // shear it cannot hold, some 7e-8 m at the hands on CI's Mac; float skinning is coarser than that)
        XCTAssertLessThan(skinned, 1e-6, "the joints the app skins with carry the pivot")
        XCTAssertGreaterThan(moved, 0.3, "the pose moves the body well away from the clips' (a push-up lays it down)")
        XCTAssertGreaterThan(compared, ref.samples.count * 5)
        XCTAssertTrue(kinds.isSuperset(of: ["dance", "pushup", "laugh", "hug", "kiss"]), "every activity: \(kinds)")
    }

    func testThePoseLeavesOneWalkingOrStandingAsTheClipsHaveThem() throws {
        let ref = try reference()
        let (poser, file) = try poser()
        let s = try XCTUnwrap(ref.samples.first { GreenMove.activities[Int($0.move[1])] == "pushup" })
        var near = try XCTUnwrap(NearBody.bodies(packed: s.row, falls: [:], totes: [], gestures: [:], greens: GreenMove.moves(packed: s.move)).first)
        let body = file.header.bodies[near.body]
        let actor = try XCTUnwrap(poser.greenActor(body: near.body))
        // (createGreenActor's numbers: a grown-up's head, both arms and feet, lips, a torso and both palms planted ahead of the toes)
        XCTAssertTrue(actor.limbs && actor.hasMouth && actor.torso != nil)
        XCTAssertGreaterThan(actor.headHeight, 1.4)
        XCTAssertLessThan(actor.headHeight, 1.8)
        XCTAssertEqual(abs(actor.leftSign), 1)
        for side in ["L", "R"] {
            let palm = try XCTUnwrap(actor.planted[side])
            XCTAssertGreaterThan(palm.arm, 0.4)
            XCTAssertLessThan(palm.z, -0.5, "\(side): the palm planted ahead of the toes")
        }
        let plain = try XCTUnwrap(poser.posed(NearBody(id: near.id, body: near.body, position: near.position, yaw: near.yaw, floor: near.floor, glance: 0, plays: near.plays)))
        for activity in [0, 1] {
            near.green?.activity = activity
            XCTAssertEqual(try XCTUnwrap(poser.posed(near)).pose.joints, plain.pose.joints, "\(GreenMove.activities[activity]): the clips alone")
        }
        near.green?.activity = 3
        near.green?.intensity = 0
        XCTAssertEqual(try XCTUnwrap(poser.posed(near)).pose.joints, plain.pose.joints, "no intensity: the clips alone")
        // (all the way down: the body laid out, its head near the lawn ahead of the toes)
        near.green?.intensity = 1
        near.green?.phase = 0.25
        let (down, places) = try XCTUnwrap(poser.posed(near))
        let head = try XCTUnwrap(body.skeleton.firstIndex { file.header.bones[$0] == "Bip01_Head" })
        let at = down.root * places[head]
        XCTAssertLessThan(at[3].y - near.position.y, 0.6, "the head down near the lawn in a push-up")
    }

    func testTheMovesAreReadAsTheCorePacksThem() {
        let packed: [Double] = [761200, 6, 0.25, 0.8, 1, -0.031, 761203, 3, 0.5, 1, 0, 0, 761204, 9, 0, 1, 0, 0, 761205, 2]
        let moves = GreenMove.moves(packed: packed)
        XCTAssertEqual(moves.count, 2, "an unknown activity and an unfinished last move are left out")
        XCTAssertEqual(moves[761200], GreenMove(id: 761200, activity: 6, phase: 0.25, intensity: 0.8, role: 1, partnerHeightDelta: -0.031))
        XCTAssertEqual(moves[761203].map { GreenMove.activities[$0.activity] }, "pushup")
        let bodies = NearBody.bodies(packed: [761203, 13, 1, 2, 3, 0.5, -998, 0, 1, 0, 0.2, 1], falls: [:], totes: [], gestures: [:], greens: moves)
        XCTAssertEqual(bodies.first?.green?.activity, 3)
        XCTAssertNil(NearBody.bodies(packed: [761201, 13, 1, 2, 3, 0.5, -998, 0, 0], falls: [:], totes: [], gestures: [:], greens: moves).first?.green)
    }
}
