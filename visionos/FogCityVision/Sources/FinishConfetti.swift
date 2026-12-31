import Foundation
import RealityKit
import UIKit
import FogCityDriveKit

/// The end of a race's confetti as the web game throws it (waterfront/finish/index.js confetti(look)):
/// first, second and third get more of it, in their place's colours; pieces fly from both lower corners
/// of the picture, up over the place and down out through its bottom, spinning and flipping, for the
/// place's 3.2 s, and the whole layer fades with the place at its end. The game's picture is the screen;
/// here it is a sheet over the bonnet, a little nearer than the place's card, as wide as the windscreen's
/// view (CONFETTI_WIDTH at CONFETTI_DISTANCE), fixed to the cab as the screen is to the camera. The flights
/// are the game's own keyframes in its pixels (FinishConfetti, in the kit), for a picture of the game's
/// 1920 by 1080, scaled to the sheet. With Reduce Motion none flies, as the game's
/// `if (!still?.matches) confetti(look)`.
@MainActor
final class FinishConfettiView {
    /// The picture in the game's pixels, and the sheet it is drawn on (m), from the driver's eyes.
    static let pictureWidth = 1920.0, pictureHeight = 1080.0
    static let sheetWidth: Float = 3.0
    static let sheetDistance: Float = 1.8
    private let root = Entity()
    private var pool: [ModelEntity] = []
    private var materials: [String: UnlitMaterial] = [:]
    private let mesh: MeshResource
    private var pieces: [ConfettiPiece] = []
    private var show: FinishShow?
    private var elapsed = 0.0
    private let metres: Float

    /// `parent`: the cab's body (the cockpit's frame); `eye`: the driver's eyes in it.
    init(parent: Entity, eye: SIMD3<Float>) {
        let m: Float = Self.sheetWidth / Float(Self.pictureWidth)
        // (a piece: `width: clamp(11px, 1.1vw, 20px); aspect-ratio: 2/3; border-radius: 2px`)
        let w: Float = Float(FinishConfetti.pieceWidth(Self.pictureWidth)) * m
        metres = m
        mesh = .generatePlane(width: w, height: w * 1.5, cornerRadius: 2 * m)
        let height: Float = Float(Self.pictureHeight) * m
        // (the game's place stands at about a quarter of the picture from its top: the sheet is hung so
        // that the place's card, 0.28 m over the eyes 2 m ahead, sits there)
        let top: Float = eye.y + 0.28 * (Self.sheetDistance / 2) + 0.27 * height
        let centre = SIMD3<Float>(eye.x, top - height / 2, eye.z - Self.sheetDistance)
        root.name = "finish-confetti"
        root.position = centre
        root.orientation = simd_quatf(from: SIMD3<Float>(0, 0, 1), to: simd_normalize(eye - centre))
        root.isEnabled = false
        parent.addChild(root)
    }

    private func material(_ hex: String) -> UnlitMaterial {
        if let made = materials[hex] { return made }
        var m = UnlitMaterial(color: Self.colour(hex))
        m.faceCulling = .none
        materials[hex] = m
        return m
    }

    static func colour(_ hex: String) -> UIColor {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let v = UInt32(digits, radix: 16) else { return .white }
        let r = CGFloat((v >> 16) & 0xff) / 255, g = CGFloat((v >> 8) & 0xff) / 255, b = CGFloat(v & 0xff) / 255
        return UIColor(red: r, green: g, blue: b, alpha: 1)
    }

    /// A 'finish-show' event: the pieces thrown as index.js throws them.
    func begin(_ show: FinishShow) {
        self.show = show
        elapsed = 0
        var random = SystemRandomNumberGenerator()
        pieces = FinishConfetti.pieces(for: show, width: Self.pictureWidth, height: Self.pictureHeight, using: &random)
        while pool.count < pieces.count {
            let e = ModelEntity(mesh: mesh, materials: [material("#ffffff")])
            e.name = "confetti-\(pool.count)"
            root.addChild(e)
            pool.append(e)
        }
        for (i, e) in pool.enumerated() {
            e.isEnabled = i < pieces.count
            if i < pieces.count { e.model?.materials = [material(pieces[i].color)] }
        }
    }

    /// Each drawn frame: the flights `dt` on while the drive runs; none with Reduce Motion (`still`).
    func update(dt: Double, running: Bool, still: Bool) {
        guard let show else { return }
        if running { elapsed += dt }
        guard elapsed < show.seconds, !still, !pieces.isEmpty else {
            root.isEnabled = false
            if elapsed >= show.seconds { self.show = nil }
            return
        }
        root.isEnabled = true
        var faded = show
        faded.elapsed = elapsed
        root.components.set(OpacityComponent(opacity: Float(faded.opacity)))
        let half = SIMD2<Float>(Self.sheetWidth / 2, Float(Self.pictureHeight) * metres / 2)
        // (CSS rotate3d(1,.4,0,a) in the picture's own frame, y down; here y is up)
        let flipAxis = simd_normalize(SIMD3<Float>(1, -0.4, 0))
        for (i, piece) in pieces.enumerated() {
            let pose = FinishConfetti.pose(piece, at: elapsed, height: Self.pictureHeight)
            let e = pool[i]
            e.position = SIMD3(Float(pose.x) * metres - half.x, half.y - Float(pose.y) * metres, 0)
            // (translate, then rotate(spin): clockwise as seen, then the flip; the picture's y turned up)
            let spin = simd_quatf(angle: -Float(pose.spin) * .pi / 180, axis: SIMD3(0, 0, 1))
            let flip = simd_quatf(angle: -Float(pose.flip) * .pi / 180, axis: flipAxis)
            e.orientation = spin * flip
        }
    }

    /// A new drive: nothing flies.
    func clear() {
        show = nil
        pieces = []
        root.isEnabled = false
    }
}
