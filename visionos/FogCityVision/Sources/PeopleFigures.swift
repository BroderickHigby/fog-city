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
/// person in sight is a model of their own, in the material of their palette row, scaled to their
/// height. The game's shader blends each figure from one stored frame to the next. Here a full
/// figure (the game's near tier) is blended the same way on the CPU into a mesh of its own
/// (FigureFile.blend, written into a low-level mesh each drawn frame its pose moves); a light
/// figure, and a full one while it waits for a mesh of its own, shows the mesh of the stored
/// frame nearest its pose (a mesh a frame, a shape and a tier, made the first time anyone shows
/// it and shared by everyone who does). `blend` false shows every figure that way. The nearest
/// people stand on the soft shadow the system grounds them with, as the game draws a soft
/// contact shadow under its full figures. Not here: the fourteen skinned bodies the game gives
/// those nearest its camera (NearPeople draws them), the dive of someone leaping out of the way
/// (they are moved aside as the game moves them, walking), wet looks. The dogs and pigeons are
/// AnimalFigures'.
@MainActor
final class PeopleFigures {
    private struct Person {
        let entity: ModelEntity
        /// The mesh it shows: a shared frame's (FigureBuilder.key), `Self.ownMesh` for its own
        /// blend, or `Self.noMesh` once its blend was handed back.
        var key: Int
        /// The tier it was last drawn at (the full figure is grounded with a shadow).
        var tier: Int
        /// Its place in `blends` while it has a blended mesh of its own.
        var blend: Int?
    }

    /// A full figure's own mesh, blended between two stored frames: a low-level mesh of the level's
    /// vertices with its corners and palette places written once, and the frames and share it
    /// shows now (none yet: -1).
    private final class Blend {
        let low: LowLevelMesh
        let mesh: MeshResource
        let lod: Int
        var shape = -1
        var f0 = -1
        var f1 = -1
        var t: Float = -1
        init(low: LowLevelMesh, mesh: MeshResource, lod: Int) {
            self.low = low; self.mesh = mesh; self.lod = lod
        }
    }

    /// Person.key for a figure showing its own blend, and for one that shows nothing it may keep.
    static let ownMesh = -1
    static let noMesh = Int.min

    /// Vertices of new meshes a drawn frame at most: a stored frame's mesh is made the first time
    /// anyone shows it, and making one takes a little of the frame that asks. Three full figures
    /// or ten light ones. Someone whose next frame is not made yet keeps the one they show, the
    /// nearest people first in line. Someone who shows nothing yet is not kept waiting: their
    /// first mesh is made whatever is left (a new drive's first frame makes one for everyone in
    /// sight who has none; after that people come into sight a few at a time, far off).
    static let verticesAFrame = 6_000
    /// Vertices blended a drawn frame at most: every full figure the game has in sight at once
    /// (56 of 1,670 vertices), the nearest first. One whose pose moved past that keeps the blend
    /// it shows until a frame with room; a new blend is written whatever is left.
    static let blendedAFrame = 100_000
    /// Blended meshes made a drawn frame at most (a full figure without one shows the nearest
    /// stored frame until there is one for it); a figure leaving the near tier or sight hands its
    /// mesh back for the next.
    static let newBlendsAFrame = 6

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
    /// Whether the full figures are blended between stored frames (-blendFigures NO: never).
    private let blending: Bool
    private var blends: [Blend] = []
    private var spare: [Int] = []
    /// Blends written in all, and the most blended figures at once.
    private(set) var blendStats = (written: 0, most: 0)
    private var blendFailed = false

    var count: Int { info.count }
    /// How many people are drawn now.
    var shown: Int { inSight.count }
    /// Meshes and materials made so far.
    var meshes: Int { builder.stats.meshes }
    var materials: Int { builder.stats.materials }
    var triangles: Int { builder.stats.triangles }
    /// How many people show a blend of their own now.
    var blended: Int { blends.count - spare.count }

