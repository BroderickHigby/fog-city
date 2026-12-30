import XCTest
import simd
import JavaScriptCore
@testable import FogCityDriveKit

/// The kerb-parked cars. The drive core parks them with the web game's own code on the slice's
/// streets (visionos/core/drive-core.mjs; visionos/tests/parked.spec-node.mjs holds that to the
/// game's whole fleet: the same cars in the same places and paint, shoved the same way tick for
/// tick). Here: the same under Apple's JavaScript engine, with the numbers Node gets through the
/// same bridge calls on the same bundle, and what the app draws them from: the events as Swift
/// reads them, the view that keeps their last word, the scene's models and the paint.
final class ParkedTests: XCTestCase {
    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    /// The game parks no cars today (waterfront/parked-share.mjs PARKED_LEVEL 0, the owner's word of Dec 25), so the
    /// slice parks none and the tests of its cars wait for them, as visionos/tests/parked.spec-node.mjs does.
    func skipWhileNoneParked(_ info: ParkedInfo) throws {
        if info.cars.isEmpty { throw XCTSkip("the game parks no cars today (parked-share.mjs PARKED_LEVEL 0)") }
    }

    /// A list of `count` cars a metre apart along x, for the view's own tests.
    func someCars(_ count: Int) throws -> ParkedInfo {
        let cars = (0..<count).map { "{\"id\":\"car:\($0)\",\"model\":\"sedan\",\"tint\":\"#e7e9eb\",\"x\":\($0),\"y\":2,\"z\":-5,\"heading\":0.5,\"pitch\":0.01,\"roll\":-0.02}" }
        let text = "{\"view\":{\"drawM\":175,\"stepM\":8,\"shadeM\":65,\"edges\":[25,90],\"hysteresis\":[3,6]},\"cars\":[\(cars.joined(separator: ","))]}"
        return try JSONDecoder().decode(ParkedInfo.self, from: Data(text.utf8))
    }

    func events(_ text: String) throws -> [DriveEvent] {
        try JSONDecoder().decode([DriveEvent].self, from: Data(text.utf8))
    }

    /// The two events as the bridge writes them.
    func testAViewEventNamesTheCarsDrawnAndAParkedEventWhereAShovedCarIs() throws {
        let read = try events("[{\"type\":\"parkedView\",\"reset\":true,\"show\":[54,2,58,0],\"hide\":[]},"
            + "{\"type\":\"parkedView\",\"reset\":false,\"show\":[],\"hide\":[60]},"
            + "{\"type\":\"parked\",\"index\":58,\"id\":\"parked:c2788000:L:1\",\"x\":-3244.3,\"y\":16.1,\"z\":-876.9,\"heading\":1.37,\"pitch\":0.04,\"roll\":-0.009,\"rest\":false},"
            + "{\"type\":\"parked\",\"index\":\"58\",\"id\":\"parked:c2788000:L:1\",\"x\":1,\"y\":2,\"z\":3,\"heading\":0,\"pitch\":0,\"roll\":0,\"rest\":true},"
            + "{\"type\":\"parkedView\",\"reset\":false,\"show\":\"none\",\"hide\":[1.5]}]")
        XCTAssertEqual(read.count, 5)
        XCTAssertEqual(read[0].reset, true)
        XCTAssertEqual(read[0].show, [54, 2, 58, 0])
        XCTAssertEqual(read[0].hide, [Int]())
        XCTAssertEqual(read[1].reset, false)
        XCTAssertEqual(read[1].hide, [60])
        XCTAssertEqual(read[2].index, 58)
        XCTAssertEqual(read[2].id, "parked:c2788000:L:1")
        XCTAssertEqual(read[2].y, 16.1)
        XCTAssertEqual(read[2].heading, 1.37)
        XCTAssertEqual(read[2].pitch, 0.04)
        XCTAssertEqual(read[2].roll, -0.009)
        XCTAssertEqual(read[2].rest, false)
        XCTAssertNil(read[2].show)
        XCTAssertNil(read[3].index, "a field of another type reads as absent, and the event is kept")
        XCTAssertEqual(read[3].rest, true)
        XCTAssertNil(read[4].show)
        XCTAssertNil(read[4].hide, "a list that is not whole numbers reads as absent")
    }

