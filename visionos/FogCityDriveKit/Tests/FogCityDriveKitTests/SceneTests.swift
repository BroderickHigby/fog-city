import XCTest
import simd
@testable import FogCityDriveKit
#if canImport(RealityKit)
import RealityKit
import Metal
#endif

/// The exported scene (node visionos/tools/export-scene.mjs) reads and builds.
final class SceneTests: XCTestCase {
    func manifest() throws -> SceneManifest {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        return try SceneManifest.load(url)
    }

    func testEveryMeshFileReadsAndHangsTogether() throws {
        let scene = try manifest()
        XCTAssertEqual(scene.format, "fog-city-vision-scene")
        let files = [scene.city.file, scene.cab.file] + scene.landmarks.map(\.file)
        for name in files {
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(name))
            XCTAssertEqual(file.header.uvOrigin, "bottom-left")
            XCTAssertGreaterThan(file.triangleCount, 0, name)
            for node in file.header.nodes {
                XCTAssertLessThan(node.parent, file.header.nodes.count)
                for part in node.parts {
                    XCTAssertLessThan(part.material, file.header.materials.count, name)
                    let indices = file.indices(part)
                    XCTAssertEqual(indices.count % 3, 0)
                    XCTAssertLessThan(Int(indices.max() ?? 0), part.vertexCount, "\(name) \(node.name)")
                    XCTAssertTrue(file.positions(part).allSatisfy { $0.x.isFinite && $0.y.isFinite && $0.z.isFinite })
                }
            }
        }
        // the eye sits in the driver's seat of the cab, over the seat and behind the wheel
        XCTAssertLessThan(scene.eye.x, 0)
        XCTAssertGreaterThan(scene.eye.y, 0.9)
        XCTAssertGreaterThan(scene.eye.z, 0.4)
        XCTAssertEqual(scene.landmarks.contains { $0.id == "ferry-building" }, true)
    }

    func testTheSliceTheAppDrawsMatchesTheScene() throws {
        let scene = try manifest()
        let slice = try SliceData.load(Paths.slice)
        XCTAssertEqual(slice.sliceId, "embarcadero")
        XCTAssertEqual(slice.drive.finishName, "Pier 39")
        XCTAssertGreaterThan(slice.props.count, 100)
        XCTAssertEqual(slice.audio.bayFm.preferences.music, "bayFmOn")
        XCTAssertFalse(scene.files.isEmpty)
    }

    #if canImport(RealityKit)
    /// RealityKit needs a working Metal device: hosted Intel Mac VMs crash inside it (signal 8), so
    /// that job sets FOGCITY_SKIP_REALITYKIT and leaves these to the Apple silicon job.
    func requireRealityKit() throws {
        if ProcessInfo.processInfo.environment["FOGCITY_SKIP_REALITYKIT"] != nil { throw XCTSkip("RealityKit skipped on this host (FOGCITY_SKIP_REALITYKIT)") }
        if MTLCreateSystemDefaultDevice() == nil { throw XCTSkip("no Metal device") }
    }

    @MainActor
    func testRealityKitBuildsTheCabAndTheFerryBuilding() throws {
        try requireRealityKit()
        let scene = try manifest()
        let builder = FCMeshBuilder()
        let cab = try builder.entity(for: FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.cab.file)), name: "cab")
        for name in ["steering_wheel", "wheel_FL", "wheel_RR", "body"] { XCTAssertNotNil(cab.findEntity(named: name), name) }
        guard let ferry = scene.landmarks.first(where: { $0.id == "ferry-building" }) else { return XCTFail("no Ferry Building") }
        let building = try builder.entity(for: FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(ferry.file)), name: ferry.id)
        let bounds = building.visualBounds(relativeTo: nil)
        XCTAssertGreaterThan(bounds.extents.y, 20, "the clock tower stands")
        print("RealityKit built \(builder.stats.meshes) meshes, \(builder.stats.materials) materials, \(builder.stats.textures) textures, \(builder.stats.triangles) triangles")
    }

    @MainActor
    func testRealityKitBuildsTheCity() throws {
        try requireRealityKit()
        let scene = try manifest()
        let builder = FCMeshBuilder()
        let t0 = Date()
        let city = try builder.entity(for: FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.city.file)), name: "city")
        print("city: \(city.children.count) chunks, \(builder.stats.triangles) triangles, \(builder.stats.materials) materials in \(String(format: "%.2f", Date().timeIntervalSince(t0))) s")
        XCTAssertEqual(city.children.count, scene.city.chunks)
    }
    #endif
}
