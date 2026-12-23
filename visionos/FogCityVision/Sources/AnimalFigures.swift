import Foundation
import RealityKit
import simd
import UIKit
import FogCityDriveKit

/// The promenade's dogs and pigeons, as the web game's view draws them (waterfront/promenade/view.js
/// render: each dog at its walker's right hand, trotting by the ground covered; the pigeons of the
/// Ferry Building's plaza pecking, stepping off from anyone near and drifting home). Which are
/// shown, where each stands, the way it faces and its pose are the drive core's (the view's own
/// lines, run by visionos/core/animals.mjs; the kit mixes them between two ticks), and the shapes
/// are the game's own, merged by the view's flatten (the scene's animals.fcm). This only draws.
///
/// The game draws each kind with one instanced mesh whose shader mixes the shape's keys by each
/// instance's weights and tints a dog's coat by its instance colour. RealityKit on visionOS has
/// neither, so each animal is a model of its own and a dog's coat is in the material of its coat's
/// colour. A dog in sight is mixed at its own weights on the CPU into a mesh of its own
/// (AnimalShape.write, written into a low-level mesh each drawn frame its trot moves), the pose the
/// game's shader draws; the nearest of a few poses made from the keys (AnimalFrames: a dog standing
/// and its trot at 16 steps round, half and fully eased in) is up to 7 cm off it. A pigeon pecks or
/// stands, so its two made poses are its every pose; a dog waiting for a mesh of its own, and every
/// dog with `blend` false, shows the nearest made pose (each made the first time one shows it and
/// shared after). A dog within 70 m of the eye stands on a soft shadow, as the game puts a contact
/// shadow under each dog within LOD0_M.
@MainActor
final class AnimalFigures {
    /// view.js: `if(Math.hypot(x-cx,z-cz)<LOD0_M)shadows.add(x,dy,z,h,.32,.72)`.
    static let shadowM = 70.0
    /// Corners of new meshes a drawn frame at most (a dog's shape has about 7,000, a pigeon's 230).
    /// An animal whose next pose is not made yet keeps the one it shows; one that shows nothing yet
    /// is not kept waiting.
    static let verticesAFrame = 15_000
    /// Meshes of a dog's own made a drawn frame at most (along the course at most two dogs are in
    /// sight at once); one leaving sight hands its mesh back for the next.
    static let newOwnAFrame = 2
    /// Drawn.frame for a dog showing its own mesh, and for one whose own mesh was handed back.
    static let ownPose = -1
    static let noPose = Int.min

    /// Every animal drawn is under this.
    let root = Entity()
    private let dog: AnimalShape
    private let pigeon: AnimalShape
    /// A dog's materials by part, one list a coat colour (AnimalInSight.coat); a pigeon's by part.
    private let dogMaterials: [[RealityKit.Material]]
    private let pigeonMaterials: [RealityKit.Material]
    private var dogMeshes: [Int: MeshResource] = [:]
    private var pigeonMeshes: [Int: MeshResource] = [:]
    private struct Drawn {
        let entity: ModelEntity
        /// The pose it shows (AnimalFrames), `ownPose` for its own mesh, `noPose` for none it may keep.
        var frame: Int
        /// Whether it stands on a shadow (nil until first drawn).
        var shadow: Bool?
        /// Its place in `owns` while it has a mesh of its own.
        var own: Int? = nil
    }
    /// A dog's own mesh: a low-level mesh of the dog's corners with its palette places and
    /// triangles written once, and the trot it shows now (none yet: -1).
    private final class Own {
        let low: LowLevelMesh
        let mesh: MeshResource
        var phase = -1.0
        var weight = -1.0
        init(low: LowLevelMesh, mesh: MeshResource) { self.low = low; self.mesh = mesh }
    }
    private var owns: [Own] = []
    private var spare: [Int] = []
    private let blending: Bool
    private var ownFailed = false
    /// A dog's own poses written in all.
    private(set) var written = 0
    private var drawn: [Int: Drawn] = [:]
    private var shownNow: Set<Int> = []
    private let light: (Entity) -> Void

    /// How many animals are drawn now, and the poses made so far.
    var shown: Int { shownNow.count }
    var meshes: Int { dogMeshes.count + pigeonMeshes.count }
    /// How many dogs show a mesh of their own now (drawn at their own pose).
    var exact: Int { owns.count - spare.count }

