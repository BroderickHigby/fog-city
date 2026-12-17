import XCTest
import simd
@testable import FogCityDriveKit
#if canImport(RealityKit)
import RealityKit
import Metal
#endif

/// The land round the bay: the game's landform masses with pictures of its own land material
/// (export-scene.mjs far-land.mjs, far-land.fcm), placed for the eye as landforms.js's vertex shader
/// places them, inside the app's sky. The numbers are Node's (visionos/tests/far-land.spec-node.mjs
/// works the same literals out with far-land.mjs placeLand, held to the game's compressDistance).
final class FarLandTests: XCTestCase {
    func farLand() throws -> SceneManifest.FarLand {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        return try XCTUnwrap(try SceneManifest.load(url).farLand, "scene.json has no farLand: run node visionos/tools/export-scene.mjs")
    }

    func testTheSceneRecordsTheGamesFitAndEveryMassAtEveryEye() throws {
        let land = try farLand()
        XCTAssertEqual(land.file, "far-land.fcm")
        XCTAssertEqual(land.fit.water, 0.985)
        XCTAssertEqual(land.fit.land, 0.955)
        XCTAssertEqual(land.fit.knee, 0.63)
        XCTAssertEqual(land.fit.earthRadius, 7.32e6)
        XCTAssertEqual(land.stations.count, 4)
        XCTAssertEqual(land.masses.map(\.id), ["alcatraz", "angel", "yerba-buena", "marin", "east-bay", "diablo", "mission", "san-bruno"])
        for mass in land.masses {
            XCTAssertEqual(mass.materials, (0..<land.stations.count).map { "land-\(mass.id)-\($0)" })
            XCTAssertEqual(mass.kind, mass.id == "alcatraz" ? "palette" : "top")
            XCTAssertLessThan(mass.nearM, mass.farM)
        }
    }

    func testTheFitStandsTheLandOnTheWaterInsideTheDome() throws {
        let fit = FarLandFit(skyRadius: 9_000, fit: try farLand().fit)
        XCTAssertEqual(fit.far, 9_045.685, accuracy: 0.01)
        XCTAssertEqual(fit.waterRadius, 8_910, accuracy: 0.01)
        XCTAssertEqual(fit.maxR, 8_638.629, accuracy: 0.01)
        XCTAssertEqual(fit.knee, 5_442.337, accuracy: 0.01)
        XCTAssertEqual(fit.earthRadius, 7.32e6)
    }

    func testEachVertexIsPlacedAsTheGamesVertexShaderPlacesIt() throws {
        let fit = FarLandFit(skyRadius: 9_000, fit: try farLand().fit)
        let eye = SIMD3<Float>(105.8, 3, 192.2)
        // within the knee: where it is, lowered by the Earth's curve (4.2 km off: 1.19 m)
        let near = fit.place(SIMD3(-3_000, 60, -2_600), eye: eye)
        XCTAssertEqual(near.x, -3_000, accuracy: 0.01)
        XCTAssertEqual(near.y, 58.809, accuracy: 0.01)
        XCTAssertEqual(near.z, -2_600, accuracy: 0.01)
        // past it: pulled toward the eye along its own ray
        let far = fit.place(SIMD3(-6_800, 400, -5_000), eye: eye)
        XCTAssertEqual(far.x, -5_859.484, accuracy: 0.05)
        XCTAssertEqual(far.y, 341.527, accuracy: 0.05)
        XCTAssertEqual(far.z, -4_292.863, accuracy: 0.05)
        // however far, never past the land's reach
        let farthest = fit.place(SIMD3(60_000, 1_100, -30_000), eye: eye) - eye
        XCTAssertLessThanOrEqual((farthest.x * farthest.x + farthest.z * farthest.z).squareRoot(), fit.maxR + 0.01)
    }

    func testAMassIsPlacedAgainWhenTheEyeHasMovedFarEnoughToShow() throws {
        let fit = FarLandFit(skyRadius: 9_000, fit: try farLand().fit)
        // Alcatraz stands within the knee all along the course: only the curve's change counts
        XCTAssertEqual(fit.refreshDistance(farthest: 4_789), 500)
        XCTAssertEqual(fit.refreshDistance(farthest: 8_962), 7.299, accuracy: 0.01)
        XCTAssertEqual(fit.refreshDistance(farthest: 27_746), 1.877, accuracy: 0.01)
        XCTAssertEqual(fit.refreshDistance(farthest: 46_822), 1.587, accuracy: 0.01)
    }

