import XCTest
import RealityKit
import FogCityDriveKit
@testable import FogCityVision

/// Runs inside the visionOS app on the simulator: the app's own bundle carries the game's driving
/// code, the slice and the exported scene, and they drive and build there.
final class FogCityVisionTests: XCTestCase {
    var scene: URL { Bundle.main.resourceURL!.appendingPathComponent("Scene/embarcadero") }

    func testTheAppBundleCarriesTheGame() throws {
        XCTAssertNotNil(Bundle.main.url(forResource: "DriveCore", withExtension: "js"))
        XCTAssertNotNil(Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json"))
        XCTAssertNotNil(Bundle.main.url(forResource: "MarinaSky", withExtension: "png"), "the game's baked sky")
        let manifest = try SceneManifest.load(scene.appendingPathComponent("scene.json"))
        for file in manifest.files.keys {
            XCTAssertTrue(FileManager.default.fileExists(atPath: scene.appendingPathComponent(file).path), file)
        }
    }

    func testTheDriveRunsInTheAppsJavaScriptCore() throws {
        let core = try DriveCore(bundleURL: Bundle.main.url(forResource: "DriveCore", withExtension: "js")!,
                                 sliceURL: Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json")!)
        let start = core.frame
        var times: [Double] = []
        for _ in 0..<900 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            core.step(.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0))
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
        }
        times.sort()
        print("visionOS simulator JSC tick: median \(String(format: "%.3f", times[times.count / 2])) ms, p99 \(String(format: "%.3f", times[times.count * 99 / 100])) ms (simulator timing; the headset needs its own measurement)")
        XCTAssertGreaterThan(core.frame.routeS, start.routeS + 80, "15 s of assisted driving moves the taxi along the Embarcadero")
        XCTAssertEqual(core.frame[.grounded], 1, "the taxi sits on the road")
    }

    @MainActor
    func testTheCabAndCityBuildOnVisionOS() throws {
        let manifest = try SceneManifest.load(scene.appendingPathComponent("scene.json"))
        let builder = FCMeshBuilder()
        let cab = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(manifest.cab.file)), name: "cab")
        XCTAssertNotNil(cab.findEntity(named: "steering_wheel"))
        let city = try builder.entity(for: FCMeshFile(contentsOf: scene.appendingPathComponent(manifest.city.file)), name: "city")
        XCTAssertEqual(city.children.count, manifest.city.chunks)
        print("visionOS built \(builder.stats.meshes) meshes, \(builder.stats.triangles) triangles, \(builder.stats.textures) textures")
    }
}
