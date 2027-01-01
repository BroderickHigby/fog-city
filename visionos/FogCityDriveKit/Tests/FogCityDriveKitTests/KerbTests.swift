import XCTest
import simd
import JavaScriptCore
@testable import FogCityDriveKit

/// The neighbourhood's kerb cars: the cars the web game's street life parks at the kerbs of
/// ordinary streets. The scenery capture reads the running game's own records of them, the pack
/// draws each from the game's kit inside a mesh of its chunk, and the drive core runs the game's
/// rules on the record (visionos/core/drive-core.mjs KERB; visionos/tests/kerb-cars.spec-node.mjs
/// holds that to the game's own street life, tick for tick). Here: the same under Apple's
/// JavaScript engine, with the numbers Node gets through the same bridge calls on the same
/// bundle, the events as Swift reads them, the view that keeps each car's last word, how a
/// shoved car's triangles are carried, and the pack's own record and nodes.
final class KerbTests: XCTestCase {
    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    func events(_ text: String) throws -> [DriveEvent] {
        try JSONDecoder().decode([DriveEvent].self, from: Data(text.utf8))
    }

    static let sceneryDir = Paths.resources.appendingPathComponent("Scenery/embarcadero")

    /// A street's record as the pack writes it (scenery.json `kerbCars`): fifteen of the game's own
    /// cars as one capture had them, at both kerbs of a block of the course and round its corner.
    /// (Literal, since no two captures plan every kerb alike: the game asks what traffic stands
    /// there as it plans.)
    static let street = """
    {"kerbCars":{"nodes":0,"course":14,"triangles":0,"cars":[
    {"id":"kerb:c2775000R:17","type":"sedan","x":-1726.661502,"y":4.633189,"z":-1135.118807,"angle":-1.414811,"pitch":-0.005095,"half":2.36719,"r":0.91,"color":[0.0212,0.0482,0.107],"scale":[0.996712,1,0.996712]},
    {"id":"kerb:c2776000R:0","type":"sedan","x":-1766.692749,"y":4.625942,"z":-1128.851716,"angle":-1.417037,"pitch":-0.005442,"half":2.326636,"r":0.91,"color":[0.7991,0.8148,0.8308],"scale":[0.979636,1,0.979636],"course":true},
    {"id":"kerb:c2776000R:2","type":"sedan","x":-1779.531811,"y":4.56344,"z":-1126.861888,"angle":-1.417037,"pitch":0.007879,"half":2.437262,"r":0.91,"color":[0.0343,0.1119,0.1714],"scale":[1.026215,1,1.026215],"course":true},
    {"id":"kerb:c2776000R:3","type":"wagon","x":-1786.541693,"y":4.522543,"z":-1125.7856,"angle":-1.417037,"pitch":0.005706,"half":2.282884,"r":0.9,"color":[0.0212,0.0482,0.107],"scale":[0.992558,1,0.992558],"course":true},
    {"id":"kerb:c8838000L:0","type":"sedan","x":-1759.257016,"y":4.552693,"z":-1135.007455,"angle":0.153546,"pitch":-0.008225,"half":2.453709,"r":0.91,"color":[0.0395,0.0578,0.0844],"scale":[1.033141,1,1.033141],"course":true},
    {"id":"kerb:c8838000L:1","type":"wagon","x":-1760.26409,"y":4.500569,"z":-1141.449223,"angle":0.153546,"pitch":-0.007407,"half":2.33088,"r":0.9,"color":[0.4621,0.5271,0.5711],"scale":[1.013426,1,1.013426],"course":true},
    {"id":"kerb:c8838000L:4","type":"pickup","x":-1763.066354,"y":4.406583,"z":-1160.20973,"angle":0.153546,"pitch":-0.004826,"half":2.70179,"r":1,"color":[0.7529,0.7758,0.7529],"scale":[1.010015,1,1.010015],"course":true},
    {"id":"kerb:c8838000L:8","type":"wagon","x":-1767.158323,"y":4.202554,"z":-1185.995914,"angle":0.153546,"pitch":-0.011597,"half":2.249444,"r":0.9,"color":[0.0762,0.0865,0.1046],"scale":[0.978019,1,0.978019],"course":true},
    {"id":"kerb:c8838000L:9","type":"van","x":-1768.127065,"y":4.114392,"z":-1192.843841,"angle":0.153546,"pitch":-0.015642,"half":2.424564,"r":0.99,"color":[0.0382,0.0382,0.0437],"scale":[0.969826,1,0.969826],"course":true},
    {"id":"kerb:c8838000R:0","type":"sedan","x":-1750.697836,"y":4.565316,"z":-1135.801991,"angle":-2.988047,"pitch":0.005053,"half":2.404547,"r":0.91,"color":[0.0212,0.0482,0.107],"scale":[1.012441,1,1.012441],"course":true},
    {"id":"kerb:c8838000R:1","type":"wagon","x":-1751.62751,"y":4.527999,"z":-1141.87441,"angle":-2.988047,"pitch":0.0064,"half":2.341065,"r":0.9,"color":[0.4851,0.1301,0.0513],"scale":[1.017854,1,1.017854],"course":true},
    {"id":"kerb:c8838000R:10","type":"sedan","x":-1759.802309,"y":4.148229,"z":-1194.630026,"angle":-2.988047,"pitch":0.015959,"half":2.397492,"r":0.91,"color":[0.0382,0.0382,0.0437],"scale":[1.00947,1,1.00947],"course":true},
    {"id":"kerb:c8838000R:3","type":"sedan","x":-1753.386895,"y":4.478584,"z":-1153.177192,"angle":-2.988047,"pitch":-0.002245,"half":2.421443,"r":0.91,"color":[0.0382,0.0382,0.0437],"scale":[1.019555,1,1.019555],"course":true},
    {"id":"kerb:c8838000R:4","type":"hatch","x":-1754.236671,"y":4.467813,"z":-1158.864126,"angle":-2.988047,"pitch":0.006415,"half":2.121536,"r":0.88,"color":[0.7991,0.8148,0.8308],"scale":[1.022427,1,1.022427],"course":true},
    {"id":"kerb:c8838000R:5","type":"suv","x":-1755.309736,"y":4.427243,"z":-1165.339983,"angle":-2.988047,"pitch":0.007589,"half":2.344984,"r":0.95,"color":[0.0343,0.1119,0.1714],"scale":[0.987362,1,0.987362],"course":true}
    ]}}
    """

