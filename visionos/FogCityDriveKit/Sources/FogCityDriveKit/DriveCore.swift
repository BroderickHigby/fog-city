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
    /// A controller in the standard gamepad layout, as the web game maps it (waterfront/pad-buttons.mjs): left stick x,
    /// right and left triggers (gas, brake), right shoulder and B (the drift; B also brakes off the gas), A (the boost),
    /// left shoulder (the boost in a race), right stick click (the horn, which the app reads itself: HornKey).
    case pad(stickX: Double, rt: Double, lt: Double, rb: Double, rs: Bool, lb: Bool = false, a: Bool = false, b: Bool = false)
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
        case let .pad(x, rt, lt, rb, rs, lb, a, b): return [0, x, rt, lt, rb, Double((rs ? 1 : 0) | (a ? 2 : 0) | (b ? 4 : 0)), lb ? 1 : 0]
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
    /// How many fans the opening race's kerbs have (cheer); 0 for none.
    public private(set) var fans = 0
    /// The taxi shift on now (startShift), or nil.
    public private(set) var shift: ShiftInfo?
    /// How many bodies the boarding's record has (0: none given, the fare's rider shows only seated).
    public private(set) var boardingBodies = 0

    /// `traffic`: the street's moving traffic runs (the web game's own, waterfront/traffic.mjs:
    /// traffic() lists its cars), and the assisted drive keeps the game's road rules among it. It
    /// costs every tick the stepping of the cars round the cab; the app drives with it.
    /// `loopFare`: the opening run's finish books the ride to Fort Point, as the web game's does
    /// only with ?loopFare=1 (sticky/index.js since 2026-12-24); off, as the game's is by default.
    /// `kept`: what the device remembers between drives ({ key: text }, the game's localStorage), there from the start as the
    /// page's storage is for the modules it attaches: the loops' records (the career's XP, the flow's best chain) are read as
    /// the core makes them, so a drive goes on from the device's record and never writes a fresh one over it.
    /// `dice`: the seed of the big tipper's dice (the page's Math.random; the core's are seeded so that a drive replays): the app
    /// gives a new one each launch, so riders tip as they please; nil keeps the core's own, fixed seed (tests). `forceBigTip`: the
    /// next paid fare the player drives is a big tipper (big-tipper/index.js `?bigtip=1`; tests and pictures).
    public init(bundleSource: String, sliceText: String, traffic: Bool = false, loopFare: Bool = false, kept: [String: String] = [:], dice: UInt32? = nil, forceBigTip: Bool = false, virtualMachine: JSVirtualMachine? = nil) throws {
        let made: JSContext? = virtualMachine.flatMap { JSContext(virtualMachine: $0) } ?? JSContext()
        guard let context = made else { throw DriveCoreError.missing("a JavaScript context") }
        self.context = context
        var thrown: String?
        context.exceptionHandler = { _, exception in thrown = exception?.toString() ?? "unknown exception" }
        context.evaluateScript(bundleSource, withSourceURL: URL(string: "fogcity://DriveCore.js"))
        if let thrown { throw DriveCoreError.script(thrown) }
        guard let api = context.objectForKeyedSubscript("FogCityDriveCore"), !api.isUndefined else { throw DriveCoreError.missing("FogCityDriveCore") }
        context.setObject(sliceText, forKeyedSubscript: "__fogCitySlice" as NSString)
        context.setObject(kept as NSDictionary, forKeyedSubscript: "__fogCityKept" as NSString)
        let options = "{ traffic: \(traffic), loopFare: \(loopFare), kept: __fogCityKept, bigtipForce: \(forceBigTip)" + (dice.map { ", bigtipSeed: \($0)" } ?? "") + " }"
        let bridge = context.evaluateScript("(function () { var b = FogCityDriveCore.createBridge(__fogCitySlice, \(options)); __fogCitySlice = undefined; __fogCityKept = undefined; return b; })()")
        if let thrown { throw DriveCoreError.script(thrown) }
        guard let bridge, bridge.isObject else { throw DriveCoreError.missing("the bridge") }
        self.bridge = bridge
        let infoText = DriveCore.invoke(bridge, "info", []) { $0?.toString() } ?? "{}"
        info = try JSONDecoder().decode(DriveInfo.self, from: Data(infoText.utf8))
        let chord = api.objectForKeyedSubscript("HUM_CHORD")?.toArray() as? [[NSNumber]] ?? []
        humChord = chord.compactMap { $0.count == 2 ? (ratio: $0[0].doubleValue, level: $0[1].doubleValue) : nil }
        frame = DriveFrame(values: DriveCore.invoke(bridge, "frame", [], DriveCore.doubles))
        context.exceptionHandler = { [weak self] _, exception in self?.lastScriptError = exception?.toString() }
    }

    public convenience init(bundleURL: URL, sliceURL: URL, traffic: Bool = false, loopFare: Bool = false, kept: [String: String] = [:], dice: UInt32? = nil, forceBigTip: Bool = false) throws {
        try self.init(bundleSource: String(contentsOf: bundleURL, encoding: .utf8), sliceText: String(contentsOf: sliceURL, encoding: .utf8), traffic: traffic, loopFare: loopFare, kept: kept, dice: dice, forceBigTip: forceBigTip)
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
        frame = DriveFrame(values: numbers("tick", input.call))
        return frame
    }

    /// The cab between the last two ticks (alpha 0...1), through the game's body filter for a render frame of `dt` seconds.
    public func pose(alpha: Double, dt: Double) -> DrivePose {
        DrivePose(values: numbers("pose", [alpha, dt]))
    }

    /// Events since the last call.
    public func takeEvents() -> [DriveEvent] {
        decoded([DriveEvent].self, "events", none: "[]") ?? []
    }

    /// Back to the start as a free drive.
    public func reset() {
        frame = DriveFrame(values: numbers("reset"))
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
        let count = number("furnish", [text])
        frame = DriveFrame(values: numbers("frame"))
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
        let count = number("populate", [text, inRace])
        if let error = lastScriptError { throw DriveCoreError.script(error) }
        frame = DriveFrame(values: numbers("frame"))
        race = nil
        shift = nil
        people = count.isFinite ? Int(count.rounded()) : 0
        return people
    }

    /// The opening race's fans from the record visionos/tools/export-fans.mjs wrote (the text of
    /// embarcadero.fans.json; "" for none): the web game's cast along the course's kerbs. The
    /// game's own code poses them while the race cheers (race/index.js drawFans: from the count to
    /// the result, and after a paid finish near the line); fanPoses() hands them over. `light`:
    /// the game's light view (fewer drawn, less far). Returns how many fans the cast has.
    @discardableResult
    public func cheer(fans text: String, light: Bool = false) -> Int {
        let count = number("cheer", [text, light])
        fans = count.isFinite ? Int(count.rounded()) : 0
        return fans
    }

    /// The fans the race's view draws after the last tick, the nearest first, as the core posed
    /// them (none while they do not cheer).
    public func fanPoses() -> [FanInSight] {
        FanInSight.fans(packed: numbers("fanPoses"))
    }

    /// The fans of the last fanPoses() the view gives the game's skinned crowd bodies (the nearest
    /// within 32 m), with the body each wears; none while they do not cheer or without near bodies.
    public func fanBodies() -> [FanSkinned] {
        FanSkinned.bodies(packed: numbers("fanBodies"))
    }

    /// The places' crowds' people the last tick chose for the game's skinned bodies (core/crowd-bodies.mjs:
    /// near-crowd.js's nearest of each crowd); none without the near bodies.
    public func crowdBodies() -> [CrowdSkinned] {
        CrowdSkinned.bodies(packed: numbers("crowdBodies"))
    }

    /// What the park's people in bodies hold and wear, as the figure would (drive-core.mjs parkBodyPropsPacked:
    /// ParkBodyProp.width numbers each), none without the near bodies.
    public func parkBodyProps() -> [ParkBodyProp] {
        ParkBodyProp.props(packed: numbers("parkBodyProps"))
    }

    /// Where everyone on the pavements stands and how fast each walks, as one number (the game's
    /// own crowdDigest: every person's place and pace to the millimetre); 0 for empty pavements.
    /// Two drives with the same number have the same crowd: the replay tests compare it with Node's.
    public func peopleDigest() -> UInt32 {
        call("peopleDigest") { $0?.toUInt32() ?? 0 }
    }

    /// The people as they are drawn: everyone's look (body shape, colours, height, place in the
    /// walking cycle) as the game's view picks it, the figure's clips and the numbers of the
    /// game's view; nil for empty pavements and for a people record without figures.
    public func figures() -> PeopleInfo? {
        decoded(PeopleInfo.self, "people")
    }

    /// The people in sight of the cab as the last tick left them, the nearest first, as the game's
    /// view lists them for its figures: each one's place in figures().looks, the figure's tier,
    /// the clip they play and where they stand. None on empty pavements.
    public func peoplePoses() -> [PersonInSight] {
        PeoplePoses.people(packed: numbers("peoplePoses"))
    }

    /// The people nearest the cab drawn as the web game draws those nearest its camera: its skinned
    /// crowd bodies (view.js's near tier), from the scene's record (the text of its
    /// nearBodies.core file; "" to draw everyone as a figure). The game's own CrowdHumans and
    /// PlayerBodies then pick, each tick, who is near (they are no longer among peoplePoses) and
    /// which clips play on each (nearPoses). After populate. Returns how many bodies the record has.
    @discardableResult
    public func nearPeople(record text: String) -> Int {
        let count = number("nearPeople", [text])
        return count.isFinite ? Int(count.rounded()) : 0
    }

    /// The near bodies after the last tick, the fare's rider first, then the nearest (none without
    /// the record, on empty pavements, or before the first tick): who, in which body, where its
    /// root stands and the way it faces, the floor, the head's glance and the clips weighing on it,
    /// the tumble one knocked over follows ("nearFalls": NearFall), whether the person carries a
    /// canvas tote ("nearTotes": NearTote), the arms of one who cheers or films ("nearGestures": NearGesture)
    /// and what a Marina Green visitor is doing over their clips ("nearGreen": GreenMove).
    public func nearPoses() -> [NearBody] {
        NearBody.bodies(packed: numbers("nearPoses"), falls: NearFall.falls(packed: numbers("nearFalls")), totes: NearTote.carriers(packed: numbers("nearTotes")),
                        gestures: NearGesture.gestures(packed: numbers("nearGestures")), greens: GreenMove.moves(packed: numbers("nearGreen")))
    }

    /// The tyres' marks as the web game lays them (waterfront/tire-trails.js, run by the core:
    /// visionos/core/tyre-marks.mjs): the ring's size, the packed layout and the stripe's edge. Nil
    /// from a core that lays none.
    public func tyreMarksInfo() -> TyreMarks.Info? {
        guard let info = decoded(TyreMarks.Info.self, "tyreMarksInfo"), info.segments > 0 else { return nil }
        return info
    }

    /// The marks the game's view changed since the last reading (TyreMarks.apply takes it): read it
    /// after a tick whose frame's `marks` moved.
    public func tyreMarks() -> [Double] {
        numbers("tyreMarks")
    }

    /// The soil the tyres lift from soft ground as the web game draws it (waterfront/contact-effects/
    /// soil-view.js, run by the core: visionos/core/tyre-marks.mjs): the view's shapes and finishes,
    /// its palette and the packed layout. Nil from a core that lays no marks.
    public func tyreSoilInfo() -> TyreSoil.Info? {
        guard let info = decoded(TyreSoil.Info.self, "tyreSoilInfo"), info.capacity > 0, !info.shapes.isEmpty else { return nil }
        return info
    }

    /// The soil as the game's view draws it now (TyreSoil.apply takes it): read it after a tick whose
    /// frame's `soil` moved.
    public func tyreSoil() -> [Double] {
        numbers("tyreSoil")
    }

    /// The race's own effects as the web game makes them (waterfront/race/fx.js, run by the core:
    /// visionos/core/race-fx.mjs): whether they run (only in a race) and the packed layout.
    public func raceFxInfo() -> RaceFx.Info? {
        decoded(RaceFx.Info.self, "raceFxInfo")
    }

    /// The race's smoke, the rubber laid since the last reading, the sparks and the flames now (one
    /// reading a tick while a race runs; reading takes the marks). Nil for numbers that are not one.
    public func raceFx() -> RaceFx? {
        RaceFx(packed: raceFxPacked())
    }

    /// The same reading as numbers (race-fx.mjs packed; RaceFx(packed:) reads it).
    public func raceFxPacked() -> [Double] {
        numbers("raceFx")
    }

    /// Hands the core what the device remembers between drives (the web game's localStorage): the
    /// reset prompt reads its record from it, and a "store" event carries each change.
    public func keep(_ kept: [String: String]) {
        guard let data = try? JSONEncoder().encode(kept), let text = String(data: data, encoding: .utf8) else { return }
        call("keep", [text]) { _ in }
    }

    /// The Bay FM lines the app has and how long the game's audio decodes each to be (the scene's
    /// audio.guideSeconds: host id -> line id -> seconds), before the first bayFm(). A line without
    /// one runs as a caption only, as the game runs a line with no recording.
    public func bayFmClips(_ seconds: [String: [String: Double]]) {
        guard let data = try? JSONEncoder().encode(seconds), let text = String(data: data, encoding: .utf8) else { return }
        call("bayFmClips", [text]) { _ in }
    }

    /// Bay FM's host for one frame of `dt` seconds (core/bay-fm.mjs: the web game's own radio host,
    /// city guide and voice budget, with the cab where it is now): `radio` as the app has it, and
    /// whether the radio's clock runs (not while the drive is paused). Returns what the host asked of
    /// the audio, and the line on air, when either changed; nil when nothing did. (A line the host
    /// starts in a frame is asked for by the next: the game's host loads it first.)
    public func bayFm(dt: Double, radio: BayFm.Radio, running: Bool) -> BayFm.Frame? {
        call("bayFm", [dt, radio.flags(running: running).rawValue, radio.at, radio.length, radio.host]) { value -> BayFm.Frame? in
            guard let text = value?.toString(), !text.isEmpty, text != "undefined" else { return nil }
            return try? JSONDecoder().decode(BayFm.Frame.self, from: Data(text.utf8))
        }
    }

    /// The cab's own sound for one display frame of `dt` seconds, after bayFm (core/car-voice.mjs:
    /// the web game's car-sound.mjs, fed as main.js feeds it): `silent` while the drive is paused or
    /// held, as main.js hands it no engine then. Nil from a core without it.
    public func carVoice(dt: Double, silent: Bool) -> CarVoice? {
        CarVoice(packed: numbers("carVoice", [dt, silent ? 1 : 0]))
    }

    /// The NOS's own sound for one display frame of `dt` seconds, after carVoice (core/nos-voice.mjs:
    /// the web game's nos-sound.mjs, fed race/index.js nos() as main.js feeds it): `silent` as carVoice's.
    /// Its bang dips Bay FM's music ('step' calls in the next bayFm frame). Nil from a core without it.
    public func nosVoice(dt: Double, silent: Bool) -> NosVoice? {
        NosVoice(packed: numbers("nosVoice", [dt, silent ? 1 : 0]))
    }

    /// The loops' sounds for one display frame of `dt` seconds, after nosVoice (core/loop-sounds.mjs: the web game's
    /// loop-sounds/index.js, the flow chain's cues by its own schedule and a bank's pulse on the controller while it
    /// drives): `silent` the app's sound has not started, `paused` the drive is paused (the game's menu: a hold). Empty
    /// from a core without the flow, and in a frame where nothing sounds.
    public func loopCues(dt: Double, silent: Bool, paused: Bool) -> LoopCues {
        LoopCues(packed: numbers("loopCues", [dt, silent ? 1 : 0, paused ? 1 : 0]))
    }

    /// The reset prompt showing now in the game's words (waterfront/reset-hint resetHintText) for a
    /// keyboard, the panel and a controller; nil while none shows.
    public func resetHintWords() -> ResetHintWords? {
        decoded(ResetHintWords.self, "resetHintWords")
    }

    /// The fare's rider getting into and out of the cab as the web game draws it (waterfront/boarding:
    /// to the curbside rear door, the door pulled open, in and seated; at the drop, out over the
    /// side), from the scene's record (the text of its boarding.file; "" for none: the rider then
    /// shows only seated). The game's own createBoarding then poses the body the game seats on each
    /// tick the rider is getting in or out (boardingPose). Returns how many bodies the record has.
    @discardableResult
    public func boarding(record text: String) -> Int {
        let count = number("boarding", [text])
        boardingBodies = count.isFinite ? max(Int(count.rounded()), 0) : 0
        return boardingBodies
    }

    /// The fare's rider getting in or out after the last tick: the body, the motion, its time and
    /// each joint of the body's skin; nil while no one is getting in or out (and without the record).
    public func boardingPose() -> BoardingPose? {
        boardingBodies > 0 ? BoardingPose.pose(packed: numbers("boardingPose")) : nil
    }

    /// The walker whose drawn pose getting in starts from (the game's boarding/handoff.mjs: the
    /// boarding takes the walker's last drawn pose and blends out of it): the fare's rider while
    /// they come to the cab, whose near body the app hands over (boardingWalker(id:body:pose:))
    /// after each tick it is asked; nil otherwise, and without the boarding's record.
    public func boardingWalker() -> Int? {
        guard boardingBodies > 0 else { return nil }
        let id = number("boardingWalker")
        return id.isFinite && id >= 0 ? Int(id.rounded()) : nil
    }

    /// Hands over the walker `id` as the app drew it, in its body `body` (NearPoser.walker: where its
    /// root stands, then each joint of the body's skin in its parent's frame). Returns whether the
    /// core took it.
    @discardableResult
    public func boardingWalker(id: Int, body: Int, pose values: [Double]) -> Bool {
        guard boardingBodies > 0 else { return false }
        return call("boardingWalkerPose", [id, body, values]) { $0?.toBool() ?? false }
    }

    /// The fare's rider whose walker pose the getting in under way started from; nil for none.
    public func boardingHanded() -> Int? {
        guard boardingBodies > 0 else { return nil }
        let id = number("boardingHanded")
        return id.isFinite && id >= 0 ? Int(id.rounded()) : nil
    }

    /// The promenade's animals as the last tick left them (drive-core.mjs animalsPacked, the web
    /// game's view.js render): the dogs its dog walkers lead, then the pigeons of the Ferry
    /// Building's plaza, each kind all while any of it is within the view's reach of the cab; none
    /// on empty pavements, without figures, or before the first tick.
    public func animalPoses() -> [AnimalInSight] {
        AnimalPoses.animals(packed: numbers("animalPoses"))
    }

    /// The bay's boats and the catamaran at the Ferry Building's float as the last call posed them
    /// (drive-core.mjs boatsPacked: the web game's lanes, bay-water/lanes.mjs, posed as its
    /// boats.js and ferries/index.js pose them, on the page's clock).
    public func boatPoses() -> [BoatInSight] {
        BoatPoses.boats(packed: numbers("boatPoses"))
    }

    /// The game's electric air taxis in sight as the last call posed them (drive-core.mjs
    /// airTaxisPacked: the game's routes, waterfront/air-taxis/routes.js, picked and detailed as
    /// its view does, on the page's clock).
    public func airTaxiPoses() -> [AirTaxiInSight] {
        AirTaxiPoses.taxis(packed: numbers("airTaxiPoses"))
    }

    /// Which model of each piece of the public art beside the course the last call chose
    /// (drive-core.mjs publicArtPacked: the game's index.js and loop-gallery.js choices from where
    /// the cab is), in the scene's `publicArt.items` order; none in a slice without the art.
    public func publicArtLevels() -> [ArtLevel] {
        ArtLevel.levels(packed: numbers("publicArtLevels"))
    }

    /// How many times the park's live groups have changed (drive-core.mjs parkLife's version): read
    /// parkLife() again only when it moves. -1 without park life.
    public func parkLifeVersion() -> Int {
        let v = number("parkLifeVersion")
        return v.isFinite ? Int(v.rounded()) : -1
    }

    /// The park's live groups as the drive draws them (drive-core.mjs parkLifeInfo: the web game's
    /// waterfront/park-life/index.js on Marina Green and in Golden Gate Park, asleep while the cab
    /// is far from every park): each group's members' parts, shape and colour; nil without park life.
    public func parkLife() -> ParkLifeInfo? {
        decoded(ParkLifeInfo.self, "parkLife")
    }

    /// The park's groups' parts as the last tick posed them (drive-core.mjs parkLifePacked), in
    /// parkLife()'s order: ParkLifeInfo.part numbers each (the part's basis columns, then its place
    /// from its group's origin).
    public func parkLifePoses() -> [Double] {
        numbers("parkLifePoses")
    }

    /// Their props as the last tick placed them (drive-core.mjs parkPropsPacked): ParkLifeInfo.prop
    /// numbers each (the kind, the tint, the basis columns, the place in the world); none while
    /// no group is live.
    public func parkPropPoses() -> [Double] {
        numbers("parkPropPoses")
    }

    /// Marina Green's kites as the last update left them (drive-core.mjs kitesPacked, the web game's
    /// marina-boulevard createKites): 14 numbers a piece, as parkPropPoses (the kind in the scene's
    /// kites' order, the tint, the basis columns, the place in the world); none while they don't fly.
    public func kitePoses() -> [Double] {
        numbers("kitePoses")
    }

    /// The dashboard's street map from tools/export-map.mjs's record (Resources/embarcadero.map.json):
    /// the game's street-map.js paints its sheets from then on (a second record is not taken).
    /// Returns how many features its atlas holds (0 for none).
    @discardableResult
    public func streetMap(record text: String) -> Int {
        let count = number("streetMap", [text])
        return count.isFinite ? Int(count.rounded()) : 0
    }

    /// What the game's dashboard map draws for the cab now (instruments.js drawMap), or nil without
    /// the map. A view whose sheet is `fresh` has its paint in mapSheet().
    public func mapView() -> StreetMapView? {
        decoded(StreetMapView.self, "mapView")
    }

    /// The paint of the sheet mapView last drew (its operations and words), placed as `view` says, or nil.
    public func mapSheet(for view: StreetMapView) -> StreetMapSheet? {
        struct Meta: Decodable { var id: String; var words: [String] }
        guard let meta = decoded(Meta.self, "mapSheet") else { return nil }
        return StreetMapSheet(id: meta.id, words: meta.words, ops: numbers("mapSheetOps"), size: view.sheet.size,
                              centre: view.sheet.centre, heading: view.sheet.heading, place: view.sheet.place)
    }

    /// The app's type and clock for the street map: `measure` says how wide a text is in a CSS
    /// font (px: how much room a street's name takes, so the names placed are those that fit on
    /// the Mac's own type), and `now` (ms) lets a sheet be painted 2 ms a call as the game paints
    /// one 2 ms a frame. Without them, names are measured at a fixed share of the type's size a
    /// letter and a sheet is painted whole.
    public func useFonts(measure: @escaping (String, String) -> Double, now: (() -> Double)? = nil) {
        let width: @convention(block) (String, String) -> Double = { font, text in measure(font, text) }
        context.setObject(width, forKeyedSubscript: "fcMeasureText" as NSString)
        if let now {
            let clock: @convention(block) () -> Double = { now() }
            context.setObject(clock, forKeyedSubscript: "fcNow" as NSString)
        }
    }

    /// The Marina trail's riders from the scene's record (the text of its trailLife.core file; ""
    /// for none): the web game's 26 cyclists ride round the trail from then on, through every new
    /// drive, slowing for the cab and those on foot (core/trail-life.mjs, the game's motion.mjs).
    /// A second record is not taken. Returns how many riders there are.
    @discardableResult
    public func trailLife(record text: String) -> Int {
        let count = number("trailLife", [text])
        return count.isFinite ? Int(count.rounded()) : 0
    }

    /// The trail's bikes drawn after the last tick, the nearest rider's first (none without the
    /// record or while no rider is near): each bike's place in the view's pool, where it stands,
    /// its heading, its pedals' phase and its wheels' roll, and the fall of a rider the cab threw
    /// off (TrailFall: the bike on its side, the body as the tumble posed it).
    public func trailBikes() -> [TrailBike] {
        let bikes = numbers("trailBikes")
        return bikes.isEmpty ? [] : TrailBike.bikes(packed: bikes, falls: numbers("trailFalls"))
    }

    /// The trail's two kite fliers' kites and lines drawn after the last tick (drive-core.mjs
    /// trailKitesPacked, the web game's marina-trail view.js createKites): 14 numbers a piece, as
    /// kitePoses (the kind in the scene's trailLife.kites order, the tint, the basis columns, the
    /// place in the world); none without the record or while the cab is far from both fliers.
    public func trailKitePoses() -> [Double] {
        numbers("trailKites")
    }

    /// The kerb-parked cars as they stand at their kerbs, in the order the "parkedView" and "parked"
    /// events count them, with the numbers of the game's view; nil when the street has none. They
    /// are the game's own (waterfront/parked.mjs on the slice's streets and parking rules): solid,
    /// shoved by the cab with their parking brakes on, kept off the opening race's street.
    public func parked() -> ParkedInfo? {
        decoded(ParkedInfo.self, "parked")
    }

    /// The neighbourhood's kerb cars as they stand at their kerbs, once furnish() has handed the
    /// core the scenery pack's record of them; nil when the street has none. "kerb" events name
    /// them by `id`.
    public func kerbCars() -> KerbInfo? {
        decoded(KerbInfo.self, "kerb")
    }

    /// The street's moving traffic: the game's cars in the order trafficPoses() counts them, with
    /// the numbers of the game's view; nil from a core that runs none (init's `traffic`).
    public func traffic() -> TrafficInfo? {
        decoded(TrafficInfo.self, "traffic")
    }

    /// The traffic cars in sight of the cab as the last tick left them (the game draws its traffic
    /// at the tick's own state): each one's place in traffic().cars, its tier and its chassis.
    /// None from a core that runs no traffic.
    public func trafficPoses() -> [TrafficCar] {
        TrafficPoses.cars(packed: numbers("trafficPoses"))
    }

    /// The F line's streetcars in the median: which cars, each leg's destination, where the game's
    /// view shows them and how it swings their doors; nil on a drive without the line.
    public func streetcars() -> StreetcarInfo? {
        decoded(StreetcarInfo.self, "streetcars")
    }

    /// The streetcars as the last tick left them, in the order of streetcars().cars; none without the line.
    public func streetcarPoses() -> [StreetcarPose] {
        StreetcarPose.cars(packed: numbers("streetcarPoses"))
    }

    /// The F line's two streetcars on the Fisherman's Wharf loop (since Dec 30): which cars, the
    /// loop's box and the reaches the game builds and draws them within, how their doors swing, the
    /// sign they show and the stops; nil on a drive without them.
    public func wharfStreetcars() -> WharfStreetcarInfo? {
        decoded(WharfStreetcarInfo.self, "wharfStreetcars")
    }

    /// The Wharf loop's streetcars as the last tick left them, in the order of wharfStreetcars().cars; none without them.
    public func wharfStreetcarPoses() -> [WharfStreetcarPose] {
        WharfStreetcarPose.cars(packed: numbers("wharfStreetcarPoses"))
    }

    /// The F line's riders inside the cars and in their doorways as the last tick left them; none
    /// with empty pavements or without the line.
    public func streetcarRiders() -> [StreetcarRider] {
        StreetcarRider.riders(packed: numbers("streetcarRiders"))
    }

    /// The Powell–Hyde cable car line: its cars, its tables, the view's distances and the slot it
    /// measures them from, each car's riders and the waiting lines; nil on a drive without the line.
    public func cableCars() -> CableCarInfo? {
        decoded(CableCarInfo.self, "cableCars")
    }

    /// The cable cars as the last tick left them, in the order of cableCars().cars; none without the line.
    public func cableCarPoses() -> [CableCarPose] {
        CableCarPose.cars(packed: numbers("cableCarPoses"))
    }

    /// The tables' decks and the crews after the last tick (`tables`: how many decks lead the list,
    /// cableCars().tables.count); empty without the line.
    public func cableCarCrew(tables: Int) -> CableCarCrew {
        CableCarCrew(packed: numbers("cableCarCrew"), tables: tables)
    }

    /// The cable cars' bells and wheels' clatter since the last call: 'cable' events (`kind` "bell"
    /// with `count` strikes, or "clack" with the car's `speed`), at the car (x, y, z); none without
    /// the line. CableCarSounds hears them as the game's audio does.
    public func cableCarSounds() -> [DriveEvent] {
        decoded([DriveEvent].self, "cableCarSounds", none: "[]") ?? []
    }

    /// A race from its grid: `rivals` of the game's field (0...7, in its order) and the seed of its
    /// grid draw. The count begins on the next tick. `kept`: what the device remembers between races
    /// (the web game's localStorage: the NOS hint's record, the ghost's runs); a "store" event carries
    /// each change. `ghost`: whose ghost to race, the game's choice ("best": the player's best run on
    /// this device; "off": none), kept with the runs; nil keeps the choice kept. `course`: nil for the
    /// opening run (the Race button, $1,000 at the line); a course list's id for the stake race on it
    /// ($1,000 on Dax and the purse by place; the car is taken to its grid).
    @discardableResult
    public func startRace(rivals: Int, seed: Int = 1, kept: [String: String] = [:], ghost: String? = nil, course: String? = nil) throws -> RaceInfo {
        lastScriptError = nil
        let saved = (try? JSONEncoder().encode(kept)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        let text = call("startRace", [rivals, seed, saved, ghost ?? "", course ?? ""]) { $0?.toString() } ?? ""
        if let error = lastScriptError { throw DriveCoreError.script(error) }
        guard let info = try? JSONDecoder().decode(RaceInfo.self, from: Data(text.utf8)) else { throw DriveCoreError.missing("the race (this slice has none)") }
        race = info
        shift = nil
        frame = DriveFrame(values: numbers("frame"))
        return info
    }

    /// The game's course list for the cab where it stands, nearest start first (race/field-game.js
    /// createCourseMenu's items and words).
    public func courseList() -> CourseList {
        decoded(CourseList.self, "courseList", none: "null") ?? CourseList(title: "", items: [])
    }

    /// A stake race's result card in the game's words, or nil (a free drive, the opening run, before the line).
    public func raceCard() -> RaceCard? {
        decoded(RaceCard.self, "raceCard", none: "null")
    }

    /// How much of a course race's result card time is left, 1 to 0, while the card stands after the line (race/index.js
    /// race-card-timer: it goes by itself at its end); nil otherwise.
    public func raceCardLeft() -> Double? {
        let left = number("raceCardLeft")
        return left < 0 ? nil : left
    }

    /// The rivals between their last two ticks (alpha 0...1), in the order of `race.rivals`; none in a free drive.
    public func rivalPoses(alpha: Double) -> [DrivePose] {
        guard let race, !race.rivals.isEmpty else { return [] }
        let values = numbers("rivals", [alpha])
        let width = PoseField.allCases.count
        guard values.count >= width * race.rivals.count else { return [] }
        return (0..<race.rivals.count).map { DrivePose(values: Array(values[($0 * width)..<(($0 + 1) * width)])) }
    }

    /// The rivals' lamps after the last tick, in the order of `race.rivals`; none in a free drive.
    public func rivalLamps() -> [RivalLamp] {
        guard let race, !race.rivals.isEmpty else { return [] }
        let lamps = RivalLamp.lamps(packed: numbers("rivalLamps"))
        return lamps.count == race.rivals.count ? lamps : []
    }

    /// The race HUD's lines as the game words them; nil in a free drive.
    public func raceText() -> RaceText? {
        guard race != nil else { return nil }
        return decoded(RaceText.self, "raceText")
    }

    /// Once per drawn frame in a race, before its ticks: the web game's race pause. `stop`: the pause
    /// menu is open, or the app was away since the last frame; `dt`: the frame's seconds. A race stopped
    /// after Go counts 3, 2, 1 in 1.5 s before it runs again; one stopped in the start count begins
    /// that count again. A free drive is never held by it.
    public func racePause(stop: Bool, dt: Double) -> RaceHold {
        guard race != nil else { return .running }
        let value = number("racePause", [stop ? 1 : 0, dt])
        if value > 0.5 { return .countIn(Int(value.rounded())) }
        return value < -0.5 ? .held : .running
    }

    /// The game's start chime as samples at `rate` Hz: the count's nth note (1...3) or, for 0, Go.
    public func chime(count n: Int, rate: Double) -> [Float] {
        call("chime", [n, rate]) { ($0?.toArray() as? [NSNumber])?.map { $0.floatValue } ?? [] }
    }

    /// The song a new drive starts Bay FM on, as the game's radio picks it (bay-fm/first-song.mjs):
    /// a random one (`random` in [0, 1)), never the one the last visit started on (`last`, the title
    /// the device keeps under the game's "bayFmFirstSong"). An index into `titles`.
    public func firstSong(titles: [String], last: String?, random: Double) -> Int {
        guard !titles.isEmpty else { return 0 }
        let lastTitle: String = last ?? ""
        let picked = number("firstSong", [titles, lastTitle, random])
        guard picked.isFinite else { return 0 }
        return min(max(0, Int(picked)), titles.count - 1)
    }

    /// A taxi shift from the start of the drive: the web game's fares (its dispatch, taximeter and
    /// riders, visionos/core/fare-session.mjs) over the course's streets, with whoever drives. The
    /// assisted driver asks for its own rides and drives them; driving by hand, requestFare() asks.
    /// `kept`: what the device remembers between shifts (the web game's localStorage: the wallet
    /// under its own key, and how many trips the app has booked); a "store" event carries each
    /// change. `wall`: the time as the shift starts (ms since 1970; the device's clock in the app),
    /// which the game's fare run stamps its record of a finished run with, plus the run's own time.
    /// Needs the street's traffic (init's `traffic`): throws without it.
    @discardableResult
    public func startShift(kept: [String: String] = [:], wall: Double = 0) throws -> ShiftInfo {
        lastScriptError = nil
        let saved = (try? JSONEncoder().encode(kept)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        let text = call("startShift", [saved, wall.isFinite ? wall : 0]) { $0?.toString() } ?? ""
        if let error = lastScriptError { throw DriveCoreError.script(error) }
        guard let info = try? JSONDecoder().decode(ShiftInfo.self, from: Data(text.utf8)) else { throw DriveCoreError.missing("the taxi shift") }
        shift = info
        race = nil
        frame = DriveFrame(values: numbers("frame"))
        return info
    }

    /// The core left the opening run at its banner or result (a "leave" event: drive-core.mjs
    /// leaveRace, as the web game's sticky/index.js leaves it): the race is over and the drive goes on.
    public func leaveRace() {
        race = nil
    }

    /// The ride to Fort Point the core booked with the finish's note (a "park" event with `booked`:
    /// drive-core.mjs startParkRide, as the web game's sticky books it with ?loopFare=1): the ride is
    /// a fare on a shift of its own, which the loop reads as any shift's from here on. Returns that shift.
    @discardableResult
    public func adoptParkRide() -> ShiftInfo? {
        let text = call("shiftInfo", []) { $0?.toString() } ?? "null"
        guard let info = try? JSONDecoder().decode(ShiftInfo.self, from: Data(text.utf8)) else { return nil }
        shift = info
        race = nil
        return info
    }

    /// The shift's dashboard lines as the game words them after the last tick; nil outside a shift.
    public func fareText() -> FareText? {
        guard shift != nil else { return nil }
        return decoded(FareText.self, "fareText")
    }

    /// The game's fare run round the shift as its pages show it after the last tick: its ride box
    /// while a rider rides, the lively layer's caption, tip, rating and next fare's tag while each
    /// shows, and the shift's note at the top; nil outside a shift.
    public func fareRunText() -> FareRunText? {
        guard shift != nil else { return nil }
        return decoded(FareRunText.self, "fareRunText")
    }

    /// The bump meter's box after the last tick (the web game's waterfront/bumps): the rider's face,
    /// the cars bumped and the tip left, or the deal at the ride's start; nil while it is hidden.
    public func bumpText() -> BumpText? {
        guard shift != nil else { return nil }
        return decoded(BumpText.self, "bumpText")
    }

    /// The bump meter's drawings as the game writes them (bumps/faces.mjs): the faces and their
    /// colours, and the bump's sign.
    public func bumpDrawings() -> BumpDrawings? { decoded(BumpDrawings.self, "bumpDrawings") }

    /// The shift card's "Again" (sticky/index.js beginShift(true)): a new shift that asks for its rider at once.
    public func fareAgain() { call("fareAgain") { _ in () } }
    /// The shift card's "Drive free": the card goes and the drive goes on.
    public func fareDismiss() { call("fareDismiss") { _ in () } }

    /// The fare run's end card once it is over (the frame's `run` is FareRunState.over); nil before.
    public func fareRunResult() -> FareRunCard? {
        guard shift != nil else { return nil }
        return decoded(FareRunCard.self, "fareRunResult")
    }

    /// The drive of a shift ends (the cab pulled up at the drive's end): a fare run still on ends as
    /// its own end would, its record kept (a "store" event). Its card, or nil when no run began.
    @discardableResult
    public func endFareRun() -> FareRunCard? {
        guard shift != nil else { return nil }
        return decoded(FareRunCard.self, "endFareRun")
    }

    /// The player asks for a ride (the web game's E, or its Find a fare button: main.js
    /// requestRider): the person hailing nearby, or one standing near, or the dispatch's short ride
    /// (a press that finds nobody puts up "No rider here"). With a ride in hand the same key lets the
    /// rider out, but not in the first moment after the booking. `assisted` while the assisted
    /// driver has the wheel (the ride's deadline then has the time for the signs it stops at). True
    /// when a ride was booked.
    @discardableResult
    public func requestFare(assisted: Bool) -> Bool {
        guard shift != nil else { return false }
        return number("requestFare", [assisted ? 1 : 0]) > 0.5
    }

    /// The player lets the rider out (the web game's Let rider out: main.js letRiderOut): it pays
    /// nothing, a rider aboard gets out where the cab next stands, and the shift ends. True when
    /// there was a ride to give up.
    @discardableResult
    public func cancelFare() -> Bool {
        guard shift != nil else { return false }
        return number("cancelFare") > 0.5
    }

    /// The fare button (main.js toggleFare): with a ride in hand it lets the rider out, else it asks
    /// for one; nothing while a rider gets out. True when something changed.
    @discardableResult
    public func toggleFare() -> Bool {
        guard shift != nil else { return false }
        return number("toggleFare") > 0.5
    }

    /// The horn pressed (drive-core.mjs horn): a few of the people near the cab turn to look at it.
    /// Returns how many; 0 on empty pavements.
    @discardableResult
    public func horn() -> Int { Int(number("horn")) }

    /// The fare's stop and the chevrons to it as the game marks them after the last tick; nil with
    /// no stop to make for.
    public func fareMarks() -> FareMark? {
        guard shift != nil else { return nil }
        return FareMark.parse(numbers("fareMarks"))
    }

    /// The game's playground on this drive (core/playground.mjs): its things to do's markers and how
    /// view.js draws them; nil from a core without one (the unattended drive's harness).
    public func playgroundInfo() -> PlaygroundInfo? {
        decoded(PlaygroundInfo.self, "playgroundInfo")
    }

    /// What the playground shows after the last tick: its card, the count, the run box, a passing
    /// line and how the markers show; nil from a core without one. Read it when the frame's
    /// playgroundVersion moves.
    public func playgroundText() -> PlaygroundText? {
        decoded(PlaygroundText.self, "playgroundText")
    }

    /// A key of the playground's (index.js onKey: Y plays an offer or retries, X puts an offer or a
    /// result away or ends a run, K takes a hunt's photo); the offer's and card's buttons press the same.
    public func playgroundKey(_ key: PlaygroundKey) {
        call("playgroundKey", [key.rawValue]) { _ in }
    }

    /// The controller's new presses of A, B and X, handed to the playground before the car takes the
    /// buttons (index.js padCard, which main.js's menuPad calls), with whether the cab drives on
    /// (PlaygroundPad.drivesOn): X plays an offer, starts holding to stop a run or closes a result;
    /// A retries from a result while the cab stands; B closes a result. True when it took them.
    public func playgroundPad(a: Bool, b: Bool, x: Bool, driving: Bool) -> Bool {
        call("playgroundPad", [a ? 1 : 0, b ? 1 : 0, x ? 1 : 0, driving ? 1 : 0]) { $0?.toBool() ?? false }
    }

    // MARK: the getaway after the opening race (core/getaway.mjs; Getaway.swift)

    /// The getaway on the screen after the last tick: its card, goal box, signs, bar and end, and who it has in the street or on the
    /// back seat; nil while none is on.
    public func getawayView() -> GetawayView? { decoded(GetawayView.self, "getawayView") }
    /// The list after the opening race, nil while it is not up.
    public func raceEndList() -> RaceEndList? { decoded(RaceEndList.self, "raceEndList") }
    /// The list's pad, new presses (race-end/view.js pad: the D-pad lights a row, A takes it, B drives on). True when the list took them.
    @discardableResult
    public func raceEndPad(left: Bool = false, right: Bool = false, up: Bool = false, down: Bool = false, a: Bool = false, b: Bool = false) -> Bool {
        call("raceEndPad", [left, right, up, down, a, b].map { $0 ? 1 : 0 }) { $0?.toBool() ?? false }
    }
    /// A row of the list taken by its id (a look and a pinch), or "drive" to close it and drive on.
    @discardableResult
    public func raceEndPick(_ id: String) -> Bool { call("raceEndPick", [id]) { $0?.toBool() ?? false } }
    /// The loop's card after the getaway, nil while it is not up.
    public func runCard() -> RunCard? { decoded(RunCard.self, "runCard") }
    /// A button of the card: "retry", "again" or "free".
    @discardableResult
    public func runCardPress(_ id: String) -> Bool { call("runCardPress", [id]) { $0?.toBool() ?? false } }
    /// The player ends the getaway (missions/index.js run.leave: X held down).
    @discardableResult
    public func getawayLeave() -> Bool { call("getawayLeave") { $0?.toBool() ?? false } }
    /// The getaway's street things after the last tick: light bars, strips, bills, sparks, smoke and the hunters' paint.
    public func getawayThings() -> GetawayThings { GetawayThings(packed: numbers("getawayThings")) }
    /// The getaway's own numbers (getaway/mission.js info: the bag, rams, grabs, the hunters' states), as JSON text; "null" with none.
    public func getawayInfo() -> String { call("getawayInfo") { $0?.toString() ?? "null" } }
    /// The loop's run as sticky keeps it (presidio-run.mjs: { phase, startedAt, race, mission, result }), as JSON text.
    public func loopRun() -> String { call("loopRun") { $0?.toString() ?? "null" } }

    /// Whether the controller's X is down now (loops/hold.mjs reads the pad's button each frame while
    /// X is held to stop a run).
    public func playgroundPadX(_ down: Bool) {
        call("playgroundPadX", [down ? 1 : 0]) { _ in }
    }

    /// The eye the playground looks from (world metres, and where it looks on the ground); nil the
    /// game's bonnet camera over the cab's nose, as the core has it with no eye given. A photo hunt
    /// frames its sights from it.
    public func playgroundLook(_ eye: (x: Double, z: Double, fx: Double, fz: Double)?) {
        let e = eye ?? (x: 0, z: 0, fx: 0, fz: 0)
        call("playgroundLook", [e.x, e.z, e.fx, e.fz]) { _ in }
    }

    /// The device's clock now (ms since 1970): a best the playground keeps is stamped with it.
    public func playgroundClock(_ ms: Double) {
        call("playgroundClock", [ms.isFinite ? ms : 0]) { _ in }
    }

    /// The game's garage and shop on this drive (core/progress-session.mjs): its marker at the Pier 39
    /// entrance as progress/index.js draws it, and the shop horns' rate; nil from a core without one.
    public func garageInfo() -> GarageInfo? {
        decoded(GarageInfo.self, "garageInfo")
    }

    /// What the garage screen shows now; read it when the frame's garageVersion moves.
    public func garageText() -> GarageText? {
        decoded(GarageText.self, "garageText")
    }

    /// The free-roam flow's card as the game's view.js shows it now (core/flow-session.mjs); read it when the
    /// frame's flowVersion moves. Nil from a core without the flow.
    public func flowCard() -> FlowCard? {
        decoded(FlowCard.self, "flowText")
    }

    /// The rank chip as the game's chip.js shows it now (core/career-session.mjs); read it when the frame's
    /// careerVersion moves. Nil from a core without the career.
    public func careerChip() -> CareerChip? {
        decoded(CareerChip.self, "careerText")
    }

    /// The notes as the game's HUD shows them now (core/loop-notes.mjs: the card up, or none); read it when the
    /// frame's noteVersion moves. Nil from a core without the notes.
    public func hudNote() -> HudNoteText? {
        decoded(HudNoteText.self, "noteText")
    }

    /// The rider's request card as the game's fare-requests/card.js shows it now (core/request-session.mjs: the card, or
    /// none while no rider with a request is aboard); read it when the frame's requestVersion moves. Nil from a core
    /// without the requests.
    public func requestCard() -> RequestCardText? {
        decoded(RequestCardText.self, "requestText")
    }

    /// For tests and pictures (fare-requests/index.js ask): the next rider who gets in asks for `kind` (scenic, late, spill,
    /// quiet, air, drift; not on a fare the game drives). The kind taken, or nil for none.
    @discardableResult
    public func askRequest(_ kind: String) -> String? {
        let taken = call("askRequest", [kind]) { $0?.toString() } ?? ""
        return taken.isEmpty ? nil : taken
    }

    /// The big tipper's card as the game's big-tipper/card.js shows it now (core/bigtip-session.mjs: "Big tipper!", then the
    /// amount, or none); read it when the frame's bigtipVersion moves. Nil from a core without the big tipper.
    public func bigTipCard() -> BigTipCardText? {
        decoded(BigTipCardText.self, "bigTipText")
    }

    /// The gigs' one line as the game's gigs/tracker.js shows it now (core/gigs-session.mjs: "New gig", a step, "Gig done", or
    /// none); read it when the frame's gigsVersion moves. Nil from a core without the gigs.
    public func gigsLine() -> GigsLineText? {
        decoded(GigsLineText.self, "gigsText")
    }

    /// Write what the flow's, the career's and the requests' records have not written yet (flow/index.js, career/index.js
    /// and fare-requests/index.js, on pagehide and a hidden tab): the drive has left sight. Their "store" events come with
    /// the core's next events.
    public func flowFlush() {
        call("flowFlush") { _ in }
    }

    /// A key in the garage (garage-view.js's keys and pad). True when the screen took it.
    @discardableResult
    public func garageKey(_ key: GarageKey) -> Bool {
        call("garageKey", [key.rawValue]) { $0?.toBool() ?? false }
    }

    /// A button on the garage screen pressed by its id (GarageText's focus ids: back, car:<id>,
    /// tab:<id>, item:<id>, main, play, and the closed shop's fares and race). True when it did something.
    @discardableResult
    public func garagePress(_ id: String) -> Bool {
        call("garagePress", [id]) { $0?.toBool() ?? false }
    }

    /// Open the garage on a tab, or the last (the pause menu's Garage and shop); false while a race is on.
    @discardableResult
    public func openGarage(tab: String? = nil) -> Bool {
        call("openGarage", tab.map { [$0] } ?? []) { $0?.toBool() ?? false }
    }

    public func closeGarage() {
        call("closeGarage") { _ in }
    }

    /// The taxi's paint and horn now (apply-loadout.js createLoadout's inputs).
    public func garageLoadout() -> GarageLoadout? {
        decoded(GarageLoadout.self, "garageLoadout")
    }

    /// A shop horn's samples at GarageInfo.hornRate (horns.mjs hornSamples); empty for the stock horn.
    public func hornSamples(_ id: String) -> [Double] {
        numbers("hornSamples", [id])
    }

    /// Put the car back on the course, rolling (the race's R).
    public func recover() {
        frame = DriveFrame(values: numbers("recover"))
    }

    // MARK: calling the bundle

    /// One call into the bundle's bridge, what it returns read before the call ends. Every JSValue
    /// JavaScriptCore hands back is autoreleased, and until it is released it keeps what it wraps
    /// from the collector; the game's own thread (DriveRunner) has no run loop to drain a pool. So
    /// each call drains its own: else a drive would hold every tick's arrays and texts to its end,
    /// and the collector would mark them all again each time it ran (a shift's tick of 0.4 to 1.6 s
    /// on the hosted Macs, tick after tick of the same drive).
    static func invoke<T>(_ bridge: JSValue, _ name: String, _ arguments: [Any], _ read: (JSValue?) throws -> T) rethrows -> T {
        try autoreleasepool { try read(bridge.invokeMethod(name, withArguments: arguments)) }
    }

    private func call<T>(_ name: String, _ arguments: [Any] = [], _ read: (JSValue?) throws -> T) rethrows -> T {
        try DriveCore.invoke(bridge, name, arguments, read)
    }

    /// The numbers a bridge call returns (DriveCore.doubles).
    private func numbers(_ name: String, _ arguments: [Any] = []) -> [Double] {
        call(name, arguments, DriveCore.doubles)
    }

    /// The number a bridge call returns (0 for none).
    private func number(_ name: String, _ arguments: [Any] = []) -> Double {
        call(name, arguments) { $0?.toDouble() ?? 0 }
    }

    /// The text a bridge call returns, decoded; nil for none (`none`: "null", or "[]" for a list) and
    /// for text that does not decode.
    private func decoded<T: Decodable>(_ type: T.Type, _ name: String, none: String = "null") -> T? {
        call(name) { value -> T? in
            guard let text = value?.toString(), text != none else { return nil }
            return try? JSONDecoder().decode(T.self, from: Data(text.utf8))
        }
    }

    /// A JavaScript array of numbers as Swift's (a number that is not finite as 0), read through
    /// JavaScriptCore's C interface: JSValue's atIndex would make a wrapper object for each number.
    static func doubles(_ value: JSValue?) -> [Double] {
        guard let value, value.isObject, let context = value.context?.jsGlobalContextRef,
              let object = JSValueToObject(context, value.jsValueRef, nil) else { return [] }
        // (a Float64Array, as the fans come: its numbers read straight from its store)
        if JSValueGetTypedArrayType(context, value.jsValueRef, nil) == kJSTypedArrayTypeFloat64Array {
            let count = JSObjectGetTypedArrayLength(context, object, nil)
            // (the pointer is the start of the array's buffer: the view starts its offset in)
            let offset = JSObjectGetTypedArrayByteOffset(context, object, nil)
            guard count > 0, let bytes = JSObjectGetTypedArrayBytesPtr(context, object, nil) else { return [] }
            let store = UnsafeBufferPointer(start: (bytes + offset).assumingMemoryBound(to: Double.self), count: count)
            return store.map { $0.isFinite ? $0 : 0 }
        }
        let count = Int(value.objectForKeyedSubscript("length")?.toInt32() ?? 0)
        guard count > 0 else { return [] }
        var out = [Double](repeating: 0, count: count)
        for i in 0..<count {
            let d = JSValueToNumber(context, JSObjectGetPropertyAtIndex(context, object, UInt32(i), nil), nil)
            out[i] = d.isFinite ? d : 0
        }
        return out
    }
}
