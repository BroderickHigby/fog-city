import XCTest
import simd
import JavaScriptCore
@testable import FogCityDriveKit

/// The people on the pavements: the web game's promenade crowd (waterfront/promenade/crowd.mjs) as
/// it stood when the game loaded, walked by the game's own step after the traffic
/// (visionos/tests/people.spec-node.mjs holds every person to the game's own crowd on the whole
/// city, tick for tick). Here: the same under Apple's JavaScript engine, against what Node recorded
/// through the same bridge calls (visionos/tools/export-reference.mjs); the cab standing for
/// someone crossing in its way; a new drive and a race standing everyone where they stood; and
/// what the people cost a tick.
final class PeopleTests: XCTestCase {
    struct Reference: Decodable {
        struct Met: Decodable {
            var crossingTicks: Int
            var mostCrossing: Int
            var signalTicks: Int
            var crosswalkTicks: Int
            var apartAt: Int
        }
        /// The people in sight as the app is told them (DriveCore.peoplePoses(), rows of `row`)
        /// after a tick; -1: before the first.
        struct Sight: Decodable {
            var tick: Int
            var rows: [Double]
            /// The promenade's animals at the same tick (DriveCore.animalPoses(), rows of AnimalPoses.width).
            var animals: [Double]?
        }
        var fields: [String]
        var every: Int
        var ticks: Int
        var call: [Double]
        var count: Int
        var start: UInt32
        var frames: [[Double]]
        var digests: [UInt32]
        var final: [Double]
        var finalDigest: UInt32
        var met: Met
        var row: [String]?
        var sight: [Sight]?
    }

