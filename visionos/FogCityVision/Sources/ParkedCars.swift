import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// One whole-car file of the scene as it is drawn: a car family's model at one distance tier, in
/// the finish the game gives parked cars (export-scene.mjs wholeCar). The parked fleet draws its
/// cars from these, and the neighbourhood's kerb cars nearest the cab are drawn whole from the
/// same ones (KerbWholeCars).
@MainActor
struct WholeCarModel {
    let mesh: MeshResource
    let materials: [RealityKit.Material]
    /// The model's node in its file's frame.
    let local: simd_float4x4
    /// The parts that are paint, and each one's own colour in the model (linear).
    let paint: [(part: Int, base: [Float])]

    /// The model in the file `name` of `dir`, whose parts `parts` take a car's colour. Nil, with a
    /// line said, when it cannot be read or has nothing to draw.
    static func load(_ name: String, paint parts: [Int], dir: URL, builder: FCMeshBuilder) -> WholeCarModel? {
        do {
            let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(name))
            let built = try builder.entity(for: file, name: name)
            var found: ModelEntity?
            built.forEachModel { if found == nil { found = $0 } }
            guard let entity = found, let component = entity.model,
                  let node = file.header.nodes.first(where: { $0.name == entity.name }) else {
                say("nothing to draw in the parked car model \(name)")
                return nil
            }
            var paint: [(part: Int, base: [Float])] = []
            for part in parts where part >= 0 && part < node.parts.count {
                let material = node.parts[part].material
                let known = material >= 0 && material < file.header.materials.count
                paint.append((part: part, base: known ? Array(file.header.materials[material].base.prefix(3)) : [1, 1, 1]))
            }
            return WholeCarModel(mesh: component.mesh, materials: component.materials, local: entity.transformMatrix(relativeTo: built), paint: paint)
        } catch {
            say("could not load the parked car model \(name): \(error)")
            return nil
        }
    }

    /// The model's materials with its paint parts in a car's colour: `colour` gives, for a part
    /// whose own colour is `base` (linear), the colour it shows, sRGB-encoded as a UIColor takes it.
    func materials(painted colour: ([Float]) -> SIMD3<Float>) -> [RealityKit.Material] {
        var out = materials
        for own in paint where own.part < out.count {
            guard var material = out[own.part] as? PhysicallyBasedMaterial else { continue }
            let c = colour(own.base)
            material.baseColor.tint = UIColor(red: CGFloat(c.x), green: CGFloat(c.y), blue: CGFloat(c.z), alpha: 1)
            out[own.part] = material
        }
        return out
    }
}

/// The kerb-parked cars. Which cars stand where, which are in view, each one's distance tier and
/// where a shoved one is are the drive core's (the web game's own parked-car code; the kit's
/// ParkedView keeps the last word of its events), and the models are the game's fleet files as
/// export-scene.mjs wrote them. This only draws: one model a car, made the first time the car
/// comes into view, in the mesh of its tier and its own paint.
/// The web game also lays a soft contact shade under each car within 65 m; here the cars cast
/// the sun's own shadow on the ground instead.
@MainActor
final class ParkedCars {
    /// Everything of the parked cars is under this.
    let root = Entity()
    private let cars: [ParkedInfo.Car]
    private let models: [String: SceneManifest.Parked.Model]
    private var view: ParkedView
    /// The scene's files drawn so far: a car family's model at one distance tier each.
    private var prototypes: [String: WholeCarModel] = [:]
    /// A file's materials in a car's paint, by file and tint: cars of one family and colour share them.
    private var painted: [String: [RealityKit.Material]] = [:]
    /// The cars drawn so far, and the file each one's mesh is from.
    private var drawn: [Int: (entity: ModelEntity, file: String)] = [:]
    private let light: (Entity) -> Void

    var count: Int { cars.count }
    var files: Int { prototypes.count }
    /// How many cars are in view now.
    var shown: Int { view.tiers.count }

    /// `scene`: the models scene.json names, in `dir`. `light`: lights a new entity as the rest of the world is lit.
    init(info: ParkedInfo, scene: SceneManifest.Parked, dir: URL, light: @escaping (Entity) -> Void) {
        cars = info.cars
        models = scene.models
        view = ParkedView(info)
        self.light = light
        root.name = "parked"
        let builder = FCMeshBuilder()
        for family in Set(info.cars.map(\.model)).sorted() {
            guard let model = scene.models[family] else {
                say("no model for the parked \(family)")
                continue
            }
            for tier in [model.mid, model.far] where prototypes[tier.file] == nil {
                prototypes[tier.file] = WholeCarModel.load(tier.file, paint: tier.paint, dir: dir, builder: builder)
            }
        }
    }

    /// The scene's file `file` as these cars draw it, where one of them is drawn from it (the
    /// kerb cars drawn whole use the same models).
    func model(file: String) -> WholeCarModel? { prototypes[file] }

    /// A frame's events from the drive: the cars they bring into view are shown, each in the model
    /// of its tier; those that left it are hidden; a shoved car, or one a new drive stood at its
    /// kerb again, is placed where it is now.
    func apply(_ events: [DriveEvent]) {
        let changes = view.apply(events)
        guard !changes.isEmpty else { return }
        for i in changes.hide { drawn[i]?.entity.isEnabled = false }
        for (i, tier) in changes.show { show(i, tier: tier) }
        for i in changes.moved { place(i) }
    }

    private func show(_ i: Int, tier: Int) {
        guard i >= 0, i < cars.count, let model = models[cars[i].model] else { return }
        let file = model.drawn(at: tier).file
        guard let prototype = prototypes[file] else { return }
        if let car = drawn[i] {
            if car.file != file {
                car.entity.model = ModelComponent(mesh: prototype.mesh, materials: materials(of: file, prototype, tint: cars[i].tint))
                drawn[i] = (entity: car.entity, file: file)
                place(i)
            }
            if !car.entity.isEnabled { car.entity.isEnabled = true }
            return
        }
        let entity = ModelEntity(mesh: prototype.mesh, materials: materials(of: file, prototype, tint: cars[i].tint))
        entity.name = cars[i].id
        entity.components.set(GroundingShadowComponent(castsShadow: true))
        light(entity)
        root.addChild(entity)
        drawn[i] = (entity: entity, file: file)
        place(i)
    }

    /// A car where the drive says it is (the chassis as the web game places it, parked-view.js placeVehicle).
    private func place(_ i: Int) {
        guard let car = drawn[i], let prototype = prototypes[car.file] else { return }
        car.entity.transform = Transform(matrix: view.pose(of: i).chassisMatrix * prototype.local)
    }

    /// A file's materials with its paint parts in a car's colour (ParkedPaint: the game multiplies the part's own colour by the car's).
    private func materials(of file: String, _ prototype: WholeCarModel, tint: String) -> [RealityKit.Material] {
        let key = file + " " + tint
        if let made = painted[key] { return made }
        let out = prototype.materials(painted: { ParkedPaint.tint(tint, over: $0) })
        painted[key] = out
        return out
    }
}