    /// The two events as the bridge writes them.
    func testAKerbViewEventSaysWhetherTheRacesCarsStandAndAKerbEventWhereAShovedCarIs() throws {
        let read = try events("[{\"type\":\"kerbView\",\"course\":true},"
            + "{\"type\":\"kerbView\",\"course\":false},"
            + "{\"type\":\"kerb\",\"id\":\"kerb:c12553102L:8\",\"x\":-3244.3,\"y\":16.1,\"z\":-876.9,\"heading\":1.37,\"pitch\":0.04,\"roll\":-0.009,\"rest\":false},"
            + "{\"type\":\"kerb\",\"id\":\"kerb:c12553102L:8\",\"x\":1,\"y\":2,\"z\":3,\"heading\":0,\"pitch\":0,\"roll\":0,\"rest\":true},"
            + "{\"type\":\"kerbView\",\"course\":\"yes\"}]")
        XCTAssertEqual(read.count, 5)
        XCTAssertEqual(read[0].course, true)
        XCTAssertEqual(read[1].course, false)
        XCTAssertNil(read[2].course)
        XCTAssertEqual(read[2].id, "kerb:c12553102L:8")
        XCTAssertEqual(read[2].x, -3244.3)
        XCTAssertEqual(read[2].y, 16.1)
        XCTAssertEqual(read[2].z, -876.9)
        XCTAssertEqual(read[2].heading, 1.37)
        XCTAssertEqual(read[2].pitch, 0.04)
        XCTAssertEqual(read[2].roll, -0.009)
        XCTAssertEqual(read[2].rest, false)
        XCTAssertNil(read[2].index, "a kerb car is named, not counted")
        XCTAssertEqual(read[3].rest, true)
        XCTAssertNil(read[4].course, "a field of another type reads as absent, and the event is kept")
    }

    /// The view keeps each car's last word and says only what changed.
    func testTheViewKeepsTheLastWordOnEachCar() throws {
        let text = "{\"cars\":[{\"id\":\"kerb:a:0\",\"type\":\"sedan\",\"x\":1,\"y\":2,\"z\":-5,\"heading\":0.5,\"pitch\":0.01,\"roll\":-0.02},"
            + "{\"id\":\"kerb:a:1\",\"type\":\"van\",\"x\":7,\"y\":2,\"z\":-5,\"heading\":0.5,\"pitch\":0,\"roll\":0,\"away\":true}]}"
        let info = try JSONDecoder().decode(KerbInfo.self, from: Data(text.utf8))
        XCTAssertEqual(info.cars.map(\.type), ["sedan", "van"])
        XCTAssertEqual(info.cars.map(\.away), [nil, true])
        var view = KerbView(info)
        XCTAssertEqual(view.count, 2)
        XCTAssertTrue(view.courseStands)
        XCTAssertEqual(view.pose(of: "kerb:a:0"), DrivePose.standing(x: 1, y: 2, z: -5, heading: 0.5, pitch: 0.01, roll: -0.02))
        XCTAssertEqual(info.cars[0].home, view.pose(of: "kerb:a:0"))
        XCTAssertNil(view.pose(of: "kerb:b:0"))
        XCTAssertTrue(view.apply([]).isEmpty)
        XCTAssertTrue(view.apply([DriveEvent(type: "hit")]).isEmpty, "other events are not its business")

        // the race at its grid: the cars on its course are away
        var changes = view.apply(try events("[{\"type\":\"kerbView\",\"course\":false}]"))
        XCTAssertEqual(changes.course, false)
        XCTAssertTrue(changes.stood)
        XCTAssertEqual(changes.moved, [])
        XCTAssertFalse(changes.isEmpty)
        XCTAssertFalse(view.courseStands)

        // a car is shoved: two ticks in one frame, the later one counts; a car the list lacks is left out
        changes = view.apply(try events("[{\"type\":\"kerb\",\"id\":\"kerb:a:0\",\"x\":1.5,\"y\":2.1,\"z\":-5.5,\"heading\":0.6,\"pitch\":0.05,\"roll\":0.01,\"rest\":false},"
            + "{\"type\":\"kerb\",\"id\":\"kerb:a:0\",\"x\":2.5,\"y\":2.2,\"z\":-6,\"heading\":0.7,\"pitch\":0.02,\"roll\":0,\"rest\":true},"
            + "{\"type\":\"kerb\",\"id\":\"kerb:zz:9\",\"x\":0,\"y\":0,\"z\":0,\"heading\":0,\"pitch\":0,\"roll\":0,\"rest\":true}]"))
        XCTAssertEqual(changes.moved, ["kerb:a:0"])
        XCTAssertFalse(changes.stood)
        XCTAssertNil(changes.course)
        XCTAssertEqual(view.pose(of: "kerb:a:0"), DrivePose.standing(x: 2.5, y: 2.2, z: -6, heading: 0.7, pitch: 0.02, roll: 0))
        XCTAssertEqual(view.shoved.count, 1)
        XCTAssertFalse(view.courseStands, "the race goes on")

        // a new drive: every car stands at its kerb again, and those on the course are back
        changes = view.apply(try events("[{\"type\":\"kerb\",\"id\":\"kerb:a:1\",\"x\":9,\"y\":2,\"z\":-5,\"heading\":0.5,\"pitch\":0,\"roll\":0,\"rest\":false},"
            + "{\"type\":\"kerbView\",\"course\":true}]"))
        XCTAssertTrue(changes.stood)
        XCTAssertEqual(changes.course, true)
        XCTAssertEqual(changes.moved, [], "what moved before the new drive began is at its kerb again")
        XCTAssertTrue(view.shoved.isEmpty)
        XCTAssertTrue(view.courseStands)
        XCTAssertEqual(view.pose(of: "kerb:a:0"), view.homes["kerb:a:0"])

        // no record, no cars
        XCTAssertEqual(KerbView(nil).count, 0)
    }

    /// A shoved car's triangles lie in the scenery where the car was planned: they are carried by
    /// the chassis's own turn from there to where it now lies (three.js's numbers for the same
    /// chassis, YXZ by pitch, -heading, -roll).
    func testAShovedCarsTrianglesAreCarriedWithItsChassis() {
        let home = DrivePose.standing(x: 10, y: 2, z: -20, heading: 0.5, pitch: 0.02, roll: -0.01)
        func near(_ a: SIMD3<Float>, _ b: SIMD3<Double>, _ why: String, line: UInt = #line) {
            XCTAssertEqual(Double(a.x), b.x, accuracy: 1e-4, why, line: line)
            XCTAssertEqual(Double(a.y), b.y, accuracy: 1e-4, why, line: line)
            XCTAssertEqual(Double(a.z), b.z, accuracy: 1e-4, why, line: line)
        }
        func same(_ q: simd_quatf, _ w: simd_quatf, line: UInt = #line) {
            XCTAssertEqual(abs(simd_dot(q.vector, w.vector)), 1, accuracy: 1e-5, line: line)
        }
        // at its kerb: nothing turns, and its foot is its foot
        var lies = home.carried(from: home, foot: SIMD3(10, 2.155, -20))
        same(lies.turn, simd_quatf(ix: 0, iy: 0, iz: 0, r: 1))
        near(lies.foot, SIMD3(10, 2.155, -20), "where it stood")
        // slid along the kerb without turning: its foot goes with it
        lies = DrivePose.standing(x: 11.5, y: 2, z: -22, heading: 0.5, pitch: 0.02, roll: -0.01).carried(from: home, foot: SIMD3(10, 2.155, -20))
        same(lies.turn, simd_quatf(ix: 0, iy: 0, iz: 0, r: 1))
        near(lies.foot, SIMD3(11.5, 2.155, -22), "slid")
        // shoved round, onto another slope
        let now = DrivePose.standing(x: 12, y: 2.1, z: -23, heading: 0.9, pitch: 0.06, roll: 0.03)
        let turn = simd_quatf(ix: 0.02816595429701644, iy: -0.19780608171498162, iz: -0.0024026707568443654, r: 0.9798334859701104)
        lies = now.carried(from: home, foot: SIMD3(10, 2.155, -20))
        same(lies.turn, turn)
        near(lies.foot, SIMD3(11.99900267426388, 2.2547522809194493, -22.9912973054975), "its foot, 15.5 cm over the chassis's own point")
        lies = now.carried(from: home, foot: SIMD3(11, 3, -18))
        same(lies.turn, turn)
        near(lies.foot, SIMD3(12.139760818401294, 2.9740598545565673, -20.716037153478116), "a corner of it")
        // a point fixed in the chassis goes where the chassis now puts it
        let local = SIMD3<Float>(0.8, 1.2, -2.1)
        let was = home.chassisMatrix.transformPoint(local), is_ = now.chassisMatrix.transformPoint(local)
        near(was, SIMD3(11.686510838042269, 3.2496954873027226, -21.44358663826636), "three.js's chassis")
        near(is_, SIMD3(14.106252040602199, 3.3992728540652166, -23.604642367146315), "three.js's chassis")
        near(now.carried(from: home, foot: was).foot, SIMD3(Double(is_.x), Double(is_.y), Double(is_.z)), "carried")
        same(home.chassisTurn, simd_quatf(home.chassisMatrix))
    }

