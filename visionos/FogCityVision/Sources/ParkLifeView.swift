import CoreGraphics
import Foundation
import Metal
import RealityKit
import simd
import UIKit
import FogCityDriveKit

/// The groups of people doing things together on Marina Green and in Golden Gate Park, as the web
/// game's park life draws them (waterfront/park-life/index.js: picnics, frisbee, tai chi, a band at
/// the bandshell, skaters on the car-free road; people, dogs and ducks drawn part by part from a few
/// shared shapes, figures.js). Which groups are live, what each member does, how they turn to a
/// passing car and where every part is are the drive core's (the game's own modules, run by
/// visionos/core/park-life.mjs); the shapes are the game's own (the scene's park-figures.fcm). This
/// only draws.
///
/// The game draws each shape once for the whole park, an instance a part, its shader moving the
/// shape's corners by the instance's matrix and colouring them by the instance's colour times the
/// shape's vertex colours. RealityKit on visionOS has neither instanced drawing nor vertex colours,
/// so each live group is one low-level mesh (every part of every member a copy of its shape's
/// corners: ParkGroupMesh) whose corners are moved after each tick as the game's shader moves them,
/// with a palette picture of the group's colours each corner's uv picks from, in two finishes (the
/// figures', the hair's). A group stands on a grounding shadow, as the game puts a contact shadow
/// under each figure.
@MainActor
final class ParkLifeView {
    /// Groups made a drawn frame at most (a group's mesh and picture: a few thousand corners to
    /// some tens of thousands for the bandshell's crowd). A group not made yet is not drawn.
    static let groupsAFrame = 2
    /// Room left round a group's figures before its mesh's bounds are made again.
    static let boundsRoom: Float = 6

    /// Every group drawn is under this.
    let root = Entity()
    private let shapes: ParkFigureShapes
    private let finishes: (figure: Float, hair: Float)
    private let light: (Entity) -> Void
    private struct Drawn {
        let mesh: ParkGroupMesh
        let low: LowLevelMesh
        let entity: ModelEntity
        var bounds: BoundingBox?
    }
    private var drawn: [Int: Drawn] = [:]
    private var lastRead = -1

    /// How many groups are drawn now, and their parts.
    private(set) var groups = 0
    private(set) var parts = 0

