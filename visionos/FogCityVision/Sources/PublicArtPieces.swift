import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The public art beside the course, as the game draws it (waterfront/public-art: the Promenade
/// Ribbon down the bay-side promenade from the Ferry Building to Broadway, Coralee at Pier ½, Got
/// Framed at Pier 7, and the works of the city's art loop within the drive's sight: Echoes, Corpus,
/// Pulse Portal, Desert Shark and Launch Intention). The shapes, finishes and places are the
/// game's own (the scene's public-art.fcm); which model of each piece shows is the drive core's
/// (core/public-art.mjs makes index.js's and loop-gallery.js's choices from where the cab is), and
/// what the cab meets of the art is the core's too. This only draws.
@MainActor
final class PublicArtPieces {
    /// Every piece is under this, each in its place.
    let root = Entity()
    @MainActor private final class Piece {
        let group = Entity()
        var near: [Entity] = []
        var far: [Entity] = []
        var level: ArtLevel? = nil
    }
    private var pieces: [Piece] = []
    private var shownNow = 0

    /// How many pieces show a model now.
    var shown: Int { shownNow }

    /// `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.PublicArt, dir: URL, builder: FCMeshBuilder, light: @escaping (Entity) -> Void) throws {
        let tree = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "public-art")
        var shapes: [String: Entity] = [:]
        for child in Array(tree.children) {
            child.removeFromParent()
            shapes[child.name] = child
        }
        var made: [Piece] = []
        for item in scene.items {
            guard item.position.count == 3 else {
                throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "scene.json's \(item.id) has no place"])
            }
            let piece = Piece()
            piece.group.name = "public-art:\(item.id)"
            piece.group.transform = Transform(matrix: item.matrix())
            func take(_ names: [String]) throws -> [Entity] {
                try names.map { name in
                    guard let shape = shapes.removeValue(forKey: name) else {
                        throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file) has no \(name)"])
                    }
                    light(shape)
                    shape.isEnabled = false
                    piece.group.addChild(shape)
                    return shape
                }
            }
            piece.near = try take(item.near)
            piece.far = try take(item.far)
            root.addChild(piece.group)
            made.append(piece)
        }
        pieces = made
        root.name = "public-art"
    }

    /// Show each piece's model as the drive chose it (levels in the scene's `items` order).
    func update(_ levels: [ArtLevel]) {
        var count = 0
        for (index, piece) in pieces.enumerated() {
            // (a drive without the art's levels shows none of it)
            let level = index < levels.count ? levels[index] : .off
            if level != .off { count += 1 }
            guard level != piece.level else { continue }
            piece.level = level
            for entity in piece.near { entity.isEnabled = level == .near }
            for entity in piece.far { entity.isEnabled = level == .far }
        }
        shownNow = count
    }
}
