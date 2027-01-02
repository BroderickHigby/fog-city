import XCTest
import simd
@testable import FogCityDriveKit

/// The park's groups' and street acts' nearest people in the game's skinned crowd bodies, as the web game's
/// park-life/index.js draws them from its one pool (near.choose(skinnedFirst(...))): the core chooses them
/// (core/park-bodies.mjs, CROWD_BODY_ROW rows with the hand that holds a cup: DriveCore.crowdBodies,
/// CrowdSkinned), NearPoser poses each with the game's grip (CrowdBodyPose), and what each holds or wears is
/// placed on the body as attachProp places it (core/park-life.mjs PARK_BODY_PROP rows: ParkBodyProp,
/// ParkBodyProps): a cup or a cone in the closed hand, a phone or a baguette at the palm, skates and a hat
/// lifted with the body. Here: each bone and each finger of a hand holding a cup is where the game's own
/// pose() puts it on the game's own body, and each prop where the game's attachProp puts it, stopped by
/// seven street acts along the drive (Fixtures/reference-park-bodies.json, export-reference.mjs
/// exportParkBodiesReference). visionos/tests/park-bodies.spec-node.mjs holds the choice and
/// tools/near-pose.mjs to the game's modules.
final class ParkBodiesTests: XCTestCase {
    struct Reference: Decodable {
        struct Prop: Decodable {
            /// The core's prop row (PARK_BODY_PROP).
            var row: [Double]
            /// Its 12 numbers on the body as the game's attachProp places them.
            var placed: [Double]
        }
        struct Sample: Decodable {
            var act: String
            var tick: Int
            /// The chosen person's row (CROWD_BODY_ROW).
            var row: [Double]
            /// The figure's hand holding a cup ("" for none).
            var holds: String
            /// What the game's draw() returned.
            var lift: Double
            /// The bones compared: FIGURE_BONES, then the fingers of the hand holding a cup.
            var names: [String]
            /// Where each of `names` is in the world on the game's body (nil for a bone the body has not).
            var bones: [[Double]?]
            var props: [Prop]
        }
        var row: Int
        var prop: Int
        var cone: Int
        var samples: [Sample]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-park-bodies.json")))
    }

    func poser() throws -> NearPoser {
        let scene = try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
        return try NearPoser.load(scene, dir: Paths.scene)
    }

