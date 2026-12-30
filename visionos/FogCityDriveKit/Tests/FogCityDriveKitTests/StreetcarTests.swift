import XCTest
import simd
@testable import FogCityDriveKit

/// The F line's two streetcars in the median: the game's own service (waterfront/streetcar) run by
/// the drive core, handed a tick at a time, mixed between ticks, and placed as index.js draws them.
/// The numbers are Node's, through the same bundle and the same bridge calls (and three.js's
/// Matrix4 for the placing).
final class StreetcarTests: XCTestCase {
    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    static func row(_ v: [Double]) -> StreetcarPose {
        StreetcarPose(x: v[0], y: v[1], z: v[2], heading: v[3], pitch: v[4], open: v[5], leg: Int(v[6]))
    }

    func near(_ a: [StreetcarPose], _ b: [StreetcarPose], _ accuracy: Double, _ what: String) {
        XCTAssertEqual(a.count, b.count, what)
        for (i, (p, q)) in zip(a, b).enumerated() {
            XCTAssertEqual(p.x, q.x, accuracy: accuracy, "\(what) car \(i) x")
            XCTAssertEqual(p.y, q.y, accuracy: accuracy, "\(what) car \(i) y")
            XCTAssertEqual(p.z, q.z, accuracy: accuracy, "\(what) car \(i) z")
            XCTAssertEqual(p.heading, q.heading, accuracy: accuracy, "\(what) car \(i) heading")
            XCTAssertEqual(p.pitch, q.pitch, accuracy: accuracy, "\(what) car \(i) pitch")
            XCTAssertEqual(p.open, q.open, accuracy: accuracy, "\(what) car \(i) doors")
            XCTAssertEqual(p.leg, q.leg, "\(what) car \(i) leg")
        }
    }

    /// The line's two cars as the game's service runs them: both standing at their terminals with
    /// their doors open, pcc-1 at the Ferry Building bound for Washington St and pcc-2 at Washington
    /// bound back; away, past each other, and each at the other end with its leg turned about.
    func testTheStreetcarsRunAsTheBundleRunsThem() throws {
        let core = try makeCore()
        XCTAssertEqual(core.info.streetcars, 2)
        let info = try XCTUnwrap(core.streetcars())
        XCTAssertEqual(info.source, "waterfront/streetcar")
        XCTAssertEqual(info.cars, ["pcc-1", "pcc-2"])
        XCTAssertEqual(info.legs, [StreetcarInfo.Leg(id: "nb", destination: "Washington St"), StreetcarInfo.Leg(id: "sb", destination: "Ferry Building")])
        XCTAssertEqual(info.view.x, -45.15354294772736, accuracy: 1e-9)
        XCTAssertEqual(info.view.z, 9.741118646054359, accuracy: 1e-9)
        XCTAssertEqual(info.view.rangeM, 1052, "the block's half length and index.js's 900 m past it")
        XCTAssertEqual(info.view.cabinM, 70, "cabin/index.js CABIN_M")
        XCTAssertEqual(info.doors, StreetcarInfo.Doors(swing: 1.45, inset: 0.02))
        XCTAssertEqual(info.fields, ["x", "y", "z", "heading", "pitch", "open", "leg"])
        XCTAssertTrue(info.shown(x: 0, z: 0))
        XCTAssertFalse(info.shown(x: -45, z: 1100))

        let start = [Self.row([8.62736515399424, 3.6696322050995116, 79.4153888162841, -0.6380486914219984, -0.00945236724212637, 1, 0]),
                     Self.row([-125.87782980400124, 3.3757689110659106, -97.41098096867634, 2.514102410605818, 0.0036036647011245333, 1, 1])]
        near(core.streetcarPoses(), start, 1e-9, "before the first tick")
        let want: [Int: [StreetcarPose]] = [
            600: [Self.row([4.173746585247245, 3.634383871619173, 73.40928333892003, -0.6380486914219974, 0.000558795655502195, 0, 0]),
                  Self.row([-121.48787345624314, 3.3967393959596537, -91.35818784269809, 2.5141024106058154, 0.0019386387703573822, 0, 1])],
            1800: [Self.row([-97.67467470959625, 3.366134859478821, -64.04831517446718, -0.6705766913432794, 0.014749492131915589, 0, 0]),
                   Self.row([-21.634646990713183, 3.5339396574721493, 43.8715420812913, 2.4371436736122867, 0.0011408709474630806, 0, 1])],
            2600: [Self.row([-125.8779095275413, 3.375768522491671, -97.41109089006437, 2.5141024106058167, 0.0036036155590739426, 1, 1]),
                   Self.row([8.627435666663667, 3.6696328022865967, 79.41548390896514, -0.6380486914219985, -0.009452020896100047, 0.6979166666666663, 0])],
        ]
        var opened = [0, 0]
        var turned: [[Int]] = [[], []]
        var leg = [0, 1]
        for tick in 1...2600 {
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            let cars = core.streetcarPoses()
            XCTAssertEqual(cars.count, 2)
            for (i, car) in cars.enumerated() {
                if car.open > 0 { opened[i] += 1 }
                if car.leg != leg[i] { turned[i].append(tick); leg[i] = car.leg }
            }
            if let poses = want[tick] { near(cars, poses, 1e-6, "tick \(tick)") }
        }
        // (Node: doors open on 503 and 463 ticks; pcc-1 turns about at tick 2493, pcc-2 at 2533)
        XCTAssertEqual(Double(opened[0]), 503, accuracy: 2)
        XCTAssertEqual(Double(opened[1]), 463, accuracy: 2)
        XCTAssertEqual(turned[0].count, 1)
        XCTAssertEqual(turned[1].count, 1)
        XCTAssertEqual(Double(turned[0].first ?? 0), 2493, accuracy: 2)
        XCTAssertEqual(Double(turned[1].first ?? 0), 2533, accuracy: 2)
        print("streetcars over 2,600 ticks: doors open \(opened) ticks, legs turned at \(turned)")
    }

