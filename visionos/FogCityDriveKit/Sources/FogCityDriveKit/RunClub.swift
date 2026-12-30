import Foundation
import simd

/// Where the Marina run club's things stand or lie (the web game's waterfront/marina-trail/run-club.js:
/// the coffee truck, its board and the club's chalkboard, which the knocks move as their pieces,
/// knockables/piece-view.js; and the lead runner's towel and bottles at the bench's end, which the
/// club hides once the street furniture kit's bench under them is knocked away). Each thing's model
/// in the scene's run-club.fcm is already turned as it stands, about its own base, so a standing thing
/// is only moved to its place; a struck one is put where the drive's last "knock" event for its key
/// says, turned by that event's `q` (the drive core turns the body's quaternion back by the thing's
/// own turn: knockDrawn). This only keeps the places; the app draws them.
public struct RunClubThings: Equatable {
    /// A thing's place: where its base is (the game's metres) and its turn after the one its model has (x, y, z, w).
    public struct Place: Equatable {
        public var x: Double
        public var y: Double
        public var z: Double
        public var q: [Double]
    }

    /// The node of each thing, by its knock key.
    public let nodes: [String: String]
    /// Where each stands at the start of a drive, by node.
    public let homes: [String: Place]
    /// The towel's node, the bench's knock key that hides it.
    public let towel: String
    public let hiddenBy: String
    /// Where each thing is now, by node.
    public private(set) var places: [String: Place]
    /// Whether the towel and bottles are drawn.
    public private(set) var towelShown = true

    public init(_ scene: SceneManifest.RunClub) {
        var nodes: [String: String] = [:], homes: [String: Place] = [:]
        for thing in scene.things {
            nodes[thing.key] = thing.node
            homes[thing.node] = Place(x: thing.x, y: thing.y, z: thing.z, q: [0, 0, 0, 1])
        }
        homes[scene.towel.node] = Place(x: scene.towel.x, y: scene.towel.y, z: scene.towel.z, q: [0, 0, 0, 1])
        self.nodes = nodes
        self.homes = homes
        self.towel = scene.towel.node
        self.hiddenBy = scene.towel.hiddenBy
        self.places = homes
    }

    /// A new drive: everything stands at its place again, the towel too.
    public mutating func standAll() {
        places = homes
        towelShown = true
    }

    /// Takes a tick's events; returns the nodes that moved or were hidden (none for events of other things).
    @discardableResult
    public mutating func take(_ events: [DriveEvent]) -> Set<String> {
        var moved: Set<String> = []
        for event in events where event.type == "knock" {
            guard let id = event.id else { continue }
            if id == hiddenBy {
                if towelShown { towelShown = false; moved.insert(towel) }
                continue
            }
            guard let node = nodes[id], let x = event.x, let y = event.y, let z = event.z, x.isFinite, y.isFinite, z.isFinite else { continue }
            var q: [Double] = [0, 0, 0, 1]
            if let turn = event.q, turn.count == 4, turn.allSatisfy({ $0.isFinite }) { q = turn }
            places[node] = Place(x: x, y: y, z: z, q: q)
            moved.insert(node)
        }
        return moved
    }

    /// A node's model's matrix in the game's coordinates: moved to its place, turned by its quaternion.
    public func matrix(_ node: String) -> simd_float4x4? {
        guard let p = places[node] else { return nil }
        let turn = simd_quatf(ix: Float(p.q[0]), iy: Float(p.q[1]), iz: Float(p.q[2]), r: Float(p.q[3]))
        var m = simd_float4x4(simd_normalize(turn))
        m.columns.3 = SIMD4<Float>(Float(p.x), Float(p.y), Float(p.z), 1)
        return m
    }
}
