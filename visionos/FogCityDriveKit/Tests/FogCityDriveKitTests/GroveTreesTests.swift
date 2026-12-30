import XCTest
import simd
@testable import FogCityDriveKit

/// Golden Gate Park's trees near the eye as the game's groves draw them: the picker buckets them
/// as the groves do, tree for tree and on the same clock (visionos/tools/export-reference.mjs
/// exportGrovesReference: waterfront/golden-gate-park/groves.js run in Node on the pack's grove
/// trees along the park ride), a tree's fill stands where the groves stand it, and the mesh layout
/// writes a tree into runs of one mesh's buffers and gives them back, so a bucket rewrites the few
/// trees that changed level and not the hundreds near.
final class GroveTreesTests: XCTestCase {
    static let scenery = Paths.resources.appendingPathComponent("Scenery/embarcadero")

    private struct Reference {
        var rule: NearTreesRecord.Groves.Rule
        var trees: [[Double]]
        var species: [String]
        var steps: [[Any]]
        /// Why there is no walk through the park (the drive reaches none of it), or nil.
        var skipped: String?
    }

    private func reference() throws -> Reference {
        let data = try Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-groves.json"))
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let rule = try JSONDecoder().decode(NearTreesRecord.Groves.Rule.self, from: JSONSerialization.data(withJSONObject: json["rule"] as Any))
        let trees = try XCTUnwrap(json["trees"] as? [[Double]])
        let species = try XCTUnwrap(json["species"] as? [String])
        let steps = try XCTUnwrap(json["steps"] as? [[Any]])
        let skipped: String? = json["skipped"] as? String
        return Reference(rule: rule, trees: trees, species: species, steps: steps, skipped: skipped)
    }

    func testThePickerReplaysTheGamesOwnGroves() throws {
        let ref = try reference()
        XCTAssertEqual(ref.rule, NearTreesRecord.Groves.Rule(), "groves.js: 34 m full, 150 m light, the fill within 90 m (the thin conifers' within 150 m), bucketed each 8 m or second")
        if let why = ref.skipped { throw XCTSkip(why) }
        XCTAssertEqual(ref.species.count, ref.trees.count)
        var trees: [(x: Double, centre: Double, z: Double, fill: Bool, species: String)] = []
        for (i, t) in ref.trees.enumerated() { trees.append((x: t[0], centre: t[1], z: t[2], fill: t[3] != 0, species: ref.species[i])) }
        XCTAssertTrue(ref.species.contains("cypress") || ref.species.contains("pine"), "conifers along the ride")
        var picker = GrovePicker(rule: ref.rule, speciesTrees: trees)
        var buckets = 0, most = 0, mostHero = 0
        for (k, step) in ref.steps.enumerated() {
            let x = try XCTUnwrap(step[0] as? Double), y = try XCTUnwrap(step[1] as? Double)
            let z = try XCTUnwrap(step[2] as? Double), t = try XCTUnwrap(step[3] as? Double)
            let eye = SIMD3<Double>(x, y, z)
            let changed = picker.update(eye: eye, seconds: t)
            XCTAssertEqual(changed != nil, step.count > 4, "step \(k): the groves bucket again where the rule says")
            guard changed != nil, step.count > 4 else { continue }
            let hero = try XCTUnwrap(step[4] as? [Int]), near = try XCTUnwrap(step[5] as? [Int]), fill = try XCTUnwrap(step[6] as? [Int])
            let picks = picker.picks
            XCTAssertEqual(picks.filter { $0.value.hero }.keys.sorted(), hero, "step \(k) at \(x), \(z): the same trees at the full model")
            XCTAssertEqual(picks.filter { !$0.value.hero }.keys.sorted(), near, "step \(k) at \(x), \(z): the same trees at the light one")
            XCTAssertEqual(picks.filter { $0.value.fill }.keys.sorted(), fill, "step \(k) at \(x), \(z): the same trees with their fill")
            buckets += 1
            most = max(most, picks.count)
            mostHero = max(mostHero, hero.count)
        }
        XCTAssertGreaterThan(buckets, 50)
        XCTAssertGreaterThan(most, 100, "the woods: every tree in reach, no limit")
        XCTAssertGreaterThan(mostHero, 0)
        // (a drive begins again: the picker buckets at once, and says what came and went)
        picker.dirty = true
        let first = SIMD3<Double>(ref.trees[0][0], ref.trees[0][1], ref.trees[0][2])
        XCTAssertNotNil(picker.update(eye: first, seconds: 1e6))
        let near = Set(picker.picks.keys)
        XCTAssertFalse(near.isEmpty, "a tree's own foot: it and its neighbours near")
        XCTAssertNil(picker.update(eye: first + SIMD3(7.9, 0, 0), seconds: 1e6 + 0.5), "not again within 8 m and a second")
        let far = try XCTUnwrap(picker.update(eye: first + SIMD3(5000, 0, 0), seconds: 1e6 + 0.6))
        XCTAssertEqual(Set(far), near, "gone from far off: every tree that was near changes")
        XCTAssertTrue(picker.picks.isEmpty)
        XCTAssertNil(picker.update(eye: SIMD3(.nan, 0, 0), seconds: 1e7))
    }

