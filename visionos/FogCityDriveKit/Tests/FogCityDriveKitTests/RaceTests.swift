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
        XCTAssertEqual(core.frame.racePhase, RacePhase.none, "a fresh core is the free drive")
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
        XCTAssertEqual(info.cells.count, 38, "every NOS cell of the opening course")
        XCTAssertEqual(info.timing, ref.info.timing)
        XCTAssertEqual(info.boost, ref.info.boost)
        XCTAssertEqual(info.playerSlot, ref.info.playerSlot)
        XCTAssertEqual(info.arrows, ref.info.arrows, "the same arrow gates and turn boards")
        XCTAssertEqual(core.frame.racePhase, .countdown, "the count begins at once")
        XCTAssertTrue(Self.close(core.frame.values, ref.start), "the grid is the same grid")
        XCTAssertTrue((0..<info.cells.count).allSatisfy { core.frame.cellReady($0) }, "every NOS cell is there at the start")

        var tick = 0, sample = 0
        var firstDivergence: Int?
        var worstEarly = 0.0
        var events: [String] = []
        var finish: DriveEvent?
        var wallet: String?
        var labels: [String] = []
        var frame = core.frame
        while tick < ref.ticks {
            // (as DriveLoop drives the unattended race: the game's test driver, then its driver braking past the line)
            frame = core.step(frame.finished ? .assist(cruise: 0, gas: 0, brake: 1, lane: 0) : .driver())
            for e in core.takeEvents() {
                events.append("\(tick):\(e.type)")
                if e.type == "finish" { finish = e }
                if e.type == "store", e.key == "fog-city-waterfront.wallet.v2" { wallet = e.text }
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
        // and booked in the taxi's wallet as the game's taximeter books it (race/index.js `meter.adjust(award.id, award.cents)`)
        let kept = try XCTUnwrap(wallet, "the line's pay is kept in the wallet")
        let saved = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(kept.utf8)) as? [String: Any])
        // (with the career's cash for the two ranks the race's XP brings, each booked under its own line as career/index.js
        // settle books it: `meter.adjust('rank:' + n, rewardCents(n))`, $100 for ranks 2 and 3)
        XCTAssertEqual(saved["cents"] as? Int, 120_000, "the line's $1,000 and ranks 2 and 3")
        let recent = saved["recent"] as? [String: Any] ?? [:]
        XCTAssertEqual(recent.keys.sorted(), ["race:vision-1:1:finish", "rank:2", "rank:3"])
        XCTAssertEqual((recent["rank:2"] as? NSNumber)?.intValue, 10_000)
        XCTAssertEqual((recent["rank:3"] as? NSNumber)?.intValue, 10_000)
        XCTAssertEqual(saved["rides"] as? Int, 0)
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
        // a controller: the left bumper is the race's boost button, A the boost everywhere (pad-buttons.mjs padBoost)
        var pad = PadState()
        pad.rightTrigger = 1
        pad.leftShoulder = 1
        XCTAssertEqual(controls.input(mode: .controller, pad: pad, touch: TouchState(), assist: assist, racing: true), .pad(stickX: 0, rt: 1, lt: 0, rb: 0, rs: false, lb: true))
        XCTAssertTrue(pad.wantsBoost)
        XCTAssertTrue(pad.isActive)
        var buttons = PadState()
        buttons.a = true
        buttons.b = true
        XCTAssertTrue(buttons.wantsBoost && buttons.isActive)
        XCTAssertEqual(controls.input(mode: .controller, pad: buttons, touch: TouchState(), assist: assist, racing: false), .pad(stickX: 0, rt: 0, lt: 0, rb: 0, rs: false, lb: false, a: true, b: true))
        XCTAssertEqual(DriveInput.pad(stickX: 0, rt: 0, lt: 0, rb: 0, rs: true, lb: false, a: true, b: true).call, [0, 0, 0, 0, 0, 7, 0], "the buttons' bits")
        var click = PadState()
        click.rightStickClick = true
        XCTAssertFalse(click.wantsBoost, "the right stick's click is the horn, not a boost")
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

    /// The race's cars' lamps as the game's cab lighting keeps them (drive-core.mjs rivalLampsPacked:
    /// race/index.js hands each view `phase !== 'racing' || lastBrake > .1`, taxi-lighting/index.js
    /// runs cabTargets through the filament): lit on the grid through the count, dark at Go under way,
    /// lit again as Dax brakes. The numbers are Node's, through the same bundle with the same driver.
    func testTheRivalsLampsLightAsTheGameLightsThem() throws {
        let core = try makeCore()
        let info = try core.startRace(rivals: 3, seed: 9)
        XCTAssertEqual(info.rivals.map(\.id), ["dax", "priya", "moss"])
        XCTAssertEqual(core.rivalLamps(), Array(repeating: RivalLamp(stopNow: 0, stop: 0, reverse: 0), count: 3), "dark before the first tick")
        var rows: [[RivalLamp]] = []
        var lit = [0, 0, 0]
        for _ in 0..<(60 * 25) {
            core.step(.driver())
            let lamps = core.rivalLamps()
            XCTAssertEqual(lamps.count, 3)
            for (i, lamp) in lamps.enumerated() where lamp.stopNow == 1 { lit[i] += 1 }
            rows.append(lamps)
        }
        // (one tick of the filament's rise from dark, and its fall at Go: 1 - e^(-dt/0.035), e^(-dt/0.1))
        func near(_ a: RivalLamp, _ b: RivalLamp, _ what: String) {
            XCTAssertEqual(a.stopNow, b.stopNow, what)
            XCTAssertEqual(a.stop, b.stop, accuracy: 1e-12, what)
            XCTAssertEqual(a.reverse, b.reverse, accuracy: 1e-12, what)
        }
        for i in 0..<3 {
            near(rows[0][i], RivalLamp(stopNow: 1, stop: 0.3788548423845485, reverse: 0), "tick 0, rival \(i): lit on the grid")
            near(rows[155][i], RivalLamp(stopNow: 1, stop: 0.9999999999999999, reverse: 0), "the count's last tick")
            near(rows[156][i], RivalLamp(stopNow: 0, stop: 0.8464817248906139, reverse: 0), "Go: under way, the filament fading")
            near(rows[157][i], RivalLamp(stopNow: 0, stop: 0.716531310573789, reverse: 0), "a tick after Go")
        }
        XCTAssertTrue((0..<156).allSatisfy { t in rows[t].allSatisfy { $0.stopNow == 1 } }, "every car lit through the count")
        // (Dax brakes first at tick 890 of the race driver's run, in dabs: lit a tick, dark two, lit
        // one, dark three, then lit two at a time; Priya brakes from tick 1268 to 1284; Moss holds on
        // through 25 s: Node on Jan 1, the street heights of main 00232d1e)
        near(rows[890][0], RivalLamp(stopNow: 1, stop: 0.3788548423845485, reverse: 0), "Dax brakes")
        near(rows[891][0], RivalLamp(stopNow: 0, stop: 0.3206937004648343, reverse: 0), "and lets off at once")
        near(rows[893][0], RivalLamp(stopNow: 1, stop: 0.5474717495977465, reverse: 0), "brakes again")
        near(rows[894][0], RivalLamp(stopNow: 0, stop: 0.46342483092838277, reverse: 0), "and lets off again")
        near(rows[897][0], RivalLamp(stopNow: 1, stop: 0.5851113104954337, reverse: 0), "his filament rising from where it had fallen")
        XCTAssertTrue((156..<890).allSatisfy { rows[$0][0].stopNow == 0 }, "Dax dark under way until then")
        XCTAssertEqual(Double(lit[0]), 302, accuracy: 2)
        XCTAssertEqual(Double(lit[1]), 173, accuracy: 2)
        XCTAssertEqual(Double(lit[2]), 156, accuracy: 2)
        print("rivals' lamps over 25 s: lit \(lit) ticks")
    }

    /// A lens glows its full glow times its lamp's level; an LED stop bank's level is its target now.
    func testALensGlowsByItsLamp() {
        typealias Lens = SceneManifest.Race.Rival.Lamps.Lens
        let lamp = RivalLamp(stopNow: 1, stop: 0.3788548423845485, reverse: 0.25)
        let tail = Lens(node: "body_11", part: 0, lamp: "brake", full: 2.6, colour: "#bf0603")
        let back = Lens(node: "body_18", part: 0, lamp: "reverse", full: 2.4, colour: "#fff1df")
        XCTAssertEqual(lamp.glow(tail, led: false), 2.6 * 0.3788548423845485, accuracy: 1e-12, "a filament: its level")
        XCTAssertEqual(lamp.glow(tail, led: true), 2.6, "an LED bank: its target at once")
        XCTAssertEqual(lamp.glow(back, led: true), 0.6, accuracy: 1e-12, "the reversing lamps by their own level")
        XCTAssertEqual(lamp.glow(Lens(node: "x", part: 0, lamp: "fog", full: 2, colour: "#ffffff"), led: false), 0, "no such lamp")
        XCTAssertEqual(lamp.glow(Lens(node: "x", part: 0, lamp: "brake", full: .nan, colour: "#ffffff"), led: false), 0)
        // (a packed list: rows of three, an unfinished row left out, each level kept to 0...1)
        XCTAssertEqual(RivalLamp.lamps(packed: [1, 0.5, 0, 0, 0.2]), [RivalLamp(stopNow: 1, stop: 0.5, reverse: 0)])
        XCTAssertEqual(RivalLamp.lamps(packed: [2, -1, .nan]), [RivalLamp(stopNow: 1, stop: 0, reverse: 0)])
        XCTAssertEqual(RivalLamp.lamps(packed: []), [])
    }

    /// The HUD's bottles as hud-boost.js splits the meter: a rack of four, each its share, the rest a number
    /// (units 160, 87.5, 200, 100, 100.25 and 0 at 25 a bottle, the game's own arithmetic).
    func testTheBottlesFillTheRackOfFourAndTheRestAreANumber() {
        let cases: [(held: Double, fills: [Double], more: Int)] = [
            (6.4, [1, 1, 1, 0.4], 3), (3.5, [1, 1, 1, 0.5], 0), (8, [1, 1, 1, 1], 4),
            (4, [1, 1, 1, 1], 0), (4.01, [1, 1, 1, 0.01], 1), (0, [0, 0, 0, 0], 0),
        ]
        for c in cases {
            let split = NOSRack.split(held: c.held, rack: 4)
            XCTAssertEqual(split.more, c.more, "\(c.held) bottles")
            XCTAssertEqual(split.fills.count, 4)
            for k in 0..<4 { XCTAssertEqual(split.fills[k], c.fills[k], accuracy: 1e-9, "\(c.held) bottles, bottle \(k)") }
        }
        XCTAssertEqual(NOSRack.split(held: .nan, rack: 4).fills, [])
        XCTAssertEqual(NOSRack.split(held: 3, rack: 0).more, 0)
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
        var bestMeter = 0.0, banner: String?, shownPay: String?
        var finishedAt: Int?
        var captions = 0
        for i in 0..<Int(200.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            for e in out.events where e.type == "count" || e.type == "go" { labels.append(e.label ?? "?") }
            for e in out.events where e.type == "caption" { captions += 1 }
            if let hud = out.hud?.race {
                if let c = hud.count, counts.last != c { counts.append(c) }
                if let n = hud.note { notes.insert(n) }
                if !hud.place.isEmpty { places.insert(hud.place) }
                bestMeter = max(bestMeter, hud.meter)
                if let b = hud.banner { banner = b }
                XCTAssertEqual(hud.maxPips, 8, "boost.mjs: eight bottles since Dec 24")
                XCTAssertEqual(hud.rack, 4, "hud-boost.js: four in the rack")
                XCTAssertEqual(hud.rows.count, 4)
            }
            if let show = out.hud?.finishShow { shownPay = show.pay }
            if i == 0 { first = out.rivals }
            last = out.rivals
            XCTAssertEqual(out.rivalLamps.count, out.rivals.count, "each rival's lamps with its pose")
            if out.phase == .finished { finishedAt = i; break }
        }
        XCTAssertEqual(labels, ["3", "2", "1", "Go"])
        XCTAssertEqual(counts, ["3", "2", "1", "Go"], "the dashboard shows each of the count's labels")
        XCTAssertNotNil(finishedAt, "the race is run and the car stops past the line within 200 s")
        XCTAssertEqual(first.count, 3)
        XCTAssertEqual(last.count, 3)
        for (a, b) in zip(first, last) {
            XCTAssertGreaterThan(hypot(b[.x] - a[.x], b[.z] - a[.z]), 2000, "the rivals race up the Embarcadero and across to the Marina")
        }
        XCTAssertTrue(places.contains("4th of 4"), "from the back of the grid: \(places)")
        XCTAssertGreaterThan(bestMeter, 0.2, "NOS comes from the cells and the slipstream")
        // (the opening race flashes the meter for a cell, a launch or a boost and words only its last stretch:
        // race/index.js `pay`, since the Dec 29 game)
        XCTAssertEqual(notes, ["Last quarter mile"], "the meter's notes are the game's: \(notes)")
        // (since the Dec 31 game's finish screen the place has the screen first, with what it paid, and the race's own line waits
        // behind it, as body.finish-show hides it: the test driver has the cab standing before the place has gone)
        XCTAssertEqual(shownPay, "+$1,000", "the place's pay line")
        XCTAssertTrue(banner == nil || banner == "You earned $1,000", "the race's line waits behind the place: \(banner ?? "none")")
        let result = try XCTUnwrap(loop.result)
        XCTAssertEqual(result.banner, "You earned $1,000")
        XCTAssertEqual(result.of, 4)
        XCTAssertEqual(result.cents, 100_000)
        XCTAssertTrue(result.title.hasSuffix(" of 4"), result.title)
        XCTAssertTrue((1...4).contains(result.place))
        // (Node: the game's test driver runs the 4.87 km in 1:54.7)
        XCTAssertGreaterThan(result.seconds, 100)
        XCTAssertLessThan(result.seconds, 135)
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

    /// The game's floating arrows: its gates over the course and its boards at each turn, the next
    /// gate stepping up the course as each is passed, and the turn line on the dashboard for the
    /// five street corners (the game calls no bend since the Dec 29 game; its words in feet and miles
    /// since Dec 24: visionos/.scratch/kit/arrows.mjs replays these frames in Node).
    func testTheArrowsLeadUpTheCourse() throws {
        let loop = try makeLoop(.race(rivals: 3, seed: 7))
        loop.autodrive = true
        let arrows = try XCTUnwrap(loop.core.race?.arrows)
        XCTAssertEqual(arrows.gates.count, 23)
        XCTAssertEqual(arrows.boards.count, 23)
        XCTAssertEqual(arrows.gate, RaceInfo.Arrows.Size(w: 8, h: 2))
        XCTAssertEqual(arrows.board, RaceInfo.Arrows.Size(w: 5, h: 3.2))
        XCTAssertEqual(arrows.near, [5, 11])
        // left at Pier 39 and into Mason St, right into Bay St and Laguna St, left into Marina Blvd, right at its end
        var sides = [Double](repeating: -1, count: 8)
        sides += [Double](repeating: 1, count: 7)
        sides += [Double](repeating: -1, count: 4)
        sides += [Double](repeating: 1, count: 4)
        XCTAssertEqual(arrows.boards.map { $0.side ?? 0 }, sides, "a left turn's boards are mirrored")
        XCTAssertTrue(arrows.gates.allSatisfy { $0.side == nil })
        XCTAssertTrue(zip(arrows.gates, arrows.gates.dropFirst()).allSatisfy { $1.s - $0.s >= 200 - 1e-6 && $1.s - $0.s < 290 }, "a gate every 200 m, moved on where one would stand in a turn")
        // a board near the eye shrinks away (the game's rule: whole from 11 m, gone at 5 m)
        XCTAssertEqual(arrows.boardScale(distance: 30), 1)
        XCTAssertEqual(arrows.boardScale(distance: 11), 1)
        XCTAssertEqual(arrows.boardScale(distance: 8), 0.5, accuracy: 1e-12)
        XCTAssertEqual(arrows.boardScale(distance: 5), 0)
        XCTAssertEqual(arrows.boardScale(distance: 1), 0)
        XCTAssertTrue(loop.core.frame.arrowsOn, "the arrows show from the count")
        XCTAssertEqual(loop.core.frame.nextArrow, 0, "the first gate is the bright one")
        let inputs = DriveLoop.Inputs()
        var nexts = [0]
        // (one call for each turn: its lines as they count down, whether it asked for the brake, its arrow's lean)
        var calls: [(lines: [String], brake: Bool, angle: Double)] = []
        var metres = 0.0, seen = -10.0, driven = 0.0
        var shownPastTheLine: Bool?
        for _ in 0..<Int(200.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            driven += Self.display
            let f = out.frame
            if f.racePhase == .countdown || f.racePhase == .racing {
                XCTAssertTrue(f.arrowsOn)
                let ahead = arrows.gates.firstIndex(where: { $0.s > f[.best] }) ?? -1
                XCTAssertEqual(f.nextArrow, ahead, "the first gate past the counted metre")
                if nexts.last != f.nextArrow { nexts.append(f.nextArrow) }
            } else {
                shownPastTheLine = f.arrowsOn
                XCTAssertEqual(f.nextArrow, -1)
            }
            if let race = out.hud?.race {
                if let turn = race.turn {
                    // (a turn's line counts down; the next turn's starts further out again)
                    let m = DriveLoop.metres(inLine: turn.text)
                    if driven - seen > 2 || m > metres { calls.append((lines: [], brake: false, angle: turn.angle)) }
                    let call = calls.count - 1
                    if calls[call].lines.last != turn.text { calls[call].lines.append(turn.text) }
                    if turn.brake { calls[call].brake = true }
                    XCTAssertEqual(turn.angle, calls[call].angle, accuracy: 1e-3, "one arrow through a turn")
                    metres = m
                    seen = driven
                }
                XCTAssertNil(race.back, "the test driver keeps to the course")
            }
            if out.phase == .finished { break }
        }
        XCTAssertEqual(nexts, Array(0..<23) + [-1], "each gate is the bright one in turn, then none before the line")
        XCTAssertEqual(shownPastTheLine, false, "the arrows go at the line")
        let called = calls.map { ($0.lines.first ?? "none") + " to " + ($0.lines.last ?? "none") }
        XCTAssertEqual(calls.count, 5, "the five corners: \(called)")
        guard calls.count == 5 else { return }
        // the corners: Mason St, Bay St, Laguna St, Marina Blvd and its end, each with a brake call, each
        // called first a tenth of a mile out and counted down in feet (Node: "Brake · 0.1 mi", "Brake · 450 ft",
        // ... "Brake · 15 ft", "Left · 10 ft")
        let leans = [-1.5726, 1.5706, 1.6, -1.5753, 1.0694]
        for (corner, lean) in zip(calls, leans) {
            XCTAssertTrue(corner.brake, "a sharp turn asks for the brake: \(corner.lines)")
            XCTAssertEqual(corner.angle, lean, accuracy: 1e-3, "\(corner.lines.first ?? "")")
            XCTAssertGreaterThanOrEqual(corner.lines.count, 10, "counted down: \(corner.lines)")
            XCTAssertTrue(corner.lines.first?.hasSuffix(" · 0.1 mi") == true, "\(corner.lines)")
            XCTAssertTrue(corner.lines.dropFirst(2).allSatisfy { $0.hasSuffix(" ft") }, "then in feet: \(corner.lines)")
            let words = Set(corner.lines.map { line in String(line.prefix(while: { $0 != " " })) })
            XCTAssertTrue(words.isSubset(of: ["Brake", lean < 0 ? "Left" : "Right"]), "\(corner.lines)")
        }
        print("arrows: gates \(nexts), the turn lines \(called)")
    }

    /// What VoiceOver is told through a race: the count and Go, the 3, 2, 1 after a pause, each turn
    /// once with its side when its line first shows (not at every ten metres), a corner's brake call,
    /// and the result at the line.
    func testWhatVoiceOverIsTold() throws {
        XCTAssertEqual(DriveLoop.speech("Left · 170 m"), "Left, 170 m")
        XCTAssertEqual(DriveLoop.speech("Grab the NOS · tap Boost"), "Grab the NOS, tap Boost")
        // a brake call's line has no side (its arrow leans instead): VoiceOver is told the side
        XCTAssertEqual(DriveLoop.speech(turn: RaceText.Turn(text: "Brake · 230 m", brake: true, angle: -1.57)), "Brake, Left, 230 m")
        XCTAssertEqual(DriveLoop.speech(turn: RaceText.Turn(text: "Brake · 80 m", brake: true, angle: 1.07)), "Brake, Right, 80 m")
        XCTAssertEqual(DriveLoop.speech(turn: RaceText.Turn(text: "Right · 150 m", brake: false, angle: 1.07)), "Right, 150 m")
        XCTAssertEqual(DriveLoop.speech(turn: RaceText.Turn(text: "Brake · 0.1 mi", brake: true, angle: -1.57)), "Brake, Left, 0.1 mi")
        // (the distance a line names, as the game words it since Dec 24: waterfront/units.mjs distanceText)
        XCTAssertEqual(DriveLoop.metres(inLine: "Brake · 450 ft"), 137.16, accuracy: 1e-9)
        XCTAssertEqual(DriveLoop.metres(inLine: "Right · 0.1 mi"), 160.9344, accuracy: 1e-9)
        XCTAssertEqual(DriveLoop.metres(inLine: "Left · 1,250 ft"), 381, accuracy: 1e-9)
        XCTAssertEqual(DriveLoop.metres(inLine: "Left · 170 m"), 170)
        XCTAssertEqual(DriveLoop.metres(inLine: "Grab the NOS · tap Boost"), 0)
        let loop = try makeLoop(.race(rivals: 3, seed: 7))
        loop.autodrive = true
        let inputs = DriveLoop.Inputs()
        var spoken: [String] = []
        // the count, Go and ten seconds of the race
        for _ in 0..<Int(13.0 / Self.display) { spoken += loop.update(dt: Self.display, inputs: inputs).spoken }
        XCTAssertEqual(spoken, ["3", "2", "1", "Go"])
        // paused and resumed: the game's count-in, a digit each half second
        spoken += loop.update(dt: Self.display, inputs: inputs, commands: [.pause]).spoken
        spoken += loop.update(dt: Self.display, inputs: inputs, commands: [.resume]).spoken
        for _ in 0..<180 { spoken += loop.update(dt: Self.display, inputs: inputs).spoken }
        XCTAssertEqual(spoken, ["3", "2", "1", "Go", "3", "2", "1"])
        // on to the line
        var result: RaceResult?
        for _ in 0..<Int(200.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            spoken += out.spoken
            if out.phase == .finished { result = loop.result; break }
        }
        let line = try XCTUnwrap(result)
        XCTAssertEqual(spoken.last, "\(line.title), \(String(format: "%.1f seconds", line.seconds)), You earned $1,000")
        // (Node, the drive without the pause: "Brake, Left, 0.1 mi", "Right, 0.1 mi", "Brake, 0.1 mi", "Brake, Right, 0.1 mi",
        // "Left, 0.1 mi", "Brake, 0.1 mi", "Right, 0.1 mi", "Brake, 300 ft")
        let turns = Array(spoken.dropFirst(7).dropLast())
        for said in turns {
            let words = said.components(separatedBy: ", ")
            XCTAssertTrue(words.last.map { $0.hasSuffix(" ft") || $0.hasSuffix(" mi") } == true, "a distance in feet or miles: \(said)")
            XCTAssertGreaterThan(DriveLoop.metres(inLine: words.last ?? ""), 0, said)
            XCTAssertTrue(words.dropLast().allSatisfy { ["Brake", "Left", "Right"].contains($0) }, said)
        }
        // each turn's side is said once, as its line first shows: the five corners (no bend is called)
        let sides = turns.compactMap { said in ["Left", "Right"].first { said.contains($0) } }
        XCTAssertEqual(sides, ["Left", "Right", "Right", "Left", "Right"], "\(turns)")
        XCTAssertEqual(turns.first, "Brake, Left, 0.1 mi", "Mason St's corner, its side and its brake at once: \(turns)")
        XCTAssertGreaterThanOrEqual(turns.filter { $0.hasPrefix("Brake") }.count, 5, "every corner's brake call is said: \(turns)")
        XCTAssertLessThanOrEqual(turns.count, 14, "a few words a turn, not a line every ten metres: \(turns)")
        print("VoiceOver through the race: \(turns)")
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
        // (the opening race flashes the meter for its launch and words nothing: race/index.js `pay`, since the Dec 29 game)
        XCTAssertFalse(noteSeen, "the opening race's dashboard says nothing of the launch")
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
        // (Node: the one rival starts behind the cab on today's grid, visionos/.scratch/kit/grid-place.mjs)
        XCTAssertEqual(out.hud?.race?.place, "1st of 2")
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
        XCTAssertEqual(out.frame.racePhase, RacePhase.none)
        XCTAssertNil(out.hud?.race)
        for _ in 0..<Int(6.0 / Self.display) { out = loop.update(dt: Self.display, inputs: inputs) }
        XCTAssertEqual(out.frame.speed, 13.3, accuracy: 0.6, "and the sightseeing drive cruises again")
    }

    /// The web game's pause rule (waterfront/race/pause.mjs) through the loop: a pause in the start
    /// count begins that count again; a pause after Go counts 3, 2, 1 in 1.5 s before the race runs on.
    func testAPausedRaceCountsInBeforeItRunsAgain() throws {
        let loop = try makeLoop(.race(rivals: 3, seed: 7))
        var inputs = DriveLoop.Inputs()
        inputs.mode = .controller
        var pad = PadState()
        pad.rightTrigger = 1
        inputs.pad = pad
        var labels: [String] = []
        for _ in 0..<135 {
            let out = loop.update(dt: Self.display, inputs: inputs)
            XCTAssertEqual(out.hold, .running)
            for e in out.events where e.type == "count" { labels.append(e.label ?? "?") }
        }
        XCTAssertEqual(labels, ["3", "2"], "a second and a half into the start count")
        // paused in the count
        var out = loop.update(dt: Self.display, inputs: inputs, commands: [.togglePause])
        XCTAssertEqual(out.phase, .paused)
        XCTAssertEqual(out.hold, .held)
        let held = loop.core.frame
        for _ in 0..<90 { XCTAssertEqual(loop.update(dt: Self.display, inputs: inputs).ticks, 0) }
        XCTAssertEqual(loop.core.frame, held)
        // resumed: no count-in before Go, the whole start count again
        out = loop.update(dt: Self.display, inputs: inputs, commands: [.resume])
        XCTAssertEqual(out.phase, .driving)
        XCTAssertEqual(out.hold, .running)
        XCTAssertTrue(out.events.contains { $0.type == "count-restart" })
        XCTAssertNotNil(out.hud, "the dashboard is drawn again at once")
        XCTAssertNil(out.hud?.race?.count, "the old label goes")
        labels = []
        var ticksToGo = out.ticks
        var launch: String?
        var went = false
        for _ in 0..<600 where !went {
            let next = loop.update(dt: Self.display, inputs: inputs)
            ticksToGo += next.ticks
            for e in next.events {
                if e.type == "count" || e.type == "go" { labels.append(e.label ?? "?") }
                if e.type == "go" { went = true }
                if e.type == "launch" { launch = e.kind }
            }
        }
        XCTAssertEqual(labels, ["3", "2", "1", "Go"])
        XCTAssertEqual(ticksToGo, loop.core.race?.timing.goTicks, "a second's lead, three notes a second apart, then Go")
        XCTAssertEqual(launch, "wheelspin", "the launch started over with the count: the pedal was held through all of it")

        // five seconds of racing, then the app goes out of sight
        for _ in 0..<450 { out = loop.update(dt: Self.display, inputs: inputs) }
        XCTAssertEqual(out.frame.racePhase, .racing)
        XCTAssertGreaterThan(out.frame.speed, 15)
        let clock = loop.core.frame[.raceClock]
        out = loop.update(dt: Self.display, inputs: inputs, commands: [.pause])
        XCTAssertEqual(out.phase, .paused)
        XCTAssertTrue(out.phaseChanged)
        XCTAssertEqual(out.hold, .held)
        for _ in 0..<45 { XCTAssertEqual(loop.update(dt: Self.display, inputs: inputs).ticks, 0) }
        // resumed: 3, 2, 1 for half a second each, the race held, "Get ready"
        out = loop.update(dt: Self.display, inputs: inputs, commands: [.resume])
        XCTAssertEqual(out.phase, .driving)
        XCTAssertEqual(out.hold, .countIn(3))
        XCTAssertEqual(out.ticks, 0)
        XCTAssertEqual(out.hud?.race?.count, "3")
        XCTAssertEqual(out.hud?.race?.go, false)
        XCTAssertEqual(out.hud?.race?.note, "Get ready")
        var shown = ["3"]
        var heldFrames = 1
        while heldFrames < 1000 {
            out = loop.update(dt: Self.display, inputs: inputs)
            if !out.hold.holdsSim { break }
            heldFrames += 1
            XCTAssertEqual(out.ticks, 0)
            if let c = out.hud?.race?.count, shown.last != c { shown.append(c) }
        }
        XCTAssertEqual(shown, ["3", "2", "1"])
        XCTAssertEqual(heldFrames, 135, "a second and a half at 90 frames a second")
        XCTAssertEqual(out.frame[.raceClock], clock + Double(out.ticks) / 60, accuracy: 1e-9, "the race clock stood still")
        XCTAssertNotEqual(out.hud?.race?.note, "Get ready")
        XCTAssertNil(out.hud?.race?.count)

        // the app was away (a long gap between frames, as the web game's hidden tab): the same count-in
        for _ in 0..<30 { _ = loop.update(dt: Self.display, inputs: inputs) }
        out = loop.update(dt: 2.5, inputs: inputs)
        XCTAssertEqual(out.phase, .driving)
        XCTAssertEqual(out.hold, .held)
        XCTAssertEqual(out.ticks, 0)
        XCTAssertEqual(loop.update(dt: Self.display, inputs: inputs).hold, .countIn(3))
        // the unattended drive is never held for a slow frame, and nor is the sightseeing drive
        let unattended = try makeLoop(.race(rivals: 1, seed: 3))
        unattended.autodrive = true
        out = unattended.update(dt: 2.5, inputs: DriveLoop.Inputs())
        XCTAssertEqual(out.hold, .running)
        XCTAssertGreaterThan(out.ticks, 0)
        let street = try makeLoop(.cruise)
        out = street.update(dt: 2.5, inputs: DriveLoopTests.cruising())
        XCTAssertEqual(out.hold, .running)
        XCTAssertGreaterThan(out.ticks, 0)
        XCTAssertEqual(street.core.racePause(stop: true, dt: Self.display), .running, "no race, nothing to hold")
    }

    /// The web game's first-race NOS hint (waterfront/race/nos-hint.mjs): shown on the way to the first
    /// bottles, worded for the control in use, kept between races so it shows once, and gone for good
    /// after the first burst.
    func testTheNOSHintNamesTheControlInUseAndIsRemembered() throws {
        let slice = try SliceData.load(Paths.slice)
        let record = "fogcity.race.nosHint"
        let loop = DriveLoop(core: try makeCore(), slice: slice, eye: Self.eye, plan: .race(rivals: 3, seed: 7))
        XCTAssertEqual(loop.kept, [:])
        var inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        inputs.assist.moving = true
        inputs.assist.pace = 2
        var first: String?
        var stored: [String] = []
        var launches = 0
        for _ in 0..<Int(30.0 / Self.display) where first == nil {
            let out = loop.update(dt: Self.display, inputs: inputs)
            for e in out.events where e.type == "store" { stored.append((e.key ?? "?") + " " + (e.text ?? "?")) }
            for e in out.events where e.type == "launch" { launches += 1 }
            first = out.hud?.race?.hint
        }
        XCTAssertEqual(first, "Grab the NOS · tap Boost", "look and pinch: the panel's Boost button")
        // (the hint's own record: Bay FM's host keeps its place in the guide on the device too, once it has told one)
        XCTAssertEqual(stored.filter { $0.hasPrefix(record + " ") }, [record + " {\"approached\":true,\"used\":false}"])
        XCTAssertEqual(loop.kept[record], "{\"approached\":true,\"used\":false}")
        XCTAssertEqual(launches, 0, "assisted driving's pace is automatic gas: no wheelspin at the start")
        // a keyboard, then a controller: the hint names the control last used
        func hint(after change: (inout DriveLoop.Inputs) -> Void) -> String? {
            change(&inputs)
            var seen: String?
            for _ in 0..<20 {
                if let race = loop.update(dt: Self.display, inputs: inputs).hud?.race { seen = race.hint }
            }
            return seen
        }
        let withKeys = hint(after: { $0.keys = [.left] })
        XCTAssertEqual(withKeys, "Grab the NOS · Shift to use it")
        var trigger = PadState()
        trigger.rightTrigger = 0.9
        let withPad = hint(after: { $0.keys = []; $0.pad = trigger })
        // (the boost on a controller is A since the Dec 29 game: nos-hint.mjs BOOST_KEY)
        XCTAssertEqual(withPad, "Grab the NOS · A to use it")
        // it shows for five seconds
        var gone = false
        for _ in 0..<Int(6.0 / Self.display) where !gone {
            if let race = loop.update(dt: Self.display, inputs: inputs).hud?.race, race.hint == nil { gone = true }
        }
        XCTAssertTrue(gone)

        // the next race on this device: no "Grab the NOS" on the way past the first bottles
        let again = DriveLoop(core: try makeCore(), slice: slice, eye: Self.eye, plan: .race(rivals: 3, seed: 7), kept: loop.kept)
        inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        inputs.assist.moving = true
        inputs.assist.pace = 2
        var hints = Set<String>()
        for _ in 0..<Int(20.0 / Self.display) {
            let out = again.update(dt: Self.display, inputs: inputs)
            if let h = out.hud?.race?.hint { hints.insert(h) }
            XCTAssertFalse(out.events.contains { $0.type == "store" && $0.key == record })
        }
        // (nos-hint.mjs: the approach hint in the first race only; the boost still unused, "NOS ready" comes
        // after the first bottle in any race)
        XCTAssertFalse(hints.contains { $0.hasPrefix("Grab the NOS") }, "shown in the first race only: \(hints)")
        XCTAssertTrue(hints.isSubset(of: ["NOS ready · tap Boost"]), "\(hints)")
        XCTAssertGreaterThan(again.core.frame[.best], 400, "past the first row of bottles")

        // a burst is remembered at once (the game's test driver fires its launch bonus early)
        let fired = DriveLoop(core: try makeCore(), slice: slice, eye: Self.eye, plan: .race(rivals: 3, seed: 7))
        fired.autodrive = true
        for _ in 0..<Int(10.0 / Self.display) { _ = fired.update(dt: Self.display, inputs: DriveLoop.Inputs()) }
        XCTAssertEqual(fired.kept[record], "{\"approached\":false,\"used\":true}")
        // and a record that cannot be read is no record
        let core = try makeCore()
        try core.startRace(rivals: 1, seed: 1, kept: [record: "{broken"])
        XCTAssertEqual(core.frame.racePhase, .countdown)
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
