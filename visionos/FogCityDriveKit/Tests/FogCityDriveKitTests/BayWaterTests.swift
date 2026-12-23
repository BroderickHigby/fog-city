import XCTest
import simd
@testable import FogCityDriveKit

/// The bay as the game's water shader draws it (tools/bay-water.mjs, export-scene.mjs bay.fcm): the
/// scene's record, the file's squares and materials, and how the app moves the waves and the far
/// disc (BayWaves). The drift's numbers are the game's clear look (atmosphere.js: the low wind
/// [7, -1] times 0.9 k a second, k = min(1.4, 0.35 + 0.12 |wind|)); visionos/tests/bay-water.spec-node.mjs
/// holds the same record to the game's files.
final class BayWaterTests: XCTestCase {
    func bay() throws -> SceneManifest.Bay {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        return try XCTUnwrap(try SceneManifest.load(url).bay, "scene.json has no bay: run node visionos/tools/export-scene.mjs")
    }

    func testTheSceneRecordsTheBaysSquaresWavesAndSky() throws {
        let bay = try bay()
        XCTAssertEqual(bay.file, "bay.fcm")
        XCTAssertEqual(bay.node, "bay-levels")
        XCTAssertEqual(bay.levels, 12)
        XCTAssertEqual(bay.materials, (0..<12).map { "bay-body-\($0)" } + ["bay-far"])
        XCTAssertEqual(bay.farMaterial, "bay-far")
        XCTAssertEqual(bay.tileM, 252)
        XCTAssertEqual(bay.driftMps.count, 2)
        XCTAssertEqual(bay.driftMps[0], 1.0678, accuracy: 1e-4)
        XCTAssertEqual(bay.driftMps[1], -0.1525, accuracy: 1e-4)
        XCTAssertEqual(bay.y, -0.05, accuracy: 1e-9)
        XCTAssertLessThan(bay.farY, bay.y)
        XCTAssertEqual(bay.region, [-11_000, -4_700, 3_800, 6_500])
        XCTAssertEqual(bay.triangles, bay.rectangles * 2)
        XCTAssertEqual(bay.roughness, 0.06, accuracy: 1e-9)
        XCTAssertEqual(bay.specular, 0.25, accuracy: 1e-9)
        XCTAssertEqual((bay.sky.image as NSString).lastPathComponent, "VisionBaySky.jpg")
        XCTAssertEqual(bay.sky.scale, 0.5)
        XCTAssertTrue(FileManager.default.fileExists(atPath: Paths.resources.appendingPathComponent("Sky/VisionBaySky.jpg").path))
    }

