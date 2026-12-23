#if canImport(RealityKit)
import Foundation
import RealityKit
import CryptoKit
import CoreGraphics
import ImageIO
import Metal
import simd
#if os(macOS)
import AppKit
public typealias PlatformColor = NSColor
#else
import UIKit
public typealias PlatformColor = UIColor
#endif

/// The models of a file's deferred nodes (FCMeshBuilder.entity(for:name:deferring:)): each made on
/// its node's entity when asked, on the file's own materials, and dropped again.
@MainActor
public final class DeferredParts {
    public let file: FCMeshFile
    public let materials: [RealityKit.Material]
    /// The deferred nodes' entities, by the node's place in the file.
    public let entities: [Int: Entity]
    /// The nodes whose models are made now.
    public private(set) var built: Set<Int> = []
    /// Called with each entity as its model is made (the app lights it from the sky).
    public var onBuild: ((Entity) -> Void)?
    /// A maker of its own for some nodes: given the node's place, its entity and the stretches to
    /// leave out (as `build` is), it sets the entity's model and returns the triangles it made, or
    /// nil to leave the node to FCMeshBuilder's mesh. (The app draws the street trees' nodes in a
    /// low-level mesh, so a tree's far cards can leave it without the mesh being made again.)
    public var custom: ((Int, Entity, [Int: [[Int]]]) throws -> Int?)?

    public init(file: FCMeshFile, materials: [RealityKit.Material], entities: [Int: Entity]) {
        self.file = file
        self.materials = materials
        self.entities = entities
    }

    /// Makes node `index`'s model, without the triangles `without` names (FCMeshBuilder.mesh), unless
    /// it has one. Returns how many triangles it made (0 when it had its model or is not deferred).
    @discardableResult
    public func build(_ index: Int, without: [Int: [[Int]]] = [:]) throws -> Int {
        guard let entity = entities[index], !built.contains(index) else { return 0 }
        if let custom, let made = try custom(index, entity, without) {
            built.insert(index)
            onBuild?(entity)
            return made
        }
        let node = file.header.nodes[index]
        let mesh = try FCMeshBuilder.mesh(for: node, in: file, without: without)
        entity.components.set(ModelComponent(mesh: mesh, materials: node.parts.map { materials[$0.material] }))
        built.insert(index)
        onBuild?(entity)
        return node.parts.reduce(0) { $0 + $1.indexCount / 3 }
    }

    /// Drops node `index`'s model (its mesh is freed once nothing else holds it).
    public func drop(_ index: Int) {
        guard let entity = entities[index], built.contains(index) else { return }
        entity.components.remove(ModelComponent.self)
        built.remove(index)
    }

