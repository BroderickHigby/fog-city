import XCTest
import JavaScriptCore
import simd
@testable import FogCityDriveKit

/// The Powell–Hyde cable cars: the game's own line and service (waterfront/cable-car) run by the
/// drive core (visionos/core/cable-cars.mjs; visionos/tests/cable-cars.spec-node.mjs holds the core
/// to the game's own index.js, car for car and figure for figure). Here: the line as the bundle
/// hands it under JavaScriptCore, against Node's numbers (Fixtures/reference-cable-cars.json); how
/// a car is drawn between two ticks and which model it shows; and what index.js draw drew for three
/// viewers (each car whole or far, its board, the decks' turn, every rider, crew member and one in
/// line) against what CableCarPeople places from the same cars and crews.
final class CableCarTests: XCTestCase {
    struct Reference: Decodable {
        struct Call: Decodable { var call: Int; var cars: [Double]; var crew: [Double] }
        struct Drawn: Decodable { var near: Int; var far: Int; var boards: [Int]; var decks: [Double] }
        struct View: Decodable { var tick: Int; var viewer: [Double]; var cars: [Double]; var crew: [Double]; var drawn: Drawn; var people: [[Double]] }
        var source: String
        var calls: [Call]
        var views: [View]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-cable-cars.json")))
    }

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    static func row(_ car: CableCarPose) -> [Double] {
        [car.x, car.y, car.z, car.heading, car.pitch, car.inbound ? 1 : 0, car.pushing ? 1 : 0, Double(car.table ?? -1), car.v]
    }

    static func close(_ a: Double, _ b: Double, _ tolerance: Double = 1e-9) -> Bool { abs(a - b) <= tolerance * max(1, abs(b)) }