    /// A line for the drive's log.
    var summary: String {
        let blend = blending ? ", \(blended) full figures blended between frames (\(blends.count) meshes, \(blendStats.written) blends written, most \(blendStats.most))" : ", frames not blended"
        return "\(shown) people in sight (\(meshes) figure frames made so far\(blend))"
    }

    /// `info`: the drive's people (DriveCore.figures()). `file`: the scene's figure frames.
    /// `scene`: the figure's finish. `blend`: the full figures blended between stored frames.
    /// `light`: lights a new entity as the rest of the world is lit.
    init(info: PeopleInfo, file: FigureFile, scene: SceneManifest.People, blend: Bool = true, light: @escaping (Entity) -> Void) {
        self.info = info
        builder = FigureBuilder(file: file, roughness: scene.material.roughness, metallic: scene.material.metallic)
        clock = FigureClock(info)
        looks = (0..<info.looks.count).map { info.look(of: $0) }
        shapeAt = (0..<file.header.lods.count).map { lod in info.shapes.map { file.shape(named: $0, lod: lod) } }
        blending = blend
        self.light = light
        var grey = PhysicallyBasedMaterial()
        grey.roughness = .init(floatLiteral: Float(scene.material.roughness))
        grey.metallic = .init(floatLiteral: Float(scene.material.metallic))
        plain = grey
        root.name = "people"
    }

    /// A drawn frame: the people in sight where the drive has them, each showing where their clip
    /// is, and the rest hidden. `dt`: the frame's seconds while the drive runs (0 while it is
    /// held), which the clips play by (view.js render: `time+=dt`, and a walker's stride).
    func update(_ list: [PersonInSight], dt: Double) {
        clock.begin(dt: dt)
        guard !shapeAt.isEmpty else { return }
        var budget = Self.verticesAFrame
        var room = Self.blendedAFrame
        var made = 0
        var seen: Set<Int> = []
        for person in list where person.index >= 0 && person.index < looks.count {
            guard let look = looks[person.index] else { continue }
            // (asked once a person a drawn frame, drawn or not: it moves a walker's stride on)
            let pose = clock.pose(of: person)
            let lod = min(max(person.tier, 0), shapeAt.count - 1)
            guard look.shape >= 0, look.shape < shapeAt[lod].count, let shape = shapeAt[lod][look.shape] else { continue }
            var own: Blend?
            if blending, lod == 0 {
                if let k = people[person.index]?.blend {
                    own = blends[k]
                } else if let k = takeBlend(lod: lod, made: &made) {
                    own = blends[k]
                    if var drawn = people[person.index] {
                        drawn.blend = k
                        people[person.index] = drawn
                    } else {
                        people[person.index] = Person(entity: make(person.index, look, blends[k].mesh), key: Self.ownMesh, tier: -1, blend: k)
                    }
                }
            } else if let k = people[person.index]?.blend {
                giveBack(person.index, k)
            }
            if let own {
                let f0 = builder.file.frame(clip: person.clip, at: pose.f0)
                let f1 = builder.file.frame(clip: person.clip, at: pose.f1)
                let t = Float(pose.t)
                let fresh = own.f0 < 0 || own.shape != shape
                if fresh || own.f0 != f0 || own.f1 != f1 || own.t != t, fresh || room > 0 {
                    room -= write(own, shape: shape, f0: f0, f1: f1, t: t)
                }
                if var drawn = people[person.index], drawn.key != Self.ownMesh {
                    if var component = drawn.entity.model {
                        component.mesh = own.mesh
                        drawn.entity.model = component
                    }
                    drawn.key = Self.ownMesh
                    people[person.index] = drawn
                }
            } else {
                let frame = builder.file.frame(clip: person.clip, at: pose.nearest)
                let key = builder.key(lod: lod, shape: shape, frame: frame)
                if people[person.index]?.key != key {
                    var mesh = builder.mesh(key)
                    let shows = people[person.index].map { $0.key != Self.noMesh } ?? false
                    if mesh == nil, budget > 0 || !shows {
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
                            people[person.index] = Person(entity: make(person.index, look, mesh), key: key, tier: -1, blend: nil)
                        }
                    }
                }
            }
            // (someone whose first mesh could not be made is not drawn)
            guard var drawn = people[person.index], drawn.key != Self.noMesh else { continue }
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
        for i in inSight.subtracting(seen) {
            people[i]?.entity.isEnabled = false
            if let k = people[i]?.blend { giveBack(i, k) }
        }
        inSight = seen
        blendStats.most = max(blendStats.most, blended)
    }