    /// The core takes the record and lists the cars as the game draws them at their kerbs, in the
    /// chassis's terms: Node's numbers for the same record through the same bridge calls.
    func testTheCoreStandsTheRecordsCarsAtTheirKerbs() throws {
        let core = try makeCore()
        XCTAssertNil(core.kerbCars(), "none until the pack's record is handed over")
        _ = core.takeEvents()
        XCTAssertEqual(core.furnish(scenery: Self.street), 0, "this record has no furnishings; the kerb cars are counted by their list")
        XCTAssertNil(core.lastScriptError)
        let begun = core.takeEvents().filter { $0.type == "kerbView" }
        XCTAssertEqual(begun.map(\.course), [true], "a free drive has every car at its kerb")
        let info = try XCTUnwrap(core.kerbCars())
        XCTAssertEqual(info.cars.map(\.id), ["kerb:c2775000R:17", "kerb:c2776000R:0", "kerb:c2776000R:2", "kerb:c2776000R:3", "kerb:c8838000L:0", "kerb:c8838000L:1", "kerb:c8838000L:4",
                                             "kerb:c8838000L:8", "kerb:c8838000L:9", "kerb:c8838000R:0", "kerb:c8838000R:1", "kerb:c8838000R:10", "kerb:c8838000R:3", "kerb:c8838000R:4", "kerb:c8838000R:5"])
        XCTAssertEqual(info.cars.map(\.type), ["sedan", "sedan", "sedan", "wagon", "sedan", "wagon", "pickup", "wagon", "van", "sedan", "wagon", "sedan", "sedan", "hatch", "suv"])
        XCTAssertTrue(info.cars.allSatisfy { $0.away == nil })
        // (the record's place, the fleet's 15.5 cm lift over it, the kit's nose turned to a compass heading, the slope the other way)
        let pickup = info.cars[6]
        XCTAssertEqual(pickup.x, -1763.066354)
        XCTAssertEqual(pickup.y, 4.561583, accuracy: 1e-9)
        XCTAssertEqual(pickup.z, -1160.20973)
        XCTAssertEqual(pickup.heading, 2.988046653589793, accuracy: 1e-12)
        XCTAssertEqual(pickup.pitch, 0.004826, accuracy: 1e-12)
        XCTAssertEqual(pickup.roll, 0)
        let first = info.cars[0]
        XCTAssertEqual(first.y, 4.788189, accuracy: 1e-9)
        XCTAssertEqual(first.heading, -1.726781653589793, accuracy: 1e-12)
        XCTAssertEqual(first.pitch, 0.005095, accuracy: 1e-12)
        XCTAssertEqual(pickup.home, DrivePose.standing(x: pickup.x, y: pickup.y, z: pickup.z, heading: pickup.heading, pitch: pickup.pitch, roll: 0))
        XCTAssertEqual(pickup.home[.grounded], 1)
        // a record without cars leaves the kerbs bare
        XCTAssertEqual(core.furnish(scenery: "{}"), 0)
        XCTAssertNil(core.kerbCars())
    }