    /// The line as the core hands it: six cars, the two tables, index.js's distances and the slot it
    /// measures them from, each car's riders and the waiting lines; and the cars and crews after
    /// Node's raw calls, the same under JavaScriptCore.
    func testTheLineIsHandedAsTheBundleHandsItAndReplaysInJavaScriptCore() throws {
        let ref = try reference()
        XCTAssertEqual(ref.calls.map(\.call), [1, 600, 1800])
        let core = try makeCore()
        let info = try XCTUnwrap(core.cableCars())
        XCTAssertEqual(info.source, "waterfront/cable-car")
        XCTAssertEqual(info.cars, [1, 2, 3, 4, 5, 6])
        XCTAssertEqual(info.tables.map(\.id), ["powell", "hyde"])
        XCTAssertEqual(info.tables.map(\.name), ["Powell & Market", "Hyde & Beach"])
        XCTAssertEqual(info.view.nearM, 170, "index.js NEAR_M")
        XCTAssertEqual(info.view.peopleM, 140, "index.js PEOPLE_M")
        XCTAssertEqual(info.view.viewM, 1400, "index.js VIEW_M")
        XCTAssertEqual(info.view.track.count % 2, 0)
        XCTAssertGreaterThan(info.view.track.count, 2000, "every sixth metre of 6.8 km")
        XCTAssertEqual(info.fields, ["x", "y", "z", "heading", "pitch", "inbound", "pushing", "table", "v"])
        XCTAssertEqual(info.fields.count, CableCarPose.width)
        let people = try XCTUnwrap(info.people)
        XCTAssertEqual(people.kinds, ["stand", "sit"])
        XCTAssertEqual([people.clothes, people.skin, people.uniform], [10, 6, 10])
        let riders = try XCTUnwrap(info.riders)
        XCTAssertEqual(riders.fields, ["kind", "x", "y", "z", "yaw", "clothes", "skin", "crew"])
        XCTAssertEqual(riders.cars.count, 6)
        XCTAssertTrue(riders.cars.allSatisfy { $0.count % 8 == 0 && $0.count >= 16 }, "every car has at least its gripman and conductor")
        let queues = try XCTUnwrap(info.queues)
        XCTAssertEqual(queues.fields, ["x", "y", "z", "yaw", "clothes", "skin"])
        XCTAssertEqual(queues.rows.count, 20 * 6, "eleven in line at Hyde & Beach, nine at Powell & Market")
        let crewInfo = try XCTUnwrap(info.crew)
        XCTAssertEqual(crewInfo.fields, ["clothes", "skin", "x", "y", "z", "yaw", "pitch", "ax", "az"])
        XCTAssertEqual(crewInfo.fields.count, CableCarCrew.width)
        // (index.js view: the line drawn within VIEW_M of its track only, the track measured at
        // every sixth point of its path as the core measures it: a turntable may stand between two)
        let hyde = info.tables[1]
        let measure: JSValue = try XCTUnwrap(core.context.evaluateScript("(function (b, x, z) { return b.core.cableCars.trackDistance(x, z); })"))
        let measured: JSValue = try XCTUnwrap(measure.call(withArguments: [core.bridge, hyde.x, hyde.z]))
        let coreDistance = measured.toDouble()
        let mine = info.trackDistance(x: hyde.x, z: hyde.z)
        XCTAssertEqual(mine, coreDistance, accuracy: 1e-9, "Hyde & Beach as far from the track as the core has it")
        XCTAssertLessThan(mine, 3.5, "Hyde & Beach within half a step of the track")
        XCTAssertTrue(info.shown(x: hyde.x + 1300, z: hyde.z))
        XCTAssertFalse(info.shown(x: 2000, z: 0))

        var calls = 0, worst = 0.0
        var firstDifferent: Int?
        for want in ref.calls {
            while calls < want.call {
                core.step(.idle)
                calls += 1
                if calls % 60 == 0 { _ = core.takeEvents() }
            }
            let cars = core.cableCarPoses()
            XCTAssertEqual(cars.count, 6, "call \(want.call)")
            let got = cars.flatMap(Self.row)
            let crew = core.cableCarCrew(tables: info.tables.count)
            let crewRows = crew.decks + crew.members.flatMap { [Double($0.clothes), Double($0.skin), $0.x, $0.y, $0.z, $0.yaw, $0.pitch, $0.ax, $0.az] }
            XCTAssertEqual(got.count, want.cars.count)
            XCTAssertEqual(crewRows.count, want.crew.count, "call \(want.call): the decks and as many crew")
            for (a, b) in zip(got + crewRows, want.cars + want.crew) {
                worst = max(worst, abs(a - b) / max(1, abs(b)))
                if !Self.close(a, b), firstDifferent == nil { firstDifferent = want.call }
            }
        }
        print("JSC cable cars replay: \(ref.calls.count) calls of six cars and their crews; worst relative difference \(worst), first call past 1e-9 \(firstDifferent.map { "\($0)" } ?? "none")")
        XCTAssertNil(firstDifferent, "the same cars and crews as Node's")
    }

