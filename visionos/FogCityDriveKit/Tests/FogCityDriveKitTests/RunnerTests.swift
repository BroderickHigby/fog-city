import XCTest
import simd
@testable import FogCityDriveKit

/// The game on a thread of its own (DriveRunner): what the display draws between two ticks is the
/// web game's own drawing, the threaded drive is the same drive tick for tick, the player's
/// commands reach it once, it waits when no frame is drawn, and a tick that takes long does not
/// hold the thread that draws.
final class RunnerTests: XCTestCase {
    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    static func makeLoop(_ plan: DrivePlan, autodrive: Bool) throws -> DriveLoop {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: eye, plan: plan)
        loop.autodrive = autodrive
        return loop
    }

    func makeRunner(_ plan: DrivePlan, threaded: Bool, autodrive: Bool = true) throws -> DriveRunner {
        try DriveRunner(threaded: threaded) { try RunnerTests.makeLoop(plan, autodrive: autodrive) }
    }

    static func now() -> Double { ProcessInfo.processInfo.systemUptime }

    /// Set inside a `draw`'s `each` to end it before its seconds are up.
    final class Enough { var reached = false }

    /// Draw frames in real time at the display's rate, as the app's update loop does, for `seconds`
    /// or until `stop` is reached. A frame is held for its moment by yielding, not by sleeping: a
    /// display's sync comes on time, and a hosted Mac's sleeps come tens of milliseconds late.
    /// Returns the seconds each frame's call took on this (the drawing) thread.
    @discardableResult
    func draw(_ runner: DriveRunner, seconds: Double, inputs: DriveLoop.Inputs = DriveLoop.Inputs(), commands: [DriveCommand] = [],
              stop: Enough? = nil, each: (DriveLoop.Output) -> Void = { _ in }) -> [Double] {
        var work: [Double] = []
        var asked = commands
        let start = Self.now()
        var last = start - Self.display
        var next = start
        while true {
            while Self.now() < next { _ = sched_yield() }
            let began = Self.now()
            if began - start >= seconds || stop?.reached == true { break }
            let out = runner.frame(dt: began - last, inputs: inputs, commands: asked)
            work.append(Self.now() - began)
            asked = []
            last = began
            each(out)
            // (a frame that came late does not hurry the ones after it)
            next = max(next + Self.display, began + Self.display / 2)
        }
        return work
    }

    /// What the game's thread and the display kept of real time, for the test's printed line.
    static func kept(_ stats: DriveRunner.Stats) -> String {
        "\(stats.stalls) waits for the display, \(stats.drops) drops, a tick up to \(String(format: "%.1f", stats.late)) ms after its time"
    }

    static func ms(_ seconds: [Double]) -> String {
        let sorted = seconds.sorted()
        guard !sorted.isEmpty else { return "none" }
        let at = { (q: Double) in String(format: "%.2f", sorted[min(sorted.count - 1, Int(Double(sorted.count) * q))] * 1000) }
        return "median \(at(0.5)) ms, p95 \(at(0.95)) ms, worst \(at(1)) ms"
    }

    /// Between two ticks the display draws DrivePose.between of the two ticks' own poses. That is
    /// the web game's drawing: the same to the last digits for the cab's place and turn and every
    /// rival, and within millimetres for the cab's sprung body, whose filter (driving-pose.mjs
    /// createBodyFilter) then runs once a tick instead of once a drawn frame, and for the cab's
    /// height and wheels, which the game (vehicle-ground.mjs placeVehicle, since the Dec 29 game)
    /// sets down on the ground under the place it draws, where the mix of the two ticks' own placing
    /// follows a kerb's edge less closely. A rival's speed, which turns only its wheels, starts the
    /// game's mix from the car as its last step began (rival-driver.mjs daxPoseAt `prev`), which a
    /// tick can leave apart from the car the tick before drew (rival 2's, ticks 282 to 290 of this race).
    func testDrawingBetweenTwoTicksIsTheGamesOwnDrawing() throws {
        let game = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let ticks = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        try game.startRace(rivals: 3, seed: 7)
        try ticks.startRace(rivals: 3, seed: 7)
        let dt = game.info.dt
        var clock = FixedStepClock(dt: dt)
        var before = ticks.pose(alpha: 1, dt: dt), after = before
        var rivalsBefore = ticks.rivalPoses(alpha: 1), rivalsAfter = rivalsBefore
        let sprung: Set<PoseField> = [.springOffset, .springPitch, .springRoll]
        let placed: Set<PoseField> = [.y, .wheel0, .wheel1, .wheel2, .wheel3]
        var apart: [Double] = [], placedApart: [Double] = []
        var moved = 0.0
        for frame in 0..<(30 * 90) {
            let (steps, alpha) = clock.advance(by: Self.display)
            for _ in 0..<steps {
                game.step(.driver())
                ticks.step(.driver())
                before = after
                after = ticks.pose(alpha: 1, dt: dt)
                rivalsBefore = rivalsAfter
                rivalsAfter = ticks.rivalPoses(alpha: 1)
            }
            // the game's way: its own mix at this frame's place between the ticks, its body filter at the frame's dt
            let drawn = game.pose(alpha: alpha, dt: Self.display)
            let mixed = DrivePose.between(before, after, alpha)
            for field in PoseField.allCases {
                if sprung.contains(field) {
                    apart.append(abs(mixed[field] - drawn[field]))
                } else if placed.contains(field) {
                    placedApart.append(abs(mixed[field] - drawn[field]))
                } else {
                    XCTAssertEqual(mixed[field], drawn[field], accuracy: 1e-9, "the cab's \(field) at frame \(frame)")
                }
            }
            let theirs = game.rivalPoses(alpha: alpha)
            XCTAssertEqual(theirs.count, 3)
            for (i, rival) in theirs.enumerated() where i < rivalsBefore.count && i < rivalsAfter.count {
                let mine = DrivePose.between(rivalsBefore[i], rivalsAfter[i], alpha, mix: .rival)
                for field in PoseField.allCases {
                    XCTAssertEqual(mine[field], rival[field], accuracy: field == .speed ? 1 : 1e-9, "rival \(i)'s \(field) at frame \(frame)")
                }
            }
            moved = max(moved, hypot(after[.x] - before[.x], after[.z] - before[.z]))
        }
        XCTAssertGreaterThan(moved, 0.3, "the race was run: the cab moved \(moved) m in one tick at its fastest")
        apart.sort()
        let p99 = apart[apart.count * 99 / 100]
        XCTAssertLessThan(p99, 0.004, "the sprung body within 4 mm (4 mrad) of the game's on 99 frames of 100")
        placedApart.sort()
        let placedP99 = placedApart[placedApart.count * 99 / 100], placedWorst = placedApart[placedApart.count - 1]
        XCTAssertLessThan(placedP99, 0.01, "the cab's height and wheels within a centimetre of the game's on 99 frames of 100")
        XCTAssertLessThan(placedWorst, 0.25, "and at the worst, a wheel at a kerb's edge between two ticks, within a quarter metre")
        print("between two ticks: the cab's height and wheels are p99 \(String(format: "%.2f", placedP99 * 1000)) mm, worst \(String(format: "%.1f", placedWorst * 1000)) mm from the game's own drawing")
        print("between two ticks: the sprung body is median \(String(format: "%.2f", apart[apart.count / 2] * 1000)) mm, p99 \(String(format: "%.2f", p99 * 1000)) mm, worst \(String(format: "%.1f", apart[apart.count - 1] * 1000)) mm from the game's own drawing")
        // and the ends: all of the way is the later tick, none of the way the earlier one's place
        XCTAssertEqual(DrivePose.between(before, after, 1), after)
        XCTAssertEqual(DrivePose.between(before, after, 0)[.x], before[.x])
        XCTAssertEqual(DrivePose.between(before, after, 0)[.heading], before[.heading], accuracy: 1e-12)
    }

    /// Not threaded, the runner is the loop's own frame: the same game ticks, rig, vignette and fade.
    func testInsideTheFrameTheRunnerIsTheLoop() throws {
        let loop = try Self.makeLoop(.race(rivals: 1, seed: 3), autodrive: true)
        let runner = try makeRunner(.race(rivals: 1, seed: 3), threaded: false)
        XCTAssertFalse(runner.threaded)
        XCTAssertEqual(runner.plan, .race(rivals: 1, seed: 3))
        XCTAssertEqual(runner.race?.rivals.count, 1)
        XCTAssertEqual(runner.rivals.count, 1)
        var inputs = DriveLoop.Inputs()
        var head = simd_float4x4(simd_quatf(angle: 0.4, axis: SIMD3(0, 1, 0)))
        head.columns.3 = SIMD4(0.1, 1.25, -0.1, 1)
        inputs.head = head
        for i in 0..<600 {
            let commands: [DriveCommand] = i == 300 ? [.recover] : i == 450 ? [.togglePause] : i == 480 ? [.togglePause] : []
            let a = loop.update(dt: Self.display, inputs: inputs, commands: commands)
            let b = runner.frame(dt: Self.display, inputs: inputs, commands: commands)
            XCTAssertEqual(a.frame, b.frame, "frame \(i)")
            XCTAssertEqual(a.pose, b.pose, "frame \(i)")
            XCTAssertEqual(a.rivals, b.rivals, "frame \(i)")
            XCTAssertEqual(a.rig.world, b.rig.world, "frame \(i)")
            XCTAssertEqual(a.fade, b.fade, "frame \(i)")
            XCTAssertEqual(a.vignette, b.vignette, "frame \(i)")
            XCTAssertEqual(a.phase, b.phase, "frame \(i)")
            XCTAssertEqual(a.hold, b.hold, "frame \(i)")
            XCTAssertEqual(a.events, b.events, "frame \(i)")
            XCTAssertEqual(a.hud, b.hud, "frame \(i)")
            XCTAssertEqual(a.spoken, b.spoken, "frame \(i)")
        }
        XCTAssertEqual(runner.calibration, RigCalibration.from(head: head))
        XCTAssertEqual(runner.calibration, loop.calibration)
        XCTAssertEqual(runner.time, loop.time, accuracy: 1e-9)
        XCTAssertEqual(runner.sync { $0.core.frame.tick }, loop.core.frame.tick)
        XCTAssertGreaterThan(runner.takeStats().ticks, 200)
    }

    /// The game on its own thread, drawn in real time: the count is heard once, the game runs at
    /// its sixty ticks a second, every frame the display is given is a frame of the same race the
    /// loop runs by itself, and the cab is drawn on the way between two of that race's ticks.
    func testTheThreadedDriveIsTheSameDriveTickForTick() throws {
        // the same race, a tick a call (no thread): its frame and the cab's pose at every tick
        let alone = try Self.makeLoop(.race(rivals: 3, seed: 7), autodrive: true)
        var frames: [Int: DriveFrame] = [:], poses: [Int: DrivePose] = [:]
        poses[0] = alone.standing().pose
        frames[0] = alone.standing().frame
        for _ in 0..<900 {
            let step = alone.advance(dt: alone.core.info.dt, inputs: DriveLoop.Inputs(), pace: .tick(away: false))
            XCTAssertEqual(step.ticks, 1)
            frames[step.frame.tick] = step.frame
            poses[step.frame.tick] = step.pose
        }

        let runner = try makeRunner(.race(rivals: 3, seed: 7), threaded: true)
        defer { runner.stop() }
        XCTAssertTrue(runner.threaded)
        XCTAssertEqual(runner.plan, .race(rivals: 3, seed: 7))
        XCTAssertEqual(runner.race?.rivals.count, 3)
        XCTAssertEqual(runner.rivals.count, 3, "the grid, before the first frame")
        var labels: [String] = [], spoken: [String] = [], counts: [String] = []
        var ticks = 0, seen = 0, last = -1, off = 0.0, inside = 0
        // (until the race's first five and a half seconds have been drawn, however this host keeps time)
        let enough = Enough()
        let began = Self.now()
        let work = draw(runner, seconds: 30, stop: enough) { out in
            for e in out.events where e.type == "count" || e.type == "go" { labels.append(e.label ?? "?") }
            spoken += out.spoken
            if let c = out.hud?.race?.count, counts.last != c { counts.append(c) }
            ticks += out.ticks
            let tick = out.frame.tick
            XCTAssertGreaterThanOrEqual(tick, last, "the display never goes back a tick")
            last = tick
            if tick >= 330 { enough.reached = true }
            XCTAssertEqual(out.rivals.count, 3)
            guard let frame = frames[tick], let b = poses[tick] else { return }
            seen += 1
            XCTAssertEqual(out.frame, frame, "tick \(tick) on the game's thread is the loop's own tick \(tick)")
            // the cab is on the straight way from the tick before to this one
            let a = poses[tick - 1] ?? b
            let ab = hypot(b[.x] - a[.x], b[.z] - a[.z])
            let ap = hypot(out.pose[.x] - a[.x], out.pose[.z] - a[.z]), pb = hypot(b[.x] - out.pose[.x], b[.z] - out.pose[.z])
            off = max(off, ap + pb - ab)
            if ap > 1e-4, pb > 1e-4 { inside += 1 }
        }
        let took = Self.now() - began
        let stats = runner.takeStats()
        print("threaded race, 3 rivals: \(work.count) frames and \(ticks) ticks in \(String(format: "%.1f", took)) s, a tick \(String(format: "median %.2f ms, p95 %.2f ms, worst %.2f ms", stats.tickMedian, stats.tickP95, stats.tickWorst)); \(stats.starved) frames held, \(inside) between two ticks; drawn \(String(format: "%.1f", stats.lag)) ms behind; \(Self.kept(stats)); the frame's call \(Self.ms(work))")
        XCTAssertEqual(labels, ["3", "2", "1", "Go"])
        XCTAssertEqual(spoken, ["3", "2", "1", "Go"], "each line reaches the display once")
        XCTAssertEqual(counts, ["3", "2", "1", "Go"])
        XCTAssertGreaterThanOrEqual(ticks, 330, "the race's first five and a half seconds ran")
        XCTAssertLessThan(ticks, 900)
        XCTAssertEqual(stats.ticks, ticks)
        XCTAssertGreaterThan(seen, 100, "frames of the race's first seconds were compared")
        XCTAssertLessThan(off, 1e-6, "the cab is drawn between two ticks of the same race")
        XCTAssertGreaterThanOrEqual(stats.lag, DriveRunner.lagRange.lowerBound * 1000 - 1e-9)
        XCTAssertLessThanOrEqual(stats.lag, DriveRunner.lagRange.upperBound * 1000 + 1e-9)
        // The rates, where this host kept time for both threads: the game never waited for a frame
        // or dropped time, its ticks came within the margin's reach of their time, and the frames
        // came at the display's rate. (A hosted Mac's threads can wake tens of milliseconds late;
        // the line above then says so and the rates are left to a host that keeps time.)
        if stats.stalls == 0, stats.drops == 0, stats.late < 24, Double(work.count) > took * 90 * 0.8 {
            XCTAssertLessThan(took, 7, "330 ticks are five and a half seconds")
            XCTAssertGreaterThan(inside, 20, "on frames between two ticks the cab is drawn part of the way: \(inside) such frames")
            XCTAssertLessThan(stats.starved, work.count / 4, "the display seldom has no newer tick to draw toward")
        } else {
            print("threaded race: this host did not keep time, so the rate checks were left out")
        }
    }

    /// What the player asks reaches the game's thread once and comes back to the display: pause and
    /// resume, a new drive, recenter (the display's own), a question between two ticks; and the
    /// game waits while no frame is drawn.
    func testCommandsReachTheGamesThreadAndItWaitsForTheDisplay() throws {
        let runner = try makeRunner(.cruise, threaded: true, autodrive: false)
        defer { runner.stop() }
        var inputs = DriveLoopTests.cruising()
        XCTAssertNil(runner.race)
        XCTAssertEqual(runner.plan, .cruise)
        // before the first frame is asked for, the game has not run
        Thread.sleep(forTimeInterval: 0.3)
        XCTAssertEqual(runner.sync { $0.core.frame.tick }, 0)

        var ticks = 0, tick = 0, routeS = 0.0, fade = 0.0
        let began = Self.now()
        draw(runner, seconds: 1.5, inputs: inputs) { out in ticks += out.ticks; tick = out.frame.tick; routeS = out.frame.routeS; fade = out.fade }
        // (a second and a half are about 90 ticks; a hosted Mac's threads can wake tens of
        // milliseconds late, so the count is waited for there, not assumed of the time)
        let pulledAway = Enough()
        if ticks <= 60 {
            draw(runner, seconds: 15, inputs: inputs, stop: pulledAway) { out in
                ticks += out.ticks; tick = out.frame.tick; routeS = out.frame.routeS; fade = out.fade
                pulledAway.reached = ticks > 60
            }
        }
        let took = Self.now() - began
        XCTAssertGreaterThan(ticks, 60, "the game runs while frames are drawn")
        XCTAssertLessThan(Double(ticks), took * 60 + 10, "and no faster than its own clock: \(ticks) ticks in \(String(format: "%.2f", took)) s")
        XCTAssertGreaterThan(routeS, 24.5, "the cab pulled away from the grid")
        XCTAssertEqual(fade, 0, "the opening fade is gone")

        // pause: the game stops within a few frames, and stays stopped
        var changes = 0, phase = DrivePhase.driving
        draw(runner, seconds: 0.4, inputs: inputs, commands: [.togglePause]) { out in if out.phaseChanged { changes += 1 }; phase = out.phase; tick = out.frame.tick }
        XCTAssertEqual(phase, .paused)
        XCTAssertEqual(changes, 1, "the pause reaches the display once")
        let pausedAt = tick
        ticks = 0
        draw(runner, seconds: 0.4, inputs: inputs) { out in ticks += out.ticks; tick = out.frame.tick; XCTAssertEqual(out.vignette, 0) }
        XCTAssertEqual(ticks, 0)
        XCTAssertEqual(tick, pausedAt)
        changes = 0
        draw(runner, seconds: 0.5, inputs: inputs, commands: [.togglePause]) { out in if out.phaseChanged { changes += 1 }; phase = out.phase; ticks += out.ticks }
        XCTAssertEqual(phase, .driving)
        XCTAssertEqual(changes, 1)
        let resumed = Enough()
        if ticks <= 15 {
            draw(runner, seconds: 10, inputs: inputs, stop: resumed) { out in ticks += out.ticks; resumed.reached = ticks > 15 }
        }
        XCTAssertGreaterThan(ticks, 15, "the game drives on after the pause")

        // no frame for a second (the app out of sight): the game waits instead of driving on unseen
        draw(runner, seconds: 0.1, inputs: inputs) { out in tick = out.frame.tick }
        let before = tick
        Thread.sleep(forTimeInterval: 1.0)
        let back = Enough()
        draw(runner, seconds: 0.2, inputs: inputs) { out in tick = out.frame.tick }
        if tick <= before {
            draw(runner, seconds: 5, inputs: inputs, stop: back) { out in tick = out.frame.tick; back.reached = tick > before }
        }
        XCTAssertGreaterThan(tick, before, "and drives on when the frames are back")
        XCTAssertLessThan(tick - before, 36, "a second unseen ran \(tick - before) ticks (over 60 if the game had not waited)")

        // recenter is the display's own: the head pose now
        var head = simd_float4x4(simd_quatf(angle: -0.6, axis: SIMD3(0, 1, 0)))
        head.columns.3 = SIMD4(0.2, 1.1, 0.3, 1)
        inputs.head = head
        _ = runner.frame(dt: Self.display, inputs: inputs)
        XCTAssertTrue(runner.recentered)
        XCTAssertEqual(runner.calibration, RigCalibration.from(head: head), "the first tracked pose centres the seat")
        var moved = head
        moved.columns.3 = SIMD4(-0.3, 1.2, 0, 1)
        inputs.head = moved
        _ = runner.frame(dt: Self.display, inputs: inputs)
        XCTAssertEqual(runner.calibration, RigCalibration.from(head: head))
        _ = runner.frame(dt: Self.display, inputs: inputs, commands: [.recenter])
        XCTAssertEqual(runner.calibration, RigCalibration.from(head: moved))

        // a race: the drive begins again once, behind a black fade, and the display has the new race
        // (waited for by what is drawn, not by the clock: a hosted Mac's game thread can take over half a second to make a race)
        var restarts = 0, black = 0.0
        let raceBegun = Enough()
        draw(runner, seconds: 20, inputs: inputs, commands: [.start(.race(rivals: 1, seed: 3))], stop: raceBegun) { out in
            if out.restarted { restarts += 1; black = out.fade; raceBegun.reached = true }
        }
        draw(runner, seconds: 0.3, inputs: inputs) { out in if out.restarted { restarts += 1 } }
        XCTAssertEqual(restarts, 1)
        XCTAssertGreaterThan(black, 0.9)
        XCTAssertEqual(runner.plan, .race(rivals: 1, seed: 3))
        XCTAssertEqual(runner.race?.rivals.count, 1)
        XCTAssertEqual(runner.rivals.count, 1)
        restarts = 0
        var cruising: DriveFrame?
        let cruiseBegun = Enough()
        draw(runner, seconds: 20, inputs: inputs, commands: [.start(.cruise)], stop: cruiseBegun) { out in
            if out.restarted { restarts += 1; cruiseBegun.reached = true }
            cruising = out.frame
        }
        draw(runner, seconds: 0.3, inputs: inputs) { out in
            if out.restarted { restarts += 1 }
            cruising = out.frame
        }
        XCTAssertEqual(restarts, 1)
        XCTAssertNil(runner.race)
        XCTAssertEqual(runner.plan, .cruise)
        XCTAssertEqual(cruising?.inRace, false)
        XCTAssertTrue(runner.rivals.isEmpty)

        // a question between two ticks, and the end
        XCTAssertNotNil(runner.sync { $0.core.humChord.count })
        XCTAssertEqual(runner.sync { $0.phase }, .driving)
        runner.stop()
        XCTAssertNil(runner.sync { $0.core.frame.tick }, "the game's thread has ended")
        _ = runner.frame(dt: Self.display, inputs: inputs)
        let after = runner.frame(dt: Self.display, inputs: inputs)
        XCTAssertEqual(after.ticks, 0, "a frame after the end shows the drive as it stood")
        XCTAssertEqual(after.phase, .driving)
        runner.stop()
    }

    /// A drive that cannot be made says so on the caller's thread.
    func testADriveThatCannotBeMadeThrowsWhereItWasAsked() {
        XCTAssertThrowsError(try DriveRunner(threaded: true) { throw DriveCoreError.missing("the test's drive") })
        XCTAssertThrowsError(try DriveRunner(threaded: false) { throw DriveCoreError.missing("the test's drive") })
    }

    /// What the thread is for: the work a drawn frame costs the thread that draws it, with the game
    /// inside the frame and with the game on its own thread. The CI job runs this again with
    /// JavaScriptCore's JIT off, as an app's JavaScriptCore is on the headset: that line is the one to read.
    func testATickDoesNotHoldTheThreadThatDraws() throws {
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        var lines: [Bool: [Double]] = [:]
        for threaded in [false, true] {
            let runner = try makeRunner(.race(rivals: 3, seed: 7), threaded: threaded)
            defer { runner.stop() }
            // through the count and a second into the race, then five seconds of racing
            let enough = Enough()
            var raced = 0
            draw(runner, seconds: 30, stop: enough) { out in
                if out.frame.racePhase == .racing { raced += 1 }
                if raced > 90 { enough.reached = true }
            }
            _ = runner.takeStats()
            // (five seconds of racing, about 300 ticks; a hosted Mac's VM can starve the game's thread
            // while the drawing thread yields, so the window runs until 300 ticks are drawn, at most 30 s)
            var racing = true, drawn = 0
            let ticked = Enough()
            let work = draw(runner, seconds: 30, stop: ticked) { out in
                racing = racing && out.frame.racePhase == .racing
                drawn += out.ticks
                if drawn >= 300 { ticked.reached = true }
            }
            let stats = runner.takeStats()
            XCTAssertTrue(racing)
            lines[threaded] = work
            let ticks = String(format: "a tick median %.2f ms, p95 %.2f ms, worst %.2f ms", stats.tickMedian, stats.tickP95, stats.tickWorst)
            let held = threaded ? "; \(stats.starved) of \(stats.frames) frames held, drawn \(String(format: "%.1f", stats.lag)) ms behind; \(Self.kept(stats))" : ""
            print("drawing thread, 3 rivals (JIT \(jit)), the game \(threaded ? "on its own thread" : "inside the frame"): a frame's call \(Self.ms(work)); \(stats.ticks) ticks, \(ticks)\(held)")
            XCTAssertGreaterThan(stats.ticks, 100, "five seconds of the race are about 300 ticks, drawn within 30 s")
        }
        let inside = lines[false]!.sorted(), own = lines[true]!.sorted()
        XCTAssertLessThan(own[own.count / 2], 0.001, "with the game on its own thread a frame's call is a blend and a rig, not a tick")
        XCTAssertLessThan(own[own.count * 95 / 100], max(0.002, inside[inside.count * 95 / 100]), "and is no dearer than the game inside the frame")
    }
}
