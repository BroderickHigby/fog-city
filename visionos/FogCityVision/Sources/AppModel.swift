import SwiftUI
import UIKit
import Observation
import FogCityDriveKit

/// What the launcher, the panels and the drive share. Preferences use the web game's own keys and
/// values (waterfront/radio.js: bayFmOn, bayFmVoice as "1" / "0", bayFmHost as the host id).
@MainActor
@Observable
final class AppModel {
    static let launcherID = "launcher"
    static let driveID = "drive"

    enum Phase: Equatable { case launcher, loading, driving, paused, finished }
    typealias Command = DriveCommand
    typealias HUD = DriveHUD

    /// The drive's names, from the exported slice (the game's course: start, finish and sights).
    struct Drive: Equatable {
        var name = ""
        var finishName = ""
    }
    /// How many of the game's field of seven race. Three is the default: every rival runs the game's
    /// full race driver each tick, and the full field still needs a frame-time check on the headset.
    static let fields = [1, 3, 7]

    var phase: Phase = .launcher
    let drive: Drive
    /// The game's credits (the slice's: the web game's own list and pages), for the launcher.
    let credits: Credits?
    var status = ""
    /// How the headset keeps up, for whoever drives a TestFlight build without Xcode's console:
    /// frames a second and the slowest of the last five seconds' frames (the 95th in a hundred),
    /// and what the game's tick costs (the panel's last line; the console has the whole of it).
    var frameRate = ""
    var hud = HUD()
    var commands: [Command] = []
    var touch = TouchState()
    var assist = AssistState()
    var systemReduceMotion = false
    /// A controller is connected (the panel then says which buttons do what).
    var controllerConnected = false

    /// What the next drive is: the web game's opening race (the default, as the web game opens on
    /// its grid), a taxi shift on the waterfront, or the sightseeing drive.
    enum Choice: String, CaseIterable, Identifiable {
        case race, shift, sightseeing
        var id: String { rawValue }
    }
    var choice: Choice
    /// (the race, for the views that only ask whether it is one)
    var raceOn: Bool { choice == .race }
    var rivalCount: Int
    /// The ghost of the player's best run races with them (the web game's choice of ghost, kept in its
    /// own shelf with the runs, GhostShelf: off is its "No ghost"). The race writes a change there when it starts.
    var ghostOn: Bool
    /// The colours of the ghost's line under the race's status (scene.json race.ghost.line), once the scene is read.
    var ghostLine: SceneManifest.Race.Ghost.Line?
    /// The playground's kinds' colours (challenges.mjs KINDS, through the drive core's markers): its cards and run box wear them.
    var playgroundColours: [String: String] = [:]
    /// The cover of a change of place as it stands this frame (nil when none), its look (scene.json hop) and the start's poster.
    var hopCover: HopCover?
    var hopLook: SceneManifest.Hop?
    var hopPoster: UIImage?
    /// The bump meter's faces and sign, from the game's own drawings (DriveCore.bumpDrawings).
    var bumpDrawings: BumpDrawings?
    /// The race's key map is on (from the count to the line): the panel shows Drift and NOS.
    var racing = false
    /// How the race ended, for the finish card.
    var raceResult: RaceResult?
    /// A stake race's result card in the game's words (a pick from the course list), for the finish card.
    var raceCard: RaceCard?
    /// The game's course list for the cab where it stands, while the pause card shows it (nil: closed).
    var courseList: CourseList?
    /// The pause card asks for the course list (the drive fills `courseList` in on its next frame).
    var coursesAsked = false
    /// The course of the race on now when it is a pick from the list (its id), so it can be raced again.
    var raceCourse: String?
    /// How the taxi shift ended, for the end card.
    var shiftSummary: FareHUD.Summary?