    /// A packed list reads as the cars; between two ticks a car is mixed along its way, and one that
    /// came onto a table or was put somewhere new is drawn where the later tick has it; a car is
    /// whole within 170 m of the viewer, far within 1.4 km, gone beyond.
    func testCarsBetweenTwoTicksAndTheModelEachShows() {
        XCTAssertEqual(CableCarPose.cars(packed: [1, 2, 3, 0.5, 0.01, 1, 0, -1, 4.2, 9, 9]),
                       [CableCarPose(x: 1, y: 2, z: 3, heading: 0.5, pitch: 0.01, inbound: true, pushing: false, table: nil, v: 4.2)], "an unfinished row left out")
        XCTAssertEqual(CableCarPose.cars(packed: [.nan, 2, 3, 0.5, 0, 0, 1, 1, 0]),
                       [CableCarPose(x: 0, y: 2, z: 3, heading: 0.5, pitch: 0, inbound: false, pushing: true, table: 1, v: 0)])
        let a = [CableCarPose(x: 0, y: 30, z: 0, heading: 3.1, pitch: 0.1, inbound: false, pushing: false, table: nil, v: 4.2),
                 CableCarPose(x: 0, y: 30, z: 0, heading: 0, pitch: 0, inbound: false, pushing: false, table: nil, v: 1),
                 CableCarPose(x: 0, y: 30, z: 0, heading: 0, pitch: 0, inbound: false, pushing: false, table: nil, v: 4)]
        let b = [CableCarPose(x: 0.2, y: 30.02, z: -0.1, heading: -3.1, pitch: 0.12, inbound: false, pushing: false, table: nil, v: 4.4),
                 CableCarPose(x: 0.1, y: 30, z: 0, heading: 0.1, pitch: 0, inbound: false, pushing: false, table: 1, v: 0),
                 CableCarPose(x: 20, y: 30, z: 0, heading: 0, pitch: 0, inbound: false, pushing: false, table: nil, v: 4)]
        let half = CableCarPose.between(a, b, 0.5)
        XCTAssertEqual(half[0].x, 0.1, accuracy: 1e-12)
        XCTAssertEqual(half[0].y, 30.01, accuracy: 1e-12)
        XCTAssertEqual(half[0].pitch, 0.11, accuracy: 1e-12)
        XCTAssertEqual(half[0].v, 4.3, accuracy: 1e-12)
        XCTAssertEqual(remainder(half[0].heading - Double.pi, 2 * Double.pi), 0, accuracy: 1e-12, "the short way round, through south")
        XCTAssertEqual(half[1], b[1], "onto a table")
        XCTAssertEqual(half[2], b[2], "a jump of 20 m: the car was put there")
        XCTAssertEqual(CableCarPose.between(a, b, 1), b)
        XCTAssertEqual(CableCarPose.between(a, Array(b.prefix(2)), 0.5), Array(b.prefix(2)))

        let view = CableCarInfo.View(nearM: 170, peopleM: 140, viewM: 1400, track: [0, 0])
        let car = CableCarPose(x: 100, y: 0, z: 0, heading: 0, pitch: 0, inbound: false, pushing: false, table: nil, v: 0)
        XCTAssertEqual(car.level(x: 0, z: 0, view: view), .near)
        XCTAssertEqual(car.level(x: -70, z: 0, view: view), .far, "170 m off: index.js draws it far (d < NEAR_M)")
        XCTAssertEqual(car.level(x: -1299, z: 0, view: view), .far)
        XCTAssertEqual(car.level(x: -1300, z: 0, view: view), CableCarPose.Level.none)
        // (index.js: the car at (x, y, z), turned YXZ by (pitch, -heading, 0); its front at -z)
        let turned = CableCarPose(x: 10, y: 2, z: -5, heading: Double.pi / 2, pitch: 0, inbound: false, pushing: false, table: nil, v: 0)
        let front = turned.matrix * SIMD4<Float>(0, 0, -4.2, 1)
        XCTAssertEqual(Double(front.x), 14.2, accuracy: 1e-5, "heading east, the front is east")
        XCTAssertEqual(Double(front.z), -5, accuracy: 1e-5)
    }

