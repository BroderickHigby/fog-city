import XCTest
import simd
import JavaScriptCore
@testable import FogCityDriveKit

/// The opening race's fans in the kit: the cast's record (export-fans.mjs, from the game's own
/// fans-city.mjs, fans-view.js member and near-bodies.js lookLike) decodes with every fan's look; the
/// game's own selection and poses under Apple's JavaScript engine draw the fans Node draws
/// (visionos/tools/export-reference.mjs, reference-fans.json); and FanFigure puts the pieces the
/// game's own Figures.person puts for them, which the app can place.
final class FanTests: XCTestCase {
    struct Reference: Decodable {
        struct Race: Decodable { var rivals: Int; var seed: Int; var ticks: Int; var every: Int; var rows: Int }
        struct Info: Decodable {
            struct Setting: Decodable { var budget: Int; var reach: Double }
            struct Row: Decodable {
                struct Joint: Decodable { var name: String; var size: Int }
                var head: [String]
                var body: [String]
                var joints: [Joint]
                var size: Int
            }
            var count: Int
            var view: Setting
            var palette: [[Double]]
            var parts: [String]
            var row: Row
            var card: FansRecord.Card
            var signs: [String]
        }
        struct Posed: Decodable { var row: [Double]; var pieces: [[Double]] }
        struct Sample: Decodable {
            var tick: Int
            var count: Int
            var sum: Double
            var rows: [[Double]]
            var pieces: [[[Double]]]?
            var extra: [Posed]?
        }
        var race: Race
        var count: Int
        var info: Info
        var before: Int
        var samples: [Sample]
        var switches: [String]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-fans.json")))
    }

    static let recordURL = Paths.resources.appendingPathComponent("embarcadero.fans.json")

    func record() throws -> FansRecord {
        try XCTUnwrap(FansRecord.decode(Data(contentsOf: Self.recordURL)), "the app's fans record decodes")
    }

    static func close(_ a: Double, _ b: Double, _ tolerance: Double = 1e-9) -> Bool { abs(a - b) <= tolerance * max(1, abs(b)) }

    /// The record is the game's cast as the core reads it: its count, its columns, a look for every
    /// fan, the view's card recipe and the slogans; the core's packed row is laid out as the kit reads it.
    func testTheRecordHoldsTheGamesCastAndItsLooks() throws {
        let ref = try reference(), record = try record()
        XCTAssertEqual(record.count, 1924, "the game's opening cast (fans-city.mjs openingFans)")
        XCTAssertEqual(record.count, ref.count)
        XCTAssertEqual(record.colours, ref.info.palette, "the looks' colours, as the core restores them")
        XCTAssertEqual(record.signs, ref.info.signs)
        XCTAssertEqual(record.signs.count, 16)
        XCTAssertEqual(record.card, ref.info.card, "the card the view draws and holds")
        XCTAssertEqual(record.view.full.budget, 60)
        XCTAssertEqual(record.view.full.reach, 132)
        XCTAssertEqual(record.view.light.budget, 32)
        XCTAssertEqual(record.view.light.reach, 83)
        XCTAssertEqual(ref.info.view.budget, record.view.full.budget, "the reference draws the full view")
        XCTAssertEqual(record.actions, ["wave", "cheer", "clap", "airGuitar", "point", "raiseRoof", "sign"])
        let looks = (0..<record.count).compactMap { record.look(of: $0) }
        XCTAssertEqual(looks.count, record.count, "every fan has a look")
        XCTAssertNil(record.look(of: record.count))
        XCTAssertTrue(looks.allSatisfy { (0...3).contains($0.style) })
        // (near-bodies.js lookLike: a fan's look is its outfit's, outfit-looks.mjs, which wears no shorts, or its print's)
        XCTAssertTrue(looks.contains { $0.print } && looks.contains { $0.skirt } && looks.contains { $0.shortSleeve }, "prints, skirts and short sleeves among them")
        XCTAssertFalse(looks.contains { $0.shorts }, "no outfit wears shorts")
        let holders = record.fans.filter { $0[record.columns.firstIndex(of: "sign")!] >= 0 }
        XCTAssertGreaterThan(holders.count, 40, "the sign holders")
        XCTAssertEqual(FanPart.allCases.map(\.name), ref.info.parts, "the shapes in the core's order")
        XCTAssertEqual(ref.info.row.size, FanInSight.width)
        XCTAssertEqual(ref.info.row.head, ["fan", "x", "y", "z", "heading", "card", "cardX", "cardY", "cardZ", "cardYaw", "cardRoll", "distance"])
        XCTAssertEqual(ref.info.row.body, ["H", "girth", "torso", "headR", "ankleY", "footLen"])
        XCTAssertEqual(ref.info.row.joints.map(\.name), ["P", "Rp", "Rc", "Rh", "hipL", "hipR", "neck", "shL", "shR", "head", "elL", "elR", "wrL", "wrR", "knL", "knR", "anL", "anR", "toL", "toR"])
        XCTAssertEqual(ref.info.row.joints.map(\.size), [3, 9, 9, 9] + Array(repeating: 3, count: 16))
        XCTAssertNil(FansRecord.decode(Data("{\"format\":\"fog-city-vision-fans\",\"formatVersion\":2}".utf8)), "another version is not read")
    }