    var controlMode: ControlMode
    var comfort: ComfortSettings
    /// Bay FM's music as the player chose it; nil until they choose (radio.js
    /// `remembered('bayFmOn', musicByDefault)`).
    var musicChosen: Bool? = nil
    /// Bay FM's music: as chosen, else as the game's first start has it, on for the opening race
    /// (menu-starts/grid.js `musicByDefault: opening`) and off for a drive or a shift.
    var bayFmOn: Bool {
        get { musicChosen ?? (choice == .race) }
        set { musicChosen = newValue }
    }
    var bayFmVoice: Bool
    var bayFmHost: String
    /// The game's one switch for every spoken line (waterfront/voices/switch.mjs, owner's ask, issue 700):
    /// on unless turned off, kept as "on" / "off" under the game's key. On the headset only Bay FM's host speaks.
    var voices: Bool

    /// Keep the choices (views call this when one changes).
    func savePreferences() {
        let d = UserDefaults.standard
        d.set(controlMode.rawValue, forKey: Keys.controls)
        if let data = try? JSONEncoder().encode(comfort) { d.set(data, forKey: Keys.comfort) }
        if let musicChosen { d.set(musicChosen ? "1" : "0", forKey: Keys.music) }
        d.set(bayFmVoice ? "1" : "0", forKey: Keys.voice)
        d.set(bayFmHost, forKey: Keys.host)
        d.set(voices ? "on" : "off", forKey: Keys.voices)
        d.set(raceOn ? "1" : "0", forKey: Keys.race)
        d.set(choice == .shift ? "1" : "0", forKey: Keys.shift)
        d.set(rivalCount, forKey: Keys.rivals)
    }

    /// A pick from the game's course list: the stake race on it from its grid, a fresh grid draw.
    func coursePlan(_ id: String) -> DrivePlan {
        .course(id: id, rivals: rivalCount, seed: autodrive ? 1 : Int.random(in: 1...9_999))
    }

    /// The next drive: the race from its grid (a fresh grid draw each time; the unattended run's is
    /// fixed), a taxi shift, or the sightseeing drive.
    func nextPlan() -> DrivePlan {
        switch choice {
        case .race: return .race(rivals: rivalCount, seed: autodrive ? 1 : Int.random(in: 1...9_999))
        case .shift: return .shift
        case .sightseeing: return .cruise
        }
    }

