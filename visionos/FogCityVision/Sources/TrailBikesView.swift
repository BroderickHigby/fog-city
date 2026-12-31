import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The Marina trail's riders on their bikes as the web game draws them (waterfront/marina-trail:
/// view.js createTrailLife hands its nearest riders the bikes it pools, bikes.js builds each bike and
/// pedals its rider): who rides where, on which of the pool's bikes, the bike's heading, its pedals'
/// phase and its wheels' roll come from the drive (the game's own motion.mjs in the core,
/// TrailBike); this draws the pool. Each bike is the scene's parts (trail-bikes.fcm: the frame in
/// its paint by the pool's place, the wheels turned by the roll, the cranks by the phase, the pedals
/// on their cranks, the helmet at its point on the rider's head, the contact shadow under the tyres)
/// and its rider's body (`cyclist-<n>.fcm` skinned by its skin, one mesh a body shared by the bikes
/// it rides), its bones posed from the scene's pedalling keys as the game's mixer poses them
/// (CyclistPose) and given to RealityKit as `jointTransforms`. The frames and bodies ground
/// themselves with the system's soft shadow, as the game's cast its sun's. A rider the cab threw
/// off (TrailBike.fall: bikes.js `fallen`) has the machine (frame, wheels, cranks, pedals) tipped
/// on its side and pushed, the body's joints where the game's tumble turned them and the helmet
/// turned with the head, until they are back in the saddle.
@MainActor
final class TrailBikesView {
    private struct Body {
        let mesh: MeshResource
        let materials: [RealityKit.Material]
        let skin: SkinFile
        let keys: TrailPedal
        /// The entity's joint for each of the skin's joints (RealityKit may name a joint with its path).
        let joints: [Int]
    }
    private struct Bike {
        let root: Entity
        /// bikes.js `machine`: the frame, wheels, cranks and pedals, which tip over with a thrown rider.
        let machine: Entity
        let wheels: [Entity]
        let cranks: Entity
        let pedals: [Entity]
        let helmet: Entity
        let rider: ModelEntity
        let body: Int
    }

    /// Every bike is under this.
    let root = Entity()
    private let scene: SceneManifest.TrailLife
    private var bikes: [Bike] = []
    private var bodies: [Body] = []
    private var shown: Set<Int> = []

    /// How many bikes are drawn now.
    var count: Int { shown.count }