    /// A packed row reads as the core wrote it, and back (an unfinished row is left out).
    func testThePackedRowsReadAsTheCoreWroteThem() throws {
        let ref = try reference()
        let row = try XCTUnwrap(ref.samples.first?.rows.first)
        let fans = FanInSight.fans(packed: row + row + Array(row.prefix(40)))
        XCTAssertEqual(fans.count, 2)
        let fan = try XCTUnwrap(fans.first)
        XCTAssertEqual(fan.row, row, "every number in its place")
        XCTAssertEqual(fan.fan, Int(row[0]))
        XCTAssertEqual(fan.body.H, row[12])
        XCTAssertEqual(fan.joints.P, SIMD3(row[18], row[19], row[20]))
        XCTAssertEqual(fan.joints.toR, SIMD3(row[93], row[94], row[95]))
        XCTAssertGreaterThan(fan.body.H, 1.5)
        XCTAssertLessThan(fan.body.H, 1.95, "member's heights: 1.54 to 1.92 m")
        // (the card: yaw about the vertical, then roll about the card's own axis, as three's YXZ)
        var held = fan
        held.cardYaw = 0.4; held.cardRoll = -0.2
        let q = held.cardTurn
        let m = simd_double3x3(q)
        let ry = simd_double3x3(simd_quatd(angle: 0.4, axis: SIMD3(0, 1, 0))), rz = simd_double3x3(simd_quatd(angle: -0.2, axis: SIMD3(0, 0, 1)))
        let want = ry * rz
        for c in 0..<3 { for r in 0..<3 { XCTAssertEqual(m[c][r], want[c][r], accuracy: 1e-12) } }
    }

    /// FanFigure puts what the game's own Figures.person puts for the same fan (the reference ran
    /// figures.js itself on the rows the core drew), piece for piece: the shape, the look's colour,
    /// the basis and the place; for fans in every kind of look the cast has.
    func testTheFigureIsPutAsTheGamesPersonPutsIt() throws {
        let ref = try reference(), record = try record()
        var posed: [(row: [Double], pieces: [[Double]])] = []
        for sample in ref.samples {
            if let pieces = sample.pieces { posed += zip(sample.rows, pieces).map { (row: $0, pieces: $1) } }
            posed += (sample.extra ?? []).map { (row: $0.row, pieces: $0.pieces) }
        }
        XCTAssertGreaterThanOrEqual(posed.count, 12)
        XCTAssertEqual(Set(ref.switches), ["print", "shortSleeve", "skirt", "style0", "style1", "style2", "style3"], "fans in every look the cast has")
        var worst = 0.0, pieces = 0
        for (row, theirs) in posed {
            let fan = try XCTUnwrap(FanInSight.fans(packed: row).first)
            let look = try XCTUnwrap(record.look(of: fan.fan))
            let ours = FanFigure.pieces(fan, look: look)
            XCTAssertEqual(ours.count, theirs.count, "fan \(fan.fan): as many pieces as person puts")
            for (a, b) in zip(ours, theirs) {
                XCTAssertEqual(a.part.rawValue, Int(b[0]), "fan \(fan.fan): the shape")
                XCTAssertEqual(a.colour, Int(b[1]), "fan \(fan.fan): the colour")
                let numbers = [a.x.x, a.x.y, a.x.z, a.y.x, a.y.y, a.y.z, a.z.x, a.z.y, a.z.z, a.p.x, a.p.y, a.p.z]
                for (u, v) in zip(numbers, b.dropFirst(2)) { worst = max(worst, abs(u - v)) }
                pieces += 1
            }
        }
        print("fan figures: \(posed.count) fans, \(pieces) pieces, worst difference from the game's person \(worst)")
        XCTAssertLessThan(worst, 1e-12, "the same arithmetic as figures.js")
    }

