import XCTest
import simd
@testable import FogCityDriveKit

/// The bay as the game's water shader draws it (tools/bay-water.mjs, export-scene.mjs bay.fcm): the
/// scene's record, the file's squares and materials, and how the app moves the waves and the far
/// disc (BayWaves). The drift's numbers are the game's clear look (atmosphere.js: the low wind
/// [7, -1] times 0.9 k a second, k = min(1.4, 0.35 + 0.12 |wind|)); visionos/tests/bay-water.spec-node.mjs
/// holds the same record to the game's files. The surf line along the seawalls (the game's shore
/// foam at its first frame) is a node of its own in one see-through material.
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
        XCTAssertEqual(bay.materials, (0..<12).map { "bay-body-\($0)" } + ["bay-far", "bay-surf", "bay-wake"])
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
        for m in file.header.materials where m.name != "bay-surf" && m.name != "bay-wake" {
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

    func testTheSurfLiesJustOverTheBodyInTheFoamsOwnSeeThroughGlow() throws {
        let bay = try bay()
        let surf = try XCTUnwrap(bay.surf, "scene.json has no surf: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(surf.node, "bay-surf")
        XCTAssertEqual(surf.material, "bay-surf")
        XCTAssertEqual(surf.levels, 5)
        XCTAssertEqual(surf.texelM, 0.5, accuracy: 1e-9)
        XCTAssertEqual(surf.triangles, surf.squares * 2)
        XCTAssertGreaterThan(surf.squares, 1_000)
        let lift: Double = surf.y - bay.y
        XCTAssertGreaterThan(lift, 0.005)
        XCTAssertLessThan(lift, 0.05)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(bay.file))
        let m = try XCTUnwrap(file.header.materials.first { $0.name == surf.material })
        // (no light on it: black, no mirror; see-through by the foam picture, its own mips; no depth written)
        XCTAssertEqual(Array(m.base.prefix(3)), [0, 0, 0])
        XCTAssertEqual(m.specular ?? 1, 0, accuracy: 1e-9)
        XCTAssertEqual(m.alpha, "blend")
        XCTAssertEqual(m.depthWrite, false)
        XCTAssertEqual(m.wrap, "clamp")
        XCTAssertNotNil(m.opacityTex)
        XCTAssertEqual(m.opacityMips?.count, surf.levels - 1)
        let glow = try XCTUnwrap(m.emissive)
        XCTAssertEqual(glow.count, 3)
        // (the game's foam light on a clear day: vec3(0.7, 0.73, 0.74))
        XCTAssertEqual(glow[0], 0.7, accuracy: 1e-6)
        XCTAssertEqual(glow[1], 0.73, accuracy: 1e-6)
        XCTAssertEqual(glow[2], 0.74, accuracy: 1e-6)
        let node = try XCTUnwrap(file.header.nodes.first { $0.name == surf.node })
        XCTAssertEqual(node.parts.count, 1)
        let part = node.parts[0]
        XCTAssertEqual(part.indexCount / 3, surf.triangles)
        let positions = file.positions(part)
        let uvs = try XCTUnwrap(file.uvs(part))
        XCTAssertEqual(positions.count, surf.squares * 4)
        for i in stride(from: 0, to: positions.count, by: 4) {
            let a = positions[i]
            let c = positions[i + 2]
            XCTAssertEqual(a.y, Float(surf.y), accuracy: 1e-6)
            // (a 20 m square on the body's own grid)
            let wide: Float = c.x - a.x
            let deep: Float = c.z - a.z
            XCTAssertEqual(wide, Float(bay.cellM), accuracy: 1e-4)
            XCTAssertEqual(deep, Float(bay.cellM), accuracy: 1e-4)
            // (its cell's picture, inside the picture)
            let u0: Float = uvs[i].x
            let v0: Float = uvs[i].y
            let u1: Float = uvs[i + 2].x
            let v1: Float = uvs[i + 2].y
            XCTAssertGreaterThan(u0, 0)
            XCTAssertLessThan(u1, 1)
            XCTAssertLessThan(u0, u1)
            XCTAssertGreaterThan(v0, v1)
            XCTAssertLessThan(v0, 1)
            XCTAssertGreaterThan(v1, 0)
        }
    }

    /// The boats' wakes: a shape for each kind at each speed its lanes sail it, in the boat's own
    /// frame (its middle at the origin, its bow toward -z), over the surf and the body, in the
    /// foam's see-through glow.
    func testEachWakeShapeLiesInItsBoatsFrameOverTheWaterInTheFoamsGlow() throws {
        let bay = try bay()
        let wakes = try XCTUnwrap(bay.wakes, "scene.json has no wakes: run node visionos/tools/export-scene.mjs")
        let surf = try XCTUnwrap(bay.surf)
        XCTAssertEqual(wakes.material, "bay-wake")
        XCTAssertEqual(wakes.cells.count, 19)
        XCTAssertEqual(wakes.triangles, wakes.bands * 8)
        XCTAssertGreaterThan(wakes.y, surf.y)
        XCTAssertLessThan(wakes.y, 0)
        // (the kinds as BoatKind has them: two ferry speeds, two ship, seven sloop, eight launch)
        var kinds: [Int: Int] = [:]
        for cell in wakes.cells { kinds[cell.kind, default: 0] += 1 }
        XCTAssertEqual(kinds, [BoatKind.ferry.rawValue: 2, BoatKind.ship.rawValue: 2, BoatKind.sail.rawValue: 7, BoatKind.motor.rawValue: 8])
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(bay.file))
        let m = try XCTUnwrap(file.header.materials.first { $0.name == wakes.material })
        XCTAssertEqual(Array(m.base.prefix(3)), [0, 0, 0])
        XCTAssertEqual(m.specular ?? 1, 0, accuracy: 1e-9)
        XCTAssertEqual(m.alpha, "blend")
        XCTAssertEqual(m.depthWrite, false)
        XCTAssertEqual(m.wrap, "clamp")
        XCTAssertEqual(m.opacityMips?.count, wakes.levels - 1)
        for cell in wakes.cells {
            let node = try XCTUnwrap(file.header.nodes.first { $0.name == cell.node }, cell.node)
            XCTAssertEqual(node.parts.count, 1)
            let part = node.parts[0]
            XCTAssertEqual(part.indexCount / 3, wakes.triangles)
            XCTAssertEqual(file.header.materials[part.material].name, wakes.material)
            let positions = file.positions(part)
            XCTAssertEqual(positions.count, (wakes.bands + 1) * 5)
            // (its first row 2 m ahead of the bow, its last at the reach; along its track, z = back - length / 2)
            let bowZ: Float = Float(-2 - cell.length / 2)
            let endZ: Float = Float(cell.reach - cell.length / 2)
            XCTAssertEqual(positions[2].z, bowZ, accuracy: 1e-3, cell.node)
            XCTAssertEqual(positions[2].x, 0, accuracy: 1e-6)
            XCTAssertEqual(positions[positions.count - 3].z, endZ, accuracy: 1e-2, cell.node)
            XCTAssertEqual(positions[0].y, Float(wakes.y), accuracy: 1e-6)
            // (the wedge opens behind the bow: wider at the reach than at the bow)
            let nearWide: Float = positions[4].x - positions[0].x
            let farWide: Float = positions[positions.count - 1].x - positions[positions.count - 5].x
            XCTAssertGreaterThan(farWide, nearWide)
        }
    }

    /// The bay's disc in the game's rings (art/water.js waterDisc, run in Node: 513 corners, 2,688
    /// indices summing to 607,488, its first and last triangles and four corners at radius 1).
    func testTheBaysDiscIsTheGamesRings() {
        let corners = WaterDisc.corners(radius: 1)
        let indices = WaterDisc.indices()
        XCTAssertEqual(corners.count, 513)
        XCTAssertEqual(indices.count, 2688)
        XCTAssertEqual(Array(indices.prefix(6)), [0, 1, 2, 0, 2, 3])
        XCTAssertEqual(Array(indices.suffix(6)), [384, 512, 385, 384, 385, 257])
        var sum = 0
        for i in indices { sum += Int(i) }
        XCTAssertEqual(sum, 607_488)
        let want: [(Int, Float, Float)] = [(1, 0.0012, 0), (33, 0, -0.0012), (129, 0.012, 0), (512, 0.9987954, 0.0490677)]
        for (k, x, z) in want {
            XCTAssertEqual(corners[k].x, x, accuracy: 1e-6, "corner \(k)")
            XCTAssertEqual(corners[k].y, z, accuracy: 1e-6, "corner \(k)")
        }
    }
}
