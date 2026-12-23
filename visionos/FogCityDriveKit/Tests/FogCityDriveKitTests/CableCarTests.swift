import XCTest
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
        // (index.js view: the line drawn within VIEW_M of its track only)
        let hyde = info.tables[1]
        XCTAssertEqual(info.trackDistance(x: hyde.x, z: hyde.z), 0, accuracy: 1e-9)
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
        XCTAssertEqual(car.level(x: -1300, z: 0, view: view), .none)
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
                for c in 0..<4 {
                    for r in 0..<4 {
                        XCTAssertEqual(Double(p.matrix[c][r]), want[1 + c * 4 + r], accuracy: 2e-4, "\(what): a figure at \(at), column \(c) row \(r)")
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
        for frame in 0..<(6 * 90) {
            let (steps, alpha) = clock.advance(by: StreetcarTests.display)
            for _ in 0..<steps {
                twin.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
                before = after
                after = twin.cableCarPoses()
                crew = twin.cableCarCrew(tables: 2)
            }
            let out = loop.update(dt: StreetcarTests.display, inputs: inputs)
            XCTAssertEqual(out.ticks, steps, "frame \(frame)")
            XCTAssertEqual(out.cableCars, CableCarPose.between(before, after, alpha), "frame \(frame)")
            XCTAssertEqual(out.cableCrew, crew, "frame \(frame)")
        }
        XCTAssertTrue(after.contains { $0.pushing }, "cars are pushed round on the tables in the first seconds")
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
        let named = [scene.nodes.near, scene.nodes.far, scene.nodes.stand, scene.nodes.sit] + scene.track.nodes + scene.tables.map(\.node) + scene.nodes.boards.values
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
        let total = scene.track.nodes.reduce(0) { $0 + (nodes[$1]?.parts.reduce(0) { $0 + $1.indexCount / 3 } ?? 0) }
        XCTAssertEqual(total, scene.triangles["track"])
    }
}
