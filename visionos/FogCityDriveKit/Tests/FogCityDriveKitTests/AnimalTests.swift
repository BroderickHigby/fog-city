import XCTest
import simd
@testable import FogCityDriveKit

/// The promenade's dogs and pigeons (the web game's waterfront/promenade/view.js render, run by the
/// drive core: visionos/core/animals.mjs; visionos/tests/animals.spec-node.mjs holds the core to a
/// twin of the view made of its own lines, every tick). Here: the trot's key weights and the shapes
/// the app makes its poses from against the game's numbers (Fixtures/reference-animals.json:
/// view.js's weights, and three's morphing of the shapes the view's flatten merges), how a pose is
/// picked and how the animals are drawn between two ticks. The JavaScriptCore replay of where they
/// are is PeopleTests' (the same drive).
final class AnimalTests: XCTestCase {
    struct Reference: Decodable {
        struct Weights: Decodable { var phase: Double; var weight: Double; var weights: [Double] }
        struct Corner: Decodable { var corner: Int; var part: Int; var vertex: Int; var positions: [[Double]] }
        struct Shape: Decodable { var stand: String; var keys: [String]; var poses: [[Double]]; var corners: [Corner] }
        var source: String
        var row: [String]
        var keys: Int
        var strideM: Double
        var weights: [Weights]
        var shapes: [String: Shape]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-animals.json")))
    }

    func testTheTrotsWeightsAreTheViews() throws {
        let ref = try reference()
        XCTAssertEqual(ref.source, "waterfront/promenade/view.js")
        XCTAssertEqual(ref.row, ["kind", "key", "x", "y", "z", "heading", "pose", "weight", "coat"])
        XCTAssertEqual(AnimalPoses.width, ref.row.count)
        XCTAssertEqual(ref.keys, 8)
        XCTAssertGreaterThan(ref.weights.count, 5)
        for sample in ref.weights {
            let got = AnimalFrames.dogWeights(phase: sample.phase, weight: sample.weight, keys: ref.keys)
            XCTAssertEqual(got.count, sample.weights.count)
            for (a, b) in zip(got, sample.weights) { XCTAssertEqual(a, b, accuracy: 1e-12, "phase \(sample.phase), weight \(sample.weight)") }
        }
    }

