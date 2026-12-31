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
/// turning by the way it goes and its front pair pointing as it steers, its stop lamps' lenses
/// glowing as brightly as the drive says (the game's own lamp rule: lit while a car brakes or
/// stands), and the soft flare the game draws round each lit lamp (LampGlow: a red glow round the
/// stop lamps as the car brakes, a faint one round the headlamps, which the game's clear afternoon
/// lights at a tenth), turned to the eye. The web game's lens pattern is not here, nor its
/// headlamps' own glow (their lenses stay as the file has them).
@MainActor
final class TrafficCars {
    /// One file of the scene: a car family's model at one distance tier, as the tree its file holds.
    private struct Prototype {
        let tree: Entity
        let paint: [SceneManifest.Traffic.Paint]
        let tail: [SceneManifest.Traffic.Paint]
        let wheels: [SceneManifest.Cab.Wheel]
    }
    /// A car's model at one tier, its wheels as they rest in it, and its stop lamps' lenses: each
    /// a part of a node, with the part's material as the file has it (the lamp dark).
    private struct Body {
        let entity: Entity
        let wheels: [(entity: Entity, rest: Transform, steer: Bool)]
        let lenses: [(node: ModelEntity, part: Int, dark: PhysicallyBasedMaterial)]
        /// The glow its lenses show now (TrafficLamps.shown).
        var glow = 0.0
    }
    private struct Car {
        /// Placed where the chassis is; the tiers' models are under it.
        let root: Entity
        var bodies: [String: Body] = [:]
        /// The file whose model shows now.
        var file: String?
        /// The flares round its lamps (its family's stop lamps first, then its headlamps).
        var flares: LampFlareSet?
        /// How many of them are stop lamps'.
        var tails = 0
    }

    /// Everything of the traffic is under this.
    let root = Entity()
    private let info: TrafficInfo
    private let models: [String: SceneManifest.Traffic.Model]
    private var prototypes: [String: Prototype] = [:]
    /// A paint part's material in a car's colour, by file, node, part and colour: cars of one family and colour share it.
    private var painted: [String: RealityKit.Material] = [:]
    /// Cars lent to the getaway, painted another colour while lent (linear red, green, blue by index).
    private var repainted: [Int: [Double]] = [:]
    /// The cars drawn so far, by their place in the drive's list, and those in sight now.
    private var cars: [Int: Car] = [:]
    private var inSight: Set<Int> = []
    private var wheels: TrafficWheels
    private let light: (Entity) -> Void
    /// A lit lens's colour (the game's, sRGB-encoded as a UIColor takes it) and the glow at full brake.
    private let lampColour: UIColor
    private let lampFull: Double
    /// The lamps' flares' picture, squares and looks (nil when the scene has none, or -lampGlow NO).
    private let flareLooks: LampFlareLooks?

    var count: Int { info.cars.count }
    var files: Int { prototypes.count }
    /// How many cars are in sight now.
    var shown: Int { inSight.count }