    func testAFillStandsWhereTheGrovesStandIt() throws {
        let row = #"["grove@-9000.00,3400.00", "park:round.0", -9000, 12.35, 3400, 2.5, 0.8, 0.9, 0.8, 0.8, 0.9, 0.8, 1.02, 1, 0.98]"#
        let tree = try JSONDecoder().decode(NearTreesRecord.Tree.self, from: Data(row.utf8))
        let groves = NearTreesRecord.Groves(rule: .init(), heights: ["park:round.0": 6.6],
                                            most: .init(trees: 0, hero: 0, fill: 0, vertices: 0, triangles: 0, at: nil),
                                            capacity: .init(vertices: 0, triangles: []), trees: [tree])
        // groves.js: k = height / variant height, so the tree is 0.9 x 6.6 m tall
        XCTAssertEqual(groves.height(tree), 5.94, accuracy: 1e-5)
        XCTAssertEqual(groves.centre(tree), 12.35 + 0.15 + 0.4 * 5.94, accuracy: 1e-5, "its distance taken 0.4 of its height above its ground")
        let fill = groves.fill(tree)
        XCTAssertEqual(fill.foot.y, 12.35 - 5.94 * 0.05, accuracy: 1e-5, "0.05 of its height lower")
        XCTAssertEqual(fill.yaw, 2.5 + 1.9, accuracy: 1e-9, "turned 1.9 more")
        let leaves = SIMD3<Float>(0.8 * 0.84, 0.9 * 0.92, 0.8 * 0.84)
        XCTAssertLessThan(simd_distance(fill.leaves, leaves), 1e-6)
        XCTAssertEqual(fill.tint, tree.tint, "tinted as its tree")
        XCTAssertEqual(fill.foot.x, tree.foot.x)
    }

    func testSlotRunsTakeTheFirstRunThatFitsAndMergeWhatIsGivenBack() {
        var runs = SlotRuns(capacity: 100)
        XCTAssertEqual(runs.take(30), 0)
        XCTAssertEqual(runs.take(30), 30)
        XCTAssertEqual(runs.take(30), 60)
        XCTAssertNil(runs.take(11), "10 left")
        XCTAssertEqual(runs.end, 90)
        runs.give(30..<60)
        XCTAssertEqual(runs.take(10), 30, "the first run that fits")
        XCTAssertEqual(runs.inUse, 70)
        runs.give(0..<30)
        runs.give(30..<40)
        XCTAssertEqual(runs.free, [0..<60, 90..<100], "given back runs merge with their neighbours")
        runs.give(60..<90)
        XCTAssertEqual(runs.free, [0..<100])
        XCTAssertEqual(runs.end, 0)
        XCTAssertNil(runs.take(0))
        XCTAssertNil(SlotRuns(capacity: 0).free.first)
    }

    /// A shape of `triangles` triangles in one part of look `look`, its corners along x.
    private func shape(triangles: Int, look: Int) -> NearTreeShape {
        var positions: [SIMD3<Float>] = [], normals: [SIMD3<Float>] = [], tangents: [SIMD3<Float>] = [], uvs: [SIMD2<Float>] = []
        var colours: [SIMD3<Float>] = [], indices: [UInt32] = []
        let up = SIMD3<Float>(0, 1, 0), across = SIMD3<Float>(1, 0, 0), grey = SIMD3<Float>(0.5, 0.5, 0.5)
        for t in 0..<triangles {
            for c in 0..<3 {
                let p = SIMD3<Float>(Float(t), Float(c), 0)
                positions.append(p)
                normals.append(up)
                tangents.append(across)
                uvs.append(SIMD2<Float>(0, 0))
                indices.append(UInt32(t * 3 + c))
            }
            colours.append(grey)
        }
        return NearTreeShape(parts: [NearTreeShape.Part(positions: positions, normals: normals, tangents: tangents, uvs: uvs, colours: colours, indices: indices, look: look)])
    }

