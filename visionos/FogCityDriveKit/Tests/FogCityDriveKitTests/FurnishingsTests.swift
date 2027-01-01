import XCTest
import JavaScriptCore
@testable import FogCityDriveKit

/// The street's furnishings: lamp posts, the Ferry Building's granite bollards, and the bins,
/// benches and racks a car knocks about. The scenery pack's record says where each stands (read
/// from the running web game); the drive core runs the game's own rules on them
/// (visionos/core/drive-core.mjs furnish; visionos/tests/furnishings.spec-node.mjs holds those to
/// the game's modules). Here: the record as Swift reads it, and the same rules under Apple's
/// JavaScript engine, with the numbers Node gets through the same bridge calls.
final class FurnishingsTests: XCTestCase {
    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    /// A record of the street as the pack writes it, with things standing `d` metres ahead of the grid.
    struct Street {
        var x: Double, y: Double, z: Double, fx: Double, fz: Double
        init(_ core: DriveCore) {
            x = core.frame[.x]; y = core.frame[.y]; z = core.frame[.z]
            fx = sin(core.frame[.heading]); fz = -cos(core.frame[.heading])
        }
        func at(_ d: Double) -> String { "\"x\":\(x + fx * d),\"y\":\(y),\"z\":\(z + fz * d)" }
        func along(_ frame: DriveFrame) -> Double { (frame[.x] - x) * fx + (frame[.z] - z) * fz }
        func record(lamps: [Double] = [], stones: [Double] = [], bins: [Double] = []) -> String {
            let l = lamps.map { "{\"id\":\"lamp@\(Int($0))\",\(at($0)),\"style\":\"mast\"}" }
            let s = stones.map { "{\"id\":\"stone@\(Int($0))\",\(at($0))}" }
            let k = bins.map { "{\"id\":\"litter-bin@\(Int($0))\",\(at($0)),\"kind\":\"litter-bin\",\"yaw\":0.3}" }
            return "{\"furnishings\":{\"lamps\":[\(l.joined(separator: ","))],\"stones\":[\(s.joined(separator: ","))],\"knockables\":[\(k.joined(separator: ","))],\"triangles\":0}}"
        }
    }

    static let sceneryDir = Paths.resources.appendingPathComponent("Scenery/embarcadero")

    func testThePacksRecordNamesTheStreetsFurnishings() throws {
        let m = try SceneryManifest.load(Self.sceneryDir.appendingPathComponent("scenery.json"))
        let street = try XCTUnwrap(m.furnishings, "captured with the street's furnishings named")
        XCTAssertGreaterThan(street.lamps.count, 120, "the lamp posts along the course")
        XCTAssertFalse(street.stones.isEmpty, "the Ferry Building's granite bollards")
        XCTAssertGreaterThan(street.knockables.count, 300, "bins, benches and racks")
        XCTAssertEqual(street.count, street.lamps.count + street.stones.count + street.knockables.count)
        // (the street kit's things, held under their knock keys since the pack's format 10, lift too)
        let kitCount: Int = street.kit?.count ?? 0
        XCTAssertEqual(kitCount, 20, "the street kit's bins, benches, racks, cabinets, planters and shelters the pack draws")
        // (and Jefferson Street's six crab stands, since Dec 30)
        let stands: [String] = (street.jefferson ?? []).map(\.id)
        XCTAssertEqual(stands, (0..<6).map { "crab-stand:\($0)" })
        XCTAssertTrue((street.jefferson ?? []).allSatisfy { $0.kind == "crab-stand" })
        // (and the Ferry Plaza market's twelve stalls, each part a thing a car takes off it, since Dec 31: a canopy, a table,
        // five trays and four or six crates a stall, as ferry-stalls.js stallParts has them)
        let market = street.market ?? []
        XCTAssertEqual(market.count, 144)
        XCTAssertEqual(Set(market.map(\.kind)), ["stall-canopy", "stall-table", "stall-tray", "stall-crate"])
        XCTAssertTrue(market.allSatisfy { $0.id.hasPrefix("stall:") })
        XCTAssertEqual(market.filter { $0.kind == "stall-table" }.count, 12)
        // (and the bike-share stations' bikes and rows of docks the capture took, each a thing a car scatters or shoves, since Dec 31:
        // a row of 19 docks and its eleven bikes a station, as bike-share-layer.js's items have them)
        let bikes = street.bikeShare ?? []
        XCTAssertEqual(bikes.count, 96)
        XCTAssertEqual(Set(bikes.map(\.kind)), ["bike-dock-row", "share-bike"])
        XCTAssertTrue(bikes.allSatisfy { $0.id.hasPrefix("bike-share/") })
        XCTAssertEqual(bikes.filter { $0.kind == "bike-dock-row" }.count, 8)
        // (and the café patios' sets the capture took, each a thing a car knocks over, since Dec 31: Hillstone's six terrace tables,
        // the only sets the game's patio layer stands near the course)
        let sets = street.patio ?? []
        XCTAssertEqual(Set(sets.map(\.id)), Set((0..<6).map { "hillstone-table-\($0)" }))
        XCTAssertTrue(sets.allSatisfy { $0.kind == "bistro-set" })
        let counted: Int = street.lamps.count + street.knockables.count + kitCount
        let heldApart: Int = stands.count + market.count
        let heldMore: Int = bikes.count + sets.count
        XCTAssertEqual(street.liftable, counted + heldApart + heldMore, "the bollards stand fast")
        XCTAssertGreaterThan(street.triangles, 0)
        let ids = street.lamps.map(\.id) + street.stones.map(\.id) + street.knockables.map(\.id)
        XCTAssertEqual(Set(ids).count, ids.count, "each named once")
        XCTAssertTrue(Set(ids).isDisjoint(with: m.drawnProps), "none of them is one of the slice's props")
        XCTAssertTrue(street.lamps.allSatisfy { $0.id.hasPrefix("lamp@") && ["mast", "lantern", "ferry", "south", "embarcadero"].contains($0.style) }, "the roadside's three styles, the south waterfront's posts and the Embarcadero's own poles")
        XCTAssertTrue(street.stones.allSatisfy { $0.id.hasPrefix("stone@") })
        XCTAssertEqual(Set(street.knockables.map(\.kind)), ["litter-bin", "bench", "news-rack", "bike-rack", "hydrant"], "the kinds the game's cars knock about (hydrants since Dec 24)")
        XCTAssertTrue(street.knockables.allSatisfy { $0.id.hasPrefix($0.kind + "@") && abs($0.yaw) <= Double.pi + 1e-9 })
        for lamp in street.lamps { XCTAssertTrue(lamp.x.isFinite && lamp.z.isFinite && lamp.y > -5 && lamp.y < 120, lamp.id) }
        for thing in street.knockables { XCTAssertTrue(thing.x.isFinite && thing.z.isFinite && thing.y > -5 && thing.y < 120, thing.id) }
    }