    /// The triangles node `index`'s model has when made whole.
    public func triangles(_ index: Int) -> Int {
        file.header.nodes[index].parts.reduce(0) { $0 + $1.indexCount / 3 }
    }
}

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
        /// A picture's own mip levels where the file gives them: an opacity picture's (`opacityMips`:
        /// the worn paint's chips evened out to its cover farther off, the far double yellow's fade-in,
        /// as the game's shaders do) and a colour picture's (`baseMips`: the far asphalt's darkening);
        /// off, RealityKit averages its own levels from the picture.
        public var fileMips = true
        public init() {}
    }
    public var options: Options
    public private(set) var stats = (meshes: 0, materials: 0, textures: 0, triangles: 0)
    /// The textures this builder has made, by their picture's bytes (with the channel and use): a
    /// picture two files both carry is one texture (the sidewalks' pictures are in the city's file
    /// and in the side streets' kerbs' file).
    private var madeTextures: [String: TextureResource] = [:]

    public init(options: Options = Options()) {
        self.options = options
    }

    /// Entities for the file's nodes, parented as the file says; returns the roots under one entity named `name`.
    public func entity(for file: FCMeshFile, name: String) throws -> Entity {
        try entity(for: file, name: name, deferring: { _ in false }).root
    }

    /// As entity(for:name:), but each node with parts that `deferring` names (by its place in the
    /// file) is made without its model: `parts` makes and drops those models as they are wanted (a
    /// city's far squares need no meshes in memory until the cab comes near them). The materials and
    /// their pictures are made now, for every node.
    public func entity(for file: FCMeshFile, name: String, deferring: (Int) -> Bool) throws -> (root: Entity, parts: DeferredParts) {
        let root = Entity()
        root.name = name
        var textures: [String: TextureResource] = [:]
        let materials = try file.header.materials.map { try material($0, file: file, cache: &textures) }
        stats.materials += materials.count
        var made: [Entity] = []
        var waiting: [Int: Entity] = [:]
        for (i, node) in file.header.nodes.enumerated() {
            let entity: Entity
            if node.parts.isEmpty {
                entity = Entity()
            } else if deferring(i) {
                entity = Entity()
                waiting[i] = entity
            } else {
                let mesh = try FCMeshBuilder.mesh(for: node, in: file)
                stats.meshes += 1
                stats.triangles += node.parts.reduce(0) { $0 + $1.indexCount / 3 }
                entity = ModelEntity(mesh: mesh, materials: node.parts.map { materials[$0.material] })
            }
            entity.name = node.name
            entity.transform = Transform(matrix: node.transform)
            made.append(entity)
        }
        for (i, node) in file.header.nodes.enumerated() {
            (node.parent >= 0 && node.parent < made.count ? made[node.parent] : root).addChild(made[i])
        }
        return (root, DeferredParts(file: file, materials: materials, entities: waiting))
    }

    /// The file's materials, by their place in the file, as entity(for:) gives its parts them,
    /// without making any mesh (for models whose meshes are made elsewhere: AnimalShape's poses).
    public func materials(for file: FCMeshFile) throws -> [RealityKit.Material] {
        var textures: [String: TextureResource] = [:]
        let made = try file.header.materials.map { try material($0, file: file, cache: &textures) }
        stats.materials += made.count
        return made
    }

    /// A node's parts as one mesh: each part's faces take the material at the part's place in
    /// the node's list. `without` leaves stretches of a part's indices out (part: `[first, how
    /// many]` each): the triangles of the props lifted out of the node, which are drawn apart.
    public static func mesh(for node: FCMeshFile.Node, in file: FCMeshFile, without: [Int: [[Int]]] = [:]) throws -> MeshResource {
        var descriptors: [MeshDescriptor] = []
        for (i, part) in node.parts.enumerated() {
            var d = MeshDescriptor(name: "\(node.name)-\(i)")
            d.positions = MeshBuffers.Positions(file.positions(part))
            d.normals = MeshBuffers.Normals(file.normals(part))
            if let uv = file.uvs(part) { d.textureCoordinates = MeshBuffers.TextureCoordinates(uv) }
            if let t = file.tangents(part) { d.tangents = MeshBuffers.Tangents(t) }
            if let gone = without[i] {
                d.primitives = .triangles(file.indices(part, without: gone))
            } else {
                d.primitives = .triangles(file.indices(part))
            }
            d.materials = .allFaces(UInt32(i))
            descriptors.append(d)
        }
        return try MeshResource.generate(from: descriptors)
    }

    /// A node's parts as one skinned mesh, its vertices and joints from `skin` (SkinFile, which
    /// goes with the node part for part): the parts' triangles and uvs the node's, each part's faces
    /// taking the material at its place in the node's list, and one skeleton named `id` with the
    /// skin's joints at rest. A ModelEntity of it moves the joints through `jointTransforms`, in the
    /// skin's joint order. Throws if the skin is not the node's.
    public static func skinnedMesh(for node: FCMeshFile.Node, in file: FCMeshFile, skin: SkinFile, id: String) throws -> MeshResource {
        guard skin.header.node == node.name, skin.header.parts.count == node.parts.count,
              zip(skin.header.parts, node.parts).allSatisfy({ $0.vertexCount == $1.vertexCount }) else { throw SkinFile.ReadError.notTheNode(node.name) }
        let rests = skin.rests.map { Transform(scale: $0.scale, rotation: $0.rotation, translation: $0.translation) }
        guard let skeleton = MeshResource.Skeleton(id: id, jointNames: skin.header.joints.map(\.name), inverseBindPoseMatrices: skin.inverseBinds,
                                                   restPoseTransforms: rests, parentIndices: skin.header.joints.map { j -> Int? in j.parent < 0 ? nil : j.parent }) else {
            throw SkinFile.ReadError.badJoint("skeleton")
        }
        var parts: [MeshResource.Part] = []
        for (i, part) in node.parts.enumerated() {
            var p = MeshResource.Part(id: "\(id)-\(i)", materialIndex: i)
            p.positions = MeshBuffers.Positions(skin.positions(i))
            p.normals = MeshBuffers.Normals(skin.normals(i))
            if let uv = file.uvs(part) { p.textureCoordinates = MeshBuffers.TextureCoordinates(uv) }
            if let t = skin.tangents(i) { p.tangents = MeshBuffers.Tangents(t) }
            p.triangleIndices = MeshBuffers.TriangleIndices(file.indices(part))
            let joints = skin.joints(i), weights = skin.weights(i)
            let influences = joints.indices.map { MeshJointInfluence(jointIndex: Int(joints[$0]), weight: weights[$0]) }
            p.skeletonID = id
            p.jointInfluences = MeshResource.JointInfluences(influences: MeshBuffers.JointInfluences(influences), influencesPerVertex: 4)
            parts.append(p)
        }
        var contents = MeshResource.Contents()
        contents.skeletons = MeshSkeletonCollection([skeleton])
        contents.models = MeshModelCollection([MeshResource.Model(id: id, parts: parts)])
        contents.instances = MeshInstanceCollection([MeshResource.Instance(id: id, model: id, at: matrix_identity_float4x4)])
        return try MeshResource.generate(from: contents)
    }

    /// A prop lifted out of a node's mesh (FCMeshFile.pieces) as a model of its own about its
    /// foot. `materials` are the node's, by part; nil when there is nothing of it to draw.
    public static func entity(for pieces: [FCMeshFile.Piece], materials: [RealityKit.Material], name: String) throws -> ModelEntity? {
        var descriptors: [MeshDescriptor] = []
        var own: [RealityKit.Material] = []
        for piece in pieces where piece.part >= 0 && piece.part < materials.count && !piece.indices.isEmpty {
            var d = MeshDescriptor(name: "\(name)-\(piece.part)")
            d.positions = MeshBuffers.Positions(piece.positions)
            d.normals = MeshBuffers.Normals(piece.normals)
            if let uv = piece.uvs { d.textureCoordinates = MeshBuffers.TextureCoordinates(uv) }
            if let t = piece.tangents { d.tangents = MeshBuffers.Tangents(t) }
            d.primitives = .triangles(piece.indices)
            d.materials = .allFaces(UInt32(own.count))
            descriptors.append(d)
            own.append(materials[piece.part])
        }
        guard !descriptors.isEmpty else { return nil }
        let entity = ModelEntity(mesh: try MeshResource.generate(from: descriptors), materials: own)
        entity.name = name
        return entity
    }

    private func material(_ m: FCMeshFile.Material, file: FCMeshFile, cache: inout [String: TextureResource]) throws -> RealityKit.Material {
        var pbr = PhysicallyBasedMaterial()
        let base = m.base.count >= 3 ? m.base : [1, 1, 1, 1]
        let alpha = base.count >= 4 ? base[3] : 1
        let tint = PlatformColor(red: CGFloat(srgbEncoded(base[0])), green: CGFloat(srgbEncoded(base[1])), blue: CGFloat(srgbEncoded(base[2])), alpha: 1)
        let wrap: MTLSamplerAddressMode = m.wrap == "clamp" ? .clampToEdge : .repeat
        func texture(_ index: Int?, _ semantic: TextureResource.Semantic, channel: Int? = nil, opacity: Bool = false, mips: [Int] = []) throws -> PhysicallyBasedMaterial.Texture? {
            guard let index, index >= 0, index < file.header.images.count else { return nil }
            let mips = options.fileMips && mips.allSatisfy({ $0 >= 0 && $0 < file.header.images.count }) ? mips : []
            let key = "\(index):\(channel ?? -1):\(semantic)\(opacity ? ":opacity" : "")\(mips.isEmpty ? "" : ":mips\(mips)")"
            let resource: TextureResource
            if let cached = cache[key] {
                resource = cached
            } else {
                let data = file.imageData(index)
                let hex = { (d: Data) in SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }
                let content = hex(data) + ":\(channel ?? -1):\(semantic)\(opacity ? ":opacity" : "")" + mips.map { ":" + hex(file.imageData($0)) }.joined()
                if let same = madeTextures[content] {
                    resource = same
                } else {
                    guard var image = FCMeshBuilder.decode(data) else { return nil }
                    let levels = !mips.isEmpty ? [image] + mips.compactMap { FCMeshBuilder.decode(file.imageData($0)) } : []
                    if !mips.isEmpty, levels.count == mips.count + 1,
                       let mipped = opacity ? FCMeshBuilder.mippedOpacity(levels) : FCMeshBuilder.mippedColour(levels) {
                        resource = mipped
                    } else {
                        if opacity, let every = FCMeshBuilder.opacity(image) { image = every }
                        else if let channel, let grey = FCMeshBuilder.channel(image, channel) { image = grey }
                        resource = try TextureResource(image: image, options: .init(semantic: semantic))
                    }
                    madeTextures[content] = resource
                    stats.textures += 1
                }
                cache[key] = resource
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
            } else if m.filter == "linear" {
                // columns of colour each read at their middle, filtered along them only: no mips to average them
                sampler.minFilter = .linear
                sampler.magFilter = .linear
                sampler.mipFilter = .notMipmapped
                sampler.maxAnisotropy = 1
            } else {
                sampler.minFilter = .linear
                sampler.magFilter = .linear
                sampler.mipFilter = .linear
                // (an opacity picture's own levels are chosen by the larger of a pixel's two spans, as the
                // game's `length( fwidth( uv ) )` measures the span its fade goes by: no anisotropy; a colour
                // picture's own levels were made for the road's anisotropy, road-air.mjs ROAD_ANISOTROPY)
                // (a material may set its own: the boats' wakes, seen edge-on far off, keep their trails)
                sampler.maxAnisotropy = m.anisotropy ?? (opacity && !mips.isEmpty ? 1 : options.anisotropy)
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
            if m.alpha == "blend" {
                plain.blending = .transparent(opacity: .init(floatLiteral: alpha))
                // (the game's glows and marks write no depth, so they never hide each other)
                if m.depthWrite == false { plain.writesDepth = false }
            }
            return plain
        }
        pbr.baseColor = .init(tint: tint, texture: try texture(m.baseTex, .color, mips: m.baseMips ?? []))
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
        if let specular = m.specular { pbr.specular = .init(floatLiteral: specular) }
        if m.doubleSided == true || options.doubleSidedEverything { pbr.faceCulling = .none }
        switch m.alpha {
        case "blend":
            // (an opacity picture is made raw with its value in every channel, as the tyre marks' is: never an sRGB colour picture with its alpha)
            if let opacity = try texture(m.opacityTex, .raw, opacity: true, mips: m.opacityMips ?? []) {
                pbr.blending = .transparent(opacity: .init(scale: alpha, texture: opacity))
            } else {
                pbr.blending = .transparent(opacity: .init(floatLiteral: alpha))
            }
            // (the game's depthWrite false: the cab's glass never hides the road's paint behind it)
            if m.depthWrite == false { pbr.writesDepth = false }
        case "mask":
            // A cut-out: below the cutoff is gone, the rest wholly drawn. Its opacity is its own raw
            // picture where it has one (the park's ground: the game's alphaTest on its outline).
            if let opacity = try texture(m.opacityTex, .raw, opacity: true, mips: m.opacityMips ?? []) {
                pbr.blending = .transparent(opacity: .init(scale: 1, texture: opacity))
            } else {
                pbr.blending = .transparent(opacity: .init(floatLiteral: 1))
            }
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

    /// An opacity picture's red as every channel of RGBA bytes, alpha included, rows from the top.
    static func opacityBytes(_ image: CGImage) -> [UInt8]? {
        let w = image.width, h = image.height
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        let drawn: Bool = rgba.withUnsafeMutableBytes { buffer in
            guard let ctx = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard drawn else { return nil }
        for i in 0..<(w * h) { let v = rgba[i * 4]; rgba[i * 4 + 1] = v; rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = v }
        return rgba
    }

    /// An opacity picture's red as every channel of a raw RGBA image, alpha included (the tyre marks'
    /// and the vignette's form of an opacity picture), whatever channel RealityKit reads it from.
    static func opacity(_ image: CGImage) -> CGImage? {
        let w = image.width, h = image.height
        guard let rgba = opacityBytes(image), let provider = CGDataProvider(data: Data(rgba) as CFData) else { return nil }
        return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue), provider: provider, decode: nil,
                       shouldInterpolate: true, intent: .defaultIntent)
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

    /// An opacity texture whose mip levels are the given pictures (level 0 first, each half the one
    /// before), in the raw RGBA form `opacity` makes: a LowLevelTexture filled by one blit, since a
    /// picture made into a texture gets levels RealityKit averages itself. Nil (and the caller makes
    /// the plain texture) where the sizes do not halve, or Metal or RealityKit will not make it.
    static func mippedOpacity(_ levels: [CGImage]) -> TextureResource? {
        guard let first = levels.first, let device = MTLCreateSystemDefaultDevice() else { return nil }
        var staging: [(buffer: MTLBuffer, width: Int, height: Int)] = []
        for (i, image) in levels.enumerated() {
            let w = image.width, h = image.height
            guard w == max(1, first.width >> i), h == max(1, first.height >> i), let rgba = opacityBytes(image),
                  let buffer = rgba.withUnsafeBytes({ device.makeBuffer(bytes: $0.baseAddress!, length: $0.count, options: .storageModeShared) }) else { return nil }
            staging.append((buffer, w, h))
        }
        return mipped(staging, format: .rgba8Unorm, bytesPerTexel: 4, device: device)
    }

    /// A colour texture whose mip levels are the given pictures (sRGB bytes, level 0 first, each half
    /// the one before): the far asphalt's darker levels (road-air.mjs). Held as linear light in 16
    /// bits a channel, so the GPU filters it as it would an sRGB picture and no sRGB texture is
    /// written. Nil (and the caller makes the plain texture) where the sizes do not halve, or Metal or
    /// RealityKit will not make it.
    static func mippedColour(_ levels: [CGImage]) -> TextureResource? {
        guard let first = levels.first, let device = MTLCreateSystemDefaultDevice() else { return nil }
        let linear: [UInt16] = (0..<256).map { v in
            let c = Double(v) / 255
            return UInt16(((c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)) * 65535).rounded())
        }
        var staging: [(buffer: MTLBuffer, width: Int, height: Int)] = []
        for (i, image) in levels.enumerated() {
            let w = image.width, h = image.height
            guard w == max(1, first.width >> i), h == max(1, first.height >> i), let rgba = rgbaBytes(image) else { return nil }
            var wide = [UInt16](repeating: 65535, count: w * h * 4)
            for t in 0..<(w * h) { for c in 0..<3 { wide[t * 4 + c] = linear[Int(rgba[t * 4 + c])] } }
            guard let buffer = wide.withUnsafeBytes({ device.makeBuffer(bytes: $0.baseAddress!, length: $0.count, options: .storageModeShared) }) else { return nil }
            staging.append((buffer, w, h))
        }
        return mipped(staging, format: .rgba16Unorm, bytesPerTexel: 8, device: device)
    }

    /// A picture's RGBA bytes as stored (no colour conversion), rows from the top.
    static func rgbaBytes(_ image: CGImage) -> [UInt8]? {
        let w = image.width, h = image.height
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        let drawn: Bool = rgba.withUnsafeMutableBytes { buffer in
            guard let ctx = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        return drawn ? rgba : nil
    }

    /// A LowLevelTexture with one level a staged buffer, filled by one blit.
    private static func mipped(_ staging: [(buffer: MTLBuffer, width: Int, height: Int)], format: MTLPixelFormat, bytesPerTexel: Int, device: MTLDevice) -> TextureResource? {
        guard let first = staging.first, let queue = device.makeCommandQueue() else { return nil }
        var descriptor = LowLevelTexture.Descriptor()
        descriptor.textureType = .type2D
        descriptor.arrayLength = 1
        descriptor.width = first.width
        descriptor.height = first.height
        descriptor.depth = 1
        descriptor.mipmapLevelCount = staging.count
        descriptor.pixelFormat = format
        descriptor.textureUsage = [.shaderRead]
        guard let texture = try? LowLevelTexture(descriptor: descriptor), let resource = try? TextureResource(from: texture),
              let commands = queue.makeCommandBuffer() else { return nil }
        let target = texture.replace(using: commands)
        guard let blit = commands.makeBlitCommandEncoder() else { return nil }
        for (level, s) in staging.enumerated() {
            blit.copy(from: s.buffer, sourceOffset: 0, sourceBytesPerRow: s.width * bytesPerTexel, sourceBytesPerImage: s.width * s.height * bytesPerTexel,
                      sourceSize: MTLSize(width: s.width, height: s.height, depth: 1),
                      to: target, destinationSlice: 0, destinationLevel: level, destinationOrigin: MTLOrigin(x: 0, y: 0, z: 0))
        }
        blit.endEncoding()
        commands.commit()
        return resource
    }
}

/// Builds what RealityKit draws of the people's figures from the scene's figure file (FigureFile):
/// a mesh a stored frame, made the first time someone shows it and kept, and a material a palette
/// row. The web game draws everyone with one instanced mesh, posed and coloured in its shaders
/// (assets/blender/runtime/humanoid-vat-three.ts); RealityKit on visionOS has neither custom
/// vertex shaders nor a colour an instance, so a person is a model of their own showing the mesh
/// of the frame their clip is at, in the material of their palette row.
@MainActor
public final class FigureBuilder {
    /// How many texels wide and high a colour is in a palette row's picture: a block, so that a
    /// texture the system stores in compressed blocks keeps each colour whole.
    public static let texelsAColour = 8

    public let file: FigureFile
    private let indices: [[UInt32]]
    private let uvs: [[SIMD2<Float>]]
    private let roughness: Float
    private let metallic: Float
    private var meshes: [Int: MeshResource] = [:]
    private var materials: [Int: RealityKit.Material] = [:]
    /// Meshes and materials made so far.
    public private(set) var stats = (meshes: 0, materials: 0, triangles: 0)

    /// `roughness`, `metallic`: the figure's finish as the game makes it (scene.json people.material).
    public init(file: FigureFile, roughness: Double, metallic: Double) {
        self.file = file
        self.roughness = Float(roughness)
        self.metallic = Float(metallic)
        var allIndices: [[UInt32]] = []
        var allUVs: [[SIMD2<Float>]] = []
        for lod in 0..<file.header.lods.count {
            allIndices.append(file.indices(lod: lod))
            allUVs.append(file.textureCoordinates(lod: lod))
        }
        indices = allIndices
        uvs = allUVs
    }

    /// A level's triangles, three corners each, as every frame's mesh has them (empty for a level the file does not have).
    public func corners(lod: Int) -> [UInt32] {
        lod >= 0 && lod < indices.count ? indices[lod] : []
    }

    /// Where each of a level's vertices reads its palette row (empty for a level the file does not have).
    public func coordinates(lod: Int) -> [SIMD2<Float>] {
        lod >= 0 && lod < uvs.count ? uvs[lod] : []
    }

    /// One number for a level of detail, a shape of it and a frame of the file.
    public func key(lod: Int, shape: Int, frame: Int) -> Int {
        (lod * 1024 + shape) * 1024 + frame
    }

    /// The mesh of a frame if it has been made.
    public func mesh(_ key: Int) -> MeshResource? { meshes[key] }

    /// The mesh of a frame, made now if this is its first showing; nil for a frame the file does
    /// not have, or one that could not be made.
    public func makeMesh(lod: Int, shape: Int, frame: Int) -> MeshResource? {
        let k = key(lod: lod, shape: shape, frame: frame)
        if let made = meshes[k] { return made }
        guard lod >= 0, lod < file.header.lods.count, shape >= 0, shape < file.header.lods[lod].shapes.count,
              frame >= 0, frame < file.header.frames else { return nil }
        var d = MeshDescriptor(name: "figure-\(lod)-\(shape)-\(frame)")
        d.positions = MeshBuffers.Positions(file.positions(lod: lod, shape: shape, frame: frame))
        d.normals = MeshBuffers.Normals(file.normals(lod: lod, shape: shape, frame: frame))
        d.textureCoordinates = MeshBuffers.TextureCoordinates(uvs[lod])
        d.primitives = .triangles(indices[lod])
        guard let mesh = try? MeshResource.generate(from: [d]) else { return nil }
        meshes[k] = mesh
        stats.meshes += 1
        stats.triangles += indices[lod].count / 3
        return mesh
    }

    /// A palette row as a picture: its colours side by side, each a block of texelsAColour texels
    /// ("#rrggbb", sRGB; a colour that does not read is mid grey).
    public static func paletteImage(_ colours: [String]) -> CGImage? {
        guard !colours.isEmpty else { return nil }
        let block = texelsAColour
        let wide = colours.count * block
        var line: [UInt8] = []
        line.reserveCapacity(wide * 4)
        for colour in colours {
            let digits = colour.hasPrefix("#") ? String(colour.dropFirst()) : colour
            let value = digits.count == 6 ? (UInt32(digits, radix: 16) ?? 0x808080) : 0x808080
            let texel: [UInt8] = [UInt8((value >> 16) & 255), UInt8((value >> 8) & 255), UInt8(value & 255), 255]
            for _ in 0..<block { line.append(contentsOf: texel) }
        }
        var bytes: [UInt8] = []
        bytes.reserveCapacity(line.count * block)
        for _ in 0..<block { bytes.append(contentsOf: line) }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
        return CGImage(width: wide, height: block, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: wide * 4,
                       space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: provider, decode: nil,
                       shouldInterpolate: false, intent: .defaultIntent)
    }

    /// The material of a palette row (`row`: its place in PeopleInfo.palette), made the first time
    /// someone wears it: the row's colours as a picture read unblended, a colour a slot (the game's
    /// shader reads its palette texture by the vertex's slot, unfiltered), in the figure's finish.
    public func material(row: Int, colours: [String]) -> RealityKit.Material? {
        if let made = materials[row] { return made }
        guard let image = FigureBuilder.paletteImage(colours),
              let resource = try? TextureResource(image: image, options: .init(semantic: .color)) else { return nil }
        var texture = PhysicallyBasedMaterial.Texture(resource)
        let sampler = MTLSamplerDescriptor()
        sampler.sAddressMode = .clampToEdge
        sampler.tAddressMode = .clampToEdge
        sampler.minFilter = .nearest
        sampler.magFilter = .nearest
        sampler.mipFilter = .notMipmapped
        sampler.maxAnisotropy = 1
        texture.sampler = MaterialParameters.Texture.Sampler(sampler)
        var pbr = PhysicallyBasedMaterial()
        pbr.baseColor = .init(tint: PlatformColor.white, texture: texture)
        pbr.roughness = .init(floatLiteral: roughness)
        pbr.metallic = .init(floatLiteral: metallic)
        materials[row] = pbr
        stats.materials += 1
        return pbr
    }
}
#endif