    /// A packed list reads as the cars, and between two ticks a car is mixed along its way; one that
    /// turned about at a terminal or was put somewhere new is drawn where the later tick has it.
    func testStreetcarsBetweenTwoTicks() {
        XCTAssertEqual(StreetcarPose.cars(packed: [1, 2, 3, 0.5, 0.01, 0.25, 1, 9, 9]),
                       [StreetcarPose(x: 1, y: 2, z: 3, heading: 0.5, pitch: 0.01, open: 0.25, leg: 1)], "an unfinished row left out")
        XCTAssertEqual(StreetcarPose.cars(packed: [.nan, 2, 3, 0.5, 0, 3, -1]),
                       [StreetcarPose(x: 0, y: 2, z: 3, heading: 0.5, pitch: 0, open: 1, leg: 0)], "doors kept to 0...1")
        XCTAssertEqual(StreetcarPose.cars(packed: []), [])

        let a = [StreetcarPose(x: 0, y: 3, z: 0, heading: 3.1, pitch: 0, open: 0, leg: 0),
                 StreetcarPose(x: 0, y: 3, z: 0, heading: 0, pitch: 0, open: 1, leg: 0),
                 StreetcarPose(x: 0, y: 3, z: 0, heading: 0, pitch: 0, open: 0, leg: 1)]
        let b = [StreetcarPose(x: 0.2, y: 3.02, z: -0.1, heading: -3.1, pitch: 0.02, open: 0.5, leg: 0),
                 StreetcarPose(x: 0, y: 3, z: 0, heading: 3.0, pitch: 0, open: 1, leg: 1),
                 StreetcarPose(x: 20, y: 3, z: 0, heading: 0, pitch: 0, open: 0, leg: 1)]
        let half = StreetcarPose.between(a, b, 0.5)
        XCTAssertEqual(half[0].x, 0.1, accuracy: 1e-12)
        XCTAssertEqual(half[0].y, 3.01, accuracy: 1e-12)
        XCTAssertEqual(half[0].z, -0.05, accuracy: 1e-12)
        XCTAssertEqual(half[0].pitch, 0.01, accuracy: 1e-12)
        XCTAssertEqual(half[0].open, 0.25, accuracy: 1e-12)
        // (turning the short way round, through south)
        XCTAssertEqual(remainder(half[0].heading - Double.pi, 2 * Double.pi), 0, accuracy: 1e-12)
        XCTAssertEqual(half[1], b[1], "a new leg: the car turned about at its terminal")
        XCTAssertEqual(half[2], b[2], "a jump of 20 m: the car was put there")
        XCTAssertEqual(StreetcarPose.between(a, b, 1), b)
        XCTAssertEqual(StreetcarPose.between(a, Array(b.prefix(2)), 0.5), Array(b.prefix(2)))
        XCTAssertEqual(StreetcarPose.between(a, b, 0), a.enumerated().map { $0.offset == 0 ? a[0] : b[$0.offset] })
    }

