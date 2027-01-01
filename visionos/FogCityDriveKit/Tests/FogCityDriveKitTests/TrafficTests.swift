import XCTest
import simd
import JavaScriptCore
@testable import FogCityDriveKit

/// The street's moving traffic: the web game's own cars (waterfront/traffic.mjs) on the slice's
/// streets, signals and stop lines, and the assisted cab keeping the game's road rules among
/// them (visionos/tests/traffic.spec-node.mjs and guided-drive.spec-node.mjs hold both to the
/// game's whole city, tick for tick). Here: the same under Apple's JavaScript engine, against
/// what Node recorded through the same bridge calls (visionos/tools/export-reference.mjs), the
/// list and the rows as Swift reads them, the cars drawn between two ticks, their stop lamps, the
/// dashboard's wait at a red light, and the race keeping its course clear.
final class TrafficTests: XCTestCase {
    struct Reference: Decodable {
        struct Met: Decodable {
            var waitTicks: Int
            var firstWait: Int
            var firstGreenIn: Int
            var most: Int
            var seen: Int
        }
        var fields: [String]
        var poseFields: [String]
        var head: Int
        var every: Int
        var ticks: Int
        var call: [Double]
        var info: TrafficInfo
        var start: [Double]
        var frames: [[Double]]
        var traffic: [[Double]]
        var final: [Double]
        var met: Met
    }

    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    func makeCore(traffic: Bool = true) throws -> DriveCore {
        try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: traffic)
    }

    func makeLoop(_ plan: DrivePlan = .cruise) throws -> DriveLoop {
        DriveLoop(core: try makeCore(), slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: plan)
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-traffic.json")))
    }

    /// Assisted driving at the middle pace (13.41 m/s), as the reference drives and the unattended run does.
    static func cruising() -> DriveLoop.Inputs {
        var inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        inputs.assist.moving = true
        inputs.assist.pace = 1
        return inputs
    }

    static func same(_ a: [Double], _ b: [Double]) -> Bool {
        a.count == b.count && zip(a, b).allSatisfy { abs($0 - $1) <= 1e-9 * max(1, abs($1)) }
    }

    /// A tick's traffic as the bridge's row of numbers again.
    static func flat(_ cars: [TrafficCar]) -> [Double] {
        cars.flatMap { [Double($0.index), Double($0.tier), $0.lamp] + $0.pose.values }
    }

    static func car(_ index: Int, tier: Int, x: Double, z: Double, heading: Double, speed: Double, steer: Double = 0, lamp: Double = 0) -> TrafficCar {
        var values = DrivePose.standing(x: x, y: 2, z: z, heading: heading).values
        values[PoseField.speed.rawValue] = speed
        values[PoseField.steer.rawValue] = steer
        return TrafficCar(index: index, tier: tier, lamp: lamp, pose: DrivePose(values: values))
    }

    func testTheWaitsAndTheRowsMatchTheBundle() throws {
        let core = try makeCore()
        let api: JSValue = try XCTUnwrap(core.context.objectForKeyedSubscript("FogCityDriveCore"))
        let waits = api.objectForKeyedSubscript("WAITS")?.toDictionary() ?? [:]
        XCTAssertEqual(waits.count, DriveWait.allCases.count, "DriveWait must list WAITS of visionos/core/drive-core.mjs")
        for wait in DriveWait.allCases {
            XCTAssertEqual((waits["\(wait)"] as? NSNumber)?.intValue, wait.rawValue, "\(wait)")
        }
        XCTAssertEqual(api.objectForKeyedSubscript("TRAFFIC_HEAD")?.toInt32(), Int32(TrafficPoses.head))
        XCTAssertEqual(TrafficPoses.width, 20)
        let ref = try reference()
        XCTAssertEqual(ref.head, TrafficPoses.head)
        XCTAssertEqual(ref.fields, FrameField.names)
        XCTAssertEqual(ref.poseFields, PoseField.names)
        // (the shift's fields follow them)
        XCTAssertEqual(FrameField.greenIn.rawValue, FrameField.waiting.rawValue + 1)
        XCTAssertEqual(FrameField.names[FrameField.waiting.rawValue], "waiting")
        XCTAssertNil(core.frame.waiting, "a fresh drive waits for nothing")
        XCTAssertEqual(core.frame.greenIn, 0)
    }

    /// Without the traffic asked for, the street is the quiet one the other tests drive.
    func testAQuietStreetHasNoTraffic() throws {
        let core = try makeCore(traffic: false)
        XCTAssertEqual(core.info.traffic, 0)
        XCTAssertNil(core.traffic())
        XCTAssertTrue(core.trafficPoses().isEmpty)
        for _ in 0..<300 {
            let frame = core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            XCTAssertNil(frame.waiting)
            XCTAssertEqual(frame.greenIn, 0)
        }
        XCTAssertTrue(core.trafficPoses().isEmpty)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye)
        let standing = loop.standing()
        XCTAssertTrue(standing.traffic.isEmpty)
        XCTAssertNil(standing.hud?.wait)
    }

    /// The cars are the game's own fleet, in its order, each with its family, paint and wheel
    /// radius (the numbers Node reads through the same bridge call), and the scene has a middle
    /// and a far model for every family, with the nodes and parts the app looks up by name.
    func testTheTrafficIsTheGamesFleetAndTheSceneHasItsModels() throws {
        let ref = try reference()
        let core = try makeCore()
        XCTAssertEqual(core.info.traffic, 53)
        let info = try XCTUnwrap(core.traffic())
        XCTAssertEqual(info, ref.info)
        XCTAssertEqual(info.cars.count, 53)
        XCTAssertEqual(info.view, TrafficInfo.View(drawM: 310, edges: [25, 90], hysteresis: [3, 6]))
        XCTAssertEqual(info.lamps, TrafficInfo.Lamps(tail: "#de180a", full: 2.2))
        XCTAssertEqual(info.cars.first, TrafficInfo.Car(id: "traffic-0", model: "compact-hatch", paint: "#e7e9eb", wheelRadius: 0.3))
        XCTAssertEqual(info.cars.last, TrafficInfo.Car(id: "traffic-52", model: "short-pickup", paint: "#b96540", wheelRadius: 0.355))
        var families: [String: Int] = [:]
        for car in info.cars { families[car.model, default: 0] += 1 }
        XCTAssertEqual(families, ["compact-hatch": 8, "bay-fastback": 3, "bay-crossover": 3, "short-pickup": 8, "cargo-van": 7,
                                  "surf-wagon": 7, "service-van": 7, "sedan": 5, "utility-suv": 5])
        XCTAssertEqual(Set(info.cars.map(\.paint)).count, 19)
        for car in info.cars {
            XCTAssertTrue(car.paint.hasPrefix("#") && car.paint.count == 7, car.paint)
            XCTAssertTrue(car.wheelRadius >= 0.3 && car.wheelRadius <= 0.365, "\(car.id): \(car.wheelRadius)")
        }

        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.traffic, "the scene carries the traffic's models")
        XCTAssertEqual(scene.cars, info.cars.count)
        XCTAssertEqual(scene.view, info.view)
        XCTAssertEqual(Set(scene.models.keys), Set(families.keys))
        for (family, model) in scene.models {
            XCTAssertEqual(model.mid.file, "traffic-\(family).fcm")
            // (the close-up model within 25 m where the family has one, as the game's vehicleFamilyTiers
            // gives it: the five traffic families with a .lod0.glb; the other four draw the middle file)
            let closeUp = ["cargo-van", "compact-hatch", "sedan", "short-pickup", "utility-suv"]
            if closeUp.contains(family) {
                let near = try XCTUnwrap(model.near, "\(family) has its close-up model")
                XCTAssertEqual(near.file, "traffic-\(family)-near.fcm")
                XCTAssertEqual(near.wheels.map(\.node).sorted(), ["wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR"], family)
                XCTAssertFalse(near.paint.isEmpty, family)
                XCTAssertFalse((near.tail ?? []).isEmpty, "\(family)'s close-up model has a stop lamp lens")
                XCTAssertTrue(near.triangles > 3 * model.mid.triangles, "\(family): \(near.triangles) against \(model.mid.triangles)")
            } else {
                XCTAssertNil(model.near, family)
            }
            XCTAssertEqual(model.drawn(at: 0).file, (model.near ?? model.mid).file)
            XCTAssertEqual(model.drawn(at: 1).file, model.mid.file)
            XCTAssertEqual(model.drawn(at: 2).file, model.far.file)
            XCTAssertEqual(model.mid.wheels.map(\.node).sorted(), ["wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR"], family)
            XCTAssertTrue(model.far.wheels.isEmpty, family)
            XCTAssertFalse(model.mid.paint.isEmpty, family)
            XCTAssertFalse(model.far.paint.isEmpty, family)
            XCTAssertFalse((model.mid.tail ?? []).isEmpty, "\(family) has a stop lamp lens")
            for tier in model.tiers {
                let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(tier.file))
                // (the stop lamps' lenses: the parts of the game's `light_taillight`, dark in the file)
                for spot in tier.tail ?? [] {
                    let nodes = file.header.nodes.filter { $0.name == spot.node }
                    XCTAssertEqual(nodes.count, 1, "\(tier.file): one \(spot.node)")
                    guard let node = nodes.first, spot.part >= 0, spot.part < node.parts.count else {
                        XCTFail("\(tier.file): no part \(spot.part) in \(spot.node)")
                        continue
                    }
                    let material = node.parts[spot.part].material
                    guard material >= 0, material < file.header.materials.count else {
                        XCTFail("\(tier.file) \(spot.node): no material \(material)")
                        continue
                    }
                    XCTAssertTrue(file.header.materials[material].name.hasPrefix("light_taillight"), "\(tier.file) \(spot.node) part \(spot.part)")
                    XCTAssertEqual(file.header.materials[material].emissive ?? [0, 0, 0], [0, 0, 0], "\(tier.file): the lens is dark until the drive lights it")
                }
                for wheel in tier.wheels {
                    XCTAssertEqual(file.header.nodes.filter { $0.name == wheel.node }.count, 1, "\(tier.file): one \(wheel.node)")
                    XCTAssertEqual(wheel.steer, wheel.node.hasPrefix("wheel_F"), "\(tier.file) \(wheel.node)")
                }
                for spot in tier.paint {
                    let nodes = file.header.nodes.filter { $0.name == spot.node }
                    XCTAssertEqual(nodes.count, 1, "\(tier.file): one \(spot.node)")
                    guard let node = nodes.first, spot.part >= 0, spot.part < node.parts.count else {
                        XCTFail("\(tier.file): no part \(spot.part) in \(spot.node)")
                        continue
                    }
                    let material = node.parts[spot.part].material
                    XCTAssertTrue(material >= 0 && material < file.header.materials.count, "\(tier.file) \(spot.node)")
                    if material >= 0, material < file.header.materials.count {
                        XCTAssertEqual(file.header.materials[material].name, "paint", "\(tier.file) \(spot.node) part \(spot.part)")
                        // (a darker level of the paint names its own colour, the one its material has: the game's vertex colours)
                        let base = file.header.materials[material].base.prefix(3).map { Double($0) }
                        for (a, b) in zip(spot.shade ?? [1, 1, 1], base) { XCTAssertEqual(a, b, accuracy: 1e-6, "\(tier.file) \(spot.node) part \(spot.part)") }
                    }
                }
            }
        }
        XCTAssertTrue(scene.models.values.contains { $0.mid.paint.contains { ($0.shade?.first ?? 1) < 0.1 } }, "the dark cladding painted into some bodies")
    }

    /// Two and a half minutes of the assisted drive among traffic, to its first red light and on
    /// from it: the cab's frames and the traffic in sight as Node has them.
    func testTheReferenceTrafficDriveReplaysInJavaScriptCore() throws {
        let ref = try reference()
        let core = try makeCore()
        XCTAssertTrue(Self.same(Self.flat(core.trafficPoses()), ref.start), "the traffic in sight before the first tick")
        let input = DriveCoreTests.input(ref.call)
        XCTAssertEqual(input, .assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
        var sample = 0
        var firstDivergence: Int?
        var worstEarly = 0.0, worstPosition = 0.0
        var waitTicks = 0, firstGreenIn = 0, most = 0
        var firstWait: Int?
        var seen: Set<Int> = []
        for tick in 0..<ref.ticks {
            let frame = core.step(input)
            _ = core.takeEvents()
            let cars = core.trafficPoses()
            most = max(most, cars.count)
            for car in cars { seen.insert(car.index) }
            if frame.waiting == .signal {
                waitTicks += 1
                if firstWait == nil {
                    firstWait = tick
                    firstGreenIn = frame.greenIn
                }
            }
            if tick % ref.every == 0, sample < ref.frames.count, sample < ref.traffic.count {
                let want = ref.frames[sample]
                let apart = abs(frame[.x] - want[FrameField.x.rawValue]) + abs(frame[.y] - want[FrameField.y.rawValue]) + abs(frame[.z] - want[FrameField.z.rawValue])
                worstPosition = max(worstPosition, apart)
                if tick < 600 { worstEarly = max(worstEarly, apart) }
                let same = Self.same(frame.values, want) && Self.same(Self.flat(cars), ref.traffic[sample])
                if !same && firstDivergence == nil { firstDivergence = tick }
                if tick < 600 { XCTAssertTrue(same, "tick \(tick): the cab and the traffic in sight as Node has them") }
                sample += 1
            }
        }
        print("JSC traffic replay: \(ref.ticks) ticks; first divergence at tick \(firstDivergence.map(String.init) ?? "none"); worst position error \(worstPosition) m (first 10 s: \(worstEarly) m); stood at a red light for \(waitTicks) ticks from tick \(firstWait.map(String.init) ?? "none") (Node: \(ref.met.waitTicks) from \(ref.met.firstWait)); at most \(most) cars in sight, \(seen.count) in all")
        XCTAssertEqual(sample, ref.frames.count)
        XCTAssertLessThan(worstEarly, 1e-6, "the first ten seconds drive the same under JavaScriptCore")
        XCTAssertNotNil(firstWait, "the cab stands at a red light")
        // (as for the other replays: a last-bit difference in the engines' Math may nudge a long
        // drive among other cars; the opening must match, and it must stay the same drive)
        if firstDivergence == nil {
            XCTAssertEqual(waitTicks, ref.met.waitTicks)
            XCTAssertEqual(firstWait, ref.met.firstWait)
            XCTAssertEqual(firstGreenIn, ref.met.firstGreenIn)
            XCTAssertEqual(most, ref.met.most)
            XCTAssertEqual(seen.count, ref.met.seen)
            XCTAssertTrue(Self.same(core.frame.values, ref.final), "the drive ends where Node's does")
        } else {
            XCTAssertLessThan(worstPosition, 25, "a last-bit divergence stays a nudge, not a different drive")
            XCTAssertGreaterThan(waitTicks, 60)
        }
    }

    /// The rows as Swift reads them, and the cars a share of the way between two ticks: the later
    /// tick's cars and tiers, a car seen in both on its way, a new one or one that jumped where it is.
    func testTrafficBetweenTwoTicksIsMixedCarByCar() {
        let a = [Self.car(4, tier: 1, x: 10, z: 0, heading: 3.1, speed: 8),
                 Self.car(9, tier: 2, x: -50, z: 40, heading: 0, speed: 0, lamp: 2.2),
                 Self.car(2, tier: 2, x: 100, z: 100, heading: 1, speed: 5)]
        let b = [Self.car(9, tier: 2, x: -50, z: 40, heading: 0, speed: 0, lamp: 2.2),
                 Self.car(4, tier: 0, x: 10.2, z: -0.1, heading: -3.1, speed: 10, steer: 0.2, lamp: 1.6),
                 Self.car(7, tier: 2, x: 300, z: 0, heading: 2, speed: 12, lamp: 0.7),
                 Self.car(2, tier: 2, x: 100, z: 450, heading: 1, speed: 5, lamp: 2.2)]
        let half = TrafficPoses.between(a, b, 0.5)
        XCTAssertEqual(half.map(\.index), [9, 4, 7, 2], "the later tick's cars, in its order")
        XCTAssertEqual(half.map(\.tier), [2, 0, 2, 2], "and its tiers")
        XCTAssertEqual(half[0], b[0], "a car standing still")
        // (car 4, on its way: halfway there, turning the short way round through south, at the mean speed; its steering the later tick's)
        XCTAssertEqual(half[1].pose[.x], 10.1, accuracy: 1e-12)
        XCTAssertEqual(half[1].pose[.z], -0.05, accuracy: 1e-12)
        XCTAssertEqual(half[1].pose[.y], 2, accuracy: 1e-12)
        XCTAssertEqual(half[1].pose[.heading], Double.pi, accuracy: 1e-9)
        XCTAssertEqual(half[1].pose[.speed], 9, accuracy: 1e-12)
        XCTAssertEqual(half[1].pose[.steer], 0.2)
        // (and its stop lamps halfway lit, from dark to the later tick's glow)
        XCTAssertEqual(half[1].lamp, 0.8, accuracy: 1e-12)
        XCTAssertEqual(half[0].lamp, 2.2, "a standing car's lamps stay lit")
        XCTAssertEqual(half[2], b[2], "a car that came into sight this tick is where the tick has it")
        XCTAssertEqual(half[3], b[3], "a car put somewhere else is not drawn on the way there")
        XCTAssertEqual(TrafficPoses.between(a, b, 1), b)
        XCTAssertEqual(TrafficPoses.between(a, b, 1.5), b)
        XCTAssertEqual(TrafficPoses.between([], b, 0.3), b)
        XCTAssertTrue(TrafficPoses.between(a, [], 0.3).isEmpty)
        let from = TrafficPoses.between(a, b, 0)
        XCTAssertEqual(from[1].pose[.x], 10, accuracy: 1e-12)
        XCTAssertEqual(from[1].tier, 0)
        XCTAssertEqual(from[1].lamp, 0, "the earlier tick's lamps")
        XCTAssertEqual(from[3].lamp, 2.2, "a car put somewhere else has the later tick's")

        // the rows: [index, tier, the lamps' glow, the pose in PoseField order], an unfinished row left out, a tier kept to 0...2
        let packed = Self.flat(b)
        XCTAssertEqual(packed.count, b.count * TrafficPoses.width)
        XCTAssertEqual(TrafficPoses.cars(packed: packed), b)
        XCTAssertEqual(TrafficPoses.cars(packed: packed + [1, 2, 3]), b)
        XCTAssertTrue(TrafficPoses.cars(packed: []).isEmpty)
        XCTAssertTrue(TrafficPoses.cars(packed: [5, 1, 0]).isEmpty)
        var odd = Self.flat([b[1]])
        odd[1] = 7
        XCTAssertEqual(TrafficPoses.cars(packed: odd).first?.tier, 2)
        odd[0] = -1
        XCTAssertTrue(TrafficPoses.cars(packed: odd).isEmpty)
        // (a glow that is no number, or below dark, is dark)
        var dim = Self.flat([b[1]])
        XCTAssertEqual(TrafficPoses.cars(packed: dim).first?.lamp, 1.6)
        dim[2] = -Double.infinity
        XCTAssertEqual(TrafficPoses.cars(packed: dim).first?.lamp, 0)
        dim[2] = -0.5
        XCTAssertEqual(TrafficPoses.cars(packed: dim).first?.lamp, 0)
    }

    /// The stop lamps are the game's (taxi-lighting/conditions.mjs under JavaScriptCore): dark
    /// while a car drives on this clear afternoon, lit while it brakes or stands, through the
    /// filament's rise. The numbers are Node's, through the same bridge calls.
    func testTheStopLampsGlowWhileACarBrakesOrStands() throws {
        let core = try makeCore()
        let lamps = try XCTUnwrap(core.traffic()?.lamps, "the drive says how its traffic's stop lamps glow")
        XCTAssertEqual(lamps, TrafficInfo.Lamps(tail: "#de180a", full: 2.2))
        XCTAssertEqual(core.trafficPoses().map(\.lamp), [0, 0, 0], "dark before the first tick")
        var firstLit: Int?
        var firstFull: Int?
        var braking = -1.0, standing = -1.0, stoodAt = -1.0
        for tick in 0..<600 {
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            _ = core.takeEvents()
            for car in core.trafficPoses() {
                XCTAssertTrue(car.lamp >= 0 && car.lamp <= lamps.full + 1e-9, "car \(car.index) at tick \(tick): \(car.lamp)")
                if car.index == 0 {
                    if car.lamp > 0, firstLit == nil { firstLit = tick }
                    if car.lamp > 0.98 * lamps.full, firstFull == nil { firstFull = tick }
                    if tick == 299 { braking = car.lamp }
                    if tick == 449 { standing = car.lamp; stoodAt = car.pose[.speed] }
                } else {
                    XCTAssertEqual(car.lamp, 0, "car \(car.index) drives on at tick \(tick)")
                }
            }
        }
        // (Node: the hatch in sight ahead, traffic-0, brakes from tick 227, its lamps full eight
        // ticks on; at tick 299 it is still braking, at 4.6 m/s, it stands from about tick 340, lit,
        // and drives on again from about tick 500)
        XCTAssertEqual(firstLit, 227)
        XCTAssertEqual(firstFull, 235)
        XCTAssertEqual(braking, 2.2, accuracy: 1e-9)
        XCTAssertEqual(standing, 2.2, accuracy: 1e-9)
        XCTAssertEqual(stoodAt, 0, accuracy: 1e-3)
        // a new drive: dark again
        core.reset()
        XCTAssertEqual(core.trafficPoses().map(\.lamp), [0, 0, 0])
    }

    /// The soft flare round a lit lamp (the web game's taxi-lighting/glow.js, placed by fleet.js):
    /// the scene carries each family's lamps where the game's own refineFamily finds them and the
    /// glow's numbers in the drive's weather; LampGlow lights a flare as glow.js's shader does
    /// (numbers from lamp-glow.mjs glowAlpha in Node with the scene's fog, Dec 30 2026: visionos/.scratch/kit/glow.mjs).
    func testTheLampsFlareAsTheGamesFleetLightingDrawsThem() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.traffic)
        let g = try XCTUnwrap(scene.glow, "the scene carries the lamps' flare")
        XCTAssertEqual(g.weather, LampGlow.Weather(id: "clear", tail: 0, head: 0.1, glow: 0.42, spread: 0.8))
        XCTAssertEqual(g.colours, LampGlow.Colours(tail: [1, 0.09, 0.04], head: [1, 0.9, 0.76]))
        XCTAssertEqual(g.picture, LampGlow.Picture(file: "lamp-glow.alpha", width: 64, height: 64, peak: 1.05))
        let picture = [UInt8](try Data(contentsOf: Paths.scene.appendingPathComponent(g.picture.file)))
        XCTAssertEqual(picture.count, 64 * 64)
        XCTAssertEqual(picture[32 * 64 + 32], 254, "brightest in the middle")
        XCTAssertEqual(picture[32 * 64 + 48], 27)
        XCTAssertEqual(picture[0], 0, "nothing at the rim")
        // (every family's two stop lamps behind, facing back, and two headlamps in front, facing ahead)
        for (family, model) in scene.models {
            let lamps = try XCTUnwrap(model.lamps, family)
            XCTAssertEqual(lamps.tail.count, 2, family)
            XCTAssertEqual(lamps.head.count, 2, family)
            for lamp in lamps.tail { XCTAssertTrue(lamp.point.z > 1.5 && lamp.facing.z > 0.7, "\(family): \(lamp)") }
            for lamp in lamps.head { XCTAssertTrue(lamp.point.z < -1.5 && lamp.facing.z < -0.7, "\(family): \(lamp)") }
        }
        let sedan = try XCTUnwrap(scene.models["sedan"]?.lamps)
        XCTAssertEqual(sedan.tail[0], LampGlow.Anchor(centre: [-0.60008, 0.98353, 2.07432], normal: [-0.30286, 0.13682, 0.94316]))

        // (the clear afternoon: a stop lamp flares by its brake alone, read back from its lens's glow)
        XCTAssertEqual(g.stopLevel(lens: 0), 0)
        XCTAssertEqual(g.stopLevel(lens: 1.1), 0.5, accuracy: 1e-12)
        XCTAssertEqual(g.stopLevel(lens: 0.3), 0.13636363636363635, accuracy: 1e-12)
        XCTAssertEqual(g.stopLevel(lens: 3), 1)
        XCTAssertEqual(g.headLevel, 0.055, accuracy: 1e-12)
        // (seen square on, from the side, from in front; the headlamps' faint glow; fog's share far off)
        let back = SIMD3<Double>(0, 0, 1)
        XCTAssertEqual(g.alpha(level: 1, normal: back, toEye: SIMD3(0, 0, 10), distance: 10), 0.419999437839084, accuracy: 1e-12)
        XCTAssertEqual(g.alpha(level: 1, normal: back, toEye: SIMD3(10, 0, -0.6), distance: 10), 0)
        XCTAssertEqual(g.alpha(level: 1, normal: back, toEye: SIMD3(0, 0, -10), distance: 10), 0)
        let off = 75 * Double.pi / 180
        XCTAssertEqual(g.alpha(level: 0.5, normal: back, toEye: SIMD3(sin(off) * 30, 0, cos(off) * 30), distance: 30), 0.12426994854195975, accuracy: 1e-12)
        XCTAssertEqual(g.alpha(level: g.headLevel, normal: SIMD3(0, 0, -1), toEye: SIMD3(0, 0, -20), distance: 20), 0.02309987632504995, accuracy: 1e-12)
        XCTAssertEqual(g.alpha(level: 1, normal: back, toEye: SIMD3(0, 0, 250), distance: 250), 0.4196489160670153, accuracy: 1e-12)
        XCTAssertEqual(g.alpha(level: 0.009, normal: back, toEye: SIMD3(0, 0, 10), distance: 10), 0, "under the game's least level")
        // (a flare is the lamp's size times the weather's spread across; its see-through colour the lamp's)
        XCTAssertEqual(g.diameter(tail: true), 0.24, accuracy: 1e-12)
        XCTAssertEqual(g.diameter(tail: false), 0.336, accuracy: 1e-12)
        XCTAssertEqual(g.seeThrough(tail: true).colour, SIMD3(1, 0.09, 0.04))
        XCTAssertEqual(g.seeThrough(tail: true).scale, 1.05, accuracy: 1e-12)
    }

    /// The race's two cabs carry the flares the game's own cab lighting draws round their lamps
    /// (taxi-lighting/index.js, read from its glow points by capture-game-cabs.mjs): Moss's taxi 11,
    /// Dax's car 7, each lit as the sum of its lamps' levels as apply() lights it.
    func testTheRaceCabsFlareAsTheGamesCabLightingDrawsThem() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let g = try XCTUnwrap(manifest.traffic?.glow)
        let rivals = try XCTUnwrap(manifest.race?.rivals)
        let moss = try XCTUnwrap(rivals.first { $0.id == "moss" }?.lamps?.flares)
        let dax = try XCTUnwrap(rivals.first { $0.id == "dax" }?.lamps?.flares)
        XCTAssertEqual(moss.map(\.lamp), ["tail", "tail", "tail", "tail", "tail", "tail", "chmsl", "reverse", "reverse", "reverse", "reverse"])
        XCTAssertEqual(dax.map(\.lamp), ["guide", "guide", "centre", "reverse", "reverse", "reverse", "reverse"])
        for r in rivals where r.id != "moss" && r.id != "dax" { XCTAssertNil(r.lamps?.flares, "\(r.id): a street car's view lights no lamp") }
        XCTAssertEqual(moss[0].point, SIMD3(0.4290571, 0.8798808, 2.385434))
        XCTAssertEqual(moss[0].size, 0.36)
        XCTAssertEqual(moss[0].light, SIMD3(1, 0.09, 0.04))
        XCTAssertEqual(moss[7].light, SIMD3(1, 0.9, 0.76))
        // (a stop lamp's by its brake, a reversing lamp's by its reversing; Dax's guide and centre banks at their shares)
        XCTAssertEqual(moss[0].level(brake: 0.5, reverse: 0), 0.5, accuracy: 1e-12)
        XCTAssertEqual(moss[0].level(brake: 0, reverse: 1), 0)
        XCTAssertEqual(moss[7].level(brake: 1, reverse: 0.25), 0.25, accuracy: 1e-12)
        XCTAssertEqual(dax[0].level(brake: 1, reverse: 0), 0.19, accuracy: 1e-12)
        XCTAssertEqual(dax[2].level(brake: 1, reverse: 0), 0.65, accuracy: 1e-12)
        XCTAssertEqual(dax[2].level(brake: 0.5, reverse: 0), 0.325, accuracy: 1e-12)
        XCTAssertEqual(g.diameter(size: moss[0].size), 0.288, accuracy: 1e-12)
        XCTAssertEqual(g.seeThrough(moss[7].light).colour, SIMD3(1, 0.9, 0.76))
        XCTAssertEqual(g.seeThrough(moss[7].light).scale, 1.05, accuracy: 1e-12)
    }

    /// A lens is given a new glow a step at a time and at the two ends (a RealityKit material is a
    /// value to assign to its part; the web game sets its lens every frame): through the game's
    /// filament a lamp lights in four steps and fades in six.
    func testALensIsDrawnAStepAtATime() {
        let full = 2.2
        XCTAssertEqual(TrafficLamps.shown(0, now: 0.04, full: full), 0, "as good as dark")
        XCTAssertEqual(TrafficLamps.shown(0, now: 0.2, full: full), 0, "within a step of what it shows")
        XCTAssertEqual(TrafficLamps.shown(0, now: 0.4, full: full), 0.4)
        XCTAssertEqual(TrafficLamps.shown(0.4, now: 0.6, full: full), 0.4)
        XCTAssertEqual(TrafficLamps.shown(0.4, now: 2.17, full: full), full, "as good as full")
        XCTAssertEqual(TrafficLamps.shown(full, now: 2.1, full: full), full)
        XCTAssertEqual(TrafficLamps.shown(full, now: 1.8, full: full), 1.8)
        XCTAssertEqual(TrafficLamps.shown(1.8, now: 0.03, full: full), 0)
        XCTAssertEqual(TrafficLamps.shown(1.8, now: .nan, full: full), 0)
        XCTAssertEqual(TrafficLamps.shown(1.8, now: 1.8, full: 0), 0, "a drive that lights no lamps")
        // (conditions.mjs: the filament rises with a time constant of 0.035 s and falls with 0.1 s;
        // a tick is a sixtieth of a second. Node counts the same redraws on the same ticks.)
        var level = 0.0, shown = 0.0
        var rise: [Int] = [], fall: [Int] = []
        for n in 1...30 {
            level = 1 + (level - 1) * exp(-(1.0 / 60) / 0.035)
            let next = TrafficLamps.shown(shown, now: level * full, full: full)
            if next != shown { rise.append(n); shown = next }
        }
        XCTAssertEqual(rise, [1, 2, 4, 9])
        XCTAssertEqual(shown, full)
        for n in 1...60 {
            level *= exp(-(1.0 / 60) / 0.1)
            let next = TrafficLamps.shown(shown, now: level * full, full: full)
            if next != shown { fall.append(n); shown = next }
        }
        XCTAssertEqual(fall, [1, 3, 5, 8, 14, 24])
        XCTAssertEqual(shown, 0)
    }

    /// The wheels turn by the way gone over the family's wheel radius, backwards about the axle as
    /// the game's `rotation.x` runs, and the front pair points against the steering.
    func testTheWheelsTurnByTheWayGone() throws {
        var wheels = TrafficWheels(try reference().info)
        let car = Self.car(0, tier: 1, x: 0, z: 0, heading: 0, speed: 9, steer: 0.25)
        for _ in 0..<90 { wheels.turn([car], dt: Self.display) }
        // (a second at 9 m/s on the compact hatch's 0.3 m wheels)
        XCTAssertEqual(wheels.roll(of: 0), -30, accuracy: 1e-9)
        XCTAssertEqual(wheels.roll(of: 1), 0)
        XCTAssertEqual(TrafficWheels.yaw(steer: 0.25), -0.25)
        wheels.turn([car], dt: 0)
        XCTAssertEqual(wheels.roll(of: 0), -30, accuracy: 1e-9, "held, nothing turns")
        wheels.turn([Self.car(99, tier: 1, x: 0, z: 0, heading: 0, speed: 9)], dt: 1)
        XCTAssertEqual(wheels.roll(of: 99), 0, "a car the list does not have")
        XCTAssertEqual(wheels.rolled.count, 53)
    }

    /// The loop a tick at a time, as the game's own thread runs it: the traffic in sight is the
    /// tick's, and at the first red light the dashboard says the game's line and VoiceOver hears
    /// why the cab stands, once.
    func testTheLoopTellsTheTrafficInSightAndTheWaitAtARedLight() throws {
        let ref = try reference()
        let loop = try makeLoop()
        let standing = loop.standing()
        XCTAssertTrue(Self.same(Self.flat(standing.traffic), ref.start))
        // (Node: three cars in sight of the Ferry Building's start)
        XCTAssertEqual(standing.traffic.map(\.index), [0, 1, 17])
        XCTAssertNil(standing.hud?.wait)
        let inputs = Self.cruising()
        let dt = loop.core.info.dt
        var shown: (tick: Int, line: String)?
        var gone: Int?
        var spoken: [String] = []
        var lines: Set<String> = []
        var sample = 0
        var exact = true
        for tick in 0..<ref.ticks {
            let step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            XCTAssertEqual(step.ticks, 1)
            if tick % ref.every == 0, sample < ref.frames.count, sample < ref.traffic.count {
                if !(Self.same(step.frame.values, ref.frames[sample]) && Self.same(Self.flat(step.traffic), ref.traffic[sample])) { exact = false }
                if tick < 600 { XCTAssertTrue(exact, "tick \(tick): paced a tick at a time the traffic is the tick's own") }
                sample += 1
            }
            for car in step.traffic {
                let away = hypot(car.pose[.x] - step.frame[.x], car.pose[.z] - step.frame[.z])
                XCTAssertLessThan(away, 310.001, "car \(car.index) at tick \(tick)")
                XCTAssertTrue(car.index >= 0 && car.index < 53 && car.tier >= 0 && car.tier <= 2)
            }
            spoken += step.spoken.filter { $0.hasPrefix("Green in") }
            if let hud = step.hud {
                if let wait = hud.wait {
                    lines.insert(wait)
                    if shown == nil { shown = (tick, wait) }
                    XCTAssertEqual(step.frame.waiting, .signal)
                    XCTAssertLessThan(abs(step.frame.speed), 1.5)
                } else if shown != nil, gone == nil {
                    gone = tick
                }
            }
        }
        let first = try XCTUnwrap(shown, "the cab stood at a red light")
        XCTAssertNotNil(gone, "and drove on at its green")
        XCTAssertFalse(spoken.isEmpty)
        XCTAssertTrue(first.line.hasPrefix("Green in ") && first.line.hasSuffix(" s"), first.line)
        XCTAssertEqual(DriveLoop.speech(wait: 1), "Green in 1 second")
        XCTAssertEqual(DriveLoop.speech(wait: 12), "Green in 12 seconds")
        print("the loop among traffic: the dashboard said \"\(first.line)\" at tick \(first.tick) until tick \(gone ?? -1); VoiceOver heard \(spoken); \(exact ? "the drive is Node's" : "the drive left Node's")")
        if exact {
            // Node: the cab first stands at a light at tick 3248, eight seconds before its green, and
            // later at another eleven seconds before its (the dashboard is fresh every tenth of a second)
            XCTAssertTrue(first.tick >= ref.met.firstWait && first.tick <= ref.met.firstWait + 8, "\(first.tick)")
            XCTAssertEqual(first.line, "Green in \(ref.met.firstGreenIn) s")
            XCTAssertEqual(first.line, "Green in 8 s")
            XCTAssertEqual(spoken, ["Green in 8 seconds", "Green in 11 seconds"])
            XCTAssertEqual(lines, Set((1...11).map { "Green in \($0) s" }))
        }
    }

    /// Paced by a display, a frame draws the traffic between its last two ticks: the kit's mix of
    /// the two ticks' own rows, at the share of the way the fixed-step clock gives the frame.
    func testADisplayPacedFrameDrawsTheTrafficBetweenItsLastTwoTicks() throws {
        let loop = try makeLoop()
        let twin = try makeCore()
        let inputs = Self.cruising()
        var clock = FixedStepClock()
        var before = twin.trafficPoses(), after = before
        var between = 0
        for frame in 0..<(8 * 90) {
            let (steps, alpha) = clock.advance(by: Self.display)
            for _ in 0..<steps {
                twin.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
                before = after
                after = twin.trafficPoses()
            }
            let out = loop.update(dt: Self.display, inputs: inputs)
            XCTAssertEqual(out.ticks, steps, "frame \(frame)")
            let want = TrafficPoses.between(before, after, alpha)
            XCTAssertEqual(out.traffic.map(\.index), want.map(\.index), "frame \(frame)")
            XCTAssertEqual(out.traffic.map(\.tier), want.map(\.tier), "frame \(frame)")
            XCTAssertTrue(Self.same(Self.flat(out.traffic), Self.flat(want)), "frame \(frame)")
            if alpha > 0.01, alpha < 0.99 { between += 1 }
        }
        XCTAssertGreaterThan(between, 300, "most frames fall between two ticks")
    }

    /// The opening race is a closed street (the game's race/index.js clearCourse): at its grid the
    /// traffic on its course round the cab stands aside, and a new free drive has every car back.
    func testARaceKeepsItsCourseClearOfTrafficAndANewDriveHasItBack() throws {
        let loop = try makeLoop(.race(rivals: 3, seed: 7))
        XCTAssertNotNil(loop.core.race)
        // (Node, visionos/.scratch/kit/race-traffic.mjs: the three cars in sight of the start on a free drive all stand
        // aside, since today's race-traffic.mjs clearCourse closes the opening race's streets within 320 m of the grid)
        let grid = loop.standing().traffic
        XCTAssertEqual(grid.map(\.index), [])
        var inputs = DriveLoop.Inputs()
        inputs.mode = .assisted
        let dt = loop.core.info.dt
        for tick in 0..<120 {
            let step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            XCTAssertNil(step.hud?.wait, "no one waits for a light in a race")
            XCTAssertFalse(step.traffic.contains { $0.index == 0 || $0.index == 17 }, "tick \(tick): the course's cars are off its street")
        }
        let back = loop.advance(dt: dt, inputs: inputs, commands: [.start(.cruise)], pace: .tick(away: false))
        XCTAssertTrue(back.restarted)
        XCTAssertNil(loop.core.race)
        XCTAssertEqual(back.traffic.map(\.index).sorted(), [0, 1, 17], "a new drive has the street's cars back")
    }

    /// The game on its own thread: every drawn frame has the traffic in sight, and from one frame
    /// to the next no car is anywhere but a little further along its way.
    func testTheRunnerDrawsTheTrafficBetweenItsTicks() throws {
        let runner = try DriveRunner(threaded: true) {
            let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
            return DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: TrafficTests.eye)
        }
        defer { runner.stop() }
        let inputs = Self.cruising()
        var ticks = 0, frames = 0, withCars = 0
        var last: [Int: DrivePose] = [:]
        var furthest = 0.0
        let started = ProcessInfo.processInfo.systemUptime
        var lastAt = started - Self.display
        // (counted in the game's ticks, not in seconds: a hosted Mac does not keep time)
        while ticks < 240, ProcessInfo.processInfo.systemUptime - started < 90 {
            let at = ProcessInfo.processInfo.systemUptime
            let out = runner.frame(dt: at - lastAt, inputs: inputs)
            lastAt = at
            ticks += out.ticks
            frames += 1
            if !out.traffic.isEmpty { withCars += 1 }
            var here: [Int: DrivePose] = [:]
            for car in out.traffic {
                here[car.index] = car.pose
                if let was = last[car.index] {
                    let moved = hypot(car.pose[.x] - was[.x], car.pose[.z] - was[.z])
                    furthest = max(furthest, moved)
                    // (a frame that waited on a slow host shows several ticks' way at once: half a metre a tick is 30 m/s)
                    XCTAssertLessThan(moved, 1 + 0.5 * Double(out.ticks), "car \(car.index) between two frames, \(out.ticks) ticks apart")
                }
                XCTAssertLessThan(hypot(car.pose[.x] - out.frame[.x], car.pose[.z] - out.frame[.z]), 320, "car \(car.index) in sight of the cab")
            }
            last = here
            Thread.sleep(forTimeInterval: Self.display)
        }
        print("threaded among traffic: \(frames) frames and \(ticks) ticks; a car moved at most \(String(format: "%.2f", furthest)) m between two frames")
        XCTAssertGreaterThanOrEqual(ticks, 240, "the game's thread ran")
        XCTAssertEqual(withCars, frames, "every frame has the traffic in sight")
    }

    /// What the traffic costs a tick: each car round the cab runs the game's own traffic driver,
    /// and in a race the rivals look out for them too. The headset has no JIT for an app's
    /// JavaScriptCore, so the JIT-off line is the one to read (beside DriveCoreTests' and
    /// RaceTests' lines for a quiet street).
    func testATickAmongTrafficTiming() throws {
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        func spread(_ times: [Double]) -> (median: Double, p99: Double) {
            let sorted = times.sorted()
            return (sorted[sorted.count / 2], sorted[sorted.count * 99 / 100])
        }
        // the street, the cab assisted at the middle pace
        let core = try makeCore()
        for _ in 0..<240 { core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0)) }
        _ = core.takeEvents()
        var times: [Double] = []
        var most = 0
        for _ in 0..<1200 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            let cars = core.trafficPoses()
            _ = core.takeEvents()
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
            most = max(most, cars.count)
        }
        let street = spread(times)
        print("JSC tick among traffic (JIT \(jit)): median \(String(format: "%.3f", street.median)) ms, p99 \(String(format: "%.3f", street.p99)) ms; at most \(most) cars in sight")
        XCTAssertGreaterThan(most, 0)
        XCTAssertLessThan(street.median, 1000.0 / 60.0, "a tick among traffic must at least fit a 60 Hz tick on this Mac")

        // the opening race with the default field
        let racing = try makeCore()
        try racing.startRace(rivals: 3, seed: 1)
        for _ in 0..<400 { racing.step(.driver()) }
        _ = racing.takeEvents()
        times = []
        for _ in 0..<900 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            racing.step(.driver())
            _ = racing.pose(alpha: 0.5, dt: 1.0 / 90.0)
            _ = racing.rivalPoses(alpha: 0.5)
            _ = racing.trafficPoses()
            _ = racing.takeEvents()
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
        }
        let race = spread(times)
        print("JSC race tick among traffic, 3 rivals (JIT \(jit)): median \(String(format: "%.3f", race.median)) ms, p99 \(String(format: "%.3f", race.p99)) ms")
        XCTAssertEqual(racing.frame.racePhase, .racing)
    }
}