    /// For each of the fixture's views, from the cars and crews the core had: as many cars whole and
    /// far as index.js drew, as many of each board, the decks turned as its tables' meshes, and every
    /// figure it drew where CableCarPeople places one, in the scene's colours.
    func testWhatIndexJsDrewIsWhatTheAppPlaces() throws {
        let ref = try reference()
        let core = try makeCore()
        let info = try XCTUnwrap(core.cableCars())
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let manifest = try SceneManifest.load(url)
        let scene = try XCTUnwrap(manifest.cableCars)
        XCTAssertEqual(scene.colours.clothes.count, 11, "model.js CLOTHES and UNIFORM")
        XCTAssertEqual(scene.colours.skin.count, 6, "model.js SKIN")
        XCTAssertEqual(ref.views.count, 21)
        var figures = 0, pushing = 0
        for view in ref.views {
            let what = "tick \(view.tick) at (\(Int(view.viewer[0])), \(Int(view.viewer[1])))"
            let cars = CableCarPose.cars(packed: view.cars)
            let crew = CableCarCrew(packed: view.crew, tables: info.tables.count)
            let levels = cars.map { $0.level(x: view.viewer[0], z: view.viewer[1], view: info.view) }
            XCTAssertEqual(levels.filter { $0 == .near }.count, view.drawn.near, "\(what): cars whole")
            XCTAssertEqual(levels.filter { $0 == .far }.count, view.drawn.far, "\(what): cars far")
            var boards = [0, 0]
            for (car, level) in zip(cars, levels) where level == .near { boards[car.inbound ? 1 : 0] += 1 }
            XCTAssertEqual(boards, view.drawn.boards, "\(what): each board")
            for (i, turn) in view.drawn.decks.enumerated() {
                XCTAssertEqual(remainder(-crew.decks[i] - turn, 2 * Double.pi), 0, accuracy: 1e-5, "\(what): deck \(i)")
            }
            var placed = CableCarPeople.placed(info: info, cars: cars, crew: crew, x: view.viewer[0], z: view.viewer[1])
            XCTAssertEqual(placed.count, view.people.count, "\(what): as many figures")
            for want in view.people {
                XCTAssertEqual(want.count, 23)
                let kind = Int(want[0])
                let at = "(\(want[13]), \(want[14]), \(want[15]))"
                // (the figure of its kind placed nearest the game's)
                var k = -1
                var nearest = Double.infinity
                for (j, p) in placed.enumerated() where p.kind.rawValue == kind {
                    let dx = Double(p.matrix[3][0]) - want[13]
                    let dy = Double(p.matrix[3][1]) - want[14]
                    let dz = Double(p.matrix[3][2]) - want[15]
                    let off = dx * dx + dy * dy + dz * dz
                    if off < nearest { nearest = off; k = j }
                }
                guard k >= 0 else { XCTFail("\(what): a figure too many in the game's"); continue }
                let p = placed.remove(at: k)
                XCTAssertEqual(p.kind.rawValue, kind, "\(what): standing or seated")
                // (three's instance matrices are float32: past 2,048 m a step of a float is 0.24 mm)
                for c in 0..<4 {
                    for r in 0..<4 {
                        let wanted = want[1 + c * 4 + r]
                        let tolerance = max(2e-4, abs(wanted) * 3e-7)
                        XCTAssertEqual(Double(p.matrix[c][r]), wanted, accuracy: tolerance, "\(what): a figure at \(at), column \(c) row \(r)")
                    }
                }
                let clothes = scene.colours.clothes[p.clothes], skin = scene.colours.skin[p.skin]
                for j in 0..<3 {
                    XCTAssertEqual(clothes[j], want[17 + j], accuracy: 1e-4, "\(what): clothes")
                    XCTAssertEqual(skin[j], want[20 + j], accuracy: 1e-4, "\(what): skin")
                }
                if p.clothes == info.people?.uniform, p.matrix[1][1] < 0.99 { pushing += 1 }
                figures += 1
            }
        }
        print("cable car views: \(ref.views.count) compared, \(figures) figures placed as index.js drew them, \(pushing) of the crew leant into a car")
        XCTAssertGreaterThan(figures, 300)
        XCTAssertGreaterThan(pushing, 0, "the crews push the cars round on the tables at the start")
    }

