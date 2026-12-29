import Foundation
import RealityKit
import Metal
import FogCityDriveKit

/// The taxi in the paint the garage gives it, as the web game's progress/apply-loadout.js paints
/// its cab: the paint's picture (shared with the trim, which keeps its own) taken through the game's
/// livery mask into a copy for the paint alone (GaragePaint: the yellow takes the new colour at its
/// own shade, the black letters, white checks and greys stay), a two-tone's top above the belt
/// (the paint's triangles cut at half its height, GaragePaint.cut), and the clearcoat where the game
/// sets it (the stock taxi's gold finish and a pearl: 1). The stock yellow keeps the picture as it is.
/// Not carried: the gold's copper-to-rose flip at grazing angles and the pearl's iridescence (shader
/// work RealityKit's materials have no place for), and the 24 mm blend about the belt (a sharp cut).
@MainActor
final class CabPaint {
    private let file: FCMeshFile
    private let paint: Int
    private let belt: Float
    /// The cab's nodes with paint in them, and each one's mesh and materials as the scene built them.
    private struct Painted {
        var name: String
        var node: FCMeshFile.Node
        var mesh: MeshResource
        var materials: [RealityKit.Material]
    }
    private var nodes: [Painted] = []
    private var pictures: [String: TextureResource] = [:]
    private var cuts: [String: GaragePaint.Cut] = [:]
    private var work: Task<Void, Never>?
    /// The paint on the cab now (its id), or nil before the first; the paint asked for last.
    private(set) var shown: String?
    private var wanted: String?

    /// `file`: the cab's scene file; `cab`: the entity built from it, before any paint.
    init?(file: FCMeshFile, cab: Entity, belt share: Double = 0.5) {
        guard let paint = file.header.materials.firstIndex(where: { $0.name == "paint" }) else { return nil }
        self.file = file
        self.paint = paint
        var lows: [Float] = []
        var highs: [Float] = []
        for node in file.header.nodes {
            var painted = false
            for part in node.parts where part.material == paint {
                painted = true
                if part.min.count > 1 { lows.append(part.min[1]) }
                if part.max.count > 1 { highs.append(part.max[1]) }
            }
            guard painted, let entity = cab.findEntity(named: node.name), let model = entity.components[ModelComponent.self] else { continue }
            nodes.append(Painted(name: node.name, node: node, mesh: model.mesh, materials: model.materials))
        }
        belt = GaragePaint.belt(lows: lows, highs: highs, at: share)
        if nodes.isEmpty { return nil }
    }

    /// Paint the cab (and the garage's turntable copy) as `look` says; the pictures are painted off
    /// the display's thread, once a colour.
    func apply(_ look: GarageLoadout.Paint, to roots: [Entity], force: Bool = false) {
        guard force || wanted != look.id else { return }
        wanted = look.id
        work?.cancel()
        work = Task { @MainActor [weak self] in
            guard let self else { return }
            var body: TextureResource?
            var top: TextureResource?
            if look.on {
                body = await self.picture(look.colour, stock: look.stock)
                if look.twoTone { top = await self.picture(look.top, stock: look.stock) }
            }
            guard !Task.isCancelled else { return }
            for root in roots { self.paint(root, look: look, body: body, top: top) }
            self.shown = look.id
        }
    }

    private func picture(_ colour: String, stock: String) async -> TextureResource? {
        if let known = pictures[colour] { return known }
        guard let index = file.header.materials[paint].baseTex else { return nil }
        let data = file.imageData(index)
        let image = await Task.detached(priority: .userInitiated) { GaragePaint.paintedPicture(data, target: colour, stock: stock) }.value
        guard let image else { return nil }
        // (in an async function the SDK's TextureResource(image:options:) is its async form)
        guard let resource = try? await TextureResource(image: image, options: .init(semantic: .color)) else { return nil }
        pictures[colour] = resource
        return resource
    }

    /// The paint's material over `texture` (its sampler kept), with the game's clearcoat where it sets one.
    private func painted(_ from: RealityKit.Material, texture: TextureResource?, look: GarageLoadout.Paint) -> RealityKit.Material {
        guard var pbr = from as? PhysicallyBasedMaterial else { return from }
        if let texture {
            var t = PhysicallyBasedMaterial.Texture(texture)
            if let old = pbr.baseColor.texture { t.sampler = old.sampler }
            pbr.baseColor = .init(tint: pbr.baseColor.tint, texture: t)
        }
        if let coat = look.clearcoat { pbr.clearcoat = .init(floatLiteral: Float(coat)) }
        return pbr
    }

    private func cut(_ node: Painted, part i: Int) -> GaragePaint.Cut {
        let key = "\(node.name)#\(i)"
        if let known = cuts[key] { return known }
        let part = node.node.parts[i]
        let made = GaragePaint.cut(positions: file.positions(part), normals: file.normals(part), uvs: file.uvs(part), indices: file.indices(part), belt: belt)
        cuts[key] = made
        return made
    }

    private func descriptor(_ name: String, positions: [SIMD3<Float>], normals: [SIMD3<Float>], uvs: [SIMD2<Float>]?, indices: [UInt32], material: Int) -> MeshDescriptor {
        var d = MeshDescriptor(name: name)
        d.positions = MeshBuffers.Positions(positions)
        d.normals = MeshBuffers.Normals(normals)
        if let uvs { d.textureCoordinates = MeshBuffers.TextureCoordinates(uvs) }
        d.primitives = .triangles(indices)
        d.materials = .allFaces(UInt32(material))
        return d
    }

    private func paint(_ root: Entity, look: GarageLoadout.Paint, body: TextureResource?, top: TextureResource?) {
        for node in nodes {
            guard let entity = root.findEntity(named: node.name), var model = entity.components[ModelComponent.self] else { continue }
            let parts = node.node.parts
            if look.on, look.twoTone, let body, let top {
                // (the paint's triangles cut at the belt: below in the body's colour, above in the top's)
                var descriptors: [MeshDescriptor] = []
                var materials: [RealityKit.Material] = []
                for i in 0..<parts.count where i < node.materials.count {
                    let part = parts[i]
                    if part.material == paint {
                        let c = cut(node, part: i)
                        if !c.below.isEmpty {
                            descriptors.append(descriptor("\(node.name)-\(i)-body", positions: c.positions, normals: c.normals, uvs: c.uvs, indices: c.below, material: materials.count))
                            materials.append(painted(node.materials[i], texture: body, look: look))
                        }
                        if !c.above.isEmpty {
                            descriptors.append(descriptor("\(node.name)-\(i)-top", positions: c.positions, normals: c.normals, uvs: c.uvs, indices: c.above, material: materials.count))
                            materials.append(painted(node.materials[i], texture: top, look: look))
                        }
                    } else {
                        descriptors.append(descriptor("\(node.name)-\(i)", positions: file.positions(part), normals: file.normals(part), uvs: file.uvs(part), indices: file.indices(part), material: materials.count))
                        materials.append(node.materials[i])
                    }
                }
                guard let mesh = try? MeshResource.generate(from: descriptors) else { continue }
                model.mesh = mesh
                model.materials = materials
            } else {
                var materials = node.materials
                for i in 0..<parts.count where i < materials.count && parts[i].material == paint {
                    materials[i] = painted(node.materials[i], texture: look.on ? body : nil, look: look)
                }
                model.mesh = node.mesh
                model.materials = materials
            }
            entity.components.set(model)
        }
    }
}
