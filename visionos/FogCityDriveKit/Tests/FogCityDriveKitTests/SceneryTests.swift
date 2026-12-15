import XCTest
import simd
@testable import FogCityDriveKit
#if canImport(RealityKit)
import RealityKit
import Metal
#endif

/// The street scenery captured from the running web game (node visionos/tools/capture-scenery.mjs):
/// the pack reads whole, matches its manifest, its images decode as the app decodes them, only the
/// chunks near the cab are drawn, and RealityKit builds it.
final class SceneryTests: XCTestCase {
    static let dir = Paths.visionos.appendingPathComponent("FogCityVision/Resources/Scenery/embarcadero")

    func manifest() throws -> SceneryManifest {
        try SceneryManifest.load(Self.dir.appendingPathComponent("scenery.json"))
    }

    func pack(_ m: SceneryManifest) throws -> FCMeshFile {
        let url = Self.dir.appendingPathComponent(m.file)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw XCTSkip("scenery.fcm is not captured on this machine (node visionos/tools/capture-scenery.mjs; CI captures it in the Node job)")
        }
        return try FCMeshFile(contentsOf: url)
    }

    func testTheManifestDescribesTheSlicesScenery() throws {
        let m = try manifest()
        XCTAssertEqual(m.format, "fog-city-vision-scenery")
        XCTAssertEqual(m.slice.id, "embarcadero")
        XCTAssertEqual(m.slice.id, try SliceData.load(Paths.slice).sliceId, "captured for the slice the app drives")
        XCTAssertEqual(m.slice.corridor.count, 16)
        XCTAssertTrue(m.capture.complete, "a whole-route capture")
        XCTAssertEqual(m.chunkCentre("scenery:0_1"), SIMD2(m.capture.chunkM / 2, m.capture.chunkM * 1.5))
        XCTAssertEqual(m.chunkCentre("scenery:-2_-3"), SIMD2(-1.5 * m.capture.chunkM, -2.5 * m.capture.chunkM))
        XCTAssertNil(m.chunkCentre("city"))
    }

    @MainActor
    func testThePackReadsWholeAndMatchesItsManifest() throws {
        let m = try manifest()
        let file = try pack(m)
        XCTAssertEqual(file.header.uvOrigin, "bottom-left")
        XCTAssertEqual(file.header.nodes.count, m.chunks)
        XCTAssertEqual(file.header.materials.count, m.materials)
        XCTAssertEqual(file.header.images.count, m.images)
        XCTAssertEqual(file.triangleCount, m.triangles)
        for node in file.header.nodes {
            XCTAssertNotNil(m.chunkCentre(node.name), node.name)
            for part in node.parts {
                XCTAssertLessThan(part.material, file.header.materials.count)
                let positions = file.positions(part), indices = file.indices(part)
                XCTAssertEqual(indices.count % 3, 0)
                XCTAssertLessThan(Int(indices.max() ?? 0), positions.count)
                XCTAssertTrue(positions.allSatisfy { $0.x.isFinite && $0.y.isFinite && $0.z.isFinite })
            }
        }
        for (i, image) in file.header.images.enumerated() {
            XCTAssertNotNil(FCMeshBuilder.decode(file.imageData(i)), "image \(i) (\(image.mime)) decodes through ImageIO")
        }
    }

    func testOnlyTheChunksNearTheCabAreDrawn() throws {
        let m = try manifest()
        let culling = SceneryCulling(manifest: m, centres: [m.chunkCentre("scenery:0_0")!, m.chunkCentre("scenery:1_0")!, m.chunkCentre("scenery:-4_-9")!])
        XCTAssertEqual(culling.radius, m.drawM)
        XCTAssertEqual(culling.visible(x: 84, z: 150), [true, true, false])
        XCTAssertEqual(culling.visible(x: -600, z: -1350), [false, false, true])
        // a chunk's whole square counts, so nothing nearer than the radius is ever left out
        let one = SceneryCulling(centres: [SIMD2(0, 0)], chunkM: 150, radius: 100)
        XCTAssertEqual(one.visible(x: 160, z: 0), [true], "near edge 85 m away, centre 160 m")
        XCTAssertEqual(one.visible(x: 180, z: 0), [false], "near edge 105 m away")
        XCTAssertEqual(one.visible(x: 140, z: -140), [true], "near corner 92 m away")
    }

    @MainActor
    func testRealityKitBuildsTheScenery() throws {
        if ProcessInfo.processInfo.environment["FOGCITY_SKIP_REALITYKIT"] != nil { throw XCTSkip("RealityKit skipped on this host (FOGCITY_SKIP_REALITYKIT)") }
        #if canImport(RealityKit)
        if MTLCreateSystemDefaultDevice() == nil { throw XCTSkip("no Metal device") }
        let m = try manifest()
        let file = try pack(m)
        let started = Date()
        let builder = FCMeshBuilder()
        let entity = try builder.entity(for: file, name: "scenery")
        XCTAssertEqual(entity.children.count, m.chunks)
        XCTAssertEqual(builder.stats.triangles, m.triangles)
        print("scenery: \(m.chunks) chunks, \(m.triangles) triangles, \(builder.stats.textures) textures built in \(String(format: "%.1f", Date().timeIntervalSince(started))) s")
        #endif
    }
}
