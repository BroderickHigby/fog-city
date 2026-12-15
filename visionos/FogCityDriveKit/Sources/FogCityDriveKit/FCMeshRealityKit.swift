#if canImport(RealityKit)
import Foundation
import RealityKit
import CoreGraphics
import ImageIO
import Metal
#if os(macOS)
import AppKit
public typealias PlatformColor = NSColor
#else
import UIKit
public typealias PlatformColor = UIColor
#endif

/// Builds RealityKit entities from an FCMesh file: one entity per node (its transform and its
/// parts as one mesh with a material per part), physically based materials with the file's
/// textures (WebP, PNG and JPEG decode through ImageIO), and unlit ones where the file says so.
@MainActor
public final class FCMeshBuilder {
    public struct Options {
        /// Anisotropic filtering for textures seen at grazing angles (roads, walls).
        public var anisotropy = 8
        /// Faces the cockpit sees from inside: draw both sides of every part.
        public var doubleSidedEverything = false
        public init() {}
    }
    public var options: Options
    public private(set) var stats = (meshes: 0, materials: 0, textures: 0, triangles: 0)

    public init(options: Options = Options()) {
        self.options = options
    }

    /// Entities for the file's nodes, parented as the file says; returns the roots under one entity named `name`.
    public func entity(for file: FCMeshFile, name: String) throws -> Entity {
        let root = Entity()
        root.name = name
        var textures: [String: TextureResource] = [:]
        let materials = try file.header.materials.map { try material($0, file: file, cache: &textures) }
        stats.materials += materials.count
        var made: [Entity] = []
        for node in file.header.nodes {
            let entity: Entity
            if node.parts.isEmpty {
                entity = Entity()
            } else {
                var descriptors: [MeshDescriptor] = []
                var partMaterials: [RealityKit.Material] = []
                for (i, part) in node.parts.enumerated() {
                    var d = MeshDescriptor(name: "\(node.name)-\(i)")
                    d.positions = MeshBuffers.Positions(file.positions(part))
                    d.normals = MeshBuffers.Normals(file.normals(part))
                    if let uv = file.uvs(part) { d.textureCoordinates = MeshBuffers.TextureCoordinates(uv) }
                    if let t = file.tangents(part) { d.tangents = MeshBuffers.Tangents(t) }
                    d.primitives = .triangles(file.indices(part))
                    d.materials = .allFaces(UInt32(i))
                    descriptors.append(d)
                    partMaterials.append(materials[part.material])
                    stats.triangles += part.indexCount / 3
                }
                let mesh = try MeshResource.generate(from: descriptors)
                stats.meshes += 1
                entity = ModelEntity(mesh: mesh, materials: partMaterials)
            }
            entity.name = node.name
            entity.transform = Transform(matrix: node.transform)
            made.append(entity)
        }
        for (i, node) in file.header.nodes.enumerated() {
            (node.parent >= 0 && node.parent < made.count ? made[node.parent] : root).addChild(made[i])
        }
        return root
    }

