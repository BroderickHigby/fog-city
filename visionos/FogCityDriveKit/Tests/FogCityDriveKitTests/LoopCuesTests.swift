import XCTest
@testable import FogCityDriveKit

/// The loops' sounds on the headset (waterfront/loop-sounds: the flow chain's wooden ticks a step higher for each
/// multiplier, the lift, a lost chain's fall, the bank's keys and sparkle, and a controller's pulse at a bank while
/// it drives): the core runs the game's own schedule, chain follower and pad rule under index.js's glue
/// (core/loop-sounds.mjs), and DriveCore.loopCues reads each display frame's cues and pulses. Here: along the drive by
/// hand in the traffic (tools/flow-drives.mjs FLOW_DRIVE, its last chain banked at a stand on the controller), shown
/// at 90 frames a second over the 60 ticks, JavaScriptCore hears what Node did in the same frames
/// (Fixtures/reference-flow.json `loops`, export-reference.mjs exportFlowReference).
/// visionos/tests/loop-sounds.spec-node.mjs holds the core's to the game's own, frame by frame.
final class LoopCuesTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Heard: Decodable { var frame: Int; var tick: Int; var rows: [Double] }
        struct Loops: Decodable {
            var display: Int
            var cues: [String]
            var row: Int
            var frames: Int
            var rows: [Heard]
        }
        var ticks: Int
        var script: [Step]
        var loops: Loops
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-flow.json")))
    }

    func testTheChainsCuesAlongTheDriveByHandAreNodesInJavaScriptCore() throws {
        let ref = try reference()
        XCTAssertEqual(ref.loops.cues, LoopCues.ids, "LoopCues.ids in LOOP_CUES's order")
        XCTAssertEqual(ref.loops.row, LoopCues.row)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        let dt = 1 / Double(ref.loops.display)
        var tick = 0, shown = 0, at = 0
        var heard: Set<String> = []
        var pulses = 0
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                _ = core.step(input)
                _ = core.takeEvents()
                // (the display frames due by this tick's end, 90 a second over 60)
                while ((shown + 1) * 60) / ref.loops.display <= tick + 1 {
                    shown += 1
                    let cues = core.loopCues(dt: dt, silent: false, paused: false)
                    if cues.isEmpty { continue }
                    guard at < ref.loops.rows.count else { XCTFail("sounds at frame \(shown), after Node's last"); return }
                    let want = ref.loops.rows[at]
                    XCTAssertEqual(shown, want.frame, "heard \(at)")
                    XCTAssertEqual(tick, want.tick, "frame \(shown)")
                    let node = LoopCues(packed: want.rows)
                    XCTAssertEqual(cues.cues.map(\.clip), node.cues.map(\.clip), "frame \(shown)")
                    for (a, b) in zip(cues.cues, node.cues) { XCTAssertEqual(a.delay, b.delay, accuracy: 1e-9, "frame \(shown)") }
                    XCTAssertEqual(cues.pulses, node.pulses, "frame \(shown)")
                    for cue in cues.cues { heard.insert(cue.id) }
                    pulses += cues.pulses.count
                    at += 1
                }
                tick += 1
            }
        }
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertEqual(shown, ref.loops.frames)
        XCTAssertEqual(at, ref.loops.rows.count, "every frame that sounds")
        XCTAssertTrue(heard.isSuperset(of: ["tick", "lift", "loss", "bank", "rank"]), "\(heard)")
        // (the bank at the stand pulses the controller once; the rank it brings, the career's, twice: pad.mjs PULSES.rank)
        XCTAssertEqual(pulses, 3, "the bank's pulse and the new rank's two beats")
    }

    func testRowsReadAsTheBridgePacksThem() {
        let cues = LoopCues(packed: [0, 3, 2, 0.031, 0, 1, 0, 40, 0.04, 0.18, 0, 0, 5, 0, 0])
        XCTAssertEqual(cues.cues.map(\.clip), ["bank-2", "tick-5"])
        XCTAssertEqual(cues.cues[0].delay, 0.031)
        XCTAssertEqual(cues.pulses.count, 1)
        XCTAssertEqual(cues.pulses[0].at, 0)
        XCTAssertEqual(cues.pulses[0].pulse, RumblePulse(duration: 40, strong: 0.04, weak: 0.18))
        // (pad.mjs PULSES.bank: a light buzz on the fast motor, the right handle's)
        XCTAssertEqual(cues.pulses[0].pulse.motors.map(\.leftHandle), [true, false])
        XCTAssertEqual(cues.pulses[0].pulse.motors.map(\.seconds), [0.04, 0.04])
        var joined = LoopCues()
        XCTAssertTrue(joined.isEmpty)
        joined.append(cues)
        joined.append(LoopCues(packed: [0, 2, 1, 0, 0]))
        XCTAssertEqual(joined.cues.map(\.clip), ["bank-2", "tick-5", "loss-1"])
        // (an unknown cue number, a pulse of no length and a short row are left out)
        XCTAssertTrue(LoopCues(packed: [0, 99, 1, 0, 0, 1, 0, 0, 0.1, 0.1, 0, 1]).isEmpty)
    }

    func testTheGuidedCabAtTheStartHearsNothing() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        // (the guided cab at the wheel from the Ferry Building, no chain yet: nothing sounds, frame after frame)
        for _ in 0..<120 {
            _ = core.step(DriveCoreTests.input([2, 0, 1, 0, 0, 0]))
            XCTAssertTrue(core.loopCues(dt: 1.0 / 90, silent: false, paused: false).isEmpty)
        }
    }
}
