import XCTest
import simd
@testable import FogCityDriveKit

/// The F line's two streetcars on the Fisherman's Wharf loop (since Dec 30): the game's own service
/// (waterfront/wharf-streetcar) run by the drive core, handed a tick at a time, mixed between ticks,
/// drawn only where index.js's view draws them, and their look in the scene. The numbers are Node's,
/// through the same bundle and the same bridge calls (visionos/.scratch/kit/wharf.mjs).
final class WharfStreetcarTests: XCTestCase {
    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    static func row(_ v: [Double]) -> WharfStreetcarPose {
        WharfStreetcarPose(x: v[0], y: v[1], z: v[2], heading: v[3], pitch: v[4], open: v[5], away: v[6] > 0.5, v: v[7])
    }

    func near(_ a: [WharfStreetcarPose], _ b: [WharfStreetcarPose], _ accuracy: Double, _ what: String) {
        XCTAssertEqual(a.count, b.count, what)
        for (i, (p, q)) in zip(a, b).enumerated() {
            XCTAssertEqual(p.x, q.x, accuracy: accuracy, "\(what) car \(i) x")
            XCTAssertEqual(p.y, q.y, accuracy: accuracy, "\(what) car \(i) y")
            XCTAssertEqual(p.z, q.z, accuracy: accuracy, "\(what) car \(i) z")
            XCTAssertEqual(p.heading, q.heading, accuracy: accuracy, "\(what) car \(i) heading")
            XCTAssertEqual(p.pitch, q.pitch, accuracy: accuracy, "\(what) car \(i) pitch")
            XCTAssertEqual(p.open, q.open, accuracy: accuracy, "\(what) car \(i) doors")
            XCTAssertEqual(p.away, q.away, "\(what) car \(i) away")
            XCTAssertEqual(p.v, q.v, accuracy: accuracy, "\(what) car \(i) speed")
        }
    }