    /// The view keeps each car's last word and says only what changed.
    func testTheViewKeepsTheLastWordOnEachCar() throws {
        let info = try someCars(6)
        var view = ParkedView(info)
        XCTAssertEqual(view.homes.count, 6)
        XCTAssertEqual(view.pose(of: 3), DrivePose.standing(x: 3, y: 2, z: -5, heading: 0.5, pitch: 0.01, roll: -0.02))
        XCTAssertEqual(info.cars[3].home, view.pose(of: 3))
        XCTAssertTrue(view.apply([]).isEmpty)
        XCTAssertTrue(view.apply([DriveEvent(type: "hit")]).isEmpty, "other events are not its business")

        // a new drive: three cars in view
        var changes = view.apply(try events("[{\"type\":\"parkedView\",\"reset\":true,\"show\":[0,2,1,1,2,0],\"hide\":[]}]"))
        XCTAssertEqual(changes.show, [0: 2, 1: 1, 2: 0])
        XCTAssertEqual(changes.hide, [])
        XCTAssertEqual(changes.moved, [])
        XCTAssertEqual(view.tiers, [0: 2, 1: 1, 2: 0])

        // one frame, two ticks' events: car 0 comes nearer, car 2 leaves and comes back as it was,
        // car 3 comes into view, car 1 leaves; car 9 is no car of this street
        changes = view.apply(try events("[{\"type\":\"parkedView\",\"reset\":false,\"show\":[0,1,3,2,9,1],\"hide\":[2]},"
            + "{\"type\":\"parkedView\",\"reset\":false,\"show\":[2,0],\"hide\":[1]}]"))
        XCTAssertEqual(changes.show, [0: 1, 3: 2], "car 2 is drawn as before: nothing to do for it")
        XCTAssertEqual(changes.hide, [1])
        XCTAssertEqual(view.tiers, [0: 1, 2: 0, 3: 2])

        // car 2 is shoved: two ticks in one frame, the later one counts
        changes = view.apply(try events("[{\"type\":\"parked\",\"index\":2,\"id\":\"car:2\",\"x\":2.5,\"y\":2.1,\"z\":-5.5,\"heading\":0.6,\"pitch\":0.05,\"roll\":0.01,\"rest\":false},"
            + "{\"type\":\"parked\",\"index\":2,\"id\":\"car:2\",\"x\":3.5,\"y\":2.2,\"z\":-6,\"heading\":0.7,\"pitch\":0.02,\"roll\":0,\"rest\":true},"
            + "{\"type\":\"parked\",\"index\":77,\"id\":\"car:77\",\"x\":0,\"y\":0,\"z\":0,\"heading\":0,\"pitch\":0,\"roll\":0,\"rest\":true}]"))
        XCTAssertEqual(changes.show, [:])
        XCTAssertEqual(changes.hide, [])
        XCTAssertEqual(changes.moved, [2])
        XCTAssertEqual(view.pose(of: 2), DrivePose.standing(x: 3.5, y: 2.2, z: -6, heading: 0.7, pitch: 0.02, roll: 0))
        XCTAssertEqual(view.shoved.count, 1)

        // it stays where it came to rest while it is out of view
        changes = view.apply(try events("[{\"type\":\"parkedView\",\"reset\":false,\"show\":[],\"hide\":[2]}]"))
        XCTAssertEqual(changes.hide, [2])
        XCTAssertEqual(changes.moved, [])
        XCTAssertEqual(view.pose(of: 2)[.x], 3.5)

        // a new drive: every car stands at its kerb again, and only what it shows is drawn
        changes = view.apply(try events("[{\"type\":\"parkedView\",\"reset\":true,\"show\":[4,3,5,-1],\"hide\":[]}]"))
        XCTAssertEqual(changes.show, [4: 2, 5: 0], "a tier is one of the three")
        XCTAssertEqual(changes.hide, [0, 3])
        XCTAssertEqual(changes.moved, [2])
        XCTAssertEqual(view.pose(of: 2), view.homes[2])
        XCTAssertTrue(view.shoved.isEmpty)
        XCTAssertEqual(view.tiers, [4: 2, 5: 0])
    }

