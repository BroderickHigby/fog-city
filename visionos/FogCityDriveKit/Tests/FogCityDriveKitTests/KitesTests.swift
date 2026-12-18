import XCTest
import simd
@testable import FogCityDriveKit

/// Marina Green's kites (the web game's waterfront/marina-boulevard/index.js createKites, flown by
/// the drive core: visionos/core/kites.mjs; visionos/tests/kites.spec-node.mjs holds the drive's
/// kites, lines and tails to the game's own over minutes of its clock). Here: the scene's kite
/// shapes and finishes, the pieces drawn where the game's own meshes draw them
/// (Fixtures/reference-kites.json: each kite's mesh matrix on its shape as the scene welds it, the
/// tails' strip and its colours at its nodes, the lines' segment ends, the stakes' own corners), and
/// the drive telling no kites at the Ferry Building through the loop.
final class KitesTests: XCTestCase {
    struct Reference: Decodable {
        struct Info: Decodable {
            var kinds: [String]
            var part: Int
            var kites: Int
            var tails: Int
            var segments: Int
        }
        var source: String
        var info: Info
        var pieces: [Double]
        /// [piece, corner, x, y, z, nx, ny, nz, r, g, b (8-bit sRGB)].
        var kites: [[Double]]
        /// [piece, corner, x, y, z, r, g, b]: a tail piece's corners where it meets one of the game's nodes.
        var tails: [[Double]]
        /// [piece, end (0 its start, 1 its end), x, y, z]: the game's line segment a cord runs along.
        var lines: [[Double]]
        /// [corner, x, y, z, nx, ny, nz, r, g, b]: the stakes' corners where the game's own geometry has them.
        var stakes: [[Double]]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-kites.json")))
    }

