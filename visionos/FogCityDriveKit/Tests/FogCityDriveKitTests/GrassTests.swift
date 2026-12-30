import XCTest
import CryptoKit
import simd
@testable import FogCityDriveKit

/// The grass blades near the cab (waterfront/landscape/blades.js createBladeField on turf.mjs's tufts).
/// visionos/tools/capture-turf-tufts.mjs stood the game's own blade field at points along the drive's
/// ways in its page; Fixtures/reference-turf.json holds what it kept at each (how many, the digest of
/// their ranks in its order, the sums of their places) and one frame of blades at the busiest point as
/// the game's vertex shader places them (core/grass-blades.mjs). Here: the kit's field (GrassField) on
/// the scene's tufts keeps what the game's does at every point, in its order; its blades
/// (GrassBladeMesh) stand where the game's shader puts them, coloured from the picture's right column
/// and row; the finish is the game's.
final class GrassTests: XCTestCase {
    struct Reference: Decodable {
        struct Point: Decodable {
            var way: String
            var s: Double
            var lateral: Double
            var x: Double
            var z: Double
            var heading: Double
            var tufts: Int
            var digest: String
            var sumX: Double
            var sumZ: Double
        }
        struct Frame: Decodable {
            var point: Point
            var eye: [Double]
            var origin: [Double]
            var tufts: Int
            var blades: Int
            var front: Int
            var corners: Int
            var indices: Int
            /// Sums of the corners' x, y, z (from the origin), normals' x, y, z and u, v.
            var sums: [Double]
            /// [corner, x, y, z, nx, ny, nz, u, v].
            var samples: [[Double]]
            var triangles: [Int]
        }
        var source: String
        var points: [Point]
        var frame: Frame
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-turf.json")))
    }

