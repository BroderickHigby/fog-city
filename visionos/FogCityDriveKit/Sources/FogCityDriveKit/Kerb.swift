import Foundation
import simd

/// The neighbourhood's kerb cars as the drive core has them (DriveCore.kerbCars():
/// visionos/core/drive-core.mjs kerbInfo). They are the cars the web game's street life parks at
/// the kerbs of ordinary streets (waterfront/street-life), as the running game planned them: the
/// scenery capture reads the game's own records, the pack draws each car from the game's kit of
/// pieces inside a mesh of its chunk, and the core, handed the pack's record
/// (DriveCore.furnish), runs the game's rules on them (street-life/kerb-cars.mjs): solid, shoved
/// by the cab with their parking brakes on, and those on the opening race's course kept off its
/// street for the race. The "kerb" events name a car by its `id`, the name it is held under in
/// the pack.
public struct KerbInfo: Decodable, Equatable {
    public struct Car: Decodable, Equatable {
        public var id: String
        /// The game's kit body: sedan, hatch, suv, pickup, van or wagon.
        public var type: String
        /// The chassis as the game draws the car at its kerb: game metres, a compass heading, and
        /// the road's lie under it as DrivePose's pitch and roll.
        public var x: Double
        public var y: Double
        public var z: Double
        public var heading: Double
        public var pitch: Double
        public var roll: Double
        /// Kept off its street now (the opening race's course, from its grid to a new drive).
        public var away: Bool?

        /// The car at its kerb.
        public var home: DrivePose { DrivePose.standing(x: x, y: y, z: z, heading: heading, pitch: pitch, roll: roll) }
    }
    public var cars: [Car]
}

/// Where the shoved kerb cars are, and whether the cars on the race's course stand: the drive
/// core's "kerb" and "kerbView" events put together, frame by frame. No rule is here: which car
/// moves and where it lies are the core's (the game's own code); this only keeps the last word
/// on each car.
public struct KerbView {
    /// What a frame's events changed.
    public struct Changes: Equatable {
        /// Cars that lie elsewhere than before these events, by id in their order: `pose(of:)` says where.
        public var moved: [String] = []
        /// A new drive began: every car stands at its kerb again (said before `moved`).
        public var stood = false
        /// Whether the cars on the race's course stand, where these events said so.
        public var course: Bool?
        public var isEmpty: Bool { moved.isEmpty && !stood && course == nil }
        public init() {}
    }

    /// Each car at its kerb.
    public let homes: [String: DrivePose]
    /// The cars a shove has moved from their kerbs, where they are now.
    public private(set) var shoved: [String: DrivePose] = [:]
    /// The cars on the opening race's course stand at their kerbs (they are away for the race).
    public private(set) var courseStands = true

    public init(_ info: KerbInfo?) {
        var homes: [String: DrivePose] = [:]
        for car in info?.cars ?? [] { homes[car.id] = car.home }
        self.homes = homes
    }

    public var count: Int { homes.count }

    /// Where a car is now: where the last shove left it, else at its kerb. Nil for a car the list does not have.
    public func pose(of id: String) -> DrivePose? {
        shoved[id] ?? homes[id]
    }

    /// Take a frame's events, in their order. A "kerbView" begins a drive: every car is at its kerb
    /// again, and it says whether those on the race's course stand. A "kerb" says where a shoved
    /// car is. A car the list does not have is left out.
    public mutating func apply(_ events: [DriveEvent]) -> Changes {
        var changes = Changes()
        var touched: [String] = []
        for event in events {
            switch event.type {
            case "kerbView":
                changes.stood = true
                touched.removeAll()
                shoved.removeAll()
                if let stands = event.course {
                    courseStands = stands
                    changes.course = stands
                }
            case "kerb":
                guard let id = event.id, homes[id] != nil,
                      let x = event.x, let y = event.y, let z = event.z, let heading = event.heading else { continue }
                shoved[id] = DrivePose.standing(x: x, y: y, z: z, heading: heading, pitch: event.pitch ?? 0, roll: event.roll ?? 0)
                if !touched.contains(id) { touched.append(id) }
            default:
                break
            }
        }
        changes.moved = touched
        return changes
    }
}

public extension DrivePose {
    /// The chassis's turn alone, as `chassisMatrix` turns it.
    var chassisTurn: simd_quatf {
        simd_quatf(rotationY(-self[.heading]) * rotationX(self[.pitch]) * rotationZ(-self[.roll]))
    }

    /// A thing drawn as part of a car that stood at `home`, once the car lies here: how it has
    /// turned, and where the point of it that was at `foot` (the world's metres) now is. A kerb
    /// car is drawn inside a mesh of the scenery, where it was planned; when the cab shoves it,
    /// its triangles are moved by this.
    func carried(from home: DrivePose, foot: SIMD3<Float>) -> (turn: simd_quatf, foot: SIMD3<Float>) {
        let turn = simd_normalize(chassisTurn * home.chassisTurn.inverse)
        let from = SIMD3<Float>(Float(home[.x]), Float(home[.y]), Float(home[.z]))
        let to = SIMD3<Float>(Float(self[.x]), Float(self[.y]), Float(self[.z]))
        return (turn, to + turn.act(foot - from))
    }
}