    /// `scene`: the scene's park figures. `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.ParkLife, dir: URL, light: @escaping (Entity) -> Void) throws {
        let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file))
        shapes = try ParkFigureShapes(file: file, scene: scene)
        let materials = file.header.materials
        finishes = (materials.first?.roughness ?? 0.82, materials.count > 1 ? (materials[1].roughness ?? 0.6) : 0.6)
        self.light = light
        root.name = "park life"
    }

    /// Draws the drive's groups as the last tick posed them (`read` moves on with each reading).
    func update(_ info: ParkLifeInfo?, poses: [Double], read: Int) {
        guard let info, !info.groups.isEmpty else {
            if !drawn.isEmpty { for (_, d) in drawn { d.entity.removeFromParent() } ; drawn = [:] }
            groups = 0
            parts = 0
            lastRead = read
            return
        }
        let fresh = read != lastRead
        lastRead = read
        let live = Set(info.groups.map(\.id))
        for (id, d) in drawn where !live.contains(id) {
            d.entity.removeFromParent()
            drawn[id] = nil
        }
        let offsets = ParkGroupMesh.offsets(info)
        var made = 0, shown = 0, partsShown = 0
        poses.withUnsafeBufferPointer { buffer in
            for group in info.groups {
                var current = drawn[group.id]
                if let d = current, !d.mesh.fits(group) {
                    d.entity.removeFromParent()
                    drawn[group.id] = nil
                    current = nil
                }
                let new = current == nil
                if new {
                    guard made < Self.groupsAFrame, let d = make(group) else { continue }
                    made += 1
                    current = d
                }
                guard var d = current, let from = offsets[group.id] else { continue }
                if fresh || new { pose(&d, buffer, from: from, part: info.part) }
                drawn[group.id] = d
                shown += 1
                partsShown += d.mesh.parts.count
            }
        }
        groups = shown
        parts = partsShown
    }

    /// Moves a group's corners to the poses, and grows its bounds when they leave them.
    private func pose(_ d: inout Drawn, _ poses: UnsafeBufferPointer<Double>, from: Int, part: Int) {
        var bounds: ParkGroupMesh.Bounds?
        let mesh = d.mesh, shapes = self.shapes
        d.low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let out = raw.bindMemory(to: ParkVertex.self)
            bounds = mesh.pose(poses, from: from, partSize: part, shapes: shapes, into: out)
        }
        guard let bounds else { return }
        if let box = d.bounds, simd_reduce_min(bounds.low - box.min) >= 0, simd_reduce_min(box.max - bounds.high) >= 0 { return }
        let room = SIMD3<Float>(repeating: Self.boundsRoom)
        let box = BoundingBox(min: bounds.low - room, max: bounds.high + room)
        d.bounds = box
        d.low.parts.replaceAll(Self.parts(mesh, bounds: box))
    }

    /// The group's two lists of triangles as the mesh's parts: the figure finish's, then the hair's.
    private static func parts(_ mesh: ParkGroupMesh, bounds: BoundingBox) -> [LowLevelMesh.Part] {
        var out: [LowLevelMesh.Part] = [], at = 0
        for (k, list) in mesh.indices.enumerated() {
            if !list.isEmpty {
                out.append(LowLevelMesh.Part(indexOffset: at * MemoryLayout<UInt32>.stride, indexCount: list.count, topology: .triangle,
                                             materialIndex: k, bounds: bounds))
            }
            at += list.count
        }
        return out
    }

    /// A live group's mesh, picture and model, made now (nil if it could not be made).
    private func make(_ group: ParkLifeInfo.Group) -> Drawn? {
        let mesh = ParkGroupMesh(group: group, shapes: shapes)
        guard mesh.vertexCount > 0 else { return nil }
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
        let indices = mesh.indices.joined()
        descriptor.vertexCapacity = mesh.vertexCount
        descriptor.indexCapacity = max(indices.count, 3)
        descriptor.indexType = .uint32
        guard let low = try? LowLevelMesh(descriptor: descriptor) else { return nil }
        low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            // (nothing drawn until the first pose: every corner at the origin)
            raw.initializeMemory(as: UInt8.self, repeating: 0)
        }
        low.withUnsafeMutableBytes(bufferIndex: 1) { raw in
            mesh.uvs.withUnsafeBytes { raw.copyMemory(from: $0) }
        }
        low.withUnsafeMutableIndices { raw in
            Array(indices).withUnsafeBytes { raw.copyMemory(from: $0) }
        }
        let start = BoundingBox(min: SIMD3(repeating: -Self.boundsRoom), max: SIMD3(repeating: Self.boundsRoom))
        low.parts.replaceAll(Self.parts(mesh, bounds: start))
        guard let resource = try? MeshResource(from: low), let looks = materials(mesh) else { return nil }
        let entity = ModelEntity(mesh: resource, materials: looks)
        entity.name = "park group \(group.id) \(group.activity)"
        entity.position = SIMD3(Float(mesh.origin.x), Float(mesh.origin.y), Float(mesh.origin.z))
        entity.components.set(GroundingShadowComponent(castsShadow: true))
        light(entity)
        root.addChild(entity)
        return Drawn(mesh: mesh, low: low, entity: entity, bounds: nil)
    }

    /// The group's palette picture in its two finishes: read unfiltered (a texel a colour), sRGB
    /// with its fourth byte skipped (no opacity: the figures are solid).
    private func materials(_ mesh: ParkGroupMesh) -> [RealityKit.Material]? {
        var bytes = [UInt8](repeating: 0, count: mesh.side * mesh.side * 4)
        for (i, texel) in mesh.palette.enumerated() {
            bytes[i * 4] = texel.x
            bytes[i * 4 + 1] = texel.y
            bytes[i * 4 + 2] = texel.z
            bytes[i * 4 + 3] = 255
        }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: mesh.side, height: mesh.side, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: mesh.side * 4,
                                  space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: provider, decode: nil,
                                  shouldInterpolate: false, intent: .defaultIntent),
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
        return [finishes.figure, finishes.hair].map { roughness -> RealityKit.Material in
            var pbr = PhysicallyBasedMaterial()
            pbr.baseColor = .init(tint: UIColor.white, texture: texture)
            pbr.roughness = .init(floatLiteral: roughness)
            pbr.metallic = .init(floatLiteral: 0)
            return pbr
        }
    }
}