    /// The core takes the record as the app hands it over, the whole text of scenery.json, and a
    /// drive that strikes nothing is the same drive with the street furnished.
    func testTheCoreTakesThePacksRecordAndTheDriveIsTheSameUntilSomethingIsStruck() throws {
        let url = Self.sceneryDir.appendingPathComponent("scenery.json")
        let street = try XCTUnwrap(SceneryManifest.load(url).furnishings)
        let text = try String(contentsOf: url, encoding: .utf8)
        let furnished = try makeCore(), bare = try makeCore()
        let start = bare.frame.routeS
        for _ in 0..<30 { furnished.step(.raw(throttle: 1, steer: 0, handbrake: 0, kickdown: false)) }
        XCTAssertEqual(furnished.furnish(scenery: text), street.count)
        XCTAssertEqual(furnished.frame.tick, 0, "furnishing the street starts the drive again")
        XCTAssertEqual(furnished.frame[.x], bare.frame[.x])
        var struck = 0
        for tick in 0..<1200 {
            let input = DriveInput.assist(cruise: 0, gas: 1, brake: 0, lane: 0)
            let a = furnished.step(input), b = bare.step(input)
            struck += furnished.takeEvents().filter { ["knock", "topple", "hit"].contains($0.type) }.count
            _ = bare.takeEvents()
            guard a[.x] == b[.x], a[.z] == b[.z], a[.speed] == b[.speed] else {
                XCTFail("the furnished drive left the bare one at tick \(tick)")
                break
            }
        }
        XCTAssertEqual(struck, 0, "the game's driver keeps to the road")
        XCTAssertGreaterThan(furnished.frame.routeS, start + 150, "20 s along the Embarcadero")
        XCTAssertEqual(furnished.furnish(scenery: "{}"), 0, "a pack without the record: a bare street")
        XCTAssertEqual(furnished.furnish(scenery: "not a record"), 0)
    }