    /// Launch arguments for unattended runs (the cloud simulator check): -autostart YES -autodrive YES.
    let autostart = UserDefaults.standard.bool(forKey: "autostart")
    let autodrive = UserDefaults.standard.bool(forKey: "autodrive")
    /// The game's code runs on a thread of its own (DriveRunner); -simThread NO runs it inside the
    /// frame that draws it, to compare the two on the headset.
    let simThread = UserDefaults.standard.object(forKey: "simThread") == nil || UserDefaults.standard.bool(forKey: "simThread")
    /// The street's moving traffic runs (the web game's own, and the assisted drive keeps its road
    /// rules among it); -traffic NO drives a quiet street, to compare what a tick costs on the headset.
    let traffic = UserDefaults.standard.object(forKey: "traffic") == nil || UserDefaults.standard.bool(forKey: "traffic")
    /// The people on the pavements walk (the web game's own promenade crowd, and the cab and the
    /// traffic give way to those crossing); -people NO leaves the pavements empty, to compare what
    /// a tick and the figures cost on the headset.
    let people = UserDefaults.standard.object(forKey: "people") == nil || UserDefaults.standard.bool(forKey: "people")
    /// The people are on the pavements beside the race too, as in the web game: off unless
    /// -racePeople YES asks. A race tick already runs every rival's driver, and with the crowd's
    /// step on top it did not fit a sixtieth of a second on the hosted Mac without a JIT (the
    /// README's results); the headset's own time for it is still to be measured.
    let racePeople = UserDefaults.standard.bool(forKey: "racePeople")
    /// The promenade's dogs walk beside their walkers and the plaza's pigeons peck (the web game's
    /// view, drawn with the people); -animals NO leaves them out, to compare what they cost on the headset.
    let animals = UserDefaults.standard.object(forKey: "animals") == nil || UserDefaults.standard.bool(forKey: "animals")
    /// The Bay's boats sail their lanes and a catamaran lies at the Ferry Building's float (the web
    /// game's bay-water/boats.js and ferries/index.js); -boats NO leaves them out.
    let boats = UserDefaults.standard.object(forKey: "boats") == nil || UserDefaults.standard.bool(forKey: "boats")
    /// The game's electric air taxis fly their loops over the city (waterfront/air-taxis); -airTaxis NO leaves them out.
    let airTaxis = UserDefaults.standard.object(forKey: "airTaxis") == nil || UserDefaults.standard.bool(forKey: "airTaxis")
    /// The public art beside the course is drawn (waterfront/public-art: the Promenade Ribbon, Coralee,
    /// Got Framed, the art loop's works in sight); -publicArt NO leaves its models out (the cab still meets it).
    let publicArt = UserDefaults.standard.object(forKey: "publicArt") == nil || UserDefaults.standard.bool(forKey: "publicArt")
    /// The groups of people doing things together on Marina Green and in Golden Gate Park, as the
    /// game's park life draws them (scene.json `parkLife`); -parkLife NO leaves the parks empty, to
    /// weigh their figures against the headset's frame time.
    let parkLife = UserDefaults.standard.object(forKey: "parkLife") == nil || UserDefaults.standard.bool(forKey: "parkLife")
    /// The groups' props (blankets, cups, frisbees, drums, bikes, the easel's chart, the bubbles) as the
    /// game's props.js places them; -parkProps NO leaves the groups empty-handed.
    let parkProps = UserDefaults.standard.object(forKey: "parkProps") == nil || UserDefaults.standard.bool(forKey: "parkProps")
    /// The Powell–Hyde cable cars run their line, crossing the course at Hyde St and Bay St, as the
    /// game's cable-car/index.js draws them (scene.json `cableCars`); -cableCars NO leaves them out
    /// of the view (the drive still runs them: the cab still stops for them).
    let cableCars = UserDefaults.standard.object(forKey: "cableCars") == nil || UserDefaults.standard.bool(forKey: "cableCars")
    /// The full figures on the pavements blended from one stored frame to the next each drawn frame,
    /// as the game's shader blends them (PeopleFigures), and each dog in sight mixed at its own
    /// trot's weights (AnimalFigures); -blendFigures NO shows each figure the stored frame nearest
    /// its pose and each dog the nearest made pose.
    let blendFigures = UserDefaults.standard.object(forKey: "blendFigures") == nil || UserDefaults.standard.bool(forKey: "blendFigures")
    /// The dashboard's street map as the game's nav card draws it (Resources/embarcadero.map.json,
    /// from tools/export-map.mjs: the game's street-map.js paints its sheets in the drive core);
    /// -streetMap NO leaves the dashboard without it.
    let streetMapOn = UserDefaults.standard.object(forKey: "streetMap") == nil || UserDefaults.standard.bool(forKey: "streetMap")
    /// The street map's view and painted sheets (StreetMapCard draws them).
    let streetMap = StreetMapState()
    /// Marina Green's kites fly as the game's boulevard flies them (scene.json `kites`); -kites NO
    /// leaves the sky over the Green empty.
    let kites = UserDefaults.standard.object(forKey: "kites") == nil || UserDefaults.standard.bool(forKey: "kites")
    /// The Marina trail's 26 cyclists ride round its path as the game's trail life rides them, the
    /// nearest on the game's own bikes (scene.json `trailLife`); -trailRiders NO leaves the trail empty.
    let trailRiders = UserDefaults.standard.object(forKey: "trailRiders") == nil || UserDefaults.standard.bool(forKey: "trailRiders")
    /// The trail's two kite fliers' kites swing over them as the game's trail life swings them
    /// (scene.json `trailLife.kites`); -trailKites NO leaves the fliers holding nothing.
    let trailKites = UserDefaults.standard.object(forKey: "trailKites") == nil || UserDefaults.standard.bool(forKey: "trailKites")
    /// The grass blades near the cab on the coastal meadows and Pier 39's beds, as the game's blade field
    /// keeps them (scene.json `grass`); -grassBlades NO leaves the lawns their photographed ground alone.
    let grassBlades = UserDefaults.standard.object(forKey: "grassBlades") == nil || UserDefaults.standard.bool(forKey: "grassBlades")
    /// The coastal lawns' thatch darker near the cab, among the blades, as the game's coastal shader
    /// darkens it (scene.json `thatch`: a see-through layer drawn after the lawn); -thatchShade NO leaves
    /// the lawn as photographed there.
    let thatchShade = UserDefaults.standard.object(forKey: "thatchShade") == nil || UserDefaults.standard.bool(forKey: "thatchShade")
    /// The fare's rider slowly looks about while seated, as the game's does (the body skinned, its
    /// head turned each frame); -riderLooks NO holds their first seated frame's pose.
    let riderLooks = UserDefaults.standard.object(forKey: "riderLooks") == nil || UserDefaults.standard.bool(forKey: "riderLooks")
    /// The fare's rider is drawn getting into and out of the cab as the game draws it (its own
    /// waterfront/boarding: to the curbside rear door, in, and out over the side at the drop);
    /// -boarding NO leaves them unseen between the kerb and the seat.
    let boarding = UserDefaults.standard.object(forKey: "boarding") == nil || UserDefaults.standard.bool(forKey: "boarding")
    /// The tyres lay their marks on the road as the game's do (waterfront/tire-trails.js: a sliding
    /// tyre's rubber, fading over 32 s); -tyreMarks NO leaves the road clean.
    let tyreMarks = UserDefaults.standard.object(forKey: "tyreMarks") == nil || UserDefaults.standard.bool(forKey: "tyreMarks")
    /// Whether the turf, grass and earth the tyres lift from soft ground are drawn (the game's soil
    /// view, contact-effects/soil-view.js, which the drive core runs and reads); -tyreSoil NO leaves them out.
    let tyreSoil = UserDefaults.standard.object(forKey: "tyreSoil") == nil || UserDefaults.standard.bool(forKey: "tyreSoil")
    /// The road paint's chips even out to its worn cover farther off, as the game's shader evens
    /// them (road-paint.js paintFar, carried in the paint's own opacity mip levels), and the city's
    /// other pictures with levels of their own fade as the game's shaders do (the far double yellow,
    /// the far asphalt's darkening: road-air.mjs); -paintFarFade NO lets RealityKit average the
    /// levels itself, the chips' blotches seen to the horizon, no far yellow, the far road unshaded.
    let paintFarFade = UserDefaults.standard.object(forKey: "paintFarFade") == nil || UserDefaults.standard.bool(forKey: "paintFarFade")
    /// The land round the bay is drawn past the city as the game draws it (waterfront/art/landforms.js:
    /// Marin, the islands, the East Bay hills, Mount Diablo, San Bruno Mountain; its colour baked from
    /// the game's own shader, far-land.mjs) and the bay is a disc out to it; -farLand NO leaves the bay
    /// a square open to the sky, as before.
    let farLand = UserDefaults.standard.object(forKey: "farLand") == nil || UserDefaults.standard.bool(forKey: "farLand")
    /// The rest of the city stands past the course's tiles as the game's far skyline draws it (its far
    /// cells, src/render/far-layer.ts, in pictures of its own far material, far-city.mjs), the cells
    /// the game picks round the cab; -farCity NO leaves the course's tiles alone on the bay, as before.
    let farCity = UserDefaults.standard.object(forKey: "farCity") == nil || UserDefaults.standard.bool(forKey: "farCity")
    /// The bay is drawn as the game's water shader draws it (bay.fcm, tools/bay-water.mjs): its body
    /// green-grey near the shore and blue-grey offshore, the game's own waves drifting with the wind,
    /// its far mirror capped as the game's look caps it; -bayWater NO leaves it one colour, as before.
    let bayWater = UserDefaults.standard.object(forKey: "bayWater") == nil || UserDefaults.standard.bool(forKey: "bayWater")
    /// A race shows its own effects as the game's does (waterfront/race/fx.js: the smoke of a drift,
    /// the rubber it lays, the sparks of a crash, the boost's flames); -raceFx NO draws none.
    let raceFx = UserDefaults.standard.object(forKey: "raceFx") == nil || UserDefaults.standard.bool(forKey: "raceFx")
    /// Which of the race's effects are drawn when -raceFx is on: -raceFxSmoke NO, -raceFxRubber NO,
    /// -raceFxSparks NO and -raceFxFlames NO each leave one out (to tell, on the simulator, which
    /// part the system's renderer stumbles on).
    let raceFxParts: Set<String> = {
        let keys: [(part: String, key: String)] = [("smoke", "raceFxSmoke"), ("rubber", "raceFxRubber"), ("sparks", "raceFxSparks"), ("flames", "raceFxFlames")]
        var parts = Set<String>()
        for (part, key) in keys where UserDefaults.standard.object(forKey: key) == nil || UserDefaults.standard.bool(forKey: key) {
            parts.insert(part)
        }
        return parts
    }()
    /// The race's NOS bottles are seen from far as the game's are (waterfront/race/pickups-view.js: a
    /// soft beam over each cell that fades as the eye comes near, a ring on the road that pulses);
    /// -cellGlow NO draws the bottles alone.
    let cellGlow = UserDefaults.standard.object(forKey: "cellGlow") == nil || UserDefaults.standard.bool(forKey: "cellGlow")
    /// The street trees stand out to 450 m off the route, as the game draws its far trees (scenery.json
    /// `farTreeChunks`); -farTrees NO leaves the chunks that hold only those out, to weigh them
    /// against the headset's frame time.
    let farTrees = UserDefaults.standard.object(forKey: "farTrees") == nil || UserDefaults.standard.bool(forKey: "farTrees")
    /// The street trees near the eye are drawn as the game's foliage layer draws them (scenery.json
    /// `nearTrees`, near-trees.fcm): its near model within 110 m, its full model for the nearest 16
    /// within 40 m, in place of the far cards. -nearTrees NO leaves every tree its far cards, to weigh
    /// the near ones against the headset's frame time; -heroTrees NO draws the nearest at the near
    /// level too (their full models are 4,000 to 17,000 triangles each).
    let nearTrees = UserDefaults.standard.object(forKey: "nearTrees") == nil || UserDefaults.standard.bool(forKey: "nearTrees")
    let heroTrees = UserDefaults.standard.object(forKey: "heroTrees") == nil || UserDefaults.standard.bool(forKey: "heroTrees")
    /// Golden Gate Park's trees near the eye are drawn at the levels the game's groves give them
    /// (scenery.json `nearTrees.groves`): the full model within 34 m, the light one with its filled
    /// crown out to 150 m, in place of the lightest model the scenery holds. -groveTrees NO leaves
    /// them the lightest, to weigh them against the headset's frame time.
    let groveTrees = UserDefaults.standard.object(forKey: "groveTrees") == nil || UserDefaults.standard.bool(forKey: "groveTrees")
    /// The asphalt's saw-cut patches near the cab, as the game's road shader darkens them in (scene.json
    /// `roadPatches`); -roadPatches NO leaves them out, to compare the road without them.
    let roadPatches = UserDefaults.standard.object(forKey: "roadPatches") == nil || UserDefaults.standard.bool(forKey: "roadPatches")
    /// A controller pulses on a knock, a kerb strike or a hard landing as the game's does
    /// (waterfront/gamepad-feedback.mjs); -rumble NO keeps it still.
    let rumble = UserDefaults.standard.object(forKey: "rumble") == nil || UserDefaults.standard.bool(forKey: "rumble")
    /// The people nearest the cab are the game's skinned crowd bodies, their clips played as its
    /// PlayerBodies plays them (view.js's near tier: fourteen within 64 m); -nearPeople NO draws
    /// them as figures, as everyone further off is drawn.
    let nearPeople = UserDefaults.standard.object(forKey: "nearPeople") == nil || UserDefaults.standard.bool(forKey: "nearPeople")
    /// The opening race's fans cheer along the kerbs (the web game's own cast, embarcadero.fans.json);
    /// -fans NO leaves the kerbs empty, to compare what they cost on the headset.
    let fans = UserDefaults.standard.object(forKey: "fans") == nil || UserDefaults.standard.bool(forKey: "fans")
    /// The fans are drawn in the game's light view (fans-view.js: 32 nearest within 83 m, as the
    /// game draws them on a low setting or a touch screen) unless -fansFull YES asks for its full
    /// one (60 within 132 m). The game draws each shape of every fan as one instanced mesh; here
    /// each fan is about 24 models of its own, so the lighter view is the default until the
    /// headset's frame time says the full one fits.
    let fansFull = UserDefaults.standard.bool(forKey: "fansFull")
    /// The nearest of each place's crowd (Jefferson Street, the cove, the turnaround's queue, the cable
    /// car line's) are drawn in the game's skinned crowd bodies, as near-crowd.js draws them on a computer
    /// (14 a crowd, everybody within 12 m and up to 8 more within 45 m), and so are the 14 nearest grown-ups
    /// of the park's groups and street acts, with their cups in closed hands and headphones on their heads,
    /// as park-life/index.js draws them; -crowdBodies NO keeps them all figures, to compare what the bodies
    /// cost on the headset where three crowds meet at Hyde and Beach and by the busiest street acts.
    let crowdBodies = UserDefaults.standard.object(forKey: "crowdBodies") == nil || UserDefaults.standard.bool(forKey: "crowdBodies")
    /// The kerb cars nearest the cab are drawn whole, from the game's own car models, as the web
    /// game draws them; -kerbWhole NO leaves every kerb car the light box car of the scenery, to
    /// compare what the models and the swapping cost on the headset.
    let kerbWhole = UserDefaults.standard.object(forKey: "kerbWhole") == nil || UserDefaults.standard.bool(forKey: "kerbWhole")
    /// The traffic's and the parked fleet's cars within 25 m of the cab are drawn in the game's
    /// close-up models (about 27,000 triangles a car, four times the middle model), as the web game
    /// draws them; -nearCars NO draws the middle model there too, to compare what they cost on the headset.
    let nearCars = UserDefaults.standard.object(forKey: "nearCars") == nil || UserDefaults.standard.bool(forKey: "nearCars")
    /// The traffic's lit lamps carry the soft round flare the web game draws round them
    /// (taxi-lighting/glow.js: red round a braking car's stop lamps, faint round its headlamps);
    /// -lampGlow NO leaves the lenses alone glowing, to compare its look and cost on the headset.
    let lampGlow = UserDefaults.standard.object(forKey: "lampGlow") == nil || UserDefaults.standard.bool(forKey: "lampGlow")
    /// -cityDrawM 1500: draw the city's blocks within this many metres of the cab instead of the
    /// scene's own distance (scene.json city.drawM), to find what the headset holds at its frame rate.
    let cityDrawM: Double? = UserDefaults.standard.object(forKey: "cityDrawM") == nil ? nil : UserDefaults.standard.double(forKey: "cityDrawM")
    /// -sceneryDrawM 300: the same for the street scenery's chunks (scenery.json drawM).
    let sceneryDrawM: Double? = UserDefaults.standard.object(forKey: "sceneryDrawM") == nil ? nil : UserDefaults.standard.double(forKey: "sceneryDrawM")
    /// -sunShadowM 45: the sun casts its shadows this far ahead instead of the game's own reach
    /// (scene.json atmosphere.sunShadow, 80 m), to weigh their sharpness near the cab and their cost.
    let sunShadowM: Double? = UserDefaults.standard.object(forKey: "sunShadowM") == nil ? nil : UserDefaults.standard.double(forKey: "sunShadowM")