    /// `scene`: the scene's animals. `builder` makes the file's materials (its palette picture, read
    /// unfiltered, in each kind's finish). `blend`: each dog in sight drawn at its own pose.
    /// `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.Animals, dir: URL, builder: FCMeshBuilder, blend: Bool = true, light: @escaping (Entity) -> Void) throws {
        let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file))
        dog = try AnimalShape(file: file, stand: scene.dog.stand, keys: scene.dog.keys)
        pigeon = try AnimalShape(file: file, stand: scene.pigeon.stand, keys: scene.pigeon.keys)
        let materials = try builder.materials(for: file)
        let byPart = { (shape: AnimalShape) throws -> [RealityKit.Material] in
            try shape.parts.map { (part) throws -> RealityKit.Material in
                guard part.material >= 0, part.material < materials.count else {
                    throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file): \(shape.name) names a material it lacks"])
                }
                return materials[part.material]
            }
        }
        let dogParts = try byPart(dog)
        let coat = scene.dog.coat ?? 0
        // (the game's instance colour multiplies the coat's colours, in linear light; the tint does here)
        dogMaterials = (scene.dog.coatTints ?? ["#ffffff"]).map { hex in
            var parts = dogParts
            if coat >= 0, coat < parts.count, var finish = parts[coat] as? PhysicallyBasedMaterial {
                finish.baseColor.tint = AnimalFigures.colour(hex)
                parts[coat] = finish
            }
            return parts
        }
        pigeonMaterials = try byPart(pigeon)
        blending = blend
        self.light = light
        root.name = "animals"
    }

    /// A drawn frame: the animals the drive shows, each a dog at its own pose (or the made pose
    /// nearest it) and a pigeon pecking or standing, and the rest hidden. `viewer`: the eye, in the
    /// game's metres (a dog near it stands on a shadow).
    func update(_ list: [AnimalInSight], viewer: SIMD3<Double>) {
        var budget = Self.verticesAFrame
        var made = 0
        var seen: Set<Int> = []
        for animal in list {
            let id = animal.kind.rawValue << 40 | animal.key
            let frame = animal.kind == .dog ? AnimalFrames.dogFrame(phase: animal.pose, weight: animal.weight) : AnimalFrames.pigeonFrame(pose: animal.pose)
            var current = drawn[id]
            // (a dog at its own pose, in a mesh of its own: one it has, one handed back, or a new one)
            var own: Own?
            if blending, animal.kind == .dog {
                if let k = current?.own {
                    own = owns[k]
                } else if let k = takeOwn(made: &made) {
                    own = owns[k]
                    if current == nil {
                        current = Drawn(entity: entity(animal, owns[k].mesh), frame: Self.ownPose, shadow: nil, own: k)
                    } else {
                        current?.own = k
                    }
                }
            }
            if let own {
                if own.phase != animal.pose || own.weight != animal.weight { write(own, animal) }
                if let shown = current, shown.frame != Self.ownPose {
                    if var model = shown.entity.model {
                        model.mesh = own.mesh
                        shown.entity.model = model
                    }
                    current?.frame = Self.ownPose
                }
            } else if current?.frame != frame {
                var mesh = animal.kind == .dog ? dogMeshes[frame] : pigeonMeshes[frame]
                if mesh == nil, budget > 0 || current == nil {
                    let shape = animal.kind == .dog ? dog : pigeon
                    budget -= shape.parts.reduce(0) { $0 + $1.base.count }
                    mesh = make(animal.kind, frame)
                }
                if let mesh {
                    if let shown = current {
                        if var model = shown.entity.model {
                            model.mesh = mesh
                            shown.entity.model = model
                        }
                        current?.frame = frame
                    } else {
                        current = Drawn(entity: entity(animal, mesh), frame: frame, shadow: nil)
                    }
                }
            }
            // (one whose first pose could not be made, or whose own mesh went to another, is not drawn)
            guard var shown = current, shown.frame != Self.noPose else { continue }
            shown.entity.transform = Transform(matrix: animal.matrix())
            if animal.kind == .dog {
                let near = simd_length(SIMD2(animal.position.x - viewer.x, animal.position.z - viewer.z)) < Self.shadowM
                if shown.shadow != near {
                    shown.entity.components.set(GroundingShadowComponent(castsShadow: near))
                    shown.shadow = near
                }
            }
            if !shown.entity.isEnabled { shown.entity.isEnabled = true }
            drawn[id] = shown
            seen.insert(id)
        }
        for id in shownNow.subtracting(seen) {
            drawn[id]?.entity.isEnabled = false
            if let k = drawn[id]?.own { giveBack(id, k) }
        }
        shownNow = seen
    }

    /// A dog's own mesh: one handed back, else a new one while this drawn frame may make one; nil
    /// when there is none to have (the dog shows the nearest made pose).
    private func takeOwn(made: inout Int) -> Int? {
        if let k = spare.popLast() { return k }
        guard !ownFailed, made < Self.newOwnAFrame, let mesh = makeOwn() else { return nil }
        made += 1
        owns.append(mesh)
        return owns.count - 1
    }

    /// The own mesh of the dog `id` handed back for another; the dog shows nothing it may keep
    /// until it is drawn again.
    private func giveBack(_ id: Int, _ k: Int) {
        guard var shown = drawn[id] else { return }
        shown.own = nil
        if shown.frame == Self.ownPose { shown.frame = Self.noPose }
        drawn[id] = shown
        spare.append(k)
        owns[k].phase = -1
        owns[k].weight = -1
    }

    /// A low-level mesh of the dog's corners, its parts one after another (as AnimalShape.write
    /// writes them), with its palette places and triangles written (they are every pose's) and each
    /// part bounded by every pose it can take.
    private func makeOwn() -> Own? {
        let n = dog.vertexCount
        var places: [SIMD2<Float>] = []
        places.reserveCapacity(n)
        var corners: [UInt32] = []
        var parts: [LowLevelMesh.Part] = []
        for (i, part) in dog.parts.enumerated() {
            let base = UInt32(dog.firstVertex(of: i))
            let first = corners.count
            places.append(contentsOf: part.uvs)
            for c in part.indices { corners.append(c + base) }
            guard let box = dog.bounds(part: i) else { continue }
            parts.append(LowLevelMesh.Part(indexOffset: first * MemoryLayout<UInt32>.stride, indexCount: part.indices.count, topology: .triangle,
                                           materialIndex: i, bounds: BoundingBox(min: box.min, max: box.max)))
        }
        guard n > 0, places.count == n, !corners.isEmpty else { return nil }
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
        descriptor.vertexCapacity = n
        descriptor.indexCapacity = corners.count
        descriptor.indexType = .uint32
        do {
            let low = try LowLevelMesh(descriptor: descriptor)
            low.withUnsafeMutableBytes(bufferIndex: 1) { raw in
                places.withUnsafeBytes { raw.copyMemory(from: $0) }
            }
            low.withUnsafeMutableIndices { raw in
                corners.withUnsafeBytes { raw.copyMemory(from: $0) }
            }
            // (standing until its first pose is written)
            let standing = [Double](repeating: 0, count: dog.keyCount)
            low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
                let vertices = raw.bindMemory(to: ParkVertex.self)
                _ = dog.write(weights: standing, into: vertices)
            }
            low.parts.replaceAll(parts)
            let mesh = try MeshResource(from: low)
            return Own(low: low, mesh: mesh)
        } catch {
            ownFailed = true
            say("could not make a dog's own mesh, so every dog shows the nearest made pose: \(error)")
            return nil
        }
    }

    /// A dog's trot written into its own mesh at its own weights (view.js's, AnimalFrames.dogWeights).
    private func write(_ own: Own, _ animal: AnimalInSight) {
        let weights = AnimalFrames.dogWeights(phase: animal.pose, weight: animal.weight, keys: dog.keyCount)
        let shape = dog
        var count = 0
        own.low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: ParkVertex.self)
            count = shape.write(weights: weights, into: vertices)
        }
        guard count > 0 else { return }
        own.phase = animal.pose
        own.weight = animal.weight
        written += 1
    }

    /// The mesh of a kind's pose, made now and kept (nil if it could not be made).
    private func make(_ kind: AnimalKind, _ frame: Int) -> MeshResource? {
        let shape: AnimalShape, weights: [Double]
        switch kind {
        case .dog:
            shape = dog
            let pose = AnimalFrames.dogPose(frame: frame)
            weights = AnimalFrames.dogWeights(phase: pose.phase, weight: pose.weight, keys: dog.keyCount)
        case .pigeon:
            shape = pigeon
            weights = AnimalFrames.pigeonWeights(frame: frame)
        }
        var descriptors: [MeshDescriptor] = []
        for (i, part) in shape.parts.enumerated() {
            var d = MeshDescriptor(name: "\(shape.name)-\(frame)-\(i)")
            d.positions = MeshBuffers.Positions(shape.positions(part: i, weights: weights))
            // (the game's shader moves the corners only: the view keeps no key's normals)
            d.normals = MeshBuffers.Normals(part.normals)
            d.textureCoordinates = MeshBuffers.TextureCoordinates(part.uvs)
            d.primitives = .triangles(part.indices)
            d.materials = .allFaces(UInt32(i))
            descriptors.append(d)
        }
        guard let mesh = try? MeshResource.generate(from: descriptors) else { return nil }
        switch kind {
        case .dog: dogMeshes[frame] = mesh
        case .pigeon: pigeonMeshes[frame] = mesh
        }
        return mesh
    }

    /// The model of an animal, in its kind's materials (a dog's coat in its coat's colour).
    private func entity(_ animal: AnimalInSight, _ mesh: MeshResource) -> ModelEntity {
        let materials = animal.kind == .dog ? dogMaterials[animal.coat % max(dogMaterials.count, 1)] : pigeonMaterials
        let entity = ModelEntity(mesh: mesh, materials: materials)
        entity.name = "\(animal.kind == .dog ? "dog" : "pigeon"):\(animal.key)"
        light(entity)
        root.addChild(entity)
        return entity
    }

    private static func colour(_ hex: String) -> UIColor {
        let v = UInt32(hex.dropFirst(hex.hasPrefix("#") ? 1 : 0), radix: 16) ?? 0xffffff
        return UIColor(red: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
}