    /// Full throttle from the grid: the bin 12 m ahead is struck, tumbles and slides as the game's
    /// knockables have it (waterfront/knockables: a rigid box, knocks.mjs and body.mjs), then the lamp
    /// post at 60 m goes over. The numbers are Node's through the same bridge calls; the strike is
    /// held exactly, the tumble after it loosely, where the engines' last bits may part.
    func testABinIsSentTumblingAndALampPostGoesOver() throws {
        let core = try makeCore()
        let street = Street(core)
        XCTAssertEqual(core.furnish(scenery: street.record(lamps: [60], stones: [200], bins: [12])), 3)
        var knocks: [(tick: Int, event: DriveEvent)] = [], toppled: [(tick: Int, event: DriveEvent)] = [], crashes: [(tick: Int, event: DriveEvent)] = []
        var thrown: [(tick: Int, event: DriveEvent)] = []
        for tick in 0..<300 {
            core.step(.raw(throttle: 1, steer: 0, handbrake: 0, kickdown: false))
            for event in core.takeEvents() {
                if event.type == "knock" { knocks.append((tick, event)) }
                if event.type == "topple" { toppled.append((tick, event)) }
                if event.type == "sound", event.kind == "vehicle" { crashes.append((tick, event)) }
                if event.type == "sound", event.kind == "cone" { thrown.append((tick, event)) }
            }
        }
        print("furnishings: the bin moved from tick \(knocks.first?.tick ?? -1) to \(knocks.last?.tick ?? -1) (\(knocks.count) knocks), the lamp went over at \(toppled.first?.tick ?? -1)")
        let firstTick = try XCTUnwrap(knocks.first?.tick), lastTick = try XCTUnwrap(knocks.last?.tick)
        XCTAssertEqual(firstTick, 64, "struck")
        XCTAssertEqual(knocks.map(\.tick), Array(firstTick...lastTick), "one a tick while it moves")
        XCTAssertTrue((200...245).contains(knocks.count), "\(knocks.count) ticks in the air and sliding (Node: 235)")
        XCTAssertTrue(knocks.allSatisfy { $0.event.id == "litter-bin@12" && $0.event.kind == "litter-bin" })
        XCTAssertEqual(knocks.filter { $0.event.rest == true }.map(\.tick), [lastTick], "the last says it lies still")
        let first = try XCTUnwrap(knocks.first?.event), last = try XCTUnwrap(knocks.last?.event)
        let upright = try XCTUnwrap(first.q)
        XCTAssertEqual(upright[3], 1, accuracy: 1e-12, "standing as it stood")
        for i in 0..<3 { XCTAssertEqual(upright[i], 0, accuracy: 1e-12) }
        XCTAssertEqual(first.y ?? 0, street.y, accuracy: 1e-9, "from where it stood")
        let sx = (first.x ?? 0) - (street.x + street.fx * 12), sz = (first.z ?? 0) - (street.z + street.fz * 12)
        XCTAssertLessThan((sx * sx + sz * sz).squareRoot(), 0.15, "out of the car's face, no further")
        for (_, event) in knocks {
            let q = try XCTUnwrap(event.q)
            let norm: Double = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).squareRoot()
            XCTAssertEqual(norm, 1, accuracy: 1e-9, "a turn")
        }
        let lying = try XCTUnwrap(last.q)
        let up: Double = 1 - 2 * (lying[0] * lying[0] + lying[2] * lying[2])
        XCTAssertEqual(up, 0, accuracy: 0.01, "on its side")
        let lift: Double = knocks.map { ($0.event.y ?? 0) - street.y }.max() ?? 0
        XCTAssertGreaterThan(lift, 0.5, "it left the ground")
        let dx = (last.x ?? 0) - (street.x + street.fx * 12), dz = (last.z ?? 0) - (street.z + street.fz * 12)
        XCTAssertEqual((dx * dx + dz * dz).squareRoot(), 36.86, accuracy: 2, "and slid")
        XCTAssertEqual(toppled.count, 1)
        let fell = try XCTUnwrap(toppled.first?.tick)
        XCTAssertTrue((160...166).contains(fell), "the lamp went over on tick \(fell) (Node: 163)")
        XCTAssertEqual(toppled.first?.event.id, "lamp@60")
        XCTAssertEqual(toppled.first?.event.kind, "lamp")
        // (the bin struck at 17 m/s is a heavy enough blow to join the car's contacts, knocks.mjs, and a light
        // thing's strike is the sound bank's recorded cone, Node's at tick 64; the lamp's crash then takes the
        // crunch's other take, as the game's strikes take turns)
        XCTAssertEqual(thrown.map(\.tick), [firstTick], "the bin's strike heard")
        XCTAssertEqual(thrown.first?.event.layers?.map(\.clip), ["cone"])
        XCTAssertEqual(crashes.first?.tick, fell, "heard as the game hears it: a panel crash")
        XCTAssertEqual(crashes.first?.event.layers?.map(\.clip), ["crash-heavy", "crash-crunch-2", "crash-glass"])
        XCTAssertEqual(crashes.first?.event.speed ?? 0, 41.608, accuracy: 0.5)