    func testTheScenesShapesMixAsTheGamesShaderDoes() throws {
        let ref = try reference()
        let manifest = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let scene = try XCTUnwrap(manifest.animals, "the scene has no animals: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(scene.file, "animals.fcm")
        XCTAssertNotNil(manifest.files[scene.file])
        XCTAssertEqual(scene.dog.keys.count, 8)
        XCTAssertEqual(scene.pigeon.keys.count, 1)
        XCTAssertEqual(scene.dog.coatTints, ["#ffffff", "#7a563c", "#2e2b2a"])
        XCTAssertEqual(scene.dog.coat, 0)
        XCTAssertEqual(scene.dog.strideM, ref.strideM)
        XCTAssertEqual(scene.dog.roughness, 0.85)
        XCTAssertEqual(scene.pigeon.roughness, 0.7)
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        for (kind, listed) in [("dog", scene.dog), ("pigeon", scene.pigeon)] {
            let shape = try AnimalShape(file: file, stand: listed.stand, keys: listed.keys)
            let want = try XCTUnwrap(ref.shapes[kind])
            XCTAssertEqual(want.stand, listed.stand)
            XCTAssertEqual(want.keys, listed.keys)
            XCTAssertEqual(shape.keyCount, listed.keys.count)
            XCTAssertEqual(shape.parts.map { $0.base.count }, listed.vertices)
            XCTAssertEqual(shape.triangles, listed.triangles)
            for part in shape.parts {
                XCTAssertEqual(part.normals.count, part.base.count)
                XCTAssertEqual(part.uvs.count, part.base.count)
                XCTAssertTrue(part.indices.allSatisfy { Int($0) < part.base.count })
                XCTAssertTrue(part.keys.allSatisfy { $0.count == part.base.count })
            }
            XCTAssertGreaterThan(want.corners.count, kind == "dog" ? 30 : 1)
            // (every pose's corners as three morphs them: the standing corner plus each key's offset at its weight)
            for (p, weights) in want.poses.enumerated() {
                let mixed = shape.parts.indices.map { shape.positions(part: $0, weights: weights) }
                for corner in want.corners {
                    let got = mixed[corner.part][corner.vertex], game = corner.positions[p]
                    for k in 0..<3 { XCTAssertEqual(Double(got[k]), game[k], accuracy: 1e-5, "\(kind) corner \(corner.corner) at pose \(p)") }
                }
            }
        }
        XCTAssertThrowsError(try AnimalShape(file: file, stand: "cat", keys: []))
    }

    func testAPoseIsTheNearestOfTheAppsShapes() {
        XCTAssertEqual(AnimalFrames.dogFrames, 33)
        // (a trot eased in less than a quarter stands)
        XCTAssertEqual(AnimalFrames.dogFrame(phase: 0.4, weight: 0.2), 0)
        XCTAssertEqual(AnimalFrames.dogFrame(phase: .nan, weight: 1), 0)
        // (half eased in: the first sixteen; fully: the next)
        XCTAssertEqual(AnimalFrames.dogFrame(phase: 0, weight: 0.5), 1)
        XCTAssertEqual(AnimalFrames.dogFrame(phase: 0.0625, weight: 0.7), 2)
        XCTAssertEqual(AnimalFrames.dogFrame(phase: 0.0625, weight: 0.8), 18)
        // (round the trot: a phase just short of the whole is its start)
        XCTAssertEqual(AnimalFrames.dogFrame(phase: 0.99, weight: 1), 17)
        XCTAssertEqual(AnimalFrames.dogFrame(phase: 0.95, weight: 1), 32)
        for frame in 0..<AnimalFrames.dogFrames {
            let pose = AnimalFrames.dogPose(frame: frame)
            XCTAssertEqual(AnimalFrames.dogFrame(phase: pose.phase, weight: pose.weight), frame)
        }
        XCTAssertEqual(AnimalFrames.dogPose(frame: 0).weight, 0)
        XCTAssertEqual(AnimalFrames.dogWeights(phase: 0.3, weight: 0), [0, 0, 0, 0, 0, 0, 0, 0])
        XCTAssertEqual(AnimalFrames.pigeonFrame(pose: 1), 1)
        XCTAssertEqual(AnimalFrames.pigeonFrame(pose: 0), 0)
        XCTAssertEqual(AnimalFrames.pigeonWeights(frame: 1), [1])
        XCTAssertEqual(AnimalFrames.pigeonWeights(frame: 0), [0])
    }

    func testTheAnimalsAreReadAndDrawnOnTheirWayBetweenTwoTicks() {
        let rows: [Double] = [
            0, 12, 10, 3, -20, 0.5, 0.95, 0.4, 2,
            1, 3, 30, 3.1, 70, 1, 1, 1, 0,
            7, 1, 0, 0, 0, 0, 0, 0, 0,
            1, 4, .nan, 3, 70, 1, 0, 1, 0,
            0, 13,
        ]
        let read = AnimalPoses.animals(packed: rows)
        XCTAssertEqual(read.count, 2, "a kind it does not know, a row that is not finite and an unfinished one are left out")
        XCTAssertEqual(read[0], AnimalInSight(kind: .dog, key: 12, position: SIMD3(10, 3, -20), heading: 0.5, pose: 0.95, weight: 0.4, coat: 2))
        XCTAssertEqual(read[1].kind, .pigeon)
        XCTAssertEqual(AnimalPoses.animals(packed: [1, 2, 3]), [])
        // (the dog's trot the shorter way round, its weight between; the pigeon pecking as the later tick has it)
        var later = read
        later[0].position += SIMD3(0.04, 0, 0)
        later[0].pose = 0.05
        later[0].weight = 0.6
        later[1].pose = 0
        later[1].heading = 1.2
        let half = AnimalPoses.between(read, later, 0.5)
        XCTAssertEqual(half[0].position.x, 10.02, accuracy: 1e-12)
        XCTAssertEqual(min(half[0].pose, 1 - half[0].pose), 0, accuracy: 1e-9, "0.95 to 0.05 goes by the whole, not back")
        XCTAssertTrue(half[0].pose >= 0 && half[0].pose < 1)
        XCTAssertEqual(half[0].weight, 0.5, accuracy: 1e-12)
        XCTAssertEqual(half[1].pose, 0)
        XCTAssertEqual(half[1].heading, 1.1, accuracy: 1e-12)
        // (one put somewhere else, or not shown a tick before, is where the later tick has it)
        var moved = later
        moved[0].position.x += 5
        XCTAssertEqual(AnimalPoses.between(read, moved, 0.5)[0], moved[0])
        XCTAssertEqual(AnimalPoses.between([read[1]], later, 0.5)[0], later[0])
        XCTAssertEqual(AnimalPoses.between(read, later, 1), later)
        // (a pigeon and a dog of the same key are not taken for each other)
        var swapped = later
        swapped[1].key = 12
        XCTAssertEqual(AnimalPoses.between(read, swapped, 0.5)[1], swapped[1])
        // (placed as the view places them: turned by -heading, at their feet)
        let m = read[0].matrix()
        XCTAssertEqual(m.columns.3.x, 10, accuracy: 1e-6)
        let ahead = m * SIMD4<Float>(0, 0, -1, 0)
        XCTAssertEqual(Double(ahead.x), sin(0.5), accuracy: 1e-6, "a heading of 0.5 faces east of north")
        XCTAssertEqual(Double(ahead.z), -cos(0.5), accuracy: 1e-6)
    }
}
