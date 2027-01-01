import XCTest
import JavaScriptCore
import simd
@testable import FogCityDriveKit

/// The tyres' marks and a controller's pulses as the web game makes them (waterfront/tire-trails.js
/// and gamepad-feedback.mjs, run by the drive core: visionos/core/tyre-marks.mjs;
/// visionos/tests/tyre-marks.spec-node.mjs holds the core's marks to an untouched copy of the game's
/// view, to the bit, and its pulses to main.js's rule). Here: the layout the bundle packs, the
/// stripe's edge, a reading kept as the game's view holds its quads, the representative drive's
/// opening under JavaScriptCore against Node's readings (Fixtures/reference-tyre-marks.json), a
/// pulse as the game asks it, and the loop handing the readings over.
final class TyreMarkTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct First: Decodable { var tick: Int; var quads: [Double] }
        struct Rumble: Decodable { var tick: Int; var duration: Double; var strongMagnitude: Double; var weakMagnitude: Double }
        var source: String
        var info: TyreMarks.Info
        var script: [Step]
        var ticks: Int
        var readings: [[Double]]
        var first: First
        var rumbles: [Rumble]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-tyre-marks.json")))
    }

    func testTheLayoutIsTheBundles() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let info = try XCTUnwrap(core.tyreMarksInfo(), "the core lays the game's marks")
        XCTAssertEqual(info.head, TyreMarks.head)
        XCTAssertEqual(info.row, TyreMarks.row)
        XCTAssertEqual(info.width, TyreMarks.row.count + 12)
        XCTAssertEqual(info.segments, 1280)
        XCTAssertEqual(info.source, "waterfront/tire-trails.js")
        XCTAssertEqual(info.imprint.width, 32)
        XCTAssertEqual(info, try reference().info)
    }

    func testTheStripesEdgeIsTheGamesGradient() throws {
        let marks = TyreMarks(info: try reference().info)
        // (the canvas's 32 texels across, each at its middle, the gradient's stops 0, .18, .81 and 1)
        XCTAssertEqual(marks.imprint(texel: 0), 22.0 / 255, accuracy: 1e-12)
        XCTAssertEqual(marks.imprint(texel: 5), 243.0 / 255, accuracy: 1e-12)
        XCTAssertEqual(marks.imprint(texel: 6), 1)
        XCTAssertEqual(marks.imprint(texel: 25), 1)
        XCTAssertEqual(marks.imprint(texel: 26), 231.0 / 255, accuracy: 1e-12)
        XCTAssertEqual(marks.imprint(texel: 31), 21.0 / 255, accuracy: 1e-12)
        let texels = marks.opacityTexels()
        XCTAssertEqual(texels.count, 32 * TyreMarks.alphaLevels)
        // (the top row is the edge at full alpha, the bottom row nothing)
        XCTAssertEqual(Array(texels[0..<32]), (0..<32).map { UInt8((marks.imprint(texel: $0) * 255).rounded()) })
        XCTAssertTrue(texels[(255 * 32)..<(256 * 32)].allSatisfy { $0 == 0 })
        // (the game's rubber at its full 0.6 reads the row of level 153, image row 102)
        XCTAssertEqual(TyreMarks.level(alpha: 0.6), 153)
        XCTAssertEqual(TyreMarks.v(alpha: 0.6), Float(153.5 / 256), accuracy: 1e-7)
        XCTAssertEqual(texels[102 * 32 + 15], 153)
        XCTAssertEqual(TyreMarks.cornerU, [0, 1, 1, 0])
        // (the rubber's colour, linear 0.025, 0.022, 0.02 as the game's vertex colour, drawn in sRGB)
        let shown = TyreMarks.sRGB(SIMD3<Float>(0.025, 0.022, 0.02))
        XCTAssertEqual(shown.x, 0.1726, accuracy: 1e-3)
        XCTAssertEqual(shown.z, 0.1518, accuracy: 1e-3)
    }

    func testAReadingKeepsTheRingAsTheGamesViewHoldsIt() throws {
        var marks = TyreMarks(info: try reference().info)
        let quad: [Double] = [3, 0.025, 0.022, 0.02, 0.6, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
        XCTAssertEqual(marks.apply([0, 1, 4, 1] + quad), [3])
        XCTAssertEqual(marks.used, 4)
        XCTAssertTrue(marks.visible)
        XCTAssertEqual(marks.quads[3]?.corners[2], SIMD3<Float>(7, 8, 9))
        XCTAssertEqual(marks.quads[3]?.alpha, 0.6)
        XCTAssertEqual(marks.drawn.map(\.n), [3])
        // (faded out: still in the ring, no longer drawn)
        var faded = quad
        faded[4] = 0
        XCTAssertEqual(marks.apply([0, 1, 4, 1] + faded), [3])
        XCTAssertTrue(marks.drawn.isEmpty)
        // (emptied: a new drive or a put-back)
        XCTAssertEqual(marks.apply([1, 0, 0, 0]), [3])
        XCTAssertNil(marks.quads[3])
        XCTAssertEqual(marks.used, 0)
        // (numbers that are not marks change nothing)
        XCTAssertNil(marks.apply([0, 1, 4, 2] + quad))
        XCTAssertNil(marks.apply([0, 1, 4, 1, 5000] + Array(quad.dropFirst())))
        XCTAssertNil(marks.quads[3])
    }

    func testTheReferenceDriveLaysTheGamesMarksUnderJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        var marks = TyreMarks(info: try XCTUnwrap(core.tyreMarksInfo()))
        var tick = 0, seen = -1.0, most = 0
        var readings: [[Double]] = [], rumbles: [(tick: Int, pulse: RumblePulse)] = []
        var first: [Double]?
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                let frame = core.step(input)
                for event in core.takeEvents() { if let pulse = RumblePulse(event) { rumbles.append((tick, pulse)) } }
                if frame[.marks] != seen {
                    seen = frame[.marks]
                    let packed = core.tyreMarks()
                    XCTAssertNotNil(marks.apply(packed), "tick \(tick): a reading of marks")
                    readings.append([Double(tick)] + packed.prefix(4) + [packed.dropFirst(4).reduce(0, +)])
                    if first == nil, packed.count > 4, packed[3] >= 4 { first = Array(packed[4..<(4 + 4 * ref.info.width)]) }
                    most = max(most, marks.drawn.count)
                }
                tick += 1
            }
        }
        print("tyre marks under JavaScriptCore: \(tick) ticks, \(readings.count) readings (Node \(ref.readings.count)), up to \(most) drawn; \(rumbles.count) pulses (Node \(ref.rumbles.count)) at ticks \(rumbles.map(\.tick))")
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertGreaterThan(most, 50, "the hand-brake turn lays a stretch of marks")
        XCTAssertEqual(readings.count, ref.readings.count)
        for (got, want) in zip(readings, ref.readings) {
            XCTAssertEqual(Array(got.prefix(5)), Array(want.prefix(5)), "the tick, emptied, shown, drawn, changed")
            XCTAssertEqual(got[5], want[5], accuracy: 1e-6 * max(1, abs(want[5])), "tick \(Int(want[0])): the quads' numbers")
        }
        let laid = try XCTUnwrap(first, "the first quads laid")
        XCTAssertEqual(laid.count, ref.first.quads.count)
        for (a, b) in zip(laid, ref.first.quads) { XCTAssertEqual(a, b, accuracy: 1e-6 * max(1, abs(b))) }
        XCTAssertEqual(rumbles.map(\.tick), ref.rumbles.map(\.tick), "the controller pulses on the same ticks")
        // (a pulse's strength comes from the sliding car's own numbers, which the two engines' sines and
        // exponentials, apart in their last bits, carry to a few parts in a hundred thousand by then on an
        // Intel Mac with macOS 26, and to about 3 in ten thousand with macOS 15 or on Apple silicon, the
        // headset's kind of chip, whose system maths JavaScriptCore calls: nothing a hand feels in a rumble)
        for (got, want) in zip(rumbles, ref.rumbles) {
            XCTAssertEqual(got.pulse.duration, want.duration)
            XCTAssertEqual(got.pulse.strong, want.strongMagnitude, accuracy: 1e-3 * max(1, abs(want.strongMagnitude)))
            XCTAssertEqual(got.pulse.weak, want.weakMagnitude, accuracy: 1e-3 * max(1, abs(want.weakMagnitude)))
        }
    }

    func testARumbleEventReadsAsTheGameAsksIt() throws {
        let text = #"[{"type":"rumble","duration":77,"strongMagnitude":0.34823960169803514,"weakMagnitude":0.12188386059431229}]"#
        let events = try JSONDecoder().decode([DriveEvent].self, from: Data(text.utf8))
        let pulse = try XCTUnwrap(RumblePulse(events[0]))
        XCTAssertEqual(pulse.duration, 77)
        XCTAssertEqual(pulse.strong, 0.34823960169803514)
        XCTAssertEqual(pulse.weak, 0.12188386059431229)
        // (the heavy motor in the left handle, the light one in the right, each for 77 ms)
        XCTAssertEqual(pulse.motors.map(\.leftHandle), [true, false])
        XCTAssertEqual(pulse.motors.map(\.intensity), [0.34823960169803514, 0.12188386059431229])
        XCTAssertEqual(pulse.motors[0].seconds, 0.077, accuracy: 1e-12)
        XCTAssertLessThan(pulse.motors[0].sharpness, pulse.motors[1].sharpness)
        XCTAssertNil(RumblePulse(DriveEvent(type: "hit")))
    }

    func testTheLoopHandsOverWhatTheMarksChanged() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: DriveLoopTests.eye)
        var marks = TyreMarks(info: try XCTUnwrap(core.tyreMarksInfo()))
        var inputs = DriveLoop.Inputs()
        inputs.mode = .controller
        var pad = PadState()
        pad.rightTrigger = 1
        var readings = 0, most = 0, emptied = 0
        for n in 0..<(60 * 6) {
            // (four seconds' run, then the hand brake and the wheel over for one)
            let slide = n >= 240 && n < 300
            pad.rightShoulder = slide ? 1 : 0
            pad.stickX = slide ? 0.8 : 0
            inputs.pad = pad
            let step = loop.advance(dt: core.info.dt, inputs: inputs, pace: .tick(away: false))
            for packed in step.marks {
                if packed.first == 1 { emptied += 1 }
                XCTAssertNotNil(marks.apply(packed))
                readings += 1
            }
            most = max(most, marks.drawn.count)
        }
        XCTAssertEqual(emptied, 1, "the first reading empties the ring")
        XCTAssertGreaterThan(readings, 10)
        XCTAssertGreaterThan(most, 50, "a hand-brake slide lays the game's marks, handed over by the loop")
    }
}
