import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The people on the pavements. Who is in sight of the cab, the figure's tier, the clip each plays
/// and where each stands are the drive core's (the web game's own promenade crowd, told as
/// waterfront/promenade/view.js draws it; the kit mixes the poses between two ticks), how each
/// looks is the drive's too (the game's own wardrobe), and the figure's frames are the scene's
/// (the game's humanoid figure posed by the game's own decoder: FigureFile). This only draws.
///
/// The web game draws everyone with one instanced mesh a tier, posed and coloured in its shaders.
/// RealityKit on visionOS has neither a custom vertex shader nor a colour an instance, so each
/// person in sight is a model of their own: it shows the mesh of the stored frame their clip is
/// at (a mesh a frame, a shape and a tier, made the first time anyone shows it and shared by
/// everyone who does), in the material of their palette row, scaled to their height. The game's
/// shader blends from one stored frame to the next; here the nearer of the two is shown. The
/// nearest people stand on the soft shadow the system grounds them with, as the game draws a
/// soft contact shadow under its full figures. Not here: the fourteen skinned bodies the game
/// gives those nearest its camera (they get the full figure), the dive of someone leaping out of
/// the way (they are moved aside as the game moves them, walking), wet looks. The dogs and
/// pigeons are AnimalFigures'.
@MainActor
final class PeopleFigures {
    private struct Person {
        let entity: ModelEntity
        /// The mesh it shows (FigureBuilder.key).
        var key: Int
        /// The tier it was last drawn at (the full figure is grounded with a shadow).
        var tier: Int
    }

    /// Vertices of new meshes a drawn frame at most: a stored frame's mesh is made the first time
    /// anyone shows it, and making one takes a little of the frame that asks. Three full figures
    /// or ten light ones. Someone whose next frame is not made yet keeps the one they show, the
    /// nearest people first in line. Someone who shows nothing yet is not kept waiting: their
    /// first mesh is made whatever is left (a new drive's first frame makes one for everyone in
    /// sight who has none; after that people come into sight a few at a time, far off).
    static let verticesAFrame = 6_000

    /// Everyone drawn is under this.
    let root = Entity()
    private let info: PeopleInfo
    private let builder: FigureBuilder
    private var clock: FigureClock
    private let looks: [PeopleInfo.Look?]
    /// The file's shape for each of the drive's body shapes, a level of detail each (nil where the file has none).
    private let shapeAt: [[Int?]]
    private var people: [Int: Person] = [:]
    private var inSight: Set<Int> = []
    private let light: (Entity) -> Void
    /// What someone wears whose palette row could not be made a picture of.
    private let plain: RealityKit.Material

    var count: Int { info.count }
    /// How many people are drawn now.
    var shown: Int { inSight.count }
    /// Meshes and materials made so far.
    var meshes: Int { builder.stats.meshes }
    var materials: Int { builder.stats.materials }
    var triangles: Int { builder.stats.triangles }

    /// `info`: the drive's people (DriveCore.figures()). `file`: the scene's figure frames.
    /// `scene`: the figure's finish. `light`: lights a new entity as the rest of the world is lit.
    init(info: PeopleInfo, file: FigureFile, scene: SceneManifest.People, light: @escaping (Entity) -> Void) {
        self.info = info
        builder = FigureBuilder(file: file, roughness: scene.material.roughness, metallic: scene.material.metallic)
        clock = FigureClock(info)
        looks = (0..<info.looks.count).map { info.look(of: $0) }
        shapeAt = (0..<file.header.lods.count).map { lod in info.shapes.map { file.shape(named: $0, lod: lod) } }
        self.light = light
        var grey = PhysicallyBasedMaterial()
        grey.roughness = .init(floatLiteral: Float(scene.material.roughness))
        grey.metallic = .init(floatLiteral: Float(scene.material.metallic))
        plain = grey
        root.name = "people"
    }

    /// A drawn frame: the people in sight where the drive has them, each showing the frame their
    /// clip is at, and the rest hidden. `dt`: the frame's seconds while the drive runs (0 while it
    /// is held), which the clips play by (view.js render: `time+=dt`, and a walker's stride).
    func update(_ list: [PersonInSight], dt: Double) {
        clock.begin(dt: dt)
        guard !shapeAt.isEmpty else { return }
        var budget = Self.verticesAFrame
        var seen: Set<Int> = []
        for person in list where person.index >= 0 && person.index < looks.count {
            guard let look = looks[person.index] else { continue }
            // (asked once a person a drawn frame, drawn or not: it moves a walker's stride on)
            let step = clock.frame(of: person)
            let lod = min(max(person.tier, 0), shapeAt.count - 1)
            guard look.shape >= 0, look.shape < shapeAt[lod].count, let shape = shapeAt[lod][look.shape] else { continue }
            let frame = builder.file.frame(clip: person.clip, at: step)
            let key = builder.key(lod: lod, shape: shape, frame: frame)
            if people[person.index]?.key != key {
                var mesh = builder.mesh(key)
                if mesh == nil, budget > 0 || people[person.index] == nil {
                    budget -= builder.file.header.lods[lod].vertices
                    mesh = builder.makeMesh(lod: lod, shape: shape, frame: frame)
                }
                if let mesh {
                    if var drawn = people[person.index] {
                        if var component = drawn.entity.model {
                            component.mesh = mesh
                            drawn.entity.model = component
                        }
                        drawn.key = key
                        people[person.index] = drawn
                    } else {
                        people[person.index] = Person(entity: make(person.index, look, mesh), key: key, tier: -1)
                    }
                }
            }
            // (someone whose first mesh could not be made is not drawn)
            guard var drawn = people[person.index] else { continue }
            seen.insert(person.index)
            // (view.js: `o3.position.set(x,y,z);o3.rotation.set(0,-w.heading,0);o3.scale.setScalar(look.height)`)
            drawn.entity.transform = Transform(matrix: person.matrix(height: look.height))
            if drawn.tier != person.tier {
                // (view.js: `if(mesh===lod0)shadows.add(…)`, a soft shadow under the full figures only)
                drawn.entity.components.set(GroundingShadowComponent(castsShadow: person.tier == 0))
                drawn.tier = person.tier
                people[person.index] = drawn
            }
            if !drawn.entity.isEnabled { drawn.entity.isEnabled = true }
        }
        for i in inSight.subtracting(seen) { people[i]?.entity.isEnabled = false }
        inSight = seen
    }

    /// The model of the person at `index` of the drive's list, in their own colours.
    private func make(_ index: Int, _ look: PeopleInfo.Look, _ mesh: MeshResource) -> ModelEntity {
        var material = plain
        if look.palette >= 0, look.palette < info.palette.count,
           let made = builder.material(row: look.palette, colours: info.palette[look.palette]) {
            material = made
        }
        let entity = ModelEntity(mesh: mesh, materials: [material])
        entity.name = "person:\(index)"
        light(entity)
        root.addChild(entity)
        return entity
    }
}
