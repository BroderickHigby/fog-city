import XCTest
import JavaScriptCore
@testable import FogCityDriveKit

/// The grind of the cab sliding along a wall, a car, a streetcar or a post, as the web game's voice
/// synthesises it (voices.js synthScrape; drive-core.mjs GRIND names the loop rendered from it, its
/// gain, rate and place on the body, and the knocks inside it). The numbers are Node's: the same
/// bundle and bridge calls (visionos/tests/grind.spec-node.mjs feeds every scrape of such drives to
/// voices.js itself and holds the core's loop, level, rate and knocks to it).
final class GrindTests: XCTestCase {
    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    func testTheSceneHasTheGrindsLoopsInTheFramesOrder() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let grind = try XCTUnwrap(manifest.audio.grind)
        XCTAssertEqual(grind.source, "waterfront/contact-effects/voices.js")
        let materials = ["concrete", "panel", "steel", "post"]
        XCTAssertEqual(grind.clips, materials.flatMap { m in (0..<4).map { "grind-\(m)-\($0)" } })
        XCTAssertEqual(grind.knocks, (0..<4).map { "grind-knock-\($0)" })
        // (voices.js: a grind that ends falls at a time constant of .05 s and stops .35 s on; a change of material at .03)
        XCTAssertEqual([grind.fade, grind.stop, grind.swap], [0.05, 0.35, 0.03])
        for clip in grind.clips + grind.knocks {
            XCTAssertEqual(manifest.audio.contact?[clip], "audio/contact/\(clip).wav", clip)
            XCTAssertNotNil(manifest.files["audio/contact/\(clip).wav"], clip)
        }
        XCTAssertNil(grind.clip(0))
        XCTAssertEqual(grind.clip(1), "grind-concrete-0")
        XCTAssertEqual(grind.clip(6), "grind-panel-1")
        XCTAssertEqual(grind.clip(16), "grind-post-3")
        XCTAssertNil(grind.clip(17))
        XCTAssertNil(grind.clip(.nan))
    }

    func testTheFrameCarriesTheGrindAsTheBundleDoes() throws {
        let core = try makeCore()
        XCTAssertEqual(core.scriptFieldNames().frame, FrameField.names)
        let at = try XCTUnwrap(FrameField.names.firstIndex(of: "grindClip"))
        XCTAssertEqual(Array(FrameField.names[at..<at + 5]), ["grindClip", "grindGain", "grindRate", "grindAhead", "grindRight"])
        XCTAssertEqual(FrameField.names[at + 5], "ghostOn", "the ghost race's columns after it")
        XCTAssertNil(DriveFrame.zero.grindPlace(), "a frame of zeros grinds nothing")
    }

    /// A cab put down on the line at route metre 400, turned 0.35 rad to the right at 12 m/s, its
    /// throttle at 0.7 and steered 0.25 right: over the kerb, into the seawall at call 78 and along it,
    /// the loop following the speed, the panel knocked 30 times. Node's calls, events and frames (Jan
    /// 1, on the street heights of main 00232d1e; since Dec 30's game: turned half a radian, as before, the cab now meets the wall nose first and stops).
    func testACabGroundAlongTheSeawallPlaysTheGamesGrind() throws {
        let core = try makeCore()
        let place: JSValue = try XCTUnwrap(core.context.evaluateScript("(function (b, s, side) { var c = b.core, p = c.route.at(s, 0), q = c.route.at(s + 1, 0); var h = Math.atan2(q.x - p.x, -(q.z - p.z)) + side * 0.35; c.placeCar({ x: p.x, y: c.ground(p.x, p.z), z: p.z, heading: h, speed: 12 }); return [p.x, p.z, h]; })"))
        let at = try XCTUnwrap(place.call(withArguments: [core.bridge as Any, 400, 1])?.toArray() as? [NSNumber])
        XCTAssertEqual(at[0].doubleValue, -130.1451281149825, accuracy: 1e-9)
        XCTAssertEqual(at[1].doubleValue, -128.47306748082585, accuracy: 1e-9)
        _ = core.takeEvents()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let grind = try XCTUnwrap(manifest.audio.grind)
        var first = -1, ticks = 0, recovered = false
        var clips: [String: Int] = [:], knocks: [(call: Int, event: DriveEvent)] = [], frames: [Int: DriveFrame] = [:]
        for call in 0..<360 {
            let frame = core.step(.raw(throttle: 0.7, steer: 0.25, handbrake: 0, kickdown: false))
            for event in core.takeEvents() {
                if event.type == "recover" { recovered = true }
                if event.type == "sound", event.kind == "knock" { knocks.append((call, event)) }
            }
            if let clip = grind.clip(frame[.grindClip]) {
                ticks += 1
                if first < 0 { first = call }
                clips[clip, default: 0] += 1
                XCTAssertGreaterThan(frame[.grindGain], 0)
                XCTAssertLessThanOrEqual(frame[.grindGain], 1 + 1e-12, "never louder than the loop as rendered")
            } else {
                XCTAssertEqual([frame[.grindGain], frame[.grindRate]], [0, 1])
            }
            if [79, 120, 200].contains(call) { frames[call] = frame }
        }
        print("grind along the seawall: from call \(first), \(ticks) ticks, \(clips), \(knocks.count) knocks")
        XCTAssertFalse(recovered)
        XCTAssertEqual(first, 78)
        XCTAssertEqual(ticks, 282)
        XCTAssertEqual(clips, ["grind-concrete-0": 62, "grind-concrete-1": 62, "grind-concrete-2": 71, "grind-concrete-3": 87])
        XCTAssertEqual(knocks.count, 30)
        // the first knocks: one of the four renders in turn, at the voice's gain, where the body slides
        let want: [(call: Int, clip: String, gain: Double, x: Double, z: Double)] = [
            (91, "grind-knock-0", 0.292070609868592, -127.30279801645544, -154.02625369592832),
            (93, "grind-knock-1", 0.08140343826411456, -127.3848248476671, -154.22429191625278),
            (96, "grind-knock-2", 0.13224411106815406, -127.89154835668904, -154.5977297283027),
        ]
        for (got, w) in zip(knocks.prefix(3), want) {
            XCTAssertEqual(got.call, w.call)
            let layer = try XCTUnwrap(got.event.layers?.first)
            XCTAssertEqual(layer.clip, w.clip)
            XCTAssertEqual(layer.gain, w.gain, accuracy: 1e-9)
            XCTAssertEqual([layer.rate, layer.delay], [1, 0])
            XCTAssertEqual(got.event.x ?? 0, w.x, accuracy: 1e-6)
            XCTAssertEqual(got.event.z ?? 0, w.z, accuracy: 1e-6)
        }
        // the loop, its gain and rate, and where on the body it slides, at three moments
        let snaps: [Int: [Double]] = [
            79: [3, 0.4852439262638971, 0.8811695524583031, 2.2706918663264934, 0.7301579003616743],
            120: [1, 0.37065780121343145, 0.9493347834271615, 1.8163169228112852, 1.4354764786782495],
            200: [2, 0.48007505793540495, 1.1400552433970832, 0.0032543625592657555, 0.9574665861535693],
        ]
        let fields: [FrameField] = [.grindClip, .grindGain, .grindRate, .grindAhead, .grindRight]
        for (call, values) in snaps {
            let frame = try XCTUnwrap(frames[call])
            for (field, value) in zip(fields, values) { XCTAssertEqual(frame[field], value, accuracy: 1e-6, "\(field) at call \(call)") }
        }
        // heard from the cab's right front, where the seawall meets it (the chassis's frame: x right, z back)
        let side = try XCTUnwrap(frames[120]?.grindPlace(height: 0.5))
        XCTAssertEqual(side.x, 1.4354764786782495, accuracy: 1e-6)
        XCTAssertEqual(side.y, 0.5)
        XCTAssertEqual(side.z, -1.8163169228112852, accuracy: 1e-6)
    }
}
