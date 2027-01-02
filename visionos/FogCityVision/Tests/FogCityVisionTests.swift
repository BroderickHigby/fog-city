import XCTest
import RealityKit
import FogCityDriveKit
@testable import FogCityVision

/// Runs inside the visionOS app on the simulator: the app's own bundle carries the game's driving
/// code, the slice and the exported scene, and they drive and build there.
final class FogCityVisionTests: XCTestCase {
    var scene: URL { Bundle.main.resourceURL!.appendingPathComponent("Scene/embarcadero") }

    func testTheAppBundleCarriesTheGame() throws {
        XCTAssertNotNil(Bundle.main.url(forResource: "DriveCore", withExtension: "js"))
        XCTAssertNotNil(Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json"))
        XCTAssertNotNil(Bundle.main.url(forResource: "embarcadero.people", withExtension: "json"), "the game's promenade crowd")
        XCTAssertNotNil(Bundle.main.url(forResource: "VisionSky", withExtension: "jpg"), "the game's sky in its look's day")
        let manifest = try SceneManifest.load(scene.appendingPathComponent("scene.json"))
        for file in manifest.files.keys {
            XCTAssertTrue(FileManager.default.fileExists(atPath: scene.appendingPathComponent(file).path), file)
        }
    }

    func testTheDriveRunsInTheAppsJavaScriptCore() throws {
        let core = try DriveCore(bundleURL: Bundle.main.url(forResource: "DriveCore", withExtension: "js")!,
                                 sliceURL: Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json")!)
        let start = core.frame
        var times: [Double] = []
        for _ in 0..<900 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
        }
        times.sort()
        print("visionOS simulator JSC tick: median \(String(format: "%.3f", times[times.count / 2])) ms, p99 \(String(format: "%.3f", times[times.count * 99 / 100])) ms (simulator timing; the headset needs its own measurement)")
        XCTAssertGreaterThan(core.frame.routeS, start.routeS + 80, "15 s of assisted driving moves the taxi along the Embarcadero")
        XCTAssertEqual(core.frame[.grounded], 1, "the taxi sits on the road")
    }

    /// The web game's opening race in the app's own JavaScriptCore: the count, the race to the line
    /// with the game's race test driver, the result in the game's words, and what a race tick costs here.
    func testTheRaceRunsInTheAppsJavaScriptCore() throws {
        let core = try DriveCore(bundleURL: Bundle.main.url(forResource: "DriveCore", withExtension: "js")!,
                                 sliceURL: Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json")!)
        let info = try core.startRace(rivals: 3, seed: 1)
        XCTAssertEqual(info.rivals.map(\.id), ["dax", "priya", "moss"], "the first three of the game's field")
        XCTAssertEqual(core.frame.racePhase, .countdown)
        XCTAssertEqual(core.raceText()?.rows.count, 4)
        for n in 0...3 { XCTAssertGreaterThan(core.chime(count: n, rate: 48_000).count, 4_800, "start chime \(n)") }
        var labels: [String] = [], finish: DriveEvent?
        var times: [Double] = []
        var frame = core.frame
        // (the game's test driver runs the 4.87 km in under two minutes; four allowed)
        for _ in 0..<(60 * 240) {
            let t0 = DispatchTime.now().uptimeNanoseconds
            frame = core.step(frame.finished ? .assist(cruise: 0, gas: 0, brake: 1, lane: 0) : .driver())
            _ = core.rivalPoses(alpha: 0.5)
            let events = core.takeEvents()
            if frame.racePhase == .racing { times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6) }
            for e in events {
                if e.type == "count" || e.type == "go", let label = e.label { labels.append(label) }
                if e.type == "finish" { finish = e }
            }
            if frame.finished && abs(frame.speed) < 0.5 { break }
        }
        XCTAssertEqual(labels, ["3", "2", "1", "Go"])
        let line = try XCTUnwrap(finish, "the race reaches the line")
        XCTAssertEqual(line.banner, "You earned $1,000")
        XCTAssertEqual(line.of, 4)
        XCTAssertEqual(core.raceText()?.rows.first(where: { $0.player })?.done, true)
        times.sort()
        XCTAssertFalse(times.isEmpty)
        let median = times.isEmpty ? 0 : times[times.count / 2], p99 = times.isEmpty ? 0 : times[times.count * 99 / 100]
        let title = line.title ?? "?", clock = line.clock ?? "?"
        print("visionOS simulator JSC race tick, 3 rivals: median \(String(format: "%.3f", median)) ms, p99 \(String(format: "%.3f", p99)) ms; finished \(title) in \(clock) (simulator timing; the headset needs its own measurement)")
    }

    /// The race's cars, NOS bottles and finish gate (exported from the game's fleet models and race view) build in RealityKit.
    @MainActor
    func testTheRaceCarsBottlesAndGateBuildOnVisionOS() throws {
        let manifest = try SceneManifest.load(scene.appendingPathComponent("scene.json"))
        let race = try XCTUnwrap(manifest.race, "scene.json carries the race")
        XCTAssertEqual(race.rivals.count, 7, "the game's field of seven")
        let builder = FCMeshBuilder()
        for rival in race.rivals {
            let car = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(rival.file)), name: "rival:\(rival.id)")
            XCTAssertEqual(rival.wheels.count, 4, rival.id)
            for wheel in rival.wheels { XCTAssertNotNil(car.findEntity(named: wheel.node), "\(rival.id) \(wheel.node)") }
            let bounds = car.visualBounds(relativeTo: nil)
            XCTAssertGreaterThan(bounds.extents.z, 3.4, "\(rival.id) is a car's length")
            XCTAssertLessThan(abs(bounds.min.y), 0.06, "\(rival.id) stands on the ground")
        }
        let cell = try XCTUnwrap(race.cell)
        let bottles = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(cell.file)), name: "nos-bottles")
        for type in cell.types { XCTAssertNotNil(bottles.findEntity(named: type), "a bottle for \(type) cells") }
        let gate = try XCTUnwrap(race.gate)
        let entity = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(gate.file)), name: "finish-gate")
        XCTAssertGreaterThan(entity.visualBounds(relativeTo: nil).extents.y, 5, "the gate stands over the road")
        // the waypoints: one quad each for the next arrow gate, the gates after it and a turn's board
        let arrows = try XCTUnwrap(race.arrows)
        let quads = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(arrows.file)), name: "race-arrows")
        for (name, width) in [("gate-next", Float(8)), ("gate-later", Float(8)), ("board", Float(5))] {
            let quad = try XCTUnwrap(quads.findEntity(named: name), name)
            XCTAssertEqual(quad.visualBounds(relativeTo: nil).extents.x, width, accuracy: 0.01, name)
        }
        print("visionOS built the race: \(builder.stats.meshes) meshes, \(builder.stats.triangles) triangles, \(builder.stats.textures) textures")
    }

    /// The race's NOS bottles with the game's far cue: a beam and a ring for every cell, the beam
    /// faded out near the eye and whole far off, the bottles hidden until the race is shown.
    @MainActor
    func testTheNOSBottlesAndTheirFarCueBuildOnVisionOS() throws {
        let manifest = try SceneManifest.load(scene.appendingPathComponent("scene.json"))
        let cell = try XCTUnwrap(manifest.race?.cell)
        let glow = try XCTUnwrap(cell.glow, "scene.json carries the bottles' far cue")
        let core = try DriveCore(bundleURL: Bundle.main.url(forResource: "DriveCore", withExtension: "js")!,
                                 sliceURL: Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json")!)
        let info = try core.startRace(rivals: 1, seed: 1)
        XCTAssertEqual(glow.rings.map(\.id), info.cells.map(\.id), "a ring for each of the race's cells")
        let model = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(cell.file)), name: "nos-bottles")
        var bottles: [String: Entity] = [:]
        for type in cell.types { bottles[type] = model.findEntity(named: type) }
        let view = RaceBottles(look: cell, cells: info.cells, bottles: bottles, dir: scene, glowShown: true) { _ in }
        let beams = view.root.children.filter { $0.name.hasPrefix("nos-beam:") }, rings = view.root.children.filter { $0.name.hasPrefix("nos-ring:") }
        XCTAssertEqual(beams.count, info.cells.count, "a beam over every cell")
        XCTAssertEqual(rings.count, info.cells.count, "a ring under every cell")
        XCTAssertFalse(view.root.isEnabled, "nothing shown before the race is")
        let first = try XCTUnwrap(glow.rings.first), foot = SIMD3(first.position[0], first.position[1], first.position[2])
        XCTAssertEqual(core.frame.racePhase, .countdown)
        view.update(frame: core.frame, dt: 1.0 / 90.0, eye: foot + SIMD3(0, 1.2, 40))
        XCTAssertTrue(view.root.isEnabled, "shown through the count")
        XCTAssertTrue(beams[0].isEnabled, "the beam stands whole 40 m off")
        view.update(frame: core.frame, dt: 1.0 / 90.0, eye: foot + SIMD3(0, 1.2, 5))
        XCTAssertFalse(beams[0].isEnabled, "and is gone 5 m off")
        XCTAssertTrue(rings[0].isEnabled, "the ring stays")
    }

    @MainActor
    func testTheCabAndCityBuildOnVisionOS() throws {
        let manifest = try SceneManifest.load(scene.appendingPathComponent("scene.json"))
        let builder = FCMeshBuilder()
        let cab = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(manifest.cab.file)), name: "cab")
        XCTAssertNotNil(cab.findEntity(named: "steering_wheel"))
        let city = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(manifest.city.file)), name: "city")
        XCTAssertEqual(city.children.count, manifest.city.chunks)
        print("visionOS built \(builder.stats.meshes) meshes, \(builder.stats.triangles) triangles, \(builder.stats.textures) textures")
    }

    /// The people on the pavements in the app: the drive takes the bundle's record of them, the
    /// scene's figure file has every body shape they have, RealityKit makes a stored frame's mesh
    /// at both levels of detail and a palette row's material, and those in sight are drawn.
    @MainActor
    func testThePeoplesFiguresBuildOnVisionOS() throws {
        let record = try XCTUnwrap(Bundle.main.url(forResource: "embarcadero.people", withExtension: "json"))
        let manifest = try SceneManifest.load(scene.appendingPathComponent("scene.json"))
        let listed = try XCTUnwrap(manifest.people, "scene.json carries the people's figures")
        let file = try FigureFile(contentsOf: scene.appendingPathComponent(listed.file))
        let core = try DriveCore(bundleURL: Bundle.main.url(forResource: "DriveCore", withExtension: "js")!,
                                 sliceURL: Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json")!, traffic: true)
        // (everyone the record has: its own count, as export-people.mjs wrote it; the first run on an Apple silicon simulator,
        // Jan 2, found the 606 of an older record here)
        let text = try String(contentsOf: record, encoding: .utf8)
        let head = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
        let counted = try XCTUnwrap(head["count"] as? Int, "the record's count")
        XCTAssertEqual(try core.populate(people: text), counted)
        let info = try XCTUnwrap(core.figures())
        for shape in info.shapes {
            for lod in 0..<file.header.lods.count { XCTAssertNotNil(file.shape(named: shape, lod: lod), "\(shape) at level \(lod)") }
        }
        let builder = FigureBuilder(file: file, roughness: listed.material.roughness, metallic: listed.material.metallic)
        for lod in 0..<file.header.lods.count {
            let mesh = try XCTUnwrap(builder.makeMesh(lod: lod, shape: 0, frame: 0), "level \(lod)")
            XCTAssertGreaterThan(mesh.bounds.extents.y, 1.5, "a grown-up's height")
            XCTAssertLessThan(abs(mesh.bounds.min.y), 0.06, "standing on the ground")
        }
        XCTAssertNotNil(builder.material(row: 0, colours: info.palette[0]), "a palette row as a material")
        let figures = PeopleFigures(info: info, file: file, scene: listed) { _ in }
        let inSight = core.peoplePoses()
        XCTAssertGreaterThan(inSight.count, 20, "people stand round the Ferry Building at the start")
        // (everyone in sight is drawn from the first frame; the frames their clips move on to are made a few a drawn frame)
        figures.update(inSight, dt: 1.0 / 90)
        XCTAssertEqual(figures.shown, inSight.count)
        let first = figures.meshes
        for _ in 0..<90 { figures.update(inSight, dt: 1.0 / 90) }
        XCTAssertGreaterThan(figures.meshes, first, "a second on, their clips have moved to other frames")
        XCTAssertEqual(figures.shown, inSight.count)
        XCTAssertEqual(figures.root.children.filter(\.isEnabled).count, inSight.count)
        figures.update([], dt: 1.0 / 90)
        XCTAssertEqual(figures.shown, 0)
        print("visionOS drew \(inSight.count) people from \(figures.meshes) figure frames (\(figures.triangles) triangles) in \(figures.materials) sets of colours")
    }
}