    /// `scene`: the models scene.json names, in `dir`. `light`: lights a new entity as the rest of the
    /// world is lit. `flares`: the lamps' flares' looks (nil: none).
    init(info: TrafficInfo, scene: SceneManifest.Traffic, dir: URL, flares: LampFlareLooks?, light: @escaping (Entity) -> Void) {
        self.info = info
        models = scene.models
        wheels = TrafficWheels(info)
        self.light = light
        // (a drive that says nothing of lamps lights none: TrafficLamps.shown stays dark while `full` is 0)
        let c = ParkedPaint.tint(info.lamps?.tail ?? "#000000")
        lampColour = UIColor(red: CGFloat(c.x), green: CGFloat(c.y), blue: CGFloat(c.z), alpha: 1)
        lampFull = info.lamps?.full ?? 0
        root.name = "traffic"
        flareLooks = flares
        let builder = FCMeshBuilder()
        for family in Set(info.cars.map(\.model)).sorted() {
            guard let model = scene.models[family] else {
                say("no model for the traffic's \(family)")
                continue
            }
            for tier in model.tiers where prototypes[tier.file] == nil {
                do {
                    let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(tier.file))
                    let tree = try builder.entity(for: file, name: tier.file)
                    tree.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
                    prototypes[tier.file] = Prototype(tree: tree, paint: tier.paint, tail: tier.tail ?? [], wheels: tier.wheels)
                } catch {
                    say("could not load the traffic car model \(tier.file): \(error)")
                }
            }
        }
    }

    /// A drawn frame: the cars in sight where the drive has them, each in the model of its tier,
    /// and the rest hidden. `dt`: the frame's seconds while the drive runs (0 while it is held),
    /// which turn the wheels.
    func update(_ list: [TrafficCar], dt: Double, eye: SIMD3<Double>) {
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
            // (traffic-view.js update: lamps.update, the lens glowing by the car's brake)
            let glow = TrafficLamps.shown(body.glow, now: car.lamp, full: lampFull)
            if glow != body.glow {
                glowLenses(body, glow)
                cars[car.index]?.bodies[file]?.glow = glow
            }
            if let looks = flareLooks, var flares = drawn.flares, !flares.isEmpty {
                // (fleet.js update: a stop lamp's level from its brake, read back from the lens's glow; a headlamp's the weather's)
                let stop = looks.glow.stopLevel(lens: car.lamp), head = looks.glow.headLevel, stops = drawn.tails
                flares.update(matrix: car.pose.chassisMatrix, eye: eye, looks: looks) { $0 < stops ? stop : head }
                cars[car.index]?.flares = flares
            }
        }
        for i in inSight.subtracting(seen) { cars[i]?.root.isEnabled = false }
        inSight = seen
    }

    /// Car `i` shows the model of `file` (made now if this is its first time at that tier). Where
    /// that file could not be loaded it keeps the model it shows; false when it has none to show.
    private func show(_ i: Int, file: String) -> Bool {
        var car: Car
        if let had = cars[i] {
            car = had
        } else {
            let made = makeRoot(i)
            car = Car(root: made, flares: makeFlares(i, on: made), tails: stopFlares(i))
        }
        defer { cars[i] = car }
        if car.bodies[file] == nil, let prototype = prototypes[file] {
            let entity = prototype.tree.clone(recursive: true)
            paint(entity, prototype, file: file, colour: info.cars[i].paint, linear: repainted[i])
            light(entity)
            entity.isEnabled = false
            car.root.addChild(entity)
            var turning: [(entity: Entity, rest: Transform, steer: Bool)] = []
            for w in prototype.wheels {
                if let e = entity.findEntity(named: w.node) { turning.append((entity: e, rest: e.transform, steer: w.steer)) }
            }
            var lenses: [(node: ModelEntity, part: Int, dark: PhysicallyBasedMaterial)] = []
            for spot in prototype.tail {
                if let node = entity.findEntity(named: spot.node) as? ModelEntity, let materials = node.model?.materials,
                   spot.part >= 0, spot.part < materials.count, let dark = materials[spot.part] as? PhysicallyBasedMaterial {
                    lenses.append((node: node, part: spot.part, dark: dark))
                }
            }
            car.bodies[file] = Body(entity: entity, wheels: turning, lenses: lenses)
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

    /// A body's stop lamp lenses at `glow` (traffic-view.js buildCar and fleet.js: each lens its
    /// own material, glowing in the lamp's colour by `emissiveIntensity`; dark, the file's own).
    private func glowLenses(_ body: Body, _ glow: Double) {
        for lens in body.lenses {
            guard var component = lens.node.model, lens.part < component.materials.count else { continue }
            if glow > 0 {
                var lit = lens.dark
                lit.emissiveColor = .init(color: lampColour)
                lit.emissiveIntensity = Float(glow)
                component.materials[lens.part] = lit
            } else {
                component.materials[lens.part] = lens.dark
            }
            lens.node.model = component
        }
    }

    private func makeRoot(_ i: Int) -> Entity {
        let entity = Entity()
        entity.name = "traffic:" + info.cars[i].id
        root.addChild(entity)
        return entity
    }

    /// The flares round a new car's lamps (fleet.js adopt: each anchor of the family's middle model,
    /// for every tier, `liftM` out along its lamp's normal), hidden until a lamp lights.
    private func makeFlares(_ i: Int, on car: Entity) -> LampFlareSet? {
        guard let looks = flareLooks, let lamps = models[info.cars[i].model]?.lamps else { return nil }
        let g = looks.glow
        let light = { (c: [Double]) in c.count >= 3 ? SIMD3(c[0], c[1], c[2]) : SIMD3<Double>(1, 1, 1) }
        var anchors: [(at: SIMD3<Double>, normal: SIMD3<Double>, light: SIMD3<Double>, size: Double, name: String)] = []
        for (tail, list) in [(true, lamps.tail), (false, lamps.head)] {
            for anchor in list {
                let normal = simd_length(anchor.facing) > 0 ? simd_normalize(anchor.facing) : SIMD3(0, 0, 1)
                anchors.append((at: anchor.point + normal * g.liftM, normal: normal, light: light(tail ? g.colours.tail : g.colours.head),
                                size: tail ? g.size.tail : g.size.head, name: tail ? "stop-flare" : "head-flare"))
            }
        }
        return LampFlareSet(anchors, on: car, looks: looks)
    }

    /// How many of a car's flares are its stop lamps' (they come first).
    private func stopFlares(_ i: Int) -> Int { models[info.cars[i].model]?.lamps?.tail.count ?? 0 }

    /// The getaway's hunters (missions/chase/index.js: a lent car painted PAINT, '#0a0b0d', and its own colour back when it is
    /// let go): the paint of each lent car by its index, in linear light (GetawayThings.paints); a car no longer in it gets its own.
    func repaint(_ paints: [Int: SIMD3<Double>]) {
        var now: [Int: [Double]] = [:]
        for (i, c) in paints where i >= 0 && i < info.cars.count { now[i] = [c.x, c.y, c.z] }
        guard now != repainted else { return }
        let changed = Set(now.keys).union(repainted.keys).filter { now[$0] != repainted[$0] }
        repainted = now
        for i in changed {
            guard let car = cars[i] else { continue }
            for (file, body) in car.bodies {
                if let prototype = prototypes[file] { paint(body.entity, prototype, file: file, colour: info.cars[i].paint, linear: now[i]) }
            }
        }
    }

    /// A car's colour on its model's paint parts (traffic-view.js buildCar: the paint material in
    /// the fleet's finish, its colour set to the car's own), over a darker level's own colour.
    private func paint(_ entity: Entity, _ prototype: Prototype, file: String, colour: String, linear: [Double]? = nil) {
        for spot in prototype.paint {
            guard let node = entity.findEntity(named: spot.node) as? ModelEntity, var component = node.model,
                  spot.part >= 0, spot.part < component.materials.count else { continue }
            let key = "\(file) \(spot.node) \(spot.part) \(linear.map { "\($0)" } ?? colour)"
            if let made = painted[key] {
                component.materials[spot.part] = made
            } else if var material = component.materials[spot.part] as? PhysicallyBasedMaterial {
                let shade: [Float] = spot.shade?.map { Float($0) } ?? [1, 1, 1]
                let c = linear.map { ParkedPaint.tint(linear: $0, over: shade) } ?? ParkedPaint.tint(colour, over: shade)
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
