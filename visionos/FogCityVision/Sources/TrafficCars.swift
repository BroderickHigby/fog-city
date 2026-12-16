import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The street's moving traffic. Which cars are in sight of the cab, each one's distance tier and
/// where its chassis is are the drive core's (the web game's own traffic code, told as
/// waterfront/traffic-view.js draws it; the kit mixes the poses between two ticks), and the models
/// are the game's fleet files as export-scene.mjs wrote them. This only draws: a car's model is
/// made the first time the car comes into sight at that tier, in the car's own paint, its wheels
/// turning by the way it goes and its front pair pointing as it steers.
/// The web game also lights each car's lamps (its brake lights, its headlights at dusk); not here yet.
@MainActor
final class TrafficCars {
    /// One file of the scene: a car family's model at one distance tier, as the tree its file holds.
    private struct Prototype {
        let tree: Entity
        let paint: [SceneManifest.Traffic.Paint]
        let wheels: [SceneManifest.Cab.Wheel]
    }
    /// A car's model at one tier, and its wheels as they rest in it.
    private struct Body {
        let entity: Entity
        let wheels: [(entity: Entity, rest: Transform, steer: Bool)]
    }
    private struct Car {
        /// Placed where the chassis is; the tiers' models are under it.
        let root: Entity
        var bodies: [String: Body] = [:]
        /// The file whose model shows now.
        var file: String?
    }

    /// Everything of the traffic is under this.
    let root = Entity()
    private let info: TrafficInfo
    private let models: [String: SceneManifest.Traffic.Model]
    private var prototypes: [String: Prototype] = [:]
    /// A paint part's material in a car's colour, by file, node, part and colour: cars of one family and colour share it.
    private var painted: [String: RealityKit.Material] = [:]
    /// The cars drawn so far, by their place in the drive's list, and those in sight now.
    private var cars: [Int: Car] = [:]
    private var inSight: Set<Int> = []
    private var wheels: TrafficWheels
    private let light: (Entity) -> Void

    var count: Int { info.cars.count }
    var files: Int { prototypes.count }
    /// How many cars are in sight now.
    var shown: Int { inSight.count }

    /// `scene`: the models scene.json names, in `dir`. `light`: lights a new entity as the rest of the world is lit.
    init(info: TrafficInfo, scene: SceneManifest.Traffic, dir: URL, light: @escaping (Entity) -> Void) {
        self.info = info
        models = scene.models
        wheels = TrafficWheels(info)
        self.light = light
        root.name = "traffic"
        let builder = FCMeshBuilder()
        for family in Set(info.cars.map(\.model)).sorted() {
            guard let model = scene.models[family] else {
                say("no model for the traffic's \(family)")
                continue
            }
            for tier in [model.mid, model.far] where prototypes[tier.file] == nil {
                do {
                    let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(tier.file))
                    let tree = try builder.entity(for: file, name: tier.file)
                    tree.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
                    prototypes[tier.file] = Prototype(tree: tree, paint: tier.paint, wheels: tier.wheels)
                } catch {
                    say("could not load the traffic car model \(tier.file): \(error)")
                }
            }
        }
    }

    /// A drawn frame: the cars in sight where the drive has them, each in the model of its tier,
    /// and the rest hidden. `dt`: the frame's seconds while the drive runs (0 while it is held),
    /// which turn the wheels.
    func update(_ list: [TrafficCar], dt: Double) {
        wheels.turn(list, dt: dt)
        var seen: Set<Int> = []
        for car in list where car.index >= 0 && car.index < info.cars.count {
            guard let model = models[info.cars[car.index].model], show(car.index, file: model.drawn(at: car.tier).file),
                  let drawn = cars[car.index], let file = drawn.file, let body = drawn.bodies[file] else { continue }
            seen.insert(car.index)
            // (the chassis as the web game places it, traffic-view.js placeVehicle: no springs)
            drawn.root.transform = Transform(matrix: car.pose.chassisMatrix)
            // (traffic-view.js update: each wheel YXZ, about its axle by the way gone, the front pair by the steering)
            let roll = simd_quatf(angle: Float(wheels.roll(of: car.index)), axis: SIMD3(1, 0, 0))
            let yaw = simd_quatf(angle: Float(TrafficWheels.yaw(steer: car.pose[.steer])), axis: SIMD3(0, 1, 0))
            for wheel in body.wheels {
                var t = wheel.rest
                t.rotation = wheel.steer ? yaw * wheel.rest.rotation * roll : wheel.rest.rotation * roll
                wheel.entity.transform = t
            }
        }
        for i in inSight.subtracting(seen) { cars[i]?.root.isEnabled = false }
        inSight = seen
    }

    /// Car `i` shows the model of `file` (made now if this is its first time at that tier). Where
    /// that file could not be loaded it keeps the model it shows; false when it has none to show.
    private func show(_ i: Int, file: String) -> Bool {
        var car = cars[i] ?? Car(root: makeRoot(i))
        defer { cars[i] = car }
        if car.bodies[file] == nil, let prototype = prototypes[file] {
            let entity = prototype.tree.clone(recursive: true)
            paint(entity, prototype, file: file, colour: info.cars[i].paint)
            light(entity)
            entity.isEnabled = false
            car.root.addChild(entity)
            var turning: [(entity: Entity, rest: Transform, steer: Bool)] = []
            for w in prototype.wheels {
                if let e = entity.findEntity(named: w.node) { turning.append((entity: e, rest: e.transform, steer: w.steer)) }
            }
            car.bodies[file] = Body(entity: entity, wheels: turning)
        }
        if let body = car.bodies[file], car.file != file {
            if let old = car.file { car.bodies[old]?.entity.isEnabled = false }
            body.entity.isEnabled = true
            car.file = file
        }
        guard car.file != nil else { return false }
        if !car.root.isEnabled { car.root.isEnabled = true }
        return true
    }

    private func makeRoot(_ i: Int) -> Entity {
        let entity = Entity()
        entity.name = "traffic:" + info.cars[i].id
        root.addChild(entity)
        return entity
    }

    /// A car's colour on its model's paint parts (traffic-view.js buildCar: the paint material in
    /// the fleet's finish, its colour set to the car's own).
    private func paint(_ entity: Entity, _ prototype: Prototype, file: String, colour: String) {
        for spot in prototype.paint {
            guard let node = entity.findEntity(named: spot.node) as? ModelEntity, var component = node.model,
                  spot.part >= 0, spot.part < component.materials.count else { continue }
            let key = "\(file) \(spot.node) \(spot.part) \(colour)"
            if let made = painted[key] {
                component.materials[spot.part] = made
            } else if var material = component.materials[spot.part] as? PhysicallyBasedMaterial {
                let c = ParkedPaint.tint(colour)
                material.baseColor.tint = UIColor(red: CGFloat(c.x), green: CGFloat(c.y), blue: CGFloat(c.z), alpha: 1)
                painted[key] = material
                component.materials[spot.part] = material
            } else {
                continue
            }
            node.model = component
        }
    }
}
