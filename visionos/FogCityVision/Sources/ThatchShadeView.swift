import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The coastal lawns' thatch darker near the cab, among the grass blades, as the game's coastal shader
/// darkens it (waterfront/landscape/coastal-shader.mjs amongBlades). The lawn is a baked picture, so the
/// app lays a see-through layer over it near the cab (the kit's ThatchShade: coplanar with the lawn's own
/// triangles, a few millimetres up, its opacity the turf seen there x amongBlades), made again on the CPU
/// as the cab goes on, into one low-level mesh with a part (and material) for each site.
///
/// RealityKit sorts see-through models itself, and the lawn writes depth: drawn before the lawn, the
/// layer would be hidden under it. So the layer and the city's squares that carry the lawns share a
/// model sort group (`drawAfter(lawns:)`), the squares first and the layer after.
@MainActor
final class ThatchShadeView {
    /// The mesh's place is the cab's, kept to this grid (corners are written from it).
    static let originGrid: Double = 64
    /// The layer is made again once the cab has gone this far (the game moves the shade with the cab every
    /// frame; a metre moves its opacity at most about two hundredths anywhere).
    static let rebuildM: Double = 1

    let root = Entity()
    /// The lawns' squares (order 0) and the layer (order 1).
    let group = ModelSortGroup()
    private let shade: ThatchShade
    private let materials: [RealityKit.Material]
    private let light: (Entity) -> Void
    private var low: LowLevelMesh?
    private var entity: ModelEntity?
    private var room = (vertices: 0, indices: 0)
    private var builtAt: SIMD2<Double>?
    /// Triangles drawn now, how many times made, and the most triangles at once.
    private(set) var stats = (triangles: 0, builds: 0, most: 0)

    enum ThatchViewError: Error { case materials(Int, Int) }

    init(scene: SceneManifest.Thatch, dir: URL, light: @escaping (Entity) -> Void) throws {
        shade = try ThatchShade(sceneDir: dir, scene: scene)
        let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file))
        materials = try FCMeshBuilder().materials(for: file)
        let wanted = (scene.sites.map(\.material).max() ?? -1) + 1
        guard materials.count >= wanted else { throw ThatchViewError.materials(materials.count, wanted) }
        self.light = light
        root.name = "thatch-shade"
        root.isEnabled = false
    }

    /// The city's squares that carry the coastal lawns: drawn before the layer, in its group.
    func drawAfter(lawns: [Entity]) {
        for lawn in lawns { lawn.components.set(ModelSortGroupComponent(group: group, order: 0)) }
    }

    /// With the cab at (x, z) on ground `groundY` (the game's frame): the layer made again when the cab
    /// has gone `rebuildM` since it was last made.
    func update(x: Double, z: Double, groundY: Double) {
        let here = SIMD2(x, z)
        if let builtAt, simd_distance(builtAt, here) < Self.rebuildM { return }
        builtAt = here
        let grid = Self.originGrid
        let origin = SIMD3((x / grid).rounded() * grid, (groundY / grid).rounded() * grid, (z / grid).rounded() * grid)
        let mesh = shade.mesh(x: x, z: z, origin: origin)
        stats.builds += 1
        stats.triangles = mesh.indices.count / 3
        stats.most = max(stats.most, stats.triangles)
        guard !mesh.parts.isEmpty else {
            low?.parts.replaceAll([])
            root.isEnabled = false
            return
        }
        do { try ensureRoom(vertices: mesh.vertices.count, indices: mesh.indices.count) } catch {
            say("could not make room for the thatch layer's \(mesh.vertices.count) corners: \(error)")
            return
        }
        guard let low, let entity else { return }
        low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            mesh.vertices.withUnsafeBytes { raw.copyMemory(from: $0) }
        }
        low.withUnsafeMutableBytes(bufferIndex: 1) { raw in
            mesh.uvs.withUnsafeBytes { raw.copyMemory(from: $0) }
        }
        low.withUnsafeMutableIndices { raw in
            mesh.indices.withUnsafeBytes { raw.copyMemory(from: $0) }
        }
        low.parts.replaceAll(mesh.parts.map { part in
            LowLevelMesh.Part(indexOffset: part.indexOffset * MemoryLayout<UInt32>.stride, indexCount: part.indexCount, topology: .triangle,
                              materialIndex: part.material, bounds: BoundingBox(min: part.low, max: part.high))
        })
        entity.position = SIMD3(Float(origin.x), Float(origin.y), Float(origin.z))
        root.isEnabled = true
    }

    /// The mesh made (again) with room for this many corners and indices and a half more, when it has less.
    private func ensureRoom(vertices: Int, indices: Int) throws {
        guard vertices > room.vertices || indices > room.indices || low == nil else { return }
        let wantVertices = max(vertices * 3 / 2, 4_096), wantIndices = max(indices * 3 / 2, 12_288)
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
        descriptor.vertexCapacity = wantVertices
        descriptor.indexCapacity = wantIndices
        descriptor.indexType = .uint32
        let made = try LowLevelMesh(descriptor: descriptor)
        made.parts.replaceAll([])
        let model = ModelEntity(mesh: try MeshResource(from: made), materials: materials)
        model.name = "thatch-shade-mesh"
        model.components.set(ModelSortGroupComponent(group: group, order: 1))
        entity?.removeFromParent()
        root.addChild(model)
        light(model)
        low = made
        entity = model
        room = (wantVertices, wantIndices)
    }

    var summary: String {
        "\(shade.sites.count) lawns (\(shade.sites.map(\.id).joined(separator: ", "))), out to \(Int(shade.scene.radius)) m of the cab"
    }
}
