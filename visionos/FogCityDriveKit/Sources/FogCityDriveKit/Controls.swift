import Foundation

/// How the player drives.
public enum ControlMode: String, Codable, CaseIterable, Identifiable {
    /// A game controller (the web game's controller mapping).
    case controller
    /// Look at a pedal or a steering button and pinch to hold it.
    case gazePinch
    /// The Ride Along driver steers and holds the lane; the player only sets the pace (one pinch, or a trigger).
    case assisted
    public var id: String { rawValue }
}

/// A controller's state in the standard gamepad layout the web game reads (main.js manualInput).
public struct PadState: Equatable {
    public var stickX: Double = 0
    public var stickY: Double = 0
    public var rightTrigger: Double = 0
    public var leftTrigger: Double = 0
    public var rightShoulder: Double = 0
    public var leftShoulder: Double = 0
    public var rightStickClick = false
    public var a = false, b = false, x = false, y = false
    public var menu = false, options = false
    public var dpadLeft = false, dpadRight = false, dpadUp = false, dpadDown = false
    public init() {}
}

/// The held buttons of the gaze-and-pinch panel. In a race `handbrake` is the drift button and `boost` fires a NOS burst.
/// `horn` is the panel's Horn, held as long as it sounds.
public struct TouchState: Equatable {
    public var gas = false, brake = false, left = false, right = false, handbrake = false, boost = false
    public var horn = false
    public init() {}
}

/// The horn's button, held or not, as the web game reads it each step (main.js: `const padHonk =
/// padHorn(pad, { quiet: padInMenu, onFoot: Boolean(walking.player) }), horn = foot('h') || padHonk ||
/// touch.has('horn');` and `hornHeld`; pad-buttons.mjs padHorn: a click of the right stick): the H key,
/// the right stick's click or the panel's Horn. A press sounds it and turns the nearest people to look
/// (DriveCommand.horn); letting go ends the sound. (A is the boost.)
public struct HornKey: Equatable {
    public enum Edge: Equatable { case press, release }
    public private(set) var held = false
    public init() {}
    public static func isDown(pad: PadState?, touch: TouchState, key: Bool) -> Bool { key || (pad?.rightStickClick ?? false) || touch.horn }
    /// The horn's button now; a press or a let-go when it changed since the last call.
    public mutating func update(_ now: Bool) -> Edge? {
        defer { held = now }
        guard now != held else { return nil }
        return now ? .press : .release
    }
}

/// Assisted driving's pace and lane, changed by taps.
public struct AssistState: Equatable {
    /// Cruise speeds the player steps through (m/s): 20, 30 and 40 mph.
    public static let paces: [Double] = [8.94, 13.41, 17.88]
    /// In a race, the paces are shares of the top speed of the game's cautious race driver: easy, quick, flat out.
    public static let racePaces: [Double] = [0.6, 0.8, 1]
    public var moving = false
    public var pace = 1
    public var lane: Double = 0
    public init() {}
    public var cruise: Double { moving ? AssistState.paces[min(max(pace, 0), AssistState.paces.count - 1)] : 0 }
    public var raceGas: Double { moving ? AssistState.racePaces[min(max(pace, 0), AssistState.racePaces.count - 1)] : 0 }
    public mutating func shiftLane(_ by: Double) { lane = min(max(lane + by, -3.5), 3.5) }
}

/// One tick's input from whichever controls are in use. The controller always works, whatever the mode,
/// so a player who picks up a controller mid-drive can just drive.
public struct DriveControls {
    public init() {}

    /// `racing`: the race's key map is on (from the count to the line), so assisted driving races.
    public func input(mode: ControlMode, pad: PadState?, touch: TouchState, assist: AssistState, keys: DigitalKeys = [], racing: Bool = false) -> DriveInput {
        if mode == .assisted {
            // a trigger or a held pedal on the panel overrides the cruise: right trigger for more, left to slow
            let gas = max(pad?.rightTrigger ?? 0, touch.gas ? 1 : 0)
            let brake = max(pad?.leftTrigger ?? 0, touch.brake ? 1 : 0)
            let laneNudge = (pad.map { abs($0.stickX) > 0.4 ? $0.stickX * 1.5 : 0 } ?? 0)
            let boost = racing && (touch.boost || (pad?.wantsBoost ?? false) || keys.contains(.kickdown))
            if gas > 0.05 || brake > 0.05 { return .assist(cruise: 0, gas: gas, brake: brake, lane: assist.lane + laneNudge, boost: boost) }
            if racing { return .assist(cruise: 0, gas: assist.raceGas, brake: assist.moving ? 0 : 0.6, lane: assist.lane + laneNudge, boost: boost) }
            return .assist(cruise: assist.cruise, gas: 0, brake: assist.moving ? 0 : 0.6, lane: assist.lane + laneNudge)
        }
        if !keys.isEmpty { return .digital(keys) }
        if let pad, mode == .controller || pad.isActive {
            return .pad(stickX: pad.stickX, rt: pad.rightTrigger, lt: pad.leftTrigger, rb: pad.rightShoulder, rs: pad.rightStickClick, lb: pad.leftShoulder > 0.5, a: pad.a, b: pad.b)
        }
        var held: DigitalKeys = []
        if touch.gas { held.insert(.gas) }
        if touch.brake { held.insert(.reverse) }
        if touch.left { held.insert(.left) }
        if touch.right { held.insert(.right) }
        if touch.handbrake { held.insert(.handbrake) }
        if touch.boost { held.insert(.kickdown) }
        return .digital(held)
    }
}

public extension PadState {
    /// Any driving control off its rest position.
    var isActive: Bool { abs(stickX) > 0.1 || rightTrigger > 0.02 || leftTrigger > 0.02 || rightShoulder > 0.02 || leftShoulder > 0.02 || rightStickClick || a || b }
    /// The race's boost buttons (waterfront/pad-buttons.mjs padBoost with `race`): A or the left shoulder.
    var wantsBoost: Bool { a || leftShoulder > 0.5 }
}
