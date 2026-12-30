import XCTest
import simd
@testable import FogCityDriveKit

/// A taxi shift: the web game's fares over the course's streets (visionos/core/fare-session.mjs;
/// visionos/tests/fares.spec-node.mjs holds a whole shift to the game's own on its whole city, tick
/// for tick). Here: the same shift under Apple's JavaScript engine against what Node recorded
/// through the same bridge calls (visionos/tools/export-reference.mjs), the shift's numbers and
/// words as the kit decodes them, the drive's loop running a shift with its fare button, and what
/// a booking costs a tick.
final class FareTests: XCTestCase {
    struct Reference: Decodable {
        struct Event: Decodable {
            var tick: Int
            var event: DriveEvent
            enum Keys: String, CodingKey { case tick }
            init(from decoder: Decoder) throws {
                tick = try decoder.container(keyedBy: Keys.self).decode(Int.self, forKey: .tick)
                event = try DriveEvent(from: decoder)
            }
        }
        struct Words: Decodable {
            var tick: Int
            var text: FareText?
        }
        /// The game's fare run as its pages show it (drive-core.mjs fareRunText).
        struct RunWords: Decodable {
            var tick: Int
            var text: FareRunText?
        }
        /// The app's end of the drive ending the fare run still on: its card and the events with it.
        struct End: Decodable {
            var card: FareRunCard?
            var events: [DriveEvent]
        }
        /// Where the game's own markers.js put each piece of the mark (visionos/tools/game-markers.mjs
        /// drawn): matrices column-major, as three.js keeps them; a hidden piece null.
        struct Drawn: Decodable {
            struct Placed: Decodable {
                var matrix: [Double]
                var opacity: Double
            }
            var kind: String
            var pieces: [String: Placed?]
            var standIn: [Double]?
        }
        struct Marks: Decodable {
            var tick: Int
            var marks: [Double]
            var drawn: Drawn?
        }
        struct Again: Decodable {
            var wallet: ShiftInfo.Wallet
            var frame: [Double]
        }
        var fields: [String]
        var every: Int
        var textEvery: Int
        var ticks: Int
        var call: [Double]
        var people: Int
        var info: ShiftInfo
        var start: [Double]
        var frames: [[Double]]
        var events: [Event]
        var texts: [Words]
        var runTexts: [RunWords]
        var marks: [Marks]
        var final: [Double]
        var finalText: FareText?
        var finalRun: FareRunText?
        var end: End
        var kept: [String: String]
        var again: Again
        /// A shift on empty pavements: its pickups' marks with the game's stand-in rider.
        var bare: [Marks]
    }

