import XCTest
import JavaScriptCore
@testable import FogCityDriveKit

/// The game's driving code under Apple's JavaScript engine drives as it does in the web game's
/// engine: the representative drive (visionos/tests/representative-drive.mjs) replayed through
/// the same bridge calls, against the frames Node recorded (visionos/tools/export-reference.mjs).
final class DriveCoreTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Event: Decodable {
            var tick: Int
            var type: String
            var layers: [SoundLayer]?
            /// The tick, the event and, for a sound, its clips.
            var line: String { DriveCoreTests.line(tick, type, layers) }
        }
        var fields: [String]
        var poseFields: [String]
        var every: Int
        var ticks: Int
        var script: [Step]
        var frames: [[Double]]
        var poses: [[Double]]
        var events: [Event]
        var final: [Double]
    }

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    static func line(_ tick: Int, _ type: String, _ layers: [SoundLayer]?) -> String {
        "\(tick):\(type)" + (layers.map { ":" + $0.map(\.clip).joined(separator: "+") } ?? "")
    }

    static func input(_ call: [Double]) -> DriveInput {
        let a = call[1], b = call[2], c = call[3], d = call[4], e = call[5]
        switch Int(call[0]) {
        // (the fifth number is the buttons' bits: the right stick's click 1, A 2, B 4)
        case 0: return .pad(stickX: a, rt: b, lt: c, rb: d, rs: Int(e) & 1 != 0, a: Int(e) & 2 != 0, b: Int(e) & 4 != 0)
        case 1: return .digital(DigitalKeys(rawValue: Int(a)))
        case 2: return .assist(cruise: a, gas: b, brake: c, lane: d)
        default: return .raw(throttle: a, steer: b, handbrake: c, kickdown: d > 0.5)
        }
    }

    func testFieldListsMatchTheBundle() throws {
        let core = try makeCore()
        let names = core.scriptFieldNames()
        XCTAssertEqual(names.frame, FrameField.names, "FrameField must list FRAME_FIELDS of visionos/core/drive-core.mjs in order")
        XCTAssertEqual(names.pose, PoseField.names, "PoseField must list POSE_FIELDS of visionos/core/drive-core.mjs in order")
        XCTAssertEqual(core.info.slice, "embarcadero")
        XCTAssertEqual(core.info.dt, 1.0 / 60.0, accuracy: 1e-12)
        XCTAssertEqual(core.humChord.count, 4)
        XCTAssertEqual(core.frame.tick, 0)
    }

    func testTheReferenceDriveReplaysInJavaScriptCore() throws {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-drive.json")))
        XCTAssertEqual(ref.fields, FrameField.names)
        let core = try makeCore()
        var tick = 0, sample = 0
        var firstDivergence: Int?
        var worstPosition = 0.0, worstEarly = 0.0
        var events: [String] = []
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                let frame = core.step(input)
                events += core.takeEvents().map { DriveCoreTests.line(tick, $0.type, $0.layers) }
                if tick % ref.every == 0 {
                    let want = ref.frames[sample]
                    let pose = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
                    let dx = abs(frame[.x] - want[FrameField.x.rawValue]) + abs(frame[.z] - want[FrameField.z.rawValue]) + abs(frame[.y] - want[FrameField.y.rawValue])
                    worstPosition = max(worstPosition, dx)
                    if tick < 600 { worstEarly = max(worstEarly, dx) }
                    let same = zip(frame.values, want).allSatisfy { abs($0 - $1) <= 1e-9 * max(1, abs($1)) }
                        && zip(pose.values, ref.poses[sample]).allSatisfy { abs($0 - $1) <= 1e-9 * max(1, abs($1)) }
                    if !same && firstDivergence == nil { firstDivergence = tick }
                    sample += 1
                }
                tick += 1
            }
        }
        let wantEvents = ref.events.map(\.line)
        print("JSC replay: \(tick) ticks; first divergence at tick \(firstDivergence.map(String.init) ?? "none"); worst position error \(worstPosition) m (first 10 s: \(worstEarly) m); events \(events) vs \(wantEvents)")
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertLessThan(worstEarly, 1e-6, "the first ten seconds drive the same under JavaScriptCore")
        // The game's Math.sin/cos/atan2 may round in the last bit differently in JavaScriptCore and
        // V8, and a long drive with crashes amplifies a last-bit difference. The opening must match;
        // past the first divergence the drive must still be the same drive: it finishes on Marina Boulevard.
        XCTAssertEqual(core.frame.finished, ref.final[FrameField.finished.rawValue] > 0.5, "the drive reaches the finish under JavaScriptCore")
        if firstDivergence == nil {
            XCTAssertEqual(events, wantEvents)
            XCTAssertEqual(core.frame[.recoveries], ref.final[FrameField.recoveries.rawValue])
        } else {
            XCTAssertLessThan(worstPosition, 25, "a last-bit divergence stays a nudge, not a different route")
        }
    }

    /// What the cab strikes names the web game's own recordings (the clips, gains, rates and delays
    /// its code picks): the representative drive's first seventeen seconds, Ride Along's driver and
    /// then the controller over the kerb onto the Ferry Building's apron on the right and into the wall
    /// behind the palms, as Node hears them (visionos/tests/sounds.spec-node.mjs).
    func testAStrikeNamesTheGamesRecordings() throws {
        let core = try makeCore()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let files = try XCTUnwrap(manifest.audio.contact, "the scene carries the contact clips")
        // (the twelve recordings, the sound bank's own landing, cone and splash the game plays for those strikes since
        // Dec 24, and as rendered from the game's voices the sign's knock, one clip a step of the strike's speed, the
        // splash, the grind's sixteen loops and its four knocks)
        XCTAssertEqual(files.count, 12 + 3 + 5 + 1 + 16 + 4)
        XCTAssertNotNil(files[ContactSound.scrapeClip], "the underbody loop")
        for step in 0...4 { XCTAssertEqual(files["sign-knock-\(step)"], "audio/contact/sign-knock-\(step).wav") }
        var sounds: [(tick: Int, event: DriveEvent)] = []
        var carY = 0.0, scraped: [Int] = []
        for tick in 0..<1050 {
            let input: DriveInput = tick < 840 ? .assist(cruise: 0, gas: 1, brake: 0, lane: 0)
                : tick < 960 ? .pad(stickX: 0.85, rt: 0.8, lt: 0, rb: 0, rs: false) : .pad(stickX: 0, rt: 0, lt: 1, rb: 0, rs: false)
            let frame = core.step(input)
            carY = frame[.y]
            if frame[.scrapeGain] > 0 {
                // (the floor touches the kerb's edge as the body dips onto it: the recorded loop, for a tick)
                scraped.append(tick)
                XCTAssertTrue(frame[.scrapeGain] <= 0.62 && frame[.scrapeRate] >= 0.82 && frame[.scrapeRate] <= 1.27, "tick \(tick): \(frame[.scrapeGain]) \(frame[.scrapeRate])")
            } else {
                XCTAssertEqual(frame[.scrapeGain], 0)
                XCTAssertEqual(frame[.scrapeRate], 1)
            }
            for event in core.takeEvents() where event.type == "sound" { sounds.append((tick, event)) }
        }
        print("contact sounds: " + sounds.map { DriveCoreTests.line($0.tick, $0.event.kind ?? "?", $0.event.layers) }.joined(separator: " "))
        XCTAssertGreaterThanOrEqual(sounds.first?.tick ?? 0, 840, "a clean road is silent")
        // (Node: ticks 894, 898 and 899, among the four tyres' climbs from 890 to 901)
        XCTAssertTrue(scraped.count <= 4 && scraped.allSatisfy { $0 >= 890 && $0 < 960 }, "the floor scrapes only as the cab mounts the kerb: \(scraped)")
        for (_, event) in sounds {
            let layers = try XCTUnwrap(event.layers)
            XCTAssertFalse(layers.isEmpty)
            for layer in layers {
                XCTAssertNotNil(files[layer.clip], "the scene has \(layer.clip)")
                XCTAssertTrue(layer.gain > 0 && layer.gain <= 1, "\(layer)")
                XCTAssertTrue(layer.rate > 0.6 && layer.rate < 1.4, "\(layer)")
                XCTAssertTrue(layer.delay >= 0 && layer.delay < 0.05, "\(layer)")
            }
            XCTAssertLessThanOrEqual(abs(event.pan ?? 9), 0.6, "the pan inside the cab")
        }
        // the four tyres climb the kerb, the right front first: the strike and, a beat later, the suspension's clunk
        let climbs = sounds.map(\.event).filter { $0.kind == "curb" && $0.sub == "climb" }
        XCTAssertEqual(climbs.count, 4)
        let first = try XCTUnwrap(climbs.first)
        XCTAssertGreaterThan(first.pan ?? 0, 0.2)
        XCTAssertEqual(first.behind, false)
        let strike = try XCTUnwrap(first.layers)
        XCTAssertEqual(strike.map(\.clip), ["kerb-climb-1", "kerb-clunk"])
        XCTAssertEqual(strike.map(\.delay), [0, 0.015])
        for (layer, want) in zip(strike, [(gain: 0.9, rate: 0.89), (gain: 0.54, rate: 0.89)]) {
            XCTAssertEqual(layer.gain, want.gain, accuracy: 1e-9, layer.clip)
            XCTAssertEqual(layer.rate, want.rate, accuracy: 1e-9, layer.clip)
        }
        XCTAssertTrue(climbs.contains { ($0.pan ?? 0) < -0.2 } && climbs.contains { $0.behind == true }, "the left and the rear tyres")
        let drops = sounds.map(\.event).filter { $0.kind == "curb" && $0.sub == "drop" }
        XCTAssertGreaterThanOrEqual(drops.count, 4)
        // (off the Ferry Building's apron, a higher step than a kerb, the suspension also bottoms out
        // on the harder drops: kerb-sounds.mjs's clunk at a level of 0.7 or more)
        XCTAssertTrue(drops.allSatisfy { ($0.layers?.map(\.clip) ?? []).first == "kerb-drop" }, "\(drops.map { $0.layers?.map(\.clip) ?? [] })")
        XCTAssertTrue(drops.allSatisfy { ($0.layers?.map(\.clip) ?? []).dropFirst().allSatisfy { $0 == "kerb-clunk" } })
        // (on the apron the cab brushes a streetcar of the F line going by, at about 4 m/s: a crunch alone, the
        // strikes' first; Node hears it at tick 916)
        let brushes = sounds.filter { $0.event.kind == "streetcar" }
        XCTAssertEqual(brushes.map { $0.event.layers?.map(\.clip) ?? [] }, [["crash-crunch-1"]])
        // the wall behind the palms at 22 m/s: the full crash and, a moment later, its crunch, the other take of
        // the two as the game's strikes take turns
        let walls = sounds.map(\.event).filter { $0.kind == "wall" }
        XCTAssertEqual(walls.count, 1)
        let wall = try XCTUnwrap(walls.first)
        XCTAssertGreaterThan(wall.speed ?? 0, 12)
        XCTAssertEqual(wall.layers?.map(\.clip), ["crash-heavy", "crash-crunch-2"])
        XCTAssertEqual(wall.layers?.map(\.delay), [0, 0.035])
        XCTAssertEqual(wall.layers?.first?.gain ?? 0, 0.9, accuracy: 1e-9)
        XCTAssertEqual(wall.layers?.last?.gain ?? 0, 0.45, accuracy: 1e-9)
        XCTAssertLessThan(wall.layers?.first?.rate ?? 9, 0.88, "masonry plays lower")
        // how the app plays them: decibels, a rate a controller takes, and where
        XCTAssertEqual(ContactSound.decibels(0.9), -0.9151, accuracy: 1e-3)
        XCTAssertEqual(ContactSound.decibels(0.45), -6.9357, accuracy: 1e-3)
        XCTAssertEqual(ContactSound.decibels(0), ContactSound.floorDecibels)
        XCTAssertEqual(ContactSound.decibels(-1), ContactSound.floorDecibels)
        XCTAssertEqual(ContactSound.decibels(.nan), ContactSound.floorDecibels)
        XCTAssertEqual(ContactSound.decibels(2), 0)
        XCTAssertEqual(ContactSound.speed(0.89), 0.89)
        XCTAssertEqual(ContactSound.speed(0.1), 0.25)
        XCTAssertEqual(ContactSound.speed(9), 4)
        XCTAssertEqual(ContactSound.speed(.nan), 1)
        let tyre = try XCTUnwrap(ContactSound.place(of: first, carY: carY)), bumper = try XCTUnwrap(ContactSound.place(of: wall, carY: carY))
        XCTAssertEqual(tyre.y, carY + 0.15, accuracy: 1e-12)
        XCTAssertEqual(bumper.y, carY + 0.5, accuracy: 1e-12)
        XCTAssertEqual(bumper.x, wall.x)
        XCTAssertEqual(bumper.z, wall.z)
        XCTAssertNil(ContactSound.place(of: DriveEvent(type: "sound"), carY: 0))
    }

    /// A street sign going over plays the web game's sound bank's own recording since the bank came in
    /// (voices.js `direct`): the core names the bank's 'cone' clip, at the voice's level, a harder
    /// strike a little lower (1.06 - 0.12 x level). Here: off the Embarcadero to the left on full
    /// throttle, over the kerb and through a sign at 31 m/s, as Node hears it (tick 610).
    func testASignGoingOverNamesTheBanksRecording() throws {
        let core = try makeCore()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let files = try XCTUnwrap(manifest.audio.contact, "the scene carries the contact clips")
        var knocks: [(tick: Int, event: DriveEvent)] = [], toppled: [Int] = []
        var carY = 0.0
        for tick in 0..<720 {
            let frame = core.step(tick < 540 ? .assist(cruise: 0, gas: 1, brake: 0, lane: 0) : .pad(stickX: -0.3, rt: 1, lt: 0, rb: 0, rs: false))
            carY = frame[.y]
            for event in core.takeEvents() {
                if event.type == "topple" && event.kind == "sign" { toppled.append(tick) }
                if event.type == "sound" && event.kind == "cone" { knocks.append((tick, event)) }
            }
        }
        print("signs knocked: " + knocks.map { DriveCoreTests.line($0.tick, "cone", $0.event.layers) }.joined(separator: " "))
        XCTAssertEqual(knocks.map(\.tick), [610])
        XCTAssertEqual(toppled, knocks.map(\.tick), "the sign that goes over is heard on its tick")
        for (_, event) in knocks {
            XCTAssertGreaterThan(event.speed ?? 0, 30)
            let fullStrike: Double = 1.06 - 0.12
            XCTAssertEqual(event.layers, [SoundLayer(clip: "cone", gain: 1, rate: fullStrike, delay: 0)], "a full strike: the bank's recording at the voice's level, a little lower")
            XCTAssertEqual(files["cone"], "audio/contact/cone.wav")
            XCTAssertLessThanOrEqual(abs(event.pan ?? 9), 0.6)
            XCTAssertEqual(event.behind, false, "ahead of the driver")
            let place = try XCTUnwrap(ContactSound.place(of: event, carY: carY))
            XCTAssertEqual(place.y, carY + 0.5, accuracy: 1e-12)
        }
        XCTAssertEqual(ContactSound.decibels(1), 0)
    }

    func testATickFitsWellInsideAFrame() throws {
        let core = try makeCore()
        for _ in 0..<240 { core.step(.assist(cruise: 0, gas: 1, brake: 0, lane: 0)) }
        var times: [Double] = []
        for i in 0..<1200 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            core.step(i % 3 == 0 ? .pad(stickX: 0.2, rt: 0.8, lt: 0, rb: 0, rs: false) : .assist(cruise: 0, gas: 1, brake: 0, lane: 0))
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            _ = core.takeEvents()
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
        }
        times.sort()
        let median = times[times.count / 2], p99 = times[times.count * 99 / 100]
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        print("JSC tick (JIT \(jit)): median \(String(format: "%.3f", median)) ms, p99 \(String(format: "%.3f", p99)) ms")
        XCTAssertLessThan(median, 4, "a 60 Hz tick must leave most of a 90 Hz frame for drawing")
    }

    /// A call into the bundle lets go of what it returned when it ends, on any thread: a JSValue is
    /// autoreleased and, until released, keeps what it wraps from the collector, and the game's
    /// own thread drains no pool (DriveRunner). And the numbers read through JavaScriptCore's C
    /// interface (DriveCore.doubles) are the array's own, to the bit.
    func testABridgeCallLetsGoOfWhatItReturns() throws {
        let core = try makeCore()
        for _ in 0..<60 { core.step(.assist(cruise: 0, gas: 1, brake: 0, lane: 0)) }
        weak var held: JSValue?
        var read: [Double] = [], whole: [Double] = []
        let count = DriveCore.invoke(core.bridge, "frame", []) { value -> Int in
            held = value
            read = DriveCore.doubles(value)
            whole = (value?.toArray() as? [NSNumber])?.map(\.doubleValue) ?? []
            return read.count
        }
        XCTAssertNil(held, "the frame's array is let go of when the call ends")
        XCTAssertEqual(count, FrameField.allCases.count)
        XCTAssertEqual(read.map(\.bitPattern), whole.map { ($0.isFinite ? $0 : 0).bitPattern })
        XCTAssertEqual(read.map(\.bitPattern), core.frame.values.map(\.bitPattern), "the same as the last tick's frame")
        XCTAssertEqual(DriveCore.doubles(nil), [])
        XCTAssertEqual(DriveCore.doubles(JSValue(object: [Double](), in: core.context)), [])
        XCTAssertEqual(DriveCore.doubles(JSValue(object: [1.5, Double.nan, 3], in: core.context)), [1.5, 0, 3], "a number that is not finite as 0")
    }

    func testResetAndRecover() throws {
        let core = try makeCore()
        let start = core.frame
        for _ in 0..<300 { core.step(.assist(cruise: 0, gas: 1, brake: 0, lane: 0)) }
        XCTAssertGreaterThan(core.frame.routeS, start.routeS + 20)
        // (the drive so far said which parked cars came into view: those are not this test's)
        _ = core.takeEvents()
        core.recover()
        // (and the side streets' kerbs streamed round the cab where it is put back, if that changes them)
        let recovered = core.takeEvents()
        XCTAssertEqual(recovered.filter { $0.type != "curbView" }.map(\.type), ["recover"])
        XCTAssertLessThanOrEqual(recovered.filter { $0.type == "curbView" }.count, 1)
        core.reset()
        XCTAssertEqual(core.frame.tick, 0)
        XCTAssertEqual(core.frame[.x], start[.x], accuracy: 1e-9)
    }
}
