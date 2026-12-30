import Foundation
import simd

/// One of the work zone's traffic cones as a "cone" event tells it. The web game stands three
/// loose cones by the kerb just past the start (waterfront/roadside.js createRoadside), each a
/// body with real mass that the car sends skidding and that tips over as it goes; where each one
/// is, how it is turned and how far it has tipped are the drive core's (visionos/core/
/// drive-core.mjs CONES, the game's lines mirrored there). A new drive and the race at its grid
/// tell every cone, standing; a struck one is told each tick while it moves, the last with `rest`.
/// Since the game's knockables became rigid bodies (Dec 24) a struck cone tumbles: it may go over
/// its tip and roll, and the event says how the body has turned it (`q`).
public struct ConePose: Equatable {
    /// Which cone (0, 1, 2: the game's "cone-0" ...).
    public var index: Int
    /// Where the model's foot is, in the game's metres.
    public var x: Double
    public var y: Double
    public var z: Double
    /// Its compass heading (radians): the model is turned by `-heading` about the vertical.
    public var heading: Double
    /// How far it has tipped from upright (radians): about the level x axis after that turn while
    /// it has never been struck; once struck, the angle between its own up and the sky's
    /// (knockables/body.mjs tiltOf), its turn being `q`.
    public var tilt: Double
    /// Standing at its place, or lying still after a strike.
    public var rest: Bool
    /// Once struck, how the knocks have turned the model about its foot, as a quaternion (x, y, z, w):
    /// the body's turn with the cone's own turn at its place in it (drive-core conePose, as
    /// knockables/pose.js knockedMatrix draws it). Nil for a cone standing where it was put.
    public var q: SIMD4<Double>?

    public init(index: Int, x: Double, y: Double, z: Double, heading: Double = 0, tilt: Double = 0, rest: Bool = true, q: SIMD4<Double>? = nil) {
        self.index = index; self.x = x; self.y = y; self.z = z; self.heading = heading; self.tilt = tilt; self.rest = rest; self.q = q
    }

    /// From a "cone" event; nil for any other event, or one that does not say where the cone is.
    public init?(_ event: DriveEvent) {
        guard event.type == "cone", let index = event.index, index >= 0,
              let x = event.x, let y = event.y, let z = event.z, x.isFinite, y.isFinite, z.isFinite else { return nil }
        var turn: SIMD4<Double>? = nil
        if let q = event.q, q.count == 4, q.allSatisfy({ $0.isFinite }) { turn = SIMD4<Double>(q[0], q[1], q[2], q[3]) }
        self.init(index: index, x: x, y: y, z: z, heading: event.heading ?? 0, tilt: event.tilt ?? 0, rest: event.rest ?? false, q: turn)
    }

    /// The cone's model in the game's coordinates, as the web game turns it: standing, by its x and
    /// y angles as three.js does (Rx Ry: about the vertical first, then tipped about the level x axis);
    /// struck, by the body's turn about its foot.
    public var matrix: simd_float4x4 {
        if let q {
            let turn = simd_normalize(simd_quatf(ix: Float(q.x), iy: Float(q.y), iz: Float(q.z), r: Float(q.w)))
            return translation(x, y, z) * simd_float4x4(turn)
        }
        return translation(x, y, z) * rotationX(tilt) * rotationY(-heading)
    }

    /// The last word of a frame's events on each cone, by its index.
    public static func latest(_ events: [DriveEvent]) -> [Int: ConePose] {
        var out: [Int: ConePose] = [:]
        for event in events where event.type == "cone" {
            if let pose = ConePose(event) { out[pose.index] = pose }
        }
        return out
    }
}
