import Foundation
import simd

/// The street trees near the cab, as the web game's foliage layer draws them (src/render/foliage.ts
/// FoliageLayer.update; visionos/tools/near-trees.mjs): every street tree within 110 m of the eye
/// at its near level, the nearest 16 within 40 m at its close-up level, the rest at the far level
/// the scenery pack draws. The pack holds each tree the cab can come near in its chunk's trees
/// node ("scenery:<i>_<j>:trees"), tree by tree, so the app leaves its far cards out while it draws
/// the tree from near-trees.fcm; scenery.json's `nearTrees` is the record of them.
public struct NearTreesRecord: Decodable {
    /// The game's rule, its numbers read from foliage.ts by the capture.
    public struct Rule: Decodable, Equatable {
        public var nearM: Double
        public var heroM: Double
        public var farM: Double
        public var holdM: Double
        public var nearLimit: Int
        public var heroLimit: Int
        public var repickM: Double
        public init(nearM: Double = 110, heroM: Double = 40, farM: Double = 700, holdM: Double = 8, nearLimit: Int = 192, heroLimit: Int = 16, repickM: Double = 12) {
            self.nearM = nearM; self.heroM = heroM; self.farM = farM; self.holdM = holdM
            self.nearLimit = nearLimit; self.heroLimit = heroLimit; self.repickM = repickM
        }
    }
    /// A surface the near trees wear (a crown's leaves, a bark) in a few colours, a material of
    /// near-trees.fcm each (`materials`, in the order of `colours`, linear RGB).
    public struct Look: Decodable {
        public var name: String
        public var part: String
        public var colours: [[Float]]
        public var materials: [Int]
    }
    /// A variant's tree at a level: near-trees.fcm's node `node` (parts bark and leaves, wearing `looks`;
    /// a grove's fill, its leaves alone). `plain`: the parts drawn without the tree's tint (a Golden Gate
    /// Park tree's bark: the groves tint its leaves and fill alone).
    public struct Level: Decodable {
        public var node: Int
        public var model: String
        public var looks: [Int]
        public var vertices: Int
        public var triangles: Int
        public var plain: [Int]?
    }
    /// A variant's levels: near and close up, and for a Golden Gate Park tree the fill, the turned
    /// darker copy of its crown the groves draw with the light and the full levels within 90 m.
    public struct Variant: Decodable {
        public var near: Level?
        public var hero: Level?
        public var fill: Level?
    }
    /// One tree: its id (held in its chunk's trees node), its variant, where its leaves stand (foot,
    /// turn about +y, scale per axis), its bark's scale (the trunk widened for a tall narrow crown)
    /// and its tint. Written as one row: [id, variant, x, y, z, yaw, leaves x y z, bark x y z, tint r g b].
    public struct Tree: Decodable, Equatable {
        public var id: String
        public var variant: String
        public var foot: SIMD3<Double>
        public var yaw: Double
        public var leaves: SIMD3<Float>
        public var bark: SIMD3<Float>
        public var tint: SIMD3<Float>

        public init(id: String, variant: String, foot: SIMD3<Double>, yaw: Double, leaves: SIMD3<Float>, bark: SIMD3<Float>, tint: SIMD3<Float>) {
            self.id = id; self.variant = variant; self.foot = foot; self.yaw = yaw
            self.leaves = leaves; self.bark = bark; self.tint = tint
        }

        public init(from decoder: Decoder) throws {
            var row = try decoder.unkeyedContainer()
            id = try row.decode(String.self)
            variant = try row.decode(String.self)
            var n: [Double] = []
            while !row.isAtEnd { n.append(try row.decode(Double.self)) }
            guard n.count == 13 else { throw DecodingError.dataCorruptedError(in: row, debugDescription: "a near tree's row holds 15 values") }
            foot = SIMD3(n[0], n[1], n[2])
            yaw = n[3]
            leaves = SIMD3(Float(n[4]), Float(n[5]), Float(n[6]))
            bark = SIMD3(Float(n[7]), Float(n[8]), Float(n[9]))
            tint = SIMD3(Float(n[10]), Float(n[11]), Float(n[12]))
        }

