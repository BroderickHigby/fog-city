import XCTest
import simd
@testable import FogCityDriveKit

/// The race's nearest fans in the game's skinned crowd bodies, as the web game's race view draws
/// them (waterfront/race/fans-view.js createFans: park-life/near-bodies.js createNearBodies, the
/// nearest within 32 m): the core says which fans wear which body (DriveCore.fanBodies, FanSkinned)
/// and NearPoser poses each from the fan's solved joints (CrowdBodyPose). Here: each bone is where the
/// game's own pose() put it on the game's own body through a race, with the lift its feet take
/// (Fixtures/reference-fan-bodies.json, export-reference.mjs exportFanBodiesReference, beside the
/// game's module run in Node), also in poses no fan takes (toes pointed, down, not upright, the jaw
/// open); the joints the app skins with put each bone there; a fan in a print keeps the figure.
/// visionos/tests/figure-bodies.spec-node.mjs holds the core's choice and tools/near-pose.mjs
/// nearFigure to the game's module tick for tick.
final class FigureBodiesTests: XCTestCase {
    struct Reference: Decodable {
        struct Sample: Decodable {
            var tick: Int
            /// The fan's row (core/fans.mjs FAN_ROW).
            var fan: [Double]
            /// Their skinned row (FAN_BODY_ROW).
            var skinned: [Double]
            /// What the game's draw() returned.
            var lift: Double
            /// Where each of `bones` is in the world on the game's body (nil for a bone the body has not).
            var bones: [[Double]?]
        }
        var row: Int
        var skinnedRow: [String]
        var bones: [String]
        var samples: [Sample]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-fan-bodies.json")))
    }

    func poser() throws -> NearPoser {
        let scene = try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
        return try NearPoser.load(scene, dir: Paths.scene)
    }

    func testEachFansBonesAreWhereTheGamesOwnPosePutsThem() throws {
        let ref = try reference()
        XCTAssertEqual(ref.row, FanInSight.width)
        XCTAssertEqual(ref.skinnedRow.count, FanSkinned.width)
        XCTAssertEqual(ref.bones, CrowdBodyPose.boneNames)
        let poser = try poser()
        XCTAssertGreaterThan(ref.samples.count, 100)
        var worst = 0.0, worstLift = 0.0, skinnedApart = 0.0, compared = 0, prints = 0, lifted = 0
        var bodies: Set<Int> = []
        for s in ref.samples {
            let fan = try XCTUnwrap(FanInSight.fans(packed: s.fan).first, "tick \(s.tick)")
            let skinned = try XCTUnwrap(FanSkinned.bodies(packed: s.skinned).first, "tick \(s.tick)")
            XCTAssertEqual(skinned.fan, fan.fan)
            let height = try XCTUnwrap(poser.heights[skinned.body], "tick \(s.tick): body \(skinned.body) has its height")
            let figure = CrowdBodyPose.Figure(position: SIMD3(fan.x, fan.y, fan.z), heading: fan.heading, H: fan.body.H, height: height,
                                           joints: fan.joints, mouth: skinned.mouth, upright: skinned.upright, ground: skinned.ground,
                                           pointL: skinned.pointL, pointR: skinned.pointR)
            let (pose, world) = try XCTUnwrap(poser.figure(id: skinned.id, body: skinned.body, figure), "tick \(s.tick)")
            bodies.insert(skinned.body)
            let header = poser.file.header, body = header.bodies[skinned.body]
            let names = body.skeleton.map { header.bones[$0] }
            for (k, name) in ref.bones.enumerated() {
                let j = names.firstIndex(of: "Bip01_" + name)
                guard let there = s.bones[k] else { XCTAssertNil(j, "tick \(s.tick): \(name)"); continue }
                let at = try XCTUnwrap(j)
                let m = world[at]
                worst = max(worst, simd_distance(SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z), SIMD3(there[0], there[1], there[2])))
                compared += 1
            }
            worstLift = max(worstLift, abs(pose.lift - s.lift))
            if s.lift > 0 { lifted += 1 }
            // (the joints the app skins with: the root, the top joint with the scale, stance and chain, then each bone under its parent)
            var placed: [simd_double4x4] = []
            for (j, joint) in pose.joints.enumerated() {
                let parent = body.parents[j]
                placed.append((parent < 0 ? pose.root : placed[parent]) * joint.matrix)
                let a = placed[j].columns.3, b = world[j].columns.3
                skinnedApart = max(skinnedApart, simd_distance(SIMD3(a.x, a.y, a.z), SIMD3(b.x, b.y, b.z)))
            }
            // (one in a print keeps the figure; every other is the fan's pose)
            if skinned.print {
                XCTAssertNil(poser.fan(fan, skinned: skinned))
                prints += 1
            } else {
                XCTAssertEqual(poser.fan(fan, skinned: skinned)?.joints, pose.joints, "tick \(s.tick)")
            }
        }
        // (the game skins the shoes from its parsed file, the poser from the scene's skin: micrometres apart)
        XCTAssertLessThan(worst, 5e-6, "the bones are the game's")
        XCTAssertLessThan(worstLift, 5e-6, "the feet are lifted as the game lifts them")
        // (a joint is a place, a turn and a scale: the top one's matrix may hold a shear it cannot, under a micrometre)
        XCTAssertLessThan(skinnedApart, 1e-6, "the joints put the bones where the pose has them")
        XCTAssertGreaterThan(compared, ref.samples.count * 20)
        XCTAssertGreaterThan(prints, 0)
        XCTAssertGreaterThan(lifted, ref.samples.count / 4)
        XCTAssertGreaterThan(bodies.count, 10, "many of the crowd's bodies")
    }

    func testTheSkinnedFansAreReadAsTheCorePacksThem() {
        let read = FanSkinned.bodies(packed: [12, 3, 0.75, 1, 40, 23, 0, 18, 7])
        XCTAssertEqual(read, [FanSkinned(fan: 12, body: 3, mouth: 0.75, flags: 1), FanSkinned(fan: 40, body: 23, mouth: 0, flags: 18)])
        XCTAssertTrue(read[0].upright)
        XCTAssertFalse(read[0].print)
        XCTAssertTrue(read[1].pointL && read[1].print && !read[1].upright && !read[1].ground && !read[1].pointR)
        XCTAssertEqual(read[1].id, 9_000_040)
        XCTAssertEqual(FanSkinned.bodies(packed: []), [])
    }

    func testEveryCrowdBodyHasItsHeightAndABodyShortOfALimbIsNotPosed() throws {
        let poser = try poser()
        let header = poser.file.header
        var crowd = 0
        for (b, body) in header.bodies.enumerated() where body.file.hasPrefix("models/crowd/") {
            crowd += 1
            XCTAssertNotNil(poser.heights[b], body.file)
            XCTAssertGreaterThan(poser.heights[b] ?? 0, 1.6, body.file)
            XCTAssertNotNil(body.root, "\(body.file): its Bip01")
        }
        XCTAssertEqual(crowd, 14)
        XCTAssertNil(CrowdBodyPose.actor(body: header.bodies[0], names: header.bodies[0].skeleton.map { _ in "nobody" }, creation: poser.locals(body: 0, plays: [])))
    }
}
