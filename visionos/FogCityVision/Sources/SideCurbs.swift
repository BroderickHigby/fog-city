import Foundation
import RealityKit
import FogCityDriveKit

/// The side streets' kerbs as the web game draws them: its curb view puts a chunk's kerbs and
/// sidewalk slabs up while its stream has the chunk round the cab, and takes them down when the
/// stream lets it go (waterfront/roadside.js createCurbView over waterfront/neighborhood-curbs.mjs).
/// The drawn chunks are the game's own strips (Scene side-curbs.fcm, export-scene.mjs
/// exportSideCurbs: one entity a chunk, named by the game's key); which are up is the drive core's
/// to say, as it runs that stream for the tyres ("curbView" events; the kit's SideCurbView keeps
/// the last word). This only shows and hides.
@MainActor
final class SideCurbs {
    /// Every chunk's kerbs are under this.
    let root: Entity
    /// The chunks by the game's key ("cx,cz").
    private var chunks: [String: Entity] = [:]
    private var view = SideCurbView()
    /// Chunks drawn now.
    private(set) var shown = 0
    var count: Int { chunks.count }

    init(file: FCMeshFile, builder: FCMeshBuilder) throws {
        root = try builder.entity(for: file, name: "side-curbs")
        for chunk in root.children {
            chunk.isEnabled = false
            chunks[chunk.name] = chunk
        }
    }

    /// A frame's events: the chunks the core's stream put up are drawn, those it took down hidden.
    func apply(_ events: [DriveEvent]) {
        let changes = view.apply(events)
        guard !changes.isEmpty else { return }
        for key in changes.hide { chunks[key]?.isEnabled = false }
        for key in changes.show { chunks[key]?.isEnabled = true }
        shown = view.shown.reduce(0) { $0 + (chunks[SideCurbView.key($1)] == nil ? 0 : 1) }
    }
}