        /// A part's place (the game's instance matrix: translate, turn about +y, scale), in the game's metres.
        public func matrix(scale: SIMD3<Float>) -> simd_float4x4 {
            let c = Float(cos(yaw)), s = Float(sin(yaw))
            return simd_float4x4(columns: (
                SIMD4(c * scale.x, 0, -s * scale.x, 0),
                SIMD4(0, scale.y, 0, 0),
                SIMD4(s * scale.z, 0, c * scale.z, 0),
                SIMD4(Float(foot.x), Float(foot.y), Float(foot.z), 1)))
        }
    }
    public struct Most: Decodable {
        public var trees: Int
        public var hero: Int
        public var vertices: Int
        public var triangles: Int
        public var at: String?
    }
    /// Golden Gate Park's trees the cab can come near (waterfront/golden-gate-park/groves.js; scenery.json
    /// `nearTrees.groves`): held in the trees nodes as the street trees are, drawn near at the levels
    /// the groves give them by their distance from the eye (GrovePicker), from the variants' levels of
    /// this record's `variants` (named `park:<species>.<n>`).
    public struct Groves: Decodable {
        /// The groves' rule, read from groves.js: the full model within `heroM` of the eye, the light
        /// one within `nearM`, each with its fill within `fillM`; a tree's distance taken to `centre`
        /// of its height above its ground (`foot` above its foot); bucketed again once the eye has gone
        /// more than `moveM` or more than `seconds` have passed. The fill stands `drop` of the tree's
        /// height lower, turned `turn` more, scaled by `scale`.
        public struct Rule: Decodable, Equatable {
            public struct Fill: Decodable, Equatable {
                public var drop: Double
                public var turn: Double
                public var scale: [Double]
                public init(drop: Double = 0.05, turn: Double = 1.9, scale: [Double] = [0.84, 0.92, 0.84]) {
                    self.drop = drop; self.turn = turn; self.scale = scale
                }
            }
            public var heroM: Double
            public var nearM: Double
            public var fillM: Double
            /// The species whose fill reaches out to `nearM` (groves.js bucket(): the thin conifers'), the rest's `fillM`.
            public var fillNear: [String]?
            public var moveM: Double
            public var seconds: Double
            public var centre: Double
            public var foot: Double
            public var fill: Fill
            public init(heroM: Double = 34, nearM: Double = 150, fillM: Double = 90, fillNear: [String]? = ["cypress", "pine"], moveM: Double = 8, seconds: Double = 1,
                        centre: Double = 0.4, foot: Double = 0.15, fill: Fill = Fill()) {
                self.heroM = heroM; self.nearM = nearM; self.fillM = fillM; self.fillNear = fillNear; self.moveM = moveM; self.seconds = seconds
                self.centre = centre; self.foot = foot; self.fill = fill
            }
        }
        public struct Most: Decodable {
            public var trees: Int
            public var hero: Int
            public var fill: Int
            public var vertices: Int
            public var triangles: Int
            public var at: String?
        }
        /// The room the mesh needs at most along the drive's ways: corners, and triangles by material.
        public struct Capacity: Decodable {
            public var vertices: Int
            public var triangles: [Int]
        }
        public var rule: Rule
        /// Each variant's height: a tree's is its leaves' y scale times it.
        public var heights: [String: Double]
        public var most: Most
        public var capacity: Capacity
        public var trees: [Tree]

        /// A tree's height, as the groves measure its distance and its fill by.
        public func height(_ tree: Tree) -> Double {
            Double(tree.leaves.y) * (heights[tree.variant] ?? 0)
        }

        /// The height above the ground a tree's distance from the eye is taken to.
        public func centre(_ tree: Tree) -> Double {
            tree.foot.y + rule.foot + rule.centre * height(tree)
        }

        /// The tree's fill as the groves place it: `drop` of its height lower, turned `turn` more,
        /// its crown scaled by `scale` (its bark is not drawn with it).
        public func fill(_ tree: Tree) -> Tree {
            let s = rule.fill.scale.count == 3 ? rule.fill.scale : [1, 1, 1]
            var out = tree
            out.foot.y -= height(tree) * rule.fill.drop
            out.yaw += rule.fill.turn
            let k: SIMD3<Float> = SIMD3<Float>(Float(s[0]), Float(s[1]), Float(s[2]))
            out.leaves = tree.leaves * k
            return out
        }
    }
    public var file: String
    public var bandM: Double
    public var rule: Rule
    public var looks: [Look]
    public var variants: [String: Variant]
    /// How many trees nodes the pack has.
    public var nodes: Int
    public var most: Most
    public var trees: [Tree]
    /// Golden Gate Park's near trees (a pack captured since Dec 23 2026).
    public var groves: Groves?

