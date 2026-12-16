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

/// One tick's controls, as the web game's own control paths take them. In a race the game's race key
/// map reads them (waterfront/race/input.mjs): the hand brake is the drift button, kickdown and the
/// left shoulder fire a NOS burst.
public enum DriveInput: Equatable {
    /// A controller in the standard gamepad layout: left stick x, right and left triggers, right shoulder
    /// (hand brake; the drift button in a race), right stick click (kickdown; NOS in a race), left shoulder (NOS in a race).
    case pad(stickX: Double, rt: Double, lt: Double, rb: Double, rs: Bool, lb: Bool = false)
    /// Digital pedals and steering (keyboard; gaze-and-pinch buttons).
    case digital(DigitalKeys)
    /// Assisted driving: the game's Ride Along driver steers and holds the lane; the player sets the pace.
    /// `cruise` m/s, or `gas` 0...1 lets the driver go as fast as the road allows; `brake` 0...1; `lane` shifts the lane (m, + right).
    /// In a race the game's cautious new player holds the race line: `gas` is the share of its top speed, `boost` fires a NOS burst.
    case assist(cruise: Double, gas: Double, brake: Double, lane: Double, boost: Bool = false)
    /// The car's own controls: throttle -1...1 (below 0 brakes, then reverses), steer -1...1, hand brake 0...1; `brake` 0...1 is the race's brake pedal.
    case raw(throttle: Double, steer: Double, handbrake: Double, kickdown: Bool, brake: Double = 0)
    /// The game's race test driver at the wheel (the unattended drive); `boost`: it fires its NOS.
    case driver(boost: Bool = true)

    public static let idle = DriveInput.raw(throttle: 0, steer: 0, handbrake: 0, kickdown: false)

    /// The bridge's tick(mode, a, b, c, d, e, f).
    var call: [Double] {
        switch self {
        case let .pad(x, rt, lt, rb, rs, lb): return [0, x, rt, lt, rb, rs ? 1 : 0, lb ? 1 : 0]
        case let .digital(keys): return [1, Double(keys.rawValue), 0, 0, 0, 0, 0]
        case let .assist(cruise, gas, brake, lane, boost): return [2, cruise, gas, brake, lane, boost ? 1 : 0, 0]
        case let .raw(throttle, steer, handbrake, kickdown, brake): return [3, throttle, steer, handbrake, kickdown ? 1 : 0, brake, 0]
        case let .driver(boost): return [4, boost ? 1 : 0, 0, 0, 0, 0, 0]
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
    /// The bundle's bridge (visionos/core/bridge.mjs); the tests reach the drive core behind it to stand the cab somewhere.
    let bridge: JSValue
    public let info: DriveInfo
    /// The drive hum's chord over FrameField.humHz: (frequency ratio, level), from waterfront/drive-sound.mjs.
    public let humChord: [(ratio: Double, level: Double)]
    public private(set) var frame: DriveFrame
    public private(set) var lastScriptError: String?
    /// The race on now (startRace), or nil in a free drive (reset).
    public private(set) var race: RaceInfo?
    /// How many people populate(people:) put on the pavements; 0 until then.
    public private(set) var people = 0
    /// The taxi shift on now (startShift), or nil.
    public private(set) var shift: ShiftInfo?

    /// `traffic`: the street's moving traffic runs (the web game's own, waterfront/traffic.mjs:
    /// traffic() lists its cars), and the assisted drive keeps the game's road rules among it. It
    /// costs every tick the stepping of the cars round the cab; the app drives with it.
    public init(bundleSource: String, sliceText: String, traffic: Bool = false, virtualMachine: JSVirtualMachine? = nil) throws {
        let made: JSContext? = virtualMachine.flatMap { JSContext(virtualMachine: $0) } ?? JSContext()
        guard let context = made else { throw DriveCoreError.missing("a JavaScript context") }
        self.context = context
        var thrown: String?
        context.exceptionHandler = { _, exception in thrown = exception?.toString() ?? "unknown exception" }
        context.evaluateScript(bundleSource, withSourceURL: URL(string: "fogcity://DriveCore.js"))
        if let thrown { throw DriveCoreError.script(thrown) }
        guard let api = context.objectForKeyedSubscript("FogCityDriveCore"), !api.isUndefined else { throw DriveCoreError.missing("FogCityDriveCore") }
        context.setObject(sliceText, forKeyedSubscript: "__fogCitySlice" as NSString)
        let options = traffic ? "{ traffic: true }" : "{}"
        let bridge = context.evaluateScript("(function () { var b = FogCityDriveCore.createBridge(__fogCitySlice, \(options)); __fogCitySlice = undefined; return b; })()")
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

    public convenience init(bundleURL: URL, sliceURL: URL, traffic: Bool = false) throws {
        try self.init(bundleSource: String(contentsOf: bundleURL, encoding: .utf8), sliceText: String(contentsOf: sliceURL, encoding: .utf8), traffic: traffic)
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

    /// Back to the start as a free drive.
    public func reset() {
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("reset", withArguments: [])))
        race = nil
        shift = nil
    }

    /// The street's furnishings from the scenery pack's record (the text of scenery.json): its lamp
    /// posts stop the cab or go over ("topple", kind lamp), its bollards stand fast and its bins,
    /// benches and racks are sent sliding ("knock"), all by the game's own rules. The record's kerb
    /// cars come with it (kerbCars() lists them). Once, before the drive: it starts the drive again
    /// as a free drive. Returns how many furnishings the street now has (0 for a record without them).
    @discardableResult
    public func furnish(scenery text: String) -> Int {
        let count = bridge.invokeMethod("furnish", withArguments: [text])?.toDouble() ?? 0
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("frame", withArguments: [])))
        race = nil
        shift = nil
        return count.isFinite ? Int(count.rounded()) : 0
    }