    /// `scene`: the scene's trail riders, their files in `dir`. `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.TrailLife, dir: URL, light: (Entity) -> Void) throws {
        self.scene = scene
        root.name = "trail-bikes"
        let pedal = try TrailPedalFile(contentsOf: dir.appendingPathComponent(scene.pedal))
        guard pedal.bodies.count == scene.bodies.count else { throw SkinFile.ReadError.notTheNode("the pedalling keys are not the bodies'") }
        for (n, body) in scene.bodies.enumerated() {
            let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(body.file))
            let skin = try SkinFile(contentsOf: dir.appendingPathComponent(body.skin))
            guard let node = file.header.nodes.first(where: { $0.name == scene.node }) else { throw SkinFile.ReadError.notTheNode(scene.node) }
            let materials = try FCMeshBuilder().materials(for: file)
            let mesh = try FCMeshBuilder.skinnedMesh(for: node, in: file, skin: skin, id: "cyclist:\(n)")
            let names = ModelEntity(mesh: mesh, materials: []).jointNames
            var joints: [Int] = []
            for (k, joint) in skin.header.joints.enumerated() {
                if let at = names.firstIndex(where: { $0 == joint.name || $0.hasSuffix("/" + joint.name) }) { joints.append(at) }
                else if names.count == skin.header.joints.count { joints.append(k) }
                else { throw SkinFile.ReadError.badJoint(joint.name) }
            }
            bodies.append(Body(mesh: mesh, materials: node.parts.map { materials[$0.material] }, skin: skin, keys: pedal.bodies[n], joints: joints))
        }
        let parts = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.bikes)), name: "trail-bike-parts")
        func part(_ name: String) throws -> Entity {
            guard let node = parts.children.first(where: { $0.name == name }) else { throw SkinFile.ReadError.notTheNode(name) }
            return node.clone(recursive: true)
        }
        // (the pool: bike i has frame i % 3, helmet i % 2 and body i % 2, as createBicycle(i, bodies[i % 2]))
        for i in 0..<scene.pool {
            let bike = Entity()
            bike.name = "trail-bike:\(i)"
            bike.isEnabled = false
            // (createBicycle: the machine first, then the shadow, the body and the helmet on the group)
            let machine = Entity()
            machine.name = "trail-bike-machine:\(i)"
            bike.addChild(machine)
            bike.addChild(try part(scene.shadow))
            let frame = try part(scene.frames[i % scene.frames.count])
            frame.components.set(GroundingShadowComponent(castsShadow: true))
            machine.addChild(frame)
            let wheels = try scene.parts.wheels.map { centre -> Entity in
                let wheel = try part(scene.wheel)
                wheel.position = SIMD3<Float>(Float(centre[0]), Float(centre[1]), Float(centre[2]))
                machine.addChild(wheel)
                return wheel
            }
            let cranks = try part(scene.cranks)
            cranks.position = SIMD3<Float>(scene.parts.cranks.map { Float($0) })
            machine.addChild(cranks)
            let pedals = try (0..<2).map { _ -> Entity in let p = try part(scene.pedalNode); machine.addChild(p); return p }
            let n = i % bodies.count, body = bodies[n]
            let rider = ModelEntity(mesh: body.mesh, materials: body.materials)
            rider.name = "trail-rider:\(i)"
            rider.components.set(GroundingShadowComponent(castsShadow: true))
            bike.addChild(rider)
            let helmet = try part(scene.helmets[i % scene.helmets.count])
            bike.addChild(helmet)
            light(bike)
            root.addChild(bike)
            bikes.append(Bike(root: bike, machine: machine, wheels: wheels, cranks: cranks, pedals: pedals, helmet: helmet, rider: rider, body: n))
        }
    }

    /// A drawn frame: the bikes where the drive has them, each posed, the rest of the pool hidden.
    func update(_ drawn: [TrailBike]) {
        var seen: Set<Int> = []
        for b in drawn where bikes.indices.contains(b.place) {
            let bike = bikes[b.place], body = bodies[bike.body]
            // (view.js: `bike.group.position.set(r.x, sections.height(r.station, r.offset), r.z)`, `rotation.y = -r.heading`)
            bike.root.transform = Transform(scale: SIMD3(repeating: 1), rotation: simd_quatf(angle: Float(-b.heading), axis: SIMD3(0, 1, 0)),
                                            translation: SIMD3<Float>(Float(b.position.x), Float(b.position.y), Float(b.position.z)))
            // (bikes.js: a thrown rider's body is the tumble's, over the clip's pose at the last phase it rode)
            let riding = CyclistPose.locals(pedal: body.keys, joints: body.skin.header.joints, phase: b.phase)
            let locals = b.fall.map { CyclistPose.fallen(riding, fall: $0) } ?? riding
            var joints = bike.rider.jointTransforms
            if joints.count >= body.joints.count {
                for (j, local) in locals.enumerated() {
                    joints[body.joints[j]] = Transform(scale: SIMD3<Float>(Float(local.scale.x), Float(local.scale.y), Float(local.scale.z)),
                                                       rotation: simd_normalize(simd_quatf(ix: Float(local.turn.x), iy: Float(local.turn.y), iz: Float(local.turn.z), r: Float(local.turn.w))),
                                                       translation: SIMD3<Float>(Float(local.position.x), Float(local.position.y), Float(local.position.z)))
                }
                bike.rider.jointTransforms = joints
            }
            let places = CyclistPose.places(joints: body.skin.header.joints, locals: riding)
            let parts = CyclistPose.parts(scene.parts, phase: b.phase, roll: b.roll, head: places[body.keys.head.joint], point: body.keys.head.point)
            for (wheel, turn) in zip(bike.wheels, parts.wheels) { wheel.orientation = simd_quatf(angle: Float(turn.turn), axis: SIMD3(1, 0, 0)) }
            bike.cranks.orientation = simd_quatf(angle: Float(parts.cranks.turn), axis: SIMD3(1, 0, 0))
            for (pedal, at) in zip(bike.pedals, parts.pedals) { pedal.position = SIMD3<Float>(Float(at.x), Float(at.y), Float(at.z)) }
            if let fall = b.fall {
                // (bikes.js fallen: `machine.rotation.z = ±1.45 * flat`, `machine.position.set(...)`; the helmet where
                // wearHelmet puts it on the tumbling head, turned with it)
                bike.machine.transform = Transform(scale: SIMD3(repeating: 1), rotation: simd_quatf(angle: Float(fall.tilt), axis: SIMD3(0, 0, 1)),
                                                   translation: SIMD3<Float>(Float(fall.machine.x), Float(fall.machine.y), Float(fall.machine.z)))
                bike.helmet.position = SIMD3<Float>(Float(fall.helmet.x), Float(fall.helmet.y), Float(fall.helmet.z))
                let t = fall.helmetTurn
                bike.helmet.orientation = simd_normalize(simd_quatf(ix: Float(t.x), iy: Float(t.y), iz: Float(t.z), r: Float(t.w)))
            } else {
                // (pose: `machine.rotation.z = 0; machine.position.set(0, 0, 0); helmet.quaternion.identity()` once back on)
                bike.machine.transform = .identity
                bike.helmet.position = SIMD3<Float>(Float(parts.helmet.x), Float(parts.helmet.y), Float(parts.helmet.z))
                bike.helmet.orientation = simd_quatf(ix: 0, iy: 0, iz: 0, r: 1)
            }
            if !bike.root.isEnabled { bike.root.isEnabled = true }
            seen.insert(b.place)
        }
        for place in shown.subtracting(seen) { bikes[place].root.isEnabled = false }
        shown = seen
    }
}
