import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The Powell–Hyde cable car line, drawn as the web game's waterfront/cable-car/index.js draws it:
/// the track along the whole line and the two turntables' decks while the viewer is within 1.4 km
/// of the line, each car whole with the route board of its leg within 170 m and as the far car
/// within 1.4 km, and within 140 m its riders, the crews pushing it round on a table or standing by
/// at the table's edge, and the waiting lines. The models are the game's own (cable-car.fcm:
/// export-scene.mjs exportCableCars runs index.js on the whole city's ground; the boards are
/// model.js's canvases, captured from the game); where each car is, where each deck is turned and
/// where the crews stand come from the drive (CableCarPose, CableCarCrew after each tick), and who
/// is drawn is index.js draw()'s rule (CableCarPeople). This only draws.
@MainActor
final class CableCarsView {
    /// Everything of the line is under this.
    let root = Entity()
    private let info: CableCarInfo
    private let scene: SceneManifest.CableCars
    /// Each deck with its table's place (in the order of info.tables, matched by id).
    private var decks: [(entity: Entity, x: Double, y: Double, z: Double)?] = []
    private var deckTurned: [Double] = []
    private struct Car {
        let root: Entity
        let near: Entity
        /// The boards: [outbound, inbound].
        let boards: [Entity?]
        let far: Entity
        var level: CableCarPose.Level = .none
        var inbound: Bool? = nil
    }
    private var cars: [Car] = []
    /// The two figures (standing, seated): the shape, its materials as the file gives them, and
    /// which of them is the clothes' (the other the skin's).
    private struct Figure {
        let model: ModelComponent
        let clothesPart: Int
    }
    private var figures: [Figure?] = [nil, nil]
    /// The people drawn: a pool per figure, each entity with the tints it shows.
    private struct Person {
        let entity: ModelEntity
        var tint: Int
    }
    private var pools: [[Person]] = [[], []]
    private let people = Entity()
    /// The figures' materials tinted, by figure, clothes and skin.
    private var tinted: [Int: [RealityKit.Material]] = [:]
    private let light: (Entity) -> Void
    private(set) var drawnPeople = 0

