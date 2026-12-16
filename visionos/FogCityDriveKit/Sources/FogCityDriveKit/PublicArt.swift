import Foundation
import simd

/// Which model of a piece of the public art beside the course shows (drive-core.mjs
/// publicArtPacked, core/public-art.mjs): the game's own choice from where the cab is (index.js
/// update: the ribbon within 900 m of its line, kept to 960; a sculpture's near model within 110 m,
/// kept to 125, its far one within 700, kept to 760; loop-gallery.js update: a work's near model
/// within 100 m, kept to 112, its far one within 400, kept to 424).
public enum ArtLevel: Int, Equatable, Sendable {
    case off = 0
    case far = 1
    case near = 2

    /// The levels as the core packs them: one a piece, in the scene's `publicArt.items` order.
    public static func levels(packed: [Double]) -> [ArtLevel] {
        packed.map { value -> ArtLevel in
            switch value {
            case 2: return .near
            case 1: return .far
            default: return .off
            }
        }
    }
}

public extension SceneManifest.PublicArt.Item {
    /// Where the piece stands, as three.js composes its group's matrix from its place and its
    /// turn about +y (index.js: `rotation.y = -anchor.heading`; loop-gallery.js: its YAW).
    func matrix() -> simd_float4x4 {
        let q = simd_quatd(angle: yaw, axis: [0, 1, 0])
        var m = simd_float4x4(simd_quatf(ix: Float(q.imag.x), iy: Float(q.imag.y), iz: Float(q.imag.z), r: Float(q.real)))
        m.columns.3 = SIMD4<Float>(Float(position[0]), Float(position[1]), Float(position[2]), 1)
        return m
    }

    /// The nodes to show at a level: its near model's, its far model's, or none.
    func nodes(at level: ArtLevel) -> [String] {
        switch level {
        case .near: return near
        case .far: return far
        case .off: return []
        }
    }
}
