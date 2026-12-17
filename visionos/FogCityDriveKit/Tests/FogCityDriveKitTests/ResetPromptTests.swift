import XCTest
import JavaScriptCore
@testable import FogCityDriveKit

/// The web game's reset prompt (waterfront/reset-hint: flipped, stuck in a race, off the course, and
/// how to put the car back), stepped by the drive core where main.js steps it;
/// visionos/tests/reset-hint.spec-node.mjs holds the core to the game's own view on every tick, for a
/// keyboard, a touch screen and a controller. Here: the bundle under JavaScriptCore says it in the
/// game's words on the ticks Node does (through the same bridge calls), keeps its record on the device,
/// and the loop puts it on the dashboard for the control in use.
final class ResetPromptTests: XCTestCase {
    /// A controller held still: the car is left standing on the grid after Go.
    static let still = DriveInput.pad(stickX: 0, rt: 0, lt: 0, rb: 0, rs: false)

    func testACarLeftStandingInARaceIsStuckInTheGamesWordsAndPutBack() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        try core.startRace(rivals: 1, seed: 3)
        _ = core.takeEvents()
        var shownAt: Int?, putBackAt: Int?, words: ResetHintWords?, later: ResetHintWords?
        var stores: [String] = []
        for tick in 0..<(60 * 8) {
            let frame = core.step(Self.still)
            for event in core.takeEvents() {
                if event.type == "store", event.key == "fogcity.resetHint", let text = event.text { stores.append(text) }
                if event.type == "recover", putBackAt == nil { putBackAt = tick }
            }
            if shownAt == nil, frame[.resetHint] > 0 { shownAt = tick; words = core.resetHintWords() }
            if shownAt == nil { XCTAssertNil(core.resetHintWords(), "tick \(tick): no prompt yet") }
            if tick == 299 {
                later = core.resetHintWords()
                XCTAssertEqual(frame[.resetTip], 1)
                XCTAssertEqual(frame[.resetHint], 3, "stuck")
            }
        }
        // (Node, the bundle through the same bridge calls: shown from tick 276, two seconds after Go,
        // and the car put back, rolling, at 365 as the count runs out)
        XCTAssertEqual(shownAt, 276)
        XCTAssertEqual(putBackAt, 365)
        let said = try XCTUnwrap(words)
        XCTAssertEqual(said.reason, "stuck")
        XCTAssertEqual(said.keys.title, "Press R to rejoin the race")
        XCTAssertEqual(said.pad.title, "Press D-pad ↑ to rejoin the race")
        XCTAssertEqual(said.touch.title, "Tap Reset to rejoin the race")
        XCTAssertEqual(said.keys.detail, "Stuck · auto reset in 1.5 s")
        XCTAssertEqual(said.pad.tip, "Tip: D-pad ↑ puts the car back on the course, rolling, any time.")
        XCTAssertEqual(said.touch.tip, "Tip: Reset puts the car back on the course, rolling (also in the Menu).")
        XCTAssertTrue(said.tip)
        XCTAssertEqual(later?.keys.detail, "Stuck · auto reset in 1.1 s")
        // (the device's record: one prompt has carried the tip)
        XCTAssertEqual(stores, [#"{"shown":1}"#])
    }

    func testWhatTheDeviceKeptHoldsBackTheTip() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        core.keep(["fogcity.resetHint": #"{"shown":3}"#])
        try core.startRace(rivals: 1, seed: 3)
        var stored = false
        for _ in 0..<300 {
            _ = core.step(Self.still)
            stored = stored || core.takeEvents().contains { $0.type == "store" && $0.key == "fogcity.resetHint" }
        }
        let said = try XCTUnwrap(core.resetHintWords(), "stuck since tick 276")
        XCTAssertFalse(said.tip, "three prompts have carried the tip on this device")
        XCTAssertEqual(core.frame[.resetTip], 0)
        XCTAssertFalse(stored)
    }

    func testThePromptIsWordedForTheControlInUse() throws {
        let text = #"{"reason":"off","keys":{"title":"Press R to reset","detail":"Off the course · auto reset in 3.0 s","tip":"Tip: R"},"touch":{"title":"Tap Reset to reset","detail":"Off the course · auto reset in 3.0 s","tip":"Tip: Reset"},"pad":{"title":"Press D-pad ↑ to reset","detail":"Off the course · auto reset in 3.0 s","tip":"Tip: D-pad ↑"},"tip":true}"#
        var words = try JSONDecoder().decode(ResetHintWords.self, from: Data(text.utf8))
        let keys = ResetPrompt(words, device: .keys), touch = ResetPrompt(words, device: .touch), pad = ResetPrompt(words, device: .pad)
        XCTAssertEqual(keys.title, "Press R to reset")
        XCTAssertFalse(keys.button)
        XCTAssertEqual(keys.tip, "Tip: R")
        // (on a touch screen the game's prompt is a Reset button, its title not shown)
        XCTAssertTrue(touch.button)
        XCTAssertEqual(touch.tip, "Tip: Reset")
        XCTAssertEqual(pad.title, "Press D-pad ↑ to reset")
        XCTAssertEqual(pad.detail, "Off the course · auto reset in 3.0 s")
        words.tip = false
        XCTAssertNil(ResetPrompt(words, device: .pad).tip)
    }

    func testTheLoopPutsThePromptOnTheDashboardAndKeepsItsRecord() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: DriveLoopTests.eye, plan: .race(rivals: 1, seed: 3))
        var inputs = DriveLoop.Inputs()
        inputs.mode = .controller
        inputs.pad = PadState()
        var prompt: ResetPrompt?
        for _ in 0..<(60 * 8) {
            let step = loop.advance(dt: core.info.dt, inputs: inputs, pace: .tick(away: false))
            if let shown = step.hud?.reset { prompt = shown; break }
        }
        let shown = try XCTUnwrap(prompt, "the dashboard says the car is stuck")
        XCTAssertEqual(shown.title, "Press D-pad ↑ to rejoin the race")
        XCTAssertTrue(shown.detail.hasPrefix("Stuck · auto reset in "))
        XCTAssertFalse(shown.button)
        XCTAssertEqual(shown.tip, "Tip: D-pad ↑ puts the car back on the course, rolling, any time.")
        XCTAssertEqual(loop.kept["fogcity.resetHint"], #"{"shown":1}"#)
    }
}
