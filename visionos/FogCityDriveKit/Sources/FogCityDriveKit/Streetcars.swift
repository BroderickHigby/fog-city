import Foundation
import simd

/// The F line's two streetcars in the Embarcadero's median, as the drive core runs them
/// (DriveCore.streetcars(): visionos/core/drive-core.mjs streetcarInfo). Their service is the web
/// game's own (waterfront/streetcar/service.mjs: the run between the two stub terminals, the dwell
/// at each platform with the doors open, the interlocking at the crossovers, the stand-off from
/// anything on the rails, the cab's blow taken along the rails, a race's hold on the track); the
/// core hands each car's pose a tick at a time (StreetcarPose). Nothing here decides where a car is.
public struct StreetcarInfo: Decodable, Equatable {
    /// A run between the terminals: `nb` to Washington St, `sb` back to the Ferry Building. A car's
    /// signs show its leg's destination.
    public struct Leg: Decodable, Equatable {
        public var id: String
        public var destination: String
    }
    /// What the game's view draws (index.js view()): the cars while the viewer is within `rangeM` of
    /// the block's middle (x, z), and a car's cabin while it is within `cabinM` of the viewer.
    public struct View: Decodable, Equatable {
        public var x: Double
        public var z: Double
        public var rangeM: Double
        public var cabinM: Double
    }
    /// How index.js swings a door leaf: its turn at full open (rad) and its hinge in from the side (m).
    public struct Doors: Decodable, Equatable {
        public var swing: Double
        public var inset: Double
    }
    /// The riders inside the cars (StreetcarRider): drawn within `view.cabinM` of the viewer, at
    /// most `cap` of one body in one pose, of `bodies` bodies (the scene's rider bodies, in order).
    public struct Riders: Decodable, Equatable {
        public var source: String
        public var row: [String]
        public var poses: [String]
        public var cap: Int
        public var bodies: Int
    }
    public var source: String
    public var cars: [String]
    public var legs: [Leg]
    public var view: View
    public var doors: Doors
    public var fields: [String]
    /// Nil from a core that does not seat the line's riders.
    public var riders: Riders?

    /// Whether the game draws the cars for a viewer at (x, z) (index.js view()).
    public func shown(x: Double, z: Double) -> Bool {
        hypot(x - view.x, z - view.z) < view.rangeM
    }
}

/// One streetcar at a tick, as index.js draw() places it: its body's centre over the rail top
/// between its trucks (service.mjs carPose), its compass heading and pitch, how far its doors are
/// open (0 shut to 1; only while it stands at a terminal) and its leg (its place in
/// StreetcarInfo.legs).
public struct StreetcarPose: Equatable {
    public var x: Double
    public var y: Double
    public var z: Double
    public var heading: Double
    public var pitch: Double
    public var open: Double
    public var leg: Int

    public init(x: Double, y: Double, z: Double, heading: Double, pitch: Double, open: Double, leg: Int) {
        self.x = x; self.y = y; self.z = z; self.heading = heading; self.pitch = pitch; self.open = open; self.leg = leg
    }

    /// A car's numbers in a packed list (drive-core.mjs STREETCAR_FIELDS).
    public static let width = 7
    /// A car further than this from where it was a tick ago was put there (a new drive stands the
    /// cars at their terminals again): it is drawn where it is, not on the way there.
    public static let jumpM = 8.0

    /// The cars of a packed list (rows of `width` numbers; an unfinished last row is left out).
    public static func cars(packed values: [Double]) -> [StreetcarPose] {
        var out: [StreetcarPose] = []
        var at = 0
        while at + width <= values.count {
            let v = values[at..<(at + width)].map { $0.isFinite ? $0 : 0 }
            let base = v.startIndex
            out.append(StreetcarPose(x: v[base], y: v[base + 1], z: v[base + 2], heading: v[base + 3], pitch: v[base + 4],
                                     open: min(max(v[base + 5], 0), 1), leg: max(Int(v[base + 6].rounded()), 0)))
            at += width
        }
        return out
    }

    /// The cars a share `t` (0...1) of the way from one tick's to the next. A car that changed ends
    /// at a terminal (a new leg: the game turns the model about) or jumped is drawn as the later
    /// tick has it.
    public static func between(_ a: [StreetcarPose], _ b: [StreetcarPose], _ t: Double) -> [StreetcarPose] {
        guard t < 1, a.count == b.count else { return b }
        let share = min(max(t, 0), 1)
        return zip(a, b).map { was, now in
            guard was.leg == now.leg, hypot(now.x - was.x, now.z - was.z) < jumpM else { return now }
            let mix = { (p: Double, q: Double) in p + (q - p) * share }
            let turn = remainder(now.heading - was.heading, 2 * Double.pi)
            return StreetcarPose(x: mix(was.x, now.x), y: mix(was.y, now.y), z: mix(was.z, now.z), heading: was.heading + turn * share,
                                 pitch: mix(was.pitch, now.pitch), open: mix(was.open, now.open), leg: now.leg)
        }
    }

