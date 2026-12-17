import XCTest
import simd
@testable import FogCityDriveKit

/// The race's NOS bottles as the game's own view moves them (visionos/tools/export-reference.mjs
/// exportRaceCellsReference: waterfront/race/pickups-view.js createPickupsView driven in Node through
/// update() and collected()): floating and turning, cells taken (the fly-up) and back (the pop), one
/// taken again as it pops, one back while nothing is shown. And the far cue's numbers as the game's
/// shader has them.
final class RaceCellsTests: XCTestCase {
    struct Reference: Decodable {
        struct Script: Decodable {
            var dt: Double
            var frames: Int
            var hidden: [[Int]]
            var taken: [[Int]]
            var back: [[Int]]
            var watch: [Int]
        }
        struct Bottle: Decodable {
            var id: Int
            var hidden: Bool?
            var position: [Double]?
            var turn: [Double]?
            var scale: Double?
        }
        struct Frame: Decodable {
            var frame: Int
            var bottles: [Bottle]
            var unlit: [Int]
        }
        struct Glow: Decodable {
            var fades: [[Double]]
            var pulses: [[Double]]
            var core: [String: [Double]]
        }
        var look: SceneManifest.Race.Cell
        var cells: [RaceInfo.Cell]
        var script: Script
        var frames: [Frame]
        var glow: Glow
    }

    static func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-race-cells.json")))
    }

    func testTheBottlesMoveAsTheGamesViewMovesThem() throws {
        let ref = try Self.reference()
        let s = ref.script
        var view = RaceCellView(look: ref.look, cells: ref.cells)
        let index = Dictionary(uniqueKeysWithValues: ref.cells.enumerated().map { ($1.id, $0) })
        var ready = Set(ref.cells.map(\.id))
        var expected = ref.frames.makeIterator()
        var next = expected.next()
        var compared = 0, flying = 0, popping = 0
        for f in 0..<s.frames {
            for t in s.taken where t[0] == f { ready.remove(t[1]) }
            for b in s.back where b[0] == f { ready.insert(b[1]) }
            let visible = !s.hidden.contains { f >= $0[0] && f < $0[1] }
            let poses = view.update(dt: s.dt, visible: visible, ready: { ready.contains(ref.cells[$0].id) })
            XCTAssertEqual(poses == nil, !visible, "frame \(f): drawn only while the race is shown")
            guard let want = next, want.frame == f else { continue }
            next = expected.next()
            guard let poses else { XCTFail("frame \(f): the game drew it"); continue }
            for bottle in want.bottles {
                guard let i = index[bottle.id] else { XCTFail("cell \(bottle.id) is not among the cells"); continue }
                let got = poses[i]
                if bottle.hidden == true { XCTAssertNil(got, "frame \(f) cell \(bottle.id): hidden"); continue }
                guard let got, let p = bottle.position, let q = bottle.turn, let scale = bottle.scale else { XCTFail("frame \(f) cell \(bottle.id): shown in the game"); continue }
                // (the game's matrices are float32: a third of a millimetre is well over their rounding this far out)
                XCTAssertEqual(got.position.x, p[0], accuracy: 3e-4, "frame \(f) cell \(bottle.id) x")
                XCTAssertEqual(got.position.y, p[1], accuracy: 3e-4, "frame \(f) cell \(bottle.id) y")
                XCTAssertEqual(got.position.z, p[2], accuracy: 3e-4, "frame \(f) cell \(bottle.id) z")
                XCTAssertEqual(got.scale, scale, accuracy: 1e-5, "frame \(f) cell \(bottle.id) size")
                // (a turn about the vertical; q and -q are the same turn)
                let turn = simd_quatd(angle: got.spin, axis: SIMD3(0, 1, 0))
                let dot = abs(turn.vector.x * q[0] + turn.vector.y * q[1] + turn.vector.z * q[2] + turn.vector.w * q[3])
                XCTAssertEqual(dot, 1, accuracy: 1e-5, "frame \(f) cell \(bottle.id) turn")
                if scale < 1 && got.position.y > ref.cells[i].y + ref.look.hover + ref.look.bob + 1e-3 { flying += 1 }
                if scale > 1 { popping += 1 }
                compared += 1
            }
            // (the far cue stands over every cell that is there)
            let unlit = ref.cells.filter { !ready.contains($0.id) }.map(\.id)
            XCTAssertEqual(unlit, want.unlit, "frame \(f): the cells without their beam and ring")
        }
        XCTAssertNil(next, "every frame of the game's was compared")
        XCTAssertGreaterThan(compared, 600)
        XCTAssertGreaterThan(flying, 10, "taken bottles fly up")
        XCTAssertGreaterThan(popping, 10, "bottles that come back pop")
    }

    func testTheFarCueAsTheGamesShaderHasIt() throws {
        let ref = try Self.reference()
        let glow = try XCTUnwrap(ref.look.glow)
        for pair in ref.glow.fades { XCTAssertEqual(glow.beamFade(distance: pair[0]), pair[1], accuracy: 1e-12, "the beam's fade at \(pair[0]) m") }
        for p in ref.glow.pulses { XCTAssertEqual(glow.ringGlow(seconds: p[0], x: p[1], z: p[2]), p[3], accuracy: 1e-9, "the ring's glow at \(p[0]) s") }
        for (kind, rgb) in ref.glow.core {
            let c = glow.coreColour(kind)
            XCTAssertEqual(c.x, rgb[0], accuracy: 1e-12); XCTAssertEqual(c.y, rgb[1], accuracy: 1e-12); XCTAssertEqual(c.z, rgb[2], accuracy: 1e-12)
        }
        XCTAssertEqual(glow.rings.map(\.id), ref.cells.map(\.id), "a ring for every cell, in the core's order")
        let gold = try XCTUnwrap(glow.rings.first { r in ref.cells.first { $0.id == r.id }?.kind == "gold" })
        XCTAssertEqual(gold.scale, 1.2, accuracy: 1e-6, "the gold cell's cue is larger")
        let boost = glow.seeThrough("boost")
        XCTAssertEqual(boost.gain, 2.1, accuracy: 1e-6)
        XCTAssertEqual(boost.colour.z, 1, accuracy: 1e-12)
        XCTAssertEqual(SceneManifest.Race.Cell.Glow.scaled([0, 100, 200], gain: 2.1), [0, 210, 255])
        // (the beam turns to the eye: +z toward it)
        let yaw = RaceCellView.facing(from: SIMD3(0, 0, 0), to: SIMD3(10, 1, 0))
        XCTAssertEqual(yaw, .pi / 2, accuracy: 1e-12)
    }

    func testTheCoresCellsAreTheViewsCells() throws {
        let ref = try Self.reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let info = try core.startRace(rivals: 1, seed: 1)
        XCTAssertEqual(info.cells.map(\.id), ref.cells.map(\.id))
        for (a, b) in zip(info.cells, ref.cells) {
            XCTAssertEqual(a.kind, b.kind)
            XCTAssertEqual(a.x, b.x, accuracy: 1e-9)
            XCTAssertEqual(a.y, b.y, accuracy: 1e-9, "cell \(a.id): the core's ground under it")
            XCTAssertEqual(a.z, b.z, accuracy: 1e-9)
        }
    }
}
