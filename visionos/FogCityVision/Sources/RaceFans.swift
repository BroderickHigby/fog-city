import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The opening race's fans along the kerbs (waterfront/race/fans-view.js). Who is drawn, where each
/// stands and how each moves are the drive core's (the game's own selection, its fanPose and
/// rig.mjs solvePose, in core/fans.mjs); each fan's look is the cast's record (FansRecord, the
/// game's own lookFor); the pieces each is drawn with are the game's Figures.person, copied line
/// for line in the kit (FanFigure); the shapes are the game's own (the scene's fans.fcm). This
/// only draws.
///
/// The game draws every fan with one instanced mesh a shape, each instance in its look's colour.
/// RealityKit has no colour an instance, so each piece is a model of its own (a fan is about 24),
/// in a material a colour made the first time a piece needs it, kept for a fan while it stays in
/// sight and handed to the next one when it goes. A fan the core did not pose this tick (it poses
/// half of them a tick, by turns) keeps last tick's pieces. One card a slogan, as the game has it:
/// drawn here from the game's canvas recipe (makeCard), held where the core says (holdCard).
/// Not here: the game's skinned bodies for the fans within 25 m (every fan gets the figure), the
/// contact shadow under each (the nearest ground the body's soft shadow instead), and the view's
/// frustum: the core draws the fans all round the eye, which the headset can turn to.
@MainActor
final class RaceFans {
    private struct Piece {
        let entity: ModelEntity
        var part: FanPart
        var material: Int
    }
    @MainActor private final class Slot {
        let root = Entity()
        var pieces: [Piece] = []
        /// The pose last drawn (nil: none yet).
        var drawn: FanInSight?
    }

    /// Every fan and card drawn is under this.
    let root = Entity()
    private let record: FansRecord
    private let looks: [FanLook?]
    private let meshes: [MeshResource]
    private let plain: PhysicallyBasedMaterial
    private let hair: PhysicallyBasedMaterial
    private var materials: [Int: RealityKit.Material] = [:]
    private var slots: [Int: Slot] = [:]
    private var spare: [Slot] = []
    private var cards: [Int: Entity] = [:]
    private var read = -1
    private let light: (Entity) -> Void

    /// How many fans are drawn now, and how many cards they hold.
    private(set) var shown = 0
    private(set) var held = 0
    /// How many fans are drawn in a skinned body now (by the near people), not as figures.
    private(set) var skinned = 0
    /// Models made so far (pieces and cards).
    private(set) var made = 0

