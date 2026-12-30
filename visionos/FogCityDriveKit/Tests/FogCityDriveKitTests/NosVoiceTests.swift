import XCTest
@testable import FogCityDriveKit

/// The NOS's own sound: the game's nos-sound.mjs in JavaScriptCore as in Node along the NOS reference's
/// street drive (visionos/tools/export-reference.mjs exportNosReference: bursts, a queued press, a
/// pause part way through a burst, dry presses; visionos/tests/nos-voice.spec-node.mjs holds the core
/// to the game's own module), Bay FM's dip under each bang, and the kit's mixer playing the sounds.
final class NosVoiceTests: XCTestCase {
    struct Reference: Decodable {
        struct Stretch: Decodable { var frames: Int; var pad: [Double]? }
        struct Voice: Decodable { var frame: Int; var tick: Int; var voice: [Double] }
        struct Dip: Decodable { var frame: Int; var calls: [BayFm.Call] }
        var layout: [String]
        var flags: Int
        var script: [Stretch]
        var frames: Int
        var ticks: Int
        var voices: [Voice]
        var dips: [Dip]
    }

    private func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-nos.json")))
    }

    func testTheLayoutIsTheCoresLayout() throws {
        let ref = try reference()
        XCTAssertEqual(ref.layout, ["bangs", "surges", "clicks", "purges", "jets", "burning", "jetDelay"])
        XCTAssertEqual(ref.layout.count, NosVoice.count)
        let last = try XCTUnwrap(NosVoice(packed: ref.voices[ref.voices.count - 1].voice))
        XCTAssertEqual(last.packed, ref.voices[ref.voices.count - 1].voice, "unpacked and packed again")
        XCTAssertNil(NosVoice(packed: [1, 2]))
        // (the scene's sounds are the ones the mixer plays, in its order)
        let scene = try JSONSerialization.jsonObject(with: Data(contentsOf: Paths.scene.appendingPathComponent("scene.json"))) as? [String: Any]
        let nos = try XCTUnwrap((scene?["audio"] as? [String: Any])?["nos"] as? [String: String])
        XCTAssertEqual(Set(nos.keys).subtracting(["source"]), Set(NosVoice.sounds))
    }

    func testTheReferenceVoiceReplaysInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        var wanted: [Int: [Double]] = [:]
        for v in ref.voices { wanted[v.frame] = v.voice }
        var dips: [Int: [BayFm.Call]] = [:]
        for d in ref.dips { dips[d.frame] = d.calls }
        var radio = BayFmTests.radio(BayFm.Flags(rawValue: ref.flags), host: "a")
        radio.length = 240
        var frame = 0, tick = 0, compared = 0, dipped = 0
        var last: NosVoice?
        for stretch in ref.script {
            for _ in 0..<stretch.frames {
                if let pad = stretch.pad { _ = core.step(DriveCoreTests.input([0] + pad)); tick += 1 }
                radio.at = Double(frame) / 60
                let out = core.bayFm(dt: 1.0 / 60, radio: radio, running: stretch.pad != nil)
                _ = core.carVoice(dt: 1.0 / 60, silent: stretch.pad == nil)
                let got = try XCTUnwrap(core.nosVoice(dt: 1.0 / 60, silent: stretch.pad == nil), "frame \(frame)")
                if got != last {
                    let want = try XCTUnwrap(wanted[frame], "frame \(frame): the voice changed where the reference's did not: \(got)")
                    compared += 1
                    for (k, (g, w)) in zip(got.packed, want).enumerated() {
                        XCTAssertEqual(g, w, accuracy: 1e-9, "frame \(frame): number \(k)")
                    }
                }
                last = got
                let steps = (out?.calls ?? []).filter { $0.node == "step" }
                if let want = dips[frame] {
                    dipped += 1
                    XCTAssertEqual(steps.count, want.count, "frame \(frame)")
                    for (g, w) in zip(steps, want) {
                        XCTAssertEqual(g.call, w.call)
                        XCTAssertEqual(g.value ?? -1, w.value ?? -1, accuracy: 1e-9)
                        XCTAssertEqual(g.at, w.at, accuracy: 1e-9)
                        XCTAssertEqual(g.tau ?? -1, w.tau ?? -1, accuracy: 1e-12)
                    }
                } else {
                    XCTAssertTrue(steps.isEmpty, "frame \(frame): a dip the reference has not")
                }
                frame += 1
            }
        }
        XCTAssertEqual(frame, ref.frames)
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertEqual(compared, ref.voices.count, "every change compared")
        XCTAssertEqual(dipped, ref.dips.count)
        let end = try XCTUnwrap(last)
        XCTAssertGreaterThanOrEqual(end.bangs, 3)
        XCTAssertGreaterThanOrEqual(end.surges, 1, "the queued burst's surge")
        XCTAssertGreaterThanOrEqual(end.clicks, 1, "a press on the empty meter")
        XCTAssertGreaterThan(end.jets, end.bangs, "the paused burst's jet started again")
    }

    // MARK: the mixer

    /// Six stereo sounds: each one-shot a run of its own constant (1, 2, 3, 4 ... on the left, negated on
    /// the right) `frames` long, the jet's start 0.5 and its loop 0.25.
    private func mixer(frames: Int = 100, attack: Int = 50, loop: Int = 20, rate: Double = 1000) -> NosMixer {
        var sounds: [[[Float]]] = []
        for i in 0..<NosVoice.oneShots { sounds.append([Array(repeating: Float(i + 1), count: frames), Array(repeating: -Float(i + 1), count: frames)]) }
        sounds.append([Array(repeating: 0.5, count: attack), Array(repeating: 0.5, count: attack)])
        sounds.append([Array(repeating: 0.25, count: loop), Array(repeating: 0.25, count: loop)])
        return NosMixer(sounds: sounds, clipRate: rate, sampleRate: rate)
    }

    private func render(_ m: NosMixer, _ n: Int) -> (left: [Float], right: [Float]) {
        var left = [Float](repeating: 0, count: n), right = [Float](repeating: 0, count: n)
        left.withUnsafeMutableBufferPointer { l in
            right.withUnsafeMutableBufferPointer { r in
                m.render(frames: n, left: l.baseAddress!, right: r.baseAddress!)
            }
        }
        return (left, right)
    }

    func testWhatWasMadeBeforeTheFirstVoiceIsNotPlayed() {
        let m = mixer()
        m.set(NosVoice(bangs: 2, surges: 1, clicks: 3, purges: 2, jets: 2))
        let out = render(m, 10)
        XCTAssertEqual(out.left, Array(repeating: 0, count: 10))
        XCTAssertEqual(m.playing, 0)
    }

    func testEachNewOneShotPlaysFromItsFirstFrame() {
        let m = mixer()
        m.set(NosVoice())
        _ = render(m, 4)
        m.set(NosVoice(bangs: 1, clicks: 1))
        let out = render(m, 10)
        // (the bang's 1 and the click's 3, from the first sample; the right channel its own)
        XCTAssertEqual(out.left[0], 4, accuracy: 1e-6)
        XCTAssertEqual(out.right[0], -4, accuracy: 1e-6)
        XCTAssertEqual(m.playing, 2)
        // (played out after its 100 frames)
        _ = render(m, 95)
        XCTAssertEqual(m.playing, 0)
        // (the same counts again start nothing)
        m.set(NosVoice(bangs: 1, clicks: 1))
        XCTAssertEqual(render(m, 5).left, Array(repeating: 0, count: 5))
    }

    func testTheJetWaitsItsDelayThenRunsIntoItsLoop() {
        let m = mixer()
        m.set(NosVoice())
        _ = render(m, 1)
        m.set(NosVoice(bangs: 1, jets: 1, burning: true, jetDelay: 0.005))
        let out = render(m, 200)
        // (the bang's 1 at once; the jet's 0.5 from 5 ms on, its 50 frames, then its loop's 0.25 round and round)
        XCTAssertEqual(out.left[0], 1, accuracy: 1e-6)
        XCTAssertEqual(out.left[4], 1, accuracy: 1e-6)
        XCTAssertEqual(out.left[6], 1.5, accuracy: 1e-6)
        XCTAssertEqual(out.left[30], 1.5, accuracy: 1e-6)
        XCTAssertEqual(out.left[80], 1.25, accuracy: 1e-6)
        XCTAssertEqual(out.left[120], 0.25, accuracy: 1e-6)
        XCTAssertEqual(out.left[199], 0.25, accuracy: 1e-6)
    }

    func testAJetThatNoLongerBurnsFadesAndStops() {
        let rate = 1000.0
        let m = mixer(rate: rate)
        m.set(NosVoice())
        _ = render(m, 1)
        m.set(NosVoice(jets: 1, burning: true))
        _ = render(m, 100)
        m.set(NosVoice(purges: 1, jets: 1, burning: false))
        let out = render(m, 400)
        // (the purge's 4 plays; the jet's loop falls as setTargetAtTime(0, t, 0.05) and is gone 0.35 s on)
        let fall = exp(-1 / (NosVoice.fadeTau * rate))
        XCTAssertEqual(Double(out.left[0]), 4 + 0.25 * fall, accuracy: 1e-5)
        XCTAssertEqual(Double(out.left[49]), 4 + 0.25 * pow(fall, 50), accuracy: 1e-5)
        XCTAssertEqual(out.left[340], 0, accuracy: 1e-3)
        XCTAssertEqual(m.playing, 0, "stopped NosVoice.stopAfter on")
    }

    func testANewJetPlaysBesideTheOneThatFades() {
        let m = mixer()
        m.set(NosVoice())
        _ = render(m, 1)
        m.set(NosVoice(jets: 1, burning: true))
        _ = render(m, 100)
        m.set(NosVoice(jets: 1, burning: false))
        _ = render(m, 10)
        m.set(NosVoice(jets: 2, burning: true))
        let out = render(m, 1)
        XCTAssertEqual(m.playing, 2)
        // (the new jet's start, 0.5, over the old one's fading loop)
        XCTAssertGreaterThan(out.left[0], 0.5)
        XCTAssertLessThan(out.left[0], 0.75)
    }
}
