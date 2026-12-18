import XCTest
import simd
@testable import FogCityDriveKit

/// The groups of people doing things together on Marina Green and in Golden Gate Park (the web
/// game's waterfront/park-life/index.js, run by the drive core: visionos/core/park-life.mjs;
/// visionos/tests/park-life.spec-node.mjs holds the drive's parts to the game's own, part for part,
/// along the whole drive). Here: the scene's figure shapes, and each group as the kit builds and
/// poses it against where the game's figures draw it (Fixtures/reference-park-life.json: the
/// game's own instance matrices and colours on the shapes as the scene welds them, its shader's
/// normals, the colours as the game shows them), and the drive telling the park through the loop.
final class ParkLifeTests: XCTestCase {
    struct Reference: Decodable {
        var source: String
        var ticks: Int
        var info: ParkLifeInfo
        var poses: [Double]
        /// [group, part, corner, x, y, z, nx, ny, nz, r, g, b (8-bit sRGB)].
        var corners: [[Double]]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-park-life.json")))
    }

    func shapes() throws -> (SceneManifest.ParkLife, ParkFigureShapes, FCMeshFile) {
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.parkLife, "the scene has no park figures: run node visionos/tools/export-scene.mjs")
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        return (scene, try ParkFigureShapes(file: file, scene: scene), file)
    }

    func testTheScenesFiguresAreTheGamesShapes() throws {
        let (scene, figures, file) = try shapes()
        XCTAssertEqual(scene.file, "park-figures.fcm")
        XCTAssertEqual(scene.source, "waterfront/park-life/figures.js")
        XCTAssertEqual(scene.shapes, ["head", "hair0", "hair1", "hair2", "torso", "hips", "skirt", "limb", "ball", "shoe", "skate", "cone"])
        XCTAssertEqual(scene.hair, ["hair0", "hair1", "hair2"])
        XCTAssertEqual(scene.part, 12)
        // (figures.js: the figure finish roughness .82, the hair's .6, neither metal)
        XCTAssertEqual(file.header.materials.map(\.name), ["park-figure", "park-hair"])
        XCTAssertEqual(file.header.materials.map { $0.roughness ?? 1 }, [0.82, 0.6])
        XCTAssertEqual(file.header.materials.map { $0.metallic ?? 0 }, [0, 0])
        XCTAssertEqual(figures.shapes.map(\.name), scene.shapes)
        for shape in figures.shapes {
            let listed = try XCTUnwrap(scene.nodes[shape.name])
            XCTAssertEqual(shape.positions.count, listed.vertices, shape.name)
            XCTAssertEqual(shape.indices.count, listed.triangles * 3, shape.name)
            XCTAssertEqual(shape.normals.count, shape.positions.count)
            XCTAssertEqual(shape.colours.count, shape.positions.count)
            XCTAssertEqual(shape.material, scene.hair.contains(shape.name) ? 1 : 0)
            XCTAssertTrue(shape.indices.allSatisfy { Int($0) < shape.positions.count })
        }
    }

    func testEachGroupIsDrawnWhereTheGamesFiguresAre() throws {
        let ref = try reference()
        let (scene, figures, _) = try shapes()
        XCTAssertEqual(ref.source, "waterfront/park-life/index.js")
        XCTAssertEqual(ref.info.shapes, scene.shapes)
        XCTAssertEqual(ref.info.part, scene.part)
        XCTAssertEqual(ref.info.groups.count, 3)
        let offsets = ParkGroupMesh.offsets(ref.info)
        XCTAssertEqual(ref.poses.count, ref.info.groups.reduce(0) { $0 + $1.partCount } * ref.info.part)
        let meshes = ref.info.groups.map { ParkGroupMesh(group: $0, shapes: figures) }
        var posed: [[ParkVertex]] = []
        ref.poses.withUnsafeBufferPointer { poses in
            for mesh in meshes {
                var out = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: mesh.vertexCount)
                let bounds = out.withUnsafeMutableBufferPointer { mesh.pose(poses, from: offsets[mesh.id] ?? -1, partSize: ref.info.part, shapes: figures, into: $0) }
                XCTAssertNotNil(bounds, "group \(mesh.id) drawn")
                if let bounds { XCTAssertLessThan(simd_length(bounds.high - bounds.low), 60, "a group's figures stand together") }
                posed.append(out)
            }
        }
        for (group, mesh) in zip(ref.info.groups, meshes) {
            XCTAssertTrue(mesh.fits(group))
            XCTAssertEqual(mesh.parts.count, group.partCount)
            // (every part a copy of its shape's corners and triangles, each in its finish)
            let triangles = mesh.parts.reduce(0) { $0 + figures.shapes[$1.shape].indices.count / 3 }
            XCTAssertEqual((mesh.indices[0].count + mesh.indices[1].count) / 3, triangles)
            XCTAssertTrue(mesh.indices.joined().allSatisfy { Int($0) < mesh.vertexCount })
            XCTAssertEqual(mesh.uvs.count, mesh.vertexCount)
            XCTAssertEqual(mesh.palette.count, mesh.side * mesh.side)
        }
        XCTAssertGreaterThan(ref.corners.count, 100)
        for corner in ref.corners {
            let g = Int(corner[0]), k = Int(corner[1]), v = Int(corner[2])
            let mesh = meshes[g], part = mesh.parts[k]
            XCTAssertLessThan(v, part.count)
            let vertex = posed[g][part.first + v]
            // (the game's matrices are float32 five kilometres out: good to a millimetre or so)
            let world = SIMD3<Double>(vertex.position) + mesh.origin
            for i in 0..<3 {
                XCTAssertEqual(world[i], corner[3 + i], accuracy: 2e-3, "group \(g) part \(k) corner \(v)")
                XCTAssertEqual(Double(vertex.normal[i]), corner[6 + i], accuracy: 2e-3, "group \(g) part \(k) corner \(v) normal")
            }
            let uv = mesh.uvs[part.first + v]
            let slot = Int(uv.x * Float(mesh.side)) + Int((1 - uv.y) * Float(mesh.side)) * mesh.side
            let texel = mesh.palette[slot]
            for i in 0..<3 { XCTAssertEqual(Double(texel[i]), corner[9 + i], accuracy: 1, "group \(g) part \(k) corner \(v) colour") }
        }
    }

    func testAMemberNotDrawnThisTickHasNoSize() throws {
        let ref = try reference()
        let (_, figures, _) = try shapes()
        let group = ref.info.groups[0]
        let mesh = ParkGroupMesh(group: group, shapes: figures)
        var poses = Array(ref.poses.prefix(group.partCount * ref.info.part))
        let first = group.members[0].count
        for i in 0..<(first * ref.info.part) { poses[i] = 0 }
        var out = [ParkVertex](repeating: ParkVertex(position: SIMD3(repeating: 9), normal: .zero), count: mesh.vertexCount)
        _ = poses.withUnsafeBufferPointer { p in out.withUnsafeMutableBufferPointer { mesh.pose(p, from: 0, partSize: ref.info.part, shapes: figures, into: $0) } }
        let firstMemberEnd = mesh.parts[first - 1].first + mesh.parts[first - 1].count
        XCTAssertTrue(out[0..<firstMemberEnd].allSatisfy { $0.position == .zero }, "the first member's corners all at the origin")
        XCTAssertTrue(out[firstMemberEnd...].contains { $0.position != .zero }, "the others drawn")
        // (poses too short for the group: nothing written)
        var untouched = [ParkVertex](repeating: ParkVertex(position: SIMD3(repeating: 9), normal: .zero), count: mesh.vertexCount)
        let short = Array(poses.prefix(10))
        XCTAssertNil(short.withUnsafeBufferPointer { p in untouched.withUnsafeMutableBufferPointer { mesh.pose(p, from: 0, partSize: ref.info.part, shapes: figures, into: $0) } })
        XCTAssertTrue(untouched.allSatisfy { $0.position == SIMD3(repeating: 9) })
    }

    func testTheGamesColoursAsAPicture() {
        // (three's convertLinearToSRGB, eight bits)
        XCTAssertEqual(ParkGroupMesh.srgb8(SIMD3(0, 1, 2)), SIMD3(0, 255, 255))
        XCTAssertEqual(ParkGroupMesh.srgb8(SIMD3(0.5, 0.2140, 0.0031308 / 2)), SIMD3(188, 127, 5))
    }

    /// At the Ferry Building every park is far: the drive tells no group, and the loop carries that.
    func testTheDriveTellsTheParkAsleepAtTheStart() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertEqual(core.parkLifeVersion(), 0)
        let info = try XCTUnwrap(core.parkLife(), "the drive has park life")
        XCTAssertEqual(info.shapes.count, 12)
        XCTAssertEqual(info.part, 12)
        XCTAssertTrue(info.groups.isEmpty)
        XCTAssertTrue(core.parkLifePoses().isEmpty)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: SIMD3(-0.37, 1.155, 0.855), plan: .cruise)
        XCTAssertEqual(loop.standing().parkLife?.groups.count, 0)
        var reads = 0
        for _ in 0..<30 {
            let out = loop.update(dt: 1.0 / 90, inputs: DriveLoop.Inputs())
            XCTAssertEqual(out.parkLife?.groups.count, 0)
            XCTAssertTrue(out.parkPoses.isEmpty)
            reads = out.parkRead
        }
        XCTAssertGreaterThan(reads, 1, "read again after the ticks")
    }
}
