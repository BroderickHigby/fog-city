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
    let file: FCMeshFile
    /// near-trees.fcm's materials (the groves' near trees wear them too: GroveTreesView).
    let materials: [RealityKit.Material]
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

/// Golden Gate Park's trees near the eye as the game's groves draw them (waterfront/golden-gate-park/
/// groves.js: the full model within 34 m, the light model within 150 m, each with its turned, darker
/// fill within 90 m; GrovePicker), all in one low-level mesh written tree by tree: a tree that changes
/// level has its corners and triangles written alone, in runs of the mesh's buffers (GroveMeshLayout),
/// so a bucket costs the few trees that changed, not the hundreds in reach (up to 330 at once in the
/// park's woods). The trees drawn here leave their far cards out of the scenery's trees nodes, as the
/// street trees near the eye do (NearTreesView).
@MainActor
final class GroveTreesView {
    typealias Vertex = NearTreeMesh.Vertex
    let root = Entity()
    let record: NearTreesRecord
    let groves: NearTreesRecord.Groves
    private let file: FCMeshFile
    private let materials: [RealityKit.Material]
    private var picker: GrovePicker
    /// The full model close up (-heroTrees NO: the light one there too).
    private let heroes: Bool
    private var layout = GroveMeshLayout(vertices: 0, triangles: [])
    private var mesh: LowLevelMesh?
    private var model: ModelEntity?
    private var shapes: [String: NearTreeShape?] = [:]
    /// The trees drawn here now, by id: their far cards stay out of their trees nodes.
    private(set) var drawn: Set<String> = []
    /// The trees whose pick changed and that are not written yet: written a frame's share at a time
    /// (`budget` triangles), each keeping its far cards or the level it had until it is.
    private var pending: Set<Int> = []
    private let budget = 120_000
    /// Buckets, trees written since the start, and the mesh made again for want of room.
    private(set) var stats = (buckets: 0, written: 0, made: 0, trees: 0, triangles: 0, most: 0)
    /// Called with the mesh's entity as it is made (the app lights it from the sky).
    var onBuild: ((Entity) -> Void)?
    /// The room the mesh is made with: the most the drive's ways have near at once (the record's
    /// `capacity`), or what is near now, whichever is more, and half as much again.
    private let room = 1.5

    init(record: NearTreesRecord, groves: NearTreesRecord.Groves, file: FCMeshFile, materials: [RealityKit.Material], heroes: Bool = true) {
        self.record = record
        self.groves = groves
        self.file = file
        self.materials = materials
        self.heroes = heroes
        picker = GrovePicker(groves: groves, variants: record.variants)
        root.name = "grove-trees"
        root.isEnabled = false
    }

    /// A variant's level ("near", "hero" or "fill"), read once.
    private func shape(_ variant: String, _ name: String) -> NearTreeShape? {
        let key = "\(variant)|\(name)"
        if let made = shapes[key] { return made }
        let v = record.variants[variant]
        let level = name == "hero" ? v?.hero : name == "fill" ? v?.fill : v?.near
        let made = level.flatMap { NearTreeShape(file: file, level: $0) }
        shapes[key] = made
        return made
    }

    /// Tree `i`'s own mesh at its pick: its level, and its fill when it has one now.
    private func treeMesh(_ i: Int, _ pick: GrovePicker.Pick) -> NearTreeMesh? {
        let tree = groves.trees[i]
        guard let level = shape(tree.variant, pick.hero && heroes ? "hero" : "near") ?? shape(tree.variant, "near") else { return nil }
        var list = [(tree: tree, shape: level)]
        if pick.fill, let fill = shape(tree.variant, "fill") { list.append((tree: groves.fill(tree), shape: fill)) }
        let made = NearTreeMesh(list, looks: record.looks)
        return made.indices.isEmpty ? nil : made
    }

    /// From the eye at `eye` in the game's frame, `seconds` into the drive: buckets again when it is
    /// time, and writes this frame's share of the trees whose level changed. Returns the trees whose
    /// far cards come back or go, or nil when nothing was written.
    func update(eye: SIMD3<Double>, seconds: Double) -> Set<String>? {
        if let changed = picker.update(eye: eye, seconds: seconds) {
            stats.buckets += 1
            pending.formUnion(changed)
        }
        guard !pending.isEmpty else { return nil }
        if mesh == nil {
            pending.removeAll()
            makeAll()
        } else {
            var blanks: [Range<Int>] = []
            var writes: [(mesh: NearTreeMesh, block: GroveMeshLayout.Block)] = []
            var full = false, spent = 0
            for i in pending.sorted() where spent < budget {
                pending.remove(i)
                if let old = layout.remove(i) { blanks.append(contentsOf: old.runs.map(\.indices)) }
                guard let pick = picker.picks[i], let made = treeMesh(i, pick) else { continue }
                guard let block = layout.place(i, mesh: made) else { full = true; break }
                writes.append((mesh: made, block: block))
                spent += made.indices.count / 3
            }
            if full {
                pending.removeAll()
                makeAll()
            } else {
                write(blanks: blanks, writes: writes)
            }
        }
        var now: Set<String> = []
        for i in layout.blocks.keys { now.insert(groves.trees[i].id) }
        let comeOrGo = now.symmetricDifference(drawn)
        drawn = now
        stats.trees = now.count
        stats.triangles = layout.inUse.indices / 3
        stats.most = max(stats.most, stats.triangles)
        return comeOrGo
    }