        // a new drive: the bin stands where it stood and the lamp post is up again, and it all goes the same way
        core.reset()
        var again = 0, down = 0
        for _ in 0..<300 {
            core.step(.raw(throttle: 1, steer: 0, handbrake: 0, kickdown: false))
            for event in core.takeEvents() {
                if event.type == "knock" { again += 1 }
                if event.type == "topple" { down += 1 }
            }
        }
        XCTAssertEqual(again, knocks.count)
        XCTAssertEqual(down, 1)
    }

    /// A struck bin spills its trash (the game's knocks.mjs SPILL, drawn by knockables/spill-view.js):
    /// seven pieces come out with the blow, each told by its number on every tick it moves and once as
    /// it lies still, and SpillPieces keeps where each lies. Node's numbers through the same bridge
    /// calls: visionos/tests/spill.spec-node.mjs holds the pieces to the game's own view of its knocks.
    func testAStruckBinSpillsItsTrash() throws {
        let core = try makeCore()
        let street = Street(core)
        XCTAssertEqual(core.furnish(scenery: street.record(bins: [12])), 1)
        _ = core.takeEvents()
        func run() -> [(tick: Int, event: DriveEvent)] {
            var lines: [(tick: Int, event: DriveEvent)] = []
            for tick in 0..<500 {
                core.step(.raw(throttle: 1, steer: 0, handbrake: 0, kickdown: false))
                for event in core.takeEvents() where event.type == "spill" { lines.append((tick, event)) }
            }
            return lines
        }
        let lines = run()
        let firstTick = try XCTUnwrap(lines.first?.tick), lastTick = try XCTUnwrap(lines.last?.tick)
        print("spill: the bin's trash came out on tick \(firstTick), \(lines.count) piece lines until tick \(lastTick) (Node: 64, 1,622, 346)")
        XCTAssertEqual(firstTick, 64, "with the blow that throws the bin")
        let out = lines.filter { $0.tick == firstTick }.map(\.event)
        XCTAssertEqual(out.compactMap(\.index), Array(0..<7))
        XCTAssertEqual(out.compactMap(\.kind), ["spill-bag", "spill-cup", "spill-paper", "spill-box", "spill-cup", "spill-paper", "spill-cup"], "the game's SPILL kinds, in order")
        XCTAssertTrue((1540...1700).contains(lines.count), "\(lines.count) lines (Node: 1,622)")
        XCTAssertTrue((330...365).contains(lastTick), "the last piece stops on tick \(lastTick) (Node: 346)")
        XCTAssertTrue(lines.allSatisfy { $0.event.hide == nil }, "one bin's seven are far under the game's most")
        let first = try XCTUnwrap(out.first)
        XCTAssertEqual(first.x ?? 0, 75.13794351814968, accuracy: 1e-6)
        XCTAssertEqual(first.y ?? 0, 3.571392280800972, accuracy: 1e-6)
        XCTAssertEqual(first.z ?? 0, 141.0335913064109, accuracy: 1e-6)
        let q0 = try XCTUnwrap(first.q)
        XCTAssertEqual(q0[1], 0.16129644009140812, accuracy: 1e-9, "the bag's own turn as it leaves the bin")
        XCTAssertEqual(q0[3], 0.986906002825922, accuracy: 1e-9)

        var pieces = SpillPieces()
        var placed = 0
        for line in lines {
            let changes = pieces.take([line.event])
            placed += changes.placed.count
        }
        XCTAssertEqual(placed, lines.count, "each line places its piece")
        XCTAssertEqual(pieces.pieces.count, 7)
        XCTAssertTrue(pieces.pieces.values.allSatisfy(\.rest), "and every piece lies still")
        let bx = street.x + street.fx * 12, bz = street.z + street.fz * 12
        // (Node: each piece lies 29.8 to 47.7 m on, thrown with the bin)
        for (index, piece) in pieces.pieces {
            let off: Double = ((piece.x - bx) * (piece.x - bx) + (piece.z - bz) * (piece.z - bz)).squareRoot()
            XCTAssertTrue((27.0...51.0).contains(off), "piece \(index) lies \(off) m off")
            let m = piece.matrix
            XCTAssertEqual(Double(m.columns.3.x), piece.x, accuracy: 0.01)
            XCTAssertEqual(Double(m.columns.3.z), piece.z, accuracy: 0.01)
        }
        // a piece the knocks clear away goes
        var gone = DriveEvent(type: "spill")
        gone.hide = [3]
        let cleared = pieces.take([gone])
        XCTAssertEqual(cleared, SpillPieces.Changes(placed: [], hidden: [3]))
        XCTAssertNil(pieces.pieces[3])
        let twice = pieces.take([gone])
        XCTAssertEqual(twice, SpillPieces.Changes(), "once")

        // a new drive: the bin stands full again, and spills the same way
        core.reset()
        _ = core.takeEvents()
        let again = run()
        XCTAssertEqual(again.count, lines.count)
        XCTAssertEqual(again.first?.tick, firstTick)
        XCTAssertEqual(again.first?.event.x ?? 0, first.x ?? 0, accuracy: 1e-12)
    }

    /// Creeping into a lamp post 10 m ahead (under the 6 m/s a lamp breaks at) stops the cab
    /// against it: the post is a solid thing 0.16 m round.
    /// The Ferry Plaza market's stalls come apart as the game's knocks take them (ferry-stalls.js stallSource, a source of the
    /// knocks since Dec 24): the cab driven from 9 m in front of the first stall's table takes it apart, each part told as a
    /// knocked thing by its knock key. Node's numbers from the same bridge calls (visionos/.scratch/kit/stall.mjs, Jan 1).
    func testTheCabTakesAMarketStallApart() throws {
        let core = try makeCore()
        let walking = try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        XCTAssertEqual(walking, 1656)
        let game: JSValue = try XCTUnwrap(core.bridge.objectForKeyedSubscript("core"))
        let items = try XCTUnwrap(game.invokeMethod("stallItems", withArguments: [])?.toArray() as? [[String: Any]])
        XCTAssertEqual(items.count, 144, "twelve stalls' parts")
        let table = try XCTUnwrap(items.first { ($0["key"] as? String) == "stall:0:table" })
        let tx = try XCTUnwrap(table["x"] as? Double), tz = try XCTUnwrap(table["z"] as? Double)
        XCTAssertEqual(tx, 40.86715014350846, accuracy: 1e-9)
        XCTAssertEqual(tz, 81.34094083251227, accuracy: 1e-9)
        // (Node's own numbers for the start, 9 m in front of the table, so that the two engines start from the same bits)
        let x = 33.63781425920156, y = 3.1217951918904303, z = 86.70160335424151, heading = 0.9327476353728983
        XCTAssertEqual(((x - tx) * (x - tx) + (z - tz) * (z - tz)).squareRoot(), 9, accuracy: 1e-9)
        XCTAssertEqual(game.invokeMethod("ground", withArguments: [x, z])?.toDouble() ?? 0, y, accuracy: 1e-9)
        func run() -> [(tick: Int, event: DriveEvent)] {
            game.invokeMethod("placeCar", withArguments: [["x": x, "y": y, "z": z, "heading": heading, "speed": 0.0]])
            _ = core.takeEvents()
            var lines: [(tick: Int, event: DriveEvent)] = []
            for tick in 0..<600 {
                core.step(.raw(throttle: 0.5, steer: 0, handbrake: 0, kickdown: false))
                for event in core.takeEvents() where event.type == "knock" { lines.append((tick, event)) }
            }
            return lines
        }
        let lines = run()
        let firstTick = try XCTUnwrap(lines.first?.tick), lastTick = try XCTUnwrap(lines.last?.tick)
        print("market: the stall struck on tick \(firstTick), \(lines.count) part lines until tick \(lastTick) (Node: 78, 1,541, 453)")
        XCTAssertEqual(firstTick, 78)
        let struck: [String] = lines.filter { $0.tick == firstTick }.compactMap { $0.event.id }
        XCTAssertEqual(struck, ["stall:0:table"] + (0..<5).map { "stall:0:tray-\($0)" }, "the table and the trays on it")
        var ids: [String] = []
        for line in lines { if let id = line.event.id, !ids.contains(id) { ids.append(id) } }
        XCTAssertEqual(Set(ids), Set(["table", "tray-0", "tray-1", "tray-2", "tray-3", "tray-4", "crate-left-0", "crate-left-1", "crate-right-0", "crate-right-1", "canopy"].map { "stall:0:" + $0 }))
        XCTAssertTrue((1450...1650).contains(lines.count), "\(lines.count) lines (Node: 1,541)")
        XCTAssertTrue((430...480).contains(lastTick), "the last part, the canopy, stops on tick \(lastTick) (Node: 453; the rest by 221)")
        let first = try XCTUnwrap(lines.first?.event)
        XCTAssertEqual(first.kind, "stall-table")
        XCTAssertEqual(first.x ?? 0, 40.870902361848515, accuracy: 1e-6)
        XCTAssertEqual(first.y ?? 0, 3.0605487340474498, accuracy: 1e-6)
        XCTAssertEqual(first.z ?? 0, 81.33816286940032, accuracy: 1e-6)
        XCTAssertEqual(first.q ?? [], [0, 0, 0, 1], "the drawn table stands at its stall's turn already: no turn past it as it comes loose")
        var lastOf: [String: DriveEvent] = [:]
        for line in lines { if let id = line.event.id { lastOf[id] = line.event } }
        XCTAssertTrue(lastOf.values.allSatisfy { $0.rest == true }, "every part lies still at the end")
        // (Node: the table lies 14.7 m from where it stood, the crates 4.2 to 6.3 m)
        let tableOff: Double = {
            let e = lastOf["stall:0:table"]
            let dx = (e?.x ?? 0) - tx, dz = (e?.z ?? 0) - tz
            return (dx * dx + dz * dz).squareRoot()
        }()
        XCTAssertEqual(tableOff, 14.702, accuracy: 0.5)
        // a new drive stands the stall again, struck the same way
        core.reset()
        _ = core.takeEvents()
        let again = run()
        XCTAssertEqual(again.count, lines.count)
        XCTAssertEqual(again.first?.tick, firstTick)
        XCTAssertEqual(again.first?.event.x ?? 0, first.x ?? 0, accuracy: 1e-12)
    }

    /// The cab driven at the bike-share station by Pier 27 (bike-share-layer.js since Dec 24: each bike a thing of the knocks, the row
    /// of docks one that takes the bikes still in it along): the three bikes it meets come loose first, then the row and the rest, each
    /// told until it lies still, and a new drive stands the station again. Numbers from the same calls through the Node bridge
    /// (visionos/.scratch/kit/bike.mjs; bike-share.spec-node.mjs holds the strike to the game's own knocks).
    func testTheCabScattersABikeShareStation() throws {
        let core = try makeCore()
        let walking = try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        XCTAssertEqual(walking, 1656)
        let game: JSValue = try XCTUnwrap(core.bridge.objectForKeyedSubscript("core"))
        let station = "bike-share/d82d9e94-bb62-4001-b6ad-50603199554d"
        // (9 m in front of the row, heading at it: Node's own numbers, so that the two engines start from the same bits)
        let x = -755.2597210950792, y = 3.279772155399045, z = -997.0785807413265, heading = 0.736323
        XCTAssertEqual(game.invokeMethod("ground", withArguments: [x, z])?.toDouble() ?? 0, y, accuracy: 1e-9)
        func run() -> [(tick: Int, event: DriveEvent)] {
            game.invokeMethod("placeCar", withArguments: [["x": x, "y": y, "z": z, "heading": heading, "speed": 0.0]])
            _ = core.takeEvents()
            var lines: [(tick: Int, event: DriveEvent)] = []
            var speed: Double = 0
            var struck = false
            for tick in 0..<400 {
                // (on at the row until something comes loose, then braked to a stop short of the pier's edge)
                let throttle: Double = !struck ? 0.3 : speed > 0.3 ? -1 : 0
                let frame = core.step(.raw(throttle: throttle, steer: 0, handbrake: 0, kickdown: false))
                speed = frame.speed
                for event in core.takeEvents() where event.type == "knock" {
                    lines.append((tick, event))
                    struck = true
                }
            }
            return lines
        }
        let lines = run()
        let firstTick = try XCTUnwrap(lines.first?.tick), lastTick = try XCTUnwrap(lines.last?.tick)
        print("bike share: the station struck on tick \(firstTick), \(lines.count) lines until tick \(lastTick) (Node: 92, 809, 214)")
        XCTAssertEqual(firstTick, 92)
        let struck: [String] = lines.filter { $0.tick == firstTick }.compactMap { $0.event.id }
        XCTAssertEqual(struck, ["bike_04", "bike_05", "bike_06"].map { station + "/" + $0 }, "the three bikes the cab meets first")
        var ids: [String] = []
        for line in lines { if let id = line.event.id, !ids.contains(id) { ids.append(id) } }
        // (Xcode 16 could not type-check the list as one expression: built a bike at a time)
        var every: Set<String> = [station]
        for n in 0...10 {
            let pad: String = n < 10 ? "0" : ""
            let bike: String = station + "/bike_" + pad + String(n)
            every.insert(bike)
        }
        XCTAssertEqual(Set(ids), every, "the row and every bike in it")
        XCTAssertTrue((760...860).contains(lines.count), "\(lines.count) lines (Node: 809)")
        XCTAssertTrue((200...230).contains(lastTick), "the last one stops on tick \(lastTick) (Node: 214)")
        let first = try XCTUnwrap(lines.first?.event)
        XCTAssertEqual(first.kind, "share-bike")
        XCTAssertEqual(first.x ?? 0, -749.5159380926101, accuracy: 1e-6)
        XCTAssertEqual(first.y ?? 0, 3.734901626736201, accuracy: 1e-6)
        XCTAssertEqual(first.z ?? 0, -1004.0113671715944, accuracy: 1e-6)
        // (the drawn bike stands at its whole turn already, the station's yaw and its kerb's tilt: barely turned past it as it comes loose)
        let q = first.q ?? []
        XCTAssertEqual(q.count, 4)
        XCTAssertEqual(q.last ?? 0, 0.9999998943543156, accuracy: 1e-9)
        var lastOf: [String: DriveEvent] = [:]
        for line in lines { if let id = line.event.id { lastOf[id] = line.event } }
        XCTAssertTrue(lastOf.values.allSatisfy { $0.rest == true }, "everything lies still at the end")
        // a new drive stands the station again, struck the same way
        core.reset()
        _ = core.takeEvents()
        let again = run()
        XCTAssertEqual(again.count, lines.count)
        XCTAssertEqual(again.first?.tick, firstTick)
        XCTAssertEqual(again.first?.event.x ?? 0, first.x ?? 0, accuracy: 1e-12)
    }

    /// Hillstone's terrace tables, the café patio sets the game's patio layer stands by the course (patio-layer.js's source of the
    /// knockables): the cab driven onto the terrace knocks them over, each told where it lies as the layer draws it.
    func testTheCabKnocksOverHillstonesTables() throws {
        let core = try makeCore()
        let walking = try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        XCTAssertEqual(walking, 1656)
        let game: JSValue = try XCTUnwrap(core.bridge.objectForKeyedSubscript("core"))
        // (8 m in from course metre 1754, heading at the fifth table: Node's own numbers, so that the two engines start from the same bits)
        let x = -970.6067235570096, y = 3.3704864271376738, z = -1178.602417096858, heading = -2.581575
        XCTAssertEqual(game.invokeMethod("ground", withArguments: [x, z])?.toDouble() ?? 0, y, accuracy: 1e-9)
        func run() -> [(tick: Int, event: DriveEvent)] {
            game.invokeMethod("placeCar", withArguments: [["x": x, "y": y, "z": z, "heading": heading, "speed": 0.0]])
            _ = core.takeEvents()
            var lines: [(tick: Int, event: DriveEvent)] = []
            var speed: Double = 0
            var struck = false
            for tick in 0..<400 {
                // (on at the table until something goes over, then braked to a stop)
                let throttle: Double = !struck ? 0.35 : speed > 0.3 ? -1 : 0
                let frame = core.step(.raw(throttle: throttle, steer: 0, handbrake: 0, kickdown: false))
                speed = frame.speed
                for event in core.takeEvents() where event.type == "knock" {
                    lines.append((tick, event))
                    struck = true
                }
            }
            return lines
        }
        let lines = run()
        let firstTick = try XCTUnwrap(lines.first?.tick), lastTick = try XCTUnwrap(lines.last?.tick)
        print("patios: Hillstone's table struck on tick \(firstTick), \(lines.count) lines until tick \(lastTick) (Node: 196, 220, 351)")
        XCTAssertEqual(firstTick, 196)
        let struck: [String] = lines.filter { $0.tick == firstTick }.compactMap { $0.event.id }
        XCTAssertEqual(struck, ["hillstone-table-4"], "the table the cab was driven at")
        var ids: [String] = []
        for line in lines { if let id = line.event.id, !ids.contains(id) { ids.append(id) } }
        XCTAssertEqual(ids, ["hillstone-table-4", "hillstone-table-5"], "and the one beside it")
        XCTAssertTrue((200...240).contains(lines.count), "\(lines.count) lines (Node: 220)")
        XCTAssertTrue((330...370).contains(lastTick), "the last one stops on tick \(lastTick) (Node: 351)")
        let first = try XCTUnwrap(lines.first?.event)
        XCTAssertEqual(first.kind, "bistro-set")
        XCTAssertEqual(first.x ?? 0, -984.3296894789362, accuracy: 1e-6)
        XCTAssertEqual(first.y ?? 0, 3.64, accuracy: 1e-6)
        XCTAssertEqual(first.z ?? 0, -1156.7161315619876, accuracy: 1e-6)
        var lastOf: [String: DriveEvent] = [:]
        for line in lines { if let id = line.event.id { lastOf[id] = line.event } }
        XCTAssertTrue(lastOf.values.allSatisfy { $0.rest == true }, "both lie still at the end")
        // a new drive stands the tables again, knocked over the same way
        core.reset()
        _ = core.takeEvents()
        let again = run()
        XCTAssertEqual(again.count, lines.count)
        XCTAssertEqual(again.first?.tick, firstTick)
        XCTAssertEqual(again.first?.event.x ?? 0, first.x ?? 0, accuracy: 1e-12)
    }

    func testALampPostStopsASlowCab() throws {
        let core = try makeCore()
        let street = Street(core)
        XCTAssertEqual(core.furnish(scenery: street.record(lamps: [10])), 1)
        var hits: [(tick: Int, speed: Double)] = [], toppled = 0
        for tick in 0..<600 {
            core.step(.raw(throttle: 0.12, steer: 0, handbrake: 0, kickdown: false))
            for event in core.takeEvents() {
                if event.type == "hit" { hits.append((tick, event.speed ?? 0)) }
                if event.type == "topple" { toppled += 1 }
            }
        }
        XCTAssertEqual(toppled, 0)
        XCTAssertEqual(hits.map(\.tick), [175])
        XCTAssertEqual(hits.first?.speed ?? 0, 5.220, accuracy: 1e-2)
        XCTAssertEqual(core.frame.speed, 0, accuracy: 1e-6, "held against the post")
        XCTAssertEqual(street.along(core.frame), 7.64, accuracy: 0.01, "its nose at the post")
    }

    /// A street lamp the cab broke goes over as the web game draws it (waterfront/falling-lamps.js):
    /// the numbers are that module's own, stepped in Node (visionos/tests/furnishings.spec-node.mjs).
    func testABrokenLampPostGoesOverAsTheGameDrawsIt() {
        XCTAssertEqual(LampFall.rest, 0.49 * Double.pi, accuracy: 1e-12)
        XCTAssertEqual(LampFall.rest, 1.53938, accuracy: 1e-5)
        XCTAssertEqual(LampFall.seconds, 0.704489, accuracy: 1e-6)
        let want = [0.1625, 0.45, 0.8625, 1.4, 1.53938, 1.53938]
        for (i, angle) in want.enumerated() {
            XCTAssertEqual(LampFall.angle(age: Double(i + 1) / 6), angle, accuracy: 1e-5, "\(i + 1) sixths of a second after the strike")
        }
        XCTAssertEqual(LampFall.angle(age: 0), 0)
        XCTAssertEqual(LampFall.angle(age: -1), 0)
        XCTAssertEqual(LampFall.angle(0), 0)
        XCTAssertEqual(LampFall.angle(1), LampFall.rest, accuracy: 1e-12, "down")
        XCTAssertEqual(LampFall.angle(2), LampFall.rest, accuracy: 1e-12, "and it stays down")
        XCTAssertEqual(LampFall.angle(0.5), LampFall.angle(age: LampFall.seconds / 2), accuracy: 1e-12)
        var last = -1.0
        for i in 0...30 {
            let a = LampFall.angle(Double(i) / 30)
            XCTAssertGreaterThan(a, last, "always further over")
            last = a
        }
        XCTAssertGreaterThan(LampFall.angle(0.9) - LampFall.angle(0.8), LampFall.angle(0.2) - LampFall.angle(0.1), "ever faster")
    }

    /// A "knock" event as the bridge writes it, and the sound fields beside the others.
    func testAKnockEventReadsWhereTheThingIsNow() throws {
        let text = "[{\"type\":\"knock\",\"id\":\"bench@1.0,2.0\",\"kind\":\"bench\",\"x\":1.5,\"y\":3.25,\"z\":-2,\"q\":[0.6,0,-0.8,0],\"rest\":false},"
            + "{\"type\":\"knock\",\"id\":\"bench@1.0,2.0\",\"kind\":\"bench\",\"x\":2,\"y\":3,\"z\":-2.5,\"q\":[0.6,0,-0.8],\"rest\":true},"
            + "{\"type\":\"sound\",\"kind\":\"curb\",\"sub\":\"climb\",\"gain\":0.5,\"pan\":-0.25,\"behind\":true,\"layers\":[{\"clip\":\"kerb-climb-1\",\"gain\":0.4,\"rate\":1.1,\"delay\":0}]}]"
        let events = try JSONDecoder().decode([DriveEvent].self, from: Data(text.utf8))
        XCTAssertEqual(events.count, 3)
        XCTAssertEqual(events[0].id, "bench@1.0,2.0")
        XCTAssertEqual(events[0].y, 3.25)
        XCTAssertEqual(events[0].q, [0.6, 0, -0.8, 0], "the body's turn past the thing's own")
        XCTAssertEqual(events[0].rest, false)
        XCTAssertNil(events[1].q, "a turn that is not four numbers reads as absent")
        XCTAssertEqual(events[1].rest, true)
        XCTAssertEqual(events[2].sub, "climb")
        XCTAssertEqual(events[2].gain, 0.5)
        XCTAssertEqual(events[2].pan, -0.25)
        XCTAssertEqual(events[2].behind, true)
        XCTAssertEqual(events[2].layers, [SoundLayer(clip: "kerb-climb-1", gain: 0.4, rate: 1.1, delay: 0)])
        XCTAssertNil(events[2].y)
    }
}
