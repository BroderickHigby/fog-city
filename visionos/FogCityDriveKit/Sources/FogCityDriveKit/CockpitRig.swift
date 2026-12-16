import Foundation
import simd

/// Where the player's head was when they recentered, in the immersive space's frame.
public struct RigCalibration: Equatable {
    public var head: SIMD3<Float>
    /// Yaw of where the player faced (radians, about +y; 0 faces -z).
    public var yaw: Float
    public init(head: SIMD3<Float>, yaw: Float) {
        self.head = head
        self.yaw = yaw
    }
    /// A seated player before any head tracking: eyes 1.2 m over the floor, facing -z.
    public static let seated = RigCalibration(head: SIMD3<Float>(0, 1.2, 0), yaw: 0)

    /// From a head (device) transform: its position and the yaw of its forward (-z) axis, ignoring pitch and roll.
    public static func from(head m: simd_float4x4) -> RigCalibration {
        let forward = -SIMD3<Float>(m.columns.2.x, m.columns.2.y, m.columns.2.z)
        let flat = SIMD2<Float>(forward.x, forward.z)
        let yaw = simd_length(flat) > 1e-4 ? atan2(-flat.x, -flat.y) : 0
        return RigCalibration(head: SIMD3<Float>(m.columns.3.x, m.columns.3.y, m.columns.3.z), yaw: yaw)
    }
}

/// How the cockpit moves around the player.
public struct RigSettings: Equatable {
    /// Reduce Motion: the cab stays level and still around the player (no pitch, roll or bounce), the road's
    /// rises are followed more slowly, and a roll-over is never shown as the cab turning over.
    public var reduceMotion: Bool
    /// How quickly the view follows the road's height (seconds).
    public var heaveTime: Double
    public init(reduceMotion: Bool = false, heaveTime: Double? = nil) {
        self.reduceMotion = reduceMotion
        self.heaveTime = heaveTime ?? (reduceMotion ? 0.45 : 0.12)
    }
}

/// Transforms for one drawn frame. `world` takes the game's coordinates (metres, +x east, +y up, +z
/// south) to the immersive space. `chassis` and `body` place the cab inside the game's coordinates.
public struct RigOutput {
    public var world: simd_float4x4
    public var chassis: simd_float4x4
    public var body: simd_float4x4
    /// Where the driver's eye is in the game's coordinates this frame.
    public var eyeInGame: SIMD3<Double>
}

/// The seated cockpit: the world moves around the player, never the player's head. The world only
/// turns about the vertical and slides, so the horizon stays level whatever the car does; looking
/// around is the headset's own head tracking and never steers. The cab (open top, so nothing hides
/// the view behind) carries the car's pitch and roll around the player instead.
public struct CockpitRig {
    /// The driver's eye in the cab's model frame (scene.json cab.eye: where the game's own seated driver has their eyes).
    public var eye: SIMD3<Double>
    public var calibration: RigCalibration
    public var settings: RigSettings
    private var smoothedY: Double?

    public init(eye: SIMD3<Double>, calibration: RigCalibration = .seated, settings: RigSettings = RigSettings()) {
        self.eye = eye
        self.calibration = calibration
        self.settings = settings
    }

    /// Forget the smoothed height (after a put-back or a reset).
    public mutating func snap() { smoothedY = nil }