    /// The street's cars as Node lists them from the same bundle and slice (352 of the game's 545
    /// kerb cars stand on the drive's streets, the course's and the park ride's, then the 62 of Pier 3's landing lot;
    /// visionos/tests/parked.spec-node.mjs).
    func testTheCoreParksTheSlicesCars() throws {
        let core = try makeCore()
        let info = try XCTUnwrap(core.parked(), "the slice has no parked cars: run node visionos/tools/export-slice.mjs")
        XCTAssertEqual(core.info.parked, info.cars.count)
        try skipWhileNoneParked(info)
        XCTAssertEqual(info.cars.count, 414)
        XCTAssertEqual(info.view, ParkedInfo.View(drawM: 175, stepM: 8, shadeM: 65, edges: [25, 90], hysteresis: [3, 6]), "the game's view (parked-view.js, fleet-tiers.mjs)")
        XCTAssertEqual(Set(info.cars.map(\.id)).count, 414, "each car once")
        var families: [String: Int] = [:]
        for car in info.cars { families[car.model, default: 0] += 1 }
        XCTAssertEqual(families, ["bay-crossover": 16, "bay-fastback": 26, "cargo-van": 49, "compact-hatch": 45, "longshore-roadster": 6, "riptide-spider": 8,
                                  "sedan": 43, "service-van": 68, "short-pickup": 51, "surf-wagon": 62, "utility-suv": 40])
        XCTAssertEqual(Set(info.cars.map(\.tint)).count, 26, "the street's colours and the sports cars' own")
        XCTAssertTrue(info.cars.allSatisfy { $0.tint.hasPrefix("#") && $0.tint.count == 7 && UInt32($0.tint.dropFirst(), radix: 16) != nil })
        // the game's show cars at its two starts, one of each sports family: the Marina's at the kerb,
        // the Ferry Building's on Pier 3's landing, drawn from farther off (the lot's 330 m)
        let show = info.cars.enumerated().filter { $0.element.show == true }
        XCTAssertEqual(show.map(\.offset), [14, 314, 380, 381])
        XCTAssertEqual(show.map(\.element.id), ["parked:c10969000:L:3", "parked:c8704101:R:6", "pier3-parked:1:0", "pier3-parked:1:1"])
        XCTAssertEqual(show.map(\.element.model), ["longshore-roadster", "riptide-spider", "riptide-spider", "longshore-roadster"])
        XCTAssertEqual(show.map(\.element.tint), ["#c8141e", "#ff5a1f", "#8fd400", "#1250c8"])
        XCTAssertEqual(show.map(\.element.drawM), [nil, nil, 330, 330])
        // the landing's first car, level on the deck as the game draws a car standing on one
        let lot = info.cars[352]
        XCTAssertEqual(lot.id, "pier3-parked:0:0")
        XCTAssertEqual(lot.model, "surf-wagon")
        XCTAssertEqual(lot.tint, "#376d8e")
        XCTAssertEqual(lot.x, -129.43375, accuracy: 1e-9)
        XCTAssertEqual(lot.y, 3.46, accuracy: 1e-12)
        XCTAssertEqual(lot.z, -273.70677083333334, accuracy: 1e-9)
        XCTAssertEqual(lot.heading, 2.508350806967628, accuracy: 1e-12)
        XCTAssertEqual(lot.pitch, 0)
        XCTAssertEqual(lot.roll, 0)
        XCTAssertEqual(info.cars[352...].filter { $0.y == 3.46 && $0.drawM == 330 }.count, 62)
        let first = try XCTUnwrap(info.cars.first)
        XCTAssertEqual(first.id, "parked:c10584000:R:0")
        XCTAssertEqual(first.model, "surf-wagon")
        XCTAssertEqual(first.tint, "#283e5c")
        XCTAssertEqual(first.x, -2587.929130778598, accuracy: 1e-9)
        XCTAssertEqual(first.y, 38.00786813604138, accuracy: 1e-9)
        XCTAssertEqual(first.z, -800.18677109665, accuracy: 1e-9)
        XCTAssertEqual(first.heading, -0.15961844396803285, accuracy: 1e-12)
        XCTAssertEqual(first.pitch, -0.0178257680096776, accuracy: 1e-9, "on the hill's slope")
        XCTAssertEqual(first.roll, -0.01937080549967421, accuracy: 1e-9)
        XCTAssertEqual(first.home[.pitch], first.pitch)
        XCTAssertEqual(first.home[.roll], first.roll)
        XCTAssertEqual(first.home[.grounded], 1)
        for car in info.cars {
            XCTAssertTrue(car.x.isFinite && car.z.isFinite && car.y > -5 && car.y < 120, car.id)
            XCTAssertTrue(abs(car.pitch) < 0.5 && abs(car.roll) < 0.5, car.id)
        }
        // a new drive says what is in view: at the Ferry Building, where the kerbs take no parking, nothing
        let begun = core.takeEvents().filter { $0.type == "parkedView" }
        XCTAssertEqual(begun.count, 1)
        XCTAssertEqual(begun.first?.reset, true)
        XCTAssertEqual(begun.first?.show, [Int]())
        XCTAssertEqual(begun.first?.hide, [Int]())
    }

