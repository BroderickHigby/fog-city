import Foundation
import simd

/// Which of Golden Gate Park's trees the groves draw near from the eye (waterfront/golden-gate-park/
/// groves.js bucket(); visionos/tools/near-trees.mjs pickGroveTrees), tree for tree: the full model
/// within `heroM`, the light one within `nearM`, each with its fill within `fillM` when its variant has
/// one (within `nearM` for a species of `fillNear`, the thin conifers), the distance taken in three dimensions to a point `centre` of the tree's height above its
/// ground. Every tree in reach, no limit. It buckets again, as update() does, once the eye has gone
/// more than `moveM` since it last did or more than `seconds` have passed.
public struct GrovePicker {
    public struct Pick: Equatable {
        /// At the full model ("hero", the groves' level 0), else the light one (level 1).
        public var hero: Bool
        /// With its fill.
        public var fill: Bool
        public init(hero: Bool, fill: Bool) { self.hero = hero; self.fill = fill }
    }
    public let rule: NearTreesRecord.Groves.Rule
    private let xs: [Double]
    private let ys: [Double]
    private let zs: [Double]
    /// How far off each tree is drawn with its fill (below 0: it has none).
    private let fillReach: [Double]
    /// The trees by 50 m square, for the few within reach of the eye.
    private let cell = 50.0
    private var squares: [SIMD2<Int>: [Int]] = [:]
    /// The trees drawn near now, by their place in the list.
    public private(set) var picks: [Int: Pick] = [:]
    private var last: SIMD3<Double>?
    private var lastAt = -Double.infinity
    /// Bucket again at the next update whatever the eye's move (a drive begins).
    public var dirty = true

    /// `trees`: each one's foot (x, z), the height its distance is taken to, and whether its variant has a fill.
    public init(rule: NearTreesRecord.Groves.Rule, trees: [(x: Double, centre: Double, z: Double, fill: Bool)]) {
        self.init(rule: rule, speciesTrees: trees.map { t in (x: t.x, centre: t.centre, z: t.z, fill: t.fill, species: "") })
    }

    /// As init(rule:trees:), each tree with its species as its variant names it (`park:<species>.<n>`).
    public init(rule: NearTreesRecord.Groves.Rule, speciesTrees trees: [(x: Double, centre: Double, z: Double, fill: Bool, species: String)]) {
        self.rule = rule
        xs = trees.map { $0.x }
        ys = trees.map { $0.centre }
        zs = trees.map { $0.z }
        let near: Set<String> = Set(rule.fillNear ?? [])
        var reach: [Double] = []
        for t in trees {
            if !t.fill { reach.append(-1) } else if near.contains(t.species) { reach.append(rule.nearM) } else { reach.append(rule.fillM) }
        }
        fillReach = reach
        for (i, t) in trees.enumerated() {
            squares[SIMD2(Int((t.x / cell).rounded(.down)), Int((t.z / cell).rounded(.down))), default: []].append(i)
        }
    }

    /// The record's grove trees, a variant with a fill level giving its trees a fill.
    public init(groves: NearTreesRecord.Groves, variants: [String: NearTreesRecord.Variant]) {
        var trees: [(x: Double, centre: Double, z: Double, fill: Bool, species: String)] = []
        for t in groves.trees {
            trees.append((x: t.foot.x, centre: groves.centre(t), z: t.foot.z, fill: variants[t.variant]?.fill != nil, species: GrovePicker.species(of: t.variant)))
        }
        self.init(rule: groves.rule, speciesTrees: trees)
    }

    /// A grove variant's species, `park:<species>.<n>` (near-trees.mjs groveVariant), or "".
    public static func species(of variant: String) -> String {
        guard variant.hasPrefix("park:"), let dot = variant.lastIndex(of: ".") else { return "" }
        let start = variant.index(variant.startIndex, offsetBy: 5)
        return start < dot ? String(variant[start..<dot]) : ""
    }

