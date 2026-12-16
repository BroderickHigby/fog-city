import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The neighbourhood's kerb cars nearest the cab, drawn whole. The web game draws the kerb cars
/// nearest its camera from its fleet's own car models in place of the box car of its kit
/// (waterfront/street-life/real-cars.js). Which cars those are is the drive core's to say (the
/// game's own range and count; the kit's KerbWholeView keeps the last word of its "kerbWhole"
/// events), and so is where each lies. The models are the game's fleet files as export-scene.mjs
/// wrote them for the parked fleet, which is the same car in the same finish; one already loaded
/// for the parked cars is shared. This only draws: a car's model is made when the car is first
/// whole, in the car's own paint, fitted to its parking space as the game fits it, and dropped
/// when it is whole no longer. Taking a car's triangles out of the scenery's mesh while its
/// model stands in for them, and putting them back, is the session's (DriveSession.swapWhole).
/// The web game also lays a soft contact shade under each; here the cars cast the sun's own
/// shadow on the ground instead, as the parked fleet's do.
@MainActor
final class KerbWholeCars {
    /// A kit body's model, and the model's own size (SceneManifest.Kerb.Model).
    private struct Body {
        let model: WholeCarModel
        let file: String
        let length: Double
        let low: Double
        let triangles: Int
    }

    /// Everything of the whole kerb cars is under this.
    let root = Entity()
    private let cars: [KerbInfo.Car]
    private let whole: KerbInfo.Whole
    /// By kit body (KerbInfo.Car.type).
    private var bodies: [String: Body] = [:]
    /// A file's materials in a car's paint, by file and paint: cars of one body and colour share them.
    private var painted: [String: [RealityKit.Material]] = [:]
    /// The cars drawn whole now, by their place in the drive's list.
    private var drawn: [Int: ModelEntity] = [:]
    private let light: (Entity) -> Void

    /// How many bodies have a model.
    var files: Int { bodies.count }
    /// How many cars are whole now, and the triangles of their models.
    var shown: Int { drawn.count }
    var triangles: Int { drawn.keys.reduce(0) { $0 + (bodies[cars[$1].type]?.triangles ?? 0) } }
    /// The most the drive ever asks for at once.
    var most: Int { whole.most }

    /// `scene`: the models scene.json names, in `dir`; `shared`: the parked fleet, which may have
    /// loaded the same files. `light`: lights a new entity as the rest of the world is lit.
    /// Nil when the drive does not choose whole cars.
    init?(info: KerbInfo, scene: SceneManifest.Kerb, dir: URL, shared: ParkedCars?, light: @escaping (Entity) -> Void) {
        guard let whole = info.whole else { return nil }
        cars = info.cars
        self.whole = whole
        self.light = light
        root.name = "kerb-whole"
        let builder = FCMeshBuilder()
        for type in Set(info.cars.map(\.type)).sorted() {
            guard whole.models[type] != nil, let model = scene.models[type] else {
                say("no whole model for the kerb cars' \(type): they stay as the scenery draws them")
                continue
            }
            guard let made = shared?.model(file: model.file) ?? WholeCarModel.load(model.file, paint: model.paint, dir: dir, builder: builder) else { continue }
            bodies[type] = Body(model: made, file: model.file, length: model.length, low: model.low, triangles: model.triangles)
        }
    }

    /// Whether car `i` has a model to be drawn whole from.
    func canDraw(_ i: Int) -> Bool {
        i >= 0 && i < cars.count && bodies[cars[i].type] != nil
    }

    /// Whether car `i` is drawn whole now.
    func isShown(_ i: Int) -> Bool {
        drawn[i] != nil
    }

    /// Car `i` is drawn whole from now on, lying at `pose`.
    func show(_ i: Int, at pose: DrivePose) {
        guard canDraw(i), let body = bodies[cars[i].type] else { return }
        if drawn[i] == nil {
            let entity = ModelEntity(mesh: body.model.mesh, materials: materials(of: body, paint: cars[i].paint ?? []))
            entity.name = "whole:" + cars[i].id
            entity.components.set(GroundingShadowComponent(castsShadow: true))
            light(entity)
            root.addChild(entity)
            drawn[i] = entity
        }
        place(i, at: pose)
    }

    /// A whole car where the drive says it lies now (real-cars.js compose: the chassis, the model
    /// fitted in plan to the car's parking space, standing on its wheels).
    func place(_ i: Int, at pose: DrivePose) {
        guard let entity = drawn[i], let body = bodies[cars[i].type] else { return }
        let fit = whole.scale(half: cars[i].half ?? body.length / 2, length: body.length)
        entity.transform = Transform(matrix: pose.wholeCarMatrix(fit: fit, low: body.low) * body.model.local)
    }

    /// Car `i` is whole no longer.
    func hide(_ i: Int) {
        drawn[i]?.removeFromParent()
        drawn[i] = nil
    }

    /// No car is whole (a new drive puts every car back in the scenery).
    func hideAll() {
        for (_, entity) in drawn { entity.removeFromParent() }
        drawn.removeAll()
    }

    /// A body's materials with its paint parts in a car's colour (the game gives each whole car
    /// its kerb plan's paint on the body: real-cars.js show, `setColorAt` on the paint mesh).
    private func materials(of body: Body, paint: [Double]) -> [RealityKit.Material] {
        let key = body.file + " " + paint.map { String(format: "%.4f", $0) }.joined(separator: ",")
        if let made = painted[key] { return made }
        let out = body.model.materials(painted: { ParkedPaint.tint(linear: paint, over: $0) })
        painted[key] = out
        return out
    }
}
