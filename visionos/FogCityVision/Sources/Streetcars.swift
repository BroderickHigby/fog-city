import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The F line's two streetcars in the Embarcadero's median, drawn as the web game's
/// waterfront/streetcar/index.js draws them: the PCC car's body (paint, glass, metal and lamps) and
/// its cabin's seats and rails within 70 m of the viewer, eight folding door leaves swung open on
/// the platform side while the car stands at a terminal, and its leg's destination sign at both
/// ends. The model is the game's own (streetcar.fcm: export-scene.mjs exportStreetcar runs
/// model.js and cabin/furnish.js; the signs are model.js's canvases); where each car is comes from
/// the drive (StreetcarPose after each tick), placed as index.js places it. This only draws.
@MainActor
final class Streetcars {
    /// Everything of the streetcars is under this.
    let root = Entity()
    private let info: StreetcarInfo
    private let scene: SceneManifest.Streetcars
    private struct Car {
        let root: Entity
        let cabin: Entity
        /// Each door leaf with its door's jambs and side, and which leaf it is.
        let leaves: [(entity: Entity, z0: Double, z1: Double, side: Double, leaf: Int)]
        /// The car's signs for each leg (by its place in StreetcarInfo.legs), both ends.
        let signs: [[Entity]]
        var open = -1.0
        var leg = -1
    }
    private var cars: [Car] = []

    /// `scene`: the model scene.json names, in `dir`. `info`: the drive's streetcars. `light`:
    /// lights a new entity as the rest of the world is lit (the signs and lamps are unlit, as the game's are).
    init(scene: SceneManifest.Streetcars, info: StreetcarInfo, dir: URL, light: (Entity) -> Void) throws {
        self.info = info
        self.scene = scene
        root.name = "streetcars"
        let tree = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "streetcar")
        func take(_ name: String) -> Entity? {
            guard let node = tree.findEntity(named: name) else {
                say("the streetcar model has no \(name): export the scene again")
                return nil
            }
            node.removeFromParent()
            return node
        }
        guard let body = take("body"), let cabin = take("cabin"), let door = take("door") else { return }
        body.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
        light(body)
        light(cabin)
        light(door)
        let signModels: [Entity?] = info.legs.map { leg in scene.sign.nodes[leg.id].flatMap { take($0) } }
        let doors = scene.doors.filter { $0.count >= 3 }
        for id in info.cars {
            let car = Entity()
            car.name = "streetcar-\(id)"
            car.isEnabled = false
            car.addChild(body.clone(recursive: true))
            let seats = cabin.clone(recursive: true)
            seats.isEnabled = false
            car.addChild(seats)
            var leaves: [(entity: Entity, z0: Double, z1: Double, side: Double, leaf: Int)] = []
            for d in doors {
                for leaf in 0...1 {
                    let e = door.clone(recursive: true)
                    car.addChild(e)
                    leaves.append((e, d[0], d[1], d[2], leaf))
                }
            }
            let signs: [[Entity]] = signModels.map { model in
                guard let model else { return [] }
                return [-1, 1].map { end in
                    let e = model.clone(recursive: true)
                    e.transform = Transform(matrix: StreetcarPose.sign(end: end, y: scene.sign.y, z: scene.sign.z))
                    e.isEnabled = false
                    car.addChild(e)
                    return e
                }
            }
            root.addChild(car)
            cars.append(Car(root: car, cabin: seats, leaves: leaves, signs: signs))
        }
    }

    /// A drawn frame: the cars where the drive has them, seen by a viewer at `viewer` (the eye, in
    /// the game's coordinates).
    func update(_ poses: [StreetcarPose], viewer: SIMD3<Double>) {
        // (index.js view(): the cars only while the viewer is near the line)
        let shown = info.shown(x: viewer.x, z: viewer.z)
        if root.isEnabled != shown { root.isEnabled = shown }
        guard shown else { return }
        for i in cars.indices {
            guard i < poses.count else {
                if cars[i].root.isEnabled { cars[i].root.isEnabled = false }
                continue
            }
            let pose = poses[i]
            cars[i].root.transform = Transform(matrix: pose.matrix)
            if !cars[i].root.isEnabled { cars[i].root.isEnabled = true }
            // (index.js draw(): the cabin within CABIN_M of the viewer)
            let near = pose.within(info.view.cabinM, x: viewer.x, z: viewer.z)
            if cars[i].cabin.isEnabled != near { cars[i].cabin.isEnabled = near }
            if pose.open != cars[i].open {
                cars[i].open = pose.open
                for leaf in cars[i].leaves {
                    leaf.entity.transform = Transform(matrix: StreetcarPose.doorLeaf(z0: leaf.z0, z1: leaf.z1, side: leaf.side, leaf: leaf.leaf,
                                                                                     open: pose.open, halfWidth: scene.halfWidth, doors: info.doors))
                }
            }
            if pose.leg != cars[i].leg {
                cars[i].leg = pose.leg
                for (leg, signs) in cars[i].signs.enumerated() {
                    for sign in signs where sign.isEnabled != (leg == pose.leg) { sign.isEnabled = leg == pose.leg }
                }
            }
        }
    }
}