    /// Makes the mesh again with room for every tree near now, and writes them all.
    private func makeAll() {
        var made: [(Int, NearTreeMesh)] = []
        var vertices = 0
        var triangles = groves.capacity.triangles
        let count = (record.looks.flatMap(\.materials).max() ?? -1) + 1
        if triangles.count < count { triangles += Array(repeating: 0, count: count - triangles.count) }
        var need = Array(repeating: 0, count: triangles.count)
        for i in picker.picks.keys.sorted() {
            guard let pick = picker.picks[i], let m = treeMesh(i, pick) else { continue }
            made.append((i, m))
            vertices += m.vertices.count
            for part in m.parts where part.material < need.count { need[part.material] += part.count / 3 }
        }
        let roomFor = { (most: Int, now: Int) in Int((Double(max(most, now)) * self.room).rounded(.up)) }
        layout = GroveMeshLayout(vertices: roomFor(groves.capacity.vertices, vertices), triangles: zip(triangles, need).map { roomFor($0.0, $0.1) })
        do {
            let made = try LowLevelMesh(descriptor: treeMeshDescriptor(vertices: layout.vertexCapacity, indices: layout.indexCapacity))
            // (every index 0 until written: a stretch no tree holds draws triangles of no size)
            made.withUnsafeMutableIndices { raw in _ = raw.initializeMemory(as: UInt8.self, repeating: 0) }
            let entity = ModelEntity(mesh: try MeshResource(from: made), materials: materials)
            entity.name = "grove-trees-mesh"
            model?.removeFromParent()
            root.addChild(entity)
            onBuild?(entity)
            model = entity
            mesh = made
            stats.made += 1
        } catch {
            say("could not make the near groves' mesh: \(error)")
            mesh = nil
            layout = GroveMeshLayout(vertices: 0, triangles: [])
            root.isEnabled = false
            return
        }
        var writes: [(mesh: NearTreeMesh, block: GroveMeshLayout.Block)] = []
        for (i, m) in made {
            guard let block = layout.place(i, mesh: m) else { continue }
            writes.append((mesh: m, block: block))
        }
        write(blanks: [], writes: writes)
    }

    /// Blanks the index runs given back, then writes each placed tree's corners and indices, and the parts.
    private func write(blanks: [Range<Int>], writes: [(mesh: NearTreeMesh, block: GroveMeshLayout.Block)]) {
        guard let mesh else { return }
        stats.written += writes.count
        if !writes.isEmpty {
            mesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
                for w in writes {
                    w.mesh.vertices.withUnsafeBytes { source in
                        let at = w.block.vertices.lowerBound * MemoryLayout<Vertex>.stride
                        guard at + source.count <= raw.count else { return }
                        UnsafeMutableRawBufferPointer(rebasing: raw[at..<(at + source.count)]).copyMemory(from: source)
                    }
                }
            }
        }
        mesh.withUnsafeMutableIndices { raw in
            let out = raw.bindMemory(to: UInt32.self)
            for run in blanks {
                for k in run where k < out.count { out[k] = 0 }
            }
            for w in writes {
                let base = UInt32(w.block.vertices.lowerBound)
                for run in w.block.runs {
                    var k = run.indices.lowerBound
                    for s in run.first..<(run.first + run.indices.count) where k < out.count {
                        out[k] = w.mesh.indices[s] + base
                        k += 1
                    }
                }
            }
        }
        let parts = layout.parts
        mesh.parts.replaceAll(parts.map { part in
            LowLevelMesh.Part(indexOffset: part.first * MemoryLayout<UInt32>.stride, indexCount: part.count, topology: .triangle,
                              materialIndex: part.material, bounds: BoundingBox(min: part.min, max: part.max))
        })
        root.isEnabled = !parts.isEmpty
    }

    /// A new drive: picked afresh at the next update.
    func again() { picker.dirty = true }

    /// Trees still to be written (a bucket's share past this frame's).
    var waiting: Int { pending.count }

    var summary: String {
        "\(groves.trees.count) Golden Gate Park trees beside the ways; the most near at once along the ways \(groves.most.trees) (\(groves.most.hero) close up, \(groves.most.fill) with their fill, \(groves.most.triangles) triangles at \(groves.most.at ?? "?"))"
    }
}