    /// A blended mesh for a full figure: one handed back, else a new one while this drawn frame
    /// may make one; nil when there is none to have (the figure shows the nearest stored frame).
    private func takeBlend(lod: Int, made: inout Int) -> Int? {
        if let k = spare.firstIndex(where: { blends[$0].lod == lod }) {
            return spare.remove(at: k)
        }
        guard !blendFailed, made < Self.newBlendsAFrame, let blend = makeBlend(lod: lod) else { return nil }
        made += 1
        blends.append(blend)
        return blends.count - 1
    }

    /// The blended mesh of the person at `index` handed back for someone else; they show nothing
    /// they may keep until they are drawn again.
    private func giveBack(_ index: Int, _ k: Int) {
        guard var drawn = people[index] else { return }
        drawn.blend = nil
        if drawn.key == Self.ownMesh { drawn.key = Self.noMesh }
        people[index] = drawn
        spare.append(k)
        blends[k].f0 = -1
    }

    /// A low-level mesh of a level's vertices with its triangles and palette places written (they
    /// are every frame's), its vertices written by each blend.
    private func makeBlend(lod: Int) -> Blend? {
        let corners = builder.corners(lod: lod)
        let places = builder.coordinates(lod: lod)
        guard lod >= 0, lod < builder.file.header.lods.count, !corners.isEmpty, places.count == builder.file.header.lods[lod].vertices else { return nil }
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
        descriptor.vertexCapacity = places.count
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
            let box = BoundingBox(min: SIMD3<Float>(-1, 0, -1), max: SIMD3<Float>(1, 2, 1))
            low.parts.replaceAll([LowLevelMesh.Part(indexOffset: 0, indexCount: corners.count, topology: .triangle, materialIndex: 0, bounds: box)])
            let mesh = try MeshResource(from: low)
            return Blend(low: low, mesh: mesh, lod: lod)
        } catch {
            blendFailed = true
            say("could not make a blended figure mesh, so every figure shows its nearest stored frame: \(error)")
            return nil
        }
    }

    /// A figure's pose written into its own mesh: the shape's level of vertices on their way from
    /// file frame `f0` to `f1`, the share `t`, and the shape's box as the mesh's bounds. Returns
    /// the vertices written.
    private func write(_ blend: Blend, shape: Int, f0: Int, f1: Int, t: Float) -> Int {
        let file = builder.file
        var written = 0
        blend.low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: ParkVertex.self)
            written = file.blend(lod: blend.lod, shape: shape, from: f0, to: f1, share: t, into: vertices)
        }
        guard written > 0 else { return 0 }
        if blend.shape != shape {
            let s = file.header.lods[blend.lod].shapes[shape]
            let low = SIMD3<Float>(Float(s.min[0]), Float(s.min[1]), Float(s.min[2]))
            let size = SIMD3<Float>(Float(s.size[0]), Float(s.size[1]), Float(s.size[2]))
            let corners = builder.corners(lod: blend.lod).count
            blend.low.parts.replaceAll([LowLevelMesh.Part(indexOffset: 0, indexCount: corners, topology: .triangle, materialIndex: 0,
                                                          bounds: BoundingBox(min: low, max: low + size))])
            blend.shape = shape
        }
        blend.f0 = f0
        blend.f1 = f1
        blend.t = t
        blendStats.written += 1
        return written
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