    /// `record`: the cast the drive core was handed. `scene`: the scene's entry for the game's
    /// figure shapes, in `dir`. `light`: lights a new entity as the rest of the world is lit.
    init?(record: FansRecord, scene: SceneManifest.Race.Fans, dir: URL, light: @escaping (Entity) -> Void) {
        guard let file = try? FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)),
              let shapes = try? FCMeshBuilder().entity(for: file, name: "fan-shapes") else { return nil }
        let models = FanPart.allCases.map { shapes.findEntity(named: $0.name) as? ModelEntity }
        // (every shape Figures.person may put, or no fans: a fan drawn without a hand is not the game's)
        let meshes = models.compactMap { $0?.model?.mesh }
        guard meshes.count == FanPart.allCases.count,
              let torso = models[FanPart.torso.rawValue]?.model?.materials.first as? PhysicallyBasedMaterial,
              let hairs = models[FanPart.hair0.rawValue]?.model?.materials.first as? PhysicallyBasedMaterial else { return nil }
        self.record = record
        looks = (0..<record.fans.count).map { record.look(of: $0) }
        self.meshes = meshes
        plain = torso
        hair = hairs
        self.light = light
        root.name = "race-fans"
        root.isEnabled = false
    }

    /// This tick's fans (DriveLoop's `fans`, nearest first), when the loop read them (`read`: a
    /// new number each time it reads them). None: the race is not cheering, and nobody is drawn.
    /// `bodies`: those drawn in the game's skinned crowd bodies (DriveLoop's `fanBodies`, drawn by
    /// NearPeople), whose figures are not drawn and whose cards are raised by the body's lift.
    func update(_ fans: [FanInSight], read: Int, bodies: [NearPose] = []) {
        guard read != self.read else { return }
        self.read = read
        guard !fans.isEmpty else { clear(); return }
        if !root.isEnabled { root.isEnabled = true }
        // (fans-view.js: `if (isNear) f.wy += near.draw(f, joints);`, then `if (!isNear || near.coming(m)) figures.person(...)`)
        let lifts = Dictionary(bodies.map { ($0.id - FanSkinned.idBase, $0.lift) }, uniquingKeysWith: { a, _ in a })
        skinned = lifts.count
        var seen: Set<Int> = []
        for fan in fans where fan.fan >= 0 && fan.fan < looks.count && lifts[fan.fan] == nil { seen.insert(fan.fan) }
        for (fan, slot) in slots where !seen.contains(fan) {
            slot.root.isEnabled = false
            slot.drawn = nil
            spare.append(slot)
            slots[fan] = nil
        }
        for fan in fans where seen.contains(fan.fan) {
            guard let look = looks[fan.fan] else { continue }
            let slot = slots[fan.fan] ?? take(fan.fan)
            if let last = slot.drawn, Self.samePose(last, fan) { continue }
            draw(fan, look, in: slot)
        }
        shown = slots.count
        // (fans-view.js: every card hidden, then each holder's card held at their wrists; the core
        // gives each slogan's card to its last holder only)
        var holding: Set<Int> = []
        for fan in fans where fan.card >= 0 && fan.card < record.signs.count {
            guard let card = card(fan.card) else { continue }
            holding.insert(fan.card)
            // (holdCard's `e.wy` is the lifted one for a fan in a body)
            let at = fan.cardAt + SIMD3(0, lifts[fan.fan] ?? 0, 0)
            card.transform = Transform(scale: SIMD3(repeating: 1), rotation: Self.float(fan.cardTurn), translation: Self.float(at))
            if !card.isEnabled { card.isEnabled = true }
        }
        for (sign, card) in cards where !holding.contains(sign) && card.isEnabled { card.isEnabled = false }
        held = holding.count
    }

    /// Nobody drawn (a free drive, a shift, a new race), until the loop reads the fans again.
    func hide() {
        clear()
        read = -1
    }

    /// Nobody drawn: every slot spare, every card down.
    private func clear() {
        for (_, slot) in slots {
            slot.root.isEnabled = false
            slot.drawn = nil
            spare.append(slot)
        }
        slots.removeAll()
        for card in cards.values where card.isEnabled { card.isEnabled = false }
        if root.isEnabled { root.isEnabled = false }
        shown = 0
        held = 0
        skinned = 0
    }

    /// A slot for the fan: a spare one, or a new one.
    private func take(_ fan: Int) -> Slot {
        let slot: Slot
        if let last = spare.popLast() {
            slot = last
        } else {
            slot = Slot()
            root.addChild(slot.root)
        }
        slot.root.name = "fan:\(fan)"
        slot.root.isEnabled = true
        slots[fan] = slot
        return slot
    }

    /// The fan's pieces as Figures.person puts them, each a model in the slot.
    private func draw(_ fan: FanInSight, _ look: FanLook, in slot: Slot) {
        let pieces = FanFigure.pieces(fan, look: look)
        for (i, piece) in pieces.enumerated() {
            let mesh = meshes[piece.part.rawValue]
            let key = piece.colour * 2 + (piece.part.isHair ? 1 : 0)
            if i == slot.pieces.count {
                let entity = ModelEntity(mesh: mesh, materials: [material(key)])
                // (figures.js: the instanced figures cast no shadow; the body's two pieces under it
                // ground it softly, where the game lays a contact shadow under every fan)
                entity.components.set(DynamicLightShadowComponent(castsShadow: false))
                if i < 2 { entity.components.set(GroundingShadowComponent(castsShadow: true)) }
                light(entity)
                slot.root.addChild(entity)
                slot.pieces.append(Piece(entity: entity, part: piece.part, material: key))
                made += 1
            } else {
                var kept = slot.pieces[i]
                if kept.part != piece.part || kept.material != key {
                    if var model = kept.entity.model {
                        model.mesh = mesh
                        model.materials = [material(key)]
                        kept.entity.model = model
                    }
                    kept.part = piece.part
                    kept.material = key
                    slot.pieces[i] = kept
                }
                if !kept.entity.isEnabled { kept.entity.isEnabled = true }
            }
            let placed = piece.placement
            slot.pieces[i].entity.transform = Transform(scale: Self.float(placed.scale), rotation: Self.float(placed.rotation),
                                                        translation: Self.float(placed.translation))
        }
        // (a look with fewer pieces than the slot's last fan: a skirt's second hips, a hair style)
        for i in pieces.count..<max(pieces.count, slot.pieces.count) where slot.pieces[i].entity.isEnabled {
            slot.pieces[i].entity.isEnabled = false
        }
        slot.drawn = fan
    }

    /// The shapes' finish in the look's colour (a place in the record's colours, doubled, plus one
    /// for hair): the game's instance colour multiplies its vertex colours, which the shapes carry
    /// as a palette picture; the tint multiplies it here (in linear light, as the game's does).
    private func material(_ key: Int) -> RealityKit.Material {
        if let made = materials[key] { return made }
        var finish = key & 1 == 1 ? hair : plain
        let index = key >> 1
        if index >= 0, index < record.colours.count, record.colours[index].count >= 3 {
            let c = record.colours[index].map { CGFloat(srgbEncoded(Float(min(max($0, 0), 1)))) }
            finish.baseColor.tint = UIColor(red: c[0], green: c[1], blue: c[2], alpha: 1)
        }
        materials[key] = finish
        return finish
    }

    /// The card of the slogan at `sign` (fans-view.js makeCard: the picture on a plane of the
    /// recipe's size, lifted, and a plain back so the message never reads backwards).
    private func card(_ sign: Int) -> Entity? {
        if let card = cards[sign] { return card }
        let recipe = record.card
        guard recipe.size.count == 2, let image = Self.cardImage(record.signs[sign], paper: recipe.paper(sign: sign), recipe),
              let texture = try? TextureResource(image: image, options: .init(semantic: .color)) else { return nil }
        let plane = MeshResource.generatePlane(width: Float(recipe.size[0]), height: Float(recipe.size[1]))
        // (MeshLambertMaterial: lit, no shine)
        var front = PhysicallyBasedMaterial()
        front.baseColor = .init(tint: .white, texture: .init(texture))
        front.roughness = .init(floatLiteral: 1)
        front.metallic = .init(floatLiteral: 0)
        var back = PhysicallyBasedMaterial()
        back.baseColor = .init(tint: Self.colour(recipe.back))
        back.roughness = .init(floatLiteral: 1)
        back.metallic = .init(floatLiteral: 0)
        let card = Entity()
        card.name = "fan-card:\(sign)"
        let face = ModelEntity(mesh: plane, materials: [front])
        face.position = SIMD3(0, Float(recipe.lift), 0)
        let behind = ModelEntity(mesh: plane, materials: [back])
        behind.transform = Transform(scale: SIMD3(repeating: 1), rotation: simd_quatf(angle: .pi, axis: SIMD3(0, 1, 0)),
                                     translation: SIMD3(0, Float(recipe.lift), 0))
        for side in [face, behind] {
            side.components.set(DynamicLightShadowComponent(castsShadow: false))
            card.addChild(side)
        }
        light(card)
        card.isEnabled = false
        root.addChild(card)
        cards[sign] = card
        made += 2
        return card
    }

    /// makeCard's canvas: the slogan's paper, a border in ink, and each line of the slogan in ink,
    /// centred, its baseline where the recipe puts it, squeezed to the recipe's width when wider
    /// (canvas fillText's maxWidth). The game's font is the page's black sans-serif; here the
    /// system's.
    static func cardImage(_ text: String, paper: String, _ recipe: FansRecord.Card) -> CGImage? {
        guard recipe.canvas.count == 2, recipe.border.count == 4 else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let size = CGSize(width: recipe.canvas[0], height: recipe.canvas[1])
        let weight: UIFont.Weight = recipe.font.weight >= 900 ? .black : recipe.font.weight >= 800 ? .heavy : recipe.font.weight >= 700 ? .bold : .regular
        let font = UIFont.systemFont(ofSize: recipe.font.px, weight: weight)
        let ink = colour(recipe.ink)
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            let g = context.cgContext
            g.setFillColor(colour(paper).cgColor)
            g.fill(CGRect(origin: .zero, size: size))
            g.setStrokeColor(ink.cgColor)
            g.setLineWidth(recipe.line)
            g.stroke(CGRect(x: recipe.border[0], y: recipe.border[1], width: recipe.border[2], height: recipe.border[3]))
            for (i, line) in text.components(separatedBy: "\n").enumerated() {
                let words = NSAttributedString(string: line, attributes: [.font: font, .foregroundColor: ink])
                let wide = words.size().width
                g.saveGState()
                g.translateBy(x: recipe.centre, y: recipe.baseline + recipe.leading * Double(i))
                if wide > recipe.maxWidth { g.scaleBy(x: recipe.maxWidth / wide, y: 1) }
                // (textAlign 'center' on the alphabetic baseline)
                words.draw(at: CGPoint(x: -wide / 2, y: -font.ascender))
                g.restoreGState()
            }
        }
        return image.cgImage
    }

    /// Whether two of the core's rows pose a fan alike (the distance changes every tick; the pose
    /// only when the core poses them again).
    static func samePose(_ a: FanInSight, _ b: FanInSight) -> Bool {
        a.x == b.x && a.y == b.y && a.z == b.z && a.heading == b.heading && a.body == b.body && a.joints == b.joints
    }

    private static func float(_ v: SIMD3<Double>) -> SIMD3<Float> { SIMD3(Float(v.x), Float(v.y), Float(v.z)) }
    private static func float(_ q: simd_quatd) -> simd_quatf {
        simd_quatf(ix: Float(q.imag.x), iy: Float(q.imag.y), iz: Float(q.imag.z), r: Float(q.real))
    }

    /// "#rrggbb" as the web game writes colours.
    private static func colour(_ hex: String) -> UIColor {
        let v = UInt32(hex.dropFirst(hex.hasPrefix("#") ? 1 : 0), radix: 16) ?? 0xffffff
        return UIColor(red: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
}
