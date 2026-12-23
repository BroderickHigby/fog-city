import CoreGraphics
import Foundation
import Metal
import RealityKit
import simd
import UIKit
import FogCityDriveKit

/// The turf, grass and earth the cab's tyres lift from soft ground, as the web game draws them
/// (waterfront/contact-effects/soil-view.js: three instanced meshes, one a kind, each sized to the
/// soil's pool; lit, the grass two-sided, no shadows cast). The drive core runs the game's own soil
/// and view and reads the view after each tick that moves it (TyreSoil); here every drawn bit is
/// written into one low-level mesh as three's shader moves an instance's corners, a part a kind in
/// that kind's finish, each bit's colour picked from one palette picture by its uv (TyreSoil.uv).
/// The bits lie in the game's own metres under the world, posed once a tick.
@MainActor
final class TyreSoilView {
    let root = Entity()
    /// Room round the bits before the parts' bounds are made again.
    static let boundsRoom: Float = 3

    private var soil: TyreSoil
    private let low: LowLevelMesh
    private let places: (vertices: [Int], indices: [Int], vertexCount: Int, indexCount: Int)
    private var bounds: [BoundingBox?]
    /// How many bits are drawn now.
    private(set) var drawn = 0

    /// `light`: lights a new entity as the rest of the world is lit.
    init(info: TyreSoil.Info, light: (Entity) -> Void) throws {
        let made = TyreSoil(info: info)
        let layout = made.layout()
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
        descriptor.vertexCapacity = max(layout.vertexCount, 3)
        descriptor.indexCapacity = max(layout.indexCount, 3)
        descriptor.indexType = .uint32
        let mesh = try LowLevelMesh(descriptor: descriptor)
        mesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            raw.initializeMemory(as: UInt8.self, repeating: 0)
        }
        mesh.withUnsafeMutableBytes(bufferIndex: 1) { raw in
            raw.initializeMemory(as: UInt8.self, repeating: 0)
        }
        let pool = made.poolIndices()
        mesh.withUnsafeMutableIndices { raw in
            pool.withUnsafeBytes { raw.copyMemory(from: $0) }
        }
        // (nothing drawn until the first bits: no parts)
        mesh.parts.replaceAll([])
        let resource = try MeshResource(from: mesh)
        let entity = ModelEntity(mesh: resource, materials: try TyreSoilView.materials(made))
        entity.name = "tyre soil"
        // (soil-view.js: no shadows cast)
        entity.components.set(DynamicLightShadowComponent(castsShadow: false))
        light(entity)
        soil = made
        places = layout
        low = mesh
        bounds = Array(repeating: nil, count: info.shapes.count)
        root.addChild(entity)
        root.name = "tyre soil"
        root.isEnabled = false
    }

    /// Takes the frame's reading of the core (DriveLoop.Output.soil; nil: unchanged) and draws what the game's view now draws.
    func update(_ reading: [Double]?) {
        guard let reading, soil.apply(reading) else { return }
        guard soil.count > 0 else {
            root.isEnabled = false
            drawn = 0
            return
        }
        let kinds = soil.info.shapes.count
        var written: [(bits: Int, low: SIMD3<Float>, high: SIMD3<Float>)?] = Array(repeating: nil, count: kinds)
        let shown = soil
        low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: ParkVertex.self)
            for k in 0..<kinds { written[k] = shown.writeCorners(kind: k, into: vertices) }
        }
        low.withUnsafeMutableBytes(bufferIndex: 1) { raw in
            let uvs = raw.bindMemory(to: SIMD2<Float>.self)
            for k in 0..<kinds { shown.writeUVs(kind: k, into: uvs) }
        }
        var parts: [LowLevelMesh.Part] = []
        var count = 0
        for k in 0..<kinds {
            guard let w = written[k] else { continue }
            // (a part's bounds grow with room to spare, so most ticks keep them)
            let box: BoundingBox
            if let had = bounds[k], simd_reduce_min(w.low - had.min) >= 0, simd_reduce_min(had.max - w.high) >= 0 {
                box = had
            } else {
                let room = SIMD3<Float>(repeating: Self.boundsRoom)
                box = BoundingBox(min: w.low - room, max: w.high + room)
                bounds[k] = box
            }
            let first = places.indices[k] * MemoryLayout<UInt32>.stride
            parts.append(LowLevelMesh.Part(indexOffset: first, indexCount: w.bits * soil.indicesABit(kind: k), topology: .triangle,
                                           materialIndex: k, bounds: box))
            count += w.bits
        }
        low.parts.replaceAll(parts)
        drawn = count
        root.isEnabled = count > 0
    }

    /// A material a kind, in its finish (soil-view.js MeshStandardMaterial: roughness, metalness,
    /// colour), its colour the palette picture's: sRGB, filtered across a row (the fade's mix) and
    /// not between rows (each row is TyreSoil.texelsARow texels high, read at its middle). Every
    /// face here is one-sided: a two-sided shape's back is written as faces of its own.
    private static func materials(_ soil: TyreSoil) throws -> [RealityKit.Material] {
        let picture = soil.paletteTexels()
        guard let provider = CGDataProvider(data: Data(picture.bytes) as CFData),
              let image = CGImage(width: picture.width, height: picture.height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: picture.width * 4,
                                  space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: provider, decode: nil,
                                  shouldInterpolate: true, intent: .defaultIntent) else {
            throw CocoaError(.coderInvalidValue)
        }
        let resource = try TextureResource(image: image, options: .init(semantic: .color))
        var texture = PhysicallyBasedMaterial.Texture(resource)
        let sampler = MTLSamplerDescriptor()
        sampler.sAddressMode = .clampToEdge
        sampler.tAddressMode = .clampToEdge
        sampler.minFilter = .linear
        sampler.magFilter = .linear
        sampler.mipFilter = .notMipmapped
        sampler.maxAnisotropy = 1
        texture.sampler = MaterialParameters.Texture.Sampler(sampler)
        var out: [RealityKit.Material] = []
        for shape in soil.info.shapes {
            var pbr = PhysicallyBasedMaterial()
            let t = shape.tint.count == 3 ? shape.tint : [1, 1, 1]
            let tint = UIColor(red: CGFloat(srgbEncoded(Float(t[0]))), green: CGFloat(srgbEncoded(Float(t[1]))), blue: CGFloat(srgbEncoded(Float(t[2]))), alpha: 1)
            pbr.baseColor = .init(tint: tint, texture: texture)
            pbr.roughness = .init(floatLiteral: Float(shape.roughness))
            pbr.metallic = .init(floatLiteral: Float(shape.metalness))
            pbr.faceCulling = .back
            out.append(pbr)
        }
        return out
    }
}
