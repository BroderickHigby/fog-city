import Metal
import RealityKit
import UIKit
import FogCityDriveKit

/// The tyres' marks on the road as the web game draws them (waterfront/tire-trails.js: one mesh of up
/// to 1,280 quads, a soft-edged stripe a quad, each its colour and alpha; unlit, blended, both faces).
/// The drive core runs the game's own view and says which quads it changed (TyreMarks); here the
/// quads it draws are copied into one LowLevelMesh each time, those of one colour a part drawn in
/// that colour, the stripe's edge and each quad's alpha read from one opacity picture
/// (TyreMarks.opacityTexels). They lie in the game's own metres under the world.
@MainActor
final class TyreMarksView {
    let root = Entity()
    private var marks: TyreMarks
    private let mesh: LowLevelMesh
    private let opacity: TextureResource
    private var model: ModelEntity?
    /// The colours seen so far (linear, as the game's vertex colours), a material each in this order.
    private var colours: [SIMD3<Float>] = []
    private var materials: [UnlitMaterial] = []

    struct Vertex {
        var position: SIMD3<Float>
        var uv: SIMD2<Float>
    }

    init(info: TyreMarks.Info) throws {
        marks = TyreMarks(info: info)
        let quads = max(info.segments, 1)
        var descriptor = LowLevelMesh.Descriptor()
        descriptor.vertexAttributes = [
            LowLevelMesh.Attribute(semantic: .position, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.position) ?? 0),
            LowLevelMesh.Attribute(semantic: .uv0, format: .float2, offset: MemoryLayout<Vertex>.offset(of: \.uv) ?? 16),
        ]
        descriptor.vertexLayouts = [LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<Vertex>.stride)]
        descriptor.vertexCapacity = quads * 4
        descriptor.indexCapacity = quads * 6
        descriptor.indexType = .uint32
        mesh = try LowLevelMesh(descriptor: descriptor)
        // (every channel carries the opacity, as the vignette's ramp does)
        let width = info.imprint.width, levels = TyreMarks.alphaLevels
        let texels = marks.opacityTexels()
        var bytes = [UInt8](repeating: 0, count: width * levels * 4)
        for (i, value) in texels.enumerated() { for c in 0..<4 { bytes[i * 4 + c] = value } }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: width, height: levels, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else {
            throw CocoaError(.coderInvalidValue)
        }
        opacity = try TextureResource(image: image, options: .init(semantic: .raw))
        root.name = "tyre-marks"
        root.isEnabled = false
    }

    /// Takes the frame's readings of the core (DriveLoop.Output.marks) and draws what the game's view now draws.
    func update(_ readings: [[Double]]) {
        guard !readings.isEmpty else { return }
        for packed in readings { marks.apply(packed) }
        redraw()
    }

    private func slot(_ colour: SIMD3<Float>) -> Int {
        if let i = colours.firstIndex(of: colour) { return i }
        colours.append(colour)
        let shown = TyreMarks.sRGB(colour)
        var material = UnlitMaterial(color: UIColor(red: CGFloat(shown.x), green: CGFloat(shown.y), blue: CGFloat(shown.z), alpha: 1))
        material.blending = .transparent(opacity: .init(scale: 1, texture: .init(opacity)))
        material.faceCulling = .none // (the game's DoubleSide)
        materials.append(material)
        return colours.count - 1
    }

    private func redraw() {
        let drawn = marks.drawn
        guard !drawn.isEmpty else {
            root.isEnabled = false
            return
        }
        // (the quads of each colour together, in the ring's order)
        var groups: [[TyreMarks.Quad]] = []
        for (_, quad) in drawn {
            let s = slot(quad.colour)
            while groups.count <= s { groups.append([]) }
            groups[s].append(quad)
        }
        var vertex = 0
        mesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: Vertex.self)
            for group in groups {
                for quad in group {
                    let v = TyreMarks.v(alpha: quad.alpha)
                    for c in 0..<4 { vertices[vertex + c] = Vertex(position: quad.corners[c], uv: SIMD2(TyreMarks.cornerU[c], v)) }
                    vertex += 4
                }
            }
        }
        var parts: [LowLevelMesh.Part] = []
        mesh.withUnsafeMutableIndices { raw in
            let indices = raw.bindMemory(to: UInt32.self)
            var index = 0, base: UInt32 = 0
            for (s, group) in groups.enumerated() where !group.isEmpty {
                let start = index
                var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
                for quad in group {
                    for i in [0, 1, 2, 0, 2, 3] as [UInt32] { indices[index] = base + i; index += 1 }
                    base += 4
                    for corner in quad.corners { low = simd_min(low, corner); high = simd_max(high, corner) }
                }
                parts.append(LowLevelMesh.Part(indexOffset: start * MemoryLayout<UInt32>.size, indexCount: index - start, topology: .triangle,
                                               materialIndex: s, bounds: BoundingBox(min: low, max: high)))
            }
        }
        mesh.parts.replaceAll(parts)
        if let model {
            if model.model?.materials.count != materials.count {
                model.model?.materials = materials
                say("tyre marks drawn first in colour \(materials.count): \(drawn.count) quads")
            }
        } else if let resource = try? MeshResource(from: mesh) {
            let entity = ModelEntity(mesh: resource, materials: materials)
            entity.name = "tyre-marks-mesh"
            root.addChild(entity)
            model = entity
            say("tyre marks drawn first: \(drawn.count) quads in \(materials.count) colours")
        }
        root.isEnabled = model != nil
    }
}
