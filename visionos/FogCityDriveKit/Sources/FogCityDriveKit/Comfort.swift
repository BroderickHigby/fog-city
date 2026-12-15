import Foundation

/// The player's comfort choices. Reduce Motion follows the system setting unless the player overrides it.
public struct ComfortSettings: Codable, Equatable {
    public enum Vignette: String, Codable, CaseIterable { case off, gentle, strong }
    public var vignette: Vignette
    /// nil: follow the system's Reduce Motion.
    public var reduceMotionOverride: Bool?
    public init(vignette: Vignette = .gentle, reduceMotionOverride: Bool? = nil) {
        self.vignette = vignette
        self.reduceMotionOverride = reduceMotionOverride
    }
    public func reduceMotion(system: Bool) -> Bool { reduceMotionOverride ?? system }
}

/// A comfort vignette: the edges of the view darken while the car turns hard, brakes hard or is
/// knocked, and clear again on a straight road. Head turns never trigger it (only the car's motion).
public struct ComfortVignette {
    public var settings: ComfortSettings
    public var reduceMotion: Bool
    public private(set) var strength: Double = 0
    private var lastSpeed: Double?

    public init(settings: ComfortSettings = ComfortSettings(), reduceMotion: Bool = false) {
        self.settings = settings
        self.reduceMotion = reduceMotion
    }

    /// The vignette's strength (0 clear ... 1 darkest) after a frame of `dt` seconds.
    public mutating func update(frame: DriveFrame, dt: Double) -> Double {
        let dt = max(dt, 1e-4)
        let accel = lastSpeed.map { abs(frame.speed - $0) / dt } ?? 0
        lastSpeed = frame.speed
        let turn = abs(frame[.yawRate])
        let gain: Double
        switch settings.vignette {
        case .off: gain = 0
        case .gentle: gain = reduceMotion ? 0.8 : 0.55
        case .strong: gain = 1
        }
        // Turning faster than 0.35 rad/s, or speeding up or slowing faster than 3 m/s², starts to close in.
        let motion = max(0, turn - 0.35) / 1.2 + max(0, accel - 3) / 12 + (frame.tumble ? 1 : 0)
        let target = min(1, motion) * gain
        // Closing in is quick, opening out is slow, so it does not flicker.
        let rate = target > strength ? 6.0 : 1.6
        strength += (target - strength) * (1 - exp(-rate * dt))
        if settings.vignette == .off { strength = 0 }
        return strength
    }

    public mutating func reset() {
        strength = 0
        lastSpeed = nil
    }
}