    /// The loop's two cars as the game's service runs them while the cab cruises away from the Ferry
    /// Building: wharf-1 sets off west on Jefferson St, wharf-2 lays over at Jones & Beach with its
    /// doors open, then runs east on Beach St while wharf-1 stops at Jefferson & Taylor.
    func testTheWharfCarsRunAsTheBundleRunsThem() throws {
        let core = try makeCore()
        XCTAssertEqual(core.info.wharfStreetcars, 2)
        let info = try XCTUnwrap(core.wharfStreetcars())
        XCTAssertEqual(info.source, "waterfront/wharf-streetcar")
        XCTAssertEqual(info.cars, ["wharf-1", "wharf-2"])
        XCTAssertEqual(info.box, [-2110, -1475, -1620, -1265])
        XCTAssertEqual(info.wakeM, 700)
        XCTAssertEqual(info.hideM, 850)
        XCTAssertEqual(info.doors, StreetcarInfo.Doors(swing: 1.45, inset: 0.02))
        XCTAssertEqual(info.fields, ["x", "y", "z", "heading", "pitch", "open", "away", "v"])
        XCTAssertEqual(info.sign, "wharf")
        XCTAssertEqual(info.length, 1092.8567517633937, accuracy: 1e-9)
        XCTAssertEqual(info.stops.map(\.id), ["jefferson-taylor", "jones-beach", "beach-mason"])
        XCTAssertEqual(info.stops[1].name, "Jones St & Beach St")
        XCTAssertEqual(info.poles, 40)
        XCTAssertEqual(info.boxDistance(x: -1800, z: -1400), 0)
        XCTAssertEqual(info.boxDistance(x: -1620, z: -965), 300, accuracy: 1e-9)

        let start = [Self.row([-1669.209038790706, 3.7203954072422367, -1457.7560217376817, -1.720584537824386, -0.0008282619628190595, 0, 0, 0]),
                     Self.row([-2063.7686918100694, 4.343870376637586, -1283.0220126393897, 1.4202186881614745, 0.0029932936403994194, 0, 0, 0])]
        near(core.wharfStreetcarPoses(), start, 1e-9, "before the first tick")
        let want: [Int: [WharfStreetcarPose]] = [
            600: [Self.row([-1714.7963916408462, 3.6999501400802153, -1450.6400715081343, -1.726075942199316, -0.0030833865466308253, 0, 0, 7.2]),
                  Self.row([-2045.0307924631634, 4.2775520439171135, -1285.969355564825, 1.41348623463384, -0.005312838045360318, 1, 0, 0])],
            1800: [Self.row([-1857.0414909654792, 3.642436803392597, -1428.2280571151962, -1.7286864409541336, -0.0016179356825039343, 0, 0, 7.2]),
                   Self.row([-2045.0307924631634, 4.2775520439171135, -1285.969355564825, 1.41348623463384, -0.005312838045360318, 1, 0, 0])],
            3600: [Self.row([-1975.8585593309099, 3.530925410000408, -1409.4627443989382, -1.723518333004081, -0.00029676053248937423, 1, 0, 0]),
                   Self.row([-1985.1198062162664, 4.029637377015115, -1295.4724775212294, 1.4134862346338353, -0.002370962967783545, 0, 0, 7.2])],
        ]
        var opened = [0, 0]
        var firstOpen = [0, 0]
        for tick in 1...3600 {
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            let cars = core.wharfStreetcarPoses()
            XCTAssertEqual(cars.count, 2)
            for (i, car) in cars.enumerated() where car.open > 0 {
                opened[i] += 1
                if firstOpen[i] == 0 { firstOpen[i] = tick }
            }
            if let poses = want[tick] { near(cars, poses, 1e-6, "tick \(tick)") }
        }
        // (Node: doors open on 645 and 2,400 ticks; wharf-2's first open at tick 479, wharf-1's at 2,956)
        XCTAssertEqual(Double(opened[0]), 645, accuracy: 2)
        XCTAssertEqual(Double(opened[1]), 2400, accuracy: 2)
        XCTAssertEqual(Double(firstOpen[0]), 2956, accuracy: 2)
        XCTAssertEqual(Double(firstOpen[1]), 479, accuracy: 2)
    }

    /// Between two ticks a car is mixed along; one that went off the street or came back, or jumped
    /// (a new drive), is drawn as the later tick has it.
    func testWharfCarsBetweenTwoTicks() {
        let a = [Self.row([-1700, 3.7, -1450, -1.72, 0, 0, 0, 7.2]), Self.row([-2045, 4.3, -1286, 1.41, 0, 1, 0, 0])]
        let b = [Self.row([-1700.12, 3.71, -1449.98, -1.73, 0.001, 0, 0, 7.2]), Self.row([-2045, 4.3, -1286, 1.41, 0, 0.9, 1, 0])]
        let mid = WharfStreetcarPose.between(a, b, 0.5)
        XCTAssertEqual(mid[0].x, -1700.06, accuracy: 1e-9)
        XCTAssertEqual(mid[0].heading, -1.725, accuracy: 1e-9)
        XCTAssertEqual(mid[1], b[1], "a car that went off the street is drawn as the later tick has it")
        XCTAssertEqual(WharfStreetcarPose.between(a, b, 1), b)
        let jumped = [Self.row([-1669, 3.7, -1457, -1.72, 0, 0, 0, 0]), b[1]]
        XCTAssertEqual(WharfStreetcarPose.between(a, jumped, 0.5)[0], jumped[0], "a new drive's car is not drawn on its way back")
        XCTAssertEqual(WharfStreetcarPose.cars(packed: [1, 2, 3, 4, 5, 2, 1, 6, 9]), [WharfStreetcarPose(x: 1, y: 2, z: 3, heading: 4, pitch: 5, open: 1, away: true, v: 6)],
                       "the doors' opening clamped, an unfinished row left out")
    }