    func shapes() throws -> (SceneManifest.Kites, ParkPropShapes, FCMeshFile) {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.kites, "the scene has no kites: run node visionos/tools/export-scene.mjs")
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        return (scene, try ParkPropShapes(file: file, scene: scene.pieces), file)
    }

    func testTheScenesKitesAreTheGamesShapesInItsFinishes() throws {
        let (scene, shapes, file) = try shapes()
        XCTAssertEqual(scene.file, "kites.fcm")
        XCTAssertEqual(scene.pieces.part, 14)
        XCTAssertEqual(scene.pieces.kinds, (0..<9).map { "kite-\($0)" } + ["tail", "line", "stakes"])
        XCTAssertEqual(shapes.shapes.map(\.name), scene.pieces.kinds)
        // (the cloth: both sides, rough .78, no metal, a third of its colour glowing; the stakes rough .8; the lines' see-through colour)
        let materials = file.header.materials
        XCTAssertEqual(materials.map(\.name), ["kite-cloth", "kite-stakes", "kite-line"])
        XCTAssertEqual(materials[0].roughness ?? 0, 0.78, accuracy: 1e-6)
        XCTAssertEqual(materials[0].doubleSided, true)
        XCTAssertEqual(Double(materials[0].emissive?.max() ?? 0), 0.3, accuracy: 1e-6)
        XCTAssertEqual(materials[1].roughness ?? 0, 0.8, accuracy: 1e-6)
        XCTAssertEqual(materials[2].unlit, true)
        XCTAssertEqual(materials[2].alpha, "blend")
        XCTAssertEqual(Double(materials[2].base[3]), 0.72, accuracy: 1e-6)
        XCTAssertEqual(shapes.materials, 3)
        XCTAssertEqual(shapes.coloured, [true, true, false])
        for shape in shapes.shapes {
            let listed = try XCTUnwrap(scene.pieces.nodes[shape.name])
            XCTAssertEqual(shape.material, listed.material, shape.name)
            XCTAssertEqual(shape.positions.count, listed.vertices, shape.name)
            XCTAssertEqual(shape.indices.count, listed.triangles * 3, shape.name)
            XCTAssertTrue(shape.indices.allSatisfy { Int($0) < shape.positions.count }, shape.name)
            XCTAssertEqual(shape.material, shape.name == "line" ? 2 : shape.name == "stakes" ? 1 : 0, shape.name)
            XCTAssertEqual(shape.colours == nil, shape.name == "line", shape.name)
        }
        // (the tail's piece: a unit quad, its tints the tails' colours)
        let byName = Dictionary(uniqueKeysWithValues: shapes.shapes.map { ($0.name, $0) })
        XCTAssertEqual(byName["tail"]?.positions.count, 4)
        XCTAssertEqual(byName["tail"]?.tints.count, 11)
    }

    func testTheKitesAreDrawnWhereTheGamesAre() throws {
        let ref = try reference()
        let (scene, shapes, _) = try shapes()
        XCTAssertEqual(ref.info.kinds, scene.pieces.kinds)
        XCTAssertEqual(ref.info.part, scene.pieces.part)
        let part = scene.pieces.part, n = ref.pieces.count / part
        XCTAssertGreaterThan(n, 200)
        let palette = ParkPropPalette(shapes: shapes)
        var firsts: [Int] = [], at = 0
        for i in 0..<n { firsts.append(at); at += shapes.shapes[Int(ref.pieces[i * part])].positions.count }
        let origin = SIMD3(ref.pieces[11], ref.pieces[12], ref.pieces[13])
        var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: at)
        var uvs = [SIMD2<Float>](repeating: .zero, count: at)
        var indices = [UInt32](repeating: 0, count: 200_000)
        let drawn = ref.pieces.withUnsafeBufferPointer { poses in
            vertices.withUnsafeMutableBufferPointer { v in uvs.withUnsafeMutableBufferPointer { u in indices.withUnsafeMutableBufferPointer { i in
                ParkPropMesh.pose(poses, propSize: part, origin: origin, shapes: shapes, palette: palette, vertices: v, uvs: u, indices: i)
            } } }
        }
        XCTAssertEqual(drawn.props, n)
        XCTAssertEqual(drawn.vertices, at)
        XCTAssertEqual(drawn.indices.count, 3, "the cloth's, the stakes' and the lines' triangles")
        let world = { (i: Int, v: Int) in SIMD3<Double>(vertices[firsts[i] + v].position) + origin }
        let colour = { (i: Int, v: Int) -> SIMD3<UInt8> in
            let uv = uvs[firsts[i] + v]
            return palette.palette[Int(uv.x * Float(palette.side)) + Int((1 - uv.y) * Float(palette.side)) * palette.side]
        }
        // (each kite where the game's mesh is, its normals turned as the mesh turns them, in its colours)
        XCTAssertEqual(ref.kites.count, 36)
        for c in ref.kites {
            let i = Int(c[0]), v = Int(c[1])
            for k in 0..<3 {
                XCTAssertEqual(world(i, v)[k], c[2 + k], accuracy: 2e-3, "kite \(i) corner \(v)")
                XCTAssertEqual(Double(vertices[firsts[i] + v].normal[k]), c[5 + k], accuracy: 2e-3, "kite \(i) corner \(v) normal")
                XCTAssertEqual(Double(colour(i, v)[k]), c[8 + k], accuracy: 1, "kite \(i) corner \(v) colour")
            }
        }
        // (the tails: the game's strip at its nodes, in its nodes' colours, facing as its normals do)
        let facing = simd_normalize(SIMD3<Float>(-0.17, 0.35, 0.985))
        XCTAssertGreaterThan(ref.tails.count, 100)
        for c in ref.tails {
            let i = Int(c[0]), v = Int(c[1])
            XCTAssertEqual(shapes.shapes[Int(ref.pieces[i * part])].name, "tail")
            for k in 0..<3 {
                XCTAssertEqual(world(i, v)[k], c[2 + k], accuracy: 2e-3, "tail piece \(i) corner \(v)")
                XCTAssertEqual(Double(colour(i, v)[k]), c[5 + k], accuracy: 1, "tail piece \(i) corner \(v) colour")
                XCTAssertEqual(vertices[firsts[i] + v].normal[k], facing[k], accuracy: 1e-3, "tail piece \(i) faces as the game's tails")
            }
        }
        // (each cord along the game's segment: its rings' middles at the segment's ends)
        let cord = try XCTUnwrap(shapes.shapes.first { $0.name == "line" })
        XCTAssertEqual(ref.lines.count, 2 * 9 * 8)
        for c in ref.lines {
            let i = Int(c[0]), end = Float(c[1])
            let ring = cord.positions.indices.filter { abs(cord.positions[$0].y - end) < 1e-6 }
            XCTAssertEqual(ring.count, 6)
            let middle = ring.reduce(SIMD3<Double>.zero) { $0 + world(i, $1) } / Double(ring.count)
            for k in 0..<3 { XCTAssertEqual(middle[k], c[2 + k], accuracy: 2e-3, "cord \(i) end \(end)") }
        }
        // (the stakes and reels where the game's own geometry stands them)
        let stakes = n - 1
        XCTAssertEqual(shapes.shapes[Int(ref.pieces[stakes * part])].name, "stakes")
        XCTAssertEqual(ref.stakes.count, 4)
        for c in ref.stakes {
            let v = Int(c[0])
            for k in 0..<3 {
                XCTAssertEqual(world(stakes, v)[k], c[1 + k], accuracy: 2e-3, "stakes corner \(v)")
                XCTAssertEqual(Double(vertices[firsts[stakes] + v].normal[k]), c[4 + k], accuracy: 2e-3, "stakes corner \(v) normal")
                XCTAssertEqual(Double(colour(stakes, v)[k]), c[7 + k], accuracy: 1, "stakes corner \(v) colour")
            }
        }
    }

    /// The game's lines are a pixel wide wherever they are: a cord far off is widened to a pixel
    /// from the eye, one near keeps its own thickness, and no other piece changes.
    func testAFarCordIsDrawnAPixelWide() throws {
        let ref = try reference()
        let (scene, shapes, _) = try shapes()
        let part = scene.pieces.part, n = ref.pieces.count / part
        let line = try XCTUnwrap(scene.pieces.kinds.firstIndex(of: "line"))
        let cordAt = try XCTUnwrap((0..<n).first { Int(ref.pieces[$0 * part]) == line })
        let palette = ParkPropPalette(shapes: shapes)
        var firsts: [Int] = [], at = 0
        for i in 0..<n { firsts.append(at); at += shapes.shapes[Int(ref.pieces[i * part])].positions.count }
        let o = cordAt * part
        let start = SIMD3(ref.pieces[o + 11], ref.pieces[o + 12], ref.pieces[o + 13])
        let middle = start + SIMD3(ref.pieces[o + 5], ref.pieces[o + 6], ref.pieces[o + 7]) / 2
        func drawn(_ cords: ParkPropMesh.Cords?) -> [ParkVertex] {
            var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: at)
            var uvs = [SIMD2<Float>](repeating: .zero, count: at)
            var indices = [UInt32](repeating: 0, count: 200_000)
            _ = ref.pieces.withUnsafeBufferPointer { poses in
                vertices.withUnsafeMutableBufferPointer { v in uvs.withUnsafeMutableBufferPointer { u in indices.withUnsafeMutableBufferPointer { i in
                    ParkPropMesh.pose(poses, propSize: part, origin: start, shapes: shapes, palette: palette, vertices: v, uvs: u, indices: i, cords: cords)
                } } }
            }
            return vertices
        }
        let cord = shapes.shapes[line]
        let ring = cord.positions.indices.filter { abs(cord.positions[$0].y) < 1e-6 }
        let across = { (vertices: [ParkVertex]) -> [Double] in ring.map { Double(simd_length(vertices[firsts[cordAt] + $0].position)) } }
        // (a kilometre off: a pixel of half a milliradian is 50 cm, the cord's corners 25 cm from its line)
        let far = drawn(ParkPropMesh.Cords(kind: line, eye: middle + SIMD3(1000, 0, 0), pixel: 0.0005))
        for r in across(far) { XCTAssertEqual(r, 0.25, accuracy: 1e-3) }
        // (at its middle: its own 2 cm)
        let near = drawn(ParkPropMesh.Cords(kind: line, eye: middle, pixel: 0.0005))
        for r in across(near) { XCTAssertEqual(r, 0.02, accuracy: 1e-4) }
        // (every other piece as without the rule)
        let plain = drawn(nil)
        for i in 0..<n where Int(ref.pieces[i * part]) != line {
            for k in 0..<shapes.shapes[Int(ref.pieces[i * part])].positions.count {
                XCTAssertEqual(far[firsts[i] + k], plain[firsts[i] + k])
            }
        }
    }

    /// At the Ferry Building the Green is out of the kites' reach: the drive flies none, and the loop carries that.
    func testTheDriveFliesNoKitesAtTheStart() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertTrue(core.kitePoses().isEmpty)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: SIMD3(-0.37, 1.155, 0.855), plan: .cruise)
        XCTAssertTrue(loop.standing().kites.isEmpty)
        for _ in 0..<30 {
            let out = loop.update(dt: 1.0 / 90, inputs: DriveLoop.Inputs())
            XCTAssertTrue(out.kites.isEmpty)
        }
    }
}