    /// -skyRadius 900: the sky's dome this many metres round the cab instead of its 9 km. The first
    /// simulator screenshots (16 Dec) drew no sky; the unattended run launches once more with a near
    /// dome, so one run tells whether the far one is cut off by the view's far limit.
    let skyRadius: Float? = UserDefaults.standard.object(forKey: "skyRadius") == nil ? nil : UserDefaults.standard.float(forKey: "skyRadius")

    /// -contactGainDb -6: the kerb and crash recordings this many decibels under their own level
    /// (0, the default: as the game's plans set them), to balance against the cab's hum by ear on the headset.
    let contactGainDb: Double = UserDefaults.standard.object(forKey: "contactGainDb") == nil ? 0 : UserDefaults.standard.double(forKey: "contactGainDb")

    var reduceMotion: Bool { comfort.reduceMotion(system: systemReduceMotion) }

    enum Keys {
        // (the web game's localStorage keys, waterfront/radio.js, as exported in the slice's audio.bayFm.preferences)
        static let music = "bayFmOn", voice = "bayFmVoice", host = "bayFmHost"
        /// The game's voices switch (voices/switch.mjs VOICES_KEY).
        static let voices = "fogcity.voices.v1"
        /// The song the last drive started Bay FM on (bay-fm/first-song.mjs's key): the next starts on another.
        static let firstSong = "bayFmFirstSong"
        static let controls = "visionControls", comfort = "visionComfort", race = "visionRace", rivals = "visionRivals", shift = "visionShift"
        /// What the race and the taxi shift ask the device to keep between drives, by the web game's own
        /// localStorage keys: the NOS hint's record ("fogcity.race.nosHint": shown once, gone for good
        /// after the first burst) and the taxi wallet ("fog-city-waterfront.wallet.v2"), with the app's
        /// count of the trips it has booked ("fog-city-vision.trips": a trip's id is new to the wallet).
        static let raceKept = "visionRaceKept"
    }