    /// Assisted driving at the middle pace, as the reference drives.
    static let cruise = DriveInput.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0)

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-people.json")))
    }

    func record() throws -> String {
        try String(contentsOf: Paths.people, encoding: .utf8)
    }

    /// A drive among the game's traffic, with the people on its pavements unless asked without.
    func makeCore(people: Bool = true) throws -> DriveCore {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        if people { try core.populate(people: try record()) }
        return core
    }

    /// How many people are crossing a street now, as the crowd's last tick left them: the list the
    /// cab and the traffic give way to.
    static func crossingCount(_ core: DriveCore) -> Int {
        guard let crowd = core.bridge.objectForKeyedSubscript("core")?.objectForKeyedSubscript("crowd"), crowd.isObject else { return 0 }
        return Int(crowd.objectForKeyedSubscript("crossing")?.objectForKeyedSubscript("length")?.toInt32() ?? 0)
    }

    /// Two lists of people in sight are the same people in the same tiers and clips, each within
    /// a thousandth of a millimetre of where the other has them (a long drive's last-bit differences
    /// between the two engines' Math are let by, as for the cab's frames).
    static func alike(_ a: [PersonInSight], _ b: [PersonInSight]) -> Bool {
        guard a.count == b.count else { return false }
        for (x, y) in zip(a, b) {
            guard x.index == y.index, x.tier == y.tier, x.clip == y.clip else { return false }
            guard abs(x.speed - y.speed) < 1e-6, abs(x.heading - y.heading) < 1e-6, simd_length(x.position - y.position) < 1e-6 else { return false }
        }
        return true
    }

    func testThePeopleAreTheGamesCrowdAsItStoodWhenTheGameLoaded() throws {
        let ref = try reference()
        let core = try makeCore(people: false)
        XCTAssertEqual(core.people, 0)
        XCTAssertEqual(core.peopleDigest(), 0, "empty pavements until the people are handed over")
        let before = core.frame
        XCTAssertEqual(try core.populate(people: try record()), 1656)
        XCTAssertEqual(core.people, ref.count)
        XCTAssertEqual(core.peopleDigest(), ref.start, "everyone where Node has them before the first tick")
        XCTAssertEqual(core.peopleDigest(), 3_937_014_178)
        XCTAssertEqual(core.frame, before, "the drive starts again where it started")
        XCTAssertNil(core.frame.waiting)
        XCTAssertNil(core.race)
        XCTAssertEqual(Self.crossingCount(core), 0, "no one is crossing before the first tick")

        // a record that is not this drive's people is refused, and the pavements stay as they were
        XCTAssertThrowsError(try core.populate(people: "{\"format\":\"other\"}")) { error in
            XCTAssertTrue("\(error)".contains("not a Fog City vision people record"), "\(error)")
        }
        XCTAssertThrowsError(try core.populate(people: "not json"))
        XCTAssertEqual(core.people, 1656)
        XCTAssertEqual(core.peopleDigest(), ref.start)

        // empty pavements again: the drive is the one without people
        XCTAssertEqual(try core.populate(people: ""), 0)
        XCTAssertEqual(core.people, 0)
        XCTAssertEqual(core.peopleDigest(), 0)
        let quiet = try makeCore(people: false)
        for tick in 0..<300 {
            XCTAssertEqual(core.step(Self.cruise), quiet.step(Self.cruise), "tick \(tick)")
        }
    }

    /// Four minutes and ten seconds of the assisted drive among traffic and people, to Pier 39,
    /// where the cab first gives way to someone crossing: the cab's frames and where everyone on
    /// the pavements stands, as Node has them. Until the cab meets that someone the drive is the
    /// one without people (the traffic's reference).
    func testTheReferenceDriveAmongPeopleReplaysInJavaScriptCore() throws {
        let ref = try reference()
        let quiet = try JSONDecoder().decode(TrafficTests.Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-traffic.json")))
        let core = try makeCore()
        XCTAssertEqual(ref.fields, FrameField.names)
        let input = DriveCoreTests.input(ref.call)
        XCTAssertEqual(input, Self.cruise)
        XCTAssertEqual(quiet.call, ref.call, "the traffic's reference drive, with people")
        XCTAssertEqual(quiet.every, ref.every)
        XCTAssertTrue(ref.met.apartAt > quiet.ticks && ref.met.apartAt < ref.ticks, "the reference meets someone, past the end of the traffic's reference")
        var sample = 0, quietSamples = 0, sightings = 0, sightingsToTheBit = 0, animalSightings = 0
        var firstDivergence: Int?
        var worstEarly = 0.0, worstPosition = 0.0
        var crossingTicks = 0, mostCrossing = 0, signalTicks = 0, crosswalkTicks = 0
        for tick in 0..<ref.ticks {
            let frame = core.step(input)
            _ = core.takeEvents()
            let crossing = Self.crossingCount(core)
            if crossing > 0 { crossingTicks += 1 }
            mostCrossing = max(mostCrossing, crossing)
            if frame.waiting == .signal { signalTicks += 1 }
            if frame.waiting == .crosswalk { crosswalkTicks += 1 }
            if tick % ref.every == 0, sample < ref.frames.count, sample < ref.digests.count {
                let want = ref.frames[sample]
                let apart = abs(frame[.x] - want[FrameField.x.rawValue]) + abs(frame[.y] - want[FrameField.y.rawValue]) + abs(frame[.z] - want[FrameField.z.rawValue])
                worstPosition = max(worstPosition, apart)
                if tick < 600 { worstEarly = max(worstEarly, apart) }
                let same = TrafficTests.same(frame.values, want) && core.peopleDigest() == ref.digests[sample]
                if !same && firstDivergence == nil { firstDivergence = tick }
                if tick < 600 { XCTAssertTrue(same, "tick \(tick): the cab and everyone on the pavements as Node has them") }
                if firstDivergence == nil, sample < quiet.frames.count {
                    XCTAssertTrue(TrafficTests.same(frame.values, quiet.frames[sample]), "tick \(tick): no one in the cab's way yet, the drive is the one without people")
                    quietSamples += 1
                }
                sample += 1
            }
            // (those in sight, as the app is told them: the same people in the same tiers and clips, where Node has them)
            if firstDivergence == nil, let kept = ref.sight?.first(where: { $0.tick == tick }) {
                let want = PeoplePoses.people(packed: kept.rows), got = core.peoplePoses()
                XCTAssertTrue(Self.alike(got, want), "tick \(tick): the people in sight")
                if got == want { sightingsToTheBit += 1 }
                sightings += 1
                // (and the dogs and pigeons, where Node has them, posed as Node poses them)
                if let rows = kept.animals {
                    let animals = core.animalPoses(), node = AnimalPoses.animals(packed: rows)
                    XCTAssertEqual(animals.count, node.count, "tick \(tick): the animals shown")
                    for (a, b) in zip(animals, node) {
                        XCTAssertTrue(a.kind == b.kind && a.key == b.key && a.coat == b.coat, "tick \(tick): animal \(b.key)")
                        XCTAssertLessThan(simd_length(a.position - b.position), 1e-6, "tick \(tick): animal \(b.key) where")
                        XCTAssertEqual(a.heading, b.heading, accuracy: 1e-6)
                        XCTAssertEqual(a.pose, b.pose, accuracy: 1e-6)
                        XCTAssertEqual(a.weight, b.weight, accuracy: 1e-6)
                    }
                    animalSightings += animals.isEmpty ? 0 : 1
                }
            }
        }
        print("JSC people replay: \(ref.ticks) ticks with \(core.people) people; first divergence at tick \(firstDivergence.map(String.init) ?? "none"); those in sight compared at \(sightings) ticks (\(sightingsToTheBit) of them equal to the last bit); worst position error \(worstPosition) m (first 10 s: \(worstEarly) m); someone crossing on \(crossingTicks) ticks, \(mostCrossing) at most (Node: \(ref.met.crossingTicks), \(ref.met.mostCrossing)); at a red light for \(signalTicks) ticks (Node: \(ref.met.signalTicks))")
        XCTAssertEqual(sample, ref.frames.count)
        if firstDivergence == nil { XCTAssertGreaterThanOrEqual(animalSightings, 6, "pigeons at the start, dogs along the way") }
        XCTAssertLessThan(worstEarly, 1e-6, "the first ten seconds drive the same under JavaScriptCore")
        XCTAssertGreaterThan(crossingTicks, 600, "people cross the street along the way")
        // (as for the other replays: a last-bit difference in the engines' Math may nudge a long
        // drive among others; the opening must match, and it must stay the same drive)
        if firstDivergence == nil {
            XCTAssertEqual(crossingTicks, ref.met.crossingTicks)
            XCTAssertEqual(mostCrossing, ref.met.mostCrossing)
            XCTAssertEqual(signalTicks, ref.met.signalTicks)
            XCTAssertEqual(crosswalkTicks, ref.met.crosswalkTicks)
            XCTAssertEqual(quietSamples, quiet.frames.count)
            XCTAssertEqual(core.peopleDigest(), ref.finalDigest, "everyone ends where Node has them")
            XCTAssertTrue(TrafficTests.same(core.frame.values, ref.final), "the drive ends where Node's does")
        } else {
            XCTAssertLessThan(worstPosition, 25, "a last-bit divergence stays a nudge, not a different drive")
        }
    }

    /// Someone standing in the cab's lane, among those crossing: the assisted cab brakes, stands
    /// short of them and says what it waits for in its frame; the dashboard says nothing, as the
    /// game's says nothing; and when they have crossed it drives on. The numbers are Node's,
    /// through the same bridge calls.
    func testTheCabStandsForSomeoneCrossingInItsWay() throws {
        let core = try makeCore()
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: TrafficTests.eye)
        let inputs = TrafficTests.cruising()
        let dt = core.info.dt
        var step = loop.standing()
        for _ in 0..<600 { step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false)) }
        XCTAssertEqual(step.frame.speed, 13.33, accuracy: 0.05, "under way at the middle pace")
        // (the two engines have driven the same ten seconds: then the numbers below are Node's to the tick;
        // visionos/.scratch/kit/cab-stands.mjs replays these calls in Node)
        let exact = abs(step.frame.speed - 13.330798553584223) < 1e-9 && core.peopleDigest() == 2_297_831_761
        let hits = step.frame[.hits]
        // 30 m on in the cab's lane; put among those crossing before each tick, as the crowd's own
        // step leaves its list for the next tick's cab and traffic
        let someoneAt: JSValue = try XCTUnwrap(core.context.evaluateScript("(function (b, ahead) { var f = b.core.frame(), spot = b.core.route.at(f.routeS + ahead, f.routeD); return { id: -1, x: spot.x, z: spot.z, heading: spot.heading + Math.PI / 2, v: 0, pref: 1.3, mode: 'cross' }; })"))
        let cross: JSValue = try XCTUnwrap(core.context.evaluateScript("(function (b, someone) { b.core.crowd.crossing = b.core.crowd.crossing.concat([someone]); })"))
        let someone: JSValue = try XCTUnwrap(someoneAt.call(withArguments: [core.bridge, 30]))
        let sx = someone.objectForKeyedSubscript("x")?.toDouble() ?? .nan, sz = someone.objectForKeyedSubscript("z")?.toDouble() ?? .nan
        XCTAssertTrue(sx.isFinite && sz.isFinite, "someone on the route")
        XCTAssertEqual(hypot(sx - step.frame[.x], sz - step.frame[.z]), 30, accuracy: 0.5)

        var first: Int?
        var nearest = Double.infinity
        for tick in 0..<600 {
            cross.call(withArguments: [core.bridge, someone])
            step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            nearest = min(nearest, hypot(step.frame[.x] - sx, step.frame[.z] - sz))
            if step.frame.waiting == .crosswalk, first == nil { first = tick }
            if first != nil {
                XCTAssertEqual(step.frame.waiting, .crosswalk, "still standing at tick \(tick)")
                XCTAssertLessThan(abs(step.frame.speed), 1, "tick \(tick)")
            }
            XCTAssertEqual(step.frame.greenIn, 0)
            XCTAssertNil(step.hud?.wait, "the dashboard says nothing for people crossing")
            XCTAssertTrue(step.spoken.filter { $0.hasPrefix("Green in") }.isEmpty)
        }
        let stoodAt = try XCTUnwrap(first, "the cab stood for them")
        // (crosswalks.mjs pedestrianSpeedLimit: the cab stops 2.1 m short of them, nose first)
        XCTAssertEqual(nearest, 4.56, accuracy: 0.1, "the cab's middle from them")
        XCTAssertEqual(step.frame[.hits], hits, "and touched nothing")
        XCTAssertTrue(stoodAt > 200 && stoodAt < 330, "\(stoodAt)")

        // they have crossed: the cab drives on
        var moving: Int?
        for tick in 0..<300 where moving == nil {
            step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            if step.frame.speed > 4, step.frame.waiting == nil { moving = tick }
        }
        XCTAssertNotNil(moving, "and drives on once they have crossed")
        print("the cab stood for someone crossing from tick \(stoodAt) of their crossing, \(String(format: "%.3f", nearest)) m from them, and drove on \(moving ?? -1) ticks after they had crossed; \(exact ? "the drive is Node's" : "the drive left Node's")")
        if exact {
            XCTAssertEqual(stoodAt, 261)
            XCTAssertEqual(nearest, 4.563731528199169, accuracy: 1e-9)
            XCTAssertEqual(moving, 31)
        }
    }

    /// A new drive stands everyone where they stood when the game loaded, and so does the opening
    /// race's grid; the people walk on beside a race.
    func testANewDriveAndARaceStandEveryoneWhereTheyStood() throws {
        let ref = try reference()
        let core = try makeCore()
        for _ in 0...600 { core.step(Self.cruise) }
        _ = core.takeEvents()
        // (the reference's sample after tick 600)
        XCTAssertEqual(core.peopleDigest(), ref.digests[600 / ref.every], "ten seconds on, everyone where Node has them")
        XCTAssertEqual(core.peopleDigest(), 575_724_743)
        XCTAssertNotEqual(core.peopleDigest(), ref.start)
        core.reset()
        XCTAssertEqual(core.peopleDigest(), ref.start, "a new drive: everyone where they stood")
        XCTAssertEqual(core.people, 1656)

        try core.startRace(rivals: 3, seed: 7)
        XCTAssertEqual(core.peopleDigest(), ref.start, "the grid: everyone where they stood")
        for _ in 0..<300 { core.step(.driver()) }
        _ = core.takeEvents()
        XCTAssertEqual(core.frame.racePhase, .racing)
        // (Node, five seconds on from the grid with its test driver at the wheel)
        XCTAssertEqual(core.peopleDigest(), 722_247_825, "the people walk on beside the race, as Node has them")
        core.reset()
        XCTAssertNil(core.race)
        XCTAssertEqual(core.peopleDigest(), ref.start)
    }

    /// What the people cost a tick: every walker within 230 m of the cab runs the game's own
    /// step. The headset has no JIT for an app's JavaScriptCore, so the JIT-off line is the one
    /// to read, beside TrafficTests' line for the same street without them. Marina Blvd's wide
    /// walk, with its runners, is the dearest stretch of the course.
    func testATickAmongPeopleTiming() throws {
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        func spread(_ times: [Double]) -> (median: Double, p99: Double) {
            let sorted = times.sorted()
            return (sorted[sorted.count / 2], sorted[sorted.count * 99 / 100])
        }
        func timed(_ core: DriveCore, _ input: DriveInput, ticks: Int, rivals: Bool = false) -> (median: Double, p99: Double) {
            var times: [Double] = []
            for _ in 0..<ticks {
                let t0 = DispatchTime.now().uptimeNanoseconds
                core.step(input)
                _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
                if rivals { _ = core.rivalPoses(alpha: 0.5) }
                _ = core.trafficPoses()
                _ = core.peoplePoses()
                _ = core.takeEvents()
                times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
            }
            return spread(times)
        }
        func ms(_ value: Double) -> String { String(format: "%.3f", value) }

        // from the Ferry Building, the cab assisted at the middle pace (TrafficTests' stretch)
        let began = DispatchTime.now().uptimeNanoseconds
        let core = try makeCore(people: false)
        let made = DispatchTime.now().uptimeNanoseconds
        try core.populate(people: try record())
        let handed = Double(DispatchTime.now().uptimeNanoseconds - made) / 1e6
        for _ in 0..<240 { core.step(Self.cruise) }
        _ = core.takeEvents()
        let street = timed(core, Self.cruise, ticks: 1200)
        print("JSC tick among traffic and people (JIT \(jit)): median \(ms(street.median)) ms, p99 \(ms(street.p99)) ms; the core made in \(ms(Double(made - began) / 1e6)) ms, \(core.people) people handed over in \(ms(handed)) ms")
        XCTAssertEqual(core.people, 1656)
        XCTAssertLessThan(street.median, 1000.0 / 60.0, "a tick among traffic and people must at least fit a 60 Hz tick on this Mac")

        // Marina Blvd: the cab stood on the route 4,450 m along, rolling
        let marina = try makeCore()
        let place: JSValue = try XCTUnwrap(marina.context.evaluateScript("(function (b, s) { var c = b.core, f = c.frame(), p = c.route.at(s, f.routeD); c.placeCar({ x: p.x, y: c.ground(p.x, p.z), z: p.z, heading: p.heading, speed: 9 }); return c.frame().routeS; })"))
        place.call(withArguments: [marina.bridge, 4450])
        for _ in 0..<240 { marina.step(Self.cruise) }
        _ = marina.takeEvents()
        let walk = timed(marina, Self.cruise, ticks: 900)
        print("JSC tick among traffic and people on Marina Blvd (JIT \(jit)): median \(ms(walk.median)) ms, p99 \(ms(walk.p99)) ms; the cab at route metre \(Int(marina.frame.routeS))")
        XCTAssertTrue(marina.frame.routeS > 4500 && marina.frame.routeS < 4870, "driving along Marina Blvd: \(marina.frame.routeS)")

        // the opening race with the default field
        let racing = try makeCore()
        try racing.startRace(rivals: 3, seed: 1)
        for _ in 0..<400 { racing.step(.driver()) }
        _ = racing.takeEvents()
        let race = timed(racing, .driver(), ticks: 900, rivals: true)
        print("JSC race tick among traffic and people, 3 rivals (JIT \(jit)): median \(ms(race.median)) ms, p99 \(ms(race.p99)) ms")
        XCTAssertEqual(racing.frame.racePhase, .racing)
    }
}
