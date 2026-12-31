import XCTest
import simd
@testable import FogCityDriveKit

/// The arms of the people near the street as the web game raises them (waterfront/promenade/
/// gestures.mjs, which view.js lays over each near body's clips after the head's glance): when a car
/// goes by fast some cheer with their arms up and some film it on a phone held up between their
/// hands; one the cab knocked over shakes a fist, throws up their hands or laughs once up. The drive
/// core hands over who gestures and how (nearGestures); NearPoser aims the arms over the clips
/// (GesturePose) and holds the phone. Here: the arms and the phone are where the game's own
/// gestures.mjs put them on the game's own body along the reference drive (Fixtures/
/// reference-near-bodies.json `gestures`, export-reference.mjs); the aim follows gestures.mjs's sums;
/// the gestures are read as the core packs them; the scene's phone is the game's own box.
/// visionos/tests/near-gestures.spec-node.mjs holds the same (tools/near-pose.mjs nearGesture) to
/// the game's gestures along a whole drive.
final class NearGesturesTests: XCTestCase {
    struct Reference: Decodable {
        struct Gestures: Decodable {
            struct Sample: Decodable {
                var tick: Int
                var row: [Double]
                var gesture: [Double]
                /// Where `bones` are in the world on the game's body.
                var bones: [[Double]]
                /// The game's phone (column-major), or nil.
                var phone: [Double]?
            }
            var kinds: [String]
            var gesture: [String]
            var bones: [String]
            var samples: [Sample]
        }
        var gestures: Gestures?
    }

    func gestures() throws -> Reference.Gestures {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-near-bodies.json")))
        return try XCTUnwrap(ref.gestures, "no gestures in the near bodies' reference: run node visionos/tools/export-reference.mjs")
    }