    /// `scene`: the model scene.json names, in `dir`. `info`: the drive's line. `light`: lights a
    /// new entity as the rest of the world is lit.
    init(scene: SceneManifest.CableCars, info: CableCarInfo, dir: URL, light: @escaping (Entity) -> Void) throws {
        self.info = info
        self.scene = scene
        self.light = light
        root.name = "cable cars"
        let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file))
        let tree = try FCMeshBuilder().entity(for: file, name: "cable-car")
        func take(_ name: String) -> Entity? {
            guard let node = tree.findEntity(named: name) else {
                say("the cable car model has no \(name): export the scene again")
                return nil
            }
            node.removeFromParent()
            return node
        }
        // The track, in the world's coordinates (index.js: it takes shadows, casts none)
        let track = Entity()
        track.name = "cable car track"
        for name in scene.track.nodes {
            guard let cell = take(name) else { continue }
            cell.forEachModel { $0.components.set(DynamicLightShadowComponent(castsShadow: false)) }
            light(cell)
            track.addChild(cell)
        }
        root.addChild(track)
        // The decks, each in its own frame at its table
        for table in info.tables {
            guard let placed = scene.tables.first(where: { $0.id == table.id }), let deck = take(placed.node) else {
                decks.append(nil)
                deckTurned.append(.nan)
                continue
            }
            deck.forEachModel { $0.components.set(DynamicLightShadowComponent(castsShadow: false)) }
            light(deck)
            root.addChild(deck)
            decks.append((entity: deck, x: placed.x, y: placed.y, z: placed.z))
            deckTurned.append(.nan)
        }
        // The cars: whole (paint, metal and glass) with a board for each leg, and far
        guard let near = take(scene.nodes.near), let far = take(scene.nodes.far) else { return }
        near.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
        light(near)
        light(far)
        var boards: [Entity?] = []
        for leg in ["outbound", "inbound"] {
            guard let name = scene.nodes.boards[leg], let board = take(name) else {
                boards.append(nil)
                continue
            }
            board.forEachModel { $0.components.set(DynamicLightShadowComponent(castsShadow: false)) }
            light(board)
            boards.append(board)
        }
        for id in info.cars {
            let car = Entity()
            car.name = "cable car \(id)"
            car.isEnabled = false
            let whole = near.clone(recursive: true)
            whole.isEnabled = false
            car.addChild(whole)
            var signs: [Entity?] = []
            for board in boards {
                guard let board else {
                    signs.append(nil)
                    continue
                }
                let e = board.clone(recursive: true)
                e.isEnabled = false
                car.addChild(e)
                signs.append(e)
            }
            let distant = far.clone(recursive: true)
            distant.isEnabled = false
            car.addChild(distant)
            root.addChild(car)
            cars.append(Car(root: car, near: whole, boards: signs, far: distant))
        }
        // The two figures, and which part of each is the clothes
        for (k, name) in [scene.nodes.stand, scene.nodes.sit].enumerated() {
            guard let node = take(name), let model = (node as? ModelEntity)?.model,
                  let listed = file.header.nodes.first(where: { $0.name == name }) else { continue }
            let clothes = listed.parts.firstIndex { part in
                part.material < file.header.materials.count && file.header.materials[part.material].name.hasSuffix("clothes")
            } ?? 0
            figures[k] = Figure(model: model, clothesPart: clothes)
        }
        people.name = "cable car people"
        root.addChild(people)
    }

    /// A drawn frame: the line, its cars and its people as index.js draw() draws them for a viewer
    /// at `viewer` (the eye, in the game's coordinates), from the cars between their last two ticks
    /// and the decks and crews after the last. `standing`: the park groups drawn now, for the waiting
    /// lines whose real people stand there (CableCarPeople.placed).
    func update(_ poses: [CableCarPose], crew: CableCarCrew, viewer: SIMD3<Double>, standing: Set<Int> = []) {
        // (index.js view(): the whole line only while the viewer is within VIEW_M of its track)
        let shown = info.shown(x: viewer.x, z: viewer.z)
        if root.isEnabled != shown { root.isEnabled = shown }
        guard shown else { return }
        for i in decks.indices {
            guard let deck = decks[i], i < crew.decks.count, crew.decks[i] != deckTurned[i] else { continue }
            deckTurned[i] = crew.decks[i]
            deck.entity.transform = Transform(matrix: crew.deck(i, x: deck.x, y: deck.y, z: deck.z))
        }
        for i in cars.indices {
            let level: CableCarPose.Level = i < poses.count ? poses[i].level(x: viewer.x, z: viewer.z, view: info.view) : CableCarPose.Level.none
            if cars[i].level != level {
                cars[i].level = level
                if cars[i].root.isEnabled != (level != .none) { cars[i].root.isEnabled = level != .none }
                cars[i].near.isEnabled = level == .near
                cars[i].far.isEnabled = level == .far
                cars[i].inbound = nil
            }
            guard level != .none else { continue }
            let pose = poses[i]
            cars[i].root.transform = Transform(matrix: pose.matrix)
            // (a car on a table shows the board of the leg it leaves on once it has turned)
            if level == .near, cars[i].inbound != pose.inbound {
                cars[i].inbound = pose.inbound
                cars[i].boards[0]?.isEnabled = !pose.inbound
                cars[i].boards[1]?.isEnabled = pose.inbound
            } else if level != .near, cars[i].inbound != nil || cars[i].boards.contains(where: { $0?.isEnabled == true }) {
                cars[i].inbound = nil
                for board in cars[i].boards { board?.isEnabled = false }
            }
        }
        place(CableCarPeople.placed(info: info, cars: poses, crew: crew, x: viewer.x, z: viewer.z, standing: standing))
    }

    /// The people index.js draws, each on a figure of its kind tinted by its clothes and skin.
    private func place(_ list: [CableCarPerson]) {
        var used = [0, 0]
        for person in list {
            let k = person.kind.rawValue
            guard let figure = figures[k] else { continue }
            let tint = person.clothes * 64 + person.skin
            let slot = used[k]
            if slot == pools[k].count {
                let entity = ModelEntity()
                var model = figure.model
                model.materials = materials(k, clothes: person.clothes, skin: person.skin)
                entity.model = model
                light(entity)
                people.addChild(entity)
                pools[k].append(Person(entity: entity, tint: tint))
            } else if pools[k][slot].tint != tint {
                if var model = pools[k][slot].entity.model {
                    model.materials = materials(k, clothes: person.clothes, skin: person.skin)
                    pools[k][slot].entity.model = model
                }
                pools[k][slot].tint = tint
            }
            let entity = pools[k][slot].entity
            entity.transform = Transform(matrix: person.matrix)
            if !entity.isEnabled { entity.isEnabled = true }
            used[k] = slot + 1
        }
        for k in 0..<pools.count {
            for person in pools[k].dropFirst(used[k]) where person.entity.isEnabled { person.entity.isEnabled = false }
        }
        drawnPeople = used[0] + used[1]
    }

    /// Figure `kind`'s materials with its clothes part tinted by clothes colour `clothes` and the
    /// skin part by skin colour `skin` (index.js: the instance colour multiplies the figure's
    /// vertex colours, which the parts carry as a palette picture, in linear light).
    private func materials(_ kind: Int, clothes: Int, skin: Int) -> [RealityKit.Material] {
        let key = (kind * 64 + clothes) * 64 + skin
        if let made = tinted[key] { return made }
        guard let figure = figures[kind] else { return [] }
        func colour(_ list: [[Double]], _ i: Int) -> UIColor {
            guard i >= 0, i < list.count, list[i].count >= 3 else { return .white }
            let c = list[i].map { CGFloat(srgbEncoded(Float(min(max($0, 0), 1)))) }
            return UIColor(red: c[0], green: c[1], blue: c[2], alpha: 1)
        }
        var made: [RealityKit.Material] = []
        for (part, material) in figure.model.materials.enumerated() {
            guard var finish = material as? PhysicallyBasedMaterial else {
                made.append(material)
                continue
            }
            finish.baseColor.tint = part == figure.clothesPart ? colour(scene.colours.clothes, clothes) : colour(scene.colours.skin, skin)
            made.append(finish)
        }
        tinted[key] = made
        return made
    }
}