    /// The cab stood 14 m behind the parked van nearest the course's line, rolling at 9 m/s: the van
    /// is struck, shoved along the kerb with its parking brake on, rocks and comes to rest; a new
    /// drive stands it at its kerb again. Tick for tick as Node has it through the same calls.
    func testAShovedCarMovesAsTheGameMovesItAndANewDriveStandsItAgain() throws {
        let core = try makeCore()
        let info = try XCTUnwrap(core.parked())
        try skipWhileNoneParked(info)
        var view = ParkedView(info)
        _ = view.apply(core.takeEvents())
        XCTAssertTrue(view.tiers.isEmpty)
        let target = 124
        let van = info.cars[target]
        XCTAssertEqual(van.id, "parked:c2788000:L:1")
        XCTAssertEqual(van.model, "service-van")
        XCTAssertEqual(van.tint, "#c8cdd0")
        // (Node's own numbers for the place, so that the two engines start from the same bits)
        let x = -3258.182802598559, y = 15.474423330027562, z = -874.3070052986009
        XCTAssertEqual(x, van.x - sin(van.heading) * 14, accuracy: 1e-9, "14 m behind the van, the way it points")
        XCTAssertEqual(z, van.z + cos(van.heading) * 14, accuracy: 1e-9)
        let game: JSValue = try XCTUnwrap(core.bridge.objectForKeyedSubscript("core"))
        XCTAssertEqual(game.invokeMethod("ground", withArguments: [x, z])?.toDouble() ?? 0, y, accuracy: 1e-9, "on the road there")
        game.invokeMethod("placeCar", withArguments: [["x": x, "y": y, "z": z, "heading": van.heading, "speed": 9.0]])

        var moves: [(tick: Int, event: DriveEvent)] = [], crashes: [(tick: Int, event: DriveEvent)] = [], hits: [(tick: Int, speed: Double)] = []
        var views: [(tick: Int, shown: Int, hidden: [Int])] = []
        for tick in 0..<420 {
            core.step(.raw(throttle: tick < 60 ? 0.6 : 0, steer: 0, handbrake: 0, kickdown: false))
            let events = core.takeEvents()
            for event in events {
                if event.type == "parked" { moves.append((tick, event)) }
                if event.type == "sound", event.kind != "knock" { crashes.append((tick, event)) }
                if event.type == "hit" { hits.append((tick, event.speed ?? 0)) }
                if event.type == "parkedView" { views.append((tick, (event.show?.count ?? 0) / 2, event.hide ?? [])) }
            }
            let changes = view.apply(events)
            if tick == 0 {
                XCTAssertEqual(changes.show.count, 27, "the cars within 175 m of the cab")
                XCTAssertEqual(changes.show[target], 0, "the van, 14 m ahead: near")
                XCTAssertEqual(changes.show.values.filter { $0 == 1 }.count, 6)
                XCTAssertEqual(changes.show.values.filter { $0 == 2 }.count, 20)
            }
        }
        print("parked: the van moved from tick \(moves.first?.tick ?? -1) to \(moves.last?.tick ?? -1) (\(moves.count) events); views at \(views.map(\.tick))")
        XCTAssertNil(core.lastScriptError)
        XCTAssertEqual(views.map(\.tick), [0, 47, 88])
        XCTAssertEqual(views.map(\.shown), [27, 0, 0])
        XCTAssertEqual(views.map(\.hidden), [[], [126], [289, 336]])
        XCTAssertEqual(moves.count, 71, "one a tick while it moves")
        XCTAssertEqual(moves.map(\.tick), Array(54...124))
        XCTAssertTrue(moves.allSatisfy { $0.event.index == target && $0.event.id == van.id }, "no other car was touched")
        XCTAssertEqual(moves.filter { $0.event.rest == true }.map(\.tick), [124], "the last says it stands still")
        let first = try XCTUnwrap(moves.first?.event), last = try XCTUnwrap(moves.last?.event)
        XCTAssertEqual(first.x ?? 0, -3244.345850247119, accuracy: 1e-6)
        XCTAssertEqual(first.y ?? 0, 16.129271683048323, accuracy: 1e-6)
        XCTAssertEqual(first.z ?? 0, -876.9860284056988, accuracy: 1e-6)
        XCTAssertEqual(first.heading ?? 0, 1.379769635931913, accuracy: 1e-6)
        XCTAssertEqual(first.pitch ?? 0, 0.04122017121287032, accuracy: 1e-6, "it rocks on its springs")
        XCTAssertEqual(first.roll ?? 0, -0.009663143387963218, accuracy: 1e-6)
        XCTAssertEqual(last.x ?? 0, -3242.271836174031, accuracy: 1e-6)
        XCTAssertEqual(last.y ?? 0, 16.19412357136697, accuracy: 1e-6)
        XCTAssertEqual(last.z ?? 0, -877.3958185015503, accuracy: 1e-6)
        XCTAssertEqual(last.heading ?? 0, 1.3824951790640758, accuracy: 1e-6)
        XCTAssertEqual(last.pitch ?? 0, 0.028956995686111264, accuracy: 1e-6)
        XCTAssertEqual(last.roll ?? 0, -0.002681624684368068, accuracy: 1e-6)
        let dx = (last.x ?? 0) - van.x, dz = (last.z ?? 0) - van.z
        XCTAssertEqual((dx * dx + dz * dz).squareRoot(), 2.208023983760188, accuracy: 1e-6, "shoved along the kerb, its parking brake on")
        XCTAssertEqual(crashes.map(\.tick), [54, 104])
        XCTAssertEqual(crashes.first?.event.kind, "vehicle", "heard as a car struck")
        XCTAssertEqual(crashes.first?.event.layers?.map(\.clip), ["crash-heavy", "crash-crunch-1", "crash-glass"])
        XCTAssertEqual(crashes.first?.event.speed ?? 0, 12.146, accuracy: 1e-2)
        XCTAssertEqual(crashes.last?.event.layers?.map(\.clip), ["crash-bump-2"])
        XCTAssertEqual(hits.map(\.tick), [54, 104])
        XCTAssertEqual(hits.first?.speed ?? 0, 9.454, accuracy: 1e-2)
        XCTAssertEqual(core.frame.speed, 0, accuracy: 1e-6, "the cab stopped against it")

        // the view has the van where it came to rest, drawn near, and the cars that fell out of range are gone
        XCTAssertEqual(view.tiers.count, 24)
        XCTAssertEqual(view.tiers[target], 0)
        XCTAssertEqual(view.tiers.values.filter { $0 == 1 }.count, 6)
        XCTAssertEqual(view.tiers.values.filter { $0 == 2 }.count, 17)
        XCTAssertEqual(Array(view.shoved.keys), [target])
        XCTAssertEqual(view.pose(of: target)[.x], last.x)
        XCTAssertEqual(view.pose(of: target)[.pitch], last.pitch)
        // (as the web game places it: three.js rotation.set(pitch, -heading, -roll, 'YXZ') at its place)
        let nose = view.pose(of: target).chassisMatrix.transformPoint(SIMD3(0, 0, -2))
        XCTAssertEqual(nose.x, -3240.308, accuracy: 2e-3)
        XCTAssertEqual(nose.y, 16.252, accuracy: 2e-3)
        XCTAssertEqual(nose.z, -877.770, accuracy: 2e-3)

        // a new drive stands it at its kerb again and says so
        core.reset()
        let again = core.takeEvents()
        XCTAssertEqual(again.filter { $0.type == "parkedView" }.map(\.reset), [true])
        XCTAssertEqual(again.first(where: { $0.type == "parkedView" })?.show, [Int](), "back at the Ferry Building")
        let changes = view.apply(again)
        XCTAssertEqual(changes.hide.count, 24)
        XCTAssertEqual(changes.moved, [target])
        XCTAssertEqual(view.pose(of: target), van.home)
        XCTAssertTrue(view.tiers.isEmpty)
        var struck = 0
        for _ in 0..<120 {
            core.step(.raw(throttle: 1, steer: 0, handbrake: 0, kickdown: false))
            struck += core.takeEvents().filter { $0.type == "parked" }.count
        }
        XCTAssertEqual(struck, 0)
    }

