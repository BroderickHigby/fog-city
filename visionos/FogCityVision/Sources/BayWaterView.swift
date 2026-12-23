import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The bay as the web game's water shader draws it (waterfront/art/water.js with the bay's detail,
/// bay-water/shader.js, and the look's far water, look/air.js), baked by tools/bay-water.mjs and laid
/// by the export in bay.fcm: the water's own body, green-grey near the shore and blue-grey offshore by
/// the game's baked distance from the shore, in squares round the course (a level a part, at the
/// scene's `bay.y`), and a disc of the far body past them (at `farY`, a little under them, out to the
/// water's reach round the eye). Each level's material is black, glows with its body times the wave
/// faces' light, wears the game's own waves as a normal picture that repeats every `tileM` metres and
/// reflects with the game's F0 and roughness; DriveSession lights it from the bay's own sky picture
/// (the sky with the game's far mirror cap folded in) at the sky's level, as the game's water mixes
/// its body with the sky it reflects.
///
/// The waves drift with the look's wind (BayWaves): every picture's uv offset moves with the drive's
/// time, set again twenty times a second (a quarter of a texel a step); with Reduce Motion they stand.
/// The disc goes round with the eye on a whole number of wave tiles, so its waves stay on the water.
///
/// The surf line along the seawalls and piers (the game's BAY_FOAM surf, at its first frame) lies
/// just over the squares where the scene has it (`bay.surf`): see-through by the foam's own picture
/// and glowing in the game's foam light. It is not one of `models` (it takes no light and its
/// picture does not drift with the waves).
@MainActor
final class BayWaterView {
    let root = Entity()
    /// The squares and the disc, which take the bay's light.
    let models: [ModelEntity]
    /// The surf line, where the scene has one.
    let surf: ModelEntity?
    private let disc: ModelEntity
    private let waves: BayWaves
    private let farY: Float
    private var clock: Double = 0
    private var sinceSet: Double = 0
    private var setOffset: SIMD2<Float>?
    let summary: String

    enum Missing: Error { case node(String), farMaterial(String), surf(String) }

    /// The scene's `bay` entry and its file; `discRadius` is the water's reach round the eye (the
    /// land's water line, or the bay's old square's half-width without the land).
    init(file: FCMeshFile, entry: SceneManifest.Bay, builder: FCMeshBuilder, discRadius: Float) throws {
        let drift = BayWaves(entry)
        let under = Float(entry.farY)
        let materials = try builder.materials(for: file)
        guard let node = file.header.nodes.first(where: { $0.name == entry.node }) else { throw Missing.node(entry.node) }
        guard let far = file.header.materials.firstIndex(where: { $0.name == entry.farMaterial }) else { throw Missing.farMaterial(entry.farMaterial) }
        let mesh = try FCMeshBuilder.mesh(for: node, in: file)
        let levels = ModelEntity(mesh: mesh, materials: node.parts.map { materials[$0.material] })
        levels.name = entry.node
        let shape = try BayWaterView.disc(radius: discRadius, waves: drift)
        let farDisc = ModelEntity(mesh: shape, materials: [materials[far]])
        farDisc.name = "bay-far"
        farDisc.position.y = under
        var foam: ModelEntity? = nil
        if let line = entry.surf {
            guard let surfNode = file.header.nodes.first(where: { $0.name == line.node }) else { throw Missing.surf(line.node) }
            let surfMesh = try FCMeshBuilder.mesh(for: surfNode, in: file)
            let entity = ModelEntity(mesh: surfMesh, materials: surfNode.parts.map { materials[$0.material] })
            entity.name = line.node
            foam = entity
        }
        let triangles = node.parts.reduce(0) { $0 + $1.indexCount / 3 }
        let speeds = entry.driftMps.map { String(format: "%.2f", $0) }.joined(separator: ", ")
        waves = drift
        farY = under
        disc = farDisc
        models = [levels, farDisc]
        surf = foam
        let surfLine = entry.surf.map { ", surf in \($0.squares) squares" } ?? ""
        summary = "\(node.parts.count) levels in \(triangles) triangles, the far body's disc \(Int(discRadius)) m round, waves every \(Int(entry.tileM)) m drifting \(speeds) m/s\(surfLine)"
        root.name = "bay"
        root.addChild(levels)
        root.addChild(farDisc)
        if let foam { root.addChild(foam) }
    }

    /// A flat disc facing up, `sides` round, its uvs (x, -z) / tile from its middle and its tangents
    /// along +x (the waves' normal picture's frame, bay-water.mjs).
    static func disc(radius: Float, waves: BayWaves, sides: Int = 128) throws -> MeshResource {
        var positions: [SIMD3<Float>] = [.zero]
        var normals: [SIMD3<Float>] = [SIMD3<Float>(0, 1, 0)]
        var tangents: [SIMD3<Float>] = [SIMD3<Float>(1, 0, 0)]
        var uvs: [SIMD2<Float>] = [waves.uv(localX: 0, localZ: 0)]
        var indices: [UInt32] = []
        for i in 0...sides {
            let a: Float = Float(i) / Float(sides) * 2 * .pi
            let x: Float = cos(a) * radius
            let z: Float = sin(a) * radius
            positions.append(SIMD3<Float>(x, 0, z))
            normals.append(SIMD3<Float>(0, 1, 0))
            tangents.append(SIMD3<Float>(1, 0, 0))
            uvs.append(waves.uv(localX: x, localZ: z))
        }
        // (wound to face up: counterclockwise seen from above, as SceneAssembly.disc)
        for i in 0..<UInt32(sides) { indices += [0, i + 2, i + 1] }
        var d = MeshDescriptor(name: "bay-far")
        d.positions = MeshBuffers.Positions(positions)
        d.normals = MeshBuffers.Normals(normals)
        d.tangents = MeshBuffers.Tangents(tangents)
        d.textureCoordinates = MeshBuffers.TextureCoordinates(uvs)
        d.primitives = .triangles(indices)
        return try MeshResource.generate(from: [d])
    }

    /// Each frame: the disc round the eye, the waves' drift (`still` with Reduce Motion: they stand).
    func update(eye: SIMD3<Double>, dt: Double, still: Bool) {
        let c = waves.discCentre(eyeX: eye.x, eyeZ: eye.z)
        disc.position = SIMD3<Float>(Float(c.x), farY, Float(c.y))
        if !still { clock += dt }
        sinceSet += dt
        guard sinceSet >= 0.05 || setOffset == nil else { return }
        sinceSet = 0
        let offset = waves.offset(seconds: clock)
        guard offset != setOffset else { return }
        setOffset = offset
        for entity in models {
            guard var model = entity.model else { continue }
            model.materials = model.materials.map { material -> RealityKit.Material in
                guard var pbr = material as? PhysicallyBasedMaterial else { return material }
                pbr.textureCoordinateTransform.offset = offset
                return pbr
            }
            entity.model = model
        }
    }
}
