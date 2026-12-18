import FogCityDriveKit
import Foundation
import RealityKit

/// A city's chunks drawn round the cab with their meshes made only as it comes near them
/// (ChunkStreaming's plan): each chunk is shown within the drawing radius as before, its deferred
/// models (DeferredParts) are made a few at a time ahead of that, nearest first, and freed once the
/// cab has gone well past it. The materials and their pictures stay made throughout.
@MainActor
final class ChunkStream {
    let chunks: [Entity]
    let streaming: ChunkStreaming
    let parts: DeferredParts
    /// The deferred nodes under each chunk (its own and every one below it), by their place in the file.
    let nodesOf: [[Int]]
    /// The triangles a node's model leaves out when it is made (the props knocked out of the scenery).
    var without: (Int) -> [Int: [[Int]]] = { _ in [:] }
    /// Called with each node as its model is dropped (the session forgets the mesh it kept of it).
    var onDrop: ((Int) -> Void)?
    /// The nodes to make next, nearest chunk first.
    private var queue: [Int] = []
    private(set) var made = (nodes: 0, triangles: 0, dropped: 0)

    /// `chunks`: the entities the culling's centres are, in its order; `parts`: the file's deferred models.
    init(chunks: [Entity], culling: SceneryCulling, parts: DeferredParts, ahead: Double = 150, keep: Double = 150) {
        self.chunks = chunks
        self.streaming = ChunkStreaming(culling: culling, ahead: ahead, keep: keep)
        self.parts = parts
        var chunkOf: [ObjectIdentifier: Int] = [:]
        for (i, chunk) in chunks.enumerated() { chunkOf[ObjectIdentifier(chunk)] = i }
        var nodes = Array(repeating: [Int](), count: chunks.count)
        for (index, entity) in parts.entities {
            var at: Entity? = entity
            while let e = at, chunkOf[ObjectIdentifier(e)] == nil { at = e.parent }
            if let e = at, let i = chunkOf[ObjectIdentifier(e)] { nodes[i].append(index) }
        }
        nodesOf = nodes.map { $0.sorted() }
    }

    /// The chunks with any model made (each is let go whole once the cab is far enough past it).
    private var builtChunks: Set<Int> {
        Set(nodesOf.indices.filter { i in nodesOf[i].contains { parts.built.contains($0) } })
    }

    /// From the cab at (x, z): show the chunks within the radius, line up the models to make, drop the far ones.
    func update(x: Double, z: Double) {
        for (i, on) in streaming.culling.visible(x: x, z: z).enumerated() where chunks[i].isEnabled != on { chunks[i].isEnabled = on }
        let plan = streaming.plan(x: x, z: z, built: builtChunks)
        for i in plan.drop {
            for node in nodesOf[i] where parts.built.contains(node) {
                parts.drop(node)
                onDrop?(node)
                made.dropped += 1
            }
        }
        queue = plan.want.flatMap { nodesOf[$0].filter { !parts.built.contains($0) } }
    }

    /// Makes queued models, the nearest first, until `triangles` are made (at least one model when
    /// any is queued). Returns the triangles it made.
    @discardableResult
    func build(triangles budget: Int) -> Int {
        var spent = 0, count = 0
        while !queue.isEmpty, spent < budget || count == 0 {
            let node = queue.removeFirst()
            do {
                let n = try parts.build(node, without: without(node))
                if n > 0 { spent += n; count += 1; made.nodes += 1; made.triangles += n }
            } catch {
                count += 1
                say("could not make \(parts.file.header.nodes[node].name): \(error)")
            }
        }
        return spent
    }

    /// Makes every model wanted from (x, z) at once (as the drive loads).
    func buildAll(x: Double, z: Double) {
        update(x: x, z: z)
        build(triangles: .max)
    }

    /// Makes node `node`'s model again, now (whole, or without what is out of it now), if it has one.
    func remake(_ node: Int) {
        guard parts.built.contains(node) else { return }
        parts.drop(node)
        onDrop?(node)
        do { try parts.build(node, without: without(node)) } catch { say("could not make \(parts.file.header.nodes[node].name) again: \(error)") }
    }
}
