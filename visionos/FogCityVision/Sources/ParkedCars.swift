import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The kerb-parked cars. Which cars stand where, which are in view, each one's distance tier and
/// where a shoved one is are the drive core's (the web game's own parked-car code; the kit's
/// ParkedView keeps the last word of its events), and the models are the game's fleet files as
/// export-scene.mjs wrote them. This only draws: one model a car, made the first time the car
/// comes into view, in the mesh of its tier and its own paint.
/// The web game also lays a soft contact shade under each car within 65 m; here the cars cast
/// the sun's own shadow on the ground instead.
@MainActor
final class ParkedCars {
    /// One file of the scene: a car family's model at one distance tier.
    private struct Prototype {
        let mesh: MeshResource
        let materials: [RealityKit.Material]
        /// The model's node in its file's frame.
        let local: simd_float4x4
        /// The parts that are paint, and each one's own colour in the model (linear).
        let paint: [(part: Int, base: [Float])]
    }

    /// Everything of the parked cars is under this.
    let root = Entity()
    private let cars: [ParkedInfo.Car]
    private let models: [String: SceneManifest.Parked.Model]
    private var view: ParkedView
    private var prototypes: [String: Prototype] = [:]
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
                do {
                    let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(tier.file))
                    let built = try builder.entity(for: file, name: tier.file)
                    var found: ModelEntity?
                    built.forEachModel { if found == nil { found = $0 } }
                    guard let entity = found, let component = entity.model,
                          let node = file.header.nodes.first(where: { $0.name == entity.name }) else {
                        say("nothing to draw in the parked car model \(tier.file)")
                        continue
                    }
                    var paint: [(part: Int, base: [Float])] = []
                    for part in tier.paint where part >= 0 && part < node.parts.count {
                        let material = node.parts[part].material
                        let known = material >= 0 && material < file.header.materials.count
                        paint.append((part: part, base: known ? Array(file.header.materials[material].base.prefix(3)) : [1, 1, 1]))
                    }
                    prototypes[tier.file] = Prototype(mesh: component.mesh, materials: component.materials,
                                                      local: entity.transformMatrix(relativeTo: built), paint: paint)
                } catch {
                    say("could not load the parked car model \(tier.file): \(error)")
                }
            }
        }
    }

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
    private func materials(of file: String, _ prototype: Prototype, tint: String) -> [RealityKit.Material] {
        let key = file + " " + tint
        if let made = painted[key] { return made }
        var out = prototype.materials
        for paint in prototype.paint where paint.part < out.count {
            guard var material = out[paint.part] as? PhysicallyBasedMaterial else { continue }
            let colour = ParkedPaint.tint(tint, over: paint.base)
            material.baseColor.tint = UIColor(red: CGFloat(colour.x), green: CGFloat(colour.y), blue: CGFloat(colour.z), alpha: 1)
            out[paint.part] = material
        }
        painted[key] = out
        return out
    }
}
