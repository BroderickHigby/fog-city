import XCTest
import JavaScriptCore
import simd
@testable import FogCityDriveKit

/// The game's playground on the drive (visionos/core/playground.mjs: waterfront/playground/index.js's
/// things to do along the course). visionos/tests/playground.spec-node.mjs holds the core to the game's
/// own page, run untouched beside it tick by tick. Here: the bundle under JavaScriptCore runs the
/// Embarcadero speed trap as Node ran it through the same bridge calls (export-reference.mjs
/// exportPlaygroundReference: the cab driven to the trap's marker by hand, its offer, the controller's
/// A refused and its X playing it, the 3, 2, 1, the run through the camera, the gold, Drive on), shows
/// the same offer, count, run box and result on the same ticks and keeps the same best; and the kit's
/// PlaygroundMarks draws the markers, their beams and badges as the game's own view.js does, frame by frame.
final class PlaygroundTests: XCTestCase {
    struct Reference: Decodable {
        struct Key: Decodable {
            var tick: Int
            var key: String
        }
        /// The controller's new presses after a tick (index.js padCard) and whether the playground took them.
        struct Pad: Decodable {
            var tick: Int
            var a: Int
            var b: Int
            var x: Int
            var driving: Int
            var took: Int
        }
        struct Said: Decodable {
            var tick: Int
            /// Seen right after a key at this tick (not after the tick's step).
            var pressed: Bool?
            var text: PlaygroundText
        }
        struct Store: Decodable {
            var tick: Int
            var text: String
        }
        /// export-reference.mjs PLAYGROUND_MARKS_SCRIPT: the eye from the trap's marker out along +x.
        struct MarksScript: Decodable {
            var dt: Double
            var frames: Int
            var every: Int
            var from: Double
            var by: Double
            var up: Double
            var hidden: [Int]
            var run: [Int]
            var ahead: Double
            var quiet: [Int]
            var high: [Int]
            var highUp: Double
        }
        struct Drawn: Decodable {
            /// A beam as [width, strength]; nil where it does not show.
            struct Marker: Decodable {
                var shown: Bool
                var badge: [Double]?
                var badgeUp: Double?
                var badgeShown: Bool?
                var beam: [Double]?
                var ring: Double?
            }
            struct Target: Decodable {
                var at: [Double]
                var beam: [Double]?
                var ring: Double
            }
            var markers: [String: Marker]
            var target: Target?
        }
        struct Shown: Decodable {
            var hidden: Bool
            var active: String?
            var targetAt: [Double]?
            var quiet: Bool
        }
        struct Marks: Decodable {
            var frame: Int
            var eye: [Double]
            var shown: Shown
            var drawn: Drawn
        }
        var wall: Double
        var info: PlaygroundInfo
        var inputs: [[Double]]
        var keys: [Key]
        var pads: [Pad]
        var texts: [Said]
        var stores: [Store]
        var ticks: Int
        var marksScript: MarksScript
        var marks: [Marks]
    }