    func testEachChosenPersonsBonesAndGrippingFingersAreWhereTheGamesOwnPosePutsThem() throws {
        let ref = try reference()
        XCTAssertEqual(ref.row, CrowdSkinned.width)
        let poser = try poser()
        XCTAssertGreaterThan(ref.samples.count, 60)
        var worst = 0.0, worstLift = 0.0, compared = 0, fingers = 0
        var acts: Set<String> = [], groups: Set<Int> = []
        for s in ref.samples {
            let c = try XCTUnwrap(CrowdSkinned.bodies(packed: s.row).first, "\(s.act) tick \(s.tick)")
            XCTAssertTrue(c.park, "\(s.act): group \(c.group)")
            XCTAssertEqual(c.id, CrowdSkinned.parkBase + c.group * 64 + c.member)
            XCTAssertEqual(c.holds ?? "", s.holds, "\(s.act) tick \(s.tick)")
            XCTAssertEqual(CrowdBodyPose.boneNames, Array(s.names.prefix(CrowdBodyPose.boneNames.count)))
            let posed = try XCTUnwrap(poser.crowdPosed(c), "\(s.act) tick \(s.tick)")
            XCTAssertEqual(poser.crowd(c)?.joints, posed.pose.joints)
            let header = poser.file.header, body = header.bodies[c.body]
            let names = body.skeleton.map { header.bones[$0] }
            for (k, name) in s.names.enumerated() {
                let j = names.firstIndex(of: "Bip01_" + name)
                guard let there = s.bones[k] else { XCTAssertNil(j, "\(s.act): \(name)"); continue }
                let at = try XCTUnwrap(j, "\(s.act): \(name)")
                let m = posed.world[at]
                worst = max(worst, simd_distance(SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z), SIMD3(there[0], there[1], there[2])))
                compared += 1
                if name.contains("Finger") { fingers += 1 }
            }
            worstLift = max(worstLift, abs(posed.pose.lift - s.lift))
            acts.insert(s.act)
            groups.insert(c.group)
        }
        // (the game skins the shoes from its parsed file, the poser from the scene's skin: micrometres apart)
        XCTAssertLessThan(worst, 5e-6, "the bones and the fingers round a cup are the game's")
        XCTAssertLessThan(worstLift, 5e-6, "the feet are lifted as the game lifts them")
        XCTAssertGreaterThan(compared, ref.samples.count * 20)
        XCTAssertGreaterThan(fingers, 100, "fingers closed round cups")
        XCTAssertGreaterThanOrEqual(acts.count, 5, acts.sorted().joined(separator: ", "))
        XCTAssertGreaterThanOrEqual(groups.count, 5)
    }

    func testWhatEachHoldsIsWhereTheGamesAttachPropPutsItOnTheBody() throws {
        let ref = try reference()
        XCTAssertEqual(ref.prop, ParkBodyProp.width)
        let poser = try poser()
        var worst = 0.0, kinds = [0, 0, 0], moved = 0
        for s in ref.samples where !s.props.isEmpty {
            let c = try XCTUnwrap(CrowdSkinned.bodies(packed: s.row).first)
            let posed = try XCTUnwrap(poser.crowdPosed(c), "\(s.act) tick \(s.tick)")
            let props = ParkBodyProp.props(packed: s.props.flatMap { $0.row })
            XCTAssertEqual(props.count, s.props.count)
            let rows = ParkBodyProps.rows(props, on: [c.id: posed], cone: ref.cone)
            XCTAssertEqual(rows.count, props.count * 14)
            XCTAssertEqual(ParkBodyProps.rows(props, on: [:], cone: ref.cone), ParkBodyProps.figures(props), "without a body: as the figure holds it")
            for (k, p) in props.enumerated() {
                XCTAssertEqual(p.id, c.id, "\(s.act): the prop is on this person")
                XCTAssertEqual(rows[k * 14], Double(p.type))
                XCTAssertEqual(rows[k * 14 + 1], Double(p.tint))
                let want = s.props[k].placed
                var off = 0.0
                for n in 0..<12 { off = max(off, abs(rows[k * 14 + 2 + n] - want[n])) }
                worst = max(worst, off)
                kinds[p.kind] += 1
                var fromFigure = 0.0
                for n in 0..<12 { fromFigure = max(fromFigure, abs(p.figure[n] - want[n])) }
                if fromFigure > 1e-3 { moved += 1 }
            }
        }
        XCTAssertLessThan(worst, 5e-6, "each prop is where the game puts it on the body")
        XCTAssertTrue(kinds.allSatisfy { $0 >= 3 }, "lifted, at the palm, in the closed hand: \(kinds)")
        XCTAssertGreaterThan(moved, 10, "a body moves what it holds from where the figure holds it")
    }

    func testAPropIsReadAsTheCorePacksIt() {
        let figure = (0..<12).map { Double($0) / 10 }
        var row: [Double] = [2, 11_025_409, 1, 19, 3]
        row += figure
        row += [-895.8, 4.7, -1052.8]
        var packed = row
        packed += Array(row.prefix(7))
        let read = ParkBodyProp.props(packed: packed)
        XCTAssertEqual(read.count, 1, "an unfinished last row is left out")
        let p = read[0]
        XCTAssertEqual(p.kind, ParkBodyProp.held)
        XCTAssertEqual(p.id, 11_025_409)
        XCTAssertEqual(p.joint, "wrR")
        XCTAssertEqual(p.type, 19)
        XCTAssertEqual(p.tint, 3)
        XCTAssertEqual(p.figure, figure)
        XCTAssertEqual(p.at, SIMD3(-895.8, 4.7, -1052.8))
        XCTAssertEqual(ParkBodyProps.figures(read), [19, 3] + figure)
        XCTAssertEqual(ParkBodyProp.props(packed: []), [])
        // (a park member's id is apart from the places' crowds': 11e6 + group * 64 + member)
        let member = CrowdSkinned(group: 397, member: 1, body: 2, position: .zero, heading: 0, H: 1.7, mouth: 0, flags: 1 | 64, joints: FanJoints())
        XCTAssertTrue(member.park)
        XCTAssertEqual(member.id, 11_025_409)
        XCTAssertEqual(member.holds, "wrR")
        let crowd = CrowdSkinned(group: 9002, member: 17, body: 2, position: .zero, heading: 0, H: 1.7, mouth: 0, flags: 1 | 32, joints: FanJoints())
        XCTAssertFalse(crowd.park)
        XCTAssertEqual(crowd.id, 10_002_017)
        XCTAssertEqual(crowd.holds, "wrL")
    }
}