    /// Paced by a display, a frame draws the cable cars between its last two ticks, and the decks
    /// and crews as the last tick left them; standing, the loop has them as the core does.
    func testTheLoopDrawsTheCableCarsBetweenItsTicks() throws {
        let core = try makeCore()
        let slice = try SliceData.load(Paths.slice)
        let loop = DriveLoop(core: core, slice: slice, eye: StreetcarTests.eye, plan: .cruise)
        XCTAssertEqual(loop.standing().cableCars, core.cableCarPoses())
        XCTAssertEqual(loop.standing().cableCrew, core.cableCarCrew(tables: 2))
        let twin = try makeCore()
        var inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        inputs.assist.moving = true
        inputs.assist.pace = 1
        var clock = FixedStepClock()
        var before = twin.cableCarPoses(), after = before
        var crew = twin.cableCarCrew(tables: 2)
        var sounds: [DriveEvent] = [], heard: [DriveEvent] = []
        for frame in 0..<(6 * 90) {
            let (steps, alpha) = clock.advance(by: StreetcarTests.display)
            for _ in 0..<steps {
                twin.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
                before = after
                after = twin.cableCarPoses()
                crew = twin.cableCarCrew(tables: 2)
                sounds += twin.cableCarSounds()
            }
            let out = loop.update(dt: StreetcarTests.display, inputs: inputs)
            heard += out.events.filter { $0.type == "cable" }
            XCTAssertEqual(out.ticks, steps, "frame \(frame)")
            XCTAssertEqual(out.cableCars, CableCarPose.between(before, after, alpha), "frame \(frame)")
            XCTAssertEqual(out.cableCrew, crew, "frame \(frame)")
        }
        XCTAssertTrue(after.contains { $0.pushing }, "cars are pushed round on the tables in the first seconds")
        // (and hands out the bells and crossings each tick, for the app to hear)
        XCTAssertEqual(heard, sounds, "the loop's 'cable' events are the core's")
        XCTAssertFalse(sounds.isEmpty, "the first cars leaving Powell & Market clatter over a crossing within six seconds")
    }

    struct SoundsReference: Decodable {
        struct Case: Decodable { var call: Int; var event: DriveEvent; var listener: [Double]; var plays: [[Double]] }
        var source: String
        var calls: Int
        var listeners: [[Double]]
        var cases: [Case]
        var hum: [[Double]]
    }

    /// index.js draw leaves a waiting line's simple figures out while its real people stand there
    /// (`if (!waiting[k < rail ? 0 : 1].visible) return;`): the core says which rows each line's park
    /// group stands for (core/cable-line-crowds.mjs: eleven at Hyde & Beach, nine at Powell & Market),
    /// and the app leaves out the rows of a line whose group is drawn, and only those.
    func testALinesSimpleFiguresStayOutWhileItsRealPeopleStandThere() throws {
        let core = try makeCore()
        let info = try XCTUnwrap(core.cableCars())
        let queues = try XCTUnwrap(info.queues)
        let lines = try XCTUnwrap(queues.lines, "the core says which rows each line's group stands for")
        XCTAssertEqual(lines.map(\.from), [0, 11])
        XCTAssertEqual(lines.map(\.count), [11, 9])
        XCTAssertEqual(lines.map(\.group), [9004, 9005])
        let hyde = info.tables[1]
        let crew = CableCarCrew()
        let all = CableCarPeople.placed(info: info, cars: [], crew: crew, x: hyde.x, z: hyde.z)
        XCTAssertEqual(all.count, 11, "the eleven in line at Hyde & Beach, the only people near with no car there")
        let other = CableCarPeople.placed(info: info, cars: [], crew: crew, x: hyde.x, z: hyde.z, standing: [9005, 9003])
        XCTAssertEqual(other.count, 11, "Powell & Market's crowd and the turnaround's riders leave this line be")
        let own = CableCarPeople.placed(info: info, cars: [], crew: crew, x: hyde.x, z: hyde.z, standing: [9004])
        XCTAssertEqual(own.count, 0, "its own crowd stands there instead")
    }