    func scene() throws -> SceneManifest.NearBodies {
        try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).nearBodies, "a scene exported with the near bodies")
    }

    func poser() throws -> (NearPoser, NearClipFile) {
        let scene = try scene()
        let file = try NearClipFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let skins = try scene.bodies.map { try SkinFile(contentsOf: Paths.scene.appendingPathComponent($0.skin)) }
        return (NearPoser(file: file, skins: skins, clearance: scene.feet.clearance, most: scene.feet.most), file)
    }

    func testTheArmsAndThePhoneAreWhereTheGamesOwnGesturesPutThemOnTheGamesOwnBody() throws {
        let gestures = try gestures()
        XCTAssertEqual(gestures.kinds, NearGesture.kinds)
        XCTAssertEqual(gestures.gesture.count, NearGesture.width)
        let (poser, file) = try poser()
        XCTAssertGreaterThan(gestures.samples.count, 12)
        var worst = (bone: 0.0, phone: 0.0)
        var kinds: Set<String> = [], phones = 0, moved = 0.0
        for s in gestures.samples {
            let byId = NearGesture.gestures(packed: s.gesture)
            XCTAssertEqual(byId.count, 1, "tick \(s.tick): one gesture")
            let near = try XCTUnwrap(NearBody.bodies(packed: s.row, falls: [:], totes: [], gestures: byId).first)
            let gesture = try XCTUnwrap(near.gesture, "tick \(s.tick): the gesture goes on its body")
            kinds.insert(NearGesture.kinds[gesture.kind])
            let body = file.header.bodies[near.body]
            let (posed, places) = try XCTUnwrap(poser.posed(near))
            var bare = near
            bare.gesture = nil
            let (still, stillPlaces) = try XCTUnwrap(poser.posed(bare))
            for (k, name) in gestures.bones.enumerated() {
                let j = try XCTUnwrap(body.skeleton.firstIndex { file.header.bones[$0] == name }, name)
                let m = posed.root * places[j], at = SIMD3(m[3].x, m[3].y, m[3].z)
                worst.bone = max(worst.bone, simd_length(at - SIMD3(s.bones[k][0], s.bones[k][1], s.bones[k][2])))
                let n = still.root * stillPlaces[j]
                moved = max(moved, simd_length(at - SIMD3(n[3].x, n[3].y, n[3].z)))
            }
            if let want = s.phone {
                let phone = try XCTUnwrap(posed.phone, "tick \(s.tick): a phone held up as the game's")
                for c in 0..<4 { for r in 0..<4 { worst.phone = max(worst.phone, abs(phone[c][r] - want[c * 4 + r])) } }
                phones += 1
            } else {
                XCTAssertNil(posed.phone, "tick \(s.tick): no phone where the game holds none")
            }
            XCTAssertNil(still.phone)
        }
        // (the bones share HumanFeet's lift, read off the float32 skin as the game's: within a micrometre)
        XCTAssertLessThan(worst.bone, 1e-6, "the arms where the game's are")
        XCTAssertLessThan(worst.phone, 1e-6, "the phone where the game holds it")
        XCTAssertGreaterThan(moved, 0.1, "the arms raised from where the clips have them")
        XCTAssertTrue(kinds.isSuperset(of: ["cheer", "film"]), "cheering and filming")
        XCTAssertFalse(kinds.isDisjoint(with: ["fist", "hands", "laugh"]), "a knocked person's gesture once up")
        XCTAssertGreaterThan(phones, 0)
    }

    func testEachArmIsAimedAsGesturesMjsAimsIt() throws {
        let gestures = try gestures()
        let (poser, file) = try poser()
        let s = try XCTUnwrap(gestures.samples.first { NearGesture.kinds[Int($0.gesture[1])] == "film" && $0.phone != nil })
        var near = try XCTUnwrap(NearBody.bodies(packed: s.row, falls: [:], totes: [], gestures: NearGesture.gestures(packed: s.gesture)).first)
        let body = file.header.bodies[near.body]
        let arms = try XCTUnwrap(GesturePose.arms(names: body.skeleton.map { file.header.bones[$0] }))
        XCTAssertEqual(arms.count, 2)
        // (all the way up: each forearm, the last aimed of its arm, along its way turned by the body's yaw)
        near.gesture?.weight = 1
        let (posed, places) = try XCTUnwrap(poser.posed(near))
        let yaw = near.yaw
        for (i, arm) in arms.enumerated() {
            let ways = NearGesture.ways(kind: NearGesture.film, side: i == 0 ? 1 : -1, t: 0, p: 0)
            let fore = posed.root * places[arm.fore], hand = posed.root * places[arm.hand]
            let from = simd_normalize(SIMD3(hand[3].x - fore[3].x, hand[3].y - fore[3].y, hand[3].z - fore[3].z))
            let d = ways.fore, to = simd_normalize(SIMD3(d.x * cos(yaw) + d.z * sin(yaw), d.y, d.x * sin(yaw) - d.z * cos(yaw)))
            // (within 1e-5, not exactly: as gestures.mjs's getWorldQuaternion does, the aim reads each bone's turn off a world
            // matrix that carries the rig's scale (Bip01 in centimetres), which leaves the forearm a few 1e-7 rad off its way)
            XCTAssertEqual(simd_length(from - to), 0, accuracy: 1e-5, "arm \(i): the forearm along the film's way")
        }
        // (the phone a little above and ahead of the hands' middle, its lit +z face toward its owner)
        let phone = try XCTUnwrap(posed.phone)
        let r = posed.root * places[arms[0].hand], l = posed.root * places[arms[1].hand]
        let middle = (SIMD3(r[3].x, r[3].y, r[3].z) + SIMD3(l[3].x, l[3].y, l[3].z)) * 0.5
        let offset = SIMD3(phone[3].x, phone[3].y, phone[3].z) - middle
        XCTAssertEqual(offset.y, 0.07, accuracy: 1e-9)
        XCTAssertEqual(offset.x, sin(yaw) * 0.05, accuracy: 1e-9)
        XCTAssertEqual(offset.z, -cos(yaw) * 0.05, accuracy: 1e-9)
        XCTAssertEqual(simd_dot(SIMD3(phone[2].x, phone[2].y, phone[2].z), SIMD3(sin(yaw), 0, -cos(yaw))), -1, accuracy: 1e-9)
        XCTAssertEqual(Double(GesturePose.single(phone)[3].y), phone[3].y, accuracy: 1e-4)
        // (under 0.6 of the way up, no phone yet; at 0.01 or less, the arms as the clips have them)
        near.gesture?.weight = 0.59
        XCTAssertNil(poser.posed(near)?.pose.phone)
        near.gesture?.weight = 0.01
        var plain = near
        plain.gesture = nil
        let low = try XCTUnwrap(poser.posed(near)), bare = try XCTUnwrap(poser.posed(plain))
        XCTAssertEqual(low.pose.joints, bare.pose.joints)
        // (three.js's slerp: none of the way is where it starts, all of it is where it goes)
        let q = simd_normalize(SIMD4(0.2, -0.4, 0.1, 0.9))
        XCTAssertEqual(simd_length(GesturePose.slerp(SIMD4(0, 0, 0, 1), q, 1) - q), 0, accuracy: 1e-12)
        XCTAssertEqual(simd_length(GesturePose.slerp(SIMD4(0, 0, 0, 1), q, 0) - SIMD4(0, 0, 0, 1)), 0, accuracy: 1e-12)
    }

    func testTheGesturesAreReadAsTheCorePacksThemAndGoOnTheirBodies() {
        let packed: [Double] = [3, 0, 0.5, 12.25, 3, 761001, 4, 1, 12.25, 3, 8, 9, 0.5, 1, 2, 7, .nan, 1, 1, 1, 9, 1]
        let byId = NearGesture.gestures(packed: packed)
        XCTAssertEqual(Set(byId.keys), [3, 761001], "a gesture of no kind gestures.mjs has, one with a number missing and an unfinished last one left out")
        XCTAssertEqual(byId[3], NearGesture(id: 3, kind: 0, weight: 0.5, time: 12.25, phase: 3))
        XCTAssertEqual(byId[761001]?.kind, NearGesture.film)
        var rows: [Double] = [3, 0, 1, 2, 3, 0.5, 2, 0, 1, 0, 0.25, 1]
        rows += [5, 1, 4, 5, 6, -0.5, 5, 0.1, 0]
        let bodies = NearBody.bodies(packed: rows, falls: [:], totes: [], gestures: byId)
        XCTAssertEqual(bodies.map(\.id), [3, 5])
        XCTAssertEqual(bodies.map { $0.gesture?.kind }, [0, nil])
        XCTAssertEqual(NearBody.bodies(packed: rows, falls: [:], totes: [], gestures: [:]).map { $0.gesture == nil }, [true, true])
        XCTAssertNil(GesturePose.arms(names: ["Bip01", "Bip01_R_UpperArm", "Bip01_R_Forearm", "Bip01_R_Hand", "Bip01_L_UpperArm", "Bip01_L_Forearm"]), "no left hand: no gesture on that body")
        let arms = GesturePose.arms(names: ["Bip01", "Bip01_L_UpperArm", "Bip01_L_Forearm", "Bip01_L_Hand", "Bip01_R_UpperArm", "Bip01_R_Forearm", "Bip01_R_Hand"])
        XCTAssertEqual(arms, [GesturePose.Arm(upper: 4, fore: 5, hand: 6), GesturePose.Arm(upper: 1, fore: 2, hand: 3)], "the right arm first, as gestures.mjs's ARMS")
    }

    func testTheScenesPhoneIsTheGamesOwnBoxWithItsScreenLit() throws {
        let phone = try XCTUnwrap(try scene().phone, "the scene's phone (export-scene.mjs exportPhone)")
        XCTAssertEqual(phone.size, [0.155, 0.076, 0.009])
        XCTAssertEqual(phone.screen ?? [], [0, 0, 1])
        XCTAssertGreaterThan(phone.armed, 0, "bodies with both arms")
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(phone.file))
        let node = try XCTUnwrap(file.header.nodes.first { $0.name == phone.node })
        XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, phone.triangles)
        let lit = node.parts.filter { part in (file.header.materials[part.material].emissive ?? [0, 0, 0]).contains { $0 > 0 } }
        XCTAssertEqual(lit.count, 1, "one lit face, the screen")
    }
}
