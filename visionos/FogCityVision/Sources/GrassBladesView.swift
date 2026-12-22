import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The grass blades near the cab on the coastal meadows and Pier 39's beds, as the game's blade field
/// keeps them (waterfront/landscape/blades.js: every tuft within 4.5 m of the cab and a rank-thinned
/// share out to 40 m, each a clump of six blades bent, sized and faded by its vertex shader). The field
/// is the kit's GrassField on the scene's tufts (the game's own, captured near the drive's streets); the
/// blades are made on the CPU each time the field makes its list again (GrassBladeMesh: the cab a metre
/// on, or a chunk come into reach), into one low-level mesh, and coloured from the scene's picture of
/// the game's blade colours (grass.fcm) in the game's finish.
@MainActor
final class GrassBladesView {
    /// The mesh's place is the cab's, kept to this grid (corners are written from it).
    static let originGrid: Double = 64

    let root = Entity()
    private var field: GrassField
    private let scene: SceneManifest.Grass
    private let material: RealityKit.Material
    private let light: (Entity) -> Void
    private var low: LowLevelMesh?
    private var entity: ModelEntity?
    private var room = 0
    private var vertices: [ParkVertex] = []
    private var uvs: [SIMD2<Float>] = []
    private var indices: [UInt32] = []
    /// Tufts and triangles drawn now, how many lists drawn, and the most tufts at once.
    private(set) var stats = (tufts: 0, triangles: 0, builds: 0, most: 0)

    init(scene: SceneManifest.Grass, dir: URL, light: @escaping (Entity) -> Void) throws {
        self.scene = scene
        self.light = light
        field = GrassField(tufts: try GrassTufts(sceneDir: dir, scene: scene))
        let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file))
        guard let made = try FCMeshBuilder().materials(for: file).first else { throw GrassTufts.GrassError.chunk(scene.file) }
        material = made
        root.name = "grass-blades"
        root.isEnabled = false
    }

    /// With the cab at (x, z) facing `heading` on ground `groundY`, and the eye at `eye` (the game's
    /// frame): the field's list made again when the game's would be, and the blades with it.
    func update(x: Double, z: Double, heading: Double, groundY: Double, eye: SIMD3<Double>) {
        let made = field.update(x: x, z: z, eyeY: eye.y, ground: groundY)
        if field.hidden { root.isEnabled = false; return }
        root.isEnabled = stats.triangles > 0
        guard made else { return }
        let kept = field.kept
        stats.tufts = kept.count
        stats.most = max(stats.most, kept.count)
        stats.builds += 1
        guard !kept.isEmpty else {
            low?.parts.replaceAll([])
            stats.triangles = 0
            root.isEnabled = false
            return
        }
        do { try ensureRoom(kept.count) } catch {
            say("could not make room for \(kept.count) grass tufts: \(error)")
            return
        }
        guard let low, let entity else { return }
        let origin = SIMD3((x / Self.originGrid).rounded() * Self.originGrid, (groundY / Self.originGrid).rounded() * Self.originGrid,
                           (z / Self.originGrid).rounded() * Self.originGrid)
        let tufts = field.tufts
        let drawn = vertices.withUnsafeMutableBufferPointer { v in
            uvs.withUnsafeMutableBufferPointer { u in
                indices.withUnsafeMutableBufferPointer { i in
                    GrassBladeMesh.build(tufts: tufts, kept: kept, origin: origin, focus: (x, z, heading), eye: eye, vertices: v, uvs: u, indices: i)
                }
            }
        }
        stats.triangles = drawn.indices / 3
        guard drawn.indices > 0 else { low.parts.replaceAll([]); root.isEnabled = false; return }
        low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            vertices.withUnsafeBytes { raw.copyMemory(from: UnsafeRawBufferPointer(rebasing: $0[0..<(drawn.vertices * MemoryLayout<ParkVertex>.stride)])) }
        }
        low.withUnsafeMutableBytes(bufferIndex: 1) { raw in
            uvs.withUnsafeBytes { raw.copyMemory(from: UnsafeRawBufferPointer(rebasing: $0[0..<(drawn.vertices * MemoryLayout<SIMD2<Float>>.stride)])) }
        }
        low.withUnsafeMutableIndices { raw in
            indices.withUnsafeBytes { raw.copyMemory(from: UnsafeRawBufferPointer(rebasing: $0[0..<(drawn.indices * MemoryLayout<UInt32>.stride)])) }
        }
        low.parts.replaceAll([LowLevelMesh.Part(indexOffset: 0, indexCount: drawn.indices, topology: .triangle, materialIndex: 0,
                                                bounds: BoundingBox(min: drawn.low, max: drawn.high))])
        entity.position = SIMD3(Float(origin.x), Float(origin.y), Float(origin.z))
        root.isEnabled = true
    }

    /// The mesh made (again) with room for `tufts` tufts and a half more, when it has less.
    private func ensureRoom(_ tufts: Int) throws {
        guard tufts > room || low == nil else { return }
        let want = min(max(tufts * 3 / 2, 2_000), scene.spec.capacity)
        let per = GrassBladeMesh.room(scene)
        var descriptor = LowLevelMesh.Descriptor()
        descriptor.vertexAttributes = [
            LowLevelMesh.Attribute(semantic: .position, format: .float3, layoutIndex: 0, offset: MemoryLayout<ParkVertex>.offset(of: \.position) ?? 0),
            LowLevelMesh.Attribute(semantic: .normal, format: .float3, layoutIndex: 0, offset: MemoryLayout<ParkVertex>.offset(of: \.normal) ?? 16),
            LowLevelMesh.Attribute(semantic: .uv0, format: .float2, layoutIndex: 1, offset: 0),
        ]
        descriptor.vertexLayouts = [
            LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<ParkVertex>.stride),
            LowLevelMesh.Layout(bufferIndex: 1, bufferStride: MemoryLayout<SIMD2<Float>>.stride),
        ]
        descriptor.vertexCapacity = want * per.vertices
        descriptor.indexCapacity = want * per.indices
        descriptor.indexType = .uint32
        let made = try LowLevelMesh(descriptor: descriptor)
        made.parts.replaceAll([])
        let model = ModelEntity(mesh: try MeshResource(from: made), materials: [material])
        model.name = "grass-blades-mesh"
        entity?.removeFromParent()
        root.addChild(model)
        light(model)
        vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: SIMD3(0, 1, 0)), count: descriptor.vertexCapacity)
        uvs = [SIMD2<Float>](repeating: .zero, count: descriptor.vertexCapacity)
        indices = [UInt32](repeating: 0, count: descriptor.indexCapacity)
        low = made
        entity = model
        room = want
    }

    var summary: String {
        "\(field.tufts.tufts.count) tufts near the ways on \(scene.rasters.filter { !$0.chunks.isEmpty }.count) lawns and beds (\(scene.lookLevel) look: \(Int(scene.spec.radius)) m, \(scene.spec.capacity) at most)"
    }
}