    func testTheLayoutWritesATreeInRunsAndGivesThemBack() throws {
        let grey: [Float] = [0.5, 0.5, 0.5]
        let looks = [NearTreesRecord.Look(name: "bark", part: "bark", colours: [grey], materials: [0]),
                     NearTreesRecord.Look(name: "leaves", part: "leaves", colours: [grey], materials: [1])]
        let tree = NearTreesRecord.Tree(id: "grove@0,0", variant: "park:round.0", foot: SIMD3(10, 0, -5), yaw: 0,
                                        leaves: SIMD3(1, 1, 1), bark: SIMD3(1, 1, 1), tint: SIMD3(1, 1, 1))
        let small = NearTreeMesh([(tree: tree, shape: shape(triangles: 2, look: 1))], looks: looks)
        let big = NearTreeMesh([(tree: tree, shape: shape(triangles: 5, look: 1))], looks: looks)
        var layout = GroveMeshLayout(vertices: 30, triangles: [0, 10])
        XCTAssertEqual(layout.regions, [0..<0, 0..<30])
        let a = try XCTUnwrap(layout.place(1, mesh: small))
        let b = try XCTUnwrap(layout.place(2, mesh: big))
        XCTAssertEqual(a.vertices, 0..<6)
        XCTAssertEqual(b.vertices, 6..<21)
        XCTAssertEqual(b.runs.map(\.indices), [6..<21], "after the first tree's six indices")
        XCTAssertNil(layout.place(3, mesh: big), "15 corners do not fit in the 9 left")
        XCTAssertEqual(layout.inUse.vertices, 21, "nothing placed for a tree that did not fit")
        XCTAssertNil(layout.place(1, mesh: small), "a tree placed already")
        // a tree's indices as the buffer holds them: its own, moved to its corners' run
        let run = try XCTUnwrap(b.runs.first)
        let written = GroveMeshLayout.indices(of: run, in: big, base: b.vertices.lowerBound)
        XCTAssertEqual(written.first, 6)
        XCTAssertEqual(written.last, 20)
        XCTAssertEqual(layout.parts.map(\.count), [21], "the leaves' stretch drawn through its last index in use")
        XCTAssertEqual(layout.parts.first?.min.x ?? 0, 10, accuracy: 1e-6, "bounded by its trees")
        // the first gives its runs back: the second's stay where they are, and the part still reaches them
        let gone = try XCTUnwrap(layout.remove(1))
        XCTAssertEqual(gone.runs.map(\.indices), [0..<6])
        XCTAssertNil(layout.remove(1))
        XCTAssertEqual(layout.parts.map(\.count), [21])
        let c = try XCTUnwrap(layout.place(3, mesh: small), "the first's runs taken again")
        XCTAssertEqual(c.vertices, 0..<6)
        layout.remove(2)
        layout.remove(3)
        XCTAssertTrue(layout.parts.isEmpty, "nothing drawn when no tree is near")
        XCTAssertEqual(layout.inUse.vertices, 0)
        XCTAssertEqual(layout.inUse.indices, 0)
    }