    func testThePicturesOfTheTwoEyesEitherSideOfTheCabAreBlended() throws {
        let stations = try farLand().stations
        var leg = FarLandFit.stationBlend(x: stations[0][0], z: stations[0][2], stations: stations)
        XCTAssertEqual(leg.from, 0)
        XCTAssertEqual(leg.to, 1)
        XCTAssertEqual(leg.t, 0, accuracy: 1e-6)
        let mid = (x: (stations[1][0] + stations[2][0]) / 2, z: (stations[1][2] + stations[2][2]) / 2)
        leg = FarLandFit.stationBlend(x: mid.x, z: mid.z, stations: stations)
        XCTAssertEqual(leg.from, 1)
        XCTAssertEqual(leg.to, 2)
        XCTAssertEqual(leg.t, 0.5, accuracy: 1e-4)
        leg = FarLandFit.stationBlend(x: stations[3][0] - 1, z: stations[3][2], stations: stations)
        XCTAssertEqual(leg.from, 2)
        XCTAssertEqual(leg.to, 3)
        XCTAssertGreaterThan(leg.t, 0.999)
        // (one eye: its picture alone)
        leg = FarLandFit.stationBlend(x: 0, z: 0, stations: [stations[0]])
        XCTAssertEqual(leg.from, 0)
        XCTAssertEqual(leg.to, 0)
    }

    func testTheFileHoldsEveryMassInTrueMetresWithItsPictures() throws {
        let land = try farLand()
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(land.file))
        let fit = FarLandFit(skyRadius: 9_000, fit: land.fit)
        let eye = SIMD3<Float>(Float(land.stations[0][0]), 1.2, Float(land.stations[0][2]))
        for mass in land.masses {
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == mass.node }, mass.id)
            XCTAssertEqual(node.parts.count, 1)
            let part = node.parts[0]
            XCTAssertEqual(part.vertexCount, mass.vertices)
            XCTAssertEqual(part.indexCount, mass.triangles * 3)
            let uvs = try XCTUnwrap(file.uvs(part), mass.id)
            XCTAssertTrue(uvs.allSatisfy { $0.x >= 0 && $0.x <= 1 && $0.y >= 0 && $0.y <= 1 }, "\(mass.id): uvs on the picture")
            for name in mass.materials {
                let material = try XCTUnwrap(file.header.materials.first { $0.name == name }, name)
                XCTAssertEqual(material.unlit, true)
                XCTAssertEqual(material.wrap, "clamp")
                XCTAssertEqual(material.filter, mass.kind == "palette" ? "nearest" : nil)
                XCTAssertNotNil(material.baseTex)
            }
            // placed for the start's eye, all of it within the land's reach
            let points = file.positions(part)
            var placed = [SIMD3<Float>](repeating: .zero, count: points.count)
            let bounds = placed.withUnsafeMutableBufferPointer { fit.place(points, eye: eye, into: $0) }
            let reach = placed.map { p -> Float in let d = p - eye; return (d.x * d.x + d.z * d.z).squareRoot() }.max() ?? 0
            XCTAssertLessThanOrEqual(reach, fit.maxR + 0.5, mass.id)
            XCTAssertTrue(bounds.min.x <= bounds.max.x && bounds.min.z <= bounds.max.z)
        }
    }

    #if canImport(RealityKit)
    @MainActor
    func testRealityKitMakesTheLandsPicturesUnlit() throws {
        if ProcessInfo.processInfo.environment["FOGCITY_SKIP_REALITYKIT"] != nil { throw XCTSkip("RealityKit skipped on this host (FOGCITY_SKIP_REALITYKIT)") }
        if MTLCreateSystemDefaultDevice() == nil { throw XCTSkip("no Metal device") }
        let land = try farLand()
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(land.file))
        let materials = try FCMeshBuilder().materials(for: file)
        // (FarLandView reads each mass's pictures as unlit materials, to blend the second eye's over the first)
        XCTAssertEqual(materials.filter { $0 is UnlitMaterial }.count, land.masses.count * land.stations.count)
    }
    #endif
}
