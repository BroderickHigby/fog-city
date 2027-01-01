import XCTest
@testable import FogCityDriveKit

/// The cab's own sound: the game's car-sound.mjs in JavaScriptCore as in Node along Bay FM's
/// reference drive (visionos/tools/export-reference.mjs exportBayFmReference records it after the
/// radio each frame; visionos/tests/car-voice.spec-node.mjs holds the core to the game's graph),
/// and the kit's mixer playing the loops as Web Audio plays them.
final class CarVoiceTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Stretch: Decodable { var frames: Int; var flags: Int; var host: String; var held: Bool; var song: Double; var songAt: Double }
        struct Layout: Decodable { var loops: [String]; var stride: Int; var chain: Int; var length: Int }
        struct Voice: Decodable { var frame: Int; var voice: [Double] }
        struct Voices: Decodable { var layout: Layout; var voices: [Voice] }
        var clips: [String: [String: Double]]
        var drive: [Step]
        var script: [Stretch]
        var frames: Int
        var ticks: Int
        var carVoice: Voices
    }

    func testTheLayoutIsTheCoresLayout() throws {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-bay-fm.json")))
        XCTAssertEqual(ref.carVoice.layout.loops, CarVoice.clips)
        XCTAssertEqual(ref.carVoice.layout.stride, CarVoice.stride)
        XCTAssertEqual(ref.carVoice.layout.chain, CarVoice.chainCount)
        XCTAssertEqual(ref.carVoice.layout.length, CarVoice.count)
        let voice = try XCTUnwrap(CarVoice(packed: ref.carVoice.voices[ref.carVoice.voices.count / 2].voice))
        XCTAssertEqual(voice.packed, ref.carVoice.voices[ref.carVoice.voices.count / 2].voice, "unpacked and packed again")
        XCTAssertNil(CarVoice(packed: [1, 2, 3]))
    }

    func testTheReferenceVoiceReplaysInJavaScriptCore() throws {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-bay-fm.json")))
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        core.bayFmClips(ref.clips)
        var inputs: [DriveInput] = []
        for step in ref.drive { inputs += Array(repeating: DriveCoreTests.input(step.call), count: step.ticks) }
        XCTAssertEqual(inputs.count, ref.ticks)
        var wanted: [Int: [Double]] = [:]
        for v in ref.carVoice.voices { wanted[v.frame] = v.voice }
        var tick = 0, frame = 0, compared = 0
        var played = Set<Int>(), silentHeld = 0, ducked = 0, underMusic = 0
        for stretch in ref.script {
            let flags = BayFm.Flags(rawValue: stretch.flags)
            var radio = BayFmTests.radio(flags, host: stretch.host)
            radio.length = stretch.song
            for i in 0..<stretch.frames {
                if !stretch.held { _ = core.step(inputs[tick]); tick += 1 }
                radio.at = stretch.song > 0 ? stretch.songAt + Double(i) / 60 : 0
                _ = core.bayFm(dt: 1.0 / 60, radio: radio, running: flags.contains(.running))
                let got = try XCTUnwrap(core.carVoice(dt: 1.0 / 60, silent: stretch.held), "frame \(frame)")
                if let want = wanted[frame] {
                    compared += 1
                    let packed = got.packed
                    XCTAssertEqual(packed.count, want.count, "frame \(frame)")
                    for (k, (g, w)) in zip(packed, want).enumerated() {
                        // (a loop's rate follows the car's speed, the physics' own sum over the drive, where
                        // JavaScriptCore's transcendentals differ from V8's in the last bits: the motor's and the
                        // road's rates by about 4e-7 of themselves round frame 2,450 on an Intel Mac with macOS 26,
                        // and by up to 1e-5 with macOS 15 or on Apple silicon, the headset's kind of chip, whose
                        // system maths JavaScriptCore calls: under a fiftieth of a cent of pitch)
                        let rate = k < CarVoice.clips.count * CarVoice.stride && k % CarVoice.stride == 2
                        XCTAssertEqual(g, w, accuracy: (rate ? 5e-5 : 1e-9) * max(1, abs(w)), "frame \(frame): number \(k)")
                    }
                }
                for (k, loop) in got.loops.enumerated() where loop.level > 0 { played.insert(k) }
                if stretch.held, got.drive == 0, got.loops.allSatisfy({ $0.level == 0 }) { silentHeld += 1 }
                // (under a line on air: ENGINE_DUCKED, and the host's voice is the radio heard too, so .78 x .6)
                if abs(got.bus - 0.78 * 0.6) < 1e-12 { ducked += 1 }
                if abs(got.bus - 0.78) < 1e-12 { underMusic += 1 }
                frame += 1
            }
        }
        XCTAssertEqual(frame, ref.frames)
        XCTAssertEqual(compared, ref.carVoice.voices.count, "every recorded frame compared")
        XCTAssertTrue(played.contains(0) && played.contains(1), "the motor and the road played")
        XCTAssertGreaterThan(silentHeld, 200, "paused, the drive is silent")
        XCTAssertGreaterThan(ducked, 60, "the car steps back under the host's lines")
        XCTAssertGreaterThan(underMusic, 60, "and under Bay FM's music")
    }

    // MARK: the mixer

    /// A mixer of one loop (the motor's place) of `clip`, the drive and bus at 1 at once.
    func mixer(_ clip: [Float], rate: Double = 48_000) -> CarLoopMixer {
        CarLoopMixer(clips: [clip, [], [], []], clipRate: rate, sampleRate: rate)
    }

    func voice(level: Double, levelTau: Double = 0, rate: Double = 1, rateTau: Double = 0, take: Int = 1, drive: Double = 1, bus: Double = 1) -> CarVoice {
        var v = CarVoice(drive: drive, driveTau: 0, bus: bus, busTau: 0)
        v.loops[0] = CarVoice.Loop(level: level, levelTau: levelTau, rate: rate, rateTau: rateTau, take: take)
        return v
    }

    func render(_ m: CarLoopMixer, _ frames: Int) -> [Float] {
        var out = [Float](repeating: 0, count: frames)
        out.withUnsafeMutableBufferPointer { m.render(frames: frames, into: $0.baseAddress!) }
        return out
    }

    func testALevelFollowsItsTargetAsSetTargetAtTimeDoes() {
        let m = mixer(Array(repeating: 1, count: 4800))
        m.set(voice(level: 0.5, levelTau: 0.045))
        let out = render(m, 4800)
        // (v(n) = target (1 - e^(-n / (tau rate))), from 0 at the take's first sample)
        for n in [1, 100, 2160, 4799] {
            let want = 0.5 * (1 - exp(-Double(n + 1) / (0.045 * 48_000)))
            XCTAssertEqual(Double(out[n]), want, accuracy: 1e-5, "sample \(n)")
        }
    }

    func testARateReadsTheClipFasterAndALoopWraps() {
        let ramp = (0..<100).map { Float($0) }
        let m = mixer(ramp)
        m.set(voice(level: 1, rate: 2))
        let out = render(m, 120)
        XCTAssertEqual(out[0], 0)
        XCTAssertEqual(out[10], 20)
        XCTAssertEqual(out[49], 98)
        XCTAssertEqual(out[50], 0, "round to its first frame")
        XCTAssertEqual(out[60], 20)
        // (between frames, read between them)
        let half = mixer(ramp)
        half.set(voice(level: 1, rate: 0.5))
        let slow = render(half, 4)
        XCTAssertEqual(slow, [0, 0.5, 1, 1.5])
    }

    func testANewTakeStartsTheLoopAgainFromItsFirstFrameAtLevelZero() {
        let ramp = (0..<1000).map { Float($0) / 1000 }
        let m = mixer(ramp)
        m.set(voice(level: 1))
        _ = render(m, 300)
        m.set(voice(level: 1, levelTau: 0.045, take: 2))
        let out = render(m, 3)
        XCTAssertEqual(out[0], 0, "its first frame, its level from 0")
        XCTAssertLessThan(Double(out[2]), 0.002 * 0.01, "rising from 0")
    }

    func testAFadedLoopStopsAndAStoppedOneIsSilentAtOnce() {
        let m = mixer(Array(repeating: 1, count: 48_000))
        m.set(voice(level: 1))
        _ = render(m, 100)
        m.set(voice(level: 0, levelTau: 0.025))
        let fade = render(m, Int(CarVoice.stopAfter * 48_000) + 10)
        XCTAssertGreaterThan(fade[0], 0.99)
        let at = Int(0.025 * 48_000)
        XCTAssertEqual(Double(fade[at]), exp(-Double(at + 1) / (0.025 * 48_000)), accuracy: 1e-4, "fading at .025")
        XCTAssertEqual(fade.last, 0, "stopped .15 s on")
        let cut = mixer(Array(repeating: 1, count: 4800))
        cut.set(voice(level: 1))
        _ = render(cut, 100)
        cut.set(voice(level: 0, levelTau: 0))
        XCTAssertEqual(render(cut, 4), [0, 0, 0, 0], "the core says it has stopped")
    }

    func testTheDriveAndTheBusScaleTheLoops() {
        let m = CarLoopMixer(clips: [Array(repeating: 1, count: 480), [], Array(repeating: 1, count: 480), []], clipRate: 48_000, sampleRate: 48_000)
        var v = CarVoice(drive: 0.5, driveTau: 0, bus: 0.78, busTau: 0)
        v.loops[0] = CarVoice.Loop(level: 0.2, take: 1)
        v.loops[2] = CarVoice.Loop(level: 0.1, take: 1)
        m.set(v)
        let out = render(m, 2)
        // (the motor through the drive, the NOS straight into the bus)
        XCTAssertEqual(Double(out[1]), (0.2 * 0.5 + 0.1) * 0.78, accuracy: 1e-6)
        XCTAssertFalse(m.hasClips, "two loops have no clip")
    }
}