    /// From the eye at `eye` (the game's frame) at `seconds` on the drive's clock: buckets again if it
    /// is time. Returns the trees whose pick changed (came near, went, or changed level or fill), in
    /// order, or nil when it did not bucket again.
    public mutating func update(eye: SIMD3<Double>, seconds: Double) -> [Int]? {
        guard eye.x.isFinite, eye.y.isFinite, eye.z.isFinite else { return nil }
        if !dirty, let last, simd_distance(eye, last) <= rule.moveM, seconds - lastAt <= rule.seconds { return nil }
        dirty = false
        last = eye
        lastAt = seconds
        let r = Int((rule.nearM / cell).rounded(.up))
        let ci = Int((eye.x / cell).rounded(.down)), cj = Int((eye.z / cell).rounded(.down))
        var next: [Int: Pick] = [:]
        for i in (ci - r)...(ci + r) {
            for j in (cj - r)...(cj + r) {
                for t in squares[SIMD2(i, j)] ?? [] {
                    let dx = xs[t] - eye.x, dy = ys[t] - eye.y, dz = zs[t] - eye.z
                    let d = (dx * dx + dy * dy + dz * dz).squareRoot()
                    guard d < rule.nearM else { continue }
                    next[t] = Pick(hero: d < rule.heroM, fill: d < fillReach[t])
                }
            }
        }
        var changed: [Int] = []
        for (t, pick) in next where picks[t] != pick { changed.append(t) }
        for t in picks.keys where next[t] == nil { changed.append(t) }
        picks = next
        return changed.sorted()
    }
}

/// Runs of slots handed out of `0..<capacity`, the first that fits, those given back merged with their
/// neighbours: where a near grove tree's corners and triangles go in its mesh's buffers.
public struct SlotRuns: Equatable {
    public let capacity: Int
    /// The free runs, in order, none touching another.
    public private(set) var free: [Range<Int>]

    public init(capacity: Int) {
        self.capacity = max(0, capacity)
        free = self.capacity > 0 ? [0..<self.capacity] : []
    }

    /// A run of `count` slots (its first), or nil when none is that long.
    public mutating func take(_ count: Int) -> Int? {
        guard count > 0 else { return nil }
        for k in free.indices where free[k].count >= count {
            let start = free[k].lowerBound
            if free[k].count == count { free.remove(at: k) } else { free[k] = (start + count)..<free[k].upperBound }
            return start
        }
        return nil
    }

    /// A run taken before is free again.
    public mutating func give(_ run: Range<Int>) {
        let low = max(0, run.lowerBound), high = min(capacity, run.upperBound)
        guard low < high else { return }
        let run = low..<high
        var i = free.firstIndex { $0.lowerBound > run.lowerBound } ?? free.count
        var merged = run
        if i > 0, free[i - 1].upperBound == merged.lowerBound {
            merged = free[i - 1].lowerBound..<merged.upperBound
            free.remove(at: i - 1)
            i -= 1
        }
        if i < free.count, free[i].lowerBound == merged.upperBound {
            merged = merged.lowerBound..<free[i].upperBound
            free.remove(at: i)
        }
        free.insert(merged, at: i)
    }

    /// One past the last slot in use (0 when none is).
    public var end: Int {
        if let last = free.last, last.upperBound == capacity { return last.lowerBound }
        return capacity
    }

    /// How many slots are in use.
    public var inUse: Int { capacity - free.reduce(0) { $0 + $1.count } }
}

/// Where each near grove tree stands in one low-level mesh, so that a tree that changes level is
/// written alone, not the whole mesh: its corners in a run of the vertex buffer, its triangles in a
/// run of its material's own stretch of the index buffer (`regions`: a part of the mesh each, drawn
/// from the stretch's start to its last index in use). A run given back is turned into triangles of
/// no size by whoever writes the buffers (`blank`), so the part can still be drawn through it.
public struct GroveMeshLayout {
    /// A tree's place in the buffers: its corners, and its triangles' indices by material, with their bounds.
    public struct Block: Equatable {
        public var vertices: Range<Int>
        public var runs: [Run]
    }
    public struct Run: Equatable {
        public var material: Int
        /// Where its indices stand in the index buffer.
        public var indices: Range<Int>
        /// Where its first index stands in the tree's own mesh.
        public var first: Int
        public var min: SIMD3<Float>
        public var max: SIMD3<Float>
    }
    /// A part of the mesh: a material's stretch, from its start through its last index in use.
    public struct Part: Equatable {
        public var material: Int
        public var first: Int
        public var count: Int
        public var min: SIMD3<Float>
        public var max: SIMD3<Float>
    }
    public let vertexCapacity: Int
    /// Each material's stretch of the index buffer.
    public let regions: [Range<Int>]
    public var indexCapacity: Int { regions.last?.upperBound ?? 0 }
    private var vertexRuns: SlotRuns
    private var indexRuns: [SlotRuns]
    /// The trees placed, by their place in the record.
    public private(set) var blocks: [Int: Block] = [:]

