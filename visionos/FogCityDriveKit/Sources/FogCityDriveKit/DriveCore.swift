import Foundation
import JavaScriptCore

/// Keys of a digital tick (visionos/core/bridge.mjs KEYS): the keyboard's and the gaze-and-pinch pedals and steering.
public struct DigitalKeys: OptionSet, Hashable {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static let gas = DigitalKeys(rawValue: 1)
    public static let reverse = DigitalKeys(rawValue: 2)
    public static let left = DigitalKeys(rawValue: 4)
    public static let right = DigitalKeys(rawValue: 8)
    public static let handbrake = DigitalKeys(rawValue: 16)
    public static let kickdown = DigitalKeys(rawValue: 32)
}

/// One tick's controls, as the web game's own control paths take them.
public enum DriveInput: Equatable {
    /// A controller in the standard gamepad layout: left stick x, right and left triggers, right shoulder (hand brake), right stick click (kickdown).
    case pad(stickX: Double, rt: Double, lt: Double, rb: Double, rs: Bool)
    /// Digital pedals and steering (keyboard; gaze-and-pinch buttons).
    case digital(DigitalKeys)
    /// Assisted driving: the game's Ride Along driver steers and holds the lane; the player sets the pace.
    /// `cruise` m/s, or `gas` 0...1 lets the driver go as fast as the road allows; `brake` 0...1; `lane` shifts the lane (m, + right).
    case assist(cruise: Double, gas: Double, brake: Double, lane: Double)
    /// The car's own controls: throttle -1...1 (below 0 brakes, then reverses), steer -1...1, hand brake 0...1.
    case raw(throttle: Double, steer: Double, handbrake: Double, kickdown: Bool)

    public static let idle = DriveInput.raw(throttle: 0, steer: 0, handbrake: 0, kickdown: false)

    /// The bridge's tick(mode, a, b, c, d, e).
    var call: [Double] {
        switch self {
        case let .pad(x, rt, lt, rb, rs): return [0, x, rt, lt, rb, rs ? 1 : 0]
        case let .digital(keys): return [1, Double(keys.rawValue), 0, 0, 0, 0]
        case let .assist(cruise, gas, brake, lane): return [2, cruise, gas, brake, lane, 0]
        case let .raw(throttle, steer, handbrake, kickdown): return [3, throttle, steer, handbrake, kickdown ? 1 : 0, 0]
        }
    }
}

public enum DriveCoreError: Error, CustomStringConvertible {
    case script(String)
    case missing(String)
    public var description: String {
        switch self {
        case let .script(message): return "drive core script error: \(message)"
        case let .missing(what): return "drive core is missing \(what)"
        }
    }
}

/// The web game's driving code (visionos/FogCityVision/Resources/DriveCore.js, built from the game's
/// own modules) running in JavaScriptCore on a slice exported from the game's world. Swift adds no
/// driving rule: every tick, grounding, collision and put-back comes from the game's code.
/// Not thread-safe: call it from one thread (the app's update loop).
public final class DriveCore {
    public let context: JSContext
    private let bridge: JSValue
    public let info: DriveInfo
    /// The drive hum's chord over FrameField.humHz: (frequency ratio, level), from waterfront/drive-sound.mjs.
    public let humChord: [(ratio: Double, level: Double)]
    public private(set) var frame: DriveFrame
    public private(set) var lastScriptError: String?

    public init(bundleSource: String, sliceText: String, virtualMachine: JSVirtualMachine? = nil) throws {
        let made: JSContext? = virtualMachine.flatMap { JSContext(virtualMachine: $0) } ?? JSContext()
        guard let context = made else { throw DriveCoreError.missing("a JavaScript context") }
        self.context = context
        var thrown: String?
        context.exceptionHandler = { _, exception in thrown = exception?.toString() ?? "unknown exception" }
        context.evaluateScript(bundleSource, withSourceURL: URL(string: "fogcity://DriveCore.js"))
        if let thrown { throw DriveCoreError.script(thrown) }
        guard let api = context.objectForKeyedSubscript("FogCityDriveCore"), !api.isUndefined else { throw DriveCoreError.missing("FogCityDriveCore") }
        context.setObject(sliceText, forKeyedSubscript: "__fogCitySlice" as NSString)
        let bridge = context.evaluateScript("(function () { var b = FogCityDriveCore.createBridge(__fogCitySlice); __fogCitySlice = undefined; return b; })()")
        if let thrown { throw DriveCoreError.script(thrown) }
        guard let bridge, bridge.isObject else { throw DriveCoreError.missing("the bridge") }
        self.bridge = bridge
        let infoText = bridge.invokeMethod("info", withArguments: [])?.toString() ?? "{}"
        info = try JSONDecoder().decode(DriveInfo.self, from: Data(infoText.utf8))
        let chord = api.objectForKeyedSubscript("HUM_CHORD")?.toArray() as? [[NSNumber]] ?? []
        humChord = chord.compactMap { $0.count == 2 ? (ratio: $0[0].doubleValue, level: $0[1].doubleValue) : nil }
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("frame", withArguments: [])))
        context.exceptionHandler = { [weak self] _, exception in self?.lastScriptError = exception?.toString() }
    }

    public convenience init(bundleURL: URL, sliceURL: URL) throws {
        try self.init(bundleSource: String(contentsOf: bundleURL, encoding: .utf8), sliceText: String(contentsOf: sliceURL, encoding: .utf8))
    }

    /// The bundle's own list of a packed frame's fields (FRAME_FIELDS) and render pose fields (POSE_FIELDS).
    public func scriptFieldNames() -> (frame: [String], pose: [String]) {
        let api = context.objectForKeyedSubscript("FogCityDriveCore")
        return (api?.objectForKeyedSubscript("FRAME_FIELDS")?.toArray() as? [String] ?? [],
                api?.objectForKeyedSubscript("POSE_FIELDS")?.toArray() as? [String] ?? [])
    }

    /// One 60 Hz tick (info.dt).
    @discardableResult
    public func step(_ input: DriveInput) -> DriveFrame {
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("tick", withArguments: input.call)))
        return frame
    }

    /// The cab between the last two ticks (alpha 0...1), through the game's body filter for a render frame of `dt` seconds.
    public func pose(alpha: Double, dt: Double) -> DrivePose {
        DrivePose(values: DriveCore.doubles(bridge.invokeMethod("pose", withArguments: [alpha, dt])))
    }

    /// Events since the last call.
    public func takeEvents() -> [DriveEvent] {
        guard let text = bridge.invokeMethod("events", withArguments: [])?.toString(), text != "[]" else { return [] }
        return (try? JSONDecoder().decode([DriveEvent].self, from: Data(text.utf8))) ?? []
    }

    /// Back to the start grid.
    public func reset() {
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("reset", withArguments: [])))
    }

    /// Put the car back on the course, rolling (the race's R).
    public func recover() {
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("recover", withArguments: [])))
    }

    static func doubles(_ value: JSValue?) -> [Double] {
        guard let value, value.isArray || value.isObject else { return [] }
        let count = Int(value.objectForKeyedSubscript("length")?.toInt32() ?? 0)
        var out = [Double](repeating: 0, count: count)
        for i in 0..<count {
            let d = value.atIndex(i)?.toDouble() ?? 0
            out[i] = d.isFinite ? d : 0
        }
        return out
    }
}
