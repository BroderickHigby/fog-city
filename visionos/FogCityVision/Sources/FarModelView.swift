import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// A landmark the course sees from farther than the land's knee (the Golden Gate Bridge, Sutro Tower,
/// the Bay Bridge, the ballpark), drawn with every vertex placed for the eye as the land round the bay
/// and the far city are (FarLandFit, without the Earth's curve: the game's landmarks have none). The
/// land and the far city past the knee stand nearer the eye than they are, each along its own view
/// ray; a landmark drawn where it is would stand behind the hills and blocks that are behind it (the
/// Marin headlands behind the bridge's north tower from the Ferry Building, Twin Peaks' far slope
/// behind Sutro Tower from the Marina). Placed the same way, everything past the knee keeps its order
/// along every view ray, and each vertex stays where it is in the picture. Nearer than the knee the
/// placing leaves a vertex where it is.
///
/// The model's own materials (lit, its pictures) on one `LowLevelMesh` of its parts, placed again
/// whenever the eye has moved far enough for the old placing to be off by a third of a pixel.
@MainActor
final class FarModelView {
    let root = Entity()
    let fit: FarLandFit
    /// How far the eye may go before the model is placed again.
    let refreshM: Float
    private let points: [SIMD3<Float>]
    private let normals: [SIMD3<Float>]
    private let uvs: [SIMD2<Float>]
    private let tangents: [SIMD3<Float>]
    private let indices: [UInt32]
    /// Each part's first index and index count, and its material's place among the entity's.
    private let ranges: [(first: Int, count: Int)]
    private let mesh: LowLevelMesh
    private var placedFor: SIMD3<Float>?

    struct Vertex {
        var position: SIMD3<Float>
        var normal: SIMD3<Float>
        var tangent: SIMD3<Float>
        var uv: SIMD2<Float>
    }