    /// The car in the game's coordinates as index.js draws it: at (x, y, z), turned YXZ by (pitch, -heading, 0).
    public var matrix: simd_float4x4 {
        translation(x, y, z) * rotationY(-heading) * rotationX(pitch)
    }

    /// Whether the car's centre is within `m` of (x, z) on the ground (index.js: the cabin's range).
    public func within(_ m: Double, x: Double, z: Double) -> Bool {
        hypot(self.x - x, self.z - z) < m
    }

    /// Leaf `leaf` (0 or 1) of the door [z0, z1, side] (model.js DOORS) in the car's frame, as
    /// index.js draw() swings it: the doors open on the platform side (side +1) only, each leaf
    /// turning about its hinge at its own jamb.
    public static func doorLeaf(z0: Double, z1: Double, side: Double, leaf: Int, open: Double, halfWidth: Double, doors: StreetcarInfo.Doors) -> simd_float4x4 {
        let angle = (side > 0 ? open : 0) * doors.swing
        let turn = side > 0 ? (leaf == 1 ? Double.pi + angle : -angle) : (leaf == 1 ? Double.pi - angle : angle)
        return translation(side * (halfWidth - doors.inset), 0, leaf == 1 ? z1 : z0) * rotationY(turn)
    }

    /// The destination sign at the end `end` (-1 the end the car runs toward, 1 the other) in the
    /// car's frame, facing out (index.js draw()).
    public static func sign(end: Int, y: Double, z: Double) -> simd_float4x4 {
        translation(0, y, Double(end) * z) * rotationY(end < 0 ? Double.pi : 0)
    }
}

/// One of the F line's riders inside a car or in its doorway at a tick, as the game's cabin
/// places them (waterfront/streetcar/cabin/aboard.mjs; drive-core.mjs STREETCAR_RIDER_ROW): the
/// car (its place in StreetcarInfo.cars; nil in a doorway, where the place is the world's), seated
/// or standing, the body they wear (its place in the scene's rider bodies), and where: in the
/// car's frame over its rail top, turned `yaw` about the up axis (three.js rotation.y).
public struct StreetcarRider: Equatable {
    public enum Pose: Int { case seated = 0, standing = 1 }
    public var car: Int?
    public var pose: Pose
    public var body: Int
    public var x: Double
    public var y: Double
    public var z: Double
    public var yaw: Double

    public init(car: Int?, pose: Pose, body: Int, x: Double, y: Double, z: Double, yaw: Double) {
        self.car = car; self.pose = pose; self.body = body; self.x = x; self.y = y; self.z = z; self.yaw = yaw
    }

    /// A rider's numbers in a packed list (drive-core.mjs STREETCAR_RIDER_ROW).
    public static let width = 7

    /// The riders of a packed list (rows of `width` numbers; an unfinished last row is left out).
    public static func riders(packed values: [Double]) -> [StreetcarRider] {
        var out: [StreetcarRider] = []
        var at = 0
        while at + width <= values.count {
            let v = values[at..<(at + width)].map { $0.isFinite ? $0 : 0 }
            let base = v.startIndex
            let car = Int(v[base].rounded())
            out.append(StreetcarRider(car: car >= 0 ? car : nil, pose: Pose(rawValue: Int(v[base + 1].rounded())) ?? .standing,
                                      body: max(Int(v[base + 2].rounded()), 0), x: v[base + 3], y: v[base + 4], z: v[base + 5], yaw: v[base + 6]))
            at += width
        }
        return out
    }

    /// The body's place: in its car's frame (a child of the car drawn at StreetcarPose.matrix), or
    /// the world's in a doorway (index.js passengers: `local.compose(pos, q, one)`, q a turn of `yaw` about +y).
    public var matrix: simd_float4x4 {
        translation(x, y, z) * rotationY(yaw)
    }

    /// Those the cabin draws for a viewer at (x, z) (index.js passengers): a car's riders while the
    /// car is within `cabinM`, those in a doorway while any car is, at most `cap` of one body in one
    /// pose (the first in the list), and none of a body outside `bodies`.
    public static func drawn(_ riders: [StreetcarRider], cars: [StreetcarPose], cabinM: Double, cap: Int, bodies: Int, x: Double, z: Double) -> [StreetcarRider] {
        let near = cars.map { $0.within(cabinM, x: x, z: z) }
        var filled: [Int: Int] = [:]
        var out: [StreetcarRider] = []
        for rider in riders {
            let inRange: Bool
            if let car = rider.car { inRange = near.indices.contains(car) && near[car] } else { inRange = near.contains(true) }
            guard inRange, rider.body < bodies else { continue }
            let key = rider.body * 2 + rider.pose.rawValue
            let slot = filled[key, default: 0]
            guard slot < cap else { continue }
            filled[key] = slot + 1
            out.append(rider)
        }
        return out
    }
}

