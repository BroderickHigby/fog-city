import Foundation
import simd

/// The trash a struck litter bin spills: the web game's waterfront/knockables/knocks.mjs SPILL (a
/// tied bag, paper cups, crumpled paper and a takeout box), each piece a loose body of the game's
/// knocks, drawn as knockables/spill-view.js draws it (at knockedMatrix(body): its model on its base,
/// turned by the body). The drive core tells each piece by its number ("spill" events: its kind,
/// where its base lies and its turn) as it comes loose, on each tick it moves and as it comes to
/// rest; the knocks keep the game's most pieces about at once, and the drive tells those they clear
/// away (`hide`). This keeps where each piece lies; the app only draws (the scene's bin-spill.fcm, a
/// node a kind). A new drive clears them all.
public struct SpillPieces {
    public struct Piece: Equatable {
        public var kind: String
        public var x: Double
        public var y: Double
        public var z: Double
        /// The body's turn (x, y, z, w): the model has no turn of its own.
        public var q: SIMD4<Double>
        public var rest: Bool

        /// Its model's matrix in the game's coordinates: moved to where its base lies, turned by q.
        public var matrix: simd_float4x4 {
            let turn = simd_quatf(ix: Float(q.x), iy: Float(q.y), iz: Float(q.z), r: Float(q.w))
            var m = simd_float4x4(simd_normalize(turn))
            m.columns.3 = SIMD4<Float>(Float(x), Float(y), Float(z), 1)
            return m
        }
    }

    /// What a tick's events changed: pieces placed (newly loose or moved) and pieces cleared away, by number.
    public struct Changes: Equatable {
        public var placed: [Int] = []
        public var hidden: [Int] = []
        public var isEmpty: Bool { placed.isEmpty && hidden.isEmpty }
    }

    /// The pieces lying about, by number.
    public private(set) var pieces: [Int: Piece] = [:]

    public init() {}

    /// Takes a tick's events (any kind: only "spill" ones count).
    @discardableResult
    public mutating func take(_ events: [DriveEvent]) -> Changes {
        var placed = Set<Int>(), hidden = Set<Int>()
        for event in events where event.type == "spill" {
            if let gone = event.hide {
                for index in gone where pieces.removeValue(forKey: index) != nil {
                    hidden.insert(index)
                    placed.remove(index)
                }
                continue
            }
            guard let index = event.index, index >= 0, let kind = event.kind,
                  let x = event.x, let y = event.y, let z = event.z, x.isFinite, y.isFinite, z.isFinite else { continue }
            var q = SIMD4<Double>(0, 0, 0, 1)
            if let turn = event.q, turn.count == 4, turn.allSatisfy({ $0.isFinite }) { q = SIMD4<Double>(turn[0], turn[1], turn[2], turn[3]) }
            pieces[index] = Piece(kind: kind, x: x, y: y, z: z, q: q, rest: event.rest ?? false)
            placed.insert(index)
            hidden.remove(index)
        }
        return Changes(placed: placed.sorted(), hidden: hidden.sorted())
    }

    /// A new drive: no trash lies about.
    public mutating func clear() {
        pieces.removeAll()
    }
}
