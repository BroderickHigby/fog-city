import XCTest
@testable import FogCityDriveKit

/// The people's footsteps (visionos/tests/footsteps.spec-node.mjs holds them to the web game): the
/// game's footsteps.mjs, run by the core under Apple's JavaScript engine, its "footstep" events read
/// as the app reads them, and the scene's clips found by the recording and rate those events give.
final class FootstepTests: XCTestCase {
    func testTheCoreHearsTheWalkersShoesAsTheGameDoes() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        var steps: [(tick: Int, event: DriveEvent, x: Double, z: Double)] = []
        for tick in 0..<600 {
            let frame = core.step(.assist(cruise: 0, gas: 0, brake: 0, lane: 0))
            for event in core.takeEvents() where event.type == "footstep" {
                steps.append((tick, event, frame[.x], frame[.z]))
            }
        }
        // (Node, through the same calls: 67 steps of nine walkers in the first ten seconds at the
        // start, the first at tick 21, of person 0; Dec 30's game)
        XCTAssertEqual(steps.count, 67)
        XCTAssertEqual(Set(steps.compactMap { $0.event.person }), [0, 1, 12, 42, 60, 61, 575, 576, 577])
        let first = try XCTUnwrap(steps.first)
        XCTAssertEqual(first.tick, 21)
        XCTAssertEqual(first.event.clip, "step-2")
        XCTAssertEqual(first.event.person, 0)
        for step in steps {
            let e = step.event
            let person = try XCTUnwrap(e.person), rate = try XCTUnwrap(e.rate), gain = try XCTUnwrap(e.gain)
            // (footsteps.mjs: the walker's pitch, `.94+.025*(w.id%6)`, and the bonnet's lowpass)
            XCTAssertEqual(rate, 0.94 + 0.025 * Double(person % 6), accuracy: 1e-12, "tick \(step.tick)")
            XCTAssertEqual(e.cutoff, 1450)
            let x = try XCTUnwrap(e.x), z = try XCTUnwrap(e.z)
            XCTAssertNotNil(e.y)
            // (heard within 12 m of the cab)
            XCTAssertLessThan(hypot(x - step.x, z - step.z), 12, "tick \(step.tick)")
            XCTAssertGreaterThan(gain, 0)
            XCTAssertLessThan(gain, 0.2)
        }
    }

    func testTheScenesClipsAreFoundByTheRecordingAndRateAnEventGives() throws {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let scene = try SceneManifest.load(url)
        let steps = try XCTUnwrap(scene.audio.footsteps)
        XCTAssertEqual(steps.clips.count, 24)
        XCTAssertEqual(steps.cutoff, 1450)
        for variant in 1...4 {
            for pitch in 0..<6 {
                let name = "step-\(variant)-\(pitch)"
                let file = try XCTUnwrap(steps.file(clip: "step-\(variant)", rate: 0.94 + 0.025 * Double(pitch)), name)
                XCTAssertEqual(file, "audio/steps/\(name).wav")
                // short mono WAVs for the headset to place (capture-footsteps.mjs)
                let data = try Data(contentsOf: Paths.scene.appendingPathComponent(file))
                XCTAssertGreaterThan(data.count, 44, name)
                XCTAssertEqual(String(decoding: data.prefix(4), as: UTF8.self), "RIFF", name)
                let word: (Int) -> Int = { Int(data[$0]) | Int(data[$0 + 1]) << 8 }
                let long: (Int) -> Int = { word($0) | word($0 + 2) << 16 }
                XCTAssertEqual(word(20), 1, "\(name): PCM")
                XCTAssertEqual(word(22), 1, "\(name): mono")
                XCTAssertEqual(long(24), 48000, name)
                XCTAssertEqual(word(34), 16, name)
                let seconds = Double(long(40)) / 2 / 48000
                // (the sound bank's step recordings, 0.70 to 0.91 s with their tails, since Dec 24)
                XCTAssertGreaterThan(seconds, 0.15, name)
                XCTAssertLessThan(seconds, 1, name)
            }
        }
        // (none for a recording the game does not have, or a pitch no walker has)
        XCTAssertNil(steps.file(clip: "step-5", rate: 1))
        XCTAssertNil(steps.file(clip: "step-1", rate: 1))
    }
}