    /// A parked car's chassis with the road's lie under it, placed as three.js places the game's
    /// (numbers from three.js: Object3D at (10, 2, -30), rotation.set(0.1, -0.5, -0.05, 'YXZ')).
    func testAStandingCarLiesAsTheRoadDoes() {
        let pose = DrivePose.standing(x: 10, y: 2, z: -30, heading: 0.5, pitch: 0.1, roll: 0.05)
        XCTAssertEqual(pose[.pitch], 0.1)
        XCTAssertEqual(pose[.roll], 0.05)
        XCTAssertEqual(DrivePose.standing(x: 1, y: 2, z: 3, heading: 0.5)[.pitch], 0, "level unless told")
        let nose = pose.chassisMatrix.transformPoint(SIMD3(0, 0, -2))
        XCTAssertEqual(nose.x, 10.95406, accuracy: 1e-4)
        XCTAssertEqual(nose.y, 2.19967, accuracy: 1e-4)
        XCTAssertEqual(nose.z, -31.74640, accuracy: 1e-4)
        let corner = pose.chassisMatrix.transformPoint(SIMD3(0.9, 0.5, 1.4))
        XCTAssertEqual(corner.x, 10.12118, accuracy: 1e-4)
        XCTAssertEqual(corner.y, 2.31236, accuracy: 1e-4)
        XCTAssertEqual(corner.z, -28.29479, accuracy: 1e-4)
    }