    /// The game's own guide pace (tour.mjs: 23.8 m/s), as the reference shift drives.
    static let guided = DriveInput.assist(cruise: 23.8, gas: 0, brake: 0, lane: 0)
    static let walletKey = "fog-city-waterfront.wallet.v2"
    static let tripsKey = "fog-city-vision.trips"
    /// waterfront/sticky/store.mjs's key: the best fare run and the runs kept.
    static let runKey = "fog-city-sticky.v1"

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-fares.json")))
    }

    /// A drive among the game's traffic with the people on its pavements, as the app makes it for a shift.
    func makeCore(people: Bool = true) throws -> DriveCore {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        if people { try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8)) }
        return core
    }

    /// Two marks are the same stop, each number within a millionth (the pulse and the bob are sines
    /// of the drive's clock: the two engines may differ in the last bit).
    static func alike(_ a: FareMark?, _ b: FareMark?) -> Bool {
        guard let a, let b else { return a == nil && b == nil }
        func near(_ x: Double, _ y: Double) -> Bool { abs(x - y) <= 1e-6 * max(1, abs(y)) }
        let s = a.stop, t = b.stop
        guard s.pickup == t.pickup, s.standIn == t.standIn else { return false }
        let stops: [(Double, Double)] = [(s.x, t.x), (s.y, t.y), (s.z, t.z), (s.band, t.band), (s.disc, t.disc), (s.curtain, t.curtain), (s.curtainTurn, t.curtainTurn),
                                         (s.beacon, t.beacon), (s.beaconY, t.beaconY), (s.beaconTurn, t.beaconTurn), (s.column, t.column), (s.columnWidth, t.columnWidth)]
        for pair in stops where !near(pair.0, pair.1) { return false }
        return true
    }

    /// Two events are the same: the same kind, phase, ride, words and whole numbers, and every
    /// measure within a millionth (the two engines' Math may differ in the last bit).
    static func same(_ a: DriveEvent, _ b: DriveEvent) -> Bool {
        func near(_ x: Double?, _ y: Double?) -> Bool {
            guard let x, let y else { return x == nil && y == nil }
            return abs(x - y) <= 1e-6 * max(1, abs(y))
        }
        func stop(_ p: FareStop?, _ q: FareStop?) -> Bool {
            guard let p, let q else { return p == nil && q == nil }
            return p.street == q.street && p.side == q.side && near(p.x, q.x) && near(p.z, q.z) && near(p.heading, q.heading) && near(p.s, q.s)
        }
        return a.type == b.type && a.phase == b.phase && a.trip == b.trip && a.manual == b.manual && a.hailed == b.hailed && a.depleted == b.depleted
            && a.key == b.key && a.text == b.text && a.event == b.event && a.fault == b.fault && a.rides == b.rides && a.wall == b.wall
            && a.amount == b.amount && a.quote == b.quote && a.quoteCents == b.quoteCents && a.damageCents == b.damageCents && a.shiftCents == b.shiftCents
            && near(a.allowance, b.allowance) && near(a.metres, b.metres) && near(a.left, b.left) && near(a.overdue, b.overdue) && near(a.seconds, b.seconds)
            && near(a.speed, b.speed) && near(a.x, b.x) && near(a.z, b.z) && near(a.s, b.s) && stop(a.pickup, b.pickup) && stop(a.drop, b.drop)
            // (the fare run's cues: whole cents, the game's words)
            && a.cue == b.cue && a.found == b.found && a.move == b.move && a.fare == b.fare && a.multiplier == b.multiplier && a.extra == b.extra
            && a.total == b.total && a.late == b.late && a.mood == b.mood && a.line == b.line && a.who == b.who && a.cents == b.cents
            && a.stars == b.stars && a.word == b.word && a.id == b.id && a.title == b.title && a.best == b.best && a.fares == b.fares
            && a.count == b.count && a.isBest == b.isBest
    }

    /// The numbers the kit reads a shift by are the bundle's: the frame's fare phase and rider, the
    /// rows of the stop's mark, and how the mark is drawn.
    func testTheShiftsNumbersAreTheBundles() throws {
        let core = try makeCore(people: false)
        let api = try XCTUnwrap(core.context.objectForKeyedSubscript("FogCityDriveCore"))
        let phases = try XCTUnwrap(api.objectForKeyedSubscript("FARE_PHASES")?.toDictionary() as? [String: NSNumber])
        XCTAssertEqual(phases.count, FarePhase.allCases.count)
        for phase in FarePhase.allCases { XCTAssertEqual(phases["\(phase)"]?.intValue, phase.rawValue, "\(phase)") }
        let riders = try XCTUnwrap(api.objectForKeyedSubscript("RIDER_STATES")?.toDictionary() as? [String: NSNumber])
        XCTAssertEqual(riders.count, RiderState.allCases.count)
        for state in RiderState.allCases { XCTAssertEqual(riders[state.name]?.intValue, state.rawValue, state.name) }
        XCTAssertEqual(api.objectForKeyedSubscript("MARK_STOP")?.toArray() as? [String], FareMark.stopFields)
        let runStates = try XCTUnwrap(api.objectForKeyedSubscript("FARE_RUN_STATES")?.toDictionary() as? [String: NSNumber])
        XCTAssertEqual(runStates.count, FareRunState.allCases.count)
        for state in FareRunState.allCases { XCTAssertEqual(runStates["\(state)"]?.intValue, state.rawValue, "\(state)") }

        // outside a shift: nothing of one
        XCTAssertNil(core.shift)
        XCTAssertNil(core.fareText())
        XCTAssertNil(core.fareMarks())
        XCTAssertNil(core.fareRunText())
        XCTAssertNil(core.endFareRun())
        XCTAssertEqual(core.frame.fareRun, FareRunState.none)
        XCTAssertFalse(core.requestFare(assisted: true))
        XCTAssertFalse(core.cancelFare())
        XCTAssertEqual(core.frame.farePhase, FarePhase.none)
        XCTAssertEqual(core.frame[.fareMetres], -1)

        let info = try core.startShift()
        XCTAssertEqual(core.shift, info)
        // (the fare run begins with the first fare offered: nothing of it yet)
        XCTAssertEqual(core.frame.fareRun, FareRunState.none)
        XCTAssertEqual(core.fareRunText()?.isEmpty, true)
        XCTAssertNil(core.fareRunResult())
        XCTAssertEqual(info.phases, phases.mapValues(\.intValue))
        XCTAssertEqual(info.riders, riders.mapValues(\.intValue))
        XCTAssertEqual(info.wallet, ShiftInfo.Wallet(cents: 0, rides: 0), "a new device's wallet")
        XCTAssertEqual(info.streets, 31, "the course's streets the dispatch books rides over")
        // (markers.js: a ring 3.5 to 4.2 m round the stop over a pool of light 5.2 m across, a curtain
        // 2.6 m high, a 60 m beam, the pickup's green and the drop's warm gold)
        XCTAssertEqual(info.mark.pickup, "#5df2a8")
        XCTAssertEqual(info.mark.drop, "#ff9f1c")
        XCTAssertEqual(info.mark.band, [3.5, 4.2])
        XCTAssertEqual(info.mark.pool.radius, 5.2)
        XCTAssertEqual(info.mark.pool.peak, 1.0755, accuracy: 1e-4)
        XCTAssertEqual(info.mark.curtain.height, 2.6)
        XCTAssertEqual(info.mark.beam.height, 60)
        XCTAssertEqual(info.mark.beam.radius, 1.5)
        XCTAssertEqual(info.mark.beam.strength, 0.95)
        XCTAssertEqual(info.mark.beacon.radius, 0.25)
        XCTAssertEqual(info.mark.rider, FareMarkStyle.StandIn(out: 3.1, lift: 0.4, haloLift: 0.02))

        // a shift needs the street's traffic
        let quiet = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertThrowsError(try quiet.startShift())
        XCTAssertNil(quiet.shift)
        // and a new drive, the people handed over again, or a race ends it
        core.reset()
        XCTAssertNil(core.shift)
        XCTAssertNil(core.fareText())
        try core.startShift()
        _ = try core.startRace(rivals: 1)
        XCTAssertNil(core.shift)
    }

    /// Four minutes of a taxi shift with the assisted driver at the game's guide pace among the
    /// traffic and the people, through its second ride paid: the cab's frames, the fares' events,
    /// the dashboard's words and the stop's mark as Node has them, and the wallet the device is
    /// told to keep, which the next shift takes up.
    func testTheReferenceShiftReplaysInJavaScriptCore() throws {
        let ref = try reference()
        XCTAssertEqual(ref.fields, FrameField.names)
        let input = DriveCoreTests.input(ref.call)
        XCTAssertEqual(input, Self.guided)
        let core = try makeCore()
        XCTAssertEqual(core.people, ref.people)
        let info = try core.startShift()
        XCTAssertEqual(info, ref.info)
        XCTAssertTrue(TrafficTests.same(core.frame.values, ref.start), "the shift's first frame")

        var sample = 0, firstDivergence: Int?, worstEarly = 0.0, worstPosition = 0.0
        var events: [Reference.Event] = [], kept: [String: String] = [:]
        var words = 0, wordsSame = 0, marked = 0, runWords = 0
        var phases = Set<FarePhase>(), riders = Set<RiderState>()
        for tick in 0..<ref.ticks {
            let frame = core.step(input)
            for event in core.takeEvents() where ["fare", "door", "store", "hit", "recover", "run"].contains(event.type) {
                events.append(Reference.Event(tick: tick, event: event))
                if event.type == "store", let key = event.key, let text = event.text { kept[key] = text }
            }
            phases.insert(frame.farePhase)
            riders.insert(frame.riderState)
            if tick % ref.every == 0, sample < ref.frames.count {
                let want = ref.frames[sample]
                let apart = abs(frame[.x] - want[FrameField.x.rawValue]) + abs(frame[.y] - want[FrameField.y.rawValue]) + abs(frame[.z] - want[FrameField.z.rawValue])
                worstPosition = max(worstPosition, apart)
                if tick < 600 { worstEarly = max(worstEarly, apart) }
                let same = TrafficTests.same(frame.values, want)
                if !same && firstDivergence == nil { firstDivergence = tick }
                if tick < 600 { XCTAssertTrue(same, "tick \(tick): the cab and its fare as Node has them") }
                sample += 1
            }
            if tick % ref.textEvery == 0, firstDivergence == nil {
                // (the dashboard's words are the game's, as Node words them; the mark where Node has it)
                if let want = ref.texts.first(where: { $0.tick == tick }) {
                    let got = core.fareText()
                    XCTAssertNotNil(got, "tick \(tick)")
                    words += 1
                    if got == want.text { wordsSame += 1 } else { XCTFail("tick \(tick): the shift's words \(String(describing: got)), Node's \(String(describing: want.text))") }
                }
                // (and the game's fare run as its pages show it)
                if let want = ref.runTexts.first(where: { $0.tick == tick }) {
                    XCTAssertEqual(core.fareRunText(), want.text, "tick \(tick): the fare run's words")
                    runWords += 1
                }
                let want = ref.marks.first(where: { $0.tick == tick }).flatMap { FareMark.parse($0.marks) }
                XCTAssertTrue(Self.alike(core.fareMarks(), want), "tick \(tick): the stop's mark")
                if want != nil { marked += 1 }
            }
        }
        let fares = events.filter { $0.event.type == "fare" }
        print("JSC shift replay: \(ref.ticks) ticks; first divergence at tick \(firstDivergence.map(String.init) ?? "none"); worst position error \(worstPosition) m (first 10 s: \(worstEarly) m); fares: \(fares.map { "\($0.tick) \($0.event.phase ?? "") \($0.event.trip ?? "")" }.joined(separator: ", ")); words compared at \(words) samples (\(wordsSame) the same), the mark at \(marked)")
        XCTAssertEqual(sample, ref.frames.count)
        XCTAssertLessThan(worstEarly, 1e-6, "the first ten seconds drive the same under JavaScriptCore")
        // the first ride is booked in the first second, under both engines alike
        let firstBooking = try XCTUnwrap(fares.first, "a ride was booked")
        XCTAssertEqual(firstBooking.tick, ref.events.first { $0.event.type == "fare" }?.tick)
        XCTAssertEqual(firstBooking.event.phase, "booked")
        XCTAssertEqual(firstBooking.event.trip, "vision-1")
        XCTAssertEqual(firstBooking.event.manual, false)
        XCTAssertNotNil(firstBooking.event.pickup)
        XCTAssertNotNil(firstBooking.event.drop)
        XCTAssertTrue(phases.isSuperset(of: [FarePhase.none, FarePhase.pickup, FarePhase.drop, FarePhase.complete]), "\(phases)")
        XCTAssertTrue(riders.isSuperset(of: [.boarding, .boarded, .exiting]), "the rider got in and out: \(riders)")
        if firstDivergence == nil {
            // the same shift: every event, the words and the wallet as Node has them
            XCTAssertEqual(events.map(\.tick), ref.events.map(\.tick))
            XCTAssertEqual(events.count, ref.events.count)
            for (got, want) in zip(events, ref.events) {
                XCTAssertTrue(Self.same(got.event, want.event), "tick \(want.tick): \(got.event), Node's \(want.event)")
            }
            XCTAssertEqual(words, ref.texts.count)
            XCTAssertEqual(runWords, ref.runTexts.count)
            XCTAssertEqual(marked, ref.marks.count)
            XCTAssertTrue(TrafficTests.same(core.frame.values, ref.final), "the shift ends where Node's does")
            XCTAssertEqual(core.fareText(), ref.finalText)
            XCTAssertEqual(core.fareRunText(), ref.finalRun)
        } else {
            XCTAssertLessThan(worstPosition, 25, "a last-bit divergence stays a nudge, not a different drive")
        }
        // the game's fare run began with the first fare offered and is on: its panel shows (or, as the
        // shift ends a moment after the second fare is paid, its tip in the panel's place: Node's last
        // words), the trip meter does not (the game hides it), and each fare paid paid its tips into the wallet
        XCTAssertEqual(core.frame.fareRun, FareRunState.on)
        let runWordsNow = core.fareRunText()
        XCTAssertTrue(runWordsNow?.panel != nil || runWordsNow?.tip != nil, "the run's panel, or the tip in its place")
        XCTAssertNil(core.fareText()?.meter)
        XCTAssertNil(core.fareRunResult(), "no card while the run is on")
        let runs = events.filter { $0.event.type == "run" }
        XCTAssertEqual(runs.first?.event.cue, "begin")
        XCTAssertEqual(runs.first?.tick, fares.first?.tick, "the run begins with the first fare offered")
        let pays = runs.filter { $0.event.cue == "pay" }
        // two rides paid, each in full, and the device told to keep the wallet under the game's own key
        let paid = fares.filter { $0.event.phase == "paid" }
        XCTAssertEqual(paid.count, 2)
        XCTAssertEqual(pays.map(\.event.trip), paid.map(\.event.trip), "the run pays each fare the meter paid")
        for ride in paid { XCTAssertEqual(ride.event.amount, ride.event.quote, "\(ride.event.trip ?? "") paid in full") }
        for (pay, ride) in zip(pays, paid) {
            XCTAssertEqual(pay.event.fare, ride.event.amount, "the run's pay starts from the meter's fare")
            XCTAssertEqual((pay.event.fare ?? 0) + (pay.event.extra ?? 0), pay.event.total ?? -1)
        }
        let total = paid.compactMap(\.event.amount).reduce(0, +) + pays.compactMap(\.event.extra).reduce(0, +)
        XCTAssertGreaterThan(pays.compactMap(\.event.extra).reduce(0, +), 0, "the guided pace earns some tip")
        XCTAssertEqual(core.frame.shiftCents, Int(total))

        // the drive's end ends the run: its card, as Node's, and its record for the device to keep
        let card = try XCTUnwrap(core.endFareRun(), "the run's card")
        let ended = core.takeEvents()
        for event in ended where event.type == "store" { if let key = event.key, let text = event.text { kept[key] = text } }
        XCTAssertEqual(card.count, 2)
        XCTAssertEqual(card.cents, pays.compactMap(\.event.total).map { Int($0) }.reduce(0, +))
        XCTAssertTrue(card.isBest)
        XCTAssertEqual(card.best, "New best!")
        XCTAssertTrue(card.title.hasPrefix("Shift total $"), card.title)
        XCTAssertTrue(ended.contains { $0.type == "run" && $0.cue == "card" && $0.title == card.title })
        XCTAssertNotNil(kept[Self.runKey], "the run's record, under the game's own key")
        XCTAssertEqual(core.fareRunResult(), card)
        XCTAssertEqual(core.frame.fareRun, FareRunState.on, "the frame is the last tick's")
        if firstDivergence == nil {
            XCTAssertEqual(card, ref.end.card)
            XCTAssertEqual(ended.count, ref.end.events.count)
            for (got, want) in zip(ended, ref.end.events) { XCTAssertTrue(Self.same(got, want), "the end: \(got), Node's \(want)") }
            XCTAssertEqual(kept, ref.kept)
        }
        XCTAssertEqual(core.frame.shiftRides, 2)
        XCTAssertEqual(kept[Self.tripsKey], "2")
        XCTAssertNotNil(kept[Self.walletKey])

        // the next shift takes the wallet up from what the device kept
        let next = try core.startShift(kept: kept)
        XCTAssertEqual(next.wallet, ShiftInfo.Wallet(cents: Int(total), rides: 2))
        if firstDivergence == nil {
            XCTAssertEqual(next.wallet, ref.again.wallet)
            XCTAssertTrue(TrafficTests.same(core.frame.values, ref.again.frame))
        }
        XCTAssertEqual(core.frame.shiftCents, Int(total))
        XCTAssertEqual(core.fareText()?.shift.total, FareHUD.dollars(Int(total)))
        XCTAssertEqual(core.fareText()?.shift.rides, "2 rides")
        // (an unreadable record is no record: a new wallet)
        XCTAssertEqual(try core.startShift(kept: [Self.walletKey: "{not json"]).wallet.cents, 0)
    }

    /// The drive's loop runs a shift: the plan starts one, the dashboard has its words, the fare
    /// button gives the ride in hand up (its rider never boards, nothing is paid), what the device
    /// keeps is the shift's, and a new plan ends it. A core without traffic drives the sightseeing
    /// drive instead.
    func testTheLoopRunsAShiftWithItsFareButton() throws {
        let core = try makeCore()
        let slice = try SliceData.load(Paths.slice)
        let loop = DriveLoop(core: core, slice: slice, eye: TrafficTests.eye, plan: .shift)
        XCTAssertEqual(loop.plan, .shift)
        XCTAssertNotNil(core.shift, "the plan starts a shift")
        var inputs = TrafficTests.cruising()
        let dt = core.info.dt
        var step = loop.standing()
        XCTAssertEqual(step.hud?.fare?.shift.total, "$0.00")
        XCTAssertNil(step.hud?.fare?.note, "the game's line for its Ride Along driver with no ride is left out")
        // the assisted driver asks for its own ride: booked in the first second
        var booked: DriveEvent?
        for _ in 0..<120 where booked == nil {
            step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            booked = step.events.first { $0.type == "fare" && $0.phase == "booked" }
        }
        let ride = try XCTUnwrap(booked, "the assisted driver booked a ride")
        XCTAssertEqual(ride.trip, "vision-1")
        XCTAssertEqual(ride.manual, false)
        XCTAssertEqual(loop.kept[Self.tripsKey], "1", "the trips booked, for the device to keep")
        XCTAssertTrue(step.frame.fareInHand)
        XCTAssertEqual(step.frame.farePhase, FarePhase.pickup)
        XCTAssertEqual(step.frame[.fareQuote], ride.quoteCents ?? -1)
        // (the dashboard at once: the way to the rider, the trip meter's quote, the button to give it
        // up; and VoiceOver hears the fare's line)
        let fare = try XCTUnwrap(step.hud?.fare, "the dashboard has the fare")
        // (the ride asked for began the game's fare run; its ride box waits for the rider in the car,
        // and with none and no move made the panel is hidden: sticky/index.js hud, issue 488)
        XCTAssertEqual(step.frame.fareRun, FareRunState.on)
        XCTAssertNil(fare.meter, "the game hides its trip meter while the fare run is on")
        XCTAssertNil(step.hud?.fareRun?.panel, "no ride box before the rider is aboard")
        XCTAssertNil(step.hud?.bumps, "no bump meter before the rider is aboard")
        XCTAssertNil(step.hud?.shiftCard)
        XCTAssertTrue(step.events.contains { $0.type == "run" && $0.cue == "begin" })
        XCTAssertEqual(fare.button, "Cancel fare")
        XCTAssertTrue(fare.buttonActs)
        XCTAssertTrue(fare.cancels)
        // (instruments.js: the way to the rider in a straight line, and no line for a pickup on its way)
        XCTAssertTrue(fare.direction?.hasPrefix("Pickup · ") == true, fare.direction ?? "no direction")
        XCTAssertNil(fare.note)
        XCTAssertNil(fare.goal, "the assisted driver's ride has no arrow over the road")
        // (and the stop is marked in the pickup's colour, with the people on the pavements: no stand-in rider)
        let mark = try XCTUnwrap(step.fareMark, "the stop is marked")
        XCTAssertTrue(mark.stop.pickup)
        XCTAssertFalse(mark.stop.standIn)
        XCTAssertEqual(FareMarkPose(mark, style: try XCTUnwrap(core.shift).mark).kind, "pickup")

        // the fare button gives it up: no rider, no money
        step = loop.advance(dt: dt, inputs: inputs, commands: [.fare], pace: .tick(away: false))
        XCTAssertTrue(step.events.contains { $0.type == "fare" && $0.phase == "cancelled" && $0.trip == "vision-1" }, "\(step.events.map(\.type))")
        XCTAssertFalse(step.frame.fareInHand)
        XCTAssertEqual(step.frame.shiftCents, 0)
        XCTAssertNotNil(step.hud?.fare)
        XCTAssertNil(step.hud?.fare?.meter, "no trip meter without a ride")
        XCTAssertNil(step.fareMark, "no stop to mark")
        // (letting the rider go ends the shift with no card and no note: main.js letRiderOut calls the
        // sticky's stopShift)
        XCTAssertTrue(step.events.contains { $0.type == "run" && $0.cue == "stop" })
        XCTAssertEqual(step.frame.fareRun, FareRunState.none)
        XCTAssertNil(step.hud?.shiftCard)
        XCTAssertNil(step.hud?.fareRun?.note)

        // the E key and the controller's X ask (the assisted driver's own ask comes a second later)
        inputs.assist.moving = false
        step = loop.advance(dt: dt, inputs: inputs, commands: [.askFare], pace: .tick(away: false))
        XCTAssertTrue(step.events.contains { $0.type == "fare" && $0.phase == "booked" && $0.trip == "vision-2" }, "asked for by the key")
        XCTAssertEqual(loop.kept[Self.tripsKey], "2")
        // (and a new shift begins with that rider, in the tick after the press)
        XCTAssertTrue(step.events.contains { $0.type == "run" && $0.cue == "begin" }, "\(step.events.map { $0.cue ?? $0.type })")
        XCTAssertEqual(step.frame.fareRun, FareRunState.on)

        // a new plan ends the shift
        step = loop.advance(dt: dt, inputs: inputs, commands: [.start(.cruise)], pace: .tick(away: false))
        XCTAssertNil(core.shift)
        XCTAssertNil(step.hud?.fare)
        XCTAssertNil(step.hud?.fareRun)
        XCTAssertEqual(step.frame.fareRun, FareRunState.none)
        XCTAssertEqual(step.frame.farePhase, FarePhase.none)
        // and the next shift keeps counting the trips from what the loop kept
        step = loop.advance(dt: dt, inputs: inputs, commands: [.start(.shift)], pace: .tick(away: false))
        XCTAssertNotNil(core.shift)
        for _ in 0..<120 { step = loop.advance(dt: dt, inputs: TrafficTests.cruising(), pace: .tick(away: false)); if step.frame.fareInHand { break } }
        XCTAssertEqual(loop.kept[Self.tripsKey], "3", "a trip's id is new to the wallet across shifts")

        // without the street's traffic, the shift is the sightseeing drive
        let quiet = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let plain = DriveLoop(core: quiet, slice: slice, eye: TrafficTests.eye, plan: .shift)
        XCTAssertEqual(plain.plan, .cruise)
        XCTAssertNil(quiet.shift)
        XCTAssertNil(plain.standing().hud?.fare)
    }

    /// Two matrices are the same place, turn and scale: the turn and scale within a hundred
    /// thousandth, the place within 2 mm (the kit's are 32-bit floats, and the drive's metres run to
    /// thousands).
    static func near(_ m: simd_float4x4, _ want: [Double]) -> Bool {
        guard want.count == 16 else { return false }
        for c in 0..<4 {
            for r in 0..<4 where abs(Double(m[c][r]) - want[c * 4 + r]) > (c == 3 ? 2e-3 : 1e-5) { return false }
        }
        return true
    }

    /// The stop's band, pool of light, curtain, beam and beacon, and on empty pavements the game's
    /// stand-in rider and its halo, are placed and shown as the game's own markers.js places and
    /// shows them, beside the same drive in Node, from the same mark rows (the beam unturned, as the
    /// game places its column; turned to an eye it faces that eye about its foot).
    func testTheMarkIsPosedAsMarkersJSPosesIt() throws {
        let ref = try reference()
        let style = ref.info.mark
        let samples = ref.marks.filter { $0.drawn != nil } + ref.bare
        // (17 drawn marks in Dec 30's reference: the rides are booked further on today)
        XCTAssertGreaterThan(ref.marks.filter { $0.drawn != nil }.count, 12)
        XCTAssertEqual(ref.bare.count, 12)
        var pieces = 0, standIns = 0, beams = 0
        for sample in samples {
            let drawn = try XCTUnwrap(sample.drawn)
            let mark = try XCTUnwrap(FareMark.parse(sample.marks), "tick \(sample.tick)")
            let pose = FareMarkPose(mark, style: style)
            XCTAssertEqual(pose.kind, drawn.kind == style.pickup ? "pickup" : "drop", "tick \(sample.tick)")
            XCTAssertEqual(drawn.pieces.count, FareMarkPose.pieceNames.count)
            for name in FareMarkPose.pieceNames {
                let want = drawn.pieces[name] ?? nil, got = pose.pieces[name]
                // (markers.js hides the beacon below 1% of its approach: at the edge itself the two may part)
                if name == "beacon", abs(mark.stop.beacon - 0.008) < 1e-9 { continue }
                XCTAssertEqual(got != nil, want != nil, "tick \(sample.tick): the \(name) \(want == nil ? "is hidden" : "shows") in the game")
                guard let got, let want else { continue }
                XCTAssertTrue(Self.near(got.matrix, want.matrix), "tick \(sample.tick): the \(name) at \(got.matrix), the game's \(want.matrix)")
                XCTAssertEqual(got.opacity, want.opacity, accuracy: 1e-12, "tick \(sample.tick): the \(name)'s opacity")
                pieces += 1
            }
            XCTAssertEqual(pose.standIn != nil, drawn.standIn != nil, "tick \(sample.tick): the stand-in rider")
            if let got = pose.standIn, let want = drawn.standIn {
                XCTAssertTrue(Self.near(got, want), "tick \(sample.tick): the stand-in rider at \(got), the game's \(want)")
                standIns += 1
            }
            // (turned to an eye 50 m east of the stop, the strip faces east: its +z toward the eye, its foot where it was)
            let eye = SIMD3<Double>(mark.stop.x + 50, mark.stop.y + 1.2, mark.stop.z)
            if let turned = FareMarkPose(mark, style: style, eye: eye).pieces["beam"] {
                let facing = turned.matrix.columns.2, foot = turned.matrix.columns.3
                XCTAssertEqual(Double(facing.x / simd_length(SIMD3(facing.x, facing.y, facing.z))), 1, accuracy: 1e-5)
                XCTAssertEqual(Double(foot.x), mark.stop.x, accuracy: 2e-3)
                XCTAssertEqual(Double(foot.z), mark.stop.z, accuracy: 2e-3)
                beams += 1
            }
        }
        print("fare marks posed as markers.js poses them: \(samples.count) samples, \(pieces) pieces, \(beams) beams, \(standIns) stand-in riders")
        XCTAssertGreaterThan(beams, 10)
        XCTAssertEqual(standIns, ref.bare.count)
    }

    /// The scene has the game's own marker shapes: each piece in both colours, and the stand-in rider.
    func testTheSceneHasTheGamesMarkerShapes() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let fare = try XCTUnwrap(manifest.fare)
        XCTAssertEqual(fare.file, "fare-marks.fcm")
        XCTAssertEqual(fare.source, "waterfront/markers.js")
        XCTAssertEqual(fare.kinds, ["pickup", "drop"])
        XCTAssertEqual(fare.pieces, FareMarkPose.pieceNames)
        XCTAssertEqual(fare.triangles["band"], 160, "markers.js's ring of 80 segments")
        XCTAssertEqual(fare.triangles["curtain"], 128, "an open cylinder of 64 segments")
        XCTAssertEqual(fare.triangles["beam"], 2, "a strip turned to the eye")
        XCTAssertEqual(fare.facing, ["beam"])
        XCTAssertEqual(fare.pictures?["curtain"], SceneManifest.Fare.Picture(width: 768, height: 64))
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(fare.file))
        let names = Set(file.header.nodes.map(\.name))
        for kind in fare.kinds { for piece in fare.pieces { XCTAssertTrue(names.contains("\(piece)-\(kind)"), "\(piece)-\(kind)") } }
        XCTAssertTrue(names.contains(fare.rider))
        // (the pool, the curtain and the beam carry their shader's picture)
        for piece in ["disc", "curtain", "beam"] {
            let part = try XCTUnwrap(file.header.nodes.first { $0.name == "\(piece)-pickup" }?.parts.first)
            XCTAssertNotNil(file.header.materials[part.material].baseTex, piece)
        }
    }

    /// The rider gets in by the taxi's rear right door and out by it again, which swings as the game's
    /// vehicle.js swings it: the frame's door fraction times the door's open angle, about its upright
    /// hinge (three.js's rotation.y), open only while the rider gets in or out, unlatched and shut
    /// once each way for each rider (passenger-door.mjs, door-times.mjs).
    func testTheRearDoorSwingsWhileTheRiderGetsInAndOut() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let door = try XCTUnwrap(manifest.cab.door)
        XCTAssertEqual(door.node, "door_RR")
        let ref = try reference()
        var open = 0, most = 0.0
        for values in ref.frames {
            let frame = DriveFrame(values: values)
            let fraction = frame[.door]
            // (swung against its stop it bounces up to 5 % past it: driver-door/script.mjs swingTo, door-times.mjs)
            XCTAssertTrue(fraction >= 0 && fraction <= 1.0501, "\(fraction)")
            if fraction > 0 {
                open += 1
                most = max(most, fraction)
                XCTAssertTrue(frame.riderState == .boarding || frame.riderState == .exiting, "the door is open only while the rider gets in or out (\(frame.riderState))")
            }
            // three.js rotation.y of the door's node: (x, z) -> (x cos a + z sin a, -x sin a + z cos a)
            let a = door.openAngle * fraction
            let x = door.turn(at: fraction).act(SIMD3<Float>(1, 0, 0)), z = door.turn(at: fraction).act(SIMD3<Float>(0, 0, 1))
            XCTAssertEqual(Double(x.x), cos(a), accuracy: 1e-6)
            XCTAssertEqual(Double(x.z), -sin(a), accuracy: 1e-6)
            XCTAssertEqual(Double(z.x), sin(a), accuracy: 1e-6)
            XCTAssertEqual(Double(z.y), 0, accuracy: 1e-6)
        }
        XCTAssertGreaterThanOrEqual(open, 3, "the door seen open in the reference's frames")
        XCTAssertGreaterThan(most, 0.99, "and all the way open")
        let doors = ref.events.filter { $0.event.type == "door" }.map { $0.event.event ?? "" }
        let aboard = ref.events.filter { $0.event.type == "fare" && $0.event.phase == "aboard" }.count
        let out = ref.events.filter { $0.event.type == "fare" && $0.event.phase == "arrived" }.count
        XCTAssertGreaterThan(aboard, 0)
        XCTAssertEqual(doors, Array(repeating: ["unlatch", "shut"], count: aboard + out).flatMap { $0 })
    }

    /// The rider sits in the cab while aboard, in the body the game seats for their id: the
    /// scene has every body the game can seat, in the cab's curbside seat, and which each look
    /// wears; the reference shift's frames say whose look the rider has, and SeatedRider shows
    /// that body only while they are aboard.
    func testTheRiderSitsInTheCabWhileAboard() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let rider = try XCTUnwrap(manifest.rider)
        XCTAssertEqual(rider.source, "waterfront/occupants")
        XCTAssertEqual(rider.seat, "rearRight", "the taxi's curbside seat is the rear one, behind the empty front passenger seat")
        XCTAssertEqual(rider.bodies.count, 13, "the game's crowd bodies but the one it keeps off the seat")
        let core = try makeCore()
        // (the looks of the residents and of the riders the dispatch sends: the F line's riders, the
        // people at the crosswalks, the walkers of the side streets and the market, the Marina
        // trail's two kite fliers and the places' eleven people, listed after them, never take a taxi)
        let looks = try XCTUnwrap(core.figures()).looks.count - 1000 - 24 - 1033 - 2 - 11
        XCTAssertEqual(rider.byLook.count, looks, "a body for every look, the residents' and the dispatched riders'")
        XCTAssertEqual(looks, 1656 + 997)
        XCTAssertTrue(rider.byLook.allSatisfy { rider.bodies.indices.contains($0) })
        XCTAssertEqual(Set(rider.byLook).count, rider.bodies.count, "every body is someone's")
        // each body sits in the curbside seat: right of the cab's middle, feet on the floor, head under the roof line, between the footwell and the seat's back
        for body in rider.bodies {
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(body.file))
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == rider.node }, body.file)
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, body.triangles, body.file)
            let points = node.parts.flatMap { file.positions($0) }
            let xs = points.map(\.x), ys = points.map(\.y), zs = points.map(\.z)
            XCTAssertGreaterThan(xs.min() ?? 0, 0.1, "\(body.file): on the curbside, clear of the driver")
            XCTAssertLessThan(xs.max() ?? 1, 0.8, body.file)
            XCTAssertGreaterThan(ys.min() ?? 0, 0.2, "\(body.file): feet on the floor")
            XCTAssertLessThan(ys.max() ?? 2, 1.5, "\(body.file): seated")
            XCTAssertGreaterThan(zs.min() ?? -1, -0.3, "\(body.file): behind the front seats' backs")
            XCTAssertLessThan(zs.max() ?? 2, 1.05, "\(body.file): in front of the seat's back")
        }
        // the reference shift: the rider's look while there is a rider, and their body shown only aboard
        let ref = try reference()
        var aboard = 0, seen = Set<Int>()
        for values in ref.frames {
            let frame = DriveFrame(values: values)
            let shown = SeatedRider.body(frame, byLook: rider.byLook)
            if frame.riderState == .none { XCTAssertNil(frame.riderLook) } else { XCTAssertNotNil(frame.riderLook, "a rider has a look") }
            if frame.riderState == .boarded {
                let look = try XCTUnwrap(frame.riderLook)
                XCTAssertEqual(shown, rider.byLook[look])
                aboard += 1
                seen.insert(look)
            } else {
                XCTAssertNil(shown, "the body shows only while the rider is aboard (\(frame.riderState))")
            }
        }
        XCTAssertGreaterThan(aboard, 50)
        XCTAssertEqual(seen.count, 2, "two riders aboard in turn")
        XCTAssertNil(SeatedRider.body(.zero, byLook: rider.byLook), "no rider outside a shift")
    }

    /// The marks and the money as the kit reads and writes them.
    func testTheMarksAndTheDollarsReadAsTheGameWritesThem() throws {
        let ref = try reference()
        let sample = try XCTUnwrap(ref.marks.first, "a mark")
        let mark = try XCTUnwrap(FareMark.parse(sample.marks))
        XCTAssertEqual(sample.marks.count, FareMark.stopFields.count)
        XCTAssertEqual(mark.stop.x, sample.marks[1])
        XCTAssertEqual(mark.stop.riderTurn, sample.marks.last)
        XCTAssertNil(FareMark.parse([]), "no stop to make for")
        XCTAssertNil(FareMark.parse(Array(sample.marks.dropLast())), "a row cut short")
        XCTAssertEqual(FareHUD.dollars(1853), "$18.53")
        XCTAssertEqual(FareHUD.dollars(5), "$0.05")
        XCTAssertEqual(FareHUD.dollars(0), "$0.00")
        XCTAssertEqual(FareHUD.dollars(-299), "−$2.99")
        XCTAssertEqual(FareHUD.Summary(label: "Shift total", total: "$104.62", rides: 4, cents: 10_462).line, "4 rides this shift, $104.62")
        XCTAssertEqual(FareHUD.Summary(label: "Shift total", total: "$18.53", rides: 1, cents: 1853).line, "1 ride this shift, $18.53")
        // (a ride paid in full says nothing on the meter's line: the game's receipt names only a fare that
        // damage or lateness cut, "Fare paid · $58.10 of $64.06", fare-receipt.mjs; the fare run's tip says it)
        let paid = try XCTUnwrap(ref.events.first { $0.event.phase == "paid" })
        XCTAssertEqual(paid.event.amount, 1853)
        XCTAssertEqual(paid.event.quote, 1853)
        let paidAt = paid.tick
        let after = ref.texts.first { $0.tick > paidAt }
        XCTAssertNotNil(after?.text, "words after the fare is paid")
        XCTAssertNil(after?.text?.note)
        let tipped = ref.runTexts.first { $0.tick > paidAt }
        XCTAssertEqual(tipped?.text?.tip?.text, "+$37.33")
        XCTAssertEqual(tipped?.text?.tip?.small, "Tip · total $55.86")
    }

    /// What a booking costs: the game's dispatch looks over the course's streets for a ride, once a
    /// minute of the cab's time while it has none. Printed for the README; held only loosely here.
    func testABookingTiming() throws {
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        let core = try makeCore()
        try core.startShift()
        var times: [Double] = [], bookings: [(tick: Int, ms: Double)] = []
        for tick in 0..<2_800 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            core.step(Self.guided)
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            _ = core.trafficPoses()
            _ = core.peoplePoses()
            let events = core.takeEvents()
            let ms = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6
            times.append(ms)
            if events.contains(where: { $0.type == "fare" && $0.phase == "booked" }) { bookings.append((tick, ms)) }
        }
        let sorted = times.sorted()
        func f(_ v: Double) -> String { String(format: "%.2f", v) }
        // (where the worst tick came, and the worst once the shift's first second has run: a first tick pays for what is made on first use)
        func worst(from first: Int) -> String {
            guard let w = times.indices.dropFirst(first).max(by: { times[$0] < times[$1] }) else { return "none" }
            return "\(f(times[w])) ms at tick \(w)"
        }
        print("JSC shift tick (JIT \(jit)): median \(f(sorted[sorted.count / 2])) ms, p99 \(f(sorted[sorted.count * 99 / 100])) ms, worst \(worst(from: 0)), worst after the first second \(worst(from: 60)); a booking's tick: \(bookings.map { "tick \($0.tick) \(f($0.ms)) ms" }.joined(separator: ", "))")
        XCTAssertFalse(bookings.isEmpty, "a ride was booked")
        XCTAssertTrue(bookings.allSatisfy { $0.ms < 1000 }, "a booking takes well under a second")
    }
}

extension FareTests.Reference.Event {
    init(tick: Int, event: DriveEvent) {
        self.tick = tick
        self.event = event
    }
}