    /// Whether a variant has a level to draw near (the plane trees have models of their own the pack does not carry).
    public func level(_ variant: String, hero: Bool) -> Level? {
        hero ? variants[variant]?.hero : variants[variant]?.near
    }
}

/// Which trees the game draws near and close up from the eye: foliage.ts FoliageLayer.update, tree
/// for tree. It picks again once the eye has moved `repickM` since its last pick (or when told to),
/// the candidates the nearest first (then by x, then z), each near within `nearM` (`holdM` further
/// for one near last time) while fewer than `nearLimit` are, and close up within `heroM` (`holdM`
/// further for one close up last time) while fewer than `heroLimit` are, if its variant has a
/// close-up level. Every tree counts against the limits, whether or not it has a model to draw.
public struct NearTreePicker {
    public enum Level: Int { case near = 0, hero = 2 }
    public let rule: NearTreesRecord.Rule
    private let xs: [Double]
    private let zs: [Double]
    private let hero: [Bool]
    /// The trees by 50 m square, for the few within reach of the eye.
    private let cell = 50.0
    private var squares: [SIMD2<Int>: [Int]] = [:]
    /// The trees picked last, by their place in the list: near or close up (those not here are far).
    public private(set) var picks: [Int: Level] = [:]
    private var lastX = Double.infinity, lastZ = Double.infinity
    /// Pick again at the next update whatever the eye's move (a drive begins, a tree is put back).
    public var dirty = true

    /// `trees`: (x, z, whether its variant has a close-up level) each.
    public init(rule: NearTreesRecord.Rule, trees: [(x: Double, z: Double, hero: Bool)]) {
        self.rule = rule
        xs = trees.map(\.x)
        zs = trees.map(\.z)
        hero = trees.map(\.hero)
        for (i, t) in trees.enumerated() {
            squares[SIMD2(Int((t.x / cell).rounded(.down)), Int((t.z / cell).rounded(.down))), default: []].append(i)
        }
    }

    public init(record: NearTreesRecord) {
        self.init(rule: record.rule, trees: record.trees.map { (x: $0.foot.x, z: $0.foot.z, hero: record.variants[$0.variant]?.hero != nil) })
    }

    /// From the eye at (x, z): picks again if it is time. True when it did.
    @discardableResult
    public mutating func update(x: Double, z: Double) -> Bool {
        guard x.isFinite, z.isFinite else { return false }
        if !dirty, hypot(x - lastX, z - lastZ) < rule.repickM { return false }
        dirty = false
        lastX = x
        lastZ = z
        // (a tree past nearM + holdM is never near, and every nearer one comes before it in the game's order)
        let reach = rule.nearM + rule.holdM
        let r = Int((reach / cell).rounded(.up))
        let ci = Int((x / cell).rounded(.down)), cj = Int((z / cell).rounded(.down))
        var candidates: [(i: Int, d: Double)] = []
        for i in (ci - r)...(ci + r) {
            for j in (cj - r)...(cj + r) {
                for t in squares[SIMD2(i, j)] ?? [] {
                    let d = hypot(x - xs[t], z - zs[t])
                    if d <= reach { candidates.append((t, d)) }
                }
            }
        }
        candidates.sort { a, b in
            if a.d != b.d { return a.d < b.d }
            if xs[a.i] != xs[b.i] { return xs[a.i] < xs[b.i] }
            return zs[a.i] < zs[b.i]
        }
        var next: [Int: Level] = [:]
        var near = 0, heroes = 0
        for (t, d) in candidates {
            let was = picks[t]
            guard d <= rule.nearM + (was != nil ? rule.holdM : 0), near < rule.nearLimit else { continue }
            let up = hero[t] && d <= rule.heroM + (was == .hero ? rule.holdM : 0) && heroes < rule.heroLimit
            next[t] = up ? .hero : .near
            near += 1
            if up { heroes += 1 }
        }
        picks = next
        return true
    }
}

