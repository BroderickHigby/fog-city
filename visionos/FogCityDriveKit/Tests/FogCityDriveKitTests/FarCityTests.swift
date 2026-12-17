import XCTest
import simd
@testable import FogCityDriveKit

/// The far city past the course's tiles: the game's far cells as its page draws them, in pictures of
/// its own far material (capture-far-city.mjs, far-city.mjs, far-city.fcm), picked round the eye as the
/// game's street skyline picks them (FarCellSelection) and placed with the land's fit without the
/// Earth's curve. The cell lists are Node's (visionos/.scratch work of far-selection.ts selectFarCells
/// with far-budget.js STREET_SKYLINE over the manifest's cells; visionos/tests/far-city.spec-node.mjs
/// holds the same lists to the game's own function).
final class FarCityTests: XCTestCase {
    func farCity() throws -> SceneManifest.FarLand {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        return try XCTUnwrap(try SceneManifest.load(url).farCity, "scene.json has no farCity: run node visionos/tools/export-scene.mjs")
    }

    func testTheSceneRecordsTheGamesCellsAndItsStreetSkyline() throws {
        let city = try farCity()
        XCTAssertEqual(city.file, "far-city.fcm")
        let budget = try XCTUnwrap(city.budget)
        XCTAssertEqual(budget.radius, 3_800)
        XCTAssertEqual(budget.retainRadius, 4_900)
        XCTAssertEqual(budget.maxCells, 18)
        let cells = try XCTUnwrap(city.cells)
        XCTAssertEqual(cells.count, 33)
        XCTAssertEqual(city.stations.count, 4)
        let ids = Set(cells.map(\.id))
        for mass in city.masses {
            XCTAssertEqual(mass.curve, false, mass.id)
            let cell = try XCTUnwrap(mass.cell, mass.id)
            XCTAssertTrue(ids.contains(cell), mass.id)
            XCTAssertEqual(mass.materials, (0..<city.stations.count).map { "far-\(cell)-\(mass.kind)-\($0)" })
            if let chunk = mass.chunk { XCTAssertTrue(chunk.hasPrefix("chunk_"), mass.id) }
        }
    }

    func testTheCellsArePickedAsTheGamesSkylinePicksThem() throws {
        let city = try farCity()
        let cells = try XCTUnwrap(city.cells), budget = try XCTUnwrap(city.budget)
        // (the nearest point of a cell's bounds: f2_2 from the start)
        let f22 = try XCTUnwrap(cells.first { $0.id == "f2_2" })
        XCTAssertEqual(FarCellSelection.distance(f22.bbox, x: 105.75, z: 192.15), 3_618.868, accuracy: 0.001)
        XCTAssertEqual(FarCellSelection.distance(try XCTUnwrap(cells.first { $0.id == "f4_1" }).bbox, x: 105.75, z: 192.15), 0)
        // at the start: thirteen cells within the reach, nearest first, ties by id
        XCTAssertEqual(FarCellSelection.select(cells, x: 105.75, z: 192.15, radius: budget.radius, maxCells: budget.maxCells),
                       ["f4_1", "f4_2", "f3_1", "f3_2", "f5_1", "f4_0", "f3_0", "f5_0", "f4_3", "f3_3", "f5_3", "f2_1", "f2_2"])
        // at the finish, the Marina
        XCTAssertEqual(FarCellSelection.select(cells, x: -5_635.49, z: -919.17, radius: budget.radius, maxCells: budget.maxCells),
                       ["f2_1", "f1_1", "f1_0", "f2_2", "f1_2", "f3_1", "f3_0", "f3_2", "f0_0", "f0_2"])
        // along the drive: what was picked stays while it is within the keeping reach
        var selection = FarCellSelection(cells: cells, budget: budget)
        XCTAssertEqual(selection.update(x: 105.75, z: 192.15).sorted(),
                       ["f2_1", "f2_2", "f3_0", "f3_1", "f3_2", "f3_3", "f4_0", "f4_1", "f4_2", "f4_3", "f5_0", "f5_1", "f5_3"])
        XCTAssertEqual(selection.update(x: -1_800, z: -1_500).sorted(),
                       ["f2_1", "f2_2", "f3_0", "f3_1", "f3_2", "f3_3", "f4_0", "f4_1", "f4_2", "f4_3", "f5_0", "f5_1"])
        XCTAssertEqual(selection.update(x: -5_635.49, z: -919.17).sorted(),
                       ["f0_0", "f0_2", "f1_0", "f1_1", "f1_2", "f2_1", "f2_2", "f3_0", "f3_1", "f3_2", "f3_3", "f4_0", "f4_1", "f4_2"])
    }