    /// The car, its door leaves and its signs where index.js puts them: the car composed from its
    /// pose (Euler YXZ of pitch and -heading), each leaf turned about its own jamb on the platform
    /// side only, the signs at both ends facing out. Points from three.js's own matrices.
    func testACarItsDoorsAndItsSignsArePlacedAsIndexJsPlacesThem() {
        func close(_ m: simd_float4x4, _ p: SIMD3<Float>, _ want: SIMD3<Double>, _ what: String) {
            let got = m.transformPoint(p)
            XCTAssertEqual(Double(got.x), want.x, accuracy: 2e-4, what)
            XCTAssertEqual(Double(got.y), want.y, accuracy: 2e-4, what)
            XCTAssertEqual(Double(got.z), want.z, accuracy: 2e-4, what)
        }
        let car = StreetcarPose(x: 8.62736515399424, y: 3.6696322050995116, z: 79.4153888162841, heading: -0.6380486914219984,
                                pitch: -0.00945236724212637, open: 1, leg: 0)
        close(car.matrix, SIMD3(0, 0, 7), SIMD3(12.7965830765566, 3.73579779049865, 85.0379544254605), "the car's far end")
        close(car.matrix, SIMD3(1, 2, 0), SIMD3(9.41936465307985, 5.66954285851827, 78.8045744649544), "up and to its side")
        XCTAssertTrue(car.within(70, x: 8, z: 80))
        XCTAssertFalse(car.within(70, x: 8, z: 160))

        let doors = StreetcarInfo.Doors(swing: 1.45, inset: 0.02)
        let p = SIMD3<Float>(0.3, 1, 0.5)
        func leaf(_ z0: Double, _ z1: Double, _ side: Double, _ open: Double, _ n: Int) -> simd_float4x4 {
            StreetcarPose.doorLeaf(z0: z0, z1: z1, side: side, leaf: n, open: open, halfWidth: 1.37, doors: doors)
        }
        close(leaf(-5.70507, -4.41336, 1, 0, 0), p, SIMD3(1.65, 1, -5.20507), "a shut leaf on the platform side")
        close(leaf(-5.70507, -4.41336, 1, 0, 1), p, SIMD3(1.05, 1, -4.91336), "its other leaf, turned about")
        close(leaf(-5.70507, -4.41336, 1, 0.5, 0), p, SIMD3(1.24298210525817, 1, -5.13187965621791), "half open")
        close(leaf(-5.70507, -4.41336, 1, 0.5, 1), p, SIMD3(0.793882452078476, 1, -4.58866907818408), "half open, the other leaf")
        close(leaf(-5.70507, -4.41336, 1, 1, 0), p, SIMD3(0.889794335291416, 1, -5.34700471800504), "open")
        close(leaf(-5.70507, -4.41336, 1, 1, 1), p, SIMD3(0.817492673670996, 1, -4.17579748737241), "open, the other leaf")
        for open in [0.0, 0.5, 1] {
            close(leaf(4.41336, 5.70507, -1, open, 0), p, SIMD3(-1.05, 1, 4.91336), "the off side stays shut (\(open))")
            close(leaf(4.41336, 5.70507, -1, open, 1), p, SIMD3(-1.65, 1, 5.20507), "the off side stays shut (\(open))")
        }

        close(StreetcarPose.sign(end: -1, y: 2.4, z: 7.38645), SIMD3(0.5, 0.1, 0), SIMD3(-0.5, 2.5, -7.38645), "the sign ahead, turned to face out")
        close(StreetcarPose.sign(end: -1, y: 2.4, z: 7.38645), SIMD3(0, 0, 1), SIMD3(0, 2.4, -8.38645), "facing forward")
        close(StreetcarPose.sign(end: 1, y: 2.4, z: 7.38645), SIMD3(0.5, 0.1, 0), SIMD3(0.5, 2.5, 7.38645), "the sign behind")
        close(StreetcarPose.sign(end: 1, y: 2.4, z: 7.38645), SIMD3(0, 0, 1), SIMD3(0, 2.4, 8.38645), "facing back")
    }