    /// The cab stood 12 m behind the pickup at the course's kerb, rolling at 9 m/s: the pickup is
    /// struck and shoved along the kerb with its parking brake on, into the two cars ahead of it,
    /// which it shoves on in their turn; each rocks and comes to rest. No wall to the cab: a shoved
    /// car gives way (knockables' rigid bodies, the game since Dec 24), so no "hit" is told, only
    /// the crashes' sounds. The opening race keeps the cars on its own street away, and a new drive
    /// has them back. Tick for tick as Node has it through the same calls (numbers of Jan 1, the
    /// street heights of main 00232d1e: visionos/.scratch/kit/kerb-shove.mjs replayed them).
    func testAShovedKerbCarMovesAsTheGameMovesItAndTheRaceKeepsItsStreetClear() throws {
        let core = try makeCore()
        XCTAssertEqual(core.furnish(scenery: Self.street), 0)
        let info = try XCTUnwrap(core.kerbCars())
        var view = KerbView(info)
        var changes = view.apply(core.takeEvents())
        XCTAssertTrue(changes.stood)
        XCTAssertEqual(changes.course, true)
        let pickup = info.cars[6]
        XCTAssertEqual(pickup.id, "kerb:c8838000L:4")
        // (Node's own numbers for the place, so that the two engines start from the same bits)
        let x = -1764.9016744141147, y = 4.259598385982704, z = -1172.0685494596905
        XCTAssertEqual(x, pickup.x - sin(pickup.heading) * 12, accuracy: 1e-9, "12 m behind the pickup, the way it points")
        XCTAssertEqual(z, pickup.z + cos(pickup.heading) * 12, accuracy: 1e-9)
        let game: JSValue = try XCTUnwrap(core.bridge.objectForKeyedSubscript("core"))
        XCTAssertEqual(game.invokeMethod("ground", withArguments: [x, z])?.toDouble() ?? 0, y, accuracy: 1e-9, "on the road there")
        game.invokeMethod("placeCar", withArguments: [["x": x, "y": y, "z": z, "heading": pickup.heading, "speed": 9.0]])

        var moves: [(tick: Int, event: DriveEvent)] = [], crashes: [(tick: Int, event: DriveEvent)] = [], hits: [(tick: Int, speed: Double)] = []
        var told: [Int] = []
        let chain: Set<String> = [pickup.id, "kerb:c8838000L:1", "kerb:c8838000L:0"]
        for tick in 0..<420 {
            core.step(.raw(throttle: tick < 60 ? 0.6 : 0, steer: 0, handbrake: 0, kickdown: false))
            let events = core.takeEvents()
            for event in events {
                if event.type == "kerb" { moves.append((tick, event)) }
                if event.type == "sound", event.kind != "knock" { crashes.append((tick, event)) }
                if event.type == "hit" { hits.append((tick, event.speed ?? 0)) }
                XCTAssertNotEqual(event.type, "kerbView", "said only when a drive begins")
            }
            changes = view.apply(events)
            if !changes.moved.isEmpty { told.append(tick) }
            XCTAssertTrue(changes.moved.allSatisfy { chain.contains($0) })
        }
        print("kerb: the pickup moved from tick \(moves.first?.tick ?? -1) to \(moves.last?.tick ?? -1) (\(moves.count) events)")
        XCTAssertNil(core.lastScriptError)
        XCTAssertEqual(moves.count, 359, "one a tick for each car while it moves")
        let mine = moves.filter { $0.event.id == pickup.id }
        XCTAssertEqual(mine.map(\.tick), Array(35...213))
        XCTAssertEqual(moves.filter { $0.event.id == "kerb:c8838000L:1" }.map(\.tick), Array(102...205), "the car ahead, struck by the pickup")
        XCTAssertEqual(moves.filter { $0.event.id == "kerb:c8838000L:0" }.map(\.tick), Array(116...191), "and the one ahead of that")
        XCTAssertEqual(told, Array(35...213))
        XCTAssertEqual(Set(moves.map { $0.event.id ?? "" }), chain, "no other car was touched")
        XCTAssertEqual(moves.filter { $0.event.rest == true }.map(\.tick), [191, 205, 213], "the last word on each says it stands still")
        let first = try XCTUnwrap(mine.first?.event), last = try XCTUnwrap(mine.last?.event)
        XCTAssertEqual(first.x ?? 0, -1763.0213564448666, accuracy: 1e-6)
        XCTAssertEqual(first.y ?? 0, 4.561583000000001, accuracy: 1e-6)
        XCTAssertEqual(first.z ?? 0, -1160.0417855482237, accuracy: 1e-6)
        XCTAssertEqual(first.heading ?? 0, 3.0092268341912245, accuracy: 1e-6)
        XCTAssertEqual(first.pitch ?? 0, 0.02010982599897327, accuracy: 1e-6, "it rocks on its springs")
        XCTAssertEqual(first.roll ?? 0, 0.0007801627622494043, accuracy: 1e-6)
        XCTAssertEqual(last.x ?? 0, -1760.02303786315, accuracy: 1e-6)
        XCTAssertEqual(last.y ?? 0, 4.667572019135323, accuracy: 1e-6)
        XCTAssertEqual(last.z ?? 0, -1141.2479231070106, accuracy: 1e-6)
        XCTAssertEqual(last.heading ?? 0, 2.9994770417931975, accuracy: 1e-6)
        XCTAssertEqual(last.pitch ?? 0, 0.009620192246597877, accuracy: 1e-6)
        XCTAssertEqual(last.roll ?? 0, 0.002922698359153514, accuracy: 1e-6)
        let dx = (last.x ?? 0) - pickup.x, dz = (last.z ?? 0) - pickup.z
        XCTAssertEqual((dx * dx + dz * dz).squareRoot(), 19.20447587818616, accuracy: 1e-6, "shoved along the kerb, its parking brake on")
        XCTAssertEqual(crashes.map(\.tick), [35, 102])
        XCTAssertEqual(crashes.first?.event.kind, "vehicle", "heard as a car struck")
        XCTAssertEqual(crashes.first?.event.layers?.map(\.clip), ["crash-heavy", "crash-crunch-1", "crash-glass"])
        XCTAssertEqual(crashes.last?.event.layers?.map(\.clip), ["crash-heavy", "crash-crunch-2", "crash-glass"], "the pickup into the car ahead")
        XCTAssertEqual(hits.map(\.tick), [], "a shoved car gives way: no wall to the cab")
        XCTAssertEqual(core.frame.speed, 0, accuracy: 1e-6, "the cab stopped behind it")

        // the view has the pickup where it came to rest, and the app carries its triangles there:
        // its own place goes to where the car now is, turned as the car has turned
        XCTAssertEqual(Set(view.shoved.keys), chain)
        let lies = try XCTUnwrap(view.pose(of: pickup.id))
        XCTAssertEqual(lies[.x], last.x)
        XCTAssertEqual(lies[.pitch], last.pitch)
        let foot = SIMD3<Float>(Float(pickup.x), Float(pickup.y), Float(pickup.z))
        let carried = lies.carried(from: pickup.home, foot: foot)
        XCTAssertEqual(Double(carried.foot.x), lies[.x], accuracy: 2e-3)
        XCTAssertEqual(Double(carried.foot.y), lies[.y], accuracy: 2e-3)
        XCTAssertEqual(Double(carried.foot.z), lies[.z], accuracy: 2e-3)
        // (turned by 0.73 degrees in all, most of it about the upright: its heading changed by 0.0114 rad)
        XCTAssertEqual(Double(carried.turn.angle), 0.012716, accuracy: 5e-4)
        XCTAssertEqual(Double(abs(carried.turn.axis.y)), 0.897, accuracy: 0.02)

        // the opening race at its grid: the cars on its own street are away, the one round the corner stands
        _ = try core.startRace(rivals: 3, seed: 7)
        let grid = core.takeEvents()
        XCTAssertEqual(grid.filter { $0.type == "kerbView" }.map(\.course), [false])
        changes = view.apply(grid)
        XCTAssertTrue(changes.stood)
        XCTAssertEqual(changes.course, false)
        XCTAssertFalse(view.courseStands)
        XCTAssertTrue(view.shoved.isEmpty, "a new drive: the pickup is at its kerb again")
        XCTAssertEqual(view.pose(of: pickup.id), pickup.home)
        let racing = try XCTUnwrap(core.kerbCars())
        XCTAssertEqual(racing.cars.map { $0.away == true }, [false] + Array(repeating: true, count: 14))
        XCTAssertEqual(racing.cars.map(\.home), info.cars.map(\.home), "each stands where it stood")

        // a free drive again: all of them back
        core.reset()
        let again = core.takeEvents()
        XCTAssertEqual(again.filter { $0.type == "kerbView" }.map(\.course), [true])
        changes = view.apply(again)
        XCTAssertEqual(changes.course, true)
        XCTAssertTrue(view.courseStands)
        XCTAssertTrue(try XCTUnwrap(core.kerbCars()).cars.allSatisfy { $0.away == nil })
    }