    func tufts() throws -> GrassTufts {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.grass, "the scene has no grass: run node visionos/tools/export-scene.mjs")
        return try GrassTufts(sceneDir: Paths.scene, scene: scene)
    }

    /// The digest the capture took of a list: SHA-256 of its ranks as little-endian float32.
    func digest(_ field: GrassField) -> String {
        var bytes = Data(capacity: field.kept.count * 4)
        for i in field.kept {
            var bits = field.tufts.tufts[i].rank.bitPattern.littleEndian
            withUnsafeBytes(of: &bits) { bytes.append(contentsOf: $0) }
        }
        return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }

    func testTheFieldKeepsWhatTheGamesKeepsAlongTheWays() throws {
        let reference = try reference(), tufts = try tufts()
        XCTAssertEqual(tufts.scene.lookLevel, "high")
        XCTAssertEqual(tufts.scene.spec.radius, 40)
        XCTAssertEqual(tufts.scene.spec.capacity, 14000)
        XCTAssertGreaterThan(reference.points.count, 150)
        var field = GrassField(tufts: tufts)
        var busiest = 0, differ = 0
        for p in reference.points {
            XCTAssertTrue(field.update(x: p.x, z: p.z), "\(p.way) \(p.s): the list was not made again")
            busiest = max(busiest, field.kept.count)
            var sumX = 0.0, sumZ = 0.0
            for i in field.kept { sumX += Double(tufts.tufts[i].x); sumZ += Double(tufts.tufts[i].z) }
            if field.kept.count != p.tufts || digest(field) != p.digest { differ += 1 }
            XCTAssertEqual(field.kept.count, p.tufts, "\(p.way) \(p.s) \(p.lateral)")
            XCTAssertEqual(sumX, p.sumX, accuracy: 1e-6 * max(1, abs(p.sumX)), "\(p.way) \(p.s)")
            XCTAssertEqual(sumZ, p.sumZ, accuracy: 1e-6 * max(1, abs(p.sumZ)), "\(p.way) \(p.s)")
        }
        XCTAssertEqual(differ, 0, "lists that are not the game's, tuft for tuft in its order")
        XCTAssertGreaterThan(busiest, 2000)
        // (standing still the list is kept; a metre on it is made again)
        let last = try XCTUnwrap(reference.points.last)
        XCTAssertFalse(field.update(x: last.x, z: last.z))
        XCTAssertTrue(field.update(x: last.x + 1.6, z: last.z))
    }

    func testTheBladesStandWhereTheGamesShaderPutsThem() throws {
        let frame = try reference().frame, tufts = try tufts()
        var field = GrassField(tufts: tufts)
        field.update(x: frame.point.x, z: frame.point.z)
        XCTAssertEqual(field.kept.count, frame.tufts)
        let room = GrassBladeMesh.room(tufts.scene)
        XCTAssertEqual(room.vertices, 42)
        XCTAssertEqual(room.indices, 90)
        var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: frame.tufts * room.vertices)
        var uvs = [SIMD2<Float>](repeating: .zero, count: vertices.count)
        var indices = [UInt32](repeating: 0, count: frame.tufts * room.indices)
        let eye = SIMD3(frame.eye[0], frame.eye[1], frame.eye[2]), origin = SIMD3(frame.origin[0], frame.origin[1], frame.origin[2])
        let kept = field.kept
        let made = vertices.withUnsafeMutableBufferPointer { v in
            uvs.withUnsafeMutableBufferPointer { u in
                indices.withUnsafeMutableBufferPointer { i in
                    GrassBladeMesh.build(tufts: tufts, kept: kept, origin: origin, focus: (frame.point.x, frame.point.z, frame.point.heading),
                                         eye: eye, vertices: v, uvs: u, indices: i)
                }
            }
        }
        XCTAssertEqual(made.vertices, frame.corners)
        XCTAssertEqual(made.indices, frame.indices)
        var sums = [Double](repeating: 0, count: 8)
        for k in 0..<made.vertices {
            let p = vertices[k].position, n = vertices[k].normal, uv = uvs[k]
            let row: [Float] = [p.x, p.y, p.z, n.x, n.y, n.z, uv.x, uv.y]
            for a in 0..<8 { sums[a] += Double(row[a]) }
        }
        for a in 0..<8 { XCTAssertEqual(sums[a], frame.sums[a], accuracy: 2e-6 * Double(made.vertices) + 1e-6 * abs(frame.sums[a]), "sum \(a)") }
        for s in frame.samples {
            let k = Int(s[0]), p = vertices[k].position, n = vertices[k].normal, uv = uvs[k]
            XCTAssertEqual(Double(p.x), s[1], accuracy: 1e-4, "corner \(k) x")
            XCTAssertEqual(Double(p.y), s[2], accuracy: 1e-4, "corner \(k) y")
            XCTAssertEqual(Double(p.z), s[3], accuracy: 1e-4, "corner \(k) z")
            XCTAssertEqual(Double(n.x), s[4], accuracy: 1e-5)
            XCTAssertEqual(Double(n.y), s[5], accuracy: 1e-5)
            XCTAssertEqual(Double(n.z), s[6], accuracy: 1e-5)
            XCTAssertEqual(Double(uv.x), s[7], accuracy: 1e-6, "corner \(k) u: its leaf and variation's column")
            XCTAssertEqual(Double(uv.y), s[8], accuracy: 1e-6, "corner \(k) v: its height up the rows")
        }
        XCTAssertEqual(indices.prefix(frame.triangles.count).map { Int($0) }, frame.triangles, "the first blades wound toward the eye as the game's corners")
        // (no corner far from the cab: the field's radius, and a blade's reach)
        let cab = SIMD3<Float>(Float(frame.point.x - origin.x), 0, Float(frame.point.z - origin.z))
        for k in 0..<made.vertices {
            let p = vertices[k].position
            XCTAssertLessThan(simd_length(SIMD2(p.x - cab.x, p.z - cab.z)), Float(tufts.scene.spec.radius + tufts.scene.rebuildM + 1))
        }
    }

    func testTheBladesAreTheGamesFinishAndColours() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.grass)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        let material = try XCTUnwrap(file.header.materials.first)
        XCTAssertEqual(file.header.materials.count, 1)
        XCTAssertEqual(material.name, "grass-blades")
        XCTAssertEqual(material.roughness ?? 0, 0.88, accuracy: 1e-6)
        XCTAssertEqual(material.metallic ?? 1, 0, accuracy: 1e-6)
        XCTAssertEqual(material.specular ?? 1, 0, accuracy: 1e-6)
        XCTAssertEqual(material.filter, "linear")
        XCTAssertEqual(material.wrap, "clamp")
        XCTAssertNotEqual(material.doubleSided, true, "drawn once, toward the eye")
        XCTAssertEqual(scene.picture.width, scene.picture.leaves * scene.picture.variations)
        XCTAssertEqual(scene.picture.height, scene.picture.rows)
        XCTAssertEqual(scene.blades.count, 6)
        let tufts = try tufts()
        XCTAssertEqual(tufts.tufts.count, scene.tufts.count)
        XCTAssertTrue(tufts.tufts.allSatisfy { Int($0.leaf) < scene.picture.leaves })
        // (the game's tufts: mown lawn 8 to 20 cm, a site's own longer grass (turf.mjs `spec.grass`: up to 0.5 m in
        // this slice), Pier 39's beds 2 to 5 cm, the dunes' beach grass to 0.75 m; ranks in 0..1, rank-sorted in each chunk)
        XCTAssertTrue(tufts.tufts.allSatisfy { $0.height > 0.01 && $0.height < 0.76 && $0.rank >= 0 && $0.rank < 1 })
        for chunk in tufts.chunks.values where chunk.count > 1 {
            for i in 1..<chunk.count { XCTAssertLessThanOrEqual(tufts.tufts[chunk.first + i - 1].rank, tufts.tufts[chunk.first + i].rank) }
        }
    }
}
