import XCTest
import simd
@testable import FogCityDriveKit

/// The coastal lawns' darker thatch among the grass blades near the cab (waterfront/landscape/
/// coastal-shader.mjs amongBlades). Fixtures/reference-thatch.json holds core/thatch-shade.mjs's layer
/// on the scene's thatch.bin at six cab places along the drive's ways. Here: the kit's ThatchShade makes
/// the same corners, normals, ramp u and triangles at each; its amongBlades is the game's; the layer's
/// materials are see-through by the ramp, write no depth and are so tinted that the layer darkens a
/// lawn of the site's mean turf colour as the game's shader does.
final class ThatchTests: XCTestCase {
    struct Reference: Decodable {
        struct Layer: Decodable {
            var id: String
            var material: Int
            var corners: Int
            var indices: Int
            /// Sums of the corners' x, y, z (from the origin), normals' x, y, z and u, v.
            var sums: [Double]
            /// [corner, x, y, z, nx, ny, nz, u, v].
            var samples: [[Double]]
            var triangles: [Int]
        }
        struct Point: Decodable {
            var way: String
            var s: Double
            var x: Double
            var z: Double
            var origin: [Double]
            var layers: [Layer]
        }
        var source: String
        var radius: Double
        var places: Int
        var points: [Point]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-thatch.json")))
    }