    /// The pack's own record of the kerb cars as Swift reads it, and the core's list from it: the
    /// same cars by the same names, and the race keeps away exactly those the pack holds apart.
    func testThePacksRecordNamesTheKerbCarsAndTheCoreListsThem() throws {
        let url = Self.sceneryDir.appendingPathComponent("scenery.json")
        let m = try SceneryManifest.load(url)
        let record = try XCTUnwrap(m.kerbCars, "captured with the game's kerb cars")
        // (the game parks no cars today, its street life's kerb rows included: waterfront/parked-share.mjs
        // PARKED_LEVEL 0, owner 2026-12-25; kerb-cars.spec-node.mjs holds the empty record to that)
        if record.cars.isEmpty { throw XCTSkip("the game parks no cars today (parked-share.mjs PARKED_LEVEL 0): the capture records none") }
        XCTAssertGreaterThan(record.cars.count, 200, "the kerbs along the course are parked up")
        let ids = record.cars.map(\.id)
        XCTAssertEqual(Set(ids).count, ids.count, "each named once")
        XCTAssertTrue(Set(ids).isDisjoint(with: m.drawnProps))
        XCTAssertTrue(record.cars.allSatisfy { $0.id.hasPrefix("kerb:") && ["sedan", "hatch", "suv", "pickup", "van", "wagon"].contains($0.type) })
        XCTAssertTrue(record.cars.allSatisfy { $0.half > $0.r && $0.r > 0.5 && $0.half < 3.5 && $0.y > -5 && $0.y < 120 && abs($0.pitch) < 0.5 })
        XCTAssertEqual(record.cars.filter { $0.course == true }.count, record.course)
        XCTAssertGreaterThan(record.nodes, 20)
        XCTAssertGreaterThan(record.triangles, record.cars.count * 100)

        let core = try makeCore()
        let text = try String(contentsOf: url, encoding: .utf8)
        XCTAssertEqual(core.furnish(scenery: text), m.furnishings?.count ?? 0)
        let info = try XCTUnwrap(core.kerbCars())
        XCTAssertEqual(info.cars.map(\.id), ids, "in the record's order, by the names the pack holds them under")
        XCTAssertEqual(info.cars.map(\.type), record.cars.map(\.type))
        for (car, listed) in zip(info.cars, record.cars) {
            XCTAssertEqual(car.x, listed.x, car.id)
            XCTAssertEqual(car.z, listed.z, car.id)
            XCTAssertEqual(car.pitch, -listed.pitch, accuracy: 1e-12, car.id)
            XCTAssertTrue(car.y > listed.y && car.y < listed.y + 0.16, "\(car.id): the fleet's lift over its place")
        }
        _ = try core.startRace(rivals: 3, seed: 7)
        let racing = try XCTUnwrap(core.kerbCars())
        XCTAssertEqual(racing.cars.map { $0.away == true }, record.cars.map { $0.course == true }, "the cars the pack holds apart are the ones the race keeps away")
    }

