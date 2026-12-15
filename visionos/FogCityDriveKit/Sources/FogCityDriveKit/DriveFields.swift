import Foundation

/// Fields of a packed frame, in the order of FRAME_FIELDS in visionos/core/drive-core.mjs.
/// DriveCoreTests checks this list against the bundle, so a change there fails here first.
public enum FrameField: Int, CaseIterable {
    case tick, x, y, z, heading, pitch, roll, speed, lateral, yawRate, steer
    case grounded, hits, impactSpeed, bodyOffset, bodyPitch, bodyRoll
    case wheel0, wheel1, wheel2, wheel3
    case routeS, routeD, routeDist, best, finished, wrongWay, offer, rejoinIn, recoveries
    case toppled, hitSpeed, kerb, soft, tumble, throttle, steerInput
    case torque, humHz, humGain, tyreGain, tyreCutoff, toneCutoff

    public static var names: [String] { allCases.map { "\($0)" } }
}

/// Fields of a packed render pose, in the order of POSE_FIELDS in visionos/core/drive-core.mjs.
public enum PoseField: Int, CaseIterable {
    case x, y, z, heading, pitch, roll, springOffset, springPitch, springRoll
    case steer, speed, grounded, wheel0, wheel1, wheel2, wheel3, tumble

    public static var names: [String] { allCases.map { "\($0)" } }
}

/// One sim tick's state (metres, m/s, radians; headings are compass bearings, clockwise from north = -z).
public struct DriveFrame: Equatable {
    public var values: [Double]
    public init(values: [Double]) {
        self.values = values.count >= FrameField.allCases.count ? values : values + Array(repeating: 0, count: FrameField.allCases.count - values.count)
    }
    public static let zero = DriveFrame(values: Array(repeating: 0, count: FrameField.allCases.count))
    public subscript(_ field: FrameField) -> Double { values[field.rawValue] }

    public var tick: Int { Int(self[.tick]) }
    public var speed: Double { self[.speed] }
    public var routeS: Double { self[.routeS] }
    public var finished: Bool { self[.finished] > 0.5 }
    public var wrongWay: Bool { self[.wrongWay] > 0.5 }
    public var kerb: Bool { self[.kerb] > 0.5 }
    public var tumble: Bool { self[.tumble] > 0.5 }
    /// 0 none, 1 off the course, 2 stuck (the race's help offer).
    public var offer: Int { Int(self[.offer]) }
}

/// The cab as the web game draws it between two ticks: the chassis at (x, y, z) turned YXZ by
/// (pitch, -heading, -roll), the sprung body raised by springOffset and turned by (springPitch, 0, springRoll).
public struct DrivePose: Equatable {
    public var values: [Double]
    public init(values: [Double]) {
        self.values = values.count >= PoseField.allCases.count ? values : values + Array(repeating: 0, count: PoseField.allCases.count - values.count)
    }
    public subscript(_ field: PoseField) -> Double { values[field.rawValue] }
    public static func standing(x: Double, y: Double, z: Double, heading: Double) -> DrivePose {
        var v = Array(repeating: 0.0, count: PoseField.allCases.count)
        v[PoseField.x.rawValue] = x; v[PoseField.y.rawValue] = y; v[PoseField.z.rawValue] = z
        v[PoseField.heading.rawValue] = heading; v[PoseField.grounded.rawValue] = 1
        return DrivePose(values: v)
    }
}

/// Something that happened during a tick (visionos/core/drive-core.mjs events).
public struct DriveEvent: Decodable, Equatable {
    public var type: String
    public var speed: Double?
    public var x: Double?
    public var z: Double?
    public var heading: Double?
    public var s: Double?
    public var id: String?
    public var kind: String?
    public var nx: Double?
    public var nz: Double?
    public var wall: Bool?
}

/// What the core says about itself and its slice (core.info()).
public struct DriveInfo: Decodable {
    public var coreVersion: Int
    public var simVersion: Int
    public var dt: Double
    public var slice: String
    public var sliceVersion: String
    public var name: String
    public var start: Double
    public var finish: Double
    public var finishName: String
    public var to: Double
    public var maxSpeed: Double
}