    /// The landmark's file and placing (scene.json `landmarks`), how far it comes from the course at
    /// most (`reachM.far`), and the land's fit.
    init(file: FCMeshFile, matrix landmark: simd_float4x4, name: String, fit: FarLandFit, farthest: Float, builder: FCMeshBuilder, eye: SIMD3<Float>) throws {
        self.fit = fit
        refreshM = fit.refreshDistance(farthest: farthest, curved: false)
        root.name = name
        let materials = try builder.materials(for: file)
        // (every node's parts in the game's frame: the node's own place under its parents, then the landmark's)
        var world: [simd_float4x4?] = Array(repeating: nil, count: file.header.nodes.count)
        func transform(_ i: Int) -> simd_float4x4 {
            if let m = world[i] { return m }
            let node = file.header.nodes[i]
            let m = (node.parent >= 0 && node.parent < world.count ? transform(node.parent) : landmark) * node.transform
            world[i] = m
            return m
        }
        var points: [SIMD3<Float>] = [], normals: [SIMD3<Float>] = [], uvs: [SIMD2<Float>] = [], tangents: [SIMD3<Float>] = []
        var indices: [UInt32] = [], ranges: [(first: Int, count: Int)] = [], looks: [RealityKit.Material] = []
        for (i, node) in file.header.nodes.enumerated() {
            let m = transform(i)
            let turn = simd_float3x3(SIMD3(m.columns.0.x, m.columns.0.y, m.columns.0.z), SIMD3(m.columns.1.x, m.columns.1.y, m.columns.1.z),
                                     SIMD3(m.columns.2.x, m.columns.2.y, m.columns.2.z)).inverse.transpose
            for part in node.parts where part.vertexCount > 0 && part.indexCount > 0 {
                let base = UInt32(points.count)
                let p = file.positions(part), n = file.normals(part)
                let uv = file.uvs(part) ?? Array(repeating: .zero, count: p.count)
                let t = file.tangents(part) ?? Array(repeating: SIMD3(1, 0, 0), count: p.count)
                for k in 0..<p.count {
                    let q = m * SIMD4(p[k], 1)
                    points.append(SIMD3(q.x, q.y, q.z))
                    normals.append(simd_normalize(turn * n[k]))
                    let tw = SIMD3<Float>(m.columns.0.x, m.columns.0.y, m.columns.0.z) * t[k].x + SIMD3<Float>(m.columns.1.x, m.columns.1.y, m.columns.1.z) * t[k].y
                        + SIMD3<Float>(m.columns.2.x, m.columns.2.y, m.columns.2.z) * t[k].z
                    tangents.append(simd_length(tw) > 0 ? simd_normalize(tw) : SIMD3(1, 0, 0))
                    uvs.append(k < uv.count ? uv[k] : .zero)
                }
                ranges.append((indices.count, part.indexCount))
                indices.append(contentsOf: file.indices(part).map { $0 + base })
                looks.append(part.material < materials.count ? materials[part.material] : SimpleMaterial())
            }
        }
        self.points = points
        self.normals = normals
        self.uvs = uvs
        self.tangents = tangents
        self.indices = indices
        self.ranges = ranges
        var descriptor = LowLevelMesh.Descriptor()
        descriptor.vertexAttributes = [
            LowLevelMesh.Attribute(semantic: .position, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.position) ?? 0),
            LowLevelMesh.Attribute(semantic: .normal, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.normal) ?? 16),
            LowLevelMesh.Attribute(semantic: .tangent, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.tangent) ?? 32),
            LowLevelMesh.Attribute(semantic: .uv0, format: .float2, offset: MemoryLayout<Vertex>.offset(of: \.uv) ?? 48),
        ]
        descriptor.vertexLayouts = [LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<Vertex>.stride)]
        descriptor.vertexCapacity = points.count
        descriptor.indexCapacity = indices.count
        descriptor.indexType = .uint32
        mesh = try LowLevelMesh(descriptor: descriptor)
        place(eye: eye)
        let entity = ModelEntity(mesh: try MeshResource(from: mesh), materials: looks)
        entity.name = name
        root.addChild(entity)
    }

    /// The frame's eye in the game's frame: the model placed again once the eye has gone far enough.
    func update(eye e: SIMD3<Double>) {
        let eye = SIMD3<Float>(Float(e.x), Float(e.y), Float(e.z))
        if let at = placedFor, simd_distance(at, eye) <= refreshM { return }
        place(eye: eye)
    }

    /// Every vertex where the land's placing puts it for `eye`, each part's bounds with it.
    private func place(eye: SIMD3<Float>) {
        let fit = self.fit
        var placed = [SIMD3<Float>](repeating: .zero, count: points.count)
        mesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: Vertex.self)
            for i in 0..<min(points.count, vertices.count) {
                let q = fit.place(points[i], eye: eye, curved: false)
                placed[i] = q
                vertices[i] = Vertex(position: q, normal: normals[i], tangent: tangents[i], uv: uvs[i])
            }
        }
        mesh.withUnsafeMutableIndices { raw in
            let out = raw.bindMemory(to: UInt32.self)
            indices.withUnsafeBufferPointer { source in
                for i in 0..<min(source.count, out.count) { out[i] = source[i] }
            }
        }
        let parts = ranges.enumerated().map { k, range -> LowLevelMesh.Part in
            var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
            for i in range.first..<(range.first + range.count) {
                let q = placed[Int(indices[i])]
                low = simd_min(low, q)
                high = simd_max(high, q)
            }
            return LowLevelMesh.Part(indexOffset: range.first * MemoryLayout<UInt32>.stride, indexCount: range.count, topology: .triangle,
                                     materialIndex: k, bounds: BoundingBox(min: low, max: high))
        }
        mesh.parts.replaceAll(parts)
        placedFor = eye
    }

    /// How many vertices and triangles, and how often it is placed again.
    var summary: String { "\(points.count) vertices, \(indices.count / 3) triangles in \(ranges.count) parts, placed again every \(String(format: "%.1f", refreshM)) m" }
}