    /// Every kerb car of the record is in the pack once, under its chunk with the others (or with
    /// those the race keeps away), and lifts out whole: a car's worth of triangles about its place.
    func testThePackHoldsEveryKerbCarOfItsRecordToLiftOut() throws {
        let m = try SceneryManifest.load(Self.sceneryDir.appendingPathComponent("scenery.json"))
        let record = try XCTUnwrap(m.kerbCars, "captured with the game's kerb cars")
        let url = Self.sceneryDir.appendingPathComponent(m.file)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw XCTSkip("scenery.fcm is not captured on this machine (node visionos/tools/capture-scenery.mjs; CI captures it on Linux)")
        }
        let file = try FCMeshFile(contentsOf: url)
        let byID = Dictionary(record.cars.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var seen = Set<String>(), nodes = 0, triangles = 0, most = 0
        for node in file.header.nodes where node.name.hasSuffix(":kerb") || node.name.hasSuffix(SceneryManifest.courseKerbSuffix) {
            nodes += 1
            let course = node.name.hasSuffix(SceneryManifest.courseKerbSuffix)
            XCTAssertFalse(node.held.isEmpty, node.name)
            guard node.parent >= 0, node.parent < file.header.nodes.count, let centre = m.chunkCentre(file.header.nodes[node.parent].name) else {
                XCTFail("\(node.name) is not under a chunk")
                continue
            }
            var own = 0
            for held in node.held {
                guard let car = byID[held.id] else { XCTFail("\(held.id) is not one of the record's cars"); continue }
                XCTAssertTrue(seen.insert(held.id).inserted, "\(held.id) is held once")
                XCTAssertEqual(car.course == true, course, "\(held.id): with the cars the race keeps away, or not")
                // (single precision, a few kilometres from the origin)
                XCTAssertEqual(Double(held.footPoint.x), car.x, accuracy: 1e-3, held.id)
                XCTAssertEqual(Double(held.footPoint.z), car.z, accuracy: 1e-3, held.id)
                XCTAssertTrue(Double(held.footPoint.y) > car.y && Double(held.footPoint.y) < car.y + 0.16, "\(held.id): drawn the fleet's lift over its place")
                XCTAssertLessThanOrEqual(abs(car.x - centre.x), m.capture.chunkM / 2 + 0.001, held.id)
                XCTAssertLessThanOrEqual(abs(car.z - centre.y), m.capture.chunkM / 2 + 0.001, held.id)
                let pieces = file.pieces(of: held, in: node)
                XCTAssertEqual(pieces.reduce(0) { $0 + $1.indices.count / 3 }, held.triangles, held.id)
                XCTAssertGreaterThan(held.triangles, 100, "\(held.id): the kit's near car")
                XCTAssertLessThan(held.triangles, 400, held.id)
                var reach: Float = 0, low: Float = 0, high: Float = 0
                for piece in pieces {
                    for p in piece.positions {
                        reach = max(reach, abs(p.x), abs(p.z))
                        low = min(low, p.y)
                        high = max(high, p.y)
                    }
                }
                XCTAssertLessThan(Double(reach), car.half + 0.8, "\(held.id): no longer than the car, corner to corner")
                XCTAssertGreaterThan(Double(reach), car.r, held.id)
                // (on the steepest block a car's low end is a metre under its middle)
                XCTAssertGreaterThan(low, -1.4, held.id)
                XCTAssertTrue(high > 1 && high < 3.4, "\(held.id): a car's height (\(high))")
                own += held.triangles
            }
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, own, "\(node.name) holds its cars and nothing else")
            triangles += own
            most = max(most, own)
        }
        XCTAssertEqual(seen.count, record.cars.count, "every car of the record can be lifted out")
        XCTAssertEqual(nodes, record.nodes)
        XCTAssertEqual(triangles, record.triangles)
        XCTAssertLessThan(most, 20000, "a shove builds a small mesh again")
    }

    // MARK: - The kerb cars nearest the cab, drawn whole

    /// A "kerbWhole" event as the bridge writes it, and the view that keeps its last word and says
    /// only what changed.
    func testAKerbWholeEventSaysWhichCarsAreWholeAndTheViewKeepsTheLastWord() throws {
        let read = try events("[{\"type\":\"kerbWhole\",\"reset\":true,\"show\":[1,4,5],\"hide\":[]},"
            + "{\"type\":\"kerbWhole\",\"reset\":false,\"show\":[2,3],\"hide\":[4]},"
            + "{\"type\":\"kerbWhole\",\"reset\":false,\"show\":\"all\",\"hide\":[1]}]")
        XCTAssertEqual(read.count, 3)
        XCTAssertEqual(read[0].reset, true)
        XCTAssertEqual(read[0].show, [1, 4, 5])
        XCTAssertEqual(read[0].hide, [])
        XCTAssertEqual(read[1].reset, false)
        XCTAssertEqual(read[1].show, [2, 3])
        XCTAssertEqual(read[1].hide, [4])
        XCTAssertNil(read[2].show, "a list of another kind reads as absent, and the event is kept")
        XCTAssertEqual(read[2].hide, [1])

        var view = KerbWholeView(count: 6)
        XCTAssertEqual(view.count, 6)
        XCTAssertTrue(view.shown.isEmpty)
        XCTAssertTrue(view.apply([]).isEmpty)
        XCTAssertTrue(view.apply([DriveEvent(type: "kerbView"), DriveEvent(type: "parkedView")]).isEmpty, "other events are not its business")
        var changes = view.apply([read[0]])
        XCTAssertEqual(changes.show, [1, 4, 5])
        XCTAssertEqual(changes.hide, [])
        XCTAssertFalse(changes.isEmpty)
        XCTAssertEqual(view.shown, [1, 4, 5])
        changes = view.apply([read[1]])
        XCTAssertEqual(changes.show, [2, 3])
        XCTAssertEqual(changes.hide, [4])
        XCTAssertEqual(view.shown, [1, 2, 3, 5])
        // two choices in one frame: what changed over both; a car past the list's end is left out
        changes = view.apply(try events("[{\"type\":\"kerbWhole\",\"reset\":false,\"show\":[0],\"hide\":[1,2]},"
            + "{\"type\":\"kerbWhole\",\"reset\":false,\"show\":[2,9,-1],\"hide\":[5]}]"))
        XCTAssertEqual(changes.show, [0])
        XCTAssertEqual(changes.hide, [1, 5], "the car hidden and shown again within the frame is whole as before")
        XCTAssertEqual(view.shown, [0, 2, 3])
        // a new drive: no car is whole but those it shows
        changes = view.apply(try events("[{\"type\":\"kerbWhole\",\"reset\":true,\"show\":[3,4],\"hide\":[]}]"))
        XCTAssertEqual(changes.show, [4])
        XCTAssertEqual(changes.hide, [0, 2])
        XCTAssertEqual(view.shown, [3, 4])
        // what draws them put every car back (it does at a new drive): the same choice shows them all again
        XCTAssertEqual(view.clear(), [3, 4])
        XCTAssertTrue(view.shown.isEmpty)
        XCTAssertEqual(view.clear(), [])
        changes = view.apply(try events("[{\"type\":\"kerbWhole\",\"reset\":true,\"show\":[3,4],\"hide\":[]}]"))
        XCTAssertEqual(changes.show, [3, 4])
        XCTAssertEqual(changes.hide, [])
        // a choice that changes nothing
        changes = view.apply(try events("[{\"type\":\"kerbWhole\",\"reset\":true,\"show\":[3,4],\"hide\":[]}]"))
        XCTAssertTrue(changes.isEmpty)
        XCTAssertEqual(KerbWholeView(count: -3).count, 0)
    }

    /// A "kerbOut" event as the bridge writes it (the cars a held fare kerb leaves out of their
    /// streets, and those back), and the view that keeps its last word and says only what changed.
    func testAKerbOutEventSaysWhichCarsLeaveTheirStreetsAndTheViewKeepsTheLastWord() throws {
        let read = try events("[{\"type\":\"kerbOut\",\"hide\":[2,3],\"show\":[]},"
            + "{\"type\":\"kerbOut\",\"hide\":[],\"show\":[3]},"
            + "{\"type\":\"kerbOut\",\"hide\":\"all\",\"show\":[2]}]")
        XCTAssertEqual(read.count, 3)
        XCTAssertEqual(read[0].hide, [2, 3])
        XCTAssertEqual(read[0].show, [])
        XCTAssertEqual(read[1].show, [3])
        XCTAssertNil(read[2].hide, "a list of another kind reads as absent, and the event is kept")

        var view = KerbClearView(count: 6)
        XCTAssertEqual(view.count, 6)
        XCTAssertTrue(view.left.isEmpty)
        XCTAssertTrue(view.apply([]).isEmpty)
        XCTAssertTrue(view.apply([DriveEvent(type: "kerbWhole"), DriveEvent(type: "kerbView")]).isEmpty, "other events are not its business")
        var changes = view.apply([read[0]])
        XCTAssertEqual(changes.out, [2, 3])
        XCTAssertEqual(changes.back, [])
        XCTAssertFalse(changes.isEmpty)
        XCTAssertEqual(view.left, [2, 3])
        changes = view.apply([read[1]])
        XCTAssertEqual(changes.out, [])
        XCTAssertEqual(changes.back, [3])
        XCTAssertEqual(view.left, [2])
        // two in one frame: what changed over both; a car past the list's end is left out of it
        let twice = try events("[{\"type\":\"kerbOut\",\"hide\":[0,5],\"show\":[2]},"
            + "{\"type\":\"kerbOut\",\"hide\":[2,9,-1],\"show\":[5]}]")
        changes = view.apply(twice)
        XCTAssertEqual(changes.out, [0])
        XCTAssertEqual(changes.back, [], "the car put back and left out again within the frame is out as before")
        XCTAssertEqual(view.left, [0, 2])
        // a new drive put every car back: none is left out, and a later word on one counts again
        XCTAssertEqual(view.clear(), [0, 2])
        XCTAssertTrue(view.left.isEmpty)
        let backAlready = try events("[{\"type\":\"kerbOut\",\"hide\":[],\"show\":[0,2]}]")
        changes = view.apply(backAlready)
        XCTAssertTrue(changes.isEmpty, "those back already")
        let another = try events("[{\"type\":\"kerbOut\",\"hide\":[4],\"show\":[]}]")
        changes = view.apply(another)
        XCTAssertEqual(changes.out, [4])
        XCTAssertEqual(KerbClearView(count: -3).count, 0)
    }

    /// The core says the game's numbers for the whole cars, each car's half length and paint, and
    /// which cars are whole: none from the start, far from this street; the nearest twelve of its
    /// fifteen once the cab stands behind the pickup, those ahead of the cab before those behind
    /// it; two swapped when the cab has gone ten metres on. Node's numbers through the same calls.
    func testTheCoreChoosesTheNearestKerbCarsAheadOfTheCabToBeDrawnWhole() throws {
        let core = try makeCore()
        _ = core.takeEvents()
        XCTAssertEqual(core.furnish(scenery: Self.street), 0)
        XCTAssertNil(core.lastScriptError)
        let info = try XCTUnwrap(core.kerbCars())
        let whole = try XCTUnwrap(info.whole)
        XCTAssertEqual(whole.rangeM, 45)
        XCTAssertEqual(whole.max, 12)
        XCTAssertEqual(whole.stepM, 10)
        XCTAssertEqual(whole.turn, 0.985, accuracy: 1e-12)
        XCTAssertEqual(whole.fit.count, 2)
        XCTAssertEqual(whole.fit.first ?? 0, 0.9, accuracy: 1e-12)
        XCTAssertEqual(whole.fit.last ?? 0, 1.1, accuracy: 1e-12)
        XCTAssertEqual(whole.zones, [KerbInfo.Whole.Zone(box: [-4860, -1330, -3480, -1000], range: 80, max: 18)], "Marina Boulevard, where the game draws more of them")
        XCTAssertEqual(whole.most, 18)
        XCTAssertEqual(whole.models, ["sedan": "sedan", "hatch": "compact-hatch", "suv": "utility-suv", "pickup": "short-pickup", "van": "cargo-van", "wagon": "surf-wagon"])
        let halves = [2.36719, 2.326636, 2.437262, 2.282884, 2.453709, 2.33088, 2.70179, 2.249444, 2.424564, 2.404547, 2.341065, 2.397492, 2.421443, 2.121536, 2.344984]
        XCTAssertEqual(info.cars.count, halves.count)
        for (car, half) in zip(info.cars, halves) {
            XCTAssertEqual(car.half ?? 0, half, accuracy: 1e-9, car.id)
        }
        XCTAssertTrue(info.cars.allSatisfy { $0.paint?.count == 3 })
        for (car, rgb) in [(6, [0.7529, 0.7758, 0.7529]), (13, [0.7991, 0.8148, 0.8308])] {
            for (a, b) in zip(info.cars[car].paint ?? [], rgb) {
                XCTAssertEqual(a, b, accuracy: 1e-9, "the paint of car \(car)")
            }
        }
        // each fitted to its parking space, by the lengths of the scene's models (Node's numbers)
        let lengths = ["hatch": 3.7772, "pickup": 4.579, "sedan": 4.2966, "suv": 4.4771, "van": 4.5765, "wagon": 4.4771]
        let fits = [1.1, 1.083013, 1.1, 1.019805, 1.1, 1.041245, 1.1, 1.004867, 1.059571, 1.1, 1.045795, 1.1, 1.1, 1.1, 1.047546]
        for (car, fit) in zip(info.cars, fits) {
            XCTAssertEqual(whole.scale(half: car.half ?? 0, length: lengths[car.type] ?? 0), fit, accuracy: 1e-6, car.id)
        }

        var view = KerbWholeView(count: info.cars.count)
        let begun = core.takeEvents().filter { $0.type == "kerbWhole" }
        XCTAssertEqual(begun.count, 1)
        XCTAssertEqual(begun.first?.reset, true, "a new drive says the whole choice")
        XCTAssertEqual(begun.first?.show, [], "none within range of the start")
        XCTAssertTrue(view.apply(begun).isEmpty)

        // 12 m behind the pickup, rolling at 9 m/s, as the shove above
        let pickup = info.cars[6]
        let game: JSValue = try XCTUnwrap(core.bridge.objectForKeyedSubscript("core"))
        game.invokeMethod("placeCar", withArguments: [["x": -1764.9016744141147, "y": 4.259598385982704, "z": -1172.0685494596905, "heading": pickup.heading, "speed": 9.0]])
        var said: [(tick: Int, event: DriveEvent)] = []
        var shoved = 0
        // (the pickup, and the two cars it shoves on ahead of it: 4 and 5)
        let shovedOn = [info.cars[4].id, info.cars[5].id]
        for tick in 0..<420 {
            core.step(.raw(throttle: tick < 60 ? 0.6 : 0, steer: 0, handbrake: 0, kickdown: false))
            let events = core.takeEvents()
            for event in events where event.type == "kerbWhole" { said.append((tick, event)) }
            if events.contains(where: { $0.type == "kerb" && $0.id == pickup.id }) {
                shoved += 1
                XCTAssertTrue(view.shown.contains(6) || said.last?.event.show?.contains(6) == true, "the pickup is whole while it is shoved")
            }
            for (index, id) in zip([4, 5], shovedOn) where events.contains(where: { $0.type == "kerb" && $0.id == id }) {
                XCTAssertTrue(view.shown.contains(index), "car \(index) is whole while it is shoved")
            }
            let changes = view.apply(events)
            if tick == 0 {
                XCTAssertEqual(changes.show, [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
                XCTAssertEqual(changes.hide, [])
            }
        }
        XCTAssertNil(core.lastScriptError)
        XCTAssertEqual(shoved, 179)
        XCTAssertEqual(said.map(\.tick), [0, 51, 99])
        XCTAssertEqual(said.map { $0.event.reset }, [false, false, false])
        // (of the fifteen, 2, 3 and 0 are the farthest ahead: 47.5 m and more, out of range)
        XCTAssertEqual(said.first?.event.show, [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
        XCTAssertEqual(said.first?.event.hide, [])
        // (ten metres on, the two beyond come within range ahead, and the two farthest behind give way;
        // ten more, as the cab follows the shoved cars, the last ahead comes in and one behind goes)
        XCTAssertEqual(said[1].event.show, [2, 3])
        XCTAssertEqual(said[1].event.hide, [8, 11])
        XCTAssertEqual(said.last?.event.show, [0])
        XCTAssertEqual(said.last?.event.hide, [7])
        XCTAssertEqual(view.shown, [0, 1, 2, 3, 4, 5, 6, 9, 10, 12, 13, 14])
        XCTAssertEqual(view.shown.count, whole.max)

        // the race at its grid, far from here, and a new drive: each says the whole choice again
        _ = try core.startRace(rivals: 3, seed: 7)
        let grid = core.takeEvents().filter { $0.type == "kerbWhole" }
        XCTAssertEqual(grid.map(\.reset), [true])
        XCTAssertEqual(grid.first?.show, [])
        var changes = view.apply(grid)
        XCTAssertEqual(changes.hide, [0, 1, 2, 3, 4, 5, 6, 9, 10, 12, 13, 14])
        XCTAssertEqual(changes.show, [])
        core.reset()
        let again = core.takeEvents().filter { $0.type == "kerbWhole" }
        XCTAssertEqual(again.map(\.reset), [true])
        changes = view.apply(again)
        XCTAssertTrue(changes.isEmpty)
        // a street without kerb cars has none to choose
        XCTAssertEqual(core.furnish(scenery: "{}"), 0)
        XCTAssertTrue(core.takeEvents().allSatisfy { $0.type != "kerbWhole" })
    }

    /// Where a whole car's model stands: the chassis as the game lays it, scaled along and across
    /// to fit the parking space, lifted so that the model's lowest point is on the car's ground
    /// (three.js's numbers for real-cars.js compose, with the fleet's model nose at -z).
    func testAWholeCarsModelStandsAsTheGamePlacesIt() {
        let pose = DrivePose.standing(x: 12, y: 2.1, z: -23, heading: 0.9, pitch: 0.06, roll: 0.03)
        func near(_ a: SIMD3<Float>, _ b: SIMD3<Double>, _ why: String, line: UInt = #line) {
            XCTAssertEqual(Double(a.x), b.x, accuracy: 1e-4, why, line: line)
            XCTAssertEqual(Double(a.y), b.y, accuracy: 1e-4, why, line: line)
            XCTAssertEqual(Double(a.z), b.z, accuracy: 1e-4, why, line: line)
        }
        let point = SIMD3<Float>(0.8, 1.2, -2.1)
        // unfitted and standing on its origin, it is the chassis
        var m = pose.wholeCarMatrix(fit: 1, low: 0)
        near(m.transformPoint(point), SIMD3(14.106252040602199, 3.3992728540652166, -23.604642367146315), "the chassis's own point")
        XCTAssertEqual(m, pose.chassisMatrix)
        // a tenth longer and wider, no taller
        m = pose.wholeCarMatrix(fit: 1.1, low: 0)
        near(m.transformPoint(point), SIMD3(14.320273818550609, 3.4094699734660794, -23.67239705200077), "fitted to a longer space")
        func long(_ c: SIMD4<Float>) -> Double { Double(simd_length(SIMD3<Float>(c.x, c.y, c.z))) }
        XCTAssertEqual(long(m.columns.0), 1.1, accuracy: 1e-5)
        XCTAssertEqual(long(m.columns.1), 1, accuracy: 1e-5, "its roof stays at the height it was drawn")
        XCTAssertEqual(long(m.columns.2), 1.1, accuracy: 1e-5)
        XCTAssertEqual(Double(m.columns.3.x), 12, accuracy: 1e-6)
        XCTAssertEqual(Double(m.columns.3.y), 2.1, accuracy: 1e-6)
        XCTAssertEqual(Double(m.columns.3.z), -23, accuracy: 1e-6)
        // a model that reaches 2 cm under its origin is lifted by that, along the chassis's own upright
        m = pose.wholeCarMatrix(fit: 0.9512, low: -0.02)
        near(m.transformPoint(point), SIMD3(14.001243317315344, 3.4142516874652054, -23.570363006247373), "shorter, and lifted")
        near(SIMD3<Float>(m.columns.3.x, m.columns.3.y, m.columns.3.z), SIMD3(11.999433904, 2.119955028, -22.998784925), "its origin")

        // the fit is held within the game's bounds, and a record without the numbers leaves the model as it is
        let whole = KerbInfo.Whole(rangeM: 45, max: 12, stepM: 10, turn: 0.985, fit: [0.9, 1.1], zones: [], models: [:])
        XCTAssertEqual(whole.most, 12)
        XCTAssertEqual(whole.scale(half: 2.2, length: 4.4), 1)
        XCTAssertEqual(whole.scale(half: 2.249444, length: 4.4771), 1.004867, accuracy: 1e-6)
        XCTAssertEqual(whole.scale(half: 3, length: 4.4), 1.1)
        XCTAssertEqual(whole.scale(half: 1.5, length: 4.4), 0.9)
        XCTAssertEqual(whole.scale(half: 2.2, length: 0), 1)
        XCTAssertEqual(whole.scale(half: .nan, length: 4.4), 1)
        XCTAssertEqual(KerbInfo.Whole(rangeM: 45, max: 12, stepM: 10, turn: 0.985, fit: [], zones: [], models: [:]).scale(half: 3, length: 4.4), 1)

        // a kerb car's paint is recorded in linear light; a part's own colour is under it
        func paint(_ a: SIMD3<Float>, _ b: SIMD3<Double>, line: UInt = #line) {
            XCTAssertEqual(Double(a.x), b.x, accuracy: 1e-5, line: line)
            XCTAssertEqual(Double(a.y), b.y, accuracy: 1e-5, line: line)
            XCTAssertEqual(Double(a.z), b.z, accuracy: 1e-5, line: line)
        }
        paint(ParkedPaint.tint(linear: [0.7529, 0.7758, 0.7529]), SIMD3(0.8823328158451248, 0.8941079277266203, 0.8823328158451248))
        paint(ParkedPaint.tint(linear: [0.0212, 0.0482, 0.107]), SIMD3(0.15678907787425667, 0.2432159298973965, 0.36075310793549625))
        paint(ParkedPaint.tint(linear: [1, 0, 0.5]), SIMD3(1, 0, 0.7353606352856507))
        paint(ParkedPaint.tint(linear: [2, -1, 0.5]), SIMD3(1, 0, 0.7353606352856507))
        paint(ParkedPaint.tint(linear: [1, 1, 1], over: [0.7529, 0.7758, 0.7529]), SIMD3(0.8823328158451248, 0.8941079277266203, 0.8823328158451248))
        paint(ParkedPaint.tint(linear: [], over: [0.7529, 0.7758, 0.7529]), SIMD3(0.8823328158451248, 0.8941079277266203, 0.8823328158451248))
    }

    /// The scene names a whole model for every body of the kit, with the model's own size.
    func testTheSceneHasAWholeModelForEveryKerbBody() throws {
        let scene = try SceneManifest.load(Paths.resources.appendingPathComponent("Scene/embarcadero/scene.json"))
        let kerb = try XCTUnwrap(scene.kerb, "exported with the kerb cars' whole models")
        XCTAssertEqual(Set(kerb.models.keys), ["sedan", "hatch", "suv", "pickup", "van", "wagon"])
        for (type, model) in kerb.models {
            XCTAssertTrue(model.file.hasPrefix("parked-") && model.file.hasSuffix(".fcm"), "\(type): the family's file in the parked finish")
            XCTAssertNotNil(scene.files[model.file], "\(type): \(model.file) is a file of the scene")
            XCTAssertFalse(model.paint.isEmpty, type)
            XCTAssertTrue(model.length > 3.5 && model.length < 5, "\(type): \(model.length) m long")
            XCTAssertTrue(model.width > 1.7 && model.width < 2.2, "\(type): \(model.width) m wide")
            XCTAssertEqual(model.low, 0, accuracy: 0.01, "\(type): the fleet's models stand on their origin")
            XCTAssertTrue(model.triangles > 4000 && model.triangles < 9000, type)
        }
    }

    /// A kerb car drawn whole is out of its node's mesh like a shoved one, and stands in it again
    /// when it is whole no longer; the others out of the node stay out.
    func testACarNoLongerWholeStandsInItsMeshAgain() {
        let held = { (id: String, first: Int) in FCMeshFile.Node.Held(id: id, foot: [0, 0, 0], ranges: [[0, first, 6]]) }
        let part = FCMeshFile.Part(material: 0, vertexCount: 8, indexCount: 18, positions: 0, normals: 0, uvs: nil, tangents: nil, indices: 0, min: [0, 0, 0], max: [1, 1, 1])
        let node = FCMeshFile.Node(name: "scenery:0_0:kerb", parent: -1, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], parts: [part],
                                   extras: FCMeshFile.Node.Extras(props: [held("kerb:a:0", 0), held("kerb:a:1", 6), held("kerb:a:2", 12)]))
        var props = SceneryProps(nodes: [node])
        XCTAssertEqual(props.count, 3)
        XCTAssertFalse(props.stand("kerb:a:0"), "it stands already")
        XCTAssertTrue(props.knock("kerb:a:0"))
        XCTAssertTrue(props.knock("kerb:a:2"))
        XCTAssertEqual(props.gone(from: 0), [0: [[0, 6], [12, 6]]])
        XCTAssertNil(props.standing("kerb:a:0"))
        XCTAssertTrue(props.stand("kerb:a:0"))
        XCTAssertNotNil(props.standing("kerb:a:0"))
        XCTAssertEqual(props.gone(from: 0), [0: [[12, 6]]], "the other is still out")
        XCTAssertFalse(props.stand("kerb:a:0"))
        XCTAssertFalse(props.stand("kerb:zz:9"), "not one the pack holds")
        XCTAssertTrue(props.stand("kerb:a:2"))
        XCTAssertEqual(props.gone(from: 0), [:])
        XCTAssertNil(props.out[0], "nothing is out of the node")
        XCTAssertTrue(props.knock("kerb:a:2"), "and it can go again")
        XCTAssertEqual(props.standAll(), [0])
    }
}