    /// Each piece as RealityKit places it (a turn, a scale along the shape's axes, a place) is the
    /// matrix the game's Figures.put writes. Every basis is right-handed today: figures.js's limb
    /// was mirrored until PR 373 made it Z = X x u (a basis handed the other way would be drawn with
    /// its Z turned round).
    func testAPieceIsPlacedAsTheGamesMatrixDrawsIt() throws {
        let ref = try reference(), record = try record()
        var limbs = 0, others = 0
        for sample in ref.samples {
            for row in sample.rows.prefix(3) {
                let fan = try XCTUnwrap(FanInSight.fans(packed: row).first)
                let look = try XCTUnwrap(record.look(of: fan.fan))
                for piece in FanFigure.pieces(fan, look: look) {
                    let placed = piece.placement
                    let r = simd_double3x3(placed.rotation)
                    XCTAssertEqual(simd_determinant(r), 1, accuracy: 1e-9, "a turn")
                    let x = r.columns.0 * placed.scale.x, y = r.columns.1 * placed.scale.y, z = r.columns.2 * placed.scale.z
                    let mirrored = simd_dot(simd_cross(piece.x, piece.y), piece.z) < 0
                    XCTAssertFalse(mirrored, "\(piece.part): no piece is mirrored (figures.js limb's basis is right-handed)")
                    if piece.part == .limb { limbs += 1 } else { others += 1 }
                    for (a, b) in [(x, piece.x), (y, piece.y), (z, mirrored ? -piece.z : piece.z), (placed.translation, piece.p)] {
                        XCTAssertLessThan(simd_length(a - b), 1e-9, "\(piece.part)")
                    }
                }
            }
        }
        XCTAssertGreaterThan(limbs, 100)
        XCTAssertGreaterThan(others, 100)
    }