    /// Room for `vertices` corners and, for each material, `triangles[m]` triangles.
    public init(vertices: Int, triangles: [Int]) {
        vertexCapacity = max(0, vertices)
        vertexRuns = SlotRuns(capacity: vertexCapacity)
        var regions: [Range<Int>] = [], at = 0
        for n in triangles {
            regions.append(at..<(at + max(0, n) * 3))
            at += max(0, n) * 3
        }
        self.regions = regions
        indexRuns = regions.map { SlotRuns(capacity: $0.count) }
    }

    /// Places tree `tree`'s mesh (NearTreeMesh of it alone): its block, or nil when there is no room
    /// (nothing is placed then). A tree placed already is taken out first (its old block is returned
    /// by `remove`, not here).
    public mutating func place(_ tree: Int, mesh: NearTreeMesh) -> Block? {
        guard mesh.vertices.count > 0, blocks[tree] == nil else { return nil }
        guard let base = vertexRuns.take(mesh.vertices.count) else { return nil }
        var runs: [Run] = []
        for part in mesh.parts where part.count > 0 {
            guard part.material >= 0, part.material < regions.count, let start = indexRuns[part.material].take(part.count) else {
                vertexRuns.give(base..<(base + mesh.vertices.count))
                for run in runs { indexRuns[run.material].give((run.indices.lowerBound - regions[run.material].lowerBound)..<(run.indices.upperBound - regions[run.material].lowerBound)) }
                return nil
            }
            let at = regions[part.material].lowerBound + start
            runs.append(Run(material: part.material, indices: at..<(at + part.count), first: part.first, min: part.min, max: part.max))
        }
        let block = Block(vertices: base..<(base + mesh.vertices.count), runs: runs)
        blocks[tree] = block
        return block
    }

    /// Takes tree `tree` out: its block, whose index runs are to be blanked, or nil when it was not placed.
    @discardableResult
    public mutating func remove(_ tree: Int) -> Block? {
        guard let block = blocks.removeValue(forKey: tree) else { return nil }
        vertexRuns.give(block.vertices)
        for run in block.runs {
            let region = regions[run.material]
            indexRuns[run.material].give((run.indices.lowerBound - region.lowerBound)..<(run.indices.upperBound - region.lowerBound))
        }
        return block
    }

    /// The mesh's parts now: each material with triangles in use, from its stretch's start through its
    /// last index in use, bounded by its trees' bounds.
    public var parts: [Part] {
        var low = [SIMD3<Float>](repeating: SIMD3(repeating: .greatestFiniteMagnitude), count: regions.count)
        var high = [SIMD3<Float>](repeating: SIMD3(repeating: -.greatestFiniteMagnitude), count: regions.count)
        for block in blocks.values {
            for run in block.runs {
                low[run.material] = simd_min(low[run.material], run.min)
                high[run.material] = simd_max(high[run.material], run.max)
            }
        }
        var out: [Part] = []
        for (m, region) in regions.enumerated() {
            let end = indexRuns[m].end
            guard end > 0 else { continue }
            out.append(Part(material: m, first: region.lowerBound, count: end, min: low[m], max: high[m]))
        }
        return out
    }

    /// How many corners and indices are in use.
    public var inUse: (vertices: Int, indices: Int) {
        (vertexRuns.inUse, indexRuns.reduce(0) { $0 + $1.inUse })
    }

    /// A block's indices as they go in the index buffer: the tree's own mesh's, moved to its corners' run.
    public static func indices(of run: Run, in mesh: NearTreeMesh, base: Int) -> [UInt32] {
        let b = UInt32(base)
        return mesh.indices[run.first..<(run.first + run.indices.count)].map { $0 + b }
    }
}