    private func material(_ m: FCMeshFile.Material, file: FCMeshFile, cache: inout [String: TextureResource]) throws -> RealityKit.Material {
        var pbr = PhysicallyBasedMaterial()
        let base = m.base.count >= 3 ? m.base : [1, 1, 1, 1]
        let alpha = base.count >= 4 ? base[3] : 1
        let tint = PlatformColor(red: CGFloat(srgbEncoded(base[0])), green: CGFloat(srgbEncoded(base[1])), blue: CGFloat(srgbEncoded(base[2])), alpha: 1)
        let wrap: MTLSamplerAddressMode = m.wrap == "clamp" ? .clampToEdge : .repeat
        func texture(_ index: Int?, _ semantic: TextureResource.Semantic, channel: Int? = nil) throws -> PhysicallyBasedMaterial.Texture? {
            guard let index, index >= 0, index < file.header.images.count else { return nil }
            let key = "\(index):\(channel ?? -1):\(semantic)"
            let resource: TextureResource
            if let cached = cache[key] {
                resource = cached
            } else {
                guard var image = FCMeshBuilder.decode(file.imageData(index)) else { return nil }
                if let channel, let grey = FCMeshBuilder.channel(image, channel) { image = grey }
                resource = try TextureResource(image: image, options: .init(semantic: semantic))
                cache[key] = resource
                stats.textures += 1
            }
            var t = PhysicallyBasedMaterial.Texture(resource)
            let sampler = MTLSamplerDescriptor()
            sampler.sAddressMode = wrap
            sampler.tAddressMode = wrap
            if m.filter == "nearest" {
                // a palette: one texel per triangle, so no blending with the neighbouring colours
                sampler.minFilter = .nearest
                sampler.magFilter = .nearest
                sampler.mipFilter = .notMipmapped
                sampler.maxAnisotropy = 1
            } else {
                sampler.minFilter = .linear
                sampler.magFilter = .linear
                sampler.mipFilter = .linear
                sampler.maxAnisotropy = options.anisotropy
            }
            t.sampler = MaterialParameters.Texture.Sampler(sampler)
            return t
        }
        if m.unlit == true {
            // The game's own unlit things (the race's arrows, the FINISH banner): the picture as it
            // is, with no light, reflection or fog on it; its alpha cuts it out when it blends.
            var plain = UnlitMaterial()
            plain.color = .init(tint: tint, texture: try texture(m.baseTex, .color))
            if m.doubleSided == true || options.doubleSidedEverything { plain.faceCulling = .none }
            if m.alpha == "blend" { plain.blending = .transparent(opacity: .init(floatLiteral: alpha)) }
            return plain
        }
        pbr.baseColor = .init(tint: tint, texture: try texture(m.baseTex, .color))
        if let rough = try texture(m.roughnessTex, .raw) {
            pbr.roughness = .init(scale: m.roughness ?? 1, texture: rough)
        } else if let rough = try texture(m.mrTex, .raw, channel: 1) {
            pbr.roughness = .init(scale: m.roughness ?? 1, texture: rough)
        } else {
            pbr.roughness = .init(floatLiteral: m.roughness ?? 0.8)
        }
        if let metal = try texture(m.mrTex, .raw, channel: 2) {
            pbr.metallic = .init(scale: m.metallic ?? 1, texture: metal)
        } else {
            pbr.metallic = .init(floatLiteral: m.metallic ?? 0)
        }
        if let normal = try texture(m.normalTex, .normal) { pbr.normal = .init(texture: normal) }
        if let occlusion = try texture(m.occlusionTex, .raw, channel: 0) { pbr.ambientOcclusion = .init(texture: occlusion) }
        let emissive = m.emissive ?? [0, 0, 0]
        let peak = emissive.max() ?? 0
        if peak > 0 {
            let c = emissive.map { srgbEncoded($0 / peak) }
            pbr.emissiveColor = .init(color: PlatformColor(red: CGFloat(c[0]), green: CGFloat(c[1]), blue: CGFloat(c[2]), alpha: 1), texture: try texture(m.emissiveTex, .color))
            pbr.emissiveIntensity = peak
        }
        if let coat = m.clearcoat, coat > 0 {
            pbr.clearcoat = .init(floatLiteral: coat)
            pbr.clearcoatRoughness = .init(floatLiteral: m.clearcoatRoughness ?? 0.05)
        }
        if m.doubleSided == true || options.doubleSidedEverything { pbr.faceCulling = .none }
        switch m.alpha {
        case "blend":
            pbr.blending = .transparent(opacity: .init(floatLiteral: alpha))
        case "mask":
            pbr.blending = .transparent(opacity: .init(floatLiteral: 1))
            pbr.opacityThreshold = m.cutoff ?? 0.5
        default:
            break
        }
        return pbr
    }

    static func decode(_ data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(source, 0, nil)
    }

    /// One channel (0 red, 1 green, 2 blue) of an image as a grey image: glTF packs roughness in green and metal in blue.
    static func channel(_ image: CGImage, _ channel: Int) -> CGImage? {
        let w = image.width, h = image.height
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        let drawn: Bool = rgba.withUnsafeMutableBytes { buffer in
            guard let ctx = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard drawn else { return nil }
        var grey = [UInt8](repeating: 0, count: w * h)
        for i in 0..<(w * h) { grey[i] = rgba[i * 4 + channel] }
        guard let provider = CGDataProvider(data: Data(grey) as CFData) else { return nil }
        return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(),
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: provider, decode: nil,
                       shouldInterpolate: true, intent: .defaultIntent)
    }
}
#endif