    /// The game's selection and poses under JavaScriptCore draw the fans Node drew: none before the
    /// race, then every 150th tick of the race with the game's test driver the same fans in the same
    /// order, posed the same (JavaScriptCore's Math may differ from V8's in a last bit).
    func testTheFansReplayInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let text = try String(contentsOf: Self.recordURL, encoding: .utf8)
        XCTAssertEqual(core.cheer(fans: text), ref.count)
        XCTAssertEqual(core.fans, 1924)
        XCTAssertEqual(core.fanPoses().count, ref.before, "a free drive: no one cheers")
        _ = try core.startRace(rivals: ref.race.rivals, seed: ref.race.seed)
        var frame = core.frame, sample = 0, worst = 0.0, worstSum = 0.0
        var firstDifferent: Int?
        for tick in 0..<ref.race.ticks {
            frame = core.step(frame.finished ? .assist(cruise: 0, gas: 0, brake: 1, lane: 0) : .driver())
            _ = core.takeEvents()
            guard tick % ref.race.every == 0, sample < ref.samples.count else { continue }
            let want = ref.samples[sample]
            sample += 1
            XCTAssertEqual(want.tick, tick)
            let fans = core.fanPoses()
            XCTAssertEqual(fans.count, want.count, "tick \(tick): as many fans drawn")
            for (fan, row) in zip(fans, want.rows) {
                XCTAssertEqual(fan.fan, Int(row[0]), "tick \(tick): the same fan, in the same order")
                for (a, b) in zip(fan.row, row) {
                    worst = max(worst, abs(a - b))
                    if !Self.close(a, b), firstDifferent == nil { firstDifferent = tick }
                }
            }
            let sum = fans.reduce(0.0) { $0 + $1.row.reduce(0, +) }
            worstSum = max(worstSum, abs(sum - want.sum) / max(1, abs(want.sum)))
        }
        XCTAssertEqual(sample, ref.samples.count)
        print("JSC fans replay: \(ref.samples.count) samples of \(ref.samples.first?.count ?? 0) fans; worst row difference \(worst), worst sum difference \(worstSum), first tick past 1e-9 \(firstDifferent.map { "\($0)" } ?? "none")")
        XCTAssertNil(firstDifferent, "the same poses as Node's")
        XCTAssertLessThan(worstSum, 1e-9, "every fan drawn, not only the first rows")
    }

    /// The loop hands the app the fans while the race cheers, a new reading each tick, and none in a
    /// free drive.
    func testTheLoopCarriesTheFansInTheRaceOnly() throws {
        let display = 1.0 / 90, eye = SIMD3<Double>(-0.37, 1.155, 0.855)
        let text = try String(contentsOf: Self.recordURL, encoding: .utf8)
        let free = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        free.cheer(fans: text)
        let drive = DriveLoop(core: free, slice: try SliceData.load(Paths.slice), eye: eye, plan: .cruise)
        for _ in 0..<30 { XCTAssertTrue(drive.update(dt: display, inputs: DriveLoop.Inputs()).fans.isEmpty, "a free drive draws no fans") }
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        core.cheer(fans: text, light: true)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: eye, plan: .race(rivals: 3, seed: 7))
        loop.autodrive = true
        var reads = Set<Int>(), most = 0
        for _ in 0..<Int(4 / display) {
            let out = loop.update(dt: display, inputs: DriveLoop.Inputs())
            reads.insert(out.fansRead)
            most = max(most, out.fans.count)
            XCTAssertTrue(out.fans.allSatisfy { $0.distance <= 83 }, "the light view's reach")
            XCTAssertTrue(zip(out.fans, out.fans.dropFirst()).allSatisfy { $0.distance <= $1.distance }, "the nearest first")
        }
        XCTAssertEqual(most, 32, "the light view's budget at the grid")
        XCTAssertGreaterThan(reads.count, 150, "read after each tick")
    }

    /// What the fans add to a race tick with three rivals, in the full view and the light one (the
    /// core picking and posing them; JSC_useJIT=false runs it as the headset's apps run it), and
    /// what putting the pieces of those it posed costs the drawing side.
    func testARaceTickWithTheFansTiming() throws {
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        let text = try String(contentsOf: Self.recordURL, encoding: .utf8), record = try record()
        let looks = (0..<record.count).map { record.look(of: $0) }
        for light in [false, true] {
            let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
            core.cheer(fans: text, light: light)
            try core.startRace(rivals: 3, seed: 1)
            for _ in 0..<400 { core.step(.driver()) }
            _ = core.takeEvents()
            var ticks: [Double] = [], figures: [Double] = [], drawn = 0, pieces = 0
            for _ in 0..<600 {
                let t0 = DispatchTime.now().uptimeNanoseconds
                core.step(.driver())
                _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
                _ = core.rivalPoses(alpha: 0.5)
                _ = core.takeEvents()
                let fans = core.fanPoses()
                let t1 = DispatchTime.now().uptimeNanoseconds
                for fan in fans { if let look = looks[fan.fan] { pieces += FanFigure.pieces(fan, look: look).count } }
                let t2 = DispatchTime.now().uptimeNanoseconds
                ticks.append(Double(t1 - t0) / 1e6)
                figures.append(Double(t2 - t1) / 1e6)
                drawn += fans.count
            }
            ticks.sort(); figures.sort()
            let median = ticks[ticks.count / 2], p99 = ticks[ticks.count * 99 / 100]
            print("JSC race tick with the fans, 3 rivals, \(light ? "light" : "full") view (JIT \(jit)): median \(String(format: "%.3f", median)) ms, p99 \(String(format: "%.3f", p99)) ms; \(drawn / ticks.count) fans a tick, their pieces put in \(String(format: "%.3f", figures[figures.count / 2])) ms median (\(pieces / max(1, drawn)) a fan)")
            XCTAssertEqual(core.frame.racePhase, .racing)
            XCTAssertGreaterThan(drawn, 0, "fans along the course")
        }
    }

    /// The scene's fan shapes are the game's Figures: a node for each shape, one part each, white
    /// in the game's finish, coloured by a palette picture (export-scene.mjs).
    func testTheSceneHasTheGamesFigureShapes() throws {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene") }
        let view = try XCTUnwrap(try SceneManifest.load(url).race?.fans, "the scene carries the fans")
        XCTAssertEqual(view.file, "fans.fcm")
        XCTAssertEqual(view.record, "embarcadero.fans.json")
        XCTAssertEqual(view.parts, FanPart.allCases.map(\.name))
        XCTAssertEqual(view.roughness, 0.82)
        XCTAssertEqual(view.hairRoughness, 0.6)
        XCTAssertEqual(view.triangles["limb"], 42, "figures.js's seven-sided tube in three rings, fullest below the joint")
        let path = Paths.scene.appendingPathComponent(view.file)
        guard FileManager.default.fileExists(atPath: path.path) else { throw XCTSkip("the scene's files are not exported") }
        let file = try FCMeshFile(contentsOf: path)
        XCTAssertEqual(file.header.nodes.map(\.name), view.parts)
        XCTAssertTrue(file.header.nodes.allSatisfy { $0.parts.count == 1 }, "one part a shape")
        for node in file.header.nodes { XCTAssertEqual(node.parts[0].indexCount / 3, view.triangles[node.name], node.name) }
        XCTAssertEqual(file.header.materials.map(\.name), ["fan", "fan-hair"])
        XCTAssertEqual(file.header.materials.map { $0.roughness ?? -1 }, [0.82, 0.6])
        XCTAssertTrue(file.header.materials.allSatisfy { $0.baseTex == 0 }, "the vertex colours' palette")
        for node in file.header.nodes {
            XCTAssertEqual(node.parts[0].material, FanPart.allCases.first { $0.name == node.name }?.isHair == true ? 1 : 0, "\(node.name)'s finish")
        }
    }
}
