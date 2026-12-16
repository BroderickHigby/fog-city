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
/// neither, so each animal is a model of its own showing the nearest of a few poses made from the
/// keys (AnimalFrames: a dog standing and its trot at 16 steps round, half and fully eased in; a
/// pigeon standing and pecking), each pose's mesh made the first time one shows it and shared after,
/// and a dog's coat in the material of its coat's colour. A dog within 70 m of the eye stands on a
/// soft shadow, as the game puts a contact shadow under each dog within LOD0_M.
@MainActor
final class AnimalFigures {
    /// view.js: `if(Math.hypot(x-cx,z-cz)<LOD0_M)shadows.add(x,dy,z,h,.32,.72)`.
    static let shadowM = 70.0
    /// Corners of new meshes a drawn frame at most (a dog's shape has about 7,000, a pigeon's 230).
    /// An animal whose next pose is not made yet keeps the one it shows; one that shows nothing yet
    /// is not kept waiting.
    static let verticesAFrame = 15_000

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
        /// The pose it shows (AnimalFrames).
        var frame: Int
        /// Whether it stands on a shadow (nil until first drawn).
        var shadow: Bool?
    }
    private var drawn: [Int: Drawn] = [:]
    private var shownNow: Set<Int> = []
    private let light: (Entity) -> Void

    /// How many animals are drawn now, and the poses made so far.
    var shown: Int { shownNow.count }
    var meshes: Int { dogMeshes.count + pigeonMeshes.count }

    /// `scene`: the scene's animals. `builder` makes the file's materials (its palette picture, read
    /// unfiltered, in each kind's finish). `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.Animals, dir: URL, builder: FCMeshBuilder, light: @escaping (Entity) -> Void) throws {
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
        self.light = light
        root.name = "animals"
    }

    /// A drawn frame: the animals the drive shows, each in the pose nearest its own, and the rest
    /// hidden. `viewer`: the eye, in the game's metres (a dog near it stands on a shadow).
    func update(_ list: [AnimalInSight], viewer: SIMD3<Double>) {
        var budget = Self.verticesAFrame
        var seen: Set<Int> = []
        for animal in list {
            let id = animal.kind.rawValue << 40 | animal.key
            let frame = animal.kind == .dog ? AnimalFrames.dogFrame(phase: animal.pose, weight: animal.weight) : AnimalFrames.pigeonFrame(pose: animal.pose)
            var current = drawn[id]
            if current?.frame != frame {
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
            // (one whose first pose could not be made is not drawn)
            guard var shown = current else { continue }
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
        for id in shownNow.subtracting(seen) { drawn[id]?.entity.isEnabled = false }
        shownNow = seen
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