    func testTheFileHoldsEachLevelsSquaresInItsMaterial() throws {
        let bay = try bay()
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(bay.file))
        XCTAssertEqual(file.header.materials.map(\.name), bay.materials)
        for m in file.header.materials {
            // (black, glowing with the body times the wave light, the waves' normal, the game's mirror)
            XCTAssertEqual(Array(m.base.prefix(3)), [0, 0, 0], m.name)
            XCTAssertNotNil(m.normalTex, m.name)
            XCTAssertNotNil(m.emissiveTex, m.name)
            let glow = try XCTUnwrap(m.emissive, m.name)
            XCTAssertEqual(glow.count, 3, m.name)
            // (the water's own colour is green-grey to blue-grey and dim: blue and green over red)
            XCTAssertGreaterThan(glow[1], glow[0], m.name)
            XCTAssertLessThan(glow.max() ?? 1, 0.2, m.name)
            XCTAssertEqual(m.roughness ?? 0, 0.06, accuracy: 1e-6, m.name)
            XCTAssertEqual(m.specular ?? 0, 0.25, accuracy: 1e-6, m.name)
            XCTAssertEqual(m.metallic ?? 1, 0, m.name)
            XCTAssertEqual(m.wrap, "repeat", m.name)
        }
        let node = try XCTUnwrap(file.header.nodes.first { $0.name == bay.node })
        XCTAssertEqual(node.parts.count, bay.levels)
        XCTAssertEqual(node.parts.map(\.material), Array(0..<bay.levels))
        XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, bay.triangles)
        for part in node.parts {
            let positions = file.positions(part)
            let uvs = try XCTUnwrap(file.uvs(part))
            let tangents = try XCTUnwrap(file.tangents(part))
            XCTAssertEqual(uvs.count, positions.count)
            XCTAssertEqual(tangents.count, positions.count)
            for i in stride(from: 0, to: positions.count, by: 97) {
                let p = positions[i]
                XCTAssertEqual(p.y, Float(bay.y), accuracy: 1e-6)
                // (the waves' picture at uv (x, -z) / tile, its frame along +x)
                XCTAssertEqual(uvs[i].x, p.x / Float(bay.tileM), accuracy: 1e-4)
                XCTAssertEqual(uvs[i].y, -p.z / Float(bay.tileM), accuracy: 1e-4)
                XCTAssertEqual(tangents[i], SIMD3<Float>(1, 0, 0))
                XCTAssertGreaterThanOrEqual(Double(p.x), bay.region[0])
                XCTAssertLessThanOrEqual(Double(p.z), bay.region[3])
            }
        }
    }

    func testTheWavesDriftWithTheWindWithinOneTile() {
        let waves = BayWaves(tileM: 252, driftMps: SIMD2<Double>(1.0678, -0.1525))
        XCTAssertEqual(waves.offset(seconds: 0), SIMD2<Float>(0, 0))
        // ten seconds: the pattern 10.678 m east and 1.525 m north, so the pictures are read that far back
        let ten = waves.offset(seconds: 10)
        XCTAssertEqual(ten.x, 1 - 10.678 / 252, accuracy: 1e-5)
        XCTAssertEqual(ten.y, 1 - 1.525 / 252, accuracy: 1e-5)
        // a whole hour on: still within one tile
        let hour = waves.offset(seconds: 3_600)
        XCTAssertTrue((0..<1).contains(hour.x) && (0..<1).contains(hour.y))
        // the water at p after t looks as the water at p - drift t did at the start
        let px: Double = 130.5, pz: Double = -77.25, t: Double = 42
        let off: SIMD2<Float> = waves.offset(seconds: t)
        let nowU: Double = px / 252 + Double(off.x)
        let nowV: Double = -pz / 252 + Double(off.y)
        let backX: Double = px - 1.0678 * t
        let backZ: Double = pz + 0.1525 * t
        let gapU: Double = nowU - backX / 252
        let gapV: Double = nowV + backZ / 252
        XCTAssertEqual(gapU, gapU.rounded(), accuracy: 1e-5)
        XCTAssertEqual(gapV, gapV.rounded(), accuracy: 1e-5)
    }

    func testTheFarDiscStandsOnWholeTilesSoItsWavesAreTheWorlds() {
        let waves = BayWaves(tileM: 252, driftMps: SIMD2<Double>(1.0678, -0.1525))
        XCTAssertEqual(waves.discCentre(eyeX: 105.8, eyeZ: 192.2), SIMD2<Double>(0, 252))
        XCTAssertEqual(waves.discCentre(eyeX: -130, eyeZ: -380), SIMD2<Double>(-252, -504))
        let c: SIMD2<Double> = waves.discCentre(eyeX: 1_000.3, eyeZ: -777.7)
        let locals: [SIMD2<Float>] = [SIMD2<Float>(0, 0), SIMD2<Float>(3_000, -1_250), SIMD2<Float>(-8_000, 6_400)]
        for local in locals {
            let uv: SIMD2<Float> = waves.uv(localX: local.x, localZ: local.y)
            let worldX: Double = c.x + Double(local.x)
            let worldZ: Double = c.y + Double(local.y)
            let du: Double = Double(uv.x) - worldX / 252
            let dv: Double = Double(uv.y) + worldZ / 252
            XCTAssertEqual(du, du.rounded(), accuracy: 1e-3)
            XCTAssertEqual(dv, dv.rounded(), accuracy: 1e-3)
        }
    }
}
