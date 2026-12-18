import Foundation
import RealityKit
import UIKit
import FogCityDriveKit

/// The ghost car of the player's best run (the web game's waterfront/ghost/view.js): the game's sedan
/// in its one see-through pale material (export-scene.mjs makes the model so; it casts no shadow and
/// nothing hits it), drawn while it is within the game's distance of the eye, and its name tag over
/// it, turned to the eye, between the game's distances. The tag's picture is the game's canvas
/// recipe (tagTexture) drawn here with the race's words for it ("Your best · 1:54.68"): the game
/// draws it in the page at run time, so it cannot be captured beforehand.
@MainActor
final class GhostCar {
    private let view: SceneManifest.Race.Ghost
    private let car: Entity
    private let tag: ModelEntity
    private var label = ""

    init?(view: SceneManifest.Race.Ghost, dir: URL, world: Entity, light: (Entity) -> Void) {
        guard let file = try? FCMeshFile(contentsOf: dir.appendingPathComponent(view.file)),
              let car = try? FCMeshBuilder().entity(for: file, name: "ghost-car") else { return nil }
        self.view = view
        self.car = car
        car.isEnabled = false
        light(car)
        // (view.js: the ghost casts no shadow)
        car.forEachModel { $0.components.set(DynamicLightShadowComponent(castsShadow: false)) }
        world.addChild(car)
        // (unlit, as the game's sprite; its picture comes with the first label)
        let quad = ModelEntity(mesh: .generatePlane(width: Float(view.tag.width), height: Float(view.tag.height)), materials: [UnlitMaterial(color: .clear)])
        quad.name = "ghost-tag"
        quad.components.set(BillboardComponent())
        quad.isEnabled = false
        world.addChild(quad)
        tag = quad
    }

    /// This frame's ghost (nil: none shows), the words on its tag, and the eye in the game's frame
    /// (the game measures from its camera, on the ground).
    func update(_ pose: GhostPose?, label: String?, eye: SIMD3<Double>) {
        guard let pose else { hide(); return }
        let d = hypot(pose.x - eye.x, pose.z - eye.z)
        let shown = view.shows(distance: d)
        if car.isEnabled != shown { car.isEnabled = shown }
        if shown { car.transform = Transform(matrix: pose.matrix) }
        if let label, !label.isEmpty, label != self.label {
            self.label = label
            paint(label)
        }
        let tagged = !self.label.isEmpty && view.tagShows(distance: d)
        if tag.isEnabled != tagged { tag.isEnabled = tagged }
        if tagged { tag.position = SIMD3(Float(pose.x), Float(pose.y + view.tag.lift), Float(pose.z)) }
    }

    func hide() {
        if car.isEnabled { car.isEnabled = false }
        if tag.isEnabled { tag.isEnabled = false }
    }

    private func paint(_ text: String) {
        guard let image = Self.tagImage(text, view.tag),
              let texture = try? TextureResource(image: image, options: .init(semantic: .color)) else { return }
        var material = UnlitMaterial()
        material.color = .init(tint: .white, texture: .init(texture))
        material.blending = .transparent(opacity: .init(floatLiteral: 1))
        material.writesDepth = false // (view.js's sprite writes no depth)
        tag.model?.materials = [material]
    }

    /// ghost/view.js tagTexture on a canvas of the game's size: cleared, a band across it, a bar at its
    /// left in the ghost's colour, and the words in white, in a 600-weight system font, their middle
    /// on the canvas's `textY` from `textX`, squeezed to `textMax` wide when longer (canvas fillText).
    static func tagImage(_ text: String, _ tag: SceneManifest.Race.Ghost.Tag) -> CGImage? {
        guard tag.canvas.count == 2, tag.band.count == 4, tag.bar.count == 4, tag.bandColour.count == 4 else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        let size = CGSize(width: tag.canvas[0], height: tag.canvas[1])
        let rect = { (r: [Double]) in CGRect(x: r[0], y: r[1], width: r[2], height: r[3]) }
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            let g = context.cgContext
            let band = tag.bandColour
            g.setFillColor(UIColor(red: band[0] / 255, green: band[1] / 255, blue: band[2] / 255, alpha: band[3]).cgColor)
            g.fill(rect(tag.band))
            g.setFillColor(colour(tag.barColour).cgColor)
            g.fill(rect(tag.bar))
            let weight: UIFont.Weight = tag.textWeight >= 700 ? .bold : tag.textWeight >= 600 ? .semibold : tag.textWeight >= 500 ? .medium : .regular
            let words = NSAttributedString(string: text, attributes: [
                .font: UIFont.systemFont(ofSize: tag.textSize, weight: weight),
                .foregroundColor: colour(tag.textColour),
            ])
            let wide = words.size()
            g.saveGState()
            g.translateBy(x: tag.textX, y: tag.textY)
            if wide.width > tag.textMax { g.scaleBy(x: tag.textMax / wide.width, y: 1) }
            // (textBaseline 'middle': the line's middle on textY)
            words.draw(at: CGPoint(x: 0, y: -wide.height / 2))
            g.restoreGState()
        }
        return image.cgImage
    }

    /// "#rrggbb" as the web game writes colours.
    private static func colour(_ hex: String) -> UIColor {
        let v = UInt32(hex.dropFirst(hex.hasPrefix("#") ? 1 : 0), radix: 16) ?? 0xffffff
        return UIColor(red: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
}
