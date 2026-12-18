import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The vertex layout both tree meshes use: the near trees' (NearTreeMesh.Vertex) and the trees
/// nodes' (the same four attributes).
private func treeMeshDescriptor(vertices: Int, indices: Int) -> LowLevelMesh.Descriptor {
    typealias Vertex = NearTreeMesh.Vertex
    var descriptor = LowLevelMesh.Descriptor()
    descriptor.vertexAttributes = [
        LowLevelMesh.Attribute(semantic: .position, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.position) ?? 0),
        LowLevelMesh.Attribute(semantic: .normal, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.normal) ?? 16),
        LowLevelMesh.Attribute(semantic: .tangent, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.tangent) ?? 32),
        LowLevelMesh.Attribute(semantic: .uv0, format: .float2, offset: MemoryLayout<Vertex>.offset(of: \.uv) ?? 48),
    ]
    descriptor.vertexLayouts = [LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<Vertex>.stride)]
    descriptor.vertexCapacity = max(vertices, 1)
    descriptor.indexCapacity = max(indices, 3)
    descriptor.indexType = .uint32
    return descriptor
}

/// The scenery's street trees nodes ("scenery:<i>_<j>:trees", a chunk's trees the cab can come
/// near, held tree by tree), each drawn in a low-level mesh: a tree's far cards leave the node (it
/// is drawn near now, or it was knocked over) by turning its triangles into triangles of no size
/// in place, and come back the same way, without the node's mesh being made again.
@MainActor
final class TreesNodes {
    typealias Vertex = NearTreeMesh.Vertex
    private let file: FCMeshFile
    private let materials: [RealityKit.Material]
    /// The trees nodes, by their place in the file.
    let nodes: Set<Int>
    /// Each made node's mesh, and where each of its parts' indices begin in it (and its first vertex).
    private var made: [Int: (mesh: LowLevelMesh, parts: [(first: Int, base: UInt32)])] = [:]

    init(file: FCMeshFile, materials: [RealityKit.Material]) {
        self.file = file
        self.materials = materials
        nodes = Set(file.header.nodes.indices.filter { TreeRows.isTrees(file.header.nodes[$0].name) })
    }

    /// Makes node `index`'s model on `entity`, without the stretches `without` names (DeferredParts.custom);
    /// nil when it is not a trees node.
    func make(_ index: Int, entity: Entity, without: [Int: [[Int]]]) throws -> Int? {
        guard nodes.contains(index) else { return nil }
        let node = file.header.nodes[index]
        var vertices: [Vertex] = [], indices: [UInt32] = []
        var parts: [(first: Int, base: UInt32)] = [], drawn: [LowLevelMesh.Part] = []
        for (k, part) in node.parts.enumerated() {
            let base = UInt32(vertices.count)
            let p = file.positions(part), n = file.normals(part)
            let uv = file.uvs(part) ?? [], t = file.tangents(part) ?? []
            var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
            for v in p.indices {
                vertices.append(Vertex(position: p[v], normal: v < n.count ? n[v] : SIMD3(0, 1, 0), tangent: v < t.count ? t[v] : SIMD3(1, 0, 0),
                                       uv: v < uv.count ? uv[v] : .zero))
                low = simd_min(low, p[v])
                high = simd_max(high, p[v])
            }
            let first = indices.count
            indices.append(contentsOf: TreeRows.indices(file.indices(part), without: without[k] ?? []).map { $0 + base })
            parts.append((first, base))
            drawn.append(LowLevelMesh.Part(indexOffset: first * MemoryLayout<UInt32>.stride, indexCount: indices.count - first, topology: .triangle,
                                           materialIndex: k, bounds: BoundingBox(min: low, max: high)))
        }
        let mesh = try LowLevelMesh(descriptor: treeMeshDescriptor(vertices: vertices.count, indices: indices.count))
        mesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            vertices.withUnsafeBytes { source in raw.copyMemory(from: source) }
        }
        mesh.withUnsafeMutableIndices { raw in
            indices.withUnsafeBytes { source in raw.copyMemory(from: source) }
        }
        mesh.parts.replaceAll(drawn)
        let looks = node.parts.map { part -> RealityKit.Material in part.material < materials.count ? materials[part.material] : SimpleMaterial() }
        entity.components.set(ModelComponent(mesh: try MeshResource(from: mesh), materials: looks))
        made[index] = (mesh, parts)
        return indices.count / 3
    }

    /// Whether node `index` has its mesh now.
    func isMade(_ index: Int) -> Bool { made[index] != nil }

    /// Node `index`'s triangles again, those `without` names left out (the rest stand again).
    func refresh(_ index: Int, without: [Int: [[Int]]]) {
        guard let entry = made[index] else { return }
        let node = file.header.nodes[index], parts = entry.parts
        entry.mesh.withUnsafeMutableIndices { raw in
            let out = raw.bindMemory(to: UInt32.self)
            for (k, part) in node.parts.enumerated() where k < parts.count {
                let source = TreeRows.indices(file.indices(part), without: without[k] ?? [])
                let first = parts[k].first, base = parts[k].base
                for i in source.indices where first + i < out.count { out[first + i] = source[i] + base }
            }
        }
    }

    /// Node `index`'s mesh is gone (its chunk was dropped).
    func forget(_ index: Int) { made[index] = nil }

    var madeNodes: [Int] { made.keys.sorted() }
}

