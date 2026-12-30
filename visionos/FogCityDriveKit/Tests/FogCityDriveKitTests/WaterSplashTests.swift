import XCTest
import JavaScriptCore
@testable import FogCityDriveKit

/// The cab driven off the promenade into the bay, as the web game has it (waterfront/water-crash.mjs
/// run by the drive core as main.js step runs it; the splash its water-crash-view.js draws). The
/// numbers are Node's: the drive's through the same bundle and bridge calls (visionos/tests/
/// water.spec-node.mjs holds the core's crash equal to the game's whole-city one), the splash's the
/// game's own view drawn in Node (Fixtures/reference-splash.json, export-reference.mjs).
final class WaterSplashTests: XCTestCase {
    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    struct Reference: Decodable {
        struct Hit: Decodable { var x: Double; var y: Double; var z: Double }
        struct Part: Decodable { var position: [Double]; var scale: [Double]; var color: [Double]; var opacity: Double }
        struct Frame: Decodable { var age: Double; var visible: Bool; var root: [Double]?; var parts: [Part]? }
        var source: String
        var hit: Hit
        var names: [String]
        var frames: [Frame]
    }

    func testTheSplashIsTheGamesDrawMomentByMoment() throws {
        let reference = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-splash.json")))
        XCTAssertEqual(reference.source, "waterfront/water-crash-view.js")
        XCTAssertEqual(reference.names, WaterSplash.names)
        XCTAssertGreaterThan(reference.frames.filter(\.visible).count, 15)
        XCTAssertGreaterThan(reference.frames.filter { !$0.visible }.count, 1, "and gone before the crash is over")
        let close = { (got: SIMD3<Double>, want: [Double], what: String) in
            XCTAssertEqual(want.count, 3, what)
            for k in 0..<3 { XCTAssertEqual(got[k], want[k], accuracy: 1e-8, what) }
        }
        for frame in reference.frames {
            let parts = WaterSplash.parts(age: frame.age)
            XCTAssertEqual(parts != nil, frame.visible, "at \(frame.age) s")
            guard let parts, let want = frame.parts, let root = frame.root else { continue }
            close(WaterSplash.origin(x: reference.hit.x, y: reference.hit.y, z: reference.hit.z), root, "the splash's place at \(frame.age) s")
            XCTAssertEqual(parts.count, want.count)
            for (i, (got, game)) in zip(parts, want).enumerated() {
                let what = "\(WaterSplash.names[i]) at \(frame.age) s"
                close(got.position, game.position, what + ": where")
                close(got.scale, game.scale, what + ": its size")
                close(got.color, game.color, what + ": its colour")
                XCTAssertEqual(got.opacity, game.opacity, accuracy: 1e-8, what + ": how faded")
                XCTAssertEqual(got.ring, WaterSplash.names[i] == "ring")
            }
        }
        // the lobes cool from the game's orange to its smoke, and are smoke once 1/0.87 s has gone by
        let late = try XCTUnwrap(WaterSplash.parts(age: 1.5))
        for k in 0..<3 { XCTAssertEqual(late[2].color[k], WaterSplash.smokeColor[k], accuracy: 1e-12) }
        XCTAssertNil(WaterSplash.parts(age: WaterSplash.shownFor))
    }