/// A variant's tree at a level, read from near-trees.fcm: its bark and its leaves in the tree's
/// own frame, each with the colour of every corner and the look it wears.
public struct NearTreeShape {
    public struct Part {
        public var positions: [SIMD3<Float>]
        public var normals: [SIMD3<Float>]
        public var tangents: [SIMD3<Float>]
        public var uvs: [SIMD2<Float>]
        /// Each triangle's colour before its tree's tint: its first corner's.
        public var colours: [SIMD3<Float>]
        public var indices: [UInt32]
        /// The look (NearTreesRecord.looks) it wears.
        public var look: Int
        /// Whether its colours take the tree's tint (a grove tree's bark does not).
        public var tinted: Bool
        public init(positions: [SIMD3<Float>], normals: [SIMD3<Float>], tangents: [SIMD3<Float>], uvs: [SIMD2<Float>], colours: [SIMD3<Float>], indices: [UInt32], look: Int, tinted: Bool = true) {
            self.positions = positions; self.normals = normals; self.tangents = tangents; self.uvs = uvs
            self.colours = colours; self.indices = indices; self.look = look; self.tinted = tinted
        }
    }
    public var parts: [Part]
    public var vertexCount: Int { parts.reduce(0) { $0 + $1.positions.count } }
    public var triangleCount: Int { parts.reduce(0) { $0 + $1.indices.count / 3 } }
    public init(parts: [Part]) { self.parts = parts }

    /// Node `level.node` of the file, its parts wearing `level.looks`. Nil when the node is not one of a tree's levels.
    public init?(file: FCMeshFile, level: NearTreesRecord.Level) {
        guard level.node >= 0, level.node < file.header.nodes.count else { return nil }
        let node = file.header.nodes[level.node]
        guard node.parts.count == level.looks.count else { return nil }
        var parts: [Part] = []
        let plain = Set(level.plain ?? [])
        for (k, p) in node.parts.enumerated() {
            let positions = file.positions(p), indices = file.indices(p)
            guard let uvs = file.uvs(p), let tangents = file.tangents(p), let corners = file.colours(p) else { return nil }
            var colours: [SIMD3<Float>] = []
            colours.reserveCapacity(indices.count / 3)
            for t in stride(from: 0, to: indices.count - 2, by: 3) { colours.append(corners[Int(indices[t])]) }
            parts.append(Part(positions: positions, normals: file.normals(p), tangents: tangents, uvs: uvs, colours: colours, indices: indices, look: level.looks[k], tinted: !plain.contains(k)))
        }
        self.parts = parts
    }
}

/// The near trees as one mesh: every picked tree's corners where it stands, and its triangles
/// sorted by the material each is drawn in (the colour of its look nearest the triangle's colour
/// times the tree's tint), a part of the mesh for each material, as the app's low-level mesh holds them.
public struct NearTreeMesh {
    /// A corner as the app's low-level meshes hold it (position, normal, tangent, uv; 64 bytes).
    public struct Vertex: Equatable {
        public var position: SIMD3<Float>
        public var normal: SIMD3<Float>
        public var tangent: SIMD3<Float>
        public var uv: SIMD2<Float>
        public init(position: SIMD3<Float>, normal: SIMD3<Float>, tangent: SIMD3<Float>, uv: SIMD2<Float>) {
            self.position = position; self.normal = normal; self.tangent = tangent; self.uv = uv
        }
    }
    public struct Part: Equatable {
        /// A material of near-trees.fcm.
        public var material: Int
        public var first: Int
        public var count: Int
        public var min: SIMD3<Float>
        public var max: SIMD3<Float>
    }
    public var vertices: [Vertex] = []
    public var indices: [UInt32] = []
    public var parts: [Part] = []
    public var trees = 0

    public init() {}

