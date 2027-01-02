import XCTest
import simd
@testable import FogCityDriveKit

/// The web game's ghost race (waterfront/ghost) in the kit: the game's own code under Apple's
/// JavaScript engine records the player's run, keeps it as the game keeps it, and shows it in the
/// next race where Node showed it (visionos/tools/export-reference.mjs, reference-ghost.json): the
/// car a tick ahead of the race's clock, its tag and the line under the race's status. The app
/// draws the car between two ticks, and its model, tag and line are the game's.
final class GhostTests: XCTestCase {
    struct Reference: Decodable {
        struct Race: Decodable { var rivals: Int; var seed: Int; var every: Int; var textEvery: Int }
        struct Event: Decodable { var tick: Int; var type: String }
        struct Words: Decodable { var tick: Int; var ghost: RaceText.Ghost? }
        var columns: [String]
        var race: Race
        var kept: [String: String]
        var ticks: Int
        /// [tick, the car's x, z, then the frame's ghost columns]
        var ghost: [[Double]]
        var texts: [Words]
        var events: [Event]
        var keptAfter: [String: String]
    }

    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90
    static let course = "opening-ferry-marina-v3"

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-ghost.json")))
    }

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    static func close(_ a: Double, _ b: Double) -> Bool { abs(a - b) <= 1e-9 * max(1, abs(b)) }

    /// The kept run of the opening course: its time in ms (ghost/run.mjs: `runs[courseId] = { ms, data }`).
    static func keptMs(_ text: String?) -> Double? {
        guard let text, let shelf = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
              let runs = shelf["runs"] as? [String: Any], let run = runs[course] as? [String: Any] else { return nil }
        return (run["ms"] as? NSNumber)?.doubleValue
    }

    func testTheGhostColumnsAreTheFramesInTheCoresOrder() throws {
        let ref = try reference()
        // (by name: columns added after the ghost's follow them)
        let names = FrameField.names, at = try XCTUnwrap(names.firstIndex(of: "ghostOn"))
        XCTAssertEqual(Array(names[at..<min(at + 7, names.count)]), Array(ref.columns.dropFirst(2)), "the frame's ghost columns, together, in the core's order")
        XCTAssertNil(DriveFrame.zero.ghost, "no ghost in a frame without one")
        let core = try makeCore()
        XCTAssertNil(core.frame.ghost, "none in a free drive")
    }

    /// The shelf's choice as the game reads it, and what the launcher's switch hands a race.
    func testTheShelfsChoiceIsReadAsTheGameReadsIt() throws {
        let key = GhostShelf.key
        XCTAssertEqual(GhostShelf.choice(in: [:]), "ahead", "the game's default")
        XCTAssertEqual(GhostShelf.choice(in: [key: "{\"choice\":\"off\",\"runs\":{}}"]), "off")
        XCTAssertEqual(GhostShelf.choice(in: [key: "{\"choice\":\"best\",\"runs\":{}}"]), "best")
        XCTAssertEqual(GhostShelf.choice(in: [key: "{\"choice\":\"off\"}"]), "ahead", "no runs: not the game's shelf")
        XCTAssertEqual(GhostShelf.choice(in: [key: "{\"choice\":\"nobody\",\"runs\":{}}"]), "ahead", "a choice the game does not know")
        XCTAssertEqual(GhostShelf.choice(in: [key: "{broken"]), "ahead")
        XCTAssertEqual(GhostShelf.choice(in: try reference().kept), "ahead", "the first race kept the default")
        let off = [key: "{\"choice\":\"off\",\"runs\":{}}"], leader = [key: "{\"choice\":\"leader\",\"runs\":{}}"]
        XCTAssertEqual(GhostShelf.choice(on: false, kept: [:]), "off")
        XCTAssertEqual(GhostShelf.choice(on: true, kept: off), "best", "on again after off: the player's best")
        XCTAssertNil(GhostShelf.choice(on: true, kept: leader), "on keeps the choice kept")
        XCTAssertNil(GhostShelf.choice(on: true, kept: [:]))
    }

    /// Between two ticks the car blends as ghost/codec.mjs blends between two samples: the heading the
    /// short way round; a jump is drawn where the later tick has it. And it stands as view.js stands it.
    func testTheCarIsDrawnBetweenTicksAndTurnedAsTheGameTurnsIt() throws {
        let a = GhostPose(x: 0, y: 1, z: 0, heading: 3.1, pitch: 0, lift: 0.155)
        let b = GhostPose(x: 1, y: 2, z: 0, heading: -3.1, pitch: 0.1, lift: 0.155)
        let mid = try XCTUnwrap(GhostPose.between(a, b, 0.5))
        XCTAssertEqual(mid.x, 0.5, accuracy: 1e-12)
        XCTAssertEqual(mid.y, 1.5, accuracy: 1e-12)
        XCTAssertEqual(mid.heading, 3.1 + (2 * Double.pi - 6.2) / 2, accuracy: 1e-12, "across the turn, not back round")
        XCTAssertEqual(mid.pitch, 0.05, accuracy: 1e-12)
        XCTAssertEqual(GhostPose.between(nil, b, 0.5), b, "a ghost that comes is drawn where it is")
        XCTAssertNil(GhostPose.between(a, nil, 0.5), "and one that goes is gone")
        let far = GhostPose(x: 9, y: 1, z: 0, heading: 0, pitch: 0)
        XCTAssertEqual(GhostPose.between(a, far, 0.25), far, "more than \(GhostPose.jumpM) m in a tick is a jump")
        XCTAssertEqual(GhostPose.between(a, b, 7), GhostPose.between(a, b, 1), "alpha is held to 0...1")

        // heading east (pi/2): the model's nose (-z) points +x; lifted, as the fleet's cars are drawn
        let east = GhostPose(x: 1, y: 2, z: 3, heading: Double.pi / 2, pitch: 0, lift: 0.155)
        let nose = east.matrix * SIMD4<Float>(0, 0, -1, 1)
        XCTAssertEqual(nose.x, 2, accuracy: 1e-5)
        XCTAssertEqual(nose.y, 2.155, accuracy: 1e-5)
        XCTAssertEqual(nose.z, 3, accuracy: 1e-5)
        // nose up on a climb (rotation.set(pitch, -heading, 0, 'YXZ'): pitched about its own x)
        let climb = GhostPose(x: 0, y: 0, z: 0, heading: 0, pitch: 0.2, lift: 0)
        let up = climb.matrix * SIMD4<Float>(0, 0, -1, 1)
        XCTAssertEqual(up.y, Float(sin(0.2)), accuracy: 1e-5, "the nose rises")
        XCTAssertEqual(up.z, -Float(cos(0.2)), accuracy: 1e-5)
    }

    /// The ghost as the scene has it: the game's sedan in one see-through pale material, the game's
    /// distances, its tag's canvas and the line's colours (export-scene.mjs, from ghost/view.js and index.js).
    func testTheSceneHasTheGamesGhost() throws {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene") }
        let view = try XCTUnwrap(try SceneManifest.load(url).race?.ghost, "the scene carries the ghost")
        XCTAssertEqual(view.file, "ghost-car.fcm")
        XCTAssertTrue(view.source.hasSuffix("sedan.glb"), view.source)
        XCTAssertEqual(view.hide, 420)
        XCTAssertEqual(view.near, 13)
        XCTAssertTrue(view.shows(distance: 419.9))
        XCTAssertFalse(view.shows(distance: 420))
        XCTAssertFalse(view.shows(distance: 13), "no ghost inside the player's own car or level with it")
        XCTAssertTrue(view.shows(distance: 13.1))
        XCTAssertFalse(view.tagShows(distance: 14), "no tag up close")
        XCTAssertTrue(view.tagShows(distance: 14.1))
        XCTAssertTrue(view.tagShows(distance: 159.9))
        XCTAssertFalse(view.tagShows(distance: 160))
        XCTAssertEqual(view.tag.canvas, [384, 64])
        XCTAssertEqual(view.tag.width / view.tag.height, Double(view.tag.canvas[0]) / Double(view.tag.canvas[1]), accuracy: 1e-9, "the sprite is the canvas's shape")
        XCTAssertEqual(view.tag.lift, 2.05)
        XCTAssertEqual(view.line.colour(tone: nil), "#9fe8ff")
        XCTAssertEqual(view.line.colour(tone: "ahead"), "#9ff0b4")
        XCTAssertEqual(view.line.colour(tone: "behind"), "#ffb3a1")
        let path = Paths.scene.appendingPathComponent(view.file)
        guard FileManager.default.fileExists(atPath: path.path) else { throw XCTSkip("the scene's files are not exported") }
        let file = try FCMeshFile(contentsOf: path)
        XCTAssertEqual(file.header.nodes.map(\.name), ["ghost"])
        XCTAssertEqual(file.triangleCount, view.triangles)
        XCTAssertGreaterThan(view.triangles, 1000, "the whole sedan")
        XCTAssertEqual(file.header.materials.count, 1, "one material for the whole car")
        let look = try XCTUnwrap(file.header.materials.first)
        XCTAssertEqual(look.alpha, "blend")
        XCTAssertEqual(look.base.count, 4)
        XCTAssertEqual(look.base[3], 0.42, accuracy: 1e-6, "GHOST_VIEW.opacity")
        XCTAssertEqual(look.roughness ?? 0, 0.5, accuracy: 1e-6)
        XCTAssertEqual(look.metallic ?? -1, 0, accuracy: 1e-6)
        XCTAssertNil(look.baseTex, "no picture: one pale colour")
        XCTAssertGreaterThan(look.emissive?.max() ?? 0, 0, "its glow")
    }

    /// The race against the ghost of a slower run, under JavaScriptCore, against Node: the ghost's car
    /// every tenth tick (until the player is over the line its columns depend on the race's clock and
    /// the kept run only, so they must be the same however the player's car went), its words while the
    /// player's car is the same car, the faster run kept in its place at the line.
    func testTheGhostRaceReplaysInJavaScriptCore() throws {
        let ref = try reference()
        let firstMs = try XCTUnwrap(Self.keptMs(ref.kept[GhostShelf.key]), "the first race kept its run")
        // (the drive made with what the device kept, as the app makes it and the export does)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, kept: ref.kept)
        // (the start's events are taken with the first tick's, as the export takes them)
        try core.startRace(rivals: ref.race.rivals, seed: ref.race.seed, kept: ref.kept)
        let columns = ref.columns.dropFirst(2).map { name in FrameField.allCases.first { "\($0)" == name }! }
        var frame = core.frame
        var row = 0, text = 0
        var carDiverged: Int?
        var events: [String] = []
        var stored: String?
        var shown = 0, worstGhost = 0.0
        // (once the player is over the line the ghost leaves the street: when depends on the player's car)
        let nodeFinish = ref.events.first { $0.type == "finish" }?.tick ?? Int.max
        var lines = Set<String>()
        var labels = Set<String>()
        // (as the export samples: the frame before the first tick, then after each)
        func sample(_ tick: Int) {
            if row < ref.ghost.count, Int(ref.ghost[row][0]) == tick {
                let want = ref.ghost[row]
                if carDiverged == nil, !(Self.close(frame[.x], want[1]) && Self.close(frame[.z], want[2])) { carDiverged = tick }
                if carDiverged == nil || (tick < nodeFinish && !frame.finished) {
                    for (i, field) in columns.enumerated() {
                        let have = frame[field], need = want[3 + i]
                        worstGhost = max(worstGhost, abs(have - need) / max(1, abs(need)))
                    }
                }
                if frame.ghost != nil { shown += 1 }
                row += 1
            }
            if text < ref.texts.count, ref.texts[text].tick == tick {
                let words = core.raceText()?.ghost
                if let label = words?.label, !label.isEmpty { labels.insert(label) }
                if let line = words?.line { lines.insert(line) }
                if carDiverged == nil { XCTAssertEqual(words, ref.texts[text].ghost, "the ghost's words at tick \(tick)") }
                text += 1
            }
        }
        sample(-1)
        for tick in 0..<ref.ticks {
            frame = core.step(frame.finished ? .assist(cruise: 0, gas: 0, brake: 1, lane: 0) : .driver(boost: true))
            for e in core.takeEvents() {
                events.append("\(tick):\(e.type)")
                if e.type == "store", e.key == GhostShelf.key { stored = e.text }
            }
            sample(tick)
        }
        print("JSC ghost replay: \(ref.ticks) ticks; the car's first divergence at tick \(carDiverged.map { String($0) } ?? "none"); ghost shown in \(shown) of \(row) samples; worst ghost column error \(worstGhost)")
        XCTAssertEqual(row, ref.ghost.count, "every sample taken")
        XCTAssertLessThan(worstGhost, 1e-9, "the ghost's car is where Node had it, every sample")
        XCTAssertGreaterThan(shown, 500, "the ghost is raced from Go to its line")
        let best = "Your best · " + formatMs(firstMs)
        XCTAssertEqual(labels, [best], "its tag: the run's time as profile/watch.mjs formats it")
        XCTAssertTrue(lines.contains("Ghost: Your best " + formatMs(firstMs)), "the count names the ghost: \(lines)")
        XCTAssertTrue(lines.contains { $0.hasPrefix("Ghost −") }, "the player ahead of the slower ghost: \(lines)")
        // the faster run takes the slower one's place on the shelf, at the line
        let after = try XCTUnwrap(stored, "the faster run is kept")
        let afterMs = try XCTUnwrap(Self.keptMs(after))
        XCTAssertLessThan(afterMs, firstMs)
        XCTAssertEqual(GhostShelf.choice(in: [GhostShelf.key: after]), "ahead", "the choice is kept with it")
        if carDiverged == nil {
            XCTAssertEqual(events, ref.events.map { "\($0.tick):\($0.type)" })
            XCTAssertEqual(after, ref.keptAfter[GhostShelf.key], "kept as Node kept it, byte for byte")
        } else {
            XCTAssertLessThan(abs(afterMs - (Self.keptMs(ref.keptAfter[GhostShelf.key]) ?? 0)), 5000, "a last-bit divergence stays the same race")
        }
    }

    /// profile/watch.mjs formatTime for times under an hour: "2:18.55".
    func formatMs(_ ms: Double) -> String {
        let hundredths = Int((ms / 10).rounded())
        let minutes = hundredths / 6000, seconds = (hundredths / 100) % 60, rest = hundredths % 100
        return "\(minutes):" + String(format: "%02d.%02d", seconds, rest)
    }

    /// The app's loop races the ghost when the device kept a run: drawn between ticks, moving smoothly
    /// at the display's rate, its tag and line in the HUD; and "No ghost" races none and keeps that choice.
    func testTheLoopShowsTheGhostAndTheChoiceOffHidesIt() throws {
        let ref = try reference()
        let slice = try SliceData.load(Paths.slice)
        let loop = DriveLoop(core: try makeCore(), slice: slice, eye: Self.eye, plan: .race(rivals: ref.race.rivals, seed: ref.race.seed), kept: ref.kept)
        loop.autodrive = true
        var previous: GhostPose?
        var seen = 0, worstStep = 0.0
        var label: String?, line: String?
        for _ in 0..<Int(40.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: DriveLoop.Inputs())
            if let g = out.ghost {
                seen += 1
                if let p = previous { worstStep = max(worstStep, hypot(g.x - p.x, g.z - p.z)) }
                XCTAssertEqual(g.lift, 0.155, accuracy: 0.14, "lifted as the fleet's cars are drawn")
            }
            previous = out.ghost
            if let race = out.hud?.race {
                if let l = race.ghostLabel { label = l }
                if let l = race.ghostLine { line = l }
            }
        }
        XCTAssertGreaterThan(seen, 2000, "the ghost races from Go")
        XCTAssertLessThan(worstStep, 0.8, "drawn between ticks: no step of more than a display frame at racing speed")
        let words = ref.texts.compactMap(\.ghost).first
        XCTAssertEqual(label, words?.label)
        XCTAssertNotNil(line)

        // "No ghost": none raced, the choice kept with the runs
        let none = DriveLoop(core: try makeCore(), slice: slice, eye: Self.eye, plan: .race(rivals: ref.race.rivals, seed: ref.race.seed), kept: ref.kept,
                             ghost: GhostShelf.choice(on: false, kept: ref.kept))
        none.autodrive = true
        for _ in 0..<Int(20.0 / Self.display) {
            let out = none.update(dt: Self.display, inputs: DriveLoop.Inputs())
            XCTAssertNil(out.ghost)
            XCTAssertNil(out.hud?.race?.ghostLine)
        }
        XCTAssertEqual(GhostShelf.choice(in: none.kept), "off")
        XCTAssertEqual(Self.keptMs(none.kept[GhostShelf.key]), Self.keptMs(ref.kept[GhostShelf.key]), "the run is still kept")
    }
}