    func shade() throws -> ThatchShade {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.thatch, "the scene has no thatch: run node visionos/tools/export-scene.mjs")
        return try ThatchShade(sceneDir: Paths.scene, scene: scene)
    }

    func testTheLayerIsTheOneTheSumsMakeAtEachPlace() throws {
        let ref = try reference(), shade = try shade()
        XCTAssertEqual(ref.radius, shade.scene.radius)
        // (export-reference.mjs exportThatchReference: the place with the most thatch and five spread along the ways, one fewer when it is one of them)
        XCTAssertTrue((5...6).contains(ref.points.count), "\(ref.points.count) places")
        for point in ref.points {
            let at = "\(point.way) \(point.s)"
            let mesh = shade.mesh(x: point.x, z: point.z, origin: SIMD3(point.origin[0], point.origin[1], point.origin[2]))
            XCTAssertEqual(mesh.parts.map(\.material), point.layers.map(\.material), at)
            XCTAssertEqual(mesh.vertices.count, point.layers.reduce(0) { $0 + $1.corners }, at)
            XCTAssertEqual(mesh.uvs.count, mesh.vertices.count, at)
            var start = 0
            for (part, layer) in zip(mesh.parts, point.layers) {
                XCTAssertEqual(part.indexCount, layer.indices, "\(at) \(layer.id)")
                var sums = [Double](repeating: 0, count: 8)
                for c in start..<(start + layer.corners) {
                    let v = mesh.vertices[c], uv = mesh.uvs[c]
                    let row = [v.position.x, v.position.y, v.position.z, v.normal.x, v.normal.y, v.normal.z, uv.x, uv.y].map(Double.init)
                    for a in 0..<8 { sums[a] += row[a] }
                    // (every corner inside the part's box, and over the lawn)
                    XCTAssertTrue(all(v.position .>= part.low) && all(v.position .<= part.high), "\(at) \(layer.id) corner \(c - start)")
                    XCTAssertGreaterThan(v.normal.y, 0.5, "\(at) \(layer.id) corner \(c - start) faces up")
                }
                for a in 0..<3 { XCTAssertEqual(sums[a], layer.sums[a], accuracy: 0.05 + 1e-5 * abs(layer.sums[a]), "\(at) \(layer.id) sum \(a)") }
                for a in 3..<8 { XCTAssertEqual(sums[a], layer.sums[a], accuracy: 0.01, "\(at) \(layer.id) sum \(a)") }
                for sample in layer.samples {
                    let c = start + Int(sample[0]), v = mesh.vertices[c], uv = mesh.uvs[c]
                    let got = [v.position.x, v.position.y, v.position.z, v.normal.x, v.normal.y, v.normal.z, uv.x, uv.y].map(Double.init)
                    for a in 0..<8 { XCTAssertEqual(got[a], sample[a + 1], accuracy: a < 3 ? 2e-4 : 1e-5, "\(at) \(layer.id) corner \(Int(sample[0])) value \(a)") }
                }
                let first = mesh.indices[part.indexOffset..<(part.indexOffset + min(layer.triangles.count, part.indexCount))].map { Int($0) - start }
                XCTAssertEqual(first, layer.triangles, "\(at) \(layer.id) triangles")
                start += layer.corners
            }
        }
    }

    func testTheShadeThinsAsTheGamesAmongBlades() throws {
        let shade = try shade()
        // coastal-shader.mjs: 1 - smoothstep(radius * 0.35, radius, d), the field's radius 40 at the look's level
        XCTAssertEqual(shade.scene.radius, 40)
        XCTAssertEqual(shade.scene.near, 0.35, accuracy: 1e-12)
        XCTAssertEqual(shade.among(0), 1)
        XCTAssertEqual(shade.among(14), 1, accuracy: 1e-12)
        XCTAssertEqual(shade.among(27), 0.5, accuracy: 1e-12)
        // (typed steps: Xcode 16 gives up on the literal sum in one expression)
        let t: Double = 6.0 / 26.0
        let smooth: Double = t * t * (3.0 - 2.0 * t)
        XCTAssertEqual(shade.among(20), 1.0 - smooth, accuracy: 1e-12)
        XCTAssertEqual(shade.among(40), 0)
        XCTAssertEqual(shade.among(55), 0)
        // (the ramp: texel i holds i, read at its middle)
        XCTAssertEqual(shade.rampU(0), 0.5 / 256, accuracy: 1e-7)
        XCTAssertEqual(shade.rampU(1), 255.5 / 256, accuracy: 1e-7)
        // past the radius of every lawn there is no layer at all (the Ferry Building)
        XCTAssertTrue(shade.mesh(x: 0, z: 0).parts.isEmpty)
    }

    func testTheLayerDarkensTheLawnAsTheGamesShader() throws {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.thatch)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        XCTAssertEqual(file.header.nodes.count, 0, "the app makes the layer")
        XCTAssertEqual(file.header.images.count, 1, "the ramp")
        XCTAssertEqual(scene.shade, [0.7, 0.76, 0.66])
        XCTAssertEqual(scene.opacity, 0.34, accuracy: 1e-6)
        XCTAssertGreaterThanOrEqual(scene.sites.count, 2)
        for site in scene.sites {
            let m = file.header.materials[site.material]
            XCTAssertEqual(m.name, "thatch-\(site.id)")
            XCTAssertEqual(m.alpha, "blend")
            XCTAssertEqual(m.depthWrite, false, "the layer never hides what is drawn after it")
            XCTAssertEqual(m.opacityTex, 0)
            XCTAssertEqual(m.filter, "linear")
            XCTAssertEqual(m.wrap, "clamp")
            XCTAssertEqual(m.roughness ?? 0, 1, accuracy: 1e-6, "the lawn's finish")
            XCTAssertEqual(m.metallic ?? 1, 0, accuracy: 1e-6)
            XCTAssertNil(m.specular, "the lawn's own specular")
            XCTAssertEqual(Double(m.base[3]), scene.opacity, accuracy: 1e-6)
            // over a lawn of the site's mean colour c, c (1 - a) + a b is c x the game's mix(1, shade, w) with a = opacity x w
            for w in [0.0, 0.25, 0.6, 1.0] {
                let a = scene.opacity * w
                for k in 0..<3 {
                    let c = site.turfMean[k]
                    XCTAssertEqual(c * (1 - a) + a * Double(m.base[k]), c * (1 + (scene.shade[k] - 1) * w), accuracy: 1e-5, "\(site.id) channel \(k) at \(w)")
                }
            }
        }
    }

    func testMakingTheLayerAtTheBusiestPlace() throws {
        let ref = try reference(), shade = try shade()
        let busiest = try XCTUnwrap(ref.points.first)
        var made = 0
        let start = Date()
        for k in 0..<20 { made += shade.mesh(x: busiest.x + Double(k) * 0.05, z: busiest.z).indices.count / 3 }
        let ms = Date().timeIntervalSince(start) * 1000 / 20
        print("thatch layer made in \(String(format: "%.2f", ms)) ms (\(made / 20) triangles) at \(busiest.way) \(busiest.s)")
        XCTAssertGreaterThan(made, 0)
    }
}