    /// The trees `drawn` (each a tree and the shape of the level it is drawn at), their parts'
    /// colours chosen from `looks`. `origin`: subtracted from every corner (a lone tree about its foot).
    public init(_ drawn: [(tree: NearTreesRecord.Tree, shape: NearTreeShape)], looks: [NearTreesRecord.Look], origin: SIMD3<Float> = .zero) {
        let palettes = looks.map { look in look.colours.map { SIMD3<Float>($0[0], $0[1], $0[2]) } }
        // (a list of indices for each material, by the material's place in the file)
        let materialCount = (looks.flatMap(\.materials).max() ?? -1) + 1
        var bucket = [[UInt32]](repeating: [], count: materialCount)
        var low = [SIMD3<Float>](repeating: SIMD3(repeating: .greatestFiniteMagnitude), count: materialCount)
        var high = [SIMD3<Float>](repeating: SIMD3(repeating: -.greatestFiniteMagnitude), count: materialCount)
        vertices.reserveCapacity(drawn.reduce(0) { $0 + $1.shape.vertexCount })
        for (tree, shape) in drawn {
            trees += 1
            for (k, part) in shape.parts.enumerated() {
                // (bark and leaves stand on one foot and turn alike; the bark has its own scale)
                let scale = k == 0 && shape.parts.count == 2 ? tree.bark : tree.leaves
                let m = tree.matrix(scale: scale)
                let turn = simd_float3x3(SIMD3(m.columns.0.x, m.columns.0.y, m.columns.0.z) / scale.x,
                                         SIMD3(m.columns.1.x, m.columns.1.y, m.columns.1.z) / scale.y,
                                         SIMD3(m.columns.2.x, m.columns.2.y, m.columns.2.z) / scale.z)
                let at = SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z) - origin
                let base = UInt32(vertices.count)
                for v in part.positions.indices {
                    let p = turn * (part.positions[v] * scale) + at
                    let n = simd_normalize(turn * (part.normals[v] / scale))
                    let t = part.tangents[v] * scale
                    let tl = simd_length(t)
                    vertices.append(Vertex(position: p, normal: n, tangent: tl > 0 ? turn * (t / tl) : SIMD3(1, 0, 0), uv: part.uvs[v]))
                }
                let look = part.look >= 0 && part.look < looks.count ? part.look : 0
                let palette = palettes[look], materials = looks[look].materials
                for t in 0..<(part.indices.count / 3) {
                    let c: SIMD3<Float> = part.tinted ? part.colours[t] * tree.tint : part.colours[t]
                    var best = 0, least = Float.greatestFiniteMagnitude
                    for (j, e) in palette.enumerated() {
                        let d = simd_length_squared(e - c)
                        if d < least { least = d; best = j }
                    }
                    let material = materials[best]
                    for k3 in 0..<3 {
                        let i = base + part.indices[t * 3 + k3]
                        bucket[material].append(i)
                        low[material] = simd_min(low[material], vertices[Int(i)].position)
                        high[material] = simd_max(high[material], vertices[Int(i)].position)
                    }
                }
            }
        }
        indices.reserveCapacity(bucket.reduce(0) { $0 + $1.count })
        for material in bucket.indices where !bucket[material].isEmpty {
            parts.append(Part(material: material, first: indices.count, count: bucket[material].count, min: low[material], max: high[material]))
            indices.append(contentsOf: bucket[material])
        }
    }
}

/// The trees nodes' triangles to leave out: those of the trees knocked out of a node, and of those
/// drawn near now, by part, `[first index, how many indices]` each (FCMeshBuilder's `without`).
public enum TreeRows {
    /// Whether a scenery node is a chunk's trees node.
    public static func isTrees(_ name: String) -> Bool { name.hasPrefix("scenery:") && name.hasSuffix(":trees") }

    /// The stretches of node `node` to leave out: `held.gone(from:)` with the trees in `near` that it holds.
    public static func without(_ node: Int, held: SceneryProps, near: Set<String>) -> [Int: [[Int]]] {
        held.gone(from: node, with: near.filter { held.places[$0]?.node == node }.sorted())
    }

    /// A part's indices with the stretches `without` names turned into triangles of no size (each
    /// corner the triangle's first), so the part keeps its length and its place in the buffer.
    public static func indices(_ indices: [UInt32], without stretches: [[Int]]) -> [UInt32] {
        var out = indices
        for s in stretches where s.count == 2 && s[1] > 0 {
            let first = max(0, s[0]), end = min(out.count, s[0] + s[1])
            var t = first
            while t + 2 < end {
                out[t + 1] = out[t]
                out[t + 2] = out[t]
                t += 3
            }
        }
        return out
    }
}