    func testTheSceneHasTheGamesShapesForIt() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let shapes = try XCTUnwrap(manifest.waterSplash)
        XCTAssertEqual(shapes.source, "waterfront/water-crash-view.js")
        XCTAssertEqual(shapes.file, "water-splash.fcm")
        XCTAssertNotNil(manifest.files[shapes.file])
        // (three's IcosahedronGeometry(1, 2): 20 faces of 9; TorusGeometry(1, .029, 8, 64): 8 x 64 quads)
        XCTAssertEqual(shapes.triangles, [shapes.sphere: 180, shapes.ring: 1024])
        // and the game's splash sound: the sound bank's recording the core names, and its voices' synthesised one as rendered
        XCTAssertEqual(manifest.audio.contact?["splash"], "audio/contact/splash.wav")
        XCTAssertEqual(manifest.audio.contact?["water-splash"], "audio/contact/water-splash.wav")
    }

    /// A cab put down at route metre 700, 6 m right of the line, turned to the bay at 10 m/s, its
    /// throttle at 0.6: over the kerb, off the promenade and into the water at tick 86; the burst
    /// (1.05 s, 63 calls in which the game counts no tick), put back ashore turned inland, three
    /// flashes, and on. Node's calls, events and frames.
    func testADriveIntoTheBayBurstsHoldsStillAndPutsTheCabAshore() throws {
        let core = try makeCore()
        let place: JSValue = try XCTUnwrap(core.context.evaluateScript("(function (b, s) { var c = b.core, p = c.route.at(s, 6), q = c.route.at(s + 1, 6); var h = Math.atan2(q.x - p.x, -(q.z - p.z)) + Math.PI / 2; c.placeCar({ x: p.x, y: c.ground(p.x, p.z), z: p.z, heading: h, speed: 10 }); return [p.x, p.z, h]; })"))
        let at = try XCTUnwrap(place.call(withArguments: [core.bridge as Any, 700])?.toArray() as? [NSNumber])
        XCTAssertEqual(at[0].doubleValue, -300.3904122258762, accuracy: 1e-9)
        XCTAssertEqual(at[1].doubleValue, -375.46927225380614, accuracy: 1e-9)
        _ = core.takeEvents()
        var water: [(call: Int, event: DriveEvent)] = [], splash: [(call: Int, event: DriveEvent)] = [], recovered: [(call: Int, event: DriveEvent)] = []
        var changes: [[Int]] = [], last: [Int] = []
        var burstTicks = Set<Int>()
        var ageAshore = -1.0
        for call in 0..<240 {
            let frame = core.step(.raw(throttle: 0.6, steer: 0, handbrake: 0, kickdown: false))
            for event in core.takeEvents() {
                switch event.type {
                case "water": water.append((call, event))
                case "sound" where event.kind == "splash": splash.append((call, event))
                case "recover": recovered.append((call, event))
                default: break
                }
            }
            let now = [frame.waterPhase.rawValue, frame.cabHidden ? 1 : 0]
            if now != last { changes.append([call] + now); last = now }
            if frame.waterPhase == .burst { burstTicks.insert(frame.tick) }
            if call == 149 { ageAshore = frame.waterAge }
        }
        print("water: in at call \(water.first?.call ?? -1), ashore at \(recovered.first?.call ?? -1); phases \(changes)")
        XCTAssertEqual(water.count, 1)
        XCTAssertEqual(water.first?.call, 86)
        let hit = try XCTUnwrap(water.first?.event)
        XCTAssertEqual(hit.x ?? 0, -282.97376189801486, accuracy: 1e-6)
        XCTAssertEqual(hit.y, 0, "the bay's water is at 0")
        XCTAssertEqual(hit.z ?? 0, -388.19647911879196, accuracy: 1e-6)
        XCTAssertEqual(hit.heading ?? 0, 0.4089876654932491, accuracy: 1e-6)
        // the game's splash, heard where the cab met the water
        XCTAssertEqual(splash.map(\.call), [86])
        // (the sound bank's own splash since the bank came in: at the burst's level and the voice's gain for a kind with none of its own, 0.8)
        let splashGain: Double = 0.76 * 0.8, splashRate: Double = 1.06 - 0.12 * 0.76
        XCTAssertEqual(splash.first?.event.layers, [SoundLayer(clip: "splash", gain: splashGain, rate: splashRate, delay: 0)])
        XCTAssertEqual(splash.first?.event.x ?? 0, hit.x ?? 1, accuracy: 1e-12)
        // nothing moves in the burst: the game counts no tick
        XCTAssertEqual(burstTicks, [86])
        // put back ashore, 63 calls on, turned inland
        XCTAssertEqual(recovered.map(\.call), [149])
        let ashore = try XCTUnwrap(recovered.first?.event)
        XCTAssertEqual(ashore.water, true)
        XCTAssertEqual(ashore.x ?? 0, -287.82228488068233, accuracy: 1e-6)
        XCTAssertEqual(ashore.z ?? 0, -377.01002798867273, accuracy: 1e-6)
        XCTAssertEqual(ashore.heading ?? 0, 3.5505803190830423, accuracy: 1e-6)
        XCTAssertEqual(ageAshore, 1.05, accuracy: 1e-9)
        // hidden in the burst, then three flashes (0.34 s each, off for the last 44% of it), then driving
        XCTAssertEqual(changes, [[0, 0, 0], [86, 1, 1], [149, 2, 0], [161, 2, 1], [170, 2, 0], [181, 2, 1], [190, 2, 0], [202, 2, 1], [211, 0, 0]])
        XCTAssertEqual(core.frame.waterPhase, WaterPhase.none)
        XCTAssertEqual(core.frame.tick, 177)
    }

    func testTheFrameNamesTheCrashAsTheBundleDoes() throws {
        let core = try makeCore()
        let names = core.scriptFieldNames().frame
        let at = try XCTUnwrap(names.firstIndex(of: "water"))
        XCTAssertEqual(Array(names[at..<(at + 3)]), ["water", "cabHidden", "waterAge"])
        XCTAssertEqual(names, FrameField.names)
        XCTAssertEqual(DriveFrame.zero.waterPhase, WaterPhase.none)
        XCTAssertFalse(DriveFrame.zero.cabHidden, "a frame of zeros draws the cab")
    }
}
