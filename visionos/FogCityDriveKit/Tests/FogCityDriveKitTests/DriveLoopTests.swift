import XCTest
import simd
@testable import FogCityDriveKit

/// The loop the app runs every displayed frame (DriveLoop), with the real drive core and slice:
/// the game's 60 Hz tick under the headset's display clock, looking never steering, pause and
/// resume, recoveries behind a fade, the finish and the unattended restart, Bay FM's host and the
/// dashboard. (The app only turns its output into entity transforms, overlays and sound.)
final class DriveLoopTests: XCTestCase {
    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    /// `clips`: hand the core Bay FM's recorded lines and their lengths from the scene, as the app
    /// does (DriveSession); without, every line runs as a caption for its spoken length.
    func makeLoop(clips: Bool = false) throws -> DriveLoop {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        if clips { core.bayFmClips(try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).audio.guideSeconds ?? [:]) }
        return DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye)
    }

    /// Each line the host started in an output: the radio's clock it starts at and the recording.
    static func starts(_ out: DriveLoop.Output) -> [(at: Double, clip: BayFm.Call.Clip)] {
        var found: [(at: Double, clip: BayFm.Call.Clip)] = []
        for c in out.radio?.calls ?? [] where c.node == "source" && c.call == "start" {
            if let clip = c.clip { found.append((at: c.at, clip: clip)) }
        }
        return found
    }

    /// Assisted driving at the middle pace (13.41 m/s), as the unattended simulator run drives.
    static func cruising() -> DriveLoop.Inputs {
        var inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        inputs.assist.moving = true
        inputs.assist.pace = 1
        return inputs
    }

    @discardableResult
    func run(_ loop: DriveLoop, seconds: Double, dt: Double = display, inputs: DriveLoop.Inputs) -> Int {
        var ticks = 0
        for _ in 0..<Int((seconds / dt).rounded()) { ticks += loop.update(dt: dt, inputs: inputs).ticks }
        return ticks
    }

    func testTheDisplayClockRunsTheGamesSixtyHertzTick() throws {
        let loop = try makeLoop()
        let ticks = run(loop, seconds: 10, inputs: Self.cruising())
        XCTAssertLessThanOrEqual(abs(ticks - 600), 1, "10 s at 90 Hz is 600 game ticks, ran \(ticks)")
        XCTAssertEqual(loop.core.frame.tick, ticks)
        XCTAssertEqual(loop.phase, .driving)
        // the core in Node: 600 assisted ticks from the grid reach route metre 167.07 at 13.33 m/s (Dec 30's game)
        XCTAssertEqual(loop.core.frame.routeS, 167, accuracy: 3)
        XCTAssertEqual(loop.core.frame.speed, 13.3, accuracy: 0.3)
    }

    func testLookingAroundNeverSteers() throws {
        let still = try makeLoop(), looking = try makeLoop()
        let inputs = Self.cruising()
        var turning = inputs
        for i in 0..<540 {
            // the head swings ±100° and bobs while the other run keeps still
            let yaw = Float(sin(Double(i) * 0.05) * 1.75)
            var head = simd_float4x4(simd_quatf(angle: yaw, axis: SIMD3(0, 1, 0)) * simd_quatf(angle: 0.3 * sin(Float(i) * 0.11), axis: SIMD3(1, 0, 0)))
            head.columns.3 = SIMD4(0.2 * sin(Float(i) * 0.07), 1.2, 0.1, 1)
            turning.head = head
            let a = still.update(dt: Self.display, inputs: inputs)
            let b = looking.update(dt: Self.display, inputs: turning)
            XCTAssertEqual(a.frame, b.frame, "frame \(i)")
            XCTAssertEqual(a.pose, b.pose, "frame \(i)")
        }
    }

    func testTheHorizonStaysLevelWhileDriving() throws {
        for reduceMotion in [false, true] {
            let loop = try makeLoop()
            var inputs = Self.cruising()
            inputs.reduceMotion = reduceMotion
            for _ in 0..<Int(30 / Self.display) {
                let out = loop.update(dt: Self.display, inputs: inputs)
                // the world turns about the vertical and slides: its up axis stays up
                let up = out.rig.world.columns.1
                XCTAssertEqual(up.y, 1, accuracy: 1e-5)
                XCTAssertEqual(abs(up.x) + abs(up.z), 0, accuracy: 1e-5)
            }
        }
    }

    func testRecenterTakesTheHeadPoseOrTheSeatedDefault() throws {
        let loop = try makeLoop()
        var inputs = Self.cruising()
        var head = simd_float4x4(simd_quatf(angle: 0.5, axis: SIMD3(0, 1, 0)))
        head.columns.3 = SIMD4(0.1, 1.3, -0.2, 1)
        inputs.head = head
        _ = loop.update(dt: Self.display, inputs: inputs)
        XCTAssertTrue(loop.recentered)
        XCTAssertEqual(loop.calibration, RigCalibration.from(head: head), "the first tracked pose centres the seat")
        var moved = simd_float4x4(simd_quatf(angle: -0.8, axis: SIMD3(0, 1, 0)))
        moved.columns.3 = SIMD4(0.3, 1.2, 0, 1)
        inputs.head = moved
        _ = loop.update(dt: Self.display, inputs: inputs)
        XCTAssertEqual(loop.calibration, RigCalibration.from(head: head), "looking away keeps the seat where it was")
        _ = loop.update(dt: Self.display, inputs: inputs, commands: [.recenter])
        XCTAssertEqual(loop.calibration, RigCalibration.from(head: moved))
        inputs.head = nil
        _ = loop.update(dt: Self.display, inputs: inputs, commands: [.recenter])
        XCTAssertEqual(loop.calibration, .seated, "untracked: the seated default")
    }

    func testPauseHoldsTheDriveAndResumePicksItUp() throws {
        let loop = try makeLoop()
        let inputs = Self.cruising()
        run(loop, seconds: 2, inputs: inputs)
        let paused = loop.update(dt: Self.display, inputs: inputs, commands: [.togglePause])
        XCTAssertEqual(paused.phase, .paused)
        XCTAssertTrue(paused.phaseChanged)
        XCTAssertEqual(paused.ticks, 0)
        XCTAssertEqual(paused.vignette, 0)
        let held = loop.core.frame
        for _ in 0..<90 {
            let out = loop.update(dt: Self.display, inputs: inputs)
            XCTAssertEqual(out.ticks, 0)
            XCTAssertFalse(out.phaseChanged)
            XCTAssertNil(out.radio, "the radio's clock holds: the host asks nothing")
        }
        // a long hitch while paused (the app in the background) runs nothing either
        XCTAssertEqual(loop.update(dt: 3, inputs: inputs).ticks, 0)
        XCTAssertEqual(loop.core.frame, held)
        let resumed = loop.update(dt: Self.display, inputs: inputs, commands: [.resume])
        XCTAssertEqual(resumed.phase, .driving)
        XCTAssertTrue(resumed.phaseChanged)
        let ticks = resumed.ticks + run(loop, seconds: 1 - Self.display, inputs: inputs)
        XCTAssertLessThanOrEqual(abs(ticks - 60), 1, "no catch-up burst after the pause: \(ticks) ticks")
        // (Node: the third second from the grid covers 10.3 m, Ride Along's driver still easing up to its pace)
        XCTAssertGreaterThan(loop.core.frame.routeS, held.routeS + 8)
        // the pause button toggles
        XCTAssertEqual(loop.update(dt: Self.display, inputs: inputs, commands: [.togglePause]).phase, .paused)
        XCTAssertEqual(loop.update(dt: Self.display, inputs: inputs, commands: [.togglePause]).phase, .driving)
    }

    func testRecoverPutsTheCarBackBehindAFade() throws {
        let loop = try makeLoop()
        let inputs = Self.cruising()
        run(loop, seconds: 3, inputs: inputs)
        XCTAssertEqual(loop.update(dt: Self.display, inputs: inputs).fade, 0, "the opening fade is gone")
        var out = loop.update(dt: Self.display, inputs: inputs, commands: [.recover])
        XCTAssertGreaterThanOrEqual(out.fade, 0.6)
        XCTAssertEqual(Int(out.frame[.recoveries]), 1)
        var events = out.events
        for _ in 0..<3 where !events.contains(where: { $0.type == "recover" }) {
            out = loop.update(dt: Self.display, inputs: inputs)
            events += out.events
        }
        XCTAssertTrue(events.contains { $0.type == "recover" }, "the core reports the recovery")
        XCTAssertEqual(out.fade, 1, "full black while the car is moved")
        run(loop, seconds: 1, inputs: inputs)
        XCTAssertEqual(loop.update(dt: Self.display, inputs: inputs).fade, 0, "and back within a second")
        // nothing to recover while paused
        _ = loop.update(dt: Self.display, inputs: inputs, commands: [.togglePause])
        let paused = loop.update(dt: Self.display, inputs: inputs, commands: [.recover])
        XCTAssertEqual(Int(paused.frame[.recoveries]), 1)
    }

    /// Bay FM's host as the game's radio runs it (core/bay-fm.mjs): the start is inside the Ferry
    /// Building's 220 m, so its line starts in the first frames, the music ducks under it and comes
    /// back when it ends, the caption shows the place and the line, and the game's one voice budget
    /// keeps the next line 90 s off.
    func testBayFmsHostTalksAsTheGamesRadioDoes() throws {
        let loop = try makeLoop(clips: true)
        let inputs = Self.cruising()
        var music = BayFm.Level(0.55)
        var starts: [(at: Double, clip: BayFm.Call.Clip)] = []
        var ended: Double?
        var caption: BayFm.Caption?, captionGone = false
        for _ in 0..<Int(60 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            for c in out.radio?.calls ?? [] {
                if c.node == "music" { music.apply(c) }
                if c.node == "source", c.call == "ended" { ended = c.at }
            }
            starts += Self.starts(out)
            if let hud = out.hud {
                if caption == nil { caption = hud.guide } else if hud.guide == nil { captionGone = true }
            }
        }
        let first = try XCTUnwrap(starts.first, "a line in the first minute")
        XCTAssertEqual(first.clip, BayFm.Call.Clip(host: "a", id: "ferry-building"))
        XCTAssertLessThan(first.at, 0.2, "at once: the radio's clock \(first.at)")
        XCTAssertEqual(caption?.title, "BAY FM · FERRY BUILDING")
        XCTAssertTrue(caption?.text.hasPrefix("The Ferry Building opened in 1898.") ?? false, caption?.text ?? "no caption")
        // (radio-host.mjs: the music to .16 with a .035 s time constant under the line, back to .55 with .22 after)
        XCTAssertEqual(music.value(at: first.at + 1), 0.16, accuracy: 1e-3)
        let end = try XCTUnwrap(ended, "the line plays out")
        XCTAssertEqual(end - first.at, 11.44, accuracy: 0.01, "the recording's length as the game decodes it")
        XCTAssertEqual(music.value(at: end + 2), 0.55, accuracy: 1e-3)
        XCTAssertTrue(captionGone, "the caption goes with the line")
        XCTAssertEqual(starts.count, 1, "the game's voice budget: one line in 90 s")
    }

    /// A restart puts the cab back on the grid; the radio plays on as the game's does across races,
    /// and its guide tells each place once.
    func testRestartGoesBackToTheGridAndTheRadioPlaysOn() throws {
        let loop = try makeLoop(clips: true)
        let inputs = Self.cruising()
        var starts: [String] = []
        for _ in 0..<Int(3 / Self.display) { starts += Self.starts(loop.update(dt: Self.display, inputs: inputs)).map { $0.clip.id } }
        XCTAssertEqual(starts, ["ferry-building"])
        let out = loop.update(dt: Self.display, inputs: inputs, commands: [.restart])
        XCTAssertTrue(out.restarted)
        XCTAssertEqual(out.phase, .driving)
        XCTAssertEqual(out.fade, 1)
        XCTAssertLessThanOrEqual(loop.core.frame.tick, 1)
        XCTAssertEqual(loop.core.frame.routeS, 48, accuracy: 1, "the opening grid")
        XCTAssertNotNil(out.hud)
        for _ in 0..<Int(30 / Self.display) { starts += Self.starts(loop.update(dt: Self.display, inputs: inputs)).map { $0.clip.id } }
        XCTAssertEqual(starts, ["ferry-building"], "the Ferry Building's line is not told again")
    }

    /// The whole assisted drive, as the unattended simulator run does it: Ferry Building to Marina
    /// Boulevard along the opening course, pulling up past the line, then a fresh start a second later.
    func testAnUnattendedDriveFinishesAtMarinaBoulevardAndStartsAgain() throws {
        let loop = try makeLoop(clips: true)
        loop.autodrive = true
        let slice = loop.slice
        let inputs = Self.cruising()
        let dt = 1.0 / 30
        var cues: [(time: Double, id: String)] = []
        var finishedAt: Double?, restartedAt: Double?
        var finishHUD: DriveHUD?
        var maxMph = 0
        var sights = Set<String>()
        var first: DriveHUD?
        for _ in 0..<Int(480 / dt) {
            let out = loop.update(dt: dt, inputs: inputs)
            if out.restarted { restartedAt = loop.time; break }
            for start in Self.starts(out) { cues.append((time: start.at, id: start.clip.id)) }
            if let hud = out.hud {
                if first == nil { first = hud }
                maxMph = max(maxMph, hud.speedMph)
                if let s = hud.sight { sights.insert(s) }
                if out.phase == .finished { finishHUD = hud }
            }
            if out.phaseChanged, out.phase == .finished { finishedAt = loop.time }
            XCTAssertEqual(out.rig.world.columns.1.y, 1, accuracy: 1e-5)
        }
        let finish = try XCTUnwrap(finishedAt, "the assisted driver pulls up past the finish")
        // Node: the core is past the line after 22,367 ticks (372.8 s) and the cab stops about a second on
        // (Dec 30's game; JavaScriptCore's loop: 373.9 s)
        XCTAssertEqual(finish, 373.9, accuracy: 4)
        let restart = try XCTUnwrap(restartedAt, "an unattended run starts again")
        XCTAssertEqual(restart - finish, 1, accuracy: 0.1)
        XCTAssertLessThanOrEqual(loop.core.frame.tick, 2)

        // Bay FM's host: from the Ferry Building on, each line once, never two within the game's
        // voice budget of 90 s (times on the radio's clock)
        XCTAssertGreaterThanOrEqual(cues.count, 3, "\(cues)")
        XCTAssertEqual(cues.first?.id, "ferry-building")
        XCTAssertEqual(Set(cues.map(\.id)).count, cues.count)
        for (a, b) in zip(cues, cues.dropFirst()) { XCTAssertGreaterThanOrEqual(b.time - a.time, 90 - 1e-6, "\(cues)") }

        // the dashboard
        let opening = try XCTUnwrap(first)
        XCTAssertTrue(opening.toFinish.hasPrefix(slice.drive.finishName + " ") && opening.toFinish.hasSuffix(" mi"), opening.toFinish)
        XCTAssertEqual(Double(maxMph), 30, accuracy: 2, "13.41 m/s is 30 mph")
        XCTAssertEqual(finishHUD?.toFinish, slice.drive.finishName)
        XCTAssertLessThanOrEqual(finishHUD?.speedMph ?? 99, 1, "stopped")
        XCTAssertGreaterThanOrEqual(sights.count, (slice.drive.sights?.count ?? 0) - 1, "\(sights)")
    }
}