    /// A car's paint: its tint over the paint part's own colour, multiplied in linear light as the
    /// game's instanced colours are (numbers from three.js Color).
    func testACarsPaintIsItsTintOverThePartsOwnColour() {
        let plain = ParkedPaint.tint("#c8cdd0")
        XCTAssertEqual(plain.x, 200.0 / 255, accuracy: 1e-4)
        XCTAssertEqual(plain.y, 205.0 / 255, accuracy: 1e-4)
        XCTAssertEqual(plain.z, 208.0 / 255, accuracy: 1e-4)
        let mixed = ParkedPaint.tint("#8c3543", over: [0.5, 1, 0.25])
        XCTAssertEqual(mixed.x, 0.39751, accuracy: 1e-4)
        XCTAssertEqual(mixed.y, 0.20785, accuracy: 1e-4)
        XCTAssertEqual(mixed.z, 0.12333, accuracy: 1e-4)
        let white = ParkedPaint.tint("#ffffff", over: [])
        XCTAssertEqual(white.x, 1, accuracy: 1e-5, "a part with no colour of its own is white")
        XCTAssertEqual(white.z, 1, accuracy: 1e-5)
    }

    /// The scene has the game's model for every family the core parks, at the two tiers drawn, and
    /// each file's paint parts are parts of its one node, in the fleet's `paint` material.
    func testTheSceneHasAModelForEveryFamilyTheCoreParks() throws {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let scene = try XCTUnwrap(SceneManifest.load(url).parked, "the scene has no parked cars: run node visionos/tools/export-scene.mjs")
        let info = try XCTUnwrap(makeCore().parked())
        XCTAssertEqual(scene.cars, info.cars.count, "the scene and the slice are of one export")
        XCTAssertEqual(Set(scene.models.keys), Set(info.cars.map(\.model)))
        // (none, and no model, while the game parks no cars: parked-share.mjs PARKED_LEVEL 0)
        if info.cars.isEmpty {
            XCTAssertEqual(scene.models.count, 0)
            throw XCTSkip("the game parks no cars today (parked-share.mjs PARKED_LEVEL 0)")
        }
        var files: Set<String> = []
        for (family, model) in scene.models {
            // (the close-up model within 25 m where the family has one, as the game's vehicleFamilyTiers gives it)
            XCTAssertEqual(model.drawn(at: 0), model.near ?? model.mid, family)
            XCTAssertEqual(model.drawn(at: 1), model.mid, family)
            XCTAssertEqual(model.drawn(at: 2), model.far, family)
            XCTAssertLessThanOrEqual(model.far.triangles, model.mid.triangles, family)
            XCTAssertLessThan(model.mid.triangles, 8_000, family)
            if let near = model.near {
                XCTAssertEqual(near.file, "parked-\(family)-near.fcm")
                XCTAssertGreaterThan(near.triangles, 3 * model.mid.triangles, family)
            }
            for tier in model.tiers where files.insert(tier.file).inserted {
                let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(tier.file))
                XCTAssertEqual(file.header.nodes.count, 1, "\(tier.file): one model, drawn whole")
                XCTAssertEqual(file.triangleCount, tier.triangles, tier.file)
                let node = try XCTUnwrap(file.header.nodes.first)
                XCTAssertFalse(tier.paint.isEmpty, "\(tier.file) has paint")
                for part in tier.paint {
                    XCTAssertTrue(part >= 0 && part < node.parts.count, tier.file)
                    guard part >= 0, part < node.parts.count else { continue }
                    let material = file.header.materials[node.parts[part].material]
                    XCTAssertEqual(material.name, "paint", tier.file)
                    // (white for the car's colour, or one of the paint's darker levels: the game's grey vertex colours on it)
                    let base = Array(material.base.prefix(3))
                    XCTAssertTrue(base == [1, 1, 1] || (base[0] < 0.9 && base[0] == base[1] && base[1] == base[2]),
                                  "\(tier.file): the parked finish leaves the paint white for the car's colour, or its own shade: \(base)")
                }
            }
        }
        XCTAssertEqual(scene.models.values.filter { $0.near != nil }.count, 7, "the seven parked families with a close-up model")
        XCTAssertEqual(files.count, 25, "eleven families: two share another's far model, two have none of their own; seven close-up models")
    }
}
