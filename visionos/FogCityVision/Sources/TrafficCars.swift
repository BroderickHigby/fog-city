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
    /// One lamp's flare: turned to the eye where its glow stands (its anchor `liftM` out along the
    /// lamp's normal, in the car's frame), its round picture `pullM` nearer the eye, and the step of
    /// light it shows (0: none).
    private struct Flare {
        let holder: Entity
        let quad: ModelEntity
        let at: SIMD3<Double>
        let normal: SIMD3<Double>
        let tail: Bool
        var step = 0
    }
    private struct Car {
        /// Placed where the chassis is; the tiers' models are under it.
        let root: Entity
        var bodies: [String: Body] = [:]
        /// The file whose model shows now.
        var file: String?
        var flares: [Flare] = []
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
    /// A lit lens's colour (the game's, sRGB-encoded as a UIColor takes it) and the glow at full brake.
    private let lampColour: UIColor
    private let lampFull: Double
    /// The lamps' flares (nil when the scene has none, or -lampGlow NO), their round picture's two
    /// sizes and the see-through looks made so far, by role and step of light.
    private let glow: LampGlow?
    private var flareQuads: (tail: MeshResource, head: MeshResource)?
    private var flareLooks: [Bool: [Int: UnlitMaterial]] = [:]
    private var flarePicture: TextureResource?
    /// A flare's light is shown to the nearest of these steps (a material a step, made as needed).
    private static let flareStep = 1.0 / 128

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
        // (a drive that says nothing of lamps lights none: TrafficLamps.shown stays dark while `full` is 0)
        let c = ParkedPaint.tint(info.lamps?.tail ?? "#000000")
        lampColour = UIColor(red: CGFloat(c.x), green: CGFloat(c.y), blue: CGFloat(c.z), alpha: 1)
        lampFull = info.lamps?.full ?? 0
        root.name = "traffic"
        var glow = scene.glow
        if let g = glow {
            do {
                let alpha = [UInt8](try Data(contentsOf: dir.appendingPathComponent(g.picture.file)))
                guard alpha.count == g.picture.width * g.picture.height else { throw CocoaError(.coderInvalidValue) }
                flarePicture = try Self.opacity(alpha, width: g.picture.width, height: g.picture.height)
                flareQuads = (MeshResource.generatePlane(width: Float(g.diameter(tail: true)), height: Float(g.diameter(tail: true))),
                              MeshResource.generatePlane(width: Float(g.diameter(tail: false)), height: Float(g.diameter(tail: false))))
            } catch {
                say("the lamps' flares could not be made (\(g.picture.file)): \(error)")
                glow = nil
            }
        }
        self.glow = glow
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
            if !drawn.flares.isEmpty { flare(car.index, car, eye: eye) }
        }
        for i in inSight.subtracting(seen) { cars[i]?.root.isEnabled = false }
        inSight = seen
    }

    /// Car `i` shows the model of `file` (made now if this is its first time at that tier). Where
    /// that file could not be loaded it keeps the model it shows; false when it has none to show.
    private func show(_ i: Int, file: String) -> Bool {
        var car = cars[i] ?? { let made = makeRoot(i); return Car(root: made, flares: makeFlares(i, on: made)) }()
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
    /// for every tier), hidden until a lamp lights.
    private func makeFlares(_ i: Int, on car: Entity) -> [Flare] {
        guard let g = glow, let quads = flareQuads, let lamps = models[info.cars[i].model]?.lamps else { return [] }
        var out: [Flare] = []
        for (tail, list) in [(true, lamps.tail), (false, lamps.head)] {
            for anchor in list {
                let normal = simd_normalize(anchor.facing)
                let at = anchor.point + normal * g.liftM
                let holder = Entity()
                holder.name = tail ? "stop-flare" : "head-flare"
                holder.position = SIMD3<Float>(Float(at.x), Float(at.y), Float(at.z))
                holder.components.set(BillboardComponent())
                let quad = ModelEntity(mesh: tail ? quads.tail : quads.head, materials: [])
                quad.position = SIMD3(0, 0, Float(g.pullM))
                holder.addChild(quad)
                holder.isEnabled = false
                car.addChild(holder)
                out.append(Flare(holder: holder, quad: quad, at: at, normal: normal, tail: tail))
            }
        }
        return out
    }

    /// A car's flares for this frame (fleet.js update and glow.js's shader): each lamp's level (a
    /// stop lamp's from its lens's glow, a headlamp's the weather's), how squarely it faces the eye,
    /// the weather's gain; shown at the nearest step of light, hidden at none.
    private func flare(_ i: Int, _ car: TrafficCar, eye: SIMD3<Double>) {
        guard let g = glow, var flares = cars[i]?.flares else { return }
        let m = car.pose.chassisMatrix
        let stop = g.stopLevel(lens: car.lamp), head = g.headLevel
        let turn = simd_double3x3(SIMD3<Double>(Double(m.columns.0.x), Double(m.columns.0.y), Double(m.columns.0.z)),
                                  SIMD3<Double>(Double(m.columns.1.x), Double(m.columns.1.y), Double(m.columns.1.z)),
                                  SIMD3<Double>(Double(m.columns.2.x), Double(m.columns.2.y), Double(m.columns.2.z)))
        let origin = SIMD3<Double>(Double(m.columns.3.x), Double(m.columns.3.y), Double(m.columns.3.z))
        var changed = false
        for k in flares.indices {
            let f = flares[k]
            let p = origin + turn * f.at, toEye = eye - p
            let a = g.alpha(level: f.tail ? stop : head, normal: turn * f.normal, toEye: toEye, distance: simd_length(toEye))
            let scale = min(1, a * g.seeThrough(tail: f.tail).scale)
            let step = a > 0 ? max(1, Int((scale / Self.flareStep).rounded())) : 0
            guard step != f.step else { continue }
            if step == 0 {
                f.holder.isEnabled = false
            } else {
                if let look = flareLook(tail: f.tail, step: step) { f.quad.model?.materials = [look] }
                f.holder.isEnabled = true
            }
            flares[k].step = step
            changed = true
        }
        if changed { cars[i]?.flares = flares }
    }

    /// The see-through look of a flare at a step of light (made once).
    private func flareLook(tail: Bool, step: Int) -> UnlitMaterial? {
        if let made = flareLooks[tail]?[step] { return made }
        guard let g = glow, let picture = flarePicture else { return nil }
        let see = g.seeThrough(tail: tail)
        var look = UnlitMaterial(color: Self.colour(linear: see.colour))
        look.blending = .transparent(opacity: .init(scale: Float(Double(step) * Self.flareStep), texture: .init(picture)))
        look.faceCulling = .none
        flareLooks[tail, default: [:]][step] = look
        return look
    }

    /// One byte of opacity a texel (top row first) as a picture read raw, every channel carrying it.
    private static func opacity(_ texels: [UInt8], width: Int, height: Int) throws -> TextureResource {
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        for (i, value) in texels.prefix(width * height).enumerated() { for c in 0..<4 { bytes[i * 4 + c] = value } }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else {
            throw CocoaError(.coderInvalidValue)
        }
        return try TextureResource(image: image, options: .init(semantic: .raw))
    }

    /// A linear colour (held to 0...1) as a UIColor (which is sRGB).
    private static func colour(linear c: SIMD3<Double>) -> UIColor {
        func encoded(_ v: Double) -> CGFloat {
            let x = min(1, max(0, v))
            return CGFloat(x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1 / 2.4) - 0.055)
        }
        return UIColor(red: encoded(c.x), green: encoded(c.y), blue: encoded(c.z), alpha: 1)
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
