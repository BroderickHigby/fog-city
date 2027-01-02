import XCTest
import simd
@testable import FogCityDriveKit

/// The places' crowds' nearest people in the game's skinned crowd bodies, as near-crowd.js draws the
/// nearest of each crowd on a computer: the core chooses them (core/crowd-bodies.mjs, CROWD_BODY_ROW
/// rows: DriveCore.crowdBodies, CrowdSkinned), NearPoser poses each from their figure's joints
/// (CrowdBodyPose), and their figures are not drawn (ParkLifeInfo.hiding). Here: each bone is where the
/// game's own pose() put it on the game's own body by Jefferson Street, the turnaround, the cable car
/// line and the cove (Fixtures/reference-crowd-bodies.json, export-reference.mjs
/// exportCrowdBodiesReference), sitting and lying people too; a chosen member's figure parts are all
/// zeros and nobody else's change. visionos/tests/crowd-bodies.spec-node.mjs holds the choice and
/// tools/near-pose.mjs nearFigure to the game's modules.
final class CrowdBodiesTests: XCTestCase {
    struct Reference: Decodable {
        struct Sample: Decodable {
            var place: String
            var tick: Int
            /// The chosen person's row (CROWD_BODY_ROW).
            var row: [Double]
            /// What the game's draw() returned.
            var lift: Double
            /// Where each of `bones` is in the world on the game's body (nil for a bone the body has not).
            var bones: [[Double]?]
        }
        var row: Int
        var bones: [String]
        var samples: [Sample]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-crowd-bodies.json")))
    }

    func poser() throws -> NearPoser {
        let scene = try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
        return try NearPoser.load(scene, dir: Paths.scene)
    }

    func testEachChosenPersonsBonesAreWhereTheGamesOwnPosePutsThem() throws {
        let ref = try reference()
        XCTAssertEqual(ref.row, CrowdSkinned.width)
        XCTAssertEqual(ref.bones, CrowdBodyPose.boneNames)
        let poser = try poser()
        XCTAssertGreaterThan(ref.samples.count, 40)
        var worst = 0.0, worstLift = 0.0, compared = 0, down = 0
        var places: Set<String> = [], groups: Set<Int> = []
        for s in ref.samples {
            let c = try XCTUnwrap(CrowdSkinned.bodies(packed: s.row).first, "\(s.place) tick \(s.tick)")
            XCTAssertEqual(c.id, CrowdSkinned.idBase + (c.group - 9000) * 1000 + c.member)
            let height = try XCTUnwrap(poser.heights[c.body], "\(s.place): body \(c.body) has its height")
            let (pose, world) = try XCTUnwrap(poser.figure(id: c.id, body: c.body, c.figure(height: height)), "\(s.place) tick \(s.tick)")
            // (one in a printed look stays the figure on the headset: the game fits the print to the body)
            XCTAssertEqual(poser.crowd(c)?.joints, c.print ? nil : pose.joints, "\(s.place) tick \(s.tick)")
            let header = poser.file.header, body = header.bodies[c.body]
            let names = body.skeleton.map { header.bones[$0] }
            for (k, name) in ref.bones.enumerated() {
                let j = names.firstIndex(of: "Bip01_" + name)
                guard let there = s.bones[k] else { XCTAssertNil(j, "\(s.place): \(name)"); continue }
                let at = try XCTUnwrap(j)
                let m = world[at]
                worst = max(worst, simd_distance(SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z), SIMD3(there[0], there[1], there[2])))
                compared += 1
            }
            worstLift = max(worstLift, abs(pose.lift - s.lift))
            if c.ground { down += 1 }
            places.insert(s.place)
            groups.insert(c.group)
        }
        // (the game skins the shoes from its parsed file, the poser from the scene's skin: micrometres apart)
        XCTAssertLessThan(worst, 5e-6, "the bones are the game's")
        XCTAssertLessThan(worstLift, 5e-6, "the feet are lifted as the game lifts them")
        XCTAssertGreaterThan(compared, ref.samples.count * 20)
        XCTAssertGreaterThan(down, 0, "sitting or lying people too")
        XCTAssertGreaterThanOrEqual(places.count, 3, places.sorted().joined(separator: ", "))
        XCTAssertGreaterThanOrEqual(groups.count, 3)
    }

    func testAChosenPersonIsReadAsTheCorePacksThem() {
        var row: [Double] = [9002, 17, 5, -2600.5, 3.25, -1240.75, 1.5, 1.71, 0.3, 17]  // (flags: upright 1, print 16)
        row += (0..<78).map { Double($0) / 100 }
        let read = CrowdSkinned.bodies(packed: row + [1, 2])
        XCTAssertEqual(read.count, 1)
        let c = read[0]
        XCTAssertEqual(c.group, 9002)
        XCTAssertEqual(c.member, 17)
        XCTAssertEqual(c.body, 5)
        XCTAssertEqual(c.position, SIMD3(-2600.5, 3.25, -1240.75))
        XCTAssertEqual(c.heading, 1.5)
        XCTAssertEqual(c.H, 1.71)
        XCTAssertEqual(c.mouth, 0.3)
        XCTAssertTrue(c.upright && c.print && !c.ground && !c.pointL && !c.pointR)
        XCTAssertEqual(c.id, 10_002_017)
        XCTAssertEqual(c.joints.P, SIMD3(0, 0.01, 0.02))
        XCTAssertEqual(c.joints.toR, SIMD3(0.75, 0.76, 0.77))
        // (the fans' joints are laid out alike: a fan's row from the same numbers reads the same joints)
        let fan = FanInSight.fans(packed: [Double](repeating: 0, count: 18) + row.suffix(78))
        XCTAssertEqual(fan.first?.joints, c.joints)
        XCTAssertEqual(CrowdSkinned.members(read + [CrowdSkinned(group: 9001, member: 3, body: 2, position: .zero, heading: 0, H: 1.7, mouth: 0, flags: 1, joints: FanJoints())]),
                       [9001: [3]], "one in a print keeps the figure")
        XCTAssertEqual(CrowdSkinned.bodies(packed: []), [])
    }

    func testAChosenMembersFigureIsNotDrawnAndNobodyElsesChanges() {
        let member = { (parts: Int) in [[Double]](repeating: [0, 1, 1, 1], count: parts) }
        let info = ParkLifeInfo(shapes: ["torso"], hair: [], part: 12, version: 1, groups: [
            ParkLifeInfo.Group(id: 3, activity: "picnic", venue: nil, origin: [0, 0, 0], members: [member(2), member(3)]),
            ParkLifeInfo.Group(id: 9001, activity: "jefferson-street", venue: "street", origin: [0, 0, 0], members: [member(2), member(1), member(3)]),
        ])
        let poses = (0..<((5 + 6) * 12)).map { Double($0 + 1) }
        let hidden = info.hiding([9001: [1], 7: [0]], in: poses)
        // (the park's group first: 5 parts; then Jefferson Street's: its second member's one part, the 8th part in all)
        for k in 0..<poses.count {
            let part = k / 12
            XCTAssertEqual(hidden[k], part == 7 ? 0 : poses[k], "number \(k)")
        }
        XCTAssertEqual(info.hiding([:], in: poses), poses)
    }
}
