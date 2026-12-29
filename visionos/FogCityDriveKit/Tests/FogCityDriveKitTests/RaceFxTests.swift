import XCTest
import JavaScriptCore
import simd
@testable import FogCityDriveKit

/// The race's own effects as the web game makes them (waterfront/race/fx.js, run by the drive core:
/// visionos/core/race-fx.mjs; visionos/tests/race-fx.spec-node.mjs holds the core to an untouched
/// createRaceFx over a whole race, to the bit). Here: the layout the bundle packs, a reading read
/// out, the reference race's effects under JavaScriptCore against Node's readings, and what the
/// kit draws from a reading against what the game's own views drew from it
/// (Fixtures/reference-race-fx.json): the smoke's quads, the rubber's bands, the sparks' streaks
/// and the flames' parts; the pictures, and the loop handing the readings over.
final class RaceFxTests: XCTestCase {
    struct Reference: Decodable {
        struct Race: Decodable { var rivals: Int; var seed: Int; var ticks: Int; var limitTicks: Int; var viewQuads: Int }
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Car: Decodable { var x: Double; var y: Double; var z: Double; var heading: Double }
        /// The first quads of one of the game's smoke meshes, whole (4 corners a quad; colour: r, g, b, alpha).
        struct Drawn: Decodable { var quads: Int; var position: [Double]; var normal: [Double]; var uv: [Double]; var color: [Double] }
        struct Mark: Decodable { var at: Int; var matrix: [Double]; var born: Double; var strength: Double }
        struct Spark: Decodable { var matrix: [Double]; var colour: [Double] }
        struct Flame: Decodable {
            struct Part: Decodable { var kind: String; var position: [Double]; var scale: [Double]; var opacity: Double? }
            var position: [Double]
            var rotationY: Double
            var parts: [Part]
        }
        struct Flames: Decodable { var player: Flame?; var dax: Flame? }
        struct View: Decodable {
            var tick: Int
            var shows: [String]
            var packed: [Double]
            var eye: [Double]
            var car: Car
            var own: Drawn
            var rest: Drawn
            var marks: [Mark]
            var laid: Int
            var sparks: [Spark]
            var flames: Flames
        }
        var source: String
        var info: RaceFx.Info
        var race: Race
        var eye: Double
        var script: [Step]
        var ticks: Int
        var readings: [[Double]]
        var views: [View]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-race-fx.json")))
    }

    func look() throws -> SceneManifest.RaceFxShapes {
        try XCTUnwrap(SceneManifest.load(Paths.scene.appendingPathComponent("scene.json")).raceFx, "the scene carries the race's effects")
    }

    /// A tick of the reference's script (export-reference.mjs raceFxCall): the pad with its left
    /// shoulder (NOS) as the seventh number, the keys, the race's test driver.
    static func input(_ call: [Double]) -> DriveInput {
        switch Int(call[0]) {
        case 0: return .pad(stickX: call[1], rt: call[2], lt: call[3], rb: call[4], rs: Int(call[5]) & 1 != 0, lb: call.count > 6 && call[6] > 0.5, a: Int(call[5]) & 2 != 0, b: Int(call[5]) & 4 != 0)
        case 4: return .driver(boost: call[1] != 0)
        default: return DriveCoreTests.input(call)
        }
    }

    /// The game's views write Float32 arrays: a number the kit works out in doubles, as a Float, is
    /// the game's to within a step or two of a Float at its size (Swift's and V8's sin, cos and pow
    /// may differ in their last bit).
    static func assertNear(_ got: Float, _ want: Double, _ message: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) {
        let w = Float(want)
        XCTAssertEqual(got, w, accuracy: max(2 * w.ulp, 1e-6), message(), file: file, line: line)
    }