    public mutating func update(pose: DrivePose, dt: Double) -> RigOutput {
        let x = pose[.x], y = pose[.y], z = pose[.z], heading = pose[.heading]
        // Height: follow the road's rises smoothly; jumps of more than 2 m (a put-back) snap.
        if let s = smoothedY, abs(y - s) < 2 {
            let k = 1 - exp(-max(dt, 0) / max(settings.heaveTime, 1e-3))
            var next = s + (y - s) * k
            next = min(max(next, y - 0.35), y + 0.35)
            smoothedY = next
        } else {
            smoothedY = y
        }
        let ySmooth = smoothedY ?? y
        let tumble = pose[.tumble] > 0.5
        let calm = settings.reduceMotion
        // The chassis as vehicle.js places it (YXZ: pitch, -heading, -roll); level when calm or tumbling.
        let pitch = (calm || tumble) ? 0 : pose[.pitch]
        let roll = (calm || tumble) ? 0 : pose[.roll]
        let chassisY = calm ? ySmooth : y
        let chassis = translation(x, chassisY, z) * rotationY(-heading) * rotationX(pitch) * rotationZ(-roll)
        let body = calm || tumble
            ? matrix_identity_float4x4
            : translation(0, pose[.springOffset], 0) * rotationX(pose[.springPitch]) * rotationZ(pose[.springRoll])
        // The eye on a level cab at the smoothed height: the world is placed so this point is the player's head.
        let c = cos(-heading), s = sin(-heading)
        let eyeX = x + c * eye.x + s * eye.z
        let eyeZ = z - s * eye.x + c * eye.z
        let eyeY = ySmooth + eye.y + (calm || tumble ? 0 : pose[.springOffset])
        let eyeInGame = SIMD3<Double>(eyeX, eyeY, eyeZ)
        let world = translation(Double(calibration.head.x), Double(calibration.head.y), Double(calibration.head.z))
            * rotationY(Double(calibration.yaw) + heading)
            * translation(-eyeX, -eyeY, -eyeZ)
        return RigOutput(world: world, chassis: chassis, body: body, eyeInGame: eyeInGame)
    }
}

public extension DrivePose {
    /// A car's chassis in the game's coordinates as the web game places it (vehicle.js: YXZ by pitch,
    /// -heading, -roll): the race's other cars, which are drawn in the world, not around the player.
    var chassisMatrix: simd_float4x4 {
        translation(self[.x], self[.y], self[.z]) * rotationY(-self[.heading]) * rotationX(self[.pitch]) * rotationZ(-self[.roll])
    }
    /// The sprung body inside the chassis.
    var bodyMatrix: simd_float4x4 {
        translation(0, self[.springOffset], 0) * rotationX(self[.springPitch]) * rotationZ(self[.springRoll])
    }
}

// Column-major 4x4 helpers (right-handed, y up), in Double then narrowed: positions are city-sized.
func translation(_ x: Double, _ y: Double, _ z: Double) -> simd_float4x4 {
    var m = matrix_identity_float4x4
    m.columns.3 = SIMD4<Float>(Float(x), Float(y), Float(z), 1)
    return m
}

func rotationY(_ a: Double) -> simd_float4x4 {
    let c = Float(cos(a)), s = Float(sin(a))
    return simd_float4x4(columns: (SIMD4<Float>(c, 0, -s, 0), SIMD4<Float>(0, 1, 0, 0), SIMD4<Float>(s, 0, c, 0), SIMD4<Float>(0, 0, 0, 1)))
}

func rotationX(_ a: Double) -> simd_float4x4 {
    let c = Float(cos(a)), s = Float(sin(a))
    return simd_float4x4(columns: (SIMD4<Float>(1, 0, 0, 0), SIMD4<Float>(0, c, s, 0), SIMD4<Float>(0, -s, c, 0), SIMD4<Float>(0, 0, 0, 1)))
}

func rotationZ(_ a: Double) -> simd_float4x4 {
    let c = Float(cos(a)), s = Float(sin(a))
    return simd_float4x4(columns: (SIMD4<Float>(c, s, 0, 0), SIMD4<Float>(-s, c, 0, 0), SIMD4<Float>(0, 0, 1, 0), SIMD4<Float>(0, 0, 0, 1)))
}

public extension simd_float4x4 {
    func transformPoint(_ p: SIMD3<Float>) -> SIMD3<Float> {
        let r = self * SIMD4<Float>(p, 1)
        return SIMD3<Float>(r.x, r.y, r.z)
    }
}