    /// The people of the drive's pavements, from the record visionos/tools/export-people.mjs wrote
    /// (the text of embarcadero.people.json; "" for empty pavements): the web game's promenade
    /// crowd as it stood when the game loaded. The game's own code then walks it, a tick at a time
    /// after the traffic, and the assisted cab and the traffic give way to those crossing a street
    /// (DriveWait.crosswalk while the cab stands for them). The cab never touches a walker, in the
    /// game as here. Once, before the drive: it starts the drive again as a free drive. It costs
    /// every tick the stepping of the people within 230 m of the cab. `inRace` false keeps the
    /// pavements empty beside a race, for a device whose race tick has no time for them (the web
    /// game walks them beside its race; the race's cars drive the same either way). Returns how
    /// many people the pavements have; throws for a record that is not this drive's, and leaves
    /// the pavements as they were.
    @discardableResult
    public func populate(people text: String, inRace: Bool = true) throws -> Int {
        lastScriptError = nil
        let count = bridge.invokeMethod("populate", withArguments: [text, inRace])?.toDouble() ?? 0
        if let error = lastScriptError { throw DriveCoreError.script(error) }
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("frame", withArguments: [])))
        race = nil
        shift = nil
        people = count.isFinite ? Int(count.rounded()) : 0
        return people
    }

    /// Where everyone on the pavements stands and how fast each walks, as one number (the game's
    /// own crowdDigest: every person's place and pace to the millimetre); 0 for empty pavements.
    /// Two drives with the same number have the same crowd: the replay tests compare it with Node's.
    public func peopleDigest() -> UInt32 {
        bridge.invokeMethod("peopleDigest", withArguments: [])?.toUInt32() ?? 0
    }

    /// The people as they are drawn: everyone's look (body shape, colours, height, place in the
    /// walking cycle) as the game's view picks it, the figure's clips and the numbers of the
    /// game's view; nil for empty pavements and for a people record without figures.
    public func figures() -> PeopleInfo? {
        guard let text = bridge.invokeMethod("people", withArguments: [])?.toString(), text != "null" else { return nil }
        return try? JSONDecoder().decode(PeopleInfo.self, from: Data(text.utf8))
    }

    /// The people in sight of the cab as the last tick left them, the nearest first, as the game's
    /// view lists them for its figures: each one's place in figures().looks, the figure's tier,
    /// the clip they play and where they stand. None on empty pavements.
    public func peoplePoses() -> [PersonInSight] {
        PeoplePoses.people(packed: DriveCore.doubles(bridge.invokeMethod("peoplePoses", withArguments: [])))
    }

    /// The kerb-parked cars as they stand at their kerbs, in the order the "parkedView" and "parked"
    /// events count them, with the numbers of the game's view; nil when the street has none. They
    /// are the game's own (waterfront/parked.mjs on the slice's streets and parking rules): solid,
    /// shoved by the cab with their parking brakes on, kept off the opening race's street.
    public func parked() -> ParkedInfo? {
        guard let text = bridge.invokeMethod("parked", withArguments: [])?.toString(), text != "null" else { return nil }
        return try? JSONDecoder().decode(ParkedInfo.self, from: Data(text.utf8))
    }

    /// The neighbourhood's kerb cars as they stand at their kerbs, once furnish() has handed the
    /// core the scenery pack's record of them; nil when the street has none. "kerb" events name
    /// them by `id`.
    public func kerbCars() -> KerbInfo? {
        guard let text = bridge.invokeMethod("kerb", withArguments: [])?.toString(), text != "null" else { return nil }
        return try? JSONDecoder().decode(KerbInfo.self, from: Data(text.utf8))
    }

    /// The street's moving traffic: the game's cars in the order trafficPoses() counts them, with
    /// the numbers of the game's view; nil from a core that runs none (init's `traffic`).
    public func traffic() -> TrafficInfo? {
        guard let text = bridge.invokeMethod("traffic", withArguments: [])?.toString(), text != "null" else { return nil }
        return try? JSONDecoder().decode(TrafficInfo.self, from: Data(text.utf8))
    }

    /// The traffic cars in sight of the cab as the last tick left them (the game draws its traffic
    /// at the tick's own state): each one's place in traffic().cars, its tier and its chassis.
    /// None from a core that runs no traffic.
    public func trafficPoses() -> [TrafficCar] {
        TrafficPoses.cars(packed: DriveCore.doubles(bridge.invokeMethod("trafficPoses", withArguments: [])))
    }

    /// The opening race from its grid: `rivals` of the game's field (0...7, in its order) and the seed
    /// of its grid draw. The count begins on the next tick. `kept`: what the device remembers between
    /// races (the web game's localStorage: the NOS hint's record); a "store" event carries each change.
    @discardableResult
    public func startRace(rivals: Int, seed: Int = 1, kept: [String: String] = [:]) throws -> RaceInfo {
        lastScriptError = nil
        let saved = (try? JSONEncoder().encode(kept)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        let text = bridge.invokeMethod("startRace", withArguments: [rivals, seed, saved])?.toString() ?? ""
        if let error = lastScriptError { throw DriveCoreError.script(error) }
        guard let info = try? JSONDecoder().decode(RaceInfo.self, from: Data(text.utf8)) else { throw DriveCoreError.missing("the race (this slice has none)") }
        race = info
        shift = nil
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("frame", withArguments: [])))
        return info
    }

    /// The rivals between their last two ticks (alpha 0...1), in the order of `race.rivals`; none in a free drive.
    public func rivalPoses(alpha: Double) -> [DrivePose] {
        guard let race, !race.rivals.isEmpty else { return [] }
        let values = DriveCore.doubles(bridge.invokeMethod("rivals", withArguments: [alpha]))
        let width = PoseField.allCases.count
        guard values.count >= width * race.rivals.count else { return [] }
        return (0..<race.rivals.count).map { DrivePose(values: Array(values[($0 * width)..<(($0 + 1) * width)])) }
    }

    /// The race HUD's lines as the game words them; nil in a free drive.
    public func raceText() -> RaceText? {
        guard race != nil, let text = bridge.invokeMethod("raceText", withArguments: [])?.toString(), text != "null" else { return nil }
        return try? JSONDecoder().decode(RaceText.self, from: Data(text.utf8))
    }

    /// Once per drawn frame in a race, before its ticks: the web game's race pause. `stop`: the pause
    /// menu is open, or the app was away since the last frame; `dt`: the frame's seconds. A race stopped
    /// after Go counts 3, 2, 1 in 1.5 s before it runs again; one stopped in the start count begins
    /// that count again. A free drive is never held by it.
    public func racePause(stop: Bool, dt: Double) -> RaceHold {
        guard race != nil else { return .running }
        let value = bridge.invokeMethod("racePause", withArguments: [stop ? 1 : 0, dt])?.toDouble() ?? 0
        if value > 0.5 { return .countIn(Int(value.rounded())) }
        return value < -0.5 ? .held : .running
    }

    /// The game's start chime as samples at `rate` Hz: the count's nth note (1...3) or, for 0, Go.
    public func chime(count n: Int, rate: Double) -> [Float] {
        let samples = bridge.invokeMethod("chime", withArguments: [n, rate])?.toArray() as? [NSNumber]
        return samples?.map { $0.floatValue } ?? []
    }

    /// A taxi shift from the start of the drive: the web game's fares (its dispatch, taximeter and
    /// riders, visionos/core/fare-session.mjs) over the course's streets, with whoever drives. The
    /// assisted driver asks for its own rides and drives them; driving by hand, requestFare() asks.
    /// `kept`: what the device remembers between shifts (the web game's localStorage: the wallet
    /// under its own key, and how many trips the app has booked); a "store" event carries each
    /// change. Needs the street's traffic (init's `traffic`): throws without it.
    @discardableResult
    public func startShift(kept: [String: String] = [:]) throws -> ShiftInfo {
        lastScriptError = nil
        let saved = (try? JSONEncoder().encode(kept)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        let text = bridge.invokeMethod("startShift", withArguments: [saved])?.toString() ?? ""
        if let error = lastScriptError { throw DriveCoreError.script(error) }
        guard let info = try? JSONDecoder().decode(ShiftInfo.self, from: Data(text.utf8)) else { throw DriveCoreError.missing("the taxi shift") }
        shift = info
        race = nil
        frame = DriveFrame(values: DriveCore.doubles(bridge.invokeMethod("frame", withArguments: [])))
        return info
    }

    /// The shift's dashboard lines as the game words them after the last tick; nil outside a shift.
    public func fareText() -> FareText? {
        guard shift != nil, let text = bridge.invokeMethod("fareText", withArguments: [])?.toString(), text != "null" else { return nil }
        return try? JSONDecoder().decode(FareText.self, from: Data(text.utf8))
    }

    /// The player asks for a ride (the web game's E, or its Find a fare button): the person hailing
    /// nearby, or one standing near, or the dispatch's. `assisted` while the assisted driver has
    /// the wheel (the ride's deadline then has the time for the signs it stops at). True when a
    /// ride was booked; false with one in hand, while a rider gets out, or with none to be had.
    @discardableResult
    public func requestFare(assisted: Bool) -> Bool {
        guard shift != nil else { return false }
        return (bridge.invokeMethod("requestFare", withArguments: [assisted ? 1 : 0])?.toDouble() ?? 0) > 0.5
    }

    /// The player gives the ride in hand up (the web game's Cancel fare): it pays nothing, and a
    /// rider aboard gets out where the cab next stands. True when there was one to give up.
    @discardableResult
    public func cancelFare() -> Bool {
        guard shift != nil else { return false }
        return (bridge.invokeMethod("cancelFare", withArguments: [])?.toDouble() ?? 0) > 0.5
    }

    /// The fare's stop and the chevrons to it as the game marks them after the last tick; nil with
    /// no stop to make for.
    public func fareMarks() -> FareMark? {
        guard shift != nil else { return nil }
        return FareMark.parse(DriveCore.doubles(bridge.invokeMethod("fareMarks", withArguments: [])))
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
