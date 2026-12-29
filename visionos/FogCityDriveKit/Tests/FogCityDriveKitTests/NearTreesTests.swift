import XCTest
import simd
@testable import FogCityDriveKit

/// The street trees near the eye as the game's foliage layer draws them: the picks are its own
/// layer's tree for tree (visionos/tools/export-reference.mjs exportNearTreesReference: src/render/
/// foliage.ts FoliageLayer.update run in Node on the pack's trees along the course and the park
/// ride), a tree's row places its bark and leaves as the game's instance matrices do, the near mesh
/// puts each tree where it stands in its look's nearest colour, and a trees node leaves a tree's far
/// cards out in place.
final class NearTreesTests: XCTestCase {
    static let scenery = Paths.resources.appendingPathComponent("Scenery/embarcadero")

    func testThePickerReplaysTheGamesOwnFoliageLayer() throws {
        let data = try Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-near-trees.json"))
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let rule = try JSONDecoder().decode(NearTreesRecord.Rule.self, from: JSONSerialization.data(withJSONObject: json["rule"] as Any))
        XCTAssertEqual(rule, NearTreesRecord.Rule(), "foliage.ts: 110 m near, 40 m close up, held 8 m, at most 192 and 16, picked again every 12 m")
        let rows = try XCTUnwrap(json["trees"] as? [[Double]])
        let steps = try XCTUnwrap(json["steps"] as? [[Any]])
        var picker = NearTreePicker(rule: rule, trees: rows.map { (x: $0[0], z: $0[1], hero: $0[2] != 0) })
        var picked = 0, bound = 0
        for (k, step) in steps.enumerated() {
            let x = try XCTUnwrap(step[0] as? Double), z = try XCTUnwrap(step[1] as? Double)
            let again = picker.update(x: x, z: z)
            XCTAssertEqual(again, step.count > 2, "step \(k): the game picks again where the rule says")
            guard again, step.count > 2 else { continue }
            let near = try XCTUnwrap(step[2] as? [Int]), hero = try XCTUnwrap(step[3] as? [Int])
            let ours = picker.picks
            XCTAssertEqual(ours.filter { $0.value == .near }.keys.sorted(), near, "step \(k) at \(x), \(z): the same trees near")
            XCTAssertEqual(ours.filter { $0.value == .hero }.keys.sorted(), hero, "step \(k) at \(x), \(z): the same trees close up")
            picked += 1
            if hero.count == rule.heroLimit { bound += 1 }
        }
        XCTAssertGreaterThan(picked, 150)
        XCTAssertGreaterThan(bound, 0, "somewhere every close-up place is taken, and the limit holds")
        // (a drive begins again: the picker picks at once wherever the eye is)
        picker.dirty = true
        XCTAssertTrue(picker.update(x: rows[0][0], z: rows[0][1]))
        XCTAssertFalse(picker.update(x: rows[0][0] + 11.9, z: rows[0][1]), "not again within 12 m")
        XCTAssertFalse(picker.update(x: .nan, z: 0))
    }