    /// index.js view(): nothing until the viewer first comes within 700 m of the loop's box; then the
    /// cars are drawn while within 850 m.
    func testTheWharfCarsAreDrawnWhereIndexJsViewDrawsThem() throws {
        let info = try XCTUnwrap(try makeCore().wharfStreetcars())
        var view = WharfStreetcarView()
        XCTAssertFalse(view.shown(info, x: 0, z: 0), "not from the Ferry Building")
        XCTAssertFalse(view.shown(info, x: -1620, z: -1265 + 800), "800 m off before the cars were ever built")
        XCTAssertFalse(view.built)
        XCTAssertTrue(view.shown(info, x: -1620, z: -1265 + 650), "650 m off: built and drawn")
        XCTAssertTrue(view.built)
        XCTAssertTrue(view.shown(info, x: -1620, z: -1265 + 800), "800 m off once built")
        XCTAssertFalse(view.shown(info, x: -1620, z: -1265 + 900), "hidden past 850 m")
        XCTAssertTrue(view.built, "built stays built")
    }

    /// The loop hands the display the Wharf cars as the core left them, mixed between its ticks.
    func testTheLoopDrawsTheWharfCarsBetweenItsTicks() throws {
        let core = try makeCore()
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: .cruise)
        XCTAssertEqual(loop.standing().wharfCars, core.wharfStreetcarPoses())
        let twin = try makeCore()
        var inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        inputs.assist.moving = true
        inputs.assist.pace = 1
        var clock = FixedStepClock()
        var before = twin.wharfStreetcarPoses(), after = before
        var moving = 0
        for frame in 0..<(12 * 90) {
            let (steps, alpha) = clock.advance(by: Self.display)
            for _ in 0..<steps {
                twin.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
                before = after
                after = twin.wharfStreetcarPoses()
            }
            let out = loop.update(dt: Self.display, inputs: inputs)
            XCTAssertEqual(out.ticks, steps, "frame \(frame)")
            near(out.wharfCars, WharfStreetcarPose.between(before, after, alpha), 1e-9, "frame \(frame)")
            if zip(before, after).contains(where: { hypot($0.x - $1.x, $0.z - $1.z) > 0.01 }) { moving += 1 }
        }
        XCTAssertGreaterThan(moving, 100, "wharf-1 sets off along Jefferson St within 12 s")
    }

    /// The scene's streetcar carries the Wharf cars' look: no cabin, the body's glass part at the
    /// loop's own opacity, and model.js's 'Fisherman’s Wharf' sign as an unlit picture.
    func testTheSceneCarriesTheWharfCarsLook() throws {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let scene = try XCTUnwrap(try SceneManifest.load(url).streetcars, "the scene has the streetcar")
        let wharf = try XCTUnwrap(scene.wharf, "the scene has the Wharf cars' look")
        XCTAssertEqual(wharf.source, "waterfront/wharf-streetcar/index.js")
        XCTAssertFalse(wharf.cabin)
        XCTAssertEqual(wharf.glassPart, 1)
        XCTAssertEqual(wharf.glassOpacity, 0.55, accuracy: 1e-9, "index.js's glass opacity")
        let info = try XCTUnwrap(try makeCore().wharfStreetcars())
        XCTAssertEqual(wharf.sign, info.sign)
        let name = try XCTUnwrap(scene.sign.nodes[wharf.sign], "a sign node for the Wharf")
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let body = try XCTUnwrap(file.header.nodes.first { $0.name == "body" })
        XCTAssertEqual(file.header.materials[body.parts[wharf.glassPart].material].alpha, "blend", "the glass part")
        let sign = try XCTUnwrap(file.header.nodes.first { $0.name == name })
        let material = file.header.materials[sign.parts[0].material]
        XCTAssertEqual(material.unlit, true)
        let picture = try XCTUnwrap(material.baseTex)
        XCTAssertGreaterThan(file.imageData(picture).count, 1000, "the game's sign canvas")
    }
}