    /// The bells and crossings the core hands over in a minute of raw calls, the same under
    /// JavaScriptCore as Node's (Fixtures/reference-cable-sounds.json); and what the kit plays for
    /// each, heard from ten places from on the car to past the bell's earshot, against what the
    /// game's own audio.js frame() schedules: the same strikes and bursts at the same moments, each
    /// at the game's level once the clip's own level (as rendered, heard on the source) is put on;
    /// and the hum's level off the line.
    func testTheBellsAndClatterAreHeardAsTheGamesAudioHearsThem() throws {
        let ref = try JSONDecoder().decode(SoundsReference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-cable-sounds.json")))
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let manifest = try SceneManifest.load(url)
        let spec = try XCTUnwrap(manifest.audio.cable, "the scene carries the cable car sounds")
        XCTAssertEqual(spec.clacks.count, 1, "the bank's one recording of a wheel's burst")
        let listeners = ref.listeners.count
        XCTAssertEqual(ref.cases.count % listeners, 0)
        let events = stride(from: 0, to: ref.cases.count, by: listeners).map { ref.cases[$0] }

        // the core's sounds, under JavaScriptCore
        let core = try makeCore()
        var got: [(call: Int, event: DriveEvent)] = []
        for call in 1...ref.calls {
            core.step(.idle)
            if call % 60 == 0 { _ = core.takeEvents() }
            for e in core.cableCarSounds() { got.append((call: call, event: e)) }
        }
        let want = events.filter { $0.call > 0 }
        XCTAssertGreaterThan(want.filter { $0.event.kind == "bell" }.count, 3)
        XCTAssertGreaterThan(want.filter { $0.event.kind == "clack" }.count, 3)
        XCTAssertEqual(got.map { $0.call }, want.map { $0.call }, "a bell or a crossing on the same calls as Node's")
        for (a, b) in zip(got, want) {
            XCTAssertEqual(a.event.type, "cable")
            XCTAssertEqual(a.event.kind, b.event.kind, "call \(b.call)")
            XCTAssertEqual(a.event.id, b.event.id, "call \(b.call)")
            XCTAssertEqual(a.event.count, b.event.count, "call \(b.call)")
            let mine: [Double?] = [a.event.x, a.event.y, a.event.z, a.event.speed]
            let node: [Double?] = [b.event.x, b.event.y, b.event.z, b.event.speed]
            for i in 0..<mine.count {
                let x = mine[i]
                let y = node[i]
                if x == nil && y == nil { continue }
                XCTAssertTrue(Self.close(x ?? .nan, y ?? .nan, 1e-7), "call \(b.call): \(String(describing: x)) vs \(String(describing: y))")
            }
        }

        // the clips' own levels: what the game plays heard on the source (the first listener)
        var source: [CableCarSounds.Kind: Double] = [:]
        for c in events where c.plays.count > 0 {
            let kind: CableCarSounds.Kind = c.plays[0][0] == 0 ? .bell : .clack
            if source[kind] == nil { source[kind] = c.plays[0][2] }
        }
        let bellLevel = try XCTUnwrap(source[.bell]), clackLevel = try XCTUnwrap(source[.clack])
        var nextTake = 0, heard = 0, silent = 0, worst = 0.0
        for c in ref.cases {
            let listener = SIMD3<Double>(c.listener[0], c.listener[1], c.listener[2])
            let plays = CableCarSounds.plays(c.event, listener: listener, play: spec.play, takes: spec.clacks.count, nextTake: &nextTake)
            XCTAssertEqual(plays.count, c.plays.count, "call \(c.call) \(c.event.kind ?? "?") heard at \(c.listener)")
            if plays.isEmpty { silent += 1 } else { heard += 1 }
            for (p, g) in zip(plays, c.plays) {
                XCTAssertEqual(p.kind == .bell ? 0.0 : 1.0, g[0])
                XCTAssertEqual(p.delay, g[1], accuracy: 1e-8, "call \(c.call): when")
                let level = p.gain * (p.kind == .bell ? bellLevel : clackLevel)
                worst = max(worst, abs(level - g[2]))
                XCTAssertEqual(level, g[2], accuracy: 1e-8, "call \(c.call) at \(c.listener): how loud")
                XCTAssertEqual([p.x, p.y, p.z], [c.event.x ?? 0, c.event.y ?? 0, c.event.z ?? 0], "heard from the car")
                XCTAssertTrue((0..<spec.clacks.count).contains(p.take))
            }
        }
        XCTAssertGreaterThan(silent, 10, "past the earshot, and the clatter too slow to sound")
        print("cable car sounds: \(got.count) bells and crossings in \(ref.calls) calls, heard in \(heard) of \(ref.cases.count) places (strike \(bellLevel), burst \(clackLevel)); worst level difference \(worst)")

        // the hum: its clip is the game's hum heard on the line; off it, the game's level
        let humSource = try XCTUnwrap(ref.hum.first { $0[0] == 0 })[1]
        for row in ref.hum {
            XCTAssertEqual(CableCarSounds.humTarget(track: row[0]) * humSource, row[1], accuracy: 1e-8, "the hum \(row[0]) m off the line")
        }
        // (eased as Web Audio's setTargetAtTime with the bank's rolling constant, 0.045 s)
        XCTAssertEqual(CableCarSounds.humStep(0, target: 1, dt: 0.045), 1 - exp(-1), accuracy: 1e-12)
        XCTAssertEqual(CableCarSounds.humStep(0.4, target: 0.4, dt: 1), 0.4, accuracy: 1e-12)
        XCTAssertEqual(CableCarSounds.humStep(0.7, target: 0, dt: 0), 0.7)
    }

    /// The scene's cable car is the game's: the track's squares, the two decks at their tables, the
    /// whole car, its two boards with their pictures, the far car and the two figures, each with
    /// its clothes and its skin parts.
    func testTheScenesCableCarIsTheGames() throws {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let manifest = try SceneManifest.load(url)
        let scene = try XCTUnwrap(manifest.cableCars)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let nodes = Dictionary(file.header.nodes.map { ($0.name, $0) }, uniquingKeysWith: { a, _ in a })
        XCTAssertEqual(scene.track.cell, 250)
        XCTAssertFalse(scene.track.nodes.isEmpty)
        var named: [String] = [scene.nodes.near, scene.nodes.far, scene.nodes.stand, scene.nodes.sit]
        named.append(contentsOf: scene.track.nodes)
        for table in scene.tables { named.append(table.node) }
        named.append(contentsOf: Array(scene.nodes.boards.values))
        for name in named { XCTAssertNotNil(nodes[name], "\(name) in \(scene.file)") }
        let material = { (part: FCMeshFile.Part) in file.header.materials[part.material].name }
        for figure in [scene.nodes.stand, scene.nodes.sit] {
            XCTAssertEqual(nodes[figure]?.parts.map(material), ["cable-person-clothes", "cable-person-skin"], figure)
        }
        XCTAssertEqual(nodes[scene.nodes.near]?.parts.map(material), ["cable-paint", "cable-metal", "cable-glass"])
        XCTAssertEqual(Set(scene.nodes.boards.keys), ["outbound", "inbound"])
        for (leg, name) in scene.nodes.boards {
            let part = try XCTUnwrap(nodes[name]?.parts.first)
            let finish = file.header.materials[part.material]
            XCTAssertEqual(finish.name, "cable-board-\(leg)")
            XCTAssertNotNil(finish.baseTex, "\(leg): the board's picture")
            XCTAssertEqual(finish.doubleSided, true)
        }
        // (the decks at the core's tables, a little over the ground as index.js lifts them)
        let core = try makeCore()
        let info = try XCTUnwrap(core.cableCars())
        for table in info.tables {
            let placed = try XCTUnwrap(scene.tables.first { $0.id == table.id })
            XCTAssertEqual(placed.x, table.x, accuracy: 1e-6)
            XCTAssertEqual(placed.z, table.z, accuracy: 1e-6)
            // (index.js: ground + makeLift - 0.012; the lift 0.245 m, 0.45 m by the Hyde St turntable)
            XCTAssertTrue((0.2...0.45).contains(placed.y - table.y), "\(table.id): the deck \(placed.y - table.y) m over its ground")
        }
        var total = 0
        for name in scene.track.nodes {
            for part in nodes[name]?.parts ?? [] { total += part.indexCount / 3 }
        }
        XCTAssertEqual(total, scene.triangles["track"])
    }
}