    init() {
        let d = UserDefaults.standard
        let slice = Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json").flatMap { try? SliceData.load($0) }
        drive = Drive(name: slice?.drive.name ?? "", finishName: slice?.drive.finishName ?? "")
        credits = slice?.credits
        controlMode = ControlMode(rawValue: d.string(forKey: Keys.controls) ?? "") ?? .assisted
        comfort = (d.data(forKey: Keys.comfort)).flatMap { try? JSONDecoder().decode(ComfortSettings.self, from: $0) } ?? ComfortSettings()
        // radio.js: the music as chosen (else by the start, above), the host's voice on, host A by default
        musicChosen = d.string(forKey: Keys.music).map { $0 == "1" }
        bayFmVoice = (d.string(forKey: Keys.voice) ?? "1") == "1"
        bayFmHost = d.string(forKey: Keys.host) ?? "a"
        // (switch.mjs voicesOn: `storage?.getItem(VOICES_KEY) !== 'off'`)
        voices = d.string(forKey: Keys.voices) != "off"
        choice = (d.string(forKey: Keys.race) ?? "1") == "1" ? .race : d.string(forKey: Keys.shift) == "1" ? .shift : .sightseeing
        let saved = d.integer(forKey: Keys.rivals)
        rivalCount = AppModel.fields.contains(saved) ? saved : 3
        ghostOn = GhostShelf.choice(in: d.dictionary(forKey: Keys.raceKept) as? [String: String] ?? [:]) != "off"
        if autodrive {
            // (-autoshift YES: the unattended run drives a taxi shift instead of the race)
            controlMode = .assisted; assist.moving = true; rivalCount = 3
            choice = d.bool(forKey: "autoshift") ? .shift : .race
        }
    }

    /// What the race and the shift kept (DriveLoop.kept), from the last launch and for the next.
    var raceKept: [String: String] {
        get { UserDefaults.standard.dictionary(forKey: Keys.raceKept) as? [String: String] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: Keys.raceKept) }
    }

    func send(_ command: Command) { commands.append(command) }

    func takeCommands() -> [Command] {
        let out = commands
        if !out.isEmpty { commands.removeAll() }
        return out
    }
}