    static func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-playground.json")))
    }

    /// The numbers the kit reads the playground by are the bundle's: its phases, and the markers' look.
    func testThePlaygroundsNumbersAreTheBundles() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let api = try XCTUnwrap(core.context.objectForKeyedSubscript("FogCityDriveCore"))
        let phases = try XCTUnwrap(api.objectForKeyedSubscript("PLAYGROUND_PHASES")?.toDictionary() as? [String: NSNumber])
        XCTAssertEqual(phases.count, PlaygroundPhase.allCases.count)
        for phase in PlaygroundPhase.allCases { XCTAssertEqual(phases["\(phase)"]?.intValue, phase.rawValue, "\(phase)") }
        let info = try XCTUnwrap(core.playgroundInfo()), want = try Self.reference().info
        XCTAssertEqual(info.view, want.view)
        XCTAssertEqual(info.markers.map(\.id), ["tt-ferry-pier39", "trap-embarcadero", "tt-pier39-ghirardelli"])
        for (a, b) in zip(info.markers, want.markers) {
            XCTAssertEqual([a.id, a.kind, a.name, a.label, a.colour, a.glyph], [b.id, b.kind, b.name, b.label, b.colour, b.glyph])
            // (a trial's start is where its course, built on the slice's streets, puts it: JavaScriptCore's Math may differ from V8's in the last bit)
            XCTAssertEqual(a.x, b.x, accuracy: 1e-6, a.id)
            XCTAssertEqual(a.y, b.y, accuracy: 1e-6, a.id)
            XCTAssertEqual(a.z, b.z, accuracy: 1e-6, a.id)
        }
        XCTAssertEqual(core.frame.playground, .free)
    }

    /// The speed trap through the bridge, as Node ran it: the same words on the same ticks, the
    /// controller's presses taken or refused alike, the same best kept, stamped with the device's clock.
    func testTheSpeedTrapRunsAsTheGamesPageRunsIt() throws {
        let ref = try Self.reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        core.playgroundClock(ref.wall)
        var said = ref.texts.makeIterator()
        var next = said.next()
        var keys = ref.keys.makeIterator()
        var key = keys.next()
        var pads = ref.pads.makeIterator()
        var pad = pads.next()
        var took: [Int] = []
        var stores: [Reference.Store] = []
        var compared = 0, cards = 0, counts: [String] = []
        /// The words now against Node's at this tick, after its step or after its key: every word the
        /// same, the places within a millimetre.
        func compare(_ tick: Int, pressed: Bool) {
            while let want = next, want.tick == tick, (want.pressed ?? false) == pressed {
                let got = core.playgroundText()
                XCTAssertNotNil(got, "tick \(tick)")
                if let got { check(got, want.text, tick) }
                if want.text.card != nil { cards += 1 }
                if let c = want.text.count?.text, counts.last != c { counts.append(c) }
                compared += 1
                next = said.next()
            }
        }
        for (i, input) in ref.inputs.enumerated() {
            let frame = core.step(.raw(throttle: input[0], steer: input[1], handbrake: 0, kickdown: false))
            for event in core.takeEvents() where event.type == "store" && event.key == "fog-city-playground.v1" {
                stores.append(Reference.Store(tick: i + 1, text: event.text ?? ""))
            }
            compare(i + 1, pressed: false)
            if let k = key, k.tick == i + 1 {
                core.playgroundKey(try XCTUnwrap(PlaygroundKey(rawValue: k.key)))
                compare(i + 1, pressed: true)
                key = keys.next()
            }
            while let p = pad, p.tick == i + 1 {
                let taken = core.playgroundPad(a: p.a == 1, b: p.b == 1, x: p.x == 1, driving: p.driving == 1)
                took.append(taken ? 1 : 0)
                compare(i + 1, pressed: true)
                pad = pads.next()
            }
            if i + 1 == ref.ticks { XCTAssertEqual(frame.playground, .free) }
        }
        XCTAssertNil(next, "every recorded text was compared")
        // (the controller's A is a driving button and plays nothing; its X plays the offer)
        XCTAssertEqual(took, ref.pads.map(\.took))
        XCTAssertEqual(took, [0, 1])
        XCTAssertGreaterThan(compared, 100)
        // (the trap's result card, shown on two of the recorded readings: the reference's own count)
        XCTAssertEqual(cards, ref.texts.filter { $0.text.card != nil }.count)
        XCTAssertGreaterThanOrEqual(cards, 2)
        XCTAssertEqual(counts, ["3", "2", "1", "GO!"])
        XCTAssertEqual(stores.map(\.tick), ref.stores.map(\.tick))
        XCTAssertEqual(stores.map(\.text), ref.stores.map(\.text))
        // (the best kept under the game's key, as the game's bests.mjs writes it, at the device's clock)
        let kept = try XCTUnwrap(stores.last?.text)
        let record = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(kept.utf8)) as? [String: Any])
        let best = try XCTUnwrap((record["bests"] as? [String: Any])?["trap-embarcadero"] as? [String: Any])
        XCTAssertEqual(best["medal"] as? String, "gold")
        XCTAssertEqual((best["at"] as? NSNumber)?.doubleValue, ref.wall)
    }

    /// Two texts the same: every word, and each place and bearing within a millimetre (JavaScriptCore's
    /// Math may differ from V8's in the last bit).
    func check(_ got: PlaygroundText, _ want: PlaygroundText, _ tick: Int, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(got.phase, want.phase, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.id, want.id, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.offer, want.offer, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.card, want.card, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.count, want.count, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.toast, want.toast, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.hold, want.hold, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.view.hidden, want.view.hidden, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.view.active, want.view.active, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.view.quiet, want.view.quiet, "tick \(tick)", file: file, line: line)
        XCTAssertEqual(got.view.target?.label, want.view.target?.label, "tick \(tick)", file: file, line: line)
        if let a = got.view.target, let b = want.view.target {
            XCTAssertEqual(a.x, b.x, accuracy: 1e-3, "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.y, b.y, accuracy: 1e-3, "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.z, b.z, accuracy: 1e-3, "tick \(tick)", file: file, line: line)
        }
        XCTAssertEqual(got.run == nil, want.run == nil, "tick \(tick)", file: file, line: line)
        if let a = got.run, let b = want.run {
            XCTAssertEqual([a.kind, a.clock, a.stop], [b.kind, b.clock, b.stop], "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.keys, b.keys, "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.meter, b.meter, "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.lines, b.lines, "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.urgent, b.urgent, "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.progress, b.progress, "tick \(tick)", file: file, line: line)
            XCTAssertEqual(a.target?.words, b.target?.words, "tick \(tick)", file: file, line: line)
            if let p = a.target, let q = b.target { XCTAssertEqual(p.bearing, q.bearing, accuracy: 1e-6, "tick \(tick)", file: file, line: line) }
        }
    }

    /// The markers as the game's own view.js draws them, frame by frame: shown or hidden (everything
    /// hides while a run is on), the badge's size and height and whether it shows (near, or from the
    /// air), the beams' width and strength (none near the eye, none while a fare is on), the rings'
    /// pulse, the run's target and its beam.
    func testTheMarkersShowAsTheGamesViewDrawsThem() throws {
        let ref = try Self.reference()
        let s = ref.marksScript
        var marks = PlaygroundMarks(ref.info)
        var expected = ref.marks.makeIterator()
        var next = expected.next()
        var compared = 0, hidden = 0, targets = 0, quiet = 0, beams = 0, badges = 0, high = 0
        let trap = try XCTUnwrap(ref.info.markers.first { $0.kind == "trap" })
        for f in 0..<s.frames {
            guard let want = next else { break }
            // (the script as Node ran it: the eye out along +x from the trap's marker, the markers hidden,
            // one running with its target ahead of the eye, the columns quiet)
            let within = { (span: [Int]) in f >= span[0] && f < span[1] }
            let up: Double = within(s.high) ? s.highUp : s.up
            let eye = SIMD3(trap.x + s.from + s.by * Double(f), trap.y + up, trap.z)
            let running = within(s.run)
            let shown = PlaygroundText.Shown(hidden: within(s.hidden), active: running ? trap.id : nil,
                                             target: running ? PlaygroundText.Target(x: eye.x + s.ahead, y: 0, z: eye.z, label: "") : nil, quiet: within(s.quiet))
            let drawn = marks.update(dt: s.dt, eye: eye, shown: shown)
            guard want.frame == f else { continue }
            XCTAssertEqual(eye.x, want.eye[0], accuracy: 1e-9)
            XCTAssertEqual(eye.y, want.eye[1], accuracy: 1e-9)
            XCTAssertEqual(shown.hidden, want.shown.hidden)
            XCTAssertEqual(shown.active, want.shown.active)
            XCTAssertEqual(shown.quiet, want.shown.quiet)
            for (id, m) in want.drawn.markers {
                let got = try XCTUnwrap(drawn.markers[id], id)
                XCTAssertEqual(got.shown, m.shown, "frame \(f) \(id)")
                guard m.shown else { hidden += 1; continue }
                XCTAssertEqual(got.badge.x, m.badge?[0] ?? -1, accuracy: 1e-9, "frame \(f) \(id)")
                XCTAssertEqual(got.badge.y, m.badge?[1] ?? -1, accuracy: 1e-9, "frame \(f) \(id)")
                XCTAssertEqual(got.badgeUp, m.badgeUp ?? -1, accuracy: 1e-9, "frame \(f) \(id)")
                XCTAssertEqual(got.badgeShown, m.badgeShown, "frame \(f) \(id)")
                checkBeam(got.beam, m.beam, "frame \(f) \(id)")
                XCTAssertEqual(got.ring, m.ring ?? -1, accuracy: 1e-9, "frame \(f) \(id)")
                if shown.quiet { quiet += 1 }
                if m.beam != nil { beams += 1 }
                if m.badgeShown == true { badges += 1 }
                if within(s.high), m.badgeShown == true { high += 1 }
            }
            XCTAssertEqual(drawn.target == nil, want.drawn.target == nil, "frame \(f)")
            if let a = drawn.target, let b = want.drawn.target {
                XCTAssertEqual(a.at.x, b.at[0], accuracy: 1e-9)
                XCTAssertEqual(a.at.z, b.at[2], accuracy: 1e-9)
                checkBeam(a.beam, b.beam, "frame \(f) target")
                XCTAssertEqual(a.ring, b.ring, accuracy: 1e-9, "frame \(f)")
                targets += 1
            }
            compared += 1
            next = expected.next()
        }
        XCTAssertEqual(compared, ref.marks.count)
        XCTAssertGreaterThan(hidden, 0)
        XCTAssertGreaterThan(targets, 0)
        XCTAssertGreaterThan(quiet, 0)
        XCTAssertGreaterThan(beams, 0)
        XCTAssertGreaterThan(badges, 0)
        XCTAssertGreaterThan(high, 0)
    }

    /// A beam the same as the game's: both gone, or the same width and strength.
    func checkBeam(_ got: PlaygroundMarks.Beam?, _ want: [Double]?, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(got == nil, want == nil, what, file: file, line: line)
        guard let got, let want, want.count == 2 else { return }
        XCTAssertEqual(got.width, want[0], accuracy: 1e-9, what, file: file, line: line)
        XCTAssertEqual(got.strength, want[1], accuracy: 1e-9, what, file: file, line: line)
    }

    /// The loop puts the playground's offer on the dashboard and says it, naming its key for the
    /// device in use; the controller's X plays it, and held on it stops nothing (main.js latches the
    /// press); let go and held again, X stops the run with no card (hold to stop).
    func testTheLoopShowsTheOfferAndHandsItTheController() throws {
        let ref = try Self.reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: SIMD3(-0.37, 1.155, 0.855))
        loop.wallClock = { ref.wall }
        // (Node's drive to the trap's offer, tick by tick, then the loop's own frames, the cab standing)
        let offerTick = try XCTUnwrap(ref.pads.first?.tick)
        for input in ref.inputs.prefix(offerTick) { _ = core.step(.raw(throttle: input[0], steer: input[1], handbrake: 0, kickdown: false)) }
        XCTAssertEqual(core.frame.playground, .intro)
        var inputs = DriveLoop.Inputs()
        inputs.mode = .controller
        inputs.pad = PadState()
        var spoken: [String] = []
        var hud: DriveHUD?
        for _ in 0..<12 {
            let out = loop.update(dt: 1.0 / 60, inputs: inputs)
            spoken += out.spoken
            if let h = out.hud { hud = h }
        }
        XCTAssertEqual(hud?.playground?.stage, .intro)
        XCTAssertEqual(hud?.playground?.offer?.challenge, "Embarcadero speed trap")
        XCTAssertEqual(hud?.playground?.offer?.name, "Speed trap")
        XCTAssertEqual(PlaygroundText.keyName(hud?.playground?.offer?.keys, pad: true), "X")
        XCTAssertEqual(PlaygroundText.keyName(hud?.playground?.offer?.keys, pad: false), "Y")
        XCTAssertTrue(spoken.contains("Speed trap, Embarcadero speed trap, Gold: 110 mph, Play"), "\(spoken)")
        XCTAssertEqual(hud?.keysFor, .pad)
        // the controller's X: the count begins, and the same press held stops nothing
        var held = inputs
        held.pad?.x = true
        _ = loop.update(dt: 1.0 / 60, inputs: held)
        XCTAssertEqual(core.frame.playground, .count)
        for _ in 0..<240 { _ = loop.update(dt: 1.0 / 60, inputs: held) }
        XCTAssertEqual(core.frame.playground, .run)
        // let go, then X held: "Hold X to stop" fills, and the run ends with no card
        _ = loop.update(dt: 1.0 / 60, inputs: inputs)
        var filled = 0.0
        for _ in 0..<120 {
            let out = loop.update(dt: 1.0 / 60, inputs: held)
            if let hold = out.hud?.playground?.hold {
                XCTAssertEqual(hold.words, "Hold X to stop")
                filled = max(filled, hold.part)
            }
            if core.frame.playground == .free { break }
        }
        XCTAssertEqual(core.frame.playground, .free)
        XCTAssertGreaterThan(filled, 0.5)
        let out = loop.update(dt: 1.0 / 60, inputs: inputs)
        XCTAssertNil(out.hud?.playground?.card)
        XCTAssertNil(out.hud?.playground?.offer)
    }

    /// The controller's buttons as main.js hands them on: a new press only, and a press taken latches
    /// the buttons until all are let go.
    func testThePadsPressesAreNewAndLatchWhenTaken() {
        var hand = PlaygroundPad()
        var pad = PadState()
        pad.x = true
        XCTAssertEqual(hand.edges(pad), PlaygroundPad.Press(a: false, b: false, x: true))
        XCTAssertTrue(hand.settle(took: true, pad: pad))
        // (held: no new press, still the playground's)
        XCTAssertFalse(hand.edges(pad).any)
        XCTAssertTrue(hand.settle(took: false, pad: pad))
        pad.x = false
        pad.y = true
        XCTAssertFalse(hand.edges(pad).any)
        XCTAssertTrue(hand.settle(took: false, pad: pad))
        pad.y = false
        XCTAssertFalse(hand.settle(took: false, pad: pad))
        // (a press not taken latches nothing)
        pad.a = true
        XCTAssertTrue(hand.edges(pad).a)
        XCTAssertFalse(hand.settle(took: false, pad: pad))
        // (pad-buttons.mjs drivesOn)
        XCTAssertTrue(PlaygroundPad.drivesOn(speed: 6, lateral: 4, gas: 0))
        XCTAssertFalse(PlaygroundPad.drivesOn(speed: 6, lateral: 0, gas: 0.3))
        XCTAssertTrue(PlaygroundPad.drivesOn(speed: 0, lateral: 0, gas: 0.31))
    }
}