/// The F line's two streetcars on the Fisherman's Wharf loop (since Dec 30), as the drive core runs
/// them (DriveCore.wharfStreetcars(): visionos/core/wharf-streetcars.mjs info). Their service is the
/// web game's own (waterfront/wharf-streetcar/service.mjs: west on Jefferson St, south on Jones St to
/// lay over at Jones & Beach, east on Beach St and one block of Powell St back, stopping at the three
/// real stops with the doors open, keeping their spacing, stopping short of anything on their rails,
/// and off the street while a race holds it); the core hands each car's pose a tick at a time
/// (WharfStreetcarPose). The rails and the overhead line are the scenery's. Nothing here decides
/// where a car is.
public struct WharfStreetcarInfo: Decodable, Equatable {
    /// One of the loop's stops: where a car's middle halts.
    public struct Stop: Decodable, Equatable {
        public var id: String
        public var name: String
        public var x: Double
        public var z: Double
    }
    public var source: String
    public var cars: [String]
    /// The box round the loop (site.mjs BOX: x0, z0, x1, z1).
    public var box: [Double]
    /// index.js view: the cars are built once the viewer comes within `wakeM` of the box, and drawn
    /// while within `hideM` of it.
    public var wakeM: Double
    public var hideM: Double
    /// How index.js swings a door leaf (as the Embarcadero's cars).
    public var doors: StreetcarInfo.Doors
    public var fields: [String]
    /// The sign the cars show at both ends (the scene's streetcar sign node for it).
    public var sign: String
    public var length: Double
    public var stops: [Stop]
    /// How many overhead poles stand along the loop (solid to the cab; drawn in the scenery).
    public var poles: Int
    /// How far (x, z) is from the loop's box (index.js boxDistance).
    public func boxDistance(x: Double, z: Double) -> Double {
        guard box.count == 4 else { return .infinity }
        return hypot(max(box[0] - x, 0, x - box[2]), max(box[1] - z, 0, z - box[3]))
    }
}

/// What index.js view() decides for a viewer: nothing is built until the viewer first comes within
/// wakeM of the loop's box, and once built the cars are drawn while the viewer is within hideM.
public struct WharfStreetcarView: Equatable {
    public private(set) var built = false
    public init() {}
    /// Whether the cars are drawn for a viewer at (x, z), as index.js view() leaves its group.
    public mutating func shown(_ info: WharfStreetcarInfo, x: Double, z: Double) -> Bool {
        let d = info.boxDistance(x: x, z: z)
        if !built, d < info.wakeM { built = true }
        return built && d < info.hideM
    }
}

/// One of the Wharf loop's streetcars at a tick, as index.js draw() places it: the body over the rail
/// top between its trucks (service.mjs carPose), its doors' opening while it dwells at a stop (0 shut
/// to 1), and whether a race holds it off the street (`away`: folded out of sight).
public struct WharfStreetcarPose: Equatable {
    public var x: Double
    public var y: Double
    public var z: Double
    public var heading: Double
    public var pitch: Double
    public var open: Double
    public var away: Bool
    public var v: Double
    public init(x: Double, y: Double, z: Double, heading: Double, pitch: Double, open: Double, away: Bool, v: Double) {
        self.x = x; self.y = y; self.z = z; self.heading = heading; self.pitch = pitch; self.open = open; self.away = away; self.v = v
    }
    /// A car's numbers in a packed list (wharf-streetcars.mjs WHARF_CAR_FIELDS).
    public static let width = 8
    /// The cars of a packed list (rows of `width` numbers; an unfinished last row is left out).
    public static func cars(packed values: [Double]) -> [WharfStreetcarPose] {
        var out: [WharfStreetcarPose] = []
        var at = 0
        while at + width <= values.count {
            let v = values[at..<(at + width)].map { $0.isFinite ? $0 : 0 }
            let base = v.startIndex
            out.append(WharfStreetcarPose(x: v[base], y: v[base + 1], z: v[base + 2], heading: v[base + 3], pitch: v[base + 4],
                                          open: min(max(v[base + 5], 0), 1), away: v[base + 6] > 0.5, v: v[base + 7]))
            at += width
        }
        return out
    }
    /// The cars a share `t` (0...1) of the way from one tick's to the next. A car that went off the
    /// street or came back, or jumped (a new drive), is drawn as the later tick has it.
    public static func between(_ a: [WharfStreetcarPose], _ b: [WharfStreetcarPose], _ t: Double) -> [WharfStreetcarPose] {
        guard t < 1, a.count == b.count else { return b }
        let share = min(max(t, 0), 1)
        return zip(a, b).map { was, now in
            guard was.away == now.away, hypot(now.x - was.x, now.z - was.z) < StreetcarPose.jumpM else { return now }
            let mix = { (p: Double, q: Double) in p + (q - p) * share }
            let turn = remainder(now.heading - was.heading, 2 * Double.pi)
            return WharfStreetcarPose(x: mix(was.x, now.x), y: mix(was.y, now.y), z: mix(was.z, now.z), heading: was.heading + turn * share,
                                      pitch: mix(was.pitch, now.pitch), open: mix(was.open, now.open), away: now.away, v: mix(was.v, now.v))
        }
    }
    /// The car in the game's coordinates as index.js draws it: at (x, y, z), turned YXZ by (pitch, -heading, 0).
    public var matrix: simd_float4x4 {
        translation(x, y, z) * rotationY(-heading) * rotationX(pitch)
    }
}
