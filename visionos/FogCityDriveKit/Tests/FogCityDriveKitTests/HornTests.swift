import XCTest
@testable import FogCityDriveKit

/// The taxi's horn (visionos/tests/horn.spec-node.mjs holds it to the web game): its button read as
/// main.js reads it, a press turning the few people near the cab who stand about to look at it (the
/// game's crowd code, under Apple's JavaScript engine), and the scene's sound as street-audio.js
/// plays the stock horn.
final class HornTests: XCTestCase {
    func testTheButtonIsTheGamesThreeAndAPressIsOnce() {
        var key = HornKey()
        XCTAssertNil(key.update(false))
        XCTAssertEqual(key.update(true), .press)
        XCTAssertNil(key.update(true))
        XCTAssertEqual(key.update(false), .release)
        XCTAssertNil(key.update(false))
        // (main.js: `foot('h') || padHonk || touch.has('horn')`, pad-buttons.mjs padHorn: a click of the right stick; A is the boost)
        var pad = PadState()
        pad.rightStickClick = true
        var touch = TouchState()
        touch.horn = true
        var boost = PadState()
        boost.a = true
        XCTAssertFalse(HornKey.isDown(pad: boost, touch: TouchState(), key: false), "A boosts, it does not honk")
        XCTAssertTrue(HornKey.isDown(pad: pad, touch: TouchState(), key: false))
        XCTAssertTrue(HornKey.isDown(pad: nil, touch: touch, key: false))
        XCTAssertTrue(HornKey.isDown(pad: nil, touch: TouchState(), key: true))
        XCTAssertFalse(HornKey.isDown(pad: PadState(), touch: TouchState(), key: false))
        XCTAssertFalse(HornKey.isDown(pad: nil, touch: TouchState(), key: false))
    }

    func testAHonkTurnsThePeopleStandingNearTheCabAndNoOneTwiceAtOnce() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        _ = core.step(.assist(cruise: 0, gas: 0, brake: 0, lane: 0))
        // (Node, through the same calls: nine of the people round the start turn to look; Dec 30's game)
        XCTAssertEqual(core.horn(), 9)
        XCTAssertEqual(core.horn(), 0)
        let empty = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        _ = empty.step(.assist(cruise: 0, gas: 0, brake: 0, lane: 0))
        XCTAssertEqual(empty.horn(), 0)
    }
}