    func testATreesRowPlacesItsLeavesAndBarkAsTheGamesMatricesDo() throws {
        let row = #"["tree:12", "0.1", 10.5, 2.25, -30, 1.5707963, 1.1, 0.9, 1.2, 1.3, 0.9, 1.4, 0.8, 0.9, 1]"#
        let tree = try JSONDecoder().decode(NearTreesRecord.Tree.self, from: Data(row.utf8))
        XCTAssertEqual(tree.id, "tree:12")
        XCTAssertEqual(tree.variant, "0.1")
        XCTAssertEqual(tree.foot, SIMD3(10.5, 2.25, -30))
        XCTAssertEqual(tree.leaves, SIMD3(1.1, 0.9, 1.2))
        XCTAssertEqual(tree.bark, SIMD3(1.3, 0.9, 1.4))
        XCTAssertEqual(tree.tint, SIMD3(0.8, 0.9, 1))
        // three's compose: translate, then turn about +y (a quarter turn takes +x to -z), then scale
        let m = tree.matrix(scale: tree.leaves)
        let p = m * SIMD4<Float>(1, 1, 0, 1)
        XCTAssertEqual(p.x, 10.5, accuracy: 1e-5)
        XCTAssertEqual(p.y, 3.15, accuracy: 1e-5)
        XCTAssertEqual(p.z, -31.1, accuracy: 1e-5)
        let q = m * SIMD4<Float>(0, 0, 1, 1)
        XCTAssertEqual(q.x, 11.7, accuracy: 1e-5, "+z goes to +x, 1.2 m")
        XCTAssertEqual(q.z, -30, accuracy: 1e-5)
        XCTAssertThrowsError(try JSONDecoder().decode(NearTreesRecord.Tree.self, from: Data(#"["tree:1", "0", 1, 2, 3]"#.utf8)), "a short row")
    }

    /// A variant's tree of two parts: bark (one triangle) and leaves (two), in their own frame.
    func shape() -> NearTreeShape {
        let bark = NearTreeShape.Part(positions: [SIMD3(0, 0, 0), SIMD3(0.2, 0, 0), SIMD3(0, 2, 0)], normals: [SIMD3(0, 0, 1), SIMD3(0, 0, 1), SIMD3(0, 0, 1)],
                                      tangents: [SIMD3(1, 0, 0), SIMD3(1, 0, 0), SIMD3(1, 0, 0)], uvs: [.zero, SIMD2(1, 0), SIMD2(0, 1)],
                                      colours: [SIMD3(0.5, 0.45, 0.4)], indices: [0, 1, 2], look: 0)
        let leaves = NearTreeShape.Part(positions: [SIMD3(-1, 2, 0), SIMD3(1, 2, 0), SIMD3(1, 4, 0), SIMD3(-1, 4, 0)], normals: Array(repeating: SIMD3(1, 0, 0), count: 4),
                                        tangents: Array(repeating: SIMD3(0, 0, 1), count: 4), uvs: [.zero, SIMD2(1, 0), SIMD2(1, 1), SIMD2(0, 1)],
                                        colours: [SIMD3(0.2, 0.4, 0.1), SIMD3(0.7, 0.8, 0.3)], indices: [0, 1, 2, 0, 2, 3], look: 1)
        return NearTreeShape(parts: [bark, leaves])
    }

    func looks() throws -> [NearTreesRecord.Look] {
        let json = #"[{"name": "bark", "part": "bark", "colours": [[0.5, 0.45, 0.4], [0.9, 0.9, 0.9]], "materials": [0, 1]}, {"name": "leaves", "part": "leaves", "colours": [[0.2, 0.4, 0.1], [0.7, 0.8, 0.3], [0.1, 0.1, 0.1]], "materials": [2, 3, 4]}]"#
        return try JSONDecoder().decode([NearTreesRecord.Look].self, from: Data(json.utf8))
    }

    func testTheNearMeshPutsEachTreeWhereItStandsInItsLooksNearestColour() throws {
        let looks = try looks(), shape = shape()
        let a = NearTreesRecord.Tree(id: "a", variant: "0", foot: SIMD3(100, 1, 50), yaw: 0, leaves: SIMD3(2, 1, 2), bark: SIMD3(1.5, 1, 1.5), tint: SIMD3(1, 1, 1))
        // (a quarter turn, and a dark tint: its leaves come nearest the look's darkest colour)
        let b = NearTreesRecord.Tree(id: "b", variant: "0", foot: SIMD3(-20, 0, 7), yaw: .pi / 2, leaves: SIMD3(1, 1, 1), bark: SIMD3(1, 1, 1), tint: SIMD3(0.15, 0.25, 0.1))
        let mesh = NearTreeMesh([(tree: a, shape: shape), (tree: b, shape: shape)], looks: looks)
        XCTAssertEqual(mesh.trees, 2)
        XCTAssertEqual(mesh.vertices.count, 14)
        XCTAssertEqual(mesh.indices.count, 18)
        // tree a: its bark scaled by the bark's scale, its leaves by the leaves'
        close(mesh.vertices[1].position, SIMD3(100.3, 1, 50), "bark's 0.2 m times 1.5")
        close(mesh.vertices[4].position, SIMD3(102, 3, 50), "leaves' 1 m times 2")
        close(mesh.vertices[0].normal, SIMD3(0, 0, 1), "a normal kept, to float precision")
        // tree b: a quarter turn takes +x to -z, and its normals and tangents with it
        XCTAssertEqual(mesh.vertices[8].position.x, -20, accuracy: 1e-5)
        XCTAssertEqual(mesh.vertices[8].position.z, 6.8, accuracy: 1e-5)
        XCTAssertEqual(mesh.vertices[10].normal.z, -1, accuracy: 1e-6)
        XCTAssertEqual(mesh.vertices[10].tangent.x, 1, accuracy: 1e-6)
        XCTAssertEqual(mesh.vertices[10].uv, .zero)
        // the triangles by material: a's bark in its own colour, both leaves of a apart, b's tinted leaves dark
        XCTAssertEqual(mesh.parts.map(\.material), [0, 2, 3, 4])
        XCTAssertEqual(mesh.parts.map(\.count), [6, 3, 3, 6], "both barks (b's tinted bark is still nearest the bark's first colour), a's two leaves, b's two leaves")
        XCTAssertEqual(mesh.parts.reduce(0) { $0 + $1.count }, mesh.indices.count)
        XCTAssertEqual(mesh.parts[0].first, 0)
        for (k, part) in mesh.parts.enumerated() where k > 0 { XCTAssertEqual(part.first, mesh.parts[k - 1].first + mesh.parts[k - 1].count) }
        close(mesh.parts[1].min, SIMD3(98, 3, 50))
        close(mesh.parts[1].max, SIMD3(102, 5, 50))
        // about a foot: a lone tree drawn about where it stands (a knocked tree's fall)
        let lone = NearTreeMesh([(tree: a, shape: shape)], looks: looks, origin: SIMD3(100, 1, 50))
        close(lone.vertices[0].position, .zero)
        close(lone.vertices[1].position, SIMD3(0.3, 0, 0))
    }

    func close(_ a: SIMD3<Float>, _ b: SIMD3<Float>, _ message: String = "", line: UInt = #line) {
        XCTAssertLessThan(simd_length(a - b), 1e-4, "\(a) is not \(b) \(message)", line: line)
    }

    func testATreesNodeLeavesATreesTrianglesOutInPlace() {
        let indices: [UInt32] = [0, 1, 2, 2, 1, 3, 3, 4, 5, 5, 6, 7]
        let out = TreeRows.indices(indices, without: [[3, 6]])
        XCTAssertEqual(out.count, indices.count, "the part keeps its length and place")
        XCTAssertEqual(out, [0, 1, 2, 2, 2, 2, 3, 3, 3, 5, 6, 7], "the triangles named turn to points, each at its first corner")
        XCTAssertEqual(TreeRows.indices(indices, without: []), indices)
        XCTAssertEqual(TreeRows.indices(indices, without: [[9, 30], [-3, 3]]), [0, 1, 2, 2, 1, 3, 3, 4, 5, 5, 5, 5], "only within the part")
        XCTAssertTrue(TreeRows.isTrees("scenery:-3_4:trees"))
        XCTAssertFalse(TreeRows.isTrees("scenery:-3_4:props"))
        XCTAssertFalse(TreeRows.isTrees("near-tree:0:near"))
    }

    func testThePackRecordsTheStreetTreesTheCabComesNear() throws {
        let m = try SceneryManifest.load(Self.scenery.appendingPathComponent("scenery.json"))
        let record = try XCTUnwrap(m.nearTrees, "a pack of Dec 18 2026 or later records its near trees")
        XCTAssertEqual(record.rule, NearTreesRecord.Rule())
        XCTAssertEqual(record.file, "near-trees.fcm")
        // (2,903 on the drive to Fort Point, Dec 29 2026; over 3,000 while the ride went through Golden Gate Park)
        XCTAssertGreaterThan(record.trees.count, 2800)
        XCTAssertEqual(Set(record.trees.map(\.id)).count, record.trees.count, "each tree once")
        XCTAssertGreaterThan(record.nodes, 100)
        // (the street's broadleaves and conifers, and Golden Gate Park's species, `park:<species>.<n>`: GroveTreesTests)
        let street = record.variants.keys.filter { !$0.hasPrefix("park:") }
        XCTAssertEqual(Set(street), ["0", "0.1", "0.2", "0.3", "0.4", "1", "1.1"])
        var species = Set<String>()
        for v in record.variants.keys where v.hasPrefix("park:") { species.insert(String(v.prefix(while: { $0 != "." }))) }
        let parkSpecies: Set<String> = record.groves == nil ? [] : ["park:cypress", "park:eucalyptus", "park:pine", "park:round", "park:spreading"]
        XCTAssertEqual(species, parkSpecies)
        for (v, variant) in record.variants {
            let near = try XCTUnwrap(variant.near, v), hero = try XCTUnwrap(variant.hero, v)
            XCTAssertGreaterThan(hero.triangles, near.triangles, "\(v): the close-up model is the finer")
            XCTAssertEqual(near.looks.count, 2)
            XCTAssertNotNil(record.level(v, hero: true))
        }
        XCTAssertNil(record.level("2", hero: false), "the plane trees have no model the pack carries")
        XCTAssertLessThanOrEqual(record.most.hero, record.rule.heroLimit)
        XCTAssertLessThan(record.most.triangles, 450_000, "436k in the Presidio's forest on the way to Fort Point, Dec 29")

        let url = Self.scenery.appendingPathComponent(record.file)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw XCTSkip("near-trees.fcm is not captured on this machine (node visionos/tools/capture-scenery.mjs; CI captures it in the Node job)")
        }
        let file = try FCMeshFile(contentsOf: url)
        XCTAssertEqual(file.header.materials.count, record.looks.reduce(0) { $0 + $1.materials.count })
        var shapes: [String: NearTreeShape] = [:]
        for (v, variant) in record.variants {
            for (name, level) in [("near", variant.near), ("hero", variant.hero)] {
                let level = try XCTUnwrap(level)
                let shape = try XCTUnwrap(NearTreeShape(file: file, level: level), "\(v) \(name)")
                XCTAssertEqual(file.header.nodes[level.node].name, "near-tree:\(v):\(name)")
                XCTAssertEqual(shape.vertexCount, level.vertices)
                XCTAssertEqual(shape.triangleCount, level.triangles)
                XCTAssertEqual(shape.parts.map { record.looks[$0.look].part }, ["bark", "leaves"])
                if name == "near" { shapes[v] = shape }
            }
        }
        // the first trees near one another, in one mesh: every triangle in a colour of its look
        let some = record.trees.filter { shapes[$0.variant] != nil }.prefix(40).map { (tree: $0, shape: shapes[$0.variant]!) }
        let mesh = NearTreeMesh(Array(some), looks: record.looks)
        XCTAssertEqual(mesh.indices.count, some.reduce(0) { $0 + $1.shape.triangleCount * 3 })
        XCTAssertLessThanOrEqual(mesh.parts.count, file.header.materials.count)
        for v in mesh.vertices { XCTAssertTrue(v.position.x.isFinite && abs(simd_length(v.normal) - 1) < 1e-3, "placed, its normal whole") }
    }
}