    func testTheFarCityIsPlacedWithoutTheCurve() throws {
        let fit = FarLandFit(skyRadius: 9_000, fit: try farCity().fit)
        let eye = SIMD3<Float>(105.8, 3, 192.2)
        // within the knee: where it is, not lowered
        let near = fit.place(SIMD3(-3_000, 60, -2_600), eye: eye, curved: false)
        XCTAssertEqual(near.x, -3_000, accuracy: 0.01)
        XCTAssertEqual(near.y, 60, accuracy: 0.01)
        XCTAssertEqual(near.z, -2_600, accuracy: 0.01)
        // past it: pulled toward the eye along its own ray, as the land is
        let far = fit.place(SIMD3(-6_800, 120, -5_000), eye: eye, curved: false)
        XCTAssertEqual(far.x, -5_859.484, accuracy: 0.05)
        XCTAssertEqual(far.y, 104.066, accuracy: 0.05)
        XCTAssertEqual(far.z, -4_292.863, accuracy: 0.05)
        // (no curve: only the pull counts toward placing again, so a far city is placed again less often than land as far)
        XCTAssertGreaterThan(fit.refreshDistance(farthest: 8_962, curved: false), fit.refreshDistance(farthest: 8_962))
    }

    func testALandmarkFarPastTheKneeIsPlacedForTheEyeAsTheLandIs() throws {
        let fit = FarLandFit(skyRadius: 9_000, fit: try farCity().fit)
        XCTAssertEqual(fit.pulledIn(5_000), 5_000)
        XCTAssertEqual(fit.pulledIn(5_715), 5_703.694, accuracy: 0.01)
        XCTAssertEqual(fit.pulledIn(7_848), 7_132.791, accuracy: 0.05)
        // (the Ferry Building from the finish, 11 m pulled in: drawn where it stands; the ballpark,
        // Sutro Tower and the Golden Gate Bridge, 187 to 715 m: placed)
        XCTAssertFalse(fit.placesModel(reaching: 5_715))
        XCTAssertTrue(fit.placesModel(reaching: 6_602))
        XCTAssertTrue(fit.placesModel(reaching: 7_848))
        // the scene's landmarks with how far they come from the course
        let scene = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let placed = scene.landmarks.filter { $0.reachM.map { fit.placesModel(reaching: Float($0.far)) } ?? false }.map(\.id)
        XCTAssertTrue(placed.contains("golden-gate-bridge"))
        XCTAssertTrue(placed.contains("sutro-tower"))
        XCTAssertFalse(placed.contains("ferry-building"))
    }

    func testTheFileHoldsEveryPieceWithItsPictures() throws {
        let city = try farCity()
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        for mass in city.masses {
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == mass.node }, mass.id)
            XCTAssertEqual(node.parts.count, 1)
            let part = node.parts[0]
            XCTAssertEqual(part.vertexCount, mass.vertices)
            XCTAssertEqual(part.indexCount, mass.triangles * 3)
            let uvs = try XCTUnwrap(file.uvs(part), mass.id)
            XCTAssertTrue(uvs.allSatisfy { $0.x >= -1e-4 && $0.x <= 1.0001 && $0.y >= -1e-4 && $0.y <= 1.0001 }, "\(mass.id): uvs on the picture")
            for name in mass.materials {
                let material = try XCTUnwrap(file.header.materials.first { $0.name == name }, name)
                XCTAssertEqual(material.unlit, true)
                XCTAssertEqual(material.wrap, "clamp")
                XCTAssertEqual(material.filter, mass.kind == "palette" ? "nearest" : nil)
            }
        }
    }
}