/// The street trees near the eye as the game's foliage layer draws them (src/render/foliage.ts:
/// the near model within 110 m, the full model for the 16 nearest within 40 m, picked again each
/// time the eye has gone 12 m; NearTreePicker), all of them one low-level mesh made again at each
/// pick from the variants' models (near-trees.fcm) placed where each tree stands, a part for each
/// colour of a look (NearTreeMesh). The trees drawn here leave their far cards out of the scenery's
/// trees nodes (TreesNodes); one knocked over falls in the model it was drawn in, as the game draws a
/// knocked tree at its level (FoliageLayer.setOverride).
@MainActor
final class NearTreesView {
    let root = Entity()
    let record: NearTreesRecord
    private let file: FCMeshFile
    private let materials: [RealityKit.Material]
    private let heroes: Bool
    private var picker: NearTreePicker
    private var place: [String: Int] = [:]
    private var shapes: [String: NearTreeShape] = [:]
    private var mesh: LowLevelMesh?
    private var model: ModelEntity?
    private var capacity = (vertices: 0, indices: 0)
    /// The trees drawn here now, by id: their far cards stay out of their trees nodes.
    private(set) var drawn: Set<String> = []
    /// The trees knocked over: drawn by their fall, not here.
    private var knocked: Set<String> = []
    private(set) var stats = (picks: 0, trees: 0, hero: 0, triangles: 0, most: 0)
    /// Called with each entity as its model is made (the app lights it from the sky).
    var onBuild: ((Entity) -> Void)?

    /// `heroes`: false draws the nearest trees at the near level too (-heroTrees NO).
    init(record: NearTreesRecord, file: FCMeshFile, builder: FCMeshBuilder, heroes: Bool) throws {
        self.record = record
        self.file = file
        self.heroes = heroes
        materials = try builder.materials(for: file)
        picker = NearTreePicker(record: record)
        for (i, tree) in record.trees.enumerated() { place[tree.id] = i }
        root.name = "near-trees"
        root.isEnabled = false
    }

    /// The model a variant's tree is drawn in at a level, read once.
    private func levelShape(_ variant: String, hero: Bool) -> NearTreeShape? {
        let key = "\(variant)|\(hero)"
        if let made = shapes[key] { return made }
        guard let level = record.level(variant, hero: hero), let made = NearTreeShape(file: file, level: level) else { return nil }
        shapes[key] = made
        return made
    }

    /// The level a tree is drawn in now (its close-up model only with `heroes` on), nil when it is far or has no model.
    private func shapeNow(_ i: Int) -> NearTreeShape? {
        guard let level = picker.picks[i] else { return nil }
        let tree = record.trees[i]
        return levelShape(tree.variant, hero: heroes && level == .hero) ?? levelShape(tree.variant, hero: false)
    }

    /// From the eye at (x, z) in the game's frame: picks again when it is time, and draws the trees
    /// it picked. Returns the trees whose far cards come back or go (those drawn here before or
    /// now but not both), or nil when it did not pick again.
    func update(x: Double, z: Double) -> Set<String>? {
        guard picker.update(x: x, z: z) else { return nil }
        stats.picks += 1
        return redraw()
    }

    /// Draws the picked trees again (the knocked ones left to their falls); returns the trees that came or went.
    private func redraw() -> Set<String> {
        var list: [(tree: NearTreesRecord.Tree, shape: NearTreeShape)] = []
        var now: Set<String> = []
        var hero = 0
        for i in picker.picks.keys.sorted() {
            let tree = record.trees[i]
            guard !knocked.contains(tree.id), let shape = shapeNow(i) else { continue }
            list.append((tree, shape))
            now.insert(tree.id)
            if heroes, picker.picks[i] == .hero, record.level(tree.variant, hero: true) != nil { hero += 1 }
        }
        let changed = now.symmetricDifference(drawn)
        drawn = now
        let assembled = NearTreeMesh(list, looks: record.looks)
        stats.trees = list.count
        stats.hero = hero
        stats.triangles = assembled.indices.count / 3
        stats.most = max(stats.most, stats.triangles)
        upload(assembled)
        return changed
    }

