import XCTest
import simd
@testable import FogCityDriveKit

/// The Marina run club's truck, boards, towel and bottles (the web game's marina-trail/run-club.js;
/// visionos/tests/run-club.spec-node.mjs holds the drive core's club and its knocks to the game's
/// module). Here: the scene's record and model file as Swift reads them, and the places the app
/// draws them at, standing and as the drive's "knock" events move them.
final class RunClubTests: XCTestCase {
    func club() throws -> SceneManifest.RunClub {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        return try XCTUnwrap(manifest.runClub, "the scene has the run club's things")
    }

    func testTheSceneCarriesTheClubsThingsEachANodeOfItsFile() throws {
        let scene = try club()
        XCTAssertEqual(scene.things.map(\.key), ["run-club:truck", "run-club:truck-board", "run-club:board"])
        XCTAssertEqual(scene.towel.hiddenBy, "kit:run-club-bench:bench-promenade")
        // (by the bench beside the Marina trail, on the ground there)
        for thing in scene.things {
            XCTAssertEqual(thing.x, -4270, accuracy: 12, thing.key)
            XCTAssertEqual(thing.z, -1182, accuracy: 5, thing.key)
            XCTAssertEqual(thing.y, scene.towel.y, accuracy: 0.2, thing.key)
        }
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        for name in scene.things.map(\.node) + [scene.towel.node] {
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == name }, name)
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, scene.triangles[name], name)
            XCTAssertGreaterThan(node.parts.count, 0, name)
        }
    }

    func testKnocksMoveTheirThingsTheBenchHidesTheTowelAndANewDriveStandsThemAll() throws {
        let scene = try club()
        var things = RunClubThings(scene)
        let board = try XCTUnwrap(things.nodes["run-club:board"])
        let home = try XCTUnwrap(things.homes[board])
        let standing = try XCTUnwrap(things.matrix(board))
        XCTAssertEqual(standing.columns.3.x, Float(home.x), accuracy: 1e-3)
        XCTAssertEqual(standing.columns.3.y, Float(home.y), accuracy: 1e-3)
        XCTAssertEqual(standing.columns.0.x, 1, accuracy: 1e-6, "standing: its model's own turn only")

        // (a struck board, turned a quarter about +x; an event for something else; the bench knocked away)
        var struck = DriveEvent(type: "knock")
        struck.id = "run-club:board"; struck.x = home.x + 2; struck.y = home.y + 0.3; struck.z = home.z - 1
        let s = sin(Double.pi / 4), c = cos(Double.pi / 4)
        struck.q = [s, 0, 0, c]
        var other = DriveEvent(type: "knock")
        other.id = "kit:some-bin"; other.x = 1; other.y = 2; other.z = 3
        var bench = DriveEvent(type: "knock")
        bench.id = scene.towel.hiddenBy; bench.x = 0; bench.y = 0; bench.z = 0
        let moved = things.take([other, struck, bench])
        XCTAssertEqual(moved, [board, scene.towel.node])
        XCTAssertFalse(things.towelShown, "the towel goes with the bench")
        let lying = try XCTUnwrap(things.matrix(board))
        XCTAssertEqual(lying.columns.3.x, Float(home.x + 2), accuracy: 1e-3)
        XCTAssertEqual(lying.columns.3.y, Float(home.y + 0.3), accuracy: 1e-3)
        // (its up turned toward +z: a quarter about +x)
        XCTAssertEqual(lying.columns.1.y, 0, accuracy: 1e-6)
        XCTAssertEqual(lying.columns.1.z, 1, accuracy: 1e-6)
        let truck = try XCTUnwrap(things.nodes["run-club:truck"])
        let truckNow: RunClubThings.Place? = things.places[truck], truckHome: RunClubThings.Place? = things.homes[truck]
        XCTAssertEqual(truckNow, truckHome, "the truck stands")
        // (an event that does not say where leaves it where it lay)
        var half = DriveEvent(type: "knock")
        half.id = "run-club:board"; half.x = 9
        let unmoved = things.take([half])
        XCTAssertEqual(unmoved, [])

        things.standAll()
        XCTAssertTrue(things.towelShown)
        XCTAssertEqual(things.places, things.homes)
    }
}
