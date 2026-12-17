import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The land round the bay as the web game draws it past the city (waterfront/art/landforms.js:
/// the Marin headlands, Angel Island, Alcatraz, Yerba Buena, the East Bay hills, Mount Diablo, the
/// hills south of the Mission and San Bruno Mountain). Its colour is the game's own shader's, light,
/// air and fog included, baked at four eyes along the course (capture-landforms.mjs, far-land.mjs).
/// Here each mass's vertices are placed for the eye as the game's vertex shader places them
/// (FarLandFit: lowered by the Earth's curve, pulled inside the far plane past a knee), again
/// whenever the eye has moved far enough for the old placing to be off by a third of a pixel (about a
/// hundred thousand vertices a frame at most). The pictures of the two eyes either side of the cab are blended by how far it is
/// from one toward the other: the first on the mass, the second over it, see-through by that share,
/// a hair nearer the eye (0.05 %) so that it passes the depth test on the first and on nothing behind.
///
/// The far city past the course's tiles (far-city.mjs) is drawn by a second one of these, from a record
/// of the same kind: its masses are not lowered by the curve (the game's far city is not), each belongs
/// to a far cell drawn while the game's skyline picks it (FarCellSelection), and a piece on one of the
/// course's own tiles is drawn only while the app does not draw that square of the city.
@MainActor
final class FarLandView {
    let root = Entity()
    let fit: FarLandFit
    private let stations: [[Double]]
    private var masses: [Mass] = []
    /// The far city's cells as the game picks them round the eye (nil for the land: every mass drawn).
    private var selection: FarCellSelection?
    /// Masses the file does not hold as the scene says (each one's node, uvs and a picture at every eye).
    private var missing: [String] = []
    /// The leg and share the materials show now.
    private var shown: (from: Int, to: Int, t: Float) = (-1, -1, -1)

    struct Vertex {
        var position: SIMD3<Float>
        var uv: SIMD2<Float>
    }

    private final class Mass {
        let id: String
        /// The game's vertices where they stand (the game's frame, metres), and their picture's uvs.
        let points: [SIMD3<Float>]
        let uvs: [SIMD2<Float>]
        let indices: [UInt32]
        let mesh: LowLevelMesh
        var base: ModelEntity?
        var overlay: ModelEntity?
        /// The mass's picture at each of the eyes, as the file gives them.
        let looks: [UnlitMaterial]
        /// How far the eye may go before the mass is placed again.
        let refreshM: Float
        var placedFor: SIMD3<Float>?
        /// Lowered by the Earth's curve (the land) or not (the far city).
        let curved: Bool
        /// The far cell it is part of, and the city's square it lies on (if on a tile of the course).
        let cell: String?
        let chunk: String?
        /// Drawn now (a far cell the game picks, off a square the app draws).
        var shown = true

        init(id: String, points: [SIMD3<Float>], uvs: [SIMD2<Float>], indices: [UInt32], mesh: LowLevelMesh, looks: [UnlitMaterial], refreshM: Float,
             curved: Bool, cell: String?, chunk: String?) {
            self.id = id
            self.points = points
            self.uvs = uvs
            self.indices = indices
            self.mesh = mesh
            self.looks = looks
            self.refreshM = refreshM
            self.curved = curved
            self.cell = cell
            self.chunk = chunk
        }
    }

    /// The scene's `farLand` entry and its file; `skyRadius` is the dome's, which the land stands inside.
    init(file: FCMeshFile, entry: SceneManifest.FarLand, skyRadius: Float, builder: FCMeshBuilder, eye: SIMD3<Float>, name: String = "far-land") throws {
        fit = FarLandFit(skyRadius: skyRadius, fit: entry.fit)
        stations = entry.stations
        if let cells = entry.cells, let budget = entry.budget { selection = FarCellSelection(cells: cells, budget: budget) }
        root.name = name
        let materials = try builder.materials(for: file)
        let names = file.header.materials.map(\.name)
        for record in entry.masses {
            guard let node = file.header.nodes.first(where: { $0.name == record.node }), let part = node.parts.first,
                  let uvs = file.uvs(part) else { missing.append(record.id); continue }
            let looks = record.materials.compactMap { name in names.firstIndex(of: name).flatMap { materials[$0] as? UnlitMaterial } }
            guard !looks.isEmpty, looks.count == record.materials.count, looks.count == stations.count else { missing.append(record.id); continue }
            let points = file.positions(part), indices = file.indices(part)
            var descriptor = LowLevelMesh.Descriptor()
            descriptor.vertexAttributes = [
                LowLevelMesh.Attribute(semantic: .position, format: .float3, offset: MemoryLayout<Vertex>.offset(of: \.position) ?? 0),
                LowLevelMesh.Attribute(semantic: .uv0, format: .float2, offset: MemoryLayout<Vertex>.offset(of: \.uv) ?? 16),
            ]
            descriptor.vertexLayouts = [LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<Vertex>.stride)]
            descriptor.vertexCapacity = points.count
            descriptor.indexCapacity = indices.count
            descriptor.indexType = .uint32
            let mesh = try LowLevelMesh(descriptor: descriptor)
            let curved = record.curve ?? true
            let mass = Mass(id: record.id, points: points, uvs: uvs, indices: indices, mesh: mesh, looks: looks,
                            refreshM: fit.refreshDistance(farthest: Float(record.farM), curved: curved), curved: curved, cell: record.cell, chunk: record.chunk)
            place(mass, eye: eye)
            let resource = try MeshResource(from: mesh)
            let base = ModelEntity(mesh: resource, materials: [looks[0]])
            base.name = record.node
            let overlay = ModelEntity(mesh: resource, materials: [looks[0]])
            overlay.name = record.node + "-blend"
            overlay.isEnabled = false
            mass.base = base
            mass.overlay = overlay
            Self.lean(overlay, toward: eye)
            root.addChild(base)
            root.addChild(overlay)
            masses.append(mass)
        }
        blend(x: Double(eye.x), z: Double(eye.z))
        if selection != nil { pick(x: Double(eye.x), z: Double(eye.z), drawnSquares: nil) }
    }

    /// How many masses, vertices and triangles are drawn, and how often each is placed again.
    var summary: String {
        let vertices = masses.reduce(0) { $0 + $1.points.count }, triangles = masses.reduce(0) { $0 + $1.indices.count / 3 }
        let gone = missing.isEmpty ? "" : " (not drawn: \(missing.joined(separator: ", ")))"
        if let selection {
            let steps = Set(masses.map { String(format: "%.1f", $0.refreshM) }).sorted().joined(separator: ", ")
            return "\(selection.cells.count) cells in \(masses.count) pieces\(gone), \(vertices) vertices, \(triangles) triangles; \(selection.shown.count) cells drawn now; placed again every \(steps) m"
        }
        let steps = masses.map { "\($0.id) \(String(format: "%.1f", $0.refreshM)) m" }.joined(separator: ", ")
        return "\(masses.count) masses\(gone), \(vertices) vertices, \(triangles) triangles, water \(Int(fit.waterRadius)) m, land within \(Int(fit.maxR)) m; placed again every \(steps)"
    }

    /// How many vertices a frame places at most (always one mass at least): about a millisecond's work.
    static let verticesPerFrame = 100_000

    /// The frame's eye in the game's frame: the masses it has gone far enough from placed again,
    /// most overdue first, and the pictures blended for the cab's place. `drawnSquares` (the far city):
    /// the city's squares the app draws now, by name; a piece on any other square of the course is drawn.
    func update(eye e: SIMD3<Double>, drawnSquares: Set<String>? = nil) {
        let eye = SIMD3<Float>(Float(e.x), Float(e.y), Float(e.z))
        if selection != nil { pick(x: e.x, z: e.z, drawnSquares: drawnSquares) }
        let due = masses.compactMap { mass -> (mass: Mass, share: Float)? in
            guard mass.shown else { return nil }
            let share = mass.placedFor.map { simd_distance($0, eye) / mass.refreshM } ?? .infinity
            return share > 1 ? (mass, share) : nil
        }.sorted { $0.share > $1.share }
        var budget = Self.verticesPerFrame
        for (mass, _) in due where budget > 0 {
            place(mass, eye: eye)
            if let overlay = mass.overlay { Self.lean(overlay, toward: eye) }
            budget -= mass.points.count
        }
        blend(x: e.x, z: e.z)
    }

    /// The mass's vertices where the game's shader draws them for `eye`, with the bounds RealityKit culls by.
    private func place(_ mass: Mass, eye: SIMD3<Float>) {
        var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
        let fit = self.fit
        // (every vertex and index written each time: what the buffer held before is not relied on)
        mass.mesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: Vertex.self)
            mass.points.withUnsafeBufferPointer { points in
                mass.uvs.withUnsafeBufferPointer { uvs in
                    let curved = mass.curved
                    for i in 0..<min(points.count, uvs.count, vertices.count) {
                        let q = fit.place(points[i], eye: eye, curved: curved)
                        vertices[i] = Vertex(position: q, uv: uvs[i])
                        low = simd_min(low, q)
                        high = simd_max(high, q)
                    }
                }
            }
        }
        mass.mesh.withUnsafeMutableIndices { raw in
            let indices = raw.bindMemory(to: UInt32.self)
            mass.indices.withUnsafeBufferPointer { source in
                for i in 0..<min(source.count, indices.count) { indices[i] = source[i] }
            }
        }
        mass.mesh.parts.replaceAll([LowLevelMesh.Part(indexOffset: 0, indexCount: mass.indices.count, topology: .triangle,
                                                      materialIndex: 0, bounds: BoundingBox(min: low, max: high))])
        mass.placedFor = eye
    }

    /// The overlay a hair nearer the eye it was placed for, along every view ray.
    private static func lean(_ entity: Entity, toward eye: SIMD3<Float>) {
        let k: Float = 0.9995
        entity.transform = Transform(scale: SIMD3(repeating: k), rotation: simd_quatf(ix: 0, iy: 0, iz: 0, r: 1), translation: eye * (1 - k))
    }

    /// The first eye's picture on every mass, the second's over it by the cab's share of the way.
    private func blend(x: Double, z: Double) {
        let leg = FarLandFit.stationBlend(x: x, z: z, stations: stations)
        // (a 128th of the way is far below what the eye tells apart between two eyes' pictures)
        guard leg.from != shown.from || leg.to != shown.to || abs(leg.t - shown.t) >= 1 / 128 else { return }
        let changedLeg = leg.from != shown.from || leg.to != shown.to
        shown = leg
        let over = leg.to != leg.from && leg.t > 1 / 256
        for mass in masses where leg.from < mass.looks.count && leg.to < mass.looks.count {
            if changedLeg { mass.base?.model?.materials = [mass.looks[leg.from]] }
            if over {
                var look = mass.looks[leg.to]
                look.blending = .transparent(opacity: .init(floatLiteral: leg.t))
                mass.overlay?.model?.materials = [look]
            }
            mass.overlay?.isEnabled = over && mass.shown
        }
        blending = over
    }

    /// Whether the second eye's picture lies over the first now.
    private var blending = false

    /// The far city's pieces drawn for the eye at (x, z): their cell picked by the game's skyline, and
    /// (a piece on the course's tiles) their square not drawn by the city now.
    private func pick(x: Double, z: Double, drawnSquares: Set<String>?) {
        guard var selection else { return }
        let cells = selection.update(x: x, z: z)
        self.selection = selection
        for mass in masses {
            let shown = (mass.cell.map(cells.contains) ?? true) && (mass.chunk.map { !(drawnSquares?.contains($0) ?? true) } ?? true)
            guard shown != mass.shown else { continue }
            mass.shown = shown
            mass.base?.isEnabled = shown
            mass.overlay?.isEnabled = shown && blending
        }
    }
}
