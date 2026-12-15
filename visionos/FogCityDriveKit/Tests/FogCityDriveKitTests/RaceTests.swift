import XCTest
import simd
@testable import FogCityDriveKit

/// The web game's opening race in the kit: the game's race code under Apple's JavaScript engine
/// against what Node recorded (visionos/tools/export-reference.mjs), and the app's loop running a
/// race from the count to the result card, with a controller, assisted, and unattended.
final class RaceTests: XCTestCase {
    struct Reference: Decodable {
        struct Race: Decodable { var rivals: Int; var seed: Int }
        struct Event: Decodable { var tick: Int; var type: String }
        var fields: [String]
        var every: Int
        var ticks: Int
        var race: Race
        var info: RaceInfo
        var start: [Double]
        var frames: [[Double]]
        var rivals: [[Double]]
        var events: [Event]
        var final: [Double]
        var text: RaceText
    }

    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    func makeLoop(_ plan: DrivePlan) throws -> DriveLoop {
        let core = try makeCore()
        return DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: plan)
    }

    static func close(_ a: [Double], _ b: [Double]) -> Bool {
        a.count == b.count && zip(a, b).allSatisfy { abs($0 - $1) <= 1e-9 * max(1, abs($1)) }
    }

    func testRacePhasesMatchTheBundle() throws {
        let core = try makeCore()
        let phases = core.context.objectForKeyedSubscript("FogCityDriveCore")?.objectForKeyedSubscript("RACE_PHASES")?.toDictionary() ?? [:]
        XCTAssertEqual(phases.count, RacePhase.allCases.count, "RacePhase must list RACE_PHASES of visionos/core/race-session.mjs")
        for phase in RacePhase.allCases {
            XCTAssertEqual((phases["\(phase)"] as? NSNumber)?.intValue, phase.rawValue, "\(phase)")
        }
        XCTAssertEqual(core.frame.racePhase, .none, "a fresh core is the free drive")
        XCTAssertNil(core.race)
        XCTAssertNil(core.raceText())
        XCTAssertTrue(core.rivalPoses(alpha: 1).isEmpty)
    }

    func testTheReferenceRaceReplaysInJavaScriptCore() throws {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-race.json")))
        XCTAssertEqual(ref.fields, FrameField.names)
        let core = try makeCore()
        let info = try core.startRace(rivals: ref.race.rivals, seed: ref.race.seed)
        XCTAssertEqual(info.rivals, ref.info.rivals, "the same rivals on the same grid slots")
        XCTAssertEqual(info.rivals.first?.name, "Dax")
        XCTAssertEqual(info.cells.map(\.id), ref.info.cells.map(\.id))
        XCTAssertEqual(info.cells.count, 15)
        XCTAssertEqual(info.timing, ref.info.timing)
        XCTAssertEqual(info.boost, ref.info.boost)
        XCTAssertEqual(info.playerSlot, ref.info.playerSlot)
        XCTAssertEqual(core.frame.racePhase, .countdown, "the count begins at once")
        XCTAssertTrue(Self.close(core.frame.values, ref.start), "the grid is the same grid")
        XCTAssertTrue((0..<info.cells.count).allSatisfy { core.frame.cellReady($0) }, "every NOS cell is there at the start")

        var tick = 0, sample = 0
        var firstDivergence: Int?
        var worstEarly = 0.0
        var events: [String] = []
        var finish: DriveEvent?
        var labels: [String] = []
        var frame = core.frame
        while tick < ref.ticks {
            // (as DriveLoop drives the unattended race: the game's test driver, then its driver braking past the line)
            frame = core.step(frame.finished ? .assist(cruise: 0, gas: 0, brake: 1, lane: 0) : .driver())
            for e in core.takeEvents() {
                events.append("\(tick):\(e.type)")
                if e.type == "finish" { finish = e }
                if e.type == "count" || e.type == "go" { labels.append(e.label ?? "?") }
            }
            if tick % ref.every == 0 {
                let want = ref.frames[sample]
                let rivals = core.rivalPoses(alpha: 0.5).flatMap(\.values)
                let d = abs(frame[.x] - want[FrameField.x.rawValue]) + abs(frame[.z] - want[FrameField.z.rawValue]) + abs(frame[.y] - want[FrameField.y.rawValue])
                if tick < 600 { worstEarly = max(worstEarly, d) }
                if firstDivergence == nil && !(Self.close(frame.values, want) && Self.close(rivals, ref.rivals[sample])) { firstDivergence = tick }
                sample += 1
            }
            tick += 1
        }
        let wantFinish = ref.events.first { $0.type == "finish" }
        let diverged = firstDivergence.map { String($0) } ?? "none"
        let title = finish?.title ?? "none", clock = finish?.clock ?? "?"
        print("JSC race replay: \(tick) ticks; first divergence at tick \(diverged); first 10 s worst position error \(worstEarly) m; finish \(title) in \(clock) (Node: \(ref.text.place) at tick \(wantFinish?.tick ?? -1))")
        XCTAssertEqual(labels, ["3", "2", "1", "Go"], "the count's labels are the game's start cues")
        XCTAssertLessThan(worstEarly, 1e-6, "the count and the first seconds of the race are the same under JavaScriptCore")
        // (as in the drive's replay: a last-bit difference in Math.sin between engines may grow over a
        // long race; the race must still be the same race: it reaches the line and pays)
        let line = try XCTUnwrap(finish, "the race reaches the line under JavaScriptCore")
        XCTAssertEqual(line.cents, 100_000, "the opening run pays $1,000 at the line")
        XCTAssertEqual(line.banner, "You earned $1,000")
        XCTAssertEqual(line.of, ref.race.rivals + 1)
        XCTAssertTrue(frame.finished)
        XCTAssertLessThan(abs(frame.speed), 0.5, "the car stops past the line")
        XCTAssertEqual(frame[.rewardCents], 100_000)
        if firstDivergence == nil {
            XCTAssertEqual(events, ref.events.map { "\($0.tick):\($0.type)" })
            XCTAssertEqual(core.raceText(), ref.text, "the HUD's words")
            XCTAssertTrue(Self.close(core.frame.values, ref.final))
        } else {
            XCTAssertLessThan(abs((line.seconds ?? 0) - ref.final[FrameField.raceClock.rawValue]), 5, "a last-bit divergence stays the same race")
        }
    }

    func testEventsDecodeLeniently() throws {
        let text = #"[{"type":"cell","cell":3,"kind":"boost","units":25,"note":"NOS +25","id":7},{"type":"topple","id":"cone-4","nx":0.5,"nz":-0.5,"speed":"fast"},{"type":"finish","place":2,"of":4,"seconds":51.25,"cents":100000,"how":"line","first":"Dax","banner":"You earned $1,000","title":"2nd of 4","clock":"0:51.3"}]"#
        let events = try JSONDecoder().decode([DriveEvent].self, from: Data(text.utf8))
        XCTAssertEqual(events.count, 3)
        XCTAssertEqual(events[0].cell, 3)
        XCTAssertNil(events[0].id, "a number where a name is expected reads as absent, and the event is kept")
        XCTAssertEqual(events[0].note, "NOS +25")
        XCTAssertEqual(events[1].id, "cone-4")
        XCTAssertNil(events[1].speed)
        XCTAssertEqual(events[2].place, 2)
        XCTAssertEqual(events[2].title, "2nd of 4")
        XCTAssertEqual(events[2].first, "Dax")
    }

    func testControlsInARace() {
        let controls = DriveControls()
        var assist = AssistState()
        assist.moving = true
        assist.pace = 1
        var touch = TouchState()
        // assisted: a share of the game's cautious race driver's speed, not the street's cruise
        XCTAssertEqual(controls.input(mode: .assisted, pad: nil, touch: touch, assist: assist, racing: true), .assist(cruise: 0, gas: 0.8, brake: 0, lane: 0, boost: false))
        XCTAssertEqual(controls.input(mode: .assisted, pad: nil, touch: touch, assist: assist, racing: false), .assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
        touch.boost = true
        XCTAssertEqual(controls.input(mode: .assisted, pad: nil, touch: touch, assist: assist, racing: true), .assist(cruise: 0, gas: 0.8, brake: 0, lane: 0, boost: true))
        XCTAssertEqual(controls.input(mode: .assisted, pad: nil, touch: touch, assist: assist, racing: false), .assist(cruise: 13.41, gas: 0, brake: 0, lane: 0), "no NOS on the street")
        // look and pinch: the panel's Drift is the game's Space and its NOS the game's Shift
        touch.handbrake = true
        touch.gas = true
        XCTAssertEqual(controls.input(mode: .gazePinch, pad: nil, touch: touch, assist: assist, racing: true), .digital([.gas, .handbrake, .kickdown]))
        // a controller: the left bumper is the game's NOS button
        var pad = PadState()
        pad.rightTrigger = 1
        pad.leftShoulder = 1
        XCTAssertEqual(controls.input(mode: .controller, pad: pad, touch: TouchState(), assist: assist, racing: true), .pad(stickX: 0, rt: 1, lt: 0, rb: 0, rs: false, lb: true))
        XCTAssertTrue(pad.wantsBoost)
        XCTAssertTrue(pad.isActive)
    }

    func testARivalIsPlacedAsTheCabIs() {
        var values = Array(repeating: 0.0, count: PoseField.allCases.count)
        values[PoseField.x.rawValue] = 120
        values[PoseField.y.rawValue] = 3.5
        values[PoseField.z.rawValue] = -40
        values[PoseField.heading.rawValue] = .pi / 2 // east
        values[PoseField.springOffset.rawValue] = 0.04
        let pose = DrivePose(values: values)
        let origin = pose.chassisMatrix.transformPoint(SIMD3(0, 0, 0))
        XCTAssertEqual(origin.x, 120, accuracy: 1e-4)
        XCTAssertEqual(origin.y, 3.5, accuracy: 1e-4)
        XCTAssertEqual(origin.z, -40, accuracy: 1e-4)
        // the model's nose is -z; heading east puts it at +x
        let nose = pose.chassisMatrix.transformPoint(SIMD3(0, 0, -2))
        XCTAssertEqual(nose.x, 122, accuracy: 1e-4)
        XCTAssertEqual(nose.z, -40, accuracy: 1e-4)
        XCTAssertEqual(pose.bodyMatrix.transformPoint(SIMD3(0, 0, 0)).y, 0.04, accuracy: 1e-6)
    }

    /// The unattended simulator run: the game's race test driver from the grid, the count, the race,
    /// the line, a stop, the result, and the next race by itself.
    func testTheLoopRunsARaceUnattended() throws {
        let loop = try makeLoop(.race(rivals: 3, seed: 7))
        loop.autodrive = true
        XCTAssertEqual(loop.plan, .race(rivals: 3, seed: 7))
        XCTAssertEqual(loop.core.race?.rivals.count, 3)
        XCTAssertEqual(loop.core.frame.racePhase, .countdown)
        let inputs = DriveLoop.Inputs()
        var labels: [String] = [], counts: [String] = [], notes = Set<String>(), places = Set<String>()
        var first: [DrivePose] = [], last: [DrivePose] = []
        var bestMeter = 0.0, banner: String?
        var finishedAt: Int?
        var captions = 0
        for i in 0..<Int(90.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            for e in out.events where e.type == "count" || e.type == "go" { labels.append(e.label ?? "?") }
            for e in out.events where e.type == "caption" { captions += 1 }
            if let hud = out.hud?.race {
                if let c = hud.count, counts.last != c { counts.append(c) }
                if let n = hud.note { notes.insert(n) }
                if !hud.place.isEmpty { places.insert(hud.place) }
                bestMeter = max(bestMeter, hud.meter)
                if let b = hud.banner { banner = b }
                XCTAssertEqual(hud.maxPips, 4)
                XCTAssertEqual(hud.rows.count, 4)
            }
            if i == 0 { first = out.rivals }
            last = out.rivals
            if out.phase == .finished { finishedAt = i; break }
        }
        XCTAssertEqual(labels, ["3", "2", "1", "Go"])
        XCTAssertEqual(counts, ["3", "2", "1", "Go"], "the dashboard shows each of the count's labels")
        XCTAssertNotNil(finishedAt, "the race is run and the car stops past the line within 90 s")
        XCTAssertEqual(first.count, 3)
        XCTAssertEqual(last.count, 3)
        for (a, b) in zip(first, last) {
            XCTAssertGreaterThan(hypot(b[.x] - a[.x], b[.z] - a[.z]), 500, "the rivals race up the Embarcadero")
        }
        XCTAssertTrue(places.contains("4th of 4"), "from the back of the grid: \(places)")
        XCTAssertGreaterThan(bestMeter, 0.2, "NOS comes from the cells and the slipstream")
        XCTAssertTrue(notes.contains("NOS +25") || notes.contains("Boost"), "the meter's notes are the game's: \(notes)")
        XCTAssertEqual(banner, "You earned $1,000")
        let result = try XCTUnwrap(loop.result)
        XCTAssertEqual(result.banner, "You earned $1,000")
        XCTAssertEqual(result.of, 4)
        XCTAssertEqual(result.cents, 100_000)
        XCTAssertTrue(result.title.hasSuffix(" of 4"), result.title)
        XCTAssertTrue((1...4).contains(result.place))
        XCTAssertGreaterThan(result.seconds, 35)
        XCTAssertLessThan(result.seconds, 75)
        XCTAssertFalse(result.clock.isEmpty)
        XCTAssertEqual(Int(loop.core.frame[.recoveries]), 0, "the test driver needs no put-back")
        print("unattended race: \(result.title) in \(result.clock), \(captions) rival lines, notes \(notes.sorted())")
        // after a second at the finish the next race starts by itself, from the grid and the count
        var restarted = false
        for _ in 0..<200 {
            let out = loop.update(dt: Self.display, inputs: inputs)
            if out.restarted { restarted = true; break }
        }
        XCTAssertTrue(restarted)
        XCTAssertNil(loop.result)
        XCTAssertEqual(loop.phase, .driving)
        XCTAssertEqual(loop.core.frame.racePhase, .countdown)
        XCTAssertEqual(loop.core.frame.tick, 0)
    }

    func testTheCountHoldsTheCarAndAControllerRaces() throws {
        let loop = try makeLoop(.race(rivals: 1, seed: 3))
        var inputs = DriveLoop.Inputs()
        inputs.mode = .controller
        var pad = PadState()
        pad.rightTrigger = 1 // full throttle through the count: the game calls that a wheelspin start
        inputs.pad = pad
        let grid = loop.core.frame
        var held = 0.0, launch: DriveEvent?, noteSeen = false
        var ticksToGo = 0
        var racing = false
        for _ in 0..<Int(12.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            if out.frame.racePhase == .countdown {
                held = max(held, hypot(out.frame[.x] - grid[.x], out.frame[.z] - grid[.z]))
                ticksToGo += out.ticks
            } else { racing = true }
            for e in out.events where e.type == "launch" { launch = e }
            if out.hud?.race?.note == "Wheelspin · too early" { noteSeen = true }
        }
        XCTAssertTrue(racing)
        XCTAssertLessThan(held, 0.3, "the count holds the brakes whatever the pedal")
        XCTAssertEqual(Double(ticksToGo), 156, accuracy: 2, "Go comes 2.6 s after the count begins (the game's GO_TICK less its count-in)")
        XCTAssertEqual(launch?.kind, "wheelspin")
        XCTAssertTrue(noteSeen, "the dashboard says so in the game's words")
        XCTAssertEqual(loop.core.frame.racePhase, .racing)
        XCTAssertGreaterThan(loop.core.frame.routeS, grid.routeS + 150, "then the race tune pulls away")
        XCTAssertEqual(loop.core.frame.fieldSize, 2)
        XCTAssertEqual(loop.phase, .driving)
    }

    func testSwitchingBetweenTheRaceAndTheSightseeingDrive() throws {
        let loop = try makeLoop(.cruise)
        let inputs = DriveLoopTests.cruising()
        var out = loop.update(dt: Self.display, inputs: inputs)
        XCTAssertNil(out.hud?.race)
        XCTAssertTrue(out.rivals.isEmpty)
        XCTAssertFalse(out.frame.inRace)
        out = loop.update(dt: Self.display, inputs: inputs, commands: [.start(.race(rivals: 1, seed: 3))])
        XCTAssertTrue(out.restarted)
        XCTAssertEqual(loop.plan, .race(rivals: 1, seed: 3))
        XCTAssertEqual(loop.core.race?.rivals.count, 1)
        XCTAssertEqual(out.rivals.count, 1)
        XCTAssertEqual(out.frame.racePhase, .countdown)
        XCTAssertEqual(out.hud?.race?.phase, .countdown)
        XCTAssertEqual(out.hud?.race?.place, "2nd of 2")
        // assisted racing: the count, then the game's careful race driver holds the line at the chosen pace
        for _ in 0..<Int(14.0 / Self.display) { out = loop.update(dt: Self.display, inputs: inputs) }
        XCTAssertEqual(out.frame.racePhase, .racing)
        XCTAssertGreaterThan(out.frame.speed, 20, "the quick pace is 0.8 of the careful driver's 36 m/s on the straight")
        XCTAssertLessThan(out.frame.speed, 31)
        XCTAssertLessThan(abs(out.frame[.routeDist]), 4, "on the race line")
        // restart keeps the plan; start changes it
        out = loop.update(dt: Self.display, inputs: inputs, commands: [.restart])
        XCTAssertTrue(out.restarted)
        XCTAssertEqual(out.frame.racePhase, .countdown)
        out = loop.update(dt: Self.display, inputs: inputs, commands: [.start(.cruise)])
        XCTAssertTrue(out.restarted)
        XCTAssertNil(loop.core.race)
        XCTAssertTrue(out.rivals.isEmpty)
        XCTAssertEqual(out.frame.racePhase, .none)
        XCTAssertNil(out.hud?.race)
        for _ in 0..<Int(6.0 / Self.display) { out = loop.update(dt: Self.display, inputs: inputs) }
        XCTAssertEqual(out.frame.speed, 13.3, accuracy: 0.6, "and the sightseeing drive cruises again")
    }

    /// A race tick costs more than a street tick: every rival runs the game's full race driver. The
    /// headset has no JIT for an app's JavaScriptCore, so the JIT-off line is the one to read.
    func testARaceTickTiming() throws {
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        for field in [1, 3, 7] {
            let core = try makeCore()
            try core.startRace(rivals: field, seed: 1)
            for _ in 0..<400 { core.step(.driver()) }
            _ = core.takeEvents()
            var times: [Double] = []
            for _ in 0..<900 {
                let t0 = DispatchTime.now().uptimeNanoseconds
                core.step(.driver())
                _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
                _ = core.rivalPoses(alpha: 0.5)
                _ = core.takeEvents()
                times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
            }
            times.sort()
            let median = times[times.count / 2], p99 = times[times.count * 99 / 100]
            print("JSC race tick, \(field) rivals (JIT \(jit)): median \(String(format: "%.3f", median)) ms, p99 \(String(format: "%.3f", p99)) ms")
            XCTAssertEqual(core.frame.racePhase, .racing)
            if field <= 3 { XCTAssertLessThan(median, 1000.0 / 60.0, "a race tick with the default field must at least fit a 60 Hz tick on this Mac") }
        }
    }
}