    private func upload(_ assembled: NearTreeMesh) {
        guard !assembled.indices.isEmpty else {
            mesh?.parts.replaceAll([])
            root.isEnabled = false
            return
        }
        do {
            if mesh == nil || assembled.vertices.count > capacity.vertices || assembled.indices.count > capacity.indices {
                // (room for the most the drive's ways have near at once, and a quarter more)
                let vertices = max(assembled.vertices.count, record.most.vertices) * 5 / 4
                let indices = max(assembled.indices.count, record.most.triangles * 3) * 5 / 4
                let made = try LowLevelMesh(descriptor: treeMeshDescriptor(vertices: vertices, indices: indices))
                let entity = ModelEntity(mesh: try MeshResource(from: made), materials: materials)
                entity.name = "near-trees-mesh"
                model?.removeFromParent()
                root.addChild(entity)
                onBuild?(entity)
                model = entity
                mesh = made
                capacity = (vertices, indices)
            }
            guard let mesh else { return }
            mesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
                assembled.vertices.withUnsafeBytes { source in raw.copyMemory(from: source) }
            }
            mesh.withUnsafeMutableIndices { raw in
                assembled.indices.withUnsafeBytes { source in raw.copyMemory(from: source) }
            }
            mesh.parts.replaceAll(assembled.parts.map { part in
                LowLevelMesh.Part(indexOffset: part.first * MemoryLayout<UInt32>.stride, indexCount: part.count, topology: .triangle,
                                  materialIndex: part.material, bounds: BoundingBox(min: part.min, max: part.max))
            })
            root.isEnabled = true
        } catch {
            say("could not draw the near trees: \(error)")
        }
    }

    /// The tree `id` as a model of its own, about `foot` (where its trees node holds it), in the
    /// model it is drawn in now (the near one when it is far): what falls when it is knocked over.
    /// Nil when it is not one of the record's trees or its variant has no model.
    func model(of id: String, foot: SIMD3<Float>) -> Entity? {
        guard let i = place[id] else { return nil }
        let tree = record.trees[i]
        guard let drawnAs = shapeNow(i) ?? levelShape(tree.variant, hero: false) else { return nil }
        let assembled = NearTreeMesh([(tree: tree, shape: drawnAs)], looks: record.looks, origin: foot)
        guard !assembled.indices.isEmpty else { return nil }
        do {
            let made = try LowLevelMesh(descriptor: treeMeshDescriptor(vertices: assembled.vertices.count, indices: assembled.indices.count))
            made.withUnsafeMutableBytes(bufferIndex: 0) { raw in
                assembled.vertices.withUnsafeBytes { source in raw.copyMemory(from: source) }
            }
            made.withUnsafeMutableIndices { raw in
                assembled.indices.withUnsafeBytes { source in raw.copyMemory(from: source) }
            }
            made.parts.replaceAll(assembled.parts.map { part in
                LowLevelMesh.Part(indexOffset: part.first * MemoryLayout<UInt32>.stride, indexCount: part.count, topology: .triangle,
                                  materialIndex: part.material, bounds: BoundingBox(min: part.min, max: part.max))
            })
            let entity = ModelEntity(mesh: try MeshResource(from: made), materials: materials)
            entity.name = "prop:\(id)"
            onBuild?(entity)
            return entity
        } catch {
            say("could not make \(id)'s near model: \(error)")
            return nil
        }
    }

    /// Tree `id` was knocked over: it is drawn by its fall from now on. Returns the trees that came or went.
    func knock(_ id: String) -> Set<String> {
        guard place[id] != nil, knocked.insert(id).inserted else { return [] }
        return drawn.contains(id) ? redraw() : []
    }

    /// A new drive: every tree stands again, and the trees are picked afresh at the next update.
    func standAll() {
        knocked.removeAll()
        picker.dirty = true
    }

    var summary: String {
        "\(record.trees.count) street trees beside the ways, \(record.looks.reduce(0) { $0 + $1.materials.count }) colours; the most near at once along the ways \(record.most.trees) (\(record.most.hero) close up, \(record.most.triangles) triangles at \(record.most.at ?? "?"))"
    }
}