    func testTheLayoutIsTheBundles() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let free = try XCTUnwrap(core.raceFxInfo())
        XCTAssertFalse(free.on, "a free drive has none of the race's effects")
        let nothing = try XCTUnwrap(core.raceFx())
        XCTAssertTrue(nothing.puffs.isEmpty && nothing.marks.isEmpty && nothing.sparks.isEmpty)
        XCTAssertNil(nothing.player)
        XCTAssertNil(nothing.dax)
        try core.startRace(rivals: 3, seed: 5)
        let info = try XCTUnwrap(core.raceFxInfo())
        XCTAssertTrue(info.on)
        XCTAssertEqual(info.head, RaceFx.head)
        XCTAssertEqual(info.smokeRow, RaceFx.smokeRow)
        XCTAssertEqual(info.skidRow, RaceFx.skidRow)
        XCTAssertEqual(info.sparkRow, RaceFx.sparkRow)
        XCTAssertEqual(info.flameRow, RaceFx.flameRow)
        XCTAssertEqual(info.source, "waterfront/race/fx.js")
        XCTAssertEqual(info, try reference().info)
    }

    func testAReadingReadsOut() throws {
        let puff: [Double] = [1, 1, 10, 2.5, -30, 1.2, 1.6, 0.4, 0.7, 3, 1, 0.6, -0.8]
        let mark: [Double] = [5, 0.18, 6, 0, 0, 1, 0.9, 0.24, 0.7, 12.5]
        let spark: [Double] = [1, 2, 3, 4, 5, 6, 0.1, 0.4, 2]
        // (built a part at a time: as one sum of literals the compiler gave up on its types)
        var packed: [Double] = [1, 1, 1, 1, 13.25]
        packed += puff
        packed += mark
        packed += spark
        let player: [Double] = [2, 7, 8, 9, 0.5, 0.9], dax: [Double] = [0, 0, 0, 0, 0, 0]
        packed += player
        packed += dax
        let fx = try XCTUnwrap(RaceFx(packed: packed))
        XCTAssertTrue(fx.cleared)
        XCTAssertEqual(fx.now, 13.25)
        XCTAssertEqual(fx.puffs, [RaceFx.Puff(own: true, spray: true, position: SIMD3(10, 2.5, -30), size: 1.2, width: 1.6, alpha: 0.4, rot: 0.7, shape: 3, flip: true, dirx: 0.6, dirz: -0.8)])
        XCTAssertEqual(fx.marks, [RaceFx.Mark(position: SIMD3(5, 0.18, 6), along: SIMD3(0, 0, 1), length: 0.9, width: 0.24, strength: 0.7, born: 12.5)])
        XCTAssertEqual(fx.sparks, [RaceFx.Spark(position: SIMD3(1, 2, 3), velocity: SIMD3(4, 5, 6), age: 0.1, life: 0.4, wide: 2)])
        XCTAssertEqual(fx.player, RaceFx.Flame(punch: true, position: SIMD3(7, 8, 9), heading: 0.5, flicker: 0.9))
        XCTAssertNil(fx.dax, "Dax's burst is not firing")
        // (numbers that are not a reading)
        XCTAssertNil(RaceFx(packed: Array(packed.dropLast())))
        var odd = packed
        odd[0] = 1.5
        XCTAssertNil(RaceFx(packed: odd))
        XCTAssertNil(RaceFx(packed: [0, 0, 0, 0]))
    }

    /// The reference race (export-reference.mjs RACE_FX_SCRIPT: the count with the gas pressed, a
    /// hand-brake drift on NOS, the game's driver, a crash into the wall and the way back) under
    /// JavaScriptCore: every reading's counts and the sum of its numbers as Node read them, and at
    /// the views' ticks each reading whole.
    func testTheReferenceRaceMakesTheGamesEffectsUnderJavaScriptCore() throws {
        let ref = try reference(), look = try look()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        try core.startRace(rivals: ref.race.rivals, seed: ref.race.seed)
        var rubber = RaceRubber(look: look.skid)
        let views = Dictionary(uniqueKeysWithValues: ref.views.map { ($0.tick, $0) })
        var tick = 0, readings: [[Double]] = [], most = (puffs: 0, sparks: 0), flames = 0, compared = 0
        outer: for step in ref.script {
            let input = Self.input(step.call)
            for _ in 0..<step.ticks {
                if tick >= ref.race.ticks { break outer }
                _ = core.step(input)
                let packed = core.raceFxPacked()
                var reading: [Double] = [Double(tick)]
                reading += packed.prefix(RaceFx.head.count)
                reading.append(packed.dropFirst(RaceFx.head.count).reduce(0, +))
                readings.append(reading)
                let fx = try XCTUnwrap(RaceFx(packed: packed), "tick \(tick): a reading")
                if let view = views[tick] {
                    XCTAssertEqual(rubber.laid, view.laid, "tick \(tick): the marks laid before it")
                    XCTAssertEqual(packed.count, view.packed.count, "tick \(tick): the reading's size")
                    for (a, b) in zip(packed, view.packed) { XCTAssertEqual(a, b, accuracy: 1e-6 * max(1, abs(b)), "tick \(tick)") }
                    compared += 1
                }
                rubber.apply(fx)
                most = (max(most.puffs, fx.puffs.count), max(most.sparks, fx.sparks.count))
                if fx.player != nil { flames += 1 }
                tick += 1
            }
        }
        print("race effects under JavaScriptCore: \(tick) ticks, up to \(most.puffs) puffs and \(most.sparks) sparks, \(rubber.laid) marks laid, the player's flames on \(flames) ticks")
        XCTAssertEqual(tick, ref.race.ticks)
        XCTAssertEqual(readings.count, ref.readings.count)
        for (got, want) in zip(readings, ref.readings) {
            XCTAssertEqual(Array(got.prefix(5)), Array(want.prefix(5)), "the tick, puffs, marks, sparks, emptied")
            XCTAssertEqual(got[5], want[5], accuracy: 1e-9 * max(1, abs(want[5])), "tick \(Int(want[0])): the effects' clock")
            XCTAssertEqual(got[6], want[6], accuracy: 1e-6 * max(1, abs(want[6])), "tick \(Int(want[0])): the reading's numbers")
        }
        XCTAssertEqual(compared, ref.views.filter { $0.tick < ref.race.ticks }.count)
        XCTAssertEqual(readings.first?[4], 1, "the first reading empties the ring")
        XCTAssertGreaterThan(most.puffs, 300, "the drift leaves the game's smoke")
        XCTAssertGreaterThanOrEqual(most.sparks, 26, "the crash throws a spray of sparks")
        XCTAssertGreaterThan(rubber.laid, 200, "the drift lays rubber")
        XCTAssertGreaterThan(flames, 60, "the burst's flames")
    }

    func testTheSmokeIsDrawnAsTheGamesViewDrawsIt() throws {
        let ref = try reference(), look = try look()
        let smoke = RaceSmoke(look: look.smoke)
        let colours = (smoke: GameMath.linear(hex: look.smoke.smoke), spray: GameMath.linear(hex: look.smoke.spray))
        var checked = 0, expected = 0
        for view in ref.views {
            let fx = try XCTUnwrap(RaceFx(packed: view.packed))
            let eye = SIMD3(view.eye[0], view.eye[1], view.eye[2])
            let draws = smoke.draws(fx, eye: eye, car: (view.car.x, view.car.z, view.car.heading))
            let both: [(String, [RaceSmoke.Quad], Reference.Drawn)] = [("own", draws.own, view.own), ("rest", draws.rest, view.rest)]
            for (name, got, want) in both {
                XCTAssertEqual(got.count, want.quads, "tick \(view.tick): the \(name) smoke's quads")
                let whole = want.position.count / 12
                expected += whole
                for (q, quad) in got.prefix(whole).enumerated() {
                    for k in 0..<4 {
                        let i = q * 4 + k, at = "tick \(view.tick), \(name) quad \(q), corner \(k)"
                        for c in 0..<3 {
                            Self.assertNear(quad.corners[k][c], want.position[i * 3 + c], at)
                            Self.assertNear(quad.normals[k][c], want.normal[i * 3 + c], at)
                        }
                        XCTAssertEqual(quad.uvs[k], SIMD2(Float(want.uv[i * 2]), Float(want.uv[i * 2 + 1])), at)
                        let colour = quad.spray ? colours.spray : colours.smoke
                        for c in 0..<3 { Self.assertNear(Float(colour[c]), want.color[i * 4 + c], at) }
                        Self.assertNear(quad.alpha, want.color[i * 4 + 3], at)
                    }
                    checked += 1
                }
            }
        }
        XCTAssertEqual(checked, expected)
        XCTAssertGreaterThanOrEqual(checked, 4 * ref.race.viewQuads, "the player's own smoke at three views and the field's at one")
        // (a low sun: the player's own smoke is lifted only while the sun is a real one, by its elevation)
        XCTAssertEqual(smoke.dimness(elevation: 0.5, intensity: 3), 0)
        XCTAssertEqual(smoke.dimness(elevation: 0.05, intensity: 3), 1)
        XCTAssertEqual(smoke.dimness(elevation: 0.05, intensity: 0.5), 0)
        XCTAssertEqual(RaceSmoke.corners, [0, 1, 2, 2, 1, 3])
    }

    func testTheSmokesPictureHoldsItsAlphaInSteps() throws {
        let look = try look()
        let shapes = [UInt8](try Data(contentsOf: Paths.scene.appendingPathComponent(look.smoke.shapes.file)))
        XCTAssertEqual(shapes.count, look.smoke.shapes.width * look.smoke.shapes.height)
        XCTAssertEqual(look.smoke.shapes.cells, 2, "the game's 2 x 2 atlas of billows")
        XCTAssertGreaterThan(shapes.max() ?? 0, 200, "the billows' hearts are nearly whole")
        XCTAssertEqual(RaceSmoke.level(alpha: 0), 0)
        XCTAssertEqual(RaceSmoke.level(alpha: 1), RaceSmoke.alphaLevels - 1)
        XCTAssertEqual(RaceSmoke.level(alpha: 0.25), 8)
        XCTAssertEqual(RaceSmoke.levelAlpha(RaceSmoke.alphaLevels - 1), 1)
        XCTAssertEqual(RaceSmoke.levelAlpha(RaceSmoke.level(alpha: 0.25)), 0.25, accuracy: 0.04)
        let texels = RaceSmoke.levelTexels(shapes: shapes, width: look.smoke.shapes.width, height: look.smoke.shapes.height)
        let side = look.smoke.shapes.width * RaceSmoke.levelGrid
        XCTAssertEqual(texels.count, side * side)
        // (level 0 at the top left is nothing; the last level, at the bottom right, is the game's picture whole)
        let w = look.smoke.shapes.width, last = RaceSmoke.alphaLevels - 1
        let (ox, oy) = ((last % RaceSmoke.levelGrid) * w, (last / RaceSmoke.levelGrid) * w)
        XCTAssertTrue((0..<w).allSatisfy { texels[$0 * side + 1] == 0 })
        for y in stride(from: 0, to: w, by: 17) {
            for x in stride(from: 0, to: w, by: 13) { XCTAssertEqual(texels[(oy + y) * side + ox + x], shapes[y * w + x]) }
        }
        // (the game's uv in its atlas, from the bottom left, into a level's copy)
        XCTAssertEqual(RaceSmoke.atlasUV(SIMD2(0, 0), level: 0), SIMD2(0, 0.75))
        XCTAssertEqual(RaceSmoke.atlasUV(SIMD2(1, 1), level: last), SIMD2(1, 0.25))
    }

    func testTheRubberIsLaidAsTheGamesViewLaysIt() throws {
        let ref = try reference(), look = try look()
        var checked = 0
        for view in ref.views where !view.marks.isEmpty {
            let fx = try XCTUnwrap(RaceFx(packed: view.packed))
            XCTAssertEqual(fx.marks.count, view.marks.count)
            for (n, (mark, want)) in zip(fx.marks, view.marks).enumerated() {
                XCTAssertEqual(want.at, (view.laid + n) % look.skid.count)
                let m = RaceRubber.matrix(mark)
                for c in 0..<4 {
                    for r in 0..<4 { Self.assertNear(Float(m[c][r]), want.matrix[c * 4 + r], "tick \(view.tick), mark \(n), column \(c), row \(r)") }
                }
                XCTAssertEqual(Float(mark.born), Float(want.born))
                XCTAssertEqual(Float(mark.strength), Float(want.strength))
                checked += 1
            }
        }
        XCTAssertGreaterThanOrEqual(checked, 6)
        // (the ring: the oldest band goes first; a new race empties it)
        var rubber = RaceRubber(look: look.skid)
        let mark = RaceFx.Mark(position: SIMD3(2, 0.2, -4), along: SIMD3(0, 0, -1), length: 0.8, width: 0.25, strength: 0.6, born: 3)
        rubber.apply(RaceFx(now: 3, marks: Array(repeating: mark, count: look.skid.count + 2)))
        XCTAssertEqual(rubber.laid, look.skid.count + 2)
        XCTAssertEqual(rubber.ring.compactMap { $0 }.count, look.skid.count)
        let band = try XCTUnwrap(rubber.ring[1])
        // (laid flat along -z, 0.25 m across and 0.8 m long, round its middle)
        XCTAssertEqual(band.corners[0].y, 0.2, accuracy: 1e-12)
        XCTAssertEqual(simd_distance(band.corners[0], band.corners[1]), 0.25, accuracy: 1e-12)
        XCTAssertEqual(simd_distance(band.corners[0], band.corners[2]), 0.8, accuracy: 1e-12)
        XCTAssertEqual(simd_distance((band.corners[0] + band.corners[3]) / 2, SIMD3(2, 0.2, -4)), 0, accuracy: 1e-12)
        // (whole for `hold` s, gone by `life` s, none before it is laid)
        XCTAssertEqual(rubber.alpha(band, now: 3), look.skid.opacity * 0.6, accuracy: 1e-12)
        XCTAssertEqual(rubber.alpha(band, now: 3 + look.skid.hold), look.skid.opacity * 0.6, accuracy: 1e-12)
        XCTAssertEqual(rubber.alpha(band, now: 3 + look.skid.life), 0)
        XCTAssertEqual(rubber.alpha(band, now: 2.9), 0)
        XCTAssertLessThan(rubber.alpha(band, now: 3 + 30), look.skid.opacity * 0.6 / 2 + 0.05)
        // (pulled toward the eye by `pull` m)
        let eye = SIMD3<Double>(0, 1.2, 0), far = SIMD3<Double>(0, 1.2, -10)
        XCTAssertEqual(simd_distance(rubber.pulled(far, eye: eye), eye), 10 - look.skid.pull, accuracy: 1e-12)
        rubber.apply(RaceFx(cleared: true))
        XCTAssertEqual(rubber.laid, 0)
        XCTAssertTrue(rubber.ring.allSatisfy { $0 == nil })
        // (its picture: the band across, one row a step of alpha, whole at the top)
        let picture = [UInt8](try Data(contentsOf: Paths.scene.appendingPathComponent(look.skid.mark.file)))
        XCTAssertEqual(picture.count, look.skid.mark.width * look.skid.mark.height)
        let across = RaceRubber.bandAlpha(picture, width: look.skid.mark.width)
        for row in 1..<look.skid.mark.height { XCTAssertEqual(Array(picture[(row * across.count)..<((row + 1) * across.count)]), across, "the game's rows are alike") }
        let texels = RaceRubber.levelTexels(band: across)
        XCTAssertEqual(texels.count, across.count * RaceRubber.alphaLevels)
        XCTAssertEqual(Array(texels.prefix(across.count)), across)
        XCTAssertTrue(texels.suffix(across.count).allSatisfy { $0 == 0 })
        XCTAssertEqual(RaceRubber.v(alpha: 1), Float(255.5 / 256))
        XCTAssertEqual(RaceRubber.cornerU, [0, 1, 0, 1])
    }

    func testTheSparksAreTheGamesStreaks() throws {
        let ref = try reference()
        var checked = 0
        for view in ref.views where !view.sparks.isEmpty {
            let fx = try XCTUnwrap(RaceFx(packed: view.packed))
            let eye = SIMD3(view.eye[0], view.eye[1], view.eye[2])
            XCTAssertEqual(fx.sparks.count, view.sparks.count)
            for (n, (spark, want)) in zip(fx.sparks, view.sparks).enumerated() {
                let streak = RaceSparks.streak(spark, eye: eye), m = RaceSparks.matrix(streak)
                for c in 0..<4 {
                    for r in 0..<4 { Self.assertNear(Float(m[c][r]), want.matrix[c * 4 + r], "tick \(view.tick), spark \(n), column \(c), row \(r)") }
                }
                for c in 0..<3 { Self.assertNear(Float(streak.colour[c]), want.colour[c], "tick \(view.tick), spark \(n)'s colour") }
                checked += 1
            }
        }
        XCTAssertGreaterThanOrEqual(checked, 26, "a crash's spray")
        // (one flying straight up, seen from the south, stands upright with its face to the eye)
        let up = RaceSparks.streak(RaceFx.Spark(position: .zero, velocity: SIMD3(0, 5, 0), age: 0, life: 0.4), eye: SIMD3(0, 0, 10))
        XCTAssertEqual(up.along, SIMD3(0, 1, 0))
        XCTAssertEqual(up.across, SIMD3(1, 0, 0))
        XCTAssertEqual(up.facing, SIMD3(0, 0, 1))
        XCTAssertEqual(up.scale.x, 0.014, accuracy: 1e-15)
        XCTAssertEqual(up.scale.y, 0.225, accuracy: 1e-15)
        XCTAssertEqual(up.scale.z, 1)
        // (one struck off the floor by a landing is drawn twice as wide; a fast one at most 0.55 m long)
        let down = RaceSparks.streak(RaceFx.Spark(position: .zero, velocity: SIMD3(0, -40, 0), age: 0.2, life: 0.4, wide: 2), eye: SIMD3(10, 0, 0))
        XCTAssertEqual(down.facing, SIMD3(1, 0, 0))
        XCTAssertEqual(down.scale.x, 0.02, accuracy: 1e-15)
        XCTAssertEqual(down.scale.y, 0.55, "its streak at most 0.55 m")
        XCTAssertEqual(simd_distance(down.colour, SIMD3(1, 0.75, 0.45)), 0, accuracy: 1e-15)
    }

    func testTheFlamesArePlacedAsTheGamesAre() throws {
        let ref = try reference(), look = try look()
        var checked = (player: 0, dax: 0)
        for view in ref.views {
            let fx = try XCTUnwrap(RaceFx(packed: view.packed))
            let both: [(String, RaceFx.Flame?, Reference.Flame?)] = [("player", fx.player, view.flames.player), ("dax", fx.dax, view.flames.dax)]
            for (name, flame, want) in both {
                XCTAssertEqual(flame != nil, want != nil, "tick \(view.tick): \(name)'s flames")
                guard let flame, let want else { continue }
                if name == "player" { checked.player += 1 } else { checked.dax += 1 }
                XCTAssertEqual([flame.position.x, flame.position.y, flame.position.z], want.position)
                XCTAssertEqual(RaceFlames.yaw(flame), want.rotationY)
                XCTAssertEqual(look.flames.parts.count, want.parts.count)
                for (part, drawn) in zip(look.flames.parts, want.parts) {
                    XCTAssertEqual(part.position, drawn.position)
                    switch part.kind {
                    case "cone":
                        XCTAssertEqual(drawn.kind, "cone")
                        XCTAssertNotNil(part.node)
                        let scale = RaceFlames.coneScale(flame)
                        XCTAssertEqual(drawn.scale[0], scale.x, accuracy: 1e-12)
                        XCTAssertEqual(drawn.scale[1], scale.y, accuracy: 1e-12)
                        XCTAssertEqual(drawn.scale[2], scale.z, accuracy: 1e-12)
                    case "halo":
                        XCTAssertEqual(drawn.kind, "halo")
                        for s in drawn.scale { XCTAssertEqual(s, RaceFlames.haloScale(flame), accuracy: 1e-12) }
                    default:
                        XCTAssertEqual(part.kind, "light")
                        XCTAssertEqual(drawn.kind, "spill")
                        XCTAssertEqual(try XCTUnwrap(drawn.opacity), RaceFlames.lightOpacity(flame), accuracy: 1e-12)
                    }
                }
            }
        }
        XCTAssertGreaterThan(checked.player, 0)
        XCTAssertGreaterThan(checked.dax, 0)
        // (the cones and the light on the road are the game's, its colours its own)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(look.file))
        let nodes = Set(file.header.nodes.map(\.name))
        for part in look.flames.parts { if let node = part.node { XCTAssertTrue(nodes.contains(node), node) } }
        XCTAssertEqual(look.flames.player, "#5ad1ff")
        XCTAssertEqual(look.flames.dax, "#ff5fb4")
        XCTAssertEqual(look.flames.parts.map(\.kind), ["cone", "cone", "halo", "cone", "cone", "halo", "light"])
        // (the flame's shade: white-hot at the nozzle, nothing at the tip; the inner cone brighter)
        let blue = GameMath.linear(hex: look.flames.player)
        XCTAssertEqual(RaceFlames.shade(t: 0, phase: 0, core: 0, colour: blue), .zero)
        XCTAssertEqual(simd_length(RaceFlames.shade(t: 1, phase: 0, core: 0, colour: blue)), 0, accuracy: 1e-12)
        XCTAssertGreaterThan(RaceFlames.shade(t: 0.1, phase: 0, core: 1, colour: blue).x, RaceFlames.shade(t: 0.1, phase: 0, core: 0, colour: blue).x)
        // (its glow: whole at the heart, nothing at the edge)
        let glow = RaceFlames.glowTexels()
        XCTAssertEqual(glow.count, 64 * 64)
        XCTAssertEqual(glow[31 * 64 + 31], 255)
        XCTAssertEqual(glow[0], 0)
        XCTAssertGreaterThan(glow[31 * 64 + 36], glow[31 * 64 + 46])
    }

    /// The drive loop hands each tick's reading over while a race runs; the first empties the ring.
    func testTheLoopHandsOverTheRacesEffects() throws {
        let slice = try SliceData.load(Paths.slice)
        var inputs = DriveLoop.Inputs()
        inputs.mode = .controller
        let free = DriveLoop(core: try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice), slice: slice, eye: DriveLoopTests.eye)
        var none = 0
        for _ in 0..<30 { none += free.advance(dt: 1.0 / 60, inputs: inputs, pace: .tick(away: false)).raceFx.count }
        XCTAssertEqual(none, 0, "no race, no race effects")
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let loop = DriveLoop(core: core, slice: slice, eye: DriveLoopTests.eye, plan: .race(rivals: 1, seed: 5))
        var readings: [RaceFx] = []
        for _ in 0..<60 { readings += loop.advance(dt: core.info.dt, inputs: inputs, pace: .tick(away: false)).raceFx }
        XCTAssertEqual(readings.count, 60, "one reading a tick")
        XCTAssertEqual(readings.first?.cleared, true)
        XCTAssertTrue(readings.dropFirst().allSatisfy { !$0.cleared })
        XCTAssertTrue(zip(readings, readings.dropFirst()).allSatisfy { $0.now < $1.now }, "the effects' clock runs on")
    }
}