    func testThePackRecordsTheGrovesAndTheirTreesStandAsTheReferenceSays() throws {
        let m = try SceneryManifest.load(Self.scenery.appendingPathComponent("scenery.json"))
        let record = try XCTUnwrap(m.nearTrees)
        // (a pack of Dec 23 2026 or later records Golden Gate Park's near trees while the drive reaches the park)
        guard let groves = record.groves else {
            XCTAssertFalse(record.variants.keys.contains { $0.hasPrefix("park:") }, "no park variants without the park's trees")
            throw XCTSkip("the drive reaches no part of Golden Gate Park (since Dec 29 the ride after the race goes to Fort Point)")
        }
        XCTAssertEqual(groves.rule, NearTreesRecord.Groves.Rule())
        XCTAssertGreaterThan(groves.trees.count, 1500)
        XCTAssertTrue(groves.trees.allSatisfy { record.variants[$0.variant] != nil && $0.id.hasPrefix("grove@") })
        for (v, variant) in record.variants where v.hasPrefix("park:") {
            XCTAssertEqual(variant.near?.plain, [0], "\(v): its bark untinted")
            XCTAssertEqual(variant.fill != nil, !v.hasPrefix("park:eucalyptus"), "\(v): a fill but for the eucalyptus")
        }
        XCTAssertGreaterThanOrEqual(groves.capacity.vertices, groves.most.vertices)
        XCTAssertGreaterThanOrEqual(groves.capacity.triangles.reduce(0, +), groves.most.triangles)
        // each tree's distance is taken to the height the game takes it to (the reference's, from the same rows)
        let ref = try reference()
        var byPlace: [SIMD2<Int>: Double] = [:]
        for t in groves.trees {
            let key = SIMD2<Int>(Int((t.foot.x * 100).rounded()), Int((t.foot.z * 100).rounded()))
            byPlace[key] = groves.centre(t)
        }
        var matched = 0
        for row in ref.trees {
            let key = SIMD2<Int>(Int((row[0] * 100).rounded()), Int((row[2] * 100).rounded()))
            guard let centre = byPlace[key] else { continue }
            XCTAssertEqual(centre, row[1], accuracy: 2e-3)
            matched += 1
        }
        XCTAssertGreaterThan(matched, ref.trees.count * 9 / 10)
        // the picker made from the pack picks as the reference's at its first bucket
        var picker = GrovePicker(groves: groves, variants: record.variants)
        let step = try XCTUnwrap(ref.steps.first { $0.count > 4 })
        let ex = try XCTUnwrap(step[0] as? Double), ey = try XCTUnwrap(step[1] as? Double), ez = try XCTUnwrap(step[2] as? Double)
        let eye = SIMD3<Double>(ex, ey, ez)
        _ = picker.update(eye: eye, seconds: 0)
        let hero = try XCTUnwrap(step[4] as? [Int]), near = try XCTUnwrap(step[5] as? [Int]), fill = try XCTUnwrap(step[6] as? [Int])
        XCTAssertEqual(picker.picks.count, hero.count + near.count)
        XCTAssertEqual(picker.picks.values.filter(\.hero).count, hero.count)
        XCTAssertEqual(picker.picks.values.filter(\.fill).count, fill.count)

        // and with the pack's models, every tree near there goes into one mesh and comes out again
        let url = Self.scenery.appendingPathComponent(record.file)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw XCTSkip("near-trees.fcm is not captured on this machine (node visionos/tools/capture-scenery.mjs; CI captures it in the Node job)")
        }
        let file = try FCMeshFile(contentsOf: url)
        // (with the room the app gives it: the most along the ways, half as much again)
        let roomy = groves.capacity.triangles.map { $0 * 3 / 2 }
        var layout = GroveMeshLayout(vertices: groves.capacity.vertices * 3 / 2, triangles: roomy)
        var triangles = 0
        for (i, pick) in picker.picks.sorted(by: { $0.key < $1.key }) {
            let tree = groves.trees[i]
            let variant = try XCTUnwrap(record.variants[tree.variant])
            let level = try XCTUnwrap(pick.hero ? variant.hero : variant.near)
            let made = try XCTUnwrap(NearTreeShape(file: file, level: level))
            XCTAssertEqual(made.parts.map(\.tinted), [false, true], "\(tree.variant): bark untinted, leaves tinted")
            var list = [(tree: tree, shape: made)]
            if pick.fill, let fillLevel = variant.fill, let fillShape = NearTreeShape(file: file, level: fillLevel) {
                list.append((tree: groves.fill(tree), shape: fillShape))
            }
            let mesh = NearTreeMesh(list, looks: record.looks)
            XCTAssertNotNil(layout.place(i, mesh: mesh), "\(tree.id): room in the mesh")
            triangles += mesh.indices.count / 3
        }
        XCTAssertEqual(layout.inUse.indices, triangles * 3)
        XCTAssertLessThanOrEqual(triangles, groves.most.triangles * 11 / 10, "about the most the record found, or fewer")
        XCTAssertLessThanOrEqual(layout.parts.count, file.header.materials.count)
        for i in picker.picks.keys { layout.remove(i) }
        XCTAssertTrue(layout.parts.isEmpty)
    }
}
