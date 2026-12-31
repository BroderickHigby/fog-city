import XCTest
import simd
@testable import FogCityDriveKit

/// The groups of people doing things together on Marina Green and in Golden Gate Park (the web
/// game's waterfront/park-life/index.js, run by the drive core: visionos/core/park-life.mjs;
/// visionos/tests/park-life.spec-node.mjs holds the drive's parts to the game's own, part for part,
/// along the whole drive, and their props prop for prop). Here: the scene's figure and prop
/// shapes, the props drawn where the game's own props are, and each group as the kit builds and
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
        struct Props: Decodable {
            var poses: [Double]
            /// [prop, corner, x, y, z, nx, ny, nz, r, g, b (8-bit sRGB; -1 where the finish holds the colour)].
            var corners: [[Double]]
        }
        var props: Props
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
        // (figures.js: the figure finish roughness .82, the hair's .6, neither metal; then the props' finishes)
        XCTAssertEqual(file.header.materials.map(\.name), ["park-figure", "park-hair", "park-prop", "park-prop-glow", "park-bubble", "park-board", "park-string"])
        XCTAssertEqual(file.header.materials.prefix(2).map { $0.roughness ?? 1 }, [0.82, 0.6])
        XCTAssertEqual(file.header.materials.prefix(2).map { $0.metallic ?? 0 }, [0, 0])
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

    func props() throws -> (SceneManifest.ParkLife.Props, ParkPropShapes, FCMeshFile) {
        let (scene, _, file) = try shapes()
        let props = try XCTUnwrap(scene.props, "the scene has no park props: run node visionos/tools/export-scene.mjs")
        return (props, try ParkPropShapes(file: file, scene: props), file)
    }

    func testTheScenesPropsAreTheGamesShapesInItsFinishes() throws {
        let (scene, shapes, file) = try props()
        XCTAssertEqual(scene.source, "waterfront/park-life/props.js")
        XCTAssertEqual(scene.part, 14)
        // (52 since Dec 30: park-life's small props, the taco among them)
        XCTAssertEqual(scene.kinds.count, 52)
        XCTAssertEqual(Array(scene.kinds.suffix(3)), ["bubble", "board", "string"])
        XCTAssertEqual(shapes.shapes.map(\.name), scene.kinds)
        let first = scene.firstMaterial, materials = file.header.materials
        XCTAssertEqual(first, 2)
        // (props.js: its `mat` rough .7, metal .05, both sides; the headphones' glow drawn as it is)
        XCTAssertEqual(materials[first].roughness ?? 0, 0.7, accuracy: 1e-6)
        XCTAssertEqual(materials[first].metallic ?? 0, 0.05, accuracy: 1e-6)
        XCTAssertEqual(materials[first].doubleSided, true)
        XCTAssertEqual(materials[first + 1].unlit, true)
        // (the bubbles' film at its mean opacity over a sphere: .03 + .62 x 2 / (3.2 x 4.2); the chart on its board)
        XCTAssertEqual(materials[first + 2].alpha, "blend")
        XCTAssertEqual(Double(materials[first + 2].base[3]), 0.03 + 0.62 * 2 / (3.2 * 4.2), accuracy: 1e-4)
        XCTAssertEqual(materials[first + 2].depthWrite, false)
        XCTAssertEqual(materials[first + 3].baseTex, 0)
        XCTAssertEqual(file.header.images.first?.name, "park-chart")
        XCTAssertEqual(materials[first + 4].unlit, true)
        for shape in shapes.shapes {
            let listed = try XCTUnwrap(scene.nodes[shape.name])
            XCTAssertEqual(shape.material, listed.material, shape.name)
            XCTAssertEqual(shape.positions.count, listed.vertices, shape.name)
            XCTAssertEqual(shape.indices.count, listed.triangles * 3, shape.name)
            XCTAssertTrue(shape.indices.allSatisfy { Int($0) < shape.positions.count }, shape.name)
            switch shape.finish {
            case .some(.prop), .some(.glow): XCTAssertEqual(shape.colours?.count, shape.positions.count, shape.name)
            case .some(.board): XCTAssertEqual(shape.uvs?.count, shape.positions.count)
            case .some(.bubble), .some(.string): XCTAssertNil(shape.colours)
            case .none: XCTFail("\(shape.name) is in no finish of the park's")
            }
        }
        let byName = Dictionary(uniqueKeysWithValues: shapes.shapes.map { ($0.name, $0) })
        XCTAssertEqual(byName["headphones"]?.material, ParkPropShapes.Finish.glow.rawValue)
        XCTAssertEqual(shapes.materials, 5)
        XCTAssertEqual(shapes.coloured, [true, true, false, false, false])
        XCTAssertEqual(byName["blanket"]?.tints.count, 4)
        XCTAssertEqual(byName["bike"]?.tints.count, 6)
        XCTAssertEqual(byName["cup"]?.tints, [SIMD3<Float>(1, 1, 1)])
    }

    func testThePropsAreDrawnWhereTheGamesAre() throws {
        let ref = try reference()
        let (scene, shapes, _) = try props()
        XCTAssertEqual(ref.info.props, scene.kinds)
        XCTAssertEqual(ref.info.prop, scene.part)
        let palette = ParkPropPalette(shapes: shapes)
        XCTAssertEqual(palette.palette.count, palette.side * palette.side)
        let n = ref.props.poses.count / scene.part
        XCTAssertGreaterThan(n, 20)
        // (each prop's first corner: the props before it, in order)
        var firsts: [Int] = [], at = 0
        for i in 0..<n { firsts.append(at); at += shapes.shapes[Int(ref.props.poses[i * scene.part])].positions.count }
        let origin = SIMD3(ref.props.poses[11], ref.props.poses[12], ref.props.poses[13])
        var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: at)
        var uvs = [SIMD2<Float>](repeating: .zero, count: at)
        var indices = [UInt32](repeating: 0, count: 400_000)
        let drawn = ref.props.poses.withUnsafeBufferPointer { poses in
            vertices.withUnsafeMutableBufferPointer { v in uvs.withUnsafeMutableBufferPointer { u in indices.withUnsafeMutableBufferPointer { i in
                ParkPropMesh.pose(poses, propSize: scene.part, origin: origin, shapes: shapes, palette: palette, vertices: v, uvs: u, indices: i)
            } } }
        }
        XCTAssertEqual(drawn.props, n)
        XCTAssertEqual(drawn.vertices, at)
        let total = drawn.indices.reduce(0, +)
        XCTAssertEqual(total, (0..<n).reduce(0) { $0 + shapes.shapes[Int(ref.props.poses[$1 * scene.part])].indices.count })
        XCTAssertTrue(indices.prefix(total).allSatisfy { Int($0) < at })
        if let bounds = drawn.bounds { XCTAssertLessThan(simd_length(bounds.high - bounds.low), 600, "the props of the live groups") }
        XCTAssertGreaterThan(ref.props.corners.count, 40)
        for corner in ref.props.corners {
            let i = Int(corner[0]), v = Int(corner[1])
            let vertex = vertices[firsts[i] + v]
            let world = SIMD3<Double>(vertex.position) + origin
            let kind = shapes.shapes[Int(ref.props.poses[i * scene.part])].name
            for k in 0..<3 {
                XCTAssertEqual(world[k], corner[2 + k], accuracy: 2e-3, "\(kind) \(i) corner \(v)")
                XCTAssertEqual(Double(vertex.normal[k]), corner[5 + k], accuracy: 2e-3, "\(kind) \(i) corner \(v) normal")
            }
            guard corner[8] >= 0 else { continue }
            let uv = uvs[firsts[i] + v]
            let slot = Int(uv.x * Float(palette.side)) + Int((1 - uv.y) * Float(palette.side)) * palette.side
            for k in 0..<3 { XCTAssertEqual(Double(palette.palette[slot][k]), corner[8 + k], accuracy: 1, "\(kind) \(i) corner \(v) colour") }
        }
    }

    func testOnlyThePropsThatFitAreDrawn() throws {
        let ref = try reference()
        let (scene, shapes, _) = try props()
        let palette = ParkPropPalette(shapes: shapes)
        let firstKind = shapes.shapes[Int(ref.props.poses[0])]
        // (room for the first prop alone)
        var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: firstKind.positions.count)
        var uvs = [SIMD2<Float>](repeating: .zero, count: firstKind.positions.count)
        var indices = [UInt32](repeating: 0, count: firstKind.indices.count)
        let drawn = ref.props.poses.withUnsafeBufferPointer { poses in
            vertices.withUnsafeMutableBufferPointer { v in uvs.withUnsafeMutableBufferPointer { u in indices.withUnsafeMutableBufferPointer { i in
                ParkPropMesh.pose(poses, propSize: scene.part, origin: .zero, shapes: shapes, palette: palette, vertices: v, uvs: u, indices: i)
            } } }
        }
        XCTAssertGreaterThanOrEqual(drawn.props, 1)
        XCTAssertLessThan(drawn.props, ref.props.poses.count / scene.part)
        XCTAssertLessThanOrEqual(drawn.vertices, vertices.count)
        XCTAssertLessThanOrEqual(drawn.indices.reduce(0, +), indices.count)
        // (a kind the scene does not know is left out)
        let unknown: [Double] = [99, 0] + [Double](repeating: 1, count: 12)
        let none = unknown.withUnsafeBufferPointer { poses in
            vertices.withUnsafeMutableBufferPointer { v in uvs.withUnsafeMutableBufferPointer { u in indices.withUnsafeMutableBufferPointer { i in
                ParkPropMesh.pose(poses, propSize: scene.part, origin: .zero, shapes: shapes, palette: palette, vertices: v, uvs: u, indices: i)
            } } }
        }
        XCTAssertEqual(none.props, 0)
        XCTAssertNil(none.bounds)
    }

    func testTheGamesColoursAsAPicture() {
        // (three's convertLinearToSRGB, eight bits)
        XCTAssertEqual(ParkGroupMesh.srgb8(SIMD3(0, 1, 2)), SIMD3(0, 255, 255))
        XCTAssertEqual(ParkGroupMesh.srgb8(SIMD3(0.5, 0.2140, 0.0031308 / 2)), SIMD3(188, 127, 5))
    }

    /// At the Ferry Building the plaza across The Embarcadero has its four groups (the game's park
    /// life since Dec 22: a juggler, a stand-up, tourists taking a picture, someone on the phone):
    /// before its first tick the drive tells none, after it they are live, and the loop carries them.
    func testTheDriveTellsThePlazasGroupsAtTheStart() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertEqual(core.parkLifeVersion(), 0)
        let info = try XCTUnwrap(core.parkLife(), "the drive has park life")
        XCTAssertEqual(info.shapes.count, 12)
        XCTAssertEqual(info.part, 12)
        XCTAssertTrue(info.groups.isEmpty)
        XCTAssertTrue(core.parkLifePoses().isEmpty)
        XCTAssertEqual(info.props?.count, 52)
        XCTAssertEqual(info.prop, 14)
        XCTAssertTrue(core.parkPropPoses().isEmpty)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: SIMD3(-0.37, 1.155, 0.855), plan: .cruise)
        XCTAssertEqual(loop.standing().parkLife?.groups.count, 0)
        var reads = 0
        var last: DriveLoop.Output?
        for _ in 0..<30 {
            let out = loop.update(dt: 1.0 / 90, inputs: DriveLoop.Inputs())
            reads = out.parkRead
            last = out
        }
        let out = try XCTUnwrap(last)
        let groups = try XCTUnwrap(out.parkLife?.groups)
        var plaza: [String] = []
        for group in groups where group.venue == "plaza" { plaza.append(group.activity) }
        XCTAssertEqual(plaza.sorted(), ["juggler", "phone-pacer", "standup", "tourist-photo"])
        var parts = 0
        for group in groups { parts += group.partCount }
        XCTAssertEqual(out.parkPoses.count, parts * 12, "a pose for every part of every live group")
        XCTAssertFalse(out.parkProps.isEmpty, "the plaza's camera and the acts' props")
        XCTAssertGreaterThan(reads, 1, "read again after the ticks")
    }
}
