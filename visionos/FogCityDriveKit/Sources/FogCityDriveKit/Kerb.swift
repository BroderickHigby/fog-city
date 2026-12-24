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
/// the pack; a "kerbWhole" event counts the cars by their place in `cars`.
public struct KerbInfo: Decodable, Equatable {
    /// The numbers by which the kerb cars nearest the cab are drawn whole (drive-core.mjs
    /// KERB_WHOLE: the web game's own, from street-life/real-cars.js and index.js). The game draws
    /// the kerb cars nearest its camera from its fleet's own car models in place of the kit's box
    /// car: those within `rangeM`, at most `max` of them, chosen again when the viewer has moved
    /// `stepM` or turned past the cosine `turn`; inside one of `zones` (a showcase street) that
    /// zone's range and count hold. Which cars are whole is the core's to say ("kerbWhole"
    /// events); what is used here is `models` (the fleet family of each kit body) and `fit`.
    public struct Whole: Decodable, Equatable {
        public struct Zone: Decodable, Equatable {
            /// West, north, east and south edges, game metres: x0, z0, x1, z1.
            public var box: [Double]
            public var range: Double
            public var max: Int
        }
        public var rangeM: Double
        public var max: Int
        public var stepM: Double
        public var turn: Double
        /// The least and the most a whole car's model is scaled in plan to fit its parking space.
        public var fit: [Double]
        public var zones: [Zone]
        /// The game's fleet family for a kit body (sedan, hatch, suv, pickup, van, wagon).
        public var models: [String: String]

        /// The most whole cars at once, anywhere.
        public var most: Int { zones.reduce(max) { Swift.max($0, $1.max) } }

        /// How much a model `length` m long is scaled along and across (never in height) to stand
        /// for a car whose parking space is twice `half` long (real-cars.js compose: the kerb's
        /// plan spaced the cars by that length, and the model is fitted to it within `fit`).
        public func scale(half: Double, length: Double) -> Double {
            guard fit.count == 2, length > 0, half.isFinite else { return 1 }
            return Swift.min(fit[1], Swift.max(fit[0], 2 * half / length))
        }
    }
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
        /// Half the length of its parking space, m (the game's record; a whole model is fitted to it).
        public var half: Double?
        /// Its paint as the game recorded it: linear red, green and blue, 0...1.
        public var paint: [Double]?

        /// The car at its kerb.
        public var home: DrivePose { DrivePose.standing(x: x, y: y, z: z, heading: heading, pitch: pitch, roll: roll) }
    }
    /// Nil from a core that does not choose whole cars.
    public var whole: Whole?
    public var cars: [Car]
}

/// Which kerb cars are drawn whole now: the drive core's "kerbWhole" events put together, frame
/// by frame. No rule is here: the choice is the core's (the game's numbers; drive-core.mjs
/// kerbWholeView); this only keeps the last word, so that what draws the cars swaps only those
/// that changed.
public struct KerbWholeView {
    /// What a frame's events changed.
    public struct Changes: Equatable {
        /// Cars to draw whole from now on, by their place in KerbInfo.cars, in order.
        public var show: [Int] = []
        /// Cars drawn as the scenery's own again.
        public var hide: [Int] = []
        public var isEmpty: Bool { show.isEmpty && hide.isEmpty }
        public init() {}
    }

    /// How many kerb cars there are (a car an event counts past them is left out).
    public let count: Int
    /// The cars drawn whole now.
    public private(set) var shown: Set<Int> = []

    public init(count: Int) {
        self.count = Swift.max(count, 0)
    }

    /// Take a frame's events, in their order. A "kerbWhole" hides cars and shows others; with
    /// `reset` (a new drive, the race's grid) no car is whole but those it shows.
    public mutating func apply(_ events: [DriveEvent]) -> Changes {
        let before = shown
        var any = false
        for event in events where event.type == "kerbWhole" {
            any = true
            if event.reset == true { shown.removeAll() }
            for i in event.hide ?? [] { shown.remove(i) }
            for i in event.show ?? [] where i >= 0 && i < count { shown.insert(i) }
        }
        var changes = Changes()
        guard any else { return changes }
        changes.show = shown.subtracting(before).sorted()
        changes.hide = before.subtracting(shown).sorted()
        return changes
    }

    /// Nothing is whole (what draws them has put every car back, as at a new drive); returns the cars that were.
    @discardableResult
    public mutating func clear() -> [Int] {
        let were = shown.sorted()
        shown.removeAll()
        return were
    }
}

/// Which kerb cars are left out of their streets now: the drive core's "kerbOut" events put
/// together. A booked fare's kerb is held clear: the game's street life plans no car into it out of
/// sight (waterfront/fare-kerb.mjs), and the core says which cars that leaves out as their streets
/// are planned, and which come back (drive-core.mjs streamKerb, kerb-tiles.mjs). No rule is here:
/// this only keeps the last word, so that what draws the cars takes out or puts back only those
/// that changed.
public struct KerbClearView {
    /// What a frame's events changed.
    public struct Changes: Equatable {
        /// Cars that leave their streets, by their place in KerbInfo.cars, in order.
        public var out: [Int] = []
        /// Cars back at their kerbs.
        public var back: [Int] = []
        public var isEmpty: Bool { out.isEmpty && back.isEmpty }
        public init() {}
    }

    /// How many kerb cars there are (a car an event counts past them is left out of this).
    public let count: Int
    /// The cars left out now.
    public private(set) var left: Set<Int> = []

    public init(count: Int) {
        self.count = Swift.max(count, 0)
    }

    /// Take a frame's events, in their order. A "kerbOut" leaves out the cars it hides and puts
    /// back those it shows.
    public mutating func apply(_ events: [DriveEvent]) -> Changes {
        let before = left
        var any = false
        for event in events where event.type == "kerbOut" {
            any = true
            for i in event.show ?? [] { left.remove(i) }
            for i in event.hide ?? [] where i >= 0 && i < count { left.insert(i) }
        }
        var changes = Changes()
        guard any else { return changes }
        changes.out = left.subtracting(before).sorted()
        changes.back = before.subtracting(left).sorted()
        return changes
    }

    /// None is left out (what draws them has put every car back, as at a new drive); returns those that were.
    @discardableResult
    public mutating func clear() -> [Int] {
        let were = left.sorted()
        left.removeAll()
        return were
    }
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
    /// Where a kerb car's whole model stands when the car lies here (real-cars.js compose and
    /// mergeFleetModel): the fleet's model, its nose at -z, as the chassis lies, scaled by `fit`
    /// along and across (KerbInfo.Whole.scale), and lifted so that its lowest point, `low` m from
    /// its origin, is on the car's own ground.
    func wholeCarMatrix(fit: Double, low: Double) -> simd_float4x4 {
        var scale = matrix_identity_float4x4
        scale.columns.0.x = Float(fit)
        scale.columns.2.z = Float(fit)
        return chassisMatrix * scale * translation(0, -low, 0)
    }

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