    /// Paced by a display, a frame draws the streetcars between its last two ticks, as it does the
    /// traffic; standing, the loop has them where the last tick left them.
    func testTheLoopDrawsTheStreetcarsBetweenItsTicks() throws {
        let core = try makeCore()
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: .cruise)
        XCTAssertEqual(loop.standing().streetcars, core.streetcarPoses())
        let twin = try makeCore()
        var inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        inputs.assist.moving = true
        inputs.assist.pace = 1
        var clock = FixedStepClock()
        var before = twin.streetcarPoses(), after = before
        var moving = 0
        for frame in 0..<(12 * 90) {
            let (steps, alpha) = clock.advance(by: Self.display)
            for _ in 0..<steps {
                twin.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
                before = after
                after = twin.streetcarPoses()
            }
            let out = loop.update(dt: Self.display, inputs: inputs)
            XCTAssertEqual(out.ticks, steps, "frame \(frame)")
            near(out.streetcars, StreetcarPose.between(before, after, alpha), 1e-9, "frame \(frame)")
            if zip(before, after).contains(where: { hypot($0.x - $1.x, $0.z - $1.z) > 0.01 }) { moving += 1 }
        }
        XCTAssertGreaterThan(moving, 100, "the cars leave their terminals within 12 s")
    }

    /// What a tick costs while the two cars pass each other mid-block (ticks 980 to 1,260 of the
    /// assisted drive): each car's own look ahead (service.mjs obstruction) sweeps its front along
    /// 60 m and more of rail against the other car on the next track, the game's code as it stands.
    /// Node without a JIT: 4 to 6.5 ms a tick for about 200 ticks, against 0.7 ms otherwise. The
    /// workflow's JIT-off step prints this; the headset's own number is a "Needs Apple hardware" item.
    func testATickAsTheStreetcarsPassTiming() throws {
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        let core = try makeCore()
        for _ in 0..<980 { core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0)) }
        _ = core.takeEvents()
        var times: [Double] = []
        var closest = Double.infinity
        for _ in 0..<280 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            let cars = core.streetcarPoses()
            _ = core.takeEvents()
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
            if cars.count == 2 { closest = min(closest, hypot(cars[0].x - cars[1].x, cars[0].z - cars[1].z)) }
        }
        let sorted = times.sorted()
        let median = sorted[sorted.count / 2], p99 = sorted[sorted.count * 99 / 100]
        print("JSC tick as the streetcars pass (JIT \(jit)): median \(String(format: "%.3f", median)) ms, p99 \(String(format: "%.3f", p99)) ms, worst \(String(format: "%.3f", sorted.last ?? 0)) ms; the cars \(String(format: "%.1f", closest)) m apart at the closest")
        XCTAssertLessThan(closest, 6, "the cars pass each other in this stretch")
        XCTAssertLessThan(median, 1000.0 / 60.0, "a tick as the streetcars pass must at least fit a 60 Hz tick on this Mac")
    }

    /// The F line's riders inside the cars as the game's cabin places them (cabin/aboard.mjs, run
    /// by the core after the riders): those riding through from the start seated on the car's
    /// places, then at a terminal everyone aboard getting up and queueing for the door, each in the
    /// body the cabin picks for their id. Node's numbers, through the same bundle and bridge calls.
    func testTheRidersInsideAreSeatedAsTheGamesCabinSeatsThem() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        XCTAssertEqual(core.streetcarRiders(), [], "no one on the pavements, no one in the cars")
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        let info = try XCTUnwrap(core.streetcars()?.riders)
        XCTAssertEqual(info.source, "waterfront/streetcar/cabin")
        XCTAssertEqual(info.row, ["car", "pose", "body", "x", "y", "z", "yaw"])
        XCTAssertEqual(info.poses, ["seated", "standing"])
        XCTAssertEqual(info.cap, 12, "cabin/index.js CAP")
        XCTAssertEqual(info.bodies, 13, "the occupants' RIDER_FILES")
        let want: [Int: [Double]] = [
            600: [0, 0, 12, 1.0350000000000001, 0.85, -3.96, 0, 0, 0, 11, -0.5950000000000001, 0.85, -4.799999999999999, 0,
                  1, 0, 6, -1.0350000000000001, 0.85, 1.44, 3.141592653589793, 0, 0, 0, -1.0350000000000001, 0.85, 1.44, 3.141592653589793,
                  0, 0, 7, 0.5950000000000001, 0.85, -3.12, 0, 0, 0, 1, 1.0350000000000001, 0.85, 4.799999999999999, 3.141592653589793,
                  1, 0, 8, -1.0350000000000001, 0.85, -2.2800000000000002, 0, 1, 0, 2, 1.0350000000000001, 0.85, -1.44, 0],
            3600: [1, 0, 12, -0.5950000000000001, 0.85, -4.799999999999999, 0, 1, 0, 11, -1.0350000000000001, 0.85, -3.96, 0,
                   1, 0, 6, 1.0350000000000001, 0.85, -3.96, 0, 1, 0, 7, -1.0350000000000001, 0.85, -3.12, 0,
                   1, 1, 1, 0.12624125552638465, 0.85, -4.759419117416023, 2.293403186550786, 0, 0, 9, 1.0350000000000001, 0.85, 1.44, 3.141592653589793,
                   0, 0, 10, -1.0350000000000001, 0.85, -1.44, 0, 0, 0, 4, 1.0350000000000001, 0.85, -1.44, 0,
                   0, 0, 3, -1.0350000000000001, 0.85, 1.44, 3.141592653589793, 0, 1, 5, 0.08517536795997152, 0.85, 2.366594256228117, 3.138848494623428,
                   0, 1, 12, -0.07550364910781414, 0.85, 0.36894258661171636, 2.5961086907280015],
        ]
        var most = 0, seated = 0, standing = 0, doorway = 0
        for tick in 1...3600 {
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            _ = core.takeEvents()
            let riders = core.streetcarRiders()
            most = max(most, riders.count)
            for rider in riders {
                if rider.car == nil { doorway += 1 } else if rider.pose == .seated { seated += 1 } else { standing += 1 }
            }
            guard let rows = want[tick] else { continue }
            let expected = StreetcarRider.riders(packed: rows)
            XCTAssertEqual(riders.count, expected.count, "tick \(tick)")
            for (i, (got, w)) in zip(riders, expected).enumerated() {
                XCTAssertEqual(got.car, w.car, "tick \(tick) rider \(i) car")
                XCTAssertEqual(got.pose, w.pose, "tick \(tick) rider \(i) pose")
                XCTAssertEqual(got.body, w.body, "tick \(tick) rider \(i) body")
                XCTAssertEqual(got.x, w.x, accuracy: 1e-6, "tick \(tick) rider \(i) x")
                XCTAssertEqual(got.y, w.y, accuracy: 1e-6, "tick \(tick) rider \(i) y")
                XCTAssertEqual(got.z, w.z, accuracy: 1e-6, "tick \(tick) rider \(i) z")
                XCTAssertEqual(got.yaw, w.yaw, accuracy: 1e-6, "tick \(tick) rider \(i) yaw")
            }
        }
        // (Node over the same 3,600 ticks: at most 11 inside at once; 22,202 seated, 3,017 standing, 491 in a doorway)
        XCTAssertEqual(most, 11)
        XCTAssertEqual(Double(seated), 22202, accuracy: 60)
        XCTAssertEqual(Double(standing), 3017, accuracy: 30)
        XCTAssertEqual(Double(doorway), 491, accuracy: 10)
        print("the F line's riders inside over 3,600 ticks: at most \(most), \(seated) seated, \(standing) standing, \(doorway) in a doorway")
    }

    /// A packed list reads as the riders; those the cabin draws are a car's within its range of the
    /// viewer, those in a doorway while any car is, to the cap of one body in one pose; and each is
    /// placed in its car's frame as index.js composes it (points from three.js's Matrix4).
    func testTheRidersInsideAreDrawnAndPlacedAsTheCabinDrawsThem() {
        XCTAssertEqual(StreetcarRider.riders(packed: [1, 0, 12, 0.5, 0.85, -3, 3.14, 9]),
                       [StreetcarRider(car: 1, pose: .seated, body: 12, x: 0.5, y: 0.85, z: -3, yaw: 3.14)], "an unfinished row left out")
        XCTAssertEqual(StreetcarRider.riders(packed: [-1, 1, 3, 8, 4.2, 77, .nan]),
                       [StreetcarRider(car: nil, pose: .standing, body: 3, x: 8, y: 4.2, z: 77, yaw: 0)], "-1: in a doorway")
        let cars = [StreetcarPose(x: 0, y: 3, z: 0, heading: 0, pitch: 0, open: 0, leg: 0),
                    StreetcarPose(x: 0, y: 3, z: -200, heading: 0, pitch: 0, open: 0, leg: 1)]
        var riders = (0..<14).map { StreetcarRider(car: 0, pose: .seated, body: 2, x: 0, y: 0.85, z: Double($0) * 0.1, yaw: 0) }
        riders.append(StreetcarRider(car: 0, pose: .standing, body: 2, x: 0, y: 0.85, z: 0, yaw: 0))
        riders.append(StreetcarRider(car: 1, pose: .seated, body: 4, x: 0, y: 0.85, z: 0, yaw: 0))
        riders.append(StreetcarRider(car: nil, pose: .standing, body: 5, x: 1, y: 4, z: 1, yaw: 0))
        riders.append(StreetcarRider(car: 0, pose: .seated, body: 13, x: 0, y: 0.85, z: 0, yaw: 0))
        // (a viewer 30 m from the first car: its riders, twelve of one body seated, and the one in the doorway; not the far car's)
        let drawn = StreetcarRider.drawn(riders, cars: cars, cabinM: 70, cap: 12, bodies: 13, x: 30, z: 0)
        XCTAssertEqual(drawn.filter { $0.car == 0 && $0.body == 2 && $0.pose == .seated }.count, 12, "index.js CAP")
        XCTAssertEqual(Array(drawn.prefix(12)), Array(riders.prefix(12)), "the first in the list")
        XCTAssertTrue(drawn.contains(riders[14]), "the same body standing has a cap of its own")
        XCTAssertFalse(drawn.contains(riders[15]), "the far car's rider")
        XCTAssertTrue(drawn.contains(riders[16]), "in a doorway while a car is near")
        XCTAssertFalse(drawn.contains { $0.body == 13 }, "no such body")
        XCTAssertEqual(StreetcarRider.drawn(riders, cars: cars, cabinM: 70, cap: 12, bodies: 13, x: 500, z: 0), [], "no car near: no one")
        // (the placing: the car's matrix times the rider's, a point of the body into the world)
        let car = StreetcarPose(x: -97.67467470959625, y: 3.366134859478821, z: -64.04831517446718, heading: -0.6705766913432794, pitch: 0.014749492131915589, open: 0, leg: 0)
        let walking = StreetcarRider(car: 0, pose: .standing, body: 1, x: 0.12624125552638465, y: 0.85, z: -4.759419117416023, yaw: 2.293403186550786)
        let point = SIMD3<Float>(0.1, 1.2, -0.3)
        let inCar = (car.matrix * walking.matrix).transformPoint(point)
        XCTAssertEqual(Double(inCar.x), -100.66578093662557, accuracy: 2e-4)
        XCTAssertEqual(Double(inCar.y), 5.484288410232715, accuracy: 2e-4)
        XCTAssertEqual(Double(inCar.z), -67.55390122958062, accuracy: 2e-4)
        let door = StreetcarRider(car: nil, pose: .standing, body: 1, x: 8.1, y: 4.2, z: 77.3, yaw: 0.6380486914219984)
        let atDoor = door.matrix.transformPoint(point)
        XCTAssertEqual(Double(atDoor.x), 8.001637203545767, accuracy: 2e-4)
        XCTAssertEqual(Double(atDoor.y), 5.4, accuracy: 2e-4)
        XCTAssertEqual(Double(atDoor.z), 76.99945922028166, accuracy: 2e-4)
    }

    /// The bodies the riders inside wear: each body the game seats has, in its file beside the cab's
    /// seated rider, the body as the cabin poses it (pose.mjs): seated in the seat's frame, its soles
    /// on the floor, and standing about the point between its feet; as many triangles as scene.json says.
    func testTheRiderBodiesHaveTheCabinsSeatedAndStandingPoses() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let rider = try XCTUnwrap(manifest.rider)
        let cabin = try XCTUnwrap(rider.streetcar)
        XCTAssertEqual(cabin.source, "waterfront/streetcar/cabin/pose.mjs")
        XCTAssertEqual(cabin.nodes.seated, "streetcar-seated")
        XCTAssertEqual(cabin.nodes.standing, "streetcar-standing")
        XCTAssertEqual(rider.bodies.count, 13)
        for body in rider.bodies {
            let inCar = try XCTUnwrap(body.streetcar, body.file)
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(body.file))
            XCTAssertEqual(file.header.nodes.map(\.name), [rider.node, cabin.nodes.seated, cabin.nodes.standing], body.file)
            for (name, key) in [(cabin.nodes.seated, "seated"), (cabin.nodes.standing, "standing")] {
                let node = try XCTUnwrap(file.header.nodes.first { $0.name == name }, "\(body.file) \(name)")
                XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, inCar.triangles[key], "\(body.file) \(key)")
                let ys = node.parts.flatMap { file.positions($0) }.map { Double($0.y) }
                if key == "seated" {
                    XCTAssertEqual(ys.max() ?? 0, inCar.headTop, accuracy: 3e-3, "\(body.file): the hair's top over the floor seated")
                    XCTAssertEqual(ys.min() ?? 1, 0, accuracy: 0.016, "\(body.file): the soles on the floor")
                    XCTAssertLessThan(ys.max() ?? 2, 1.53, "\(body.file): under pose.mjs HEAD_LIMIT")
                } else {
                    XCTAssertEqual(ys.max() ?? 0, inCar.height, accuracy: 3e-3, "\(body.file): standing height")
                    XCTAssertEqual(ys.min() ?? 1, 0, accuracy: 1e-3, "\(body.file): the soles at 0")
                }
            }
        }
    }
}
