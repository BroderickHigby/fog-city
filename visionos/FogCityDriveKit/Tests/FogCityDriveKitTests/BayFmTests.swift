import XCTest
import JavaScriptCore
@testable import FogCityDriveKit

/// Bay FM's host in JavaScriptCore as in Node (visionos/tools/export-reference.mjs
/// exportBayFmReference, which visionos/tests/bay-fm.spec-node.mjs holds call for call to the game's
/// own radio.js): the representative drive with the host's voice turned off mid-line, a pause, the
/// other host, music under the host and the sound muted mid-line. And the levels the app plays the
/// host's asks with, as Web Audio would.
final class BayFmTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Stretch: Decodable { var frames: Int; var flags: Int; var host: String; var held: Bool; var song: Double; var songAt: Double }
        struct Output: Decodable {
            var frame: Int
            var tick: Int
            var clock: Double
            var calls: [BayFm.Call]
            var line: BayFm.Line?
            var caption: BayFm.Caption?
        }
        var clips: [String: [String: Double]]
        var drive: [Step]
        var script: [Stretch]
        var frames: Int
        var ticks: Int
        var outputs: [Output]
        /// The song a drive starts on, as the game's first-song.mjs picked it for a last visit's song and a random number.
        struct FirstSong: Decodable { var last: String?; var r: Double; var index: Int }
        var titles: [String]?
        var firstSongs: [FirstSong]?
    }

    static func radio(_ flags: BayFm.Flags, host: String) -> BayFm.Radio {
        var radio = BayFm.Radio()
        radio.voice = flags.contains(.voice)
        radio.music = flags.contains(.music)
        radio.muted = flags.contains(.muted)
        radio.hidden = flags.contains(.hidden)
        radio.playing = flags.contains(.playing)
        radio.host = host
        return radio
    }

    func close(_ a: Double?, _ b: Double?, _ label: String) {
        guard let a, let b else { return XCTAssertEqual(a == nil, b == nil, label) }
        XCTAssertEqual(a, b, accuracy: 1e-9 * max(1, abs(b)), label)
    }

    func testTheFirstSongIsTheOneTheGamesRadioPicks() throws {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-bay-fm.json")))
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let titles = try XCTUnwrap(ref.titles)
        let cases = try XCTUnwrap(ref.firstSongs)
        XCTAssertGreaterThan(titles.count, 1)
        XCTAssertFalse(cases.isEmpty)
        for item in cases {
            let index = core.firstSong(titles: titles, last: item.last, random: item.r)
            XCTAssertEqual(index, item.index, "last visit \(item.last ?? "none"), random \(item.r)")
            if let last = item.last, titles.contains(last) { XCTAssertNotEqual(titles[index], last, "never the last visit's first song") }
        }
    }

    func testTheReferenceRadioReplaysInJavaScriptCore() throws {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-bay-fm.json")))
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        core.bayFmClips(ref.clips)
        var inputs: [DriveInput] = []
        for step in ref.drive { inputs += Array(repeating: DriveCoreTests.input(step.call), count: step.ticks) }
        XCTAssertEqual(inputs.count, ref.ticks)
        var got: [(frame: Int, tick: Int, out: BayFm.Frame)] = []
        var tick = 0, frame = 0
        for stretch in ref.script {
            let flags = BayFm.Flags(rawValue: stretch.flags)
            var radio = Self.radio(flags, host: stretch.host)
            radio.length = stretch.song
            for i in 0..<stretch.frames {
                if !stretch.held { _ = core.step(inputs[tick]); tick += 1 }
                radio.at = stretch.song > 0 ? stretch.songAt + Double(i) / 60 : 0
                if let out = core.bayFm(dt: 1.0 / 60, radio: radio, running: flags.contains(.running)) { got.append((frame, tick, out)) }
                frame += 1
            }
        }
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertEqual(frame, ref.frames)
        XCTAssertEqual(got.map(\.frame), ref.outputs.map(\.frame), "the frames the host asked anything in")
        for (g, want) in zip(got, ref.outputs) {
            let at = "frame \(want.frame)"
            XCTAssertEqual(g.tick, want.tick, at)
            close(g.out.clock, want.clock, "\(at): the radio's clock")
            XCTAssertEqual(g.out.line, want.line, "\(at): the line on air")
            XCTAssertEqual(g.out.caption, want.caption, "\(at): the caption")
            XCTAssertEqual(g.out.calls.count, want.calls.count, "\(at): \(g.out.calls)")
            for (c, w) in zip(g.out.calls, want.calls) {
                XCTAssertEqual([c.node, c.call], [w.node, w.call], at)
                XCTAssertEqual(c.source, w.source, at)
                XCTAssertEqual(c.clip, w.clip, at)
                close(c.at, w.at, "\(at): \(w.node) \(w.call) at")
                close(c.value, w.value, "\(at): \(w.node) \(w.call) value")
                close(c.tau, w.tau, "\(at): \(w.node) \(w.call) tau")
                close(c.seconds, w.seconds, "\(at): \(w.node) \(w.call) seconds")
            }
        }
        // (what the drive puts on air: the Ferry Building's line at once, cut by the voice turned off; the
        // other host's Alcatraz line, cut by the sound muted; and Fort Mason's to its end)
        XCTAssertEqual(got.compactMap { $0.out.line.map { "\($0.host)/\($0.id)" } }, ["a/ferry-building", "b/alcatraz-view", "b/fort-mason"])
        let calls = got.flatMap { $0.out.calls.map { "\($0.node) \($0.call)" } }
        XCTAssertTrue(calls.contains("voice cancel") && calls.contains("source stop"), "a line cut by the voice off, and one by the sound muted")
        XCTAssertEqual(calls.filter { $0 == "music join" }.count, 1, "the music back on joins the song in progress")
    }

    /// The music's level as the host moves it: a line ducks it, a fade-out of the voice, and what a
    /// cancel takes back (Web Audio's AudioParam rules).
    func testLevelsFollowWebAudiosRules() {
        var music = BayFm.Level(0.55)
        music.apply(BayFm.Call(node: "music", call: "value", at: 0, value: 1))
        music.apply(BayFm.Call(node: "music", call: "value", at: 0, value: 0.55))
        XCTAssertEqual(music.value(at: 0), 0.55)
        // ducked under a line from t = 2 with τ .035, back up from t = 13.5 with τ .22
        music.apply(BayFm.Call(node: "music", call: "target", at: 2, value: 0.16, tau: 0.035))
        music.apply(BayFm.Call(node: "music", call: "target", at: 13.5, value: 0.55, tau: 0.22))
        XCTAssertEqual(music.value(at: 1.9), 0.55)
        XCTAssertEqual(music.value(at: 2.035), 0.16 + 0.39 * exp(-1), accuracy: 1e-12)
        let ducked = 0.16 + 0.39 * exp(-11.5 / 0.035)
        XCTAssertEqual(music.value(at: 13.5), ducked, accuracy: 1e-12)
        XCTAssertEqual(music.value(at: 13.72), 0.55 + (ducked - 0.55) * exp(-1), accuracy: 1e-12)
        // settling keeps every later value
        let later = [2.5, 13.5, 13.6, 20]
        let before = later.map { music.value(at: $0) }
        var settled = music
        settled.settle(upTo: 13.6)
        for (t, v) in zip(later.dropFirst(2), before.dropFirst(2)) { XCTAssertEqual(settled.value(at: t), v, accuracy: 1e-12, "t \(t)") }

        // the voice turned off mid-line (radio-host.mjs cancel(true) at t = 95)
        var voice = BayFm.Level(0.63)
        voice.apply(BayFm.Call(node: "voice", call: "cancel", at: 95))
        voice.apply(BayFm.Call(node: "voice", call: "target", at: 95, value: 0, tau: 0.15))
        voice.apply(BayFm.Call(node: "voice", call: "set", at: 95.65, value: 0.63))
        XCTAssertEqual(voice.value(at: 95.6), 0.63 * exp(-0.6 / 0.15), accuracy: 1e-12, "faded by the stop")
        XCTAssertEqual(voice.value(at: 95.65), 0.63, "back for the next line")
        // a cancel takes back what was set from its time on
        voice.apply(BayFm.Call(node: "voice", call: "target", at: 200, value: 0, tau: 0.15))
        voice.apply(BayFm.Call(node: "voice", call: "cancel", at: 150))
        XCTAssertEqual(voice.value(at: 300), 0.63)
    }
}
