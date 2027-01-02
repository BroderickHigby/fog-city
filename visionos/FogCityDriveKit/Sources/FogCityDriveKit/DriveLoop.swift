import Foundation
import simd

/// Where a drive is.
public enum DrivePhase: Equatable {
    case driving, paused, finished
}

/// What a drive is.
public enum DrivePlan: Equatable {
    /// The sightseeing drive: the street's taxi from the Ferry Building, no clock.
    case cruise
    /// The web game's opening race from its grid, against `rivals` of the game's field (0...7, in its order).
    case race(rivals: Int, seed: Int)
    /// A pick from the web game's course list (CourseList's ids): the race for the stake on that
    /// course, $1,000 on Dax and the purse by place, from its grid.
    case course(id: String, rivals: Int, seed: Int)
    /// A taxi shift: the web game's fares over the course's streets, from the Ferry Building on
    /// (visionos/core/fare-session.mjs). It needs the street's traffic; a core without it drives the
    /// sightseeing drive instead.
    case shift

    public var isRace: Bool {
        if case .race = self { return true }
        if case .course = self { return true }
        return false
    }
    public var isShift: Bool { self == .shift }
}

/// What the player asked for since the last frame (panels, controller buttons, keys).
/// `restart` begins the loop's plan again; `start` changes the plan and begins it; `pause` pauses a
/// drive that is running (the app went out of sight); `fare` is a shift's fare button (the web
/// game's: it asks for a ride, or gives the one in hand up) and `askFare` its E key and its
/// controller's X (they only ask). `horn` is a press of the horn (HornKey): the street turns to look.
/// `playground` is a key of the game's playground (its Y, X and K, and its card's buttons).
public enum DriveCommand: Equatable {
    case recenter, recover, restart, togglePause, resume, pause, fare, askFare, horn
    /// The shift's card (sticky/index.js endShift): "Again" begins a new shift that asks for its
    /// rider at once; "Drive free" puts the card away and the drive goes on.
    case shiftAgain, shiftDone
    case start(DrivePlan)
    case playground(PlaygroundKey)
    /// The game's garage and shop (core/progress-session.mjs): a key on its screen, a button pressed
    /// by its id, opened on a tab (the pause menu's Garage and shop: the drive goes on under it, as
    /// the game's does), closed.
    case garageKey(GarageKey)
    case garagePress(String)
    case openGarage(String?)
    case closeGarage
    /// The list after the opening race (race-end/view.js): a row taken by its id (a look and a pinch), or "drive" to close it and
    /// drive on.
    case raceEndPick(String)
    /// The loop's card after the getaway (sticky/index.js showRunCard): a button by its id, "retry", "again" or "free".
    case runCardPress(String)
}

/// The race's part of the dashboard, in the web game's own words (DriveCore.raceText and the race's events).
public struct RaceHUD: Equatable {
    public var phase = RacePhase.none
    /// The count's label ("3", "2", "1") or "Go", while it shows: the start count, or the count-in after a pause.
    public var count: String?
    /// The count shows Go.
    public var go = false
    /// The NOS hint for the control in use ("Grab the NOS · tap Boost"), while it shows.
    public var hint: String?
    /// The next turn ("Left · 120 m"), and off the course the way back to it.
    public var turn: RaceText.Turn?
    public var back: RaceText.Back?
    /// "2nd of 4"
    public var place = ""
    /// "▲ Dax 0.4 s · ▼ Priya Okonjo 1.2 s"
    public var gap = ""
    /// "0:48.3 · 1.2 km"
    public var clock = ""
    public var rows: [RaceText.Row] = []
    /// NOS: whole bursts ready of `maxPips`, the meter 0...1, a burst firing now.
    public var pips = 0
    public var maxPips = 4
    public var meter: Double = 0
    /// The bottles the HUD's rack holds (the rest a number beside it: NOSRack).
    public var rack = 4
    public var firing = false
    public var drifting = false
    public var slipstream = false
    /// The line beside the meter for what just happened ("NOS +25", "Near miss +5", "Launch +25").
    public var note: String?
    /// A rival's line ("Dax: …").
    public var caption: String?
    /// At the line ("You earned $1,000").
    public var banner: String?
    /// The ghost race's line under the status ("Ghost +1.2 s", "Ghost: Your best 1:54.68"), its tone
    /// ("ahead", "behind" or nil) and the ghost's tag ("Your best · 1:54.68"); nil with no ghost.
    public var ghostLine: String?
    public var ghostTone: String?
    public var ghostLabel: String?
    public init() {}
}

/// How a race ended, for the finish card.
public struct RaceResult: Equatable {
    /// "1st of 4"
    public var title: String
    /// "0:48.4"
    public var clock: String
    /// "You earned $1,000"
    public var banner: String
    public var place: Int
    public var of: Int
    public var seconds: Double
    public var cents: Double
    /// Who crossed first ("You", or a rival's name).
    public var first: String?
}

/// The numbers and lines the dashboard shows.
public struct DriveHUD: Equatable {
    public var speedMph = 0
    public var toFinish = ""
    public var warning: String?
    /// The game's reset prompt: flipped, stuck, or off the course, and how to put the car back.
    public var reset: ResetPrompt?
    /// Standing at a red light among traffic: the game's dashboard line for it ("Green in 12 s").
    public var wait: String?
    public var sight: String?
    public var sightLine: String?
    /// Bay FM's caption while a line is on air (the game's: "BAY FM · <PLACE>", then the line); nil off air.
    public var guide: BayFm.Caption?
    /// The race, from its count to the end of its result; nil in a free drive.
    public var race: RaceHUD?
    /// A taxi shift's fare, trip meter, shift meter and fare button; nil outside a shift.
    public var fare: FareHUD?
    /// The game's fare run round a shift: its ride box while a rider rides, the rider's line, the
    /// tip, the rating and the next fare's tag while each shows, and the shift's note; nil with none.
    public var fareRun: FareRunText?
    /// The shift's card while it is up (the cab standing as the shift ended: sticky/index.js
    /// endShift), with its Again and Drive free; driving off puts it away.
    public var shiftCard: FareRunCard?
    /// The bump meter's box (waterfront/bumps) while a rider rides and a moment after; nil otherwise.
    public var bumps: BumpText?
    /// The number that flew up from the bump meter at the last bump, while it flies (1.1 s, bumps/index.js `bump-fly`).
    public var bumpFly: BumpAnswer?
    /// The game's playground: its offer, result card, the 3, 2, 1, the run box, the hold line, a
    /// passing line and how its markers show; nil from a core without one.
    public var playground: PlaygroundText?
    /// The device in use, whose key names the playground's buttons show (key-names.mjs holding():
    /// the controller's buttons with a controller, the keyboard's keys with keys, none by touch).
    public var keysFor: HintDevice = .touch
    /// The playground's arrow on the dashboard (index.js's #pg-arrow, turned by the target's bearing
    /// less the way the camera looks): here the target's bearing less the cab's heading, rad, + to
    /// the right; nil with no target.
    public var playgroundTurn: Double?
    /// The note at the top after the opening run (sticky/index.js showFinishNote: at its line once
    /// the place has had the screen, or left before it); nil once it has gone.
    public var finishNote: FinishNote?
    /// The end of a race as finish/ shows it, while the place stands (SHOW_S): the place, its money, the
    /// confetti and the crowd. Meanwhile the race's banner and caption and the finish note wait (the game's
    /// `body.finish-show` hides them); nil otherwise.
    public var finishShow: FinishShow?
    /// The game's garage screen while it is open (progress/index.js openGarage); nil while it is shut.
    public var garage: GarageText?
    /// The taxi's paint and horn (apply-loadout.js createLoadout's inputs); nil from a core without a garage.
    public var loadout: GarageLoadout?
    /// The free-roam flow's card while it is up (flow/view.js: the chain's multiplier, pot, clock and last move,
    /// or how it ended); nil while no chain is alive or from a core without the flow.
    public var flow: FlowCard?
    /// The rank chip (career/chip.js: the star, the rank, the bar to the next, a gain beside it, a glow at a new rank); nil
    /// from a core without the career.
    public var career: CareerChip?
    /// The note the HUD shows now (hud-notes/: "Rank 2 · +$100", "Back pay: 1,495 XP"); nil while none is up.
    public var note: HudNote?
    /// The rider's request card while a rider who asked for something is aboard (fare-requests/card.js: "Don't spill"
    /// steady, "I'm late" 26 s); nil otherwise or from a core without the requests.
    public var request: RequestCard?
    /// The big tipper's card while it shows (big-tipper/card.js: "Big tipper!", then "+$35 tip"); nil otherwise or from a core
    /// without the big tipper.
    public var bigTip: BigTipCard?
    /// The gigs' one line while it is up (gigs/tracker.js: "New gig: Bank a ×2 chain", "Finish 2 fares 1/2", "Gig done +$120");
    /// nil otherwise or from a core without the gigs.
    public var gigs: GigsLine?
    /// Which one thing of the left column shows (loops/hud.js and front.mjs, the core's call): the note, the request card, the
    /// big tipper's card, the gigs' line, or none of them. A note goes before the request card; the big tipper's card and a
    /// paid gig's line before a note.
    public var loopsFront: LoopsFront = .none
    /// The getaway after the opening run while it is on (core/getaway.mjs, as missions/hud.js draws it): its card, goal, live
    /// line, bar and the hunters' signs, the stranger and the rider; nil otherwise.
    public var getaway: GetawayView?
    /// The mission's word on the screen while it shows (missions/hud.js say: "GO!", "Lost one!", the result's title), with how
    /// long it has shown; nil otherwise.
    public var missionFlash: MissionFlash?
    /// The list after a race while it is up (race-end/view.js: "What next?", the lit row and its count, if it counts).
    public var raceEnd: RaceEndList?
    /// A course race's result card while it stands after the line (race/index.js race-card at `state.phase === 'result'`), beside
    /// the list, and how much of its time is left (1 to 0, its timer bar); nil otherwise.
    public var raceCard: RaceCard?
    public var raceCardLeft: Double?
    /// The loop's card after the getaway while it is up (sticky showRunCard), and the button with the controller's focus.
    public var runCard: RunCard?
    public var runCardFocus = 0
    public init() {}
}

/// The game's note after the opening run (sticky/index.js showFinishNote): the kicker over it (none
/// after a finish at the line; the course's name over "Race unfinished"), the title, the place and
/// time, and what to do now. It goes after its seconds, or once the ride to Fort Point's rider is
/// aboard (sticky/index.js frame), and the arrow to the ride's stop stays hidden while it shows
/// (hud: `|| finishNote?.isConnected`).
public struct FinishNote: Equatable {
    /// "" after a finish at the line; "Ferry Building to Marina Boulevard" over "Race unfinished"
    public var course: String
    /// "You earned $1,000", or the place
    public var title: String
    /// "1st of 4 · 1:54.7", or the time and the purse
    public var line: String
    /// "Brake · Marina Blvd pickup" with the ride to Fort Point booked, else ""
    public var instruction: String

    public init(course: String, title: String, line: String, instruction: String) {
        self.course = course; self.title = title; self.line = line; self.instruction = instruction
    }
}

/// Everything a displayed frame needs from the drive, with no RealityKit in it: the app turns this
/// into entity transforms, overlays and sound, and the kit's tests run the same loop on a Mac.
///
/// The loop is the game's fixed 60 Hz tick under a display-rate clock, the player's controls, the
/// pause / finish / restart flow, recovery fades, the cockpit rig and the comfort vignette.
///
/// It has two halves. `advance` is everything that runs the game's code (the ticks, the race's
/// pause, the dashboard's words); `DrivePresenter` is what a drawn frame adds with none of the
/// game's code in it (the rig, the vignette, the fade). `update` runs both, one after the other, for
/// a frame; `DriveRunner` can run `advance` on a thread of its own instead, a tick at a time, and
/// present on the display's thread between the last two ticks.
public final class DriveLoop {
    public struct Inputs {
        public var mode: ControlMode = .assisted
        public var pad: PadState?
        public var touch = TouchState()
        public var assist = AssistState()
        public var keys: DigitalKeys = []
        public var reduceMotion = false
        public var comfort = ComfortSettings()
        /// The head pose now, when tracked (recenter takes it; untracked keeps the seated default).
        public var head: simd_float4x4?
        /// Bay FM as chosen and as it plays: the host's voice and the music on or off, the music's
        /// place in its song, the host (the game's radio host is handed these each frame).
        public var radio = BayFm.Radio()
        /// The app's sound plays (its engine has started): without it the loops' cues are spent unheard, as the
        /// game's are while its sound is muted or not started (loop-sounds/index.js `facts.silent`).
        public var sound = true
        public init() {}
    }

    /// What the game's code says of a drawn frame or, on a thread of its own, of one tick: `Output`
    /// without the rig, the vignette and the fade.
    public struct Step {
        public var pose: DrivePose
        public var frame: DriveFrame
        public var ticks: Int
        public var events: [DriveEvent]
        public var phase: DrivePhase
        public var phaseChanged: Bool
        public var restarted: Bool
        /// What Bay FM's host asked of the audio this frame (core/bay-fm.mjs; nil: nothing new).
        public var radio: BayFm.Frame?
        public var hud: DriveHUD?
        public var rivals: [DrivePose]
        public var hold: RaceHold
        public var spoken: [String]
        /// A put-back was asked for while driving (the view dips at once; the game moves the car).
        public var askedRecover: Bool
        /// The street's traffic in sight of the cab (none from a core that runs no traffic).
        public var traffic: [TrafficCar] = []
        /// The people in sight of the cab (none on empty pavements, or without figures).
        public var people: [PersonInSight] = []
        /// The promenade's dogs and pigeons (none without the people's figures).
        public var animals: [AnimalInSight] = []
        /// The bay's boats and the catamaran at the Ferry Building's float.
        public var boats: [BoatInSight] = []
        /// The game's electric air taxis in sight.
        public var airTaxis: [AirTaxiInSight] = []
        /// Which model of each piece of the public art shows, in the scene's `publicArt.items` order.
        public var publicArt: [ArtLevel] = []
        /// In a taxi shift: the fare's stop and the chevrons to it as the game marks them after the
        /// last tick (nil with no stop to make for, and outside a shift).
        public var fareMark: FareMark? = nil
        /// The rivals' lamps after the last tick, in the order of `rivals` (none in a free drive).
        public var rivalLamps: [RivalLamp] = []
        /// The F line's streetcars (none on a drive without the line).
        public var streetcars: [StreetcarPose] = []
        /// The F line's riders inside the cars and in their doorways after the last tick (none on empty pavements).
        public var streetcarRiders: [StreetcarRider] = []
        /// The ghost car of the player's best run, between its last two ticks (nil while none shows).
        public var ghost: GhostPose? = nil
        /// The opening race's fans as the last tick posed them (none while they do not cheer), and
        /// the count of their readings, which moves on each time they are read again.
        public var fans: [FanInSight] = []
        public var fansRead: Int = 0
        /// The fans the view draws in the game's skinned crowd bodies, posed (FanSkinned, NearPoser.fan;
        /// none without a poser): their figures are not drawn, their cards raised by the lift.
        public var fanBodies: [NearPose] = []
        /// The people nearest the cab as the game's skinned bodies, posed (none without a poser).
        public var near: [NearPose] = []
        /// The fare's rider getting into or out of the cab, between its last two ticks (nil while no
        /// one is, and without the boarding's record).
        public var boarding: BoardingPose? = nil
        /// The tyres' marks the game's view changed in these ticks, readings in order for TyreMarks.apply
        /// (none from a core that lays none).
        public var marks: [[Double]] = []
        /// The soil the tyres lift as the game's view drew it after the last of these ticks that moved
        /// it, for TyreSoil.apply (nil: it did not move, or a core that lays no marks).
        public var soil: [Double]? = nil
        /// The race's own effects (race/fx.js), a reading a tick of a race, in order: the rubber of
        /// each is laid; the smoke, sparks and flames are the last one's.
        public var raceFx: [RaceFx] = []
        /// The park's live groups (nil without park life) and their parts as the last tick posed them
        /// (DriveCore.parkLifePoses), and the count of their readings, which moves on each time
        /// they are read again; and their props as the last tick placed them (DriveCore.parkPropPoses).
        public var parkLife: ParkLifeInfo? = nil
        public var parkPoses: [Double] = []
        /// The places' crowds' people in the game's skinned bodies, posed (CrowdSkinned, NearPoser.crowd;
        /// none without a poser), and who they are of each crowd (by park group id): near-crowd.js draws
        /// no figure for them (ParkLifeInfo.hiding on parkPoses, where the bodies are drawn).
        public var crowdBodies: [NearPose] = []
        public var crowdHidden: [Int: Set<Int>] = [:]
        public var parkRead: Int = 0
        public var parkProps: [Double] = []
        /// What the park's people in bodies hold and wear (DriveCore.parkBodyProps), as ParkLifeInfo.prop rows:
        /// placed on their posed bodies (ParkBodyProps.rows), and as their figures would hold them (for an app
        /// that draws no bodies). Neither is in parkProps.
        public var parkBodyProps: [Double] = []
        public var parkBodyFigures: [Double] = []
        /// Marina Green's kites as the last tick left them (DriveCore.kitePoses), read with the park.
        public var kites: [Double] = []
        /// The Marina trail's bikes as the last tick left them (DriveCore.trailBikes), read with the park.
        public var trailBikes: [TrailBike] = []
        /// The trail's kite fliers' kites and lines as the last tick left them (DriveCore.trailKitePoses), read with the park.
        public var trailKites: [Double] = []
        /// The Powell–Hyde cable cars (none on a drive without the line).
        public var cableCars: [CableCarPose] = []
        /// The cable car tables' decks and crews after the last tick (empty without the line).
        public var cableCrew = CableCarCrew()
        /// The dashboard's street map for the cab as the last tick left it (DriveCore.mapView); nil without the map.
        public var map: StreetMapView? = nil
        /// A sheet of the map the display has not had yet (DriveCore.mapSheet), once; nil else.
        public var mapSheet: StreetMapSheet? = nil
        /// The cab's own sound for this frame (DriveCore.carVoice: the game's car-sound.mjs, after Bay
        /// FM's host); nil from a core without it and before the first frame.
        public var carVoice: CarVoice? = nil
        /// The NOS's own sound for this frame (DriveCore.nosVoice: the game's nos-sound.mjs, after the
        /// car's); nil from a core without it and before the first frame.
        public var nosVoice: NosVoice? = nil
        /// The Fisherman's Wharf loop's streetcars (none on a drive without them).
        public var wharfCars: [WharfStreetcarPose] = []
        /// The getaway's street things after the tick: the hunters' paint, their light bars, strips, bills, sparks and smoke
        /// (none without a getaway).
        public var getaway = GetawayThings()
        /// The loops' sounds of this frame (DriveCore.loopCues: the game's loop-sounds, the flow chain's cues and a
        /// controller's pulse at a bank, after the NOS's sound); empty from a core without the flow.
        public var loopCues = LoopCues()
    }

    /// How `advance` is paced: by a display's frames (the fixed-step clock runs none, one or more
    /// ticks and draws between the last two), or one tick a call on the game's own thread (the pose
    /// is the tick's own; `away`: the display had stopped asking for longer than `awayAfter`).
    public enum Pace: Equatable {
        case display
        case tick(away: Bool)
    }

    public struct Output {
        public var rig: RigOutput
        public var pose: DrivePose
        public var frame: DriveFrame
        /// Ticks run this frame (0 while paused or finished).
        public var ticks: Int
        public var events: [DriveEvent]
        public var vignette: Double
        /// Black fade over the view, 0...1 (recoveries and restarts).
        public var fade: Double
        public var phase: DrivePhase
        /// The phase changed this frame (show or hide the pause card).
        public var phaseChanged: Bool
        /// The drive was reset this frame (stand knocked props back up).
        public var restarted: Bool
        /// What Bay FM's host asked of the audio this frame (core/bay-fm.mjs; nil: nothing new).
        public var radio: BayFm.Frame?
        /// A fresh dashboard, at 10 Hz.
        public var hud: DriveHUD?
        /// The race's other cars between their last two ticks, in the order of core.race.rivals (none in a free drive).
        public var rivals: [DrivePose]
        /// The race's own pause: held, or counting 3, 2, 1 before it runs again.
        public var hold: RaceHold
        /// Lines for VoiceOver, to announce now: the count and Go, the 3, 2, 1 after a pause, the turn
        /// line when it first shows and when it calls for the brakes, the way back to the course,
        /// the NOS hint, and the result at the line.
        public var spoken: [String]
        /// The street's traffic in sight of the cab, between its last two ticks: each car's place in
        /// DriveCore.traffic().cars, its tier and its chassis (none from a core that runs no traffic).
        public var traffic: [TrafficCar] = []
        /// The people in sight of the cab, between their last two ticks, the nearest first: each
        /// one's place in DriveCore.figures().looks, the figure's tier, the clip they play and
        /// where they stand (none on empty pavements, or without figures).
        public var people: [PersonInSight] = []
        /// The promenade's dogs and pigeons between their last two ticks (AnimalFrames picks the
        /// shape each shows); none without the people's figures, and none before the first tick.
        public var animals: [AnimalInSight] = []
        /// The bay's boats and the catamaran at the Ferry Building's float between their last two poses.
        public var boats: [BoatInSight] = []
        /// The game's electric air taxis in sight, between their last two poses.
        public var airTaxis: [AirTaxiInSight] = []
        /// Which model of each piece of the public art beside the course shows after the last tick,
        /// in the scene's `publicArt.items` order (none in a slice without the art).
        public var publicArt: [ArtLevel] = []
        /// In a taxi shift: the fare's stop and the chevrons to it after the last tick (FareMarkPose
        /// poses them as the game's markers.js does); nil with no stop to make for.
        public var fareMark: FareMark? = nil
        /// The rivals' lamps after the last tick, in the order of `rivals` (none in a free drive):
        /// RivalLamp.glow lights a lens of a car the game draws as a cab.
        public var rivalLamps: [RivalLamp] = []
        /// The F line's streetcars between their last two ticks, in the order of
        /// DriveCore.streetcars().cars (none on a drive without the line).
        public var streetcars: [StreetcarPose] = []
        /// The F line's riders inside the cars and in their doorways after the last tick, each in
        /// its car's frame (StreetcarRider.drawn picks those the cabin draws); none on empty pavements.
        public var streetcarRiders: [StreetcarRider] = []
        /// The ghost car of the player's best run as this frame draws it; nil while none shows.
        public var ghost: GhostPose? = nil
        /// The opening race's fans as the last tick posed them, the nearest first (none while they
        /// do not cheer): FanFigure draws each with its look in the fans record. `fansRead` moves
        /// on each time they are read again (a tick ran, or a new drive began).
        public var fans: [FanInSight] = []
        public var fansRead: Int = 0
        /// The fans drawn in the game's skinned crowd bodies (NearPoser.fan), by NearPeople with the near bodies.
        public var fanBodies: [NearPose] = []
        /// The people nearest the cab as the game's skinned bodies, posed (none without a poser).
        public var near: [NearPose] = []
        /// The fare's rider getting into or out of the cab, between its last two ticks (nil while no
        /// one is, and without the boarding's record).
        public var boarding: BoardingPose? = nil
        /// The tyres' marks the game's view changed since the last frame, readings in order for
        /// TyreMarks.apply (none from a core that lays none).
        public var marks: [[Double]] = []
        /// The soil as the game's view drew it after the newest tick that moved it (Step.soil).
        public var soil: [Double]? = nil
        /// The race's own effects since the last frame, a reading a tick (Step.raceFx).
        public var raceFx: [RaceFx] = []
        /// The park's live groups and their parts as the last tick posed them (Step.parkLife), and their props.
        public var parkLife: ParkLifeInfo? = nil
        public var parkPoses: [Double] = []
        /// The places' crowds' people in bodies and who they are (Step.crowdBodies, Step.crowdHidden).
        public var crowdBodies: [NearPose] = []
        public var crowdHidden: [Int: Set<Int>] = [:]
        public var parkRead: Int = 0
        public var parkProps: [Double] = []
        /// What the park's people in bodies hold and wear, on the bodies and as the figures would (Step.parkBodyProps, Step.parkBodyFigures).
        public var parkBodyProps: [Double] = []
        public var parkBodyFigures: [Double] = []
        /// Marina Green's kites (Step.kites).
        public var kites: [Double] = []
        /// The Marina trail's bikes (Step.trailBikes).
        public var trailBikes: [TrailBike] = []
        /// The trail's kites (Step.trailKites).
        public var trailKites: [Double] = []
        /// The Powell–Hyde cable cars between their last two ticks, in the order of
        /// DriveCore.cableCars().cars (none on a drive without the line).
        public var cableCars: [CableCarPose] = []
        /// The cable car tables' decks and the crews pushing and standing by after the last tick
        /// (CableCarPeople places them; empty without the line).
        public var cableCrew = CableCarCrew()
        /// The dashboard's street map (Step.map) and a sheet of it not shown before (Step.mapSheet).
        public var map: StreetMapView? = nil
        public var mapSheet: StreetMapSheet? = nil
        /// The cab's own sound for this frame (Step.carVoice).
        public var carVoice: CarVoice? = nil
        /// The NOS's own sound for this frame (Step.nosVoice).
        public var nosVoice: NosVoice? = nil
        /// The Fisherman's Wharf loop's streetcars between their last two ticks, in the order of
        /// DriveCore.wharfStreetcars().cars (none on a drive without them).
        public var wharfCars: [WharfStreetcarPose] = []
        /// The getaway's street things between their last two ticks (Step.getaway).
        public var getaway = GetawayThings()
        /// The loops' sounds of this frame (Step.loopCues): each cue and pulse once.
        public var loopCues = LoopCues()
    }

    /// Events the dashboard shows at once, not at its next tenth of a second.
    private static let prompt: Set<String> = ["count", "go", "finish", "count-restart", "hint"]
    /// What the getaway puts on the screen or takes off it (shown at once, not at the dashboard's next tenth of a second).
    private static let screen: Set<String> = ["race-end", "mission-card", "mission-clear", "mission-flash", "mission-over", "run-card"]

    /// A gap this long between drawn frames means the app was away (the web game's hidden tab): a race
    /// after Go counts in again. Not in the unattended drive, whose frames may be slow.
    public static let awayAfter: Double = 1

    public let core: DriveCore
    public let slice: SliceData
    /// The rig, the vignette and the fade of the frames `update` draws.
    public private(set) var presenter: DrivePresenter
    public private(set) var phase: DrivePhase = .driving
    public private(set) var time: Double = 0
    /// Finished drives start again by themselves, and a race is driven by the game's race test driver
    /// (the unattended simulator run).
    public var autodrive = false
    public var recentered: Bool {
        get { presenter.recentered }
        set { presenter.recentered = newValue }
    }
    /// What `restart` begins. A race the slice cannot run falls back to the free drive.
    public private(set) var plan: DrivePlan
    /// How the race ended, from the line until the next start.
    public private(set) var result: RaceResult?
    /// A stake race's result card in the game's words (DriveCore.raceCard), from the line until the next start.
    public private(set) var card: RaceCard?
    /// Stake races left after Go (as a start or reset left them, or found on this launch: the game's
    /// forfeit record), and what they cost, all through this drive.
    public private(set) var forfeit: (lost: Int, cents: Double)?
    /// What the device keeps between races and shifts (the web game's localStorage: the NOS hint's
    /// record, the taxi wallet and the trips booked). The "store" events update it; the app saves it
    /// and hands it back at the next launch.
    public private(set) var kept: [String: String]
    /// The race's own pause this frame.
    public private(set) var hold: RaceHold = .running
    /// How the shift ended, from its end until the next start: the wallet's words, and this
    /// shift's own rides and money.
    public private(set) var shiftSummary: FareHUD.Summary?
    /// Whose ghost a race begun from now on races (the web game's choice: "best", the player's best
    /// run on this device; "off", none); nil keeps the choice the device kept. The first race starts
    /// with the loop: its choice is the init's `ghost`.
    public var ghostChoice: String?
    /// The ghost car between the last two ticks, as this frame draws it; nil while none shows.
    public private(set) var ghost: GhostPose?
    private var ghostBefore: GhostPose?
    private var ghostNow: GhostPose?

    private let controls = DriveControls()
    private var clock = FixedStepClock()
    private var pose: DrivePose
    private var hudClock: Double = 0
    /// Bay FM's caption while a line is on air.
    private var radioCaption: BayFm.Caption?
    private var finishedAt: Double?
    /// Seconds driven (not paused): the race's labels run on it.
    private var driven: Double = 0
    private var rivals: [DrivePose] = []
    private var rivalLamps: [RivalLamp] = []
    /// The core runs the street's traffic: the cars in sight at the last tick and the one before
    /// it, and between them as this frame draws them.
    private let hasTraffic: Bool
    private var trafficBefore: [TrafficCar] = []
    private var trafficNow: [TrafficCar] = []
    private var traffic: [TrafficCar] = []
    /// The pavements have people with figures: those in sight at the last tick and the one before
    /// it, and between them as this frame draws them.
    private let hasPeople: Bool
    private var peopleBefore: [PersonInSight] = []
    private var peopleNow: [PersonInSight] = []
    private var people: [PersonInSight] = []
    /// Poses the people nearest the cab as the game's skinned bodies (the scene's near clips and the
    /// riders' skins): set before the first tick, on the thread the loop runs on. Without it the
    /// near bodies are not posed (the app gives the core no near record then: everyone is a figure).
    public var nearPoser: NearPoser? {
        didSet { seeNear() }
    }
    /// The near bodies at the last tick and the one before it, and between them.
    private var nearBefore: [NearPose] = []
    private var nearNow: [NearPose] = []
    private var near: [NearPose] = []
    /// The fare's rider getting in or out at the last tick and the one before it, and between them.
    private var boardingBefore: BoardingPose?
    private var boardingNow: BoardingPose?
    private var boarding: BoardingPose?
    /// The core poses a rider getting in and out: a shift, with the boarding's record.
    private var posesBoarding: Bool { core.boardingBodies > 0 && core.shift != nil }
    /// The tyres' marks, read when the frame's `marks` moves (nil: a core that lays none).
    private let marksInfo: TyreMarks.Info?
    private var marksSeen = -1.0
    /// The soil the tyres lift, read when the frame's `soil` moves (nil: a core that lays no marks).
    private let soilInfo: TyreSoil.Info?
    private var soilSeen = -1.0
    /// The promenade's animals at the last tick and the one before it, and between them (drawn with the people).
    private var animalsBefore: [AnimalInSight] = []
    private var animalsNow: [AnimalInSight] = []
    private var animals: [AnimalInSight] = []
    /// The bay's boats at the last call and the one before it, and between them.
    private var boatsBefore: [BoatInSight] = []
    private var boatsNow: [BoatInSight] = []
    private var boats: [BoatInSight] = []
    /// The air taxis at the last call and the one before it, and between them.
    private var airTaxisBefore: [AirTaxiInSight] = []
    private var airTaxisNow: [AirTaxiInSight] = []
    private var airTaxis: [AirTaxiInSight] = []
    /// The public art's levels after the last call.
    private var publicArt: [ArtLevel] = []
    /// The drive has the F line's streetcars: as the last tick and the one before it left them, and between them as this frame draws them.
    private let hasStreetcars: Bool
    private var streetcarsBefore: [StreetcarPose] = []
    private var streetcarsNow: [StreetcarPose] = []
    private var streetcars: [StreetcarPose] = []
    private var streetcarRiders: [StreetcarRider] = []
    /// The drive has the Powell–Hyde cable cars (how many decks lead the crew list): as the last
    /// tick and the one before it left them, between them as this frame draws them, and the decks
    /// and crews after the last tick.
    private let cableTables: Int?
    private var cableCarsBefore: [CableCarPose] = []
    private var cableCarsNow: [CableCarPose] = []
    private var cableCars: [CableCarPose] = []
    private var cableCrew = CableCarCrew()
    /// The drive has the Fisherman's Wharf loop's streetcars: as the last tick and the one before it
    /// left them, and between them as this frame draws them.
    private let hasWharfCars: Bool
    private var wharfCarsBefore: [WharfStreetcarPose] = []
    private var wharfCarsNow: [WharfStreetcarPose] = []
    private var wharfCars: [WharfStreetcarPose] = []
    /// The dashboard's street map (DriveCore.streetMap was given its record).
    private var map: StreetMapView?
    /// The drive has the opening race's fans (the core was given their record): as the last tick posed them.
    private let hasFans: Bool
    private var fans: [FanInSight] = []
    private var fanBodies: [NearPose] = []
    /// The park's live groups as last read (DriveCore.parkLife), the version read, their poses and the readings.
    private var parkLife: ParkLifeInfo? = nil
    private var parkVersion = Int.min
    private var parkPoses: [Double] = []
    private var crowdBodies: [NearPose] = []
    private var crowdHidden: [Int: Set<Int>] = [:]
    private var parkRead = 0
    private var parkProps: [Double] = []
    private var parkBodyProps: [Double] = []
    private var parkBodyFigures: [Double] = []
    private var kites: [Double] = []
    private var trailBikes: [TrailBike] = []
    private var trailKites: [Double] = []
    private var fansRead = 0
    private var count: (label: String, go: Bool, until: Double)?
    /// The control last used, for the NOS hint's wording; nil until one is used (then by the control mode).
    private var usedDevice: HintDevice?
    private var device: HintDevice = .touch
    private var note: (text: String, until: Double)?
    private var caption: (text: String, until: Double)?
    private var banner: String?
    /// The paid finish's note and when it goes, on the loop's own clock (the game's is a timer on
    /// the page's clock, which runs on while the game is paused).
    private var finishNote: (note: FinishNote, until: Double)?
    /// The place on the screen (a 'finish-show' event) and when it came, on the clock of seconds driven
    /// (the game's runs in its loops' frames, which stop while it is paused).
    private var finishShow: (show: FinishShow, from: Double)?
    /// Shows so far (index.js `shown`).
    private var finishShown = 0
    /// The drive went on from the opening run's end without it (the fans by the line cheer on after
    /// it, race/index.js drawFans).
    private var leftRace = false
    /// What VoiceOver was last told: when the turn line last showed (on the clock of seconds driven)
    /// and whether its brake call was said, the way back showing, and the NOS hint's line.
    private var turnSeen: Double?
    private var turnMetres = 0.0
    private var saidBrake = false
    private var saidBack = false
    private var saidHint: String?
    private var saidWait = false
    /// A shift: the wallet when it began, a ride set down and not yet paid (its rider still getting
    /// out), and the fare's line VoiceOver last heard.
    private var shiftFrom = (cents: 0, rides: 0)
    private var awaitingPay = false
    private var saidFare: String?
    /// The fare run's pieces VoiceOver has heard (each is said when it first shows).
    private var saidRun: (caption: FareRunText.Caption?, tip: FareRunText.Tip?, rating: FareRunText.Rating?) = (nil, nil, nil)
    private var saidNote: FareRunText.Note?
    /// The last bump's flying number and when it lands (bumps/index.js `bump-fly`, 1.1 s).
    private var bumpFly: (answer: BumpAnswer, until: Double)?
    /// The time now, ms since 1970, as a shift starts: the game's fare run stamps its record with it
    /// (the device's clock; a test may set its own).
    public var wallClock: () -> Double = { Date().timeIntervalSince1970 * 1000 }
    /// The fare's mark after the last tick.
    private var fareMark: FareMark?
    /// The core has the game's playground (its things to do along the drive).
    private let hasPlayground: Bool
    /// The core has the game's garage and shop; its screen and the taxi's loadout as last read, at
    /// the frame's garageVersion they were read at (read again only when it moves), and the toast
    /// VoiceOver last heard.
    private let hasGarage: Bool
    private var garageSeen = -1
    /// The core has the game's free-roam flow; its card as last read, at the frame's flowVersion it was read at.
    private let hasFlow: Bool
    private var flowSeen = -1
    private var flowNow: FlowCard?
    /// The core has the game's career and its notes; the chip and the note as last read, at the frame's careerVersion and
    /// noteVersion they were read at, and the note VoiceOver last heard.
    private let hasCareer: Bool
    private var careerSeen = -1
    private var careerNow: CareerChip?
    private let hasNotes: Bool
    private var noteSeen = -1
    private var noteNow: HudNote?
    private var saidHudNote = -1
    /// The core has the game's riders' requests; the card as last read, at the frame's requestVersion it was read at, and
    /// what VoiceOver last heard of it (the request and its state).
    private let hasRequests: Bool
    private var requestSeen = -1
    private var requestNow: RequestCard?
    private var saidRequest: String?
    /// The core has the game's big tipper; its card as last read, at the frame's bigtipVersion it was read at, and the step
    /// VoiceOver last heard; the left column's one thing at the last frame read.
    private let hasBigTip: Bool
    private var bigTipSeen = -1
    private var bigTipNow: BigTipCard?
    private var saidBigTip: String?
    /// The core has the game's gigs; their line as last read, at the frame's gigsVersion it was read at, and what VoiceOver last
    /// heard of it.
    private let hasGigs: Bool
    private var gigsSeen = -1
    private var gigsNow: GigsLine?
    private var saidGigs: String?
    private var frontSeen = -1
    /// The core's events taken between two frames (the flow's record written as the drive left sight), heard with
    /// the next frame's.
    private var eventsBetween: [DriveEvent] = []
    /// A change of place's cover stood in the last hud (playground/hop.js): the hud is read each frame while it does, so its fade is on time.
    private var hopShown = false
    private var garageScreen: GarageText?
    private var garageLoadout: GarageLoadout?
    private var saidGarage: String?
    /// What VoiceOver last heard of the playground: the offer and the card (by their thing), the count, the passing line.
    private var saidPlayground: (offer: String?, card: String?, count: String?, toast: String?) = (nil, nil, nil, nil)
    /// The controller's A, B and X as main.js hands them to the playground, and whether its buttons are the playground's this frame.
    private var playgroundPad = PlaygroundPad()
    /// The getaway after the opening run (core/getaway.mjs): on from its card to its clear, what the app draws of it (read again
    /// after each tick while it is on), its word on the screen on the clock of seconds driven, and its street things.
    private var getawayOn = false
    private var getawayView: GetawayView?
    private var missionFlash: (flash: MissionFlash, from: Double)?
    private var missionFlashes = 0
    private var getawayThings = GetawayThings()
    /// The list after the opening race and the loop's card while they are up; the controller's new presses for them (main.js
    /// menuPad, ahead of the playground's), the card's focus and quiet (menu-clean), and the buttons a press there latched.
    private var raceEndList: RaceEndList?
    private var runCardNow: RunCard?
    private var screenPad = ScreenPad()
    private var cardPad = ChoiceCardPad()
    private var screenLatched = false
    /// A race the list or the card asked for, begun at the next frame's commands (the game's goRace and startOpening).
    private var raceAsked: DrivePlan?
    /// The seed of a race the list or the card starts (the app's own way: a new one each race; a test may set its own).
    public var raceSeed: () -> Int = { Int.random(in: 1...9_999) }

    /// A dashboard line as it is spoken: the game's " · " between its parts becomes a pause.
    public static func speech(_ line: String) -> String { line.replacingOccurrences(of: " · ", with: ", ") }

    /// The list after a race as VoiceOver hears it when it comes up (race-end/view.js: its head "What next?", the lit row).
    public static func speech(list: RaceEndList) -> String {
        guard let lit = list.rows.first(where: { $0.id == list.lit }) else { return "What next?" }
        return "What next? " + [lit.label, lit.note].filter { !$0.isEmpty }.joined(separator: ", ")
    }

    /// The race the list or the card asks for: the opening race again, or a course of the list, with the field of the race just
    /// run (else the app's three) and a new seed.
    private func racePlan(_ go: RaceEndGo) -> DrivePlan {
        var field = 3
        if case let .race(rivals, _) = plan { field = rivals }
        if case let .course(_, rivals, _) = plan { field = rivals }
        switch go {
        case .again: return .race(rivals: field, seed: raceSeed())
        case let .race(id): return .course(id: id, rivals: field, seed: raceSeed())
        }
    }

    /// The turn line as it is spoken. A brake call reads "Brake · 120 m" on the dashboard, where its
    /// arrow leans to the turn's side; VoiceOver hears the side in the game's own word for it.
    public static func speech(turn: RaceText.Turn) -> String {
        guard turn.brake, turn.text.hasPrefix("Brake · ") else { return speech(turn.text) }
        let side = turn.angle < 0 ? "Left" : "Right"
        let rest = String(turn.text.dropFirst("Brake · ".count))
        return speech("Brake · \(side) · \(rest)")
    }

    /// The distance a dashboard line names, in metres: the game words it in feet, then miles
    /// (waterfront/units.mjs distanceText: "450 ft", "0.1 mi", "1,250 ft"), and in metres before the
    /// Dec 24 game ("160 m"); 0 for a line with none.
    public static func metres(inLine line: String) -> Double {
        let words = line.split(separator: " ")
        for (i, word) in words.enumerated() where i > 0 {
            let factor: Double
            switch word {
            case "ft": factor = 0.3048
            case "mi": factor = 1609.344
            case "m": factor = 1
            default: continue
            }
            if let value = Double(words[i - 1].replacingOccurrences(of: ",", with: "")) { return value * factor }
        }
        return 0
    }

    /// The wait at a red light as it is spoken: the dashboard's "Green in 12 s" with its unit said whole.
    public static func speech(wait seconds: Int) -> String { "Green in \(seconds) second\(seconds == 1 ? "" : "s")" }

    /// `ghost`: whose ghost the first race races (ghostChoice; set it here, as the race starts at once).
    public init(core: DriveCore, slice: SliceData, eye: SIMD3<Double>, plan: DrivePlan = .cruise, kept: [String: String] = [:], ghost: String? = nil) {
        self.core = core
        self.slice = slice
        self.plan = plan
        self.kept = kept
        ghostChoice = ghost
        presenter = DrivePresenter(eye: eye)
        hasTraffic = (core.info.traffic ?? 0) > 0
        hasPeople = core.people > 0 && core.figures() != nil
        marksInfo = core.tyreMarksInfo()
        soilInfo = core.tyreSoilInfo()
        // (what the device remembers: the reset prompt's record, as the game's page reads it at its start)
        core.keep(kept)
        hasStreetcars = (core.info.streetcars ?? 0) > 0
        cableTables = core.cableCars()?.tables.count
        hasWharfCars = (core.info.wharfStreetcars ?? 0) > 0
        hasFans = core.fans > 0
        hasPlayground = core.playgroundInfo() != nil
        hasGarage = core.garageInfo() != nil
        hasFlow = core.flowCard() != nil
        hasCareer = core.careerChip() != nil
        hasNotes = core.hudNote() != nil
        hasRequests = core.requestCard() != nil
        hasBigTip = core.bigTipCard() != nil
        hasGigs = core.gigsLine() != nil
        garageLoadout = hasGarage ? core.garageLoadout() : nil
        pose = core.pose(alpha: 1, dt: 1.0 / 90)
        seeTraffic()
        if plan.isRace || plan.isShift {
            begin()
            pose = core.pose(alpha: 1, dt: 1.0 / 90)
        }
    }

    /// Put the car at the plan's start: the race's grid with its count about to begin, or the free drive's start.
    private func begin() {
        // (whichever way it starts, the traffic is where the new drive has it, with no tick before it)
        defer { seeTraffic() }
        let since = core.takeEvents()
        if cableTables != nil { _ = core.cableCarSounds() }
        result = nil
        card = nil
        count = nil
        note = nil
        caption = nil
        banner = nil
        finishNote = nil
        finishShow = nil
        leftRace = false
        getawayOn = false
        getawayView = nil
        missionFlash = nil
        getawayThings = GetawayThings()
        raceEndList = nil
        runCardNow = nil
        cardPad.reset()
        raceAsked = nil
        rivals = []
        rivalLamps = []
        ghost = nil
        ghostBefore = nil
        ghostNow = nil
        hold = .running
        turnSeen = nil
        turnMetres = 0
        saidBrake = false
        saidBack = false
        saidHint = nil
        saidWait = false
        shiftSummary = nil
        awaitingPay = false
        saidFare = nil
        saidRun = (nil, nil, nil)
        saidNote = nil
        bumpFly = nil
        saidPlayground = (nil, nil, nil, nil)
        // (what was written since the last frame stands even so: a stake race found left on an
        // earlier launch is booked as lost in the device's record, and the notice says so; one this
        // start leaves comes with the start's own events)
        for event in since { keepWrites(event) }
        if plan == .shift {
            do {
                try core.startShift(kept: kept, wall: wallClock())
                shiftFrom = (core.frame.shiftCents, core.frame.shiftRides)
                return
            } catch {
                plan = .cruise
            }
        }
        var race: (field: Int, seed: Int, course: String?)?
        if case let .race(field, seed) = plan { race = (field, seed, nil) }
        if case let .course(id, field, seed) = plan { race = (field, seed, id) }
        if let race {
            do {
                try core.startRace(rivals: race.field, seed: race.seed, kept: kept, ghost: ghostChoice, course: race.course)
                rivals = core.rivalPoses(alpha: 1)
                rivalLamps = core.rivalLamps()
                ghostNow = core.frame.ghost
                ghostBefore = ghostNow
                ghost = ghostNow
                return
            } catch {
                plan = .cruise
            }
        }
        core.reset()
    }

    /// A write to the device's record ("store": a key the game takes away, localStorage.removeItem,
    /// comes with no text), or stake races left after Go ("forfeit"). Returns the line to speak, if any.
    @discardableResult
    private func keepWrites(_ event: DriveEvent) -> String? {
        if event.type == "store", let key = event.key { kept[key] = event.text }
        guard event.type == "forfeit" else { return nil }
        let lost = event.lost ?? 1, cents = event.cents ?? 0
        forfeit = ((forfeit?.lost ?? 0) + lost, (forfeit?.cents ?? 0) + cents)
        // (race/index.js notice: "You left a race. You lose $1,000." for 8 s)
        guard let text = event.note else { return nil }
        note = (text, driven + (event.seconds ?? 8))
        return text
    }

    /// The near bodies as they stand now, with no tick before them to draw from.
    private func seeNear() {
        nearNow = nearPoser?.pose(core.nearPoses()) ?? []
        nearBefore = nearNow
        near = nearNow
    }

    /// The fare's rider coming to the cab, as the near bodies drew them this tick, handed over for
    /// getting in to start from (the game's promenade/view.js records the walker each frame it draws
    /// them, `passengerHandoff.walker(w.id, humans.rootOf(rigId), dt)`).
    private func handWalker() {
        guard let poser = nearPoser, let id = core.boardingWalker(), let pose = nearNow.first(where: { $0.id == id }),
              let values = poser.walker(pose) else { return }
        core.boardingWalker(id: id, body: pose.body, pose: values)
    }

    /// The rider getting in or out as they are now, with no tick before them to draw from.
    private func seeBoarding() {
        boardingNow = posesBoarding ? core.boardingPose() : nil
        boardingBefore = boardingNow
        boarding = boardingNow
    }

    /// The traffic as it stands now, with no tick before it to draw from.
    private func seeTraffic() {
        trafficNow = hasTraffic ? core.trafficPoses() : []
        trafficBefore = trafficNow
        traffic = trafficNow
        // (and the people on the pavements)
        peopleNow = hasPeople ? core.peoplePoses() : []
        peopleBefore = peopleNow
        people = peopleNow
        seeNear()
        // (and the fare's rider getting in or out)
        seeBoarding()
        // (and their animals)
        animalsNow = hasPeople ? core.animalPoses() : []
        animalsBefore = animalsNow
        animals = animalsNow
        // (and the bay's boats)
        boatsNow = core.boatPoses()
        boatsBefore = boatsNow
        boats = boatsNow
        // (and the air taxis)
        airTaxisNow = core.airTaxiPoses()
        airTaxisBefore = airTaxisNow
        airTaxis = airTaxisNow
        // (and which model of each piece of the public art shows)
        publicArt = core.publicArtLevels()
        // (and the streetcars)
        streetcarsNow = hasStreetcars ? core.streetcarPoses() : []
        streetcarsBefore = streetcarsNow
        streetcars = streetcarsNow
        streetcarRiders = hasStreetcars ? core.streetcarRiders() : []
        // (and the cable cars, their tables' decks and crews)
        if let tables = cableTables {
            cableCarsNow = core.cableCarPoses()
            cableCarsBefore = cableCarsNow
            cableCars = cableCarsNow
            cableCrew = core.cableCarCrew(tables: tables)
        }
        // (and the Wharf loop's streetcars)
        wharfCarsNow = hasWharfCars ? core.wharfStreetcarPoses() : []
        wharfCarsBefore = wharfCarsNow
        wharfCars = wharfCarsNow
        // (and the fans, who cheer from the race's count)
        readFans()
        // (and the park's groups)
        readPark()
    }

    /// The fans as the core posed them after the last tick.
    private func readFans() {
        fans = hasFans && (core.race != nil || leftRace) ? core.fanPoses() : []
        // (fans-view.js: `if (isNear) f.wy += near.draw(f, joints);` for those near.choose gave a skinned body)
        if let poser = nearPoser, !fans.isEmpty {
            let byFan = Dictionary(fans.map { ($0.fan, $0) }, uniquingKeysWith: { a, _ in a })
            fanBodies = core.fanBodies().compactMap { skinned in byFan[skinned.fan].flatMap { poser.fan($0, skinned: skinned) } }
        } else {
            fanBodies = []
        }
        fansRead += 1
    }

    /// The park's groups as the last tick left them (the game's park life is drawn at the frame's
    /// own state, once a frame after its ticks: drawn here as the last tick posed it). The groups
    /// themselves are read again only when the core says they changed.
    private func readPark() {
        let version = core.parkLifeVersion()
        if version != parkVersion {
            parkVersion = version
            parkLife = version >= 0 ? core.parkLife() : nil
        }
        parkPoses = (parkLife?.groups.isEmpty ?? true) ? [] : core.parkLifePoses()
        // (near-crowd.js draw: each place's nearest in the game's skinned bodies, `near.draw(e, j)`, and no figure for them;
        // index.js the same for the park's, with what they hold placed on the bodies: attachProp's `rec.near`)
        if let poser = nearPoser, !parkPoses.isEmpty {
            var hidden: [Int: Set<Int>] = [:]
            var posed: [Int: PosedBody] = [:]
            crowdBodies = core.crowdBodies().compactMap { person in
                guard let body = poser.crowdPosed(person) else { return nil }
                hidden[person.group, default: []].insert(person.member)
                if person.park { posed[person.id] = body }
                return body.pose
            }
            crowdHidden = hidden
            let held = core.parkBodyProps()
            parkBodyProps = held.isEmpty ? [] : ParkBodyProps.rows(held, on: posed, cone: parkLife?.props?.firstIndex(of: "cone"))
            parkBodyFigures = held.isEmpty ? [] : ParkBodyProps.figures(held)
        } else {
            crowdBodies = []
            crowdHidden = [:]
            parkBodyProps = []
            parkBodyFigures = []
        }
        parkProps = (parkLife?.groups.isEmpty ?? true) ? [] : core.parkPropPoses()
        kites = core.kitePoses()
        trailBikes = core.trailBikes()
        trailKites = core.trailKitePoses()
        parkRead += 1
    }

    /// The core left the opening run at its end (drive-core.mjs leaveRace, sticky/index.js
    /// leaveRace): the drive goes on without it. The race's cars, lamps and effects go with the race
    /// (race.stop drops the field as the game's does).
    private func adoptLeave() {
        core.leaveRace()
        leftRace = true
        banner = nil
        rivals = []
        rivalLamps = []
        awaitingPay = false
    }

    /// The core booked the ride to Fort Point with the finish's note (drive-core.mjs startParkRide,
    /// with the loop fare asked for): the drive is that ride's from here, a shift of the core's own
    /// whose wallet already holds the race's $1,000, so the shift's end card counts from now.
    private func adoptPark(_ frame: DriveFrame) {
        // (a row whose ride could not be booked leaves no shift: nothing to adopt)
        guard core.adoptParkRide() != nil else { return }
        shiftFrom = (frame.shiftCents, frame.shiftRides)
        awaitingPay = false
    }

    /// The race's key map drives the car (from the count to the end of the banner at the line).
    private func raceKeys(_ frame: DriveFrame) -> Bool {
        guard core.race != nil else { return false }
        return frame.racePhase == .countdown || frame.racePhase == .racing || frame.racePhase == .banner
    }

    public var calibration: RigCalibration {
        get { presenter.calibration }
        set { presenter.calibration = newValue }
    }

    /// One drawn frame: the game's ticks for it, then the rig, the vignette and the fade.
    public func update(dt rawDt: Double, inputs: Inputs, commands: [DriveCommand] = []) -> Output {
        let step = advance(dt: rawDt, inputs: inputs, commands: commands)
        return presenter.present(step, dt: min(max(rawDt, 0), 0.1), inputs: inputs, recenter: commands.contains(.recenter))
    }

    /// The drive as it stands, with no tick run: what the display draws before the game's first tick.
    public func standing() -> Step {
        Step(pose: pose, frame: core.frame, ticks: 0, events: [], phase: phase, phaseChanged: false, restarted: false,
             radio: nil, hud: makeHUD(core.frame), rivals: rivals, hold: hold, spoken: [], askedRecover: false, traffic: traffic, people: people, animals: animals, boats: boats, airTaxis: airTaxis, publicArt: publicArt,
             fareMark: core.shift != nil ? core.fareMarks() : nil, rivalLamps: rivalLamps, streetcars: streetcars, streetcarRiders: streetcarRiders, ghost: ghost,
             fans: fans, fansRead: fansRead, fanBodies: fanBodies, near: near, boarding: boarding, parkLife: parkLife, parkPoses: parkPoses, crowdBodies: crowdBodies, crowdHidden: crowdHidden, parkRead: parkRead, parkProps: parkProps, parkBodyProps: parkBodyProps, parkBodyFigures: parkBodyFigures, kites: kites, trailBikes: trailBikes, trailKites: trailKites,
             cableCars: cableCars, cableCrew: cableCrew, map: map, wharfCars: wharfCars, getaway: getawayThings)
    }

    /// The half of a frame that runs the game's code. Paced by a display, `rawDt` is the frame's
    /// seconds; paced a tick at a time, it is the tick's (core.info.dt).
    public func advance(dt rawDt: Double, inputs: Inputs, commands: [DriveCommand] = [], pace: Pace = .display) -> Step {
        let dt = min(max(rawDt, 0), 0.1)
        time += dt
        let before = phase
        var restarted = false
        var askedRecover = false
        var all = commands
        // (a race the list or the card asked for in the last frame: the game's goRace, startOpening)
        if let next = raceAsked {
            raceAsked = nil
            all.insert(.start(next), at: 0)
        }
        var fareAsked = false
        var playgroundAsked = false
        // The controller's new presses go first to what stands on the screen (main.js menuPad, before
        // the car and the fare read the pad): the playground's offer, run or result (index.js padCard).
        // A press it takes latches the buttons until all are let go: that press neither boosts, drifts
        // nor asks for a fare.
        var padInMenu = false
        // Ahead of them, the list after the opening race (`if (mode === 'driver' && raceEnd.up())`: the D-pad lights a row, A takes
        // it, B drives on, and X and Y, which go on to the road, close it too) and the loop's card that has the focus (every button
        // is the card's: menu-clean's cardPress, after its quiet).
        var screenAsked = false
        var screenHas = false
        let screenPress = screenPad.edges(inputs.mode == .controller ? inputs.pad : nil)
        if phase == .driving, inputs.mode == .controller, let p = inputs.pad {
            if raceEndList != nil {
                if screenPress.any {
                    core.raceEndPad(left: screenPress.left, right: screenPress.right, up: screenPress.up, down: screenPress.down,
                                    a: screenPress.a, b: screenPress.b || screenPress.x || screenPress.y)
                    screenAsked = true
                }
                // (`const its = cardTakes('race-end-choice', pressed); if (its || !(x || y)) { menuPadLatched = its; return its; }`)
                let its = p.a || p.b || p.dpadLeft || p.dpadRight || p.dpadUp || p.dpadDown
                if its || !(screenPress.x || screenPress.y) {
                    screenHas = true
                    padInMenu = its
                }
            } else if let card = runCardNow {
                if let at = cardPad.press(screenPress, count: card.buttons.count, now: time) {
                    core.runCardPress(card.buttons[at])
                    screenAsked = true
                }
                screenHas = true
                padInMenu = true
            }
        }
        // (the D-pad is the list's and the card's, every button the card's: the D-pad's up, and under the card Y, put nothing back;
        // under the list Y and X go on to the road, as the game's door and rider do)
        if screenHas, screenPress.up || (runCardNow != nil && screenPress.y) { all.removeAll { $0 == .recover } }
        // (`menuPadLatched`: a press the list or the card took holds the buttons until they are let go, after the card has gone too)
        if screenHas {
            screenLatched = padInMenu
        } else if screenLatched {
            let p = inputs.pad ?? PadState()
            screenLatched = p.a || p.b || p.x || p.y || p.menu
        }
        if hasPlayground {
            let pad = inputs.mode == .controller ? inputs.pad : nil
            core.playgroundPadX(phase == .driving && (pad?.x ?? false))
            let press = playgroundPad.edges(pad)
            var took = false
            if press.any, phase == .driving, !screenHas {
                let f = core.frame
                core.playgroundClock(wallClock())
                took = core.playgroundPad(a: press.a, b: press.b, x: press.x,
                                          driving: PlaygroundPad.drivesOn(speed: f.speed, lateral: f[.lateral], gas: pad?.rightTrigger ?? 0))
                if took { playgroundAsked = true }
            }
            if !screenHas { padInMenu = playgroundPad.settle(took: took, pad: pad) }
        }
        if screenLatched { padInMenu = true }
        if padInMenu { all.removeAll { $0 == .askFare } }
        var garageAsked = false
        var marks: [[Double]] = []
        var soil: [Double]? = nil
        var raceFx: [RaceFx] = []
        if autodrive, phase == .finished, let at = finishedAt, time - at > 1 { all.append(.restart) }
        for command in all {
            switch command {
            case .recenter:
                // (the display's own: DrivePresenter takes the head pose)
                break
            case .recover:
                guard phase == .driving else { break }
                askedRecover = true
                core.recover()
            case .restart, .start:
                if case let .start(next) = command { plan = next }
                begin()
                clock.reset()
                finishedAt = nil
                pose = core.pose(alpha: 1, dt: 1.0 / 90)
                phase = .driving
                restarted = true
                // (main.js restart: `trails.reset()`, the old drive's marks gone before its first tick)
                readMarks(core.frame, into: &marks)
                readSoil(core.frame, into: &soil)
            case .togglePause:
                if phase == .driving { phase = .paused } else if phase == .paused { phase = .driving; clock.reset() }
            case .resume:
                if phase == .paused { phase = .driving; clock.reset() }
            case .pause:
                // (out of sight: the game's flow writes its record at once, as on pagehide and a hidden tab)
                if phase == .driving { phase = .paused }
                if hasFlow { core.flowFlush(); eventsBetween += core.takeEvents() }
            case .horn:
                // (main.js: `if(horn&&!hornHeld)promenade?.horn(car);`, whatever the drive)
                guard phase == .driving else { break }
                core.horn()
            case .fare, .askFare:
                // (main.js toggleFare: the ride in hand is given up, else one is asked for, and nothing
                // while a rider gets out; requestRider, its E and the pad's button 2: asks, or with a
                // ride in hand past its first moment lets the rider out)
                guard phase == .driving, core.shift != nil else { break }
                if command == .fare { core.toggleFare() } else { core.requestFare(assisted: inputs.mode == .assisted) }
                fareAsked = true
            case .shiftAgain, .shiftDone:
                guard phase == .driving, core.shift != nil, core.frame.fareRun == .over else { break }
                if command == .shiftAgain { core.fareAgain() } else { core.fareDismiss() }
                fareAsked = true
            case let .playground(key):
                // (index.js's keydown: Y, X and K, whatever the card; a jump, a trial or a trap put the
                // cab on its own line, standing, as the game's act.place does: a 'recover' event)
                guard phase == .driving, hasPlayground else { break }
                core.playgroundClock(wallClock())
                core.playgroundKey(key)
                playgroundAsked = true
            case let .garageKey(key):
                // (garage-view.js onKey and pollPad: the game sees no keys and no pad while it is open)
                guard phase == .driving, hasGarage else { break }
                core.garageKey(key)
                garageAsked = true
            case let .garagePress(id):
                guard phase == .driving, hasGarage else { break }
                core.garagePress(id)
                garageAsked = true
            case let .openGarage(tab):
                // (the options menu's Garage and shop, progress/index.js: the menu goes and the garage
                // opens over the drive, which goes on under it; refused while a race is on)
                guard hasGarage, phase == .driving || phase == .paused else { break }
                if core.openGarage(tab: tab), phase == .paused { phase = .driving; clock.reset() }
                garageAsked = true
            case .closeGarage:
                guard hasGarage else { break }
                core.closeGarage()
                garageAsked = true
            case let .raceEndPick(id):
                // (race-end/view.js: a row clicked, or its "Drive" button)
                guard phase == .driving, raceEndList != nil else { break }
                core.raceEndPick(id)
                screenAsked = true
            case let .runCardPress(id):
                guard phase == .driving, runCardNow != nil else { break }
                core.runCardPress(id)
                screenAsked = true
            }
        }
        // (a best the playground keeps in these ticks is stamped with the device's clock, as the game's with Date.now())
        if hasPlayground, phase == .driving { core.playgroundClock(wallClock()) }

        // The control in use, for the NOS hint's wording.
        if !inputs.keys.isEmpty { usedDevice = .keys } else if inputs.pad?.isActive == true { usedDevice = .pad } else if inputs.touch != TouchState() { usedDevice = .touch }
        device = usedDevice ?? (inputs.mode == .controller && inputs.pad != nil ? .pad : .touch)

        var frame = core.frame
        // (a press the playground took drives nothing: main.js's padDrift, padBoost and padHorn are quiet while padInMenu)
        var driveInputs = inputs
        if padInMenu {
            driveInputs.pad?.a = false
            driveInputs.pad?.b = false
            driveInputs.pad?.rightStickClick = false
        }
        var events: [DriveEvent] = eventsBetween
        eventsBetween = []
        var spoken: [String] = []
        var ticks = 0
        // The race's own pause (the web game's race/pause.mjs, through the core), once per drawn frame
        // before the ticks: stopped after Go it counts 3, 2, 1 before the race runs again; stopped in
        // the start count, that count begins again.
        let heldBefore = hold
        if core.race != nil, phase != .finished {
            var away = rawDt > DriveLoop.awayAfter
            if case let .tick(gone) = pace { away = gone }
            hold = core.racePause(stop: phase == .paused || (away && !autodrive), dt: dt)
        } else {
            hold = .running
        }
        if case let .countIn(digit) = hold, hold != heldBefore { spoken.append(String(digit)) }
        if phase == .driving {
            if hold.holdsSim {
                // (no tick runs, and the fixed-step clock starts afresh for the first frame after it)
                clock.reset()
            } else {
                driven += dt
                // (on the game's own thread: this call is one tick, and the pose is the tick's)
                var steps = 1, alpha = 1.0
                if pace == .display { (steps, alpha) = clock.advance(by: dt) }
                for _ in 0..<steps {
                    frame = core.step(input(driveInputs, after: frame))
                    let fresh = core.takeEvents()
                    events += fresh
                    // (the opening run at its end: the core has left the race, as sticky/index.js does; from
                    // this tick on the drive goes on without it, and with the loop fare asked for the
                    // finish's note books the ride to Fort Point)
                    if core.race != nil, fresh.contains(where: { $0.type == "leave" }) { adoptLeave() }
                    // (or, picked from the list after the opening race, the calm ride to Crissy Field's rider:
                    // getaway.mjs's row, whose "park-off" takes the note away as sticky/index.js's row does)
                    if core.shift == nil, fresh.contains(where: { ($0.type == "park" && $0.booked == true) || $0.type == "park-off" }) { adoptPark(frame) }
                    ghostBefore = ghostNow
                    ghostNow = frame.ghost
                    if hasTraffic { trafficBefore = trafficNow; trafficNow = core.trafficPoses() }
                    if hasPeople {
                        peopleBefore = peopleNow; peopleNow = core.peoplePoses()
                        animalsBefore = animalsNow; animalsNow = core.animalPoses()
                        if let poser = nearPoser { nearBefore = nearNow; nearNow = poser.pose(core.nearPoses()) }
                    }
                    if posesBoarding { boardingBefore = boardingNow; boardingNow = core.boardingPose() }
                    // (boarding/handoff.mjs: getting in starts from the walker as last drawn)
                    if posesBoarding, frame.riderState == .approaching { handWalker() }
                    if hasStreetcars { streetcarsBefore = streetcarsNow; streetcarsNow = core.streetcarPoses() }
                    if cableTables != nil {
                        cableCarsBefore = cableCarsNow; cableCarsNow = core.cableCarPoses()
                        // (cable-car/audio.js hears the tick's bells and crossings once a frame)
                        events += core.cableCarSounds()
                    }
                    if hasWharfCars { wharfCarsBefore = wharfCarsNow; wharfCarsNow = core.wharfStreetcarPoses() }
                    boatsBefore = boatsNow; boatsNow = core.boatPoses()
                    airTaxisBefore = airTaxisNow; airTaxisNow = core.airTaxiPoses()
                    readMarks(frame, into: &marks)
                    readSoil(frame, into: &soil)
                    // (race/index.js frame: fx.update after each tick's frame, while a race runs)
                    if core.race != nil, let fx = core.raceFx() { raceFx.append(fx) }
                }
                // (a count begun again says so before its first tick)
                if steps == 0, core.race != nil { events += core.takeEvents() }
                ticks = steps
                pose = core.pose(alpha: alpha, dt: dt)
                if core.race != nil { rivals = core.rivalPoses(alpha: alpha); rivalLamps = core.rivalLamps() }
                ghost = GhostPose.between(ghostBefore, ghostNow, alpha)
                // (the game draws its traffic at the tick's own state; between two ticks the display mixes it as it does the race's cars)
                if hasTraffic { traffic = TrafficPoses.between(trafficBefore, trafficNow, alpha) }
                if hasPeople {
                    people = PeoplePoses.between(peopleBefore, peopleNow, alpha)
                    animals = AnimalPoses.between(animalsBefore, animalsNow, alpha)
                    near = NearPoses.between(nearBefore, nearNow, alpha)
                }
                // (the rider's joints mixed between ticks as the near bodies' are)
                boarding = BoardingPose.between(boardingBefore, boardingNow, alpha)
                if hasStreetcars { streetcars = StreetcarPose.between(streetcarsBefore, streetcarsNow, alpha) }
                if cableTables != nil { cableCars = CableCarPose.between(cableCarsBefore, cableCarsNow, alpha) }
                if hasWharfCars { wharfCars = WharfStreetcarPose.between(wharfCarsBefore, wharfCarsNow, alpha) }
                boats = BoatPoses.between(boatsBefore, boatsNow, alpha)
                airTaxis = AirTaxiPoses.between(airTaxisBefore, airTaxisNow, alpha)
                // (the art's models as the last tick chose them)
                if steps > 0 { publicArt = core.publicArtLevels() }
                // (the riders inside as the last tick placed them: those in a car move with it as it is drawn)
                if hasStreetcars, steps > 0 { streetcarRiders = core.streetcarRiders() }
                // (the decks and crews as the last tick left them: index.js draws them where its last view put them)
                if let tables = cableTables, steps > 0 { cableCrew = core.cableCarCrew(tables: tables) }
                // (the fans as the last tick posed them; the game's view poses them each drawn frame)
                if steps > 0, hasFans { readFans() }
                // (the park's groups as the last tick posed them)
                if steps > 0 { readPark() }
                // (a shift's ride set down is paid once its rider is out: until then the drive goes on)
                for event in events where event.type == "fare" {
                    if event.phase == "arrived" { awaitingPay = true } else if event.phase == "paid" || event.phase == "cancelled" || event.phase == "booked" { awaitingPay = false }
                }
                // (a shift's drive ends at the course's end with no ride left in hand; a shift that ends
                // on the way leaves its card or its note and the drive goes on, as the game's does)
                if frame.finished && abs(frame.speed) < 0.5 && !shiftBusy(frame) {
                    phase = .finished
                    finishedAt = time
                    if core.shift != nil {
                        // (a fare run still on ends with the drive, as its own end would: its card, its record kept)
                        let card = core.endFareRun()
                        events += core.takeEvents()
                        shiftSummary = summary(frame, run: card)
                    }
                }
            }
        }
        for event in events {
            switch event.type {
            case "recover":
                // (the fade and the rig's snap: DrivePresenter)
                break
            case "race-end":
                // (race-end/view.js: the list comes up, sticky offerAfterOpening; a row or the card's "Race again" starts a race, as
                // the game's goRace and startOpening do, at the next frame)
                if event.go == "list" {
                    raceEndList = core.raceEndList()
                    if let list = raceEndList { spoken.append(DriveLoop.speech(list: list)) }
                } else if let go = RaceEndGo(event) {
                    raceAsked = racePlan(go)
                }
            case "mission-card":
                // (missions/hud.js card: the getaway is on, its box on the screen until its clear)
                getawayOn = true
                getawayView = core.getawayView()
                spoken.append([event.name, event.goal].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", "))
            case "mission-clear":
                getawayOn = false
                getawayView = nil
            case "mission-flash":
                // (missions/hud.js say: the word grows in and fades out over its seconds)
                if var flash = MissionFlash(event) {
                    missionFlashes += 1
                    flash.serial = missionFlashes
                    missionFlash = (flash, driven)
                    spoken.append(flash.text)
                }
            case "mission-over":
                if let title = event.title { spoken.append(title) }
            case "run-card":
                // (sticky showRunCard: the card takes the pad's focus on its first button; a press puts it away)
                if event.clear == true {
                    runCardNow = nil
                } else {
                    runCardNow = core.runCard()
                    cardPad.reset()
                    if let card = runCardNow { spoken.append([card.title, card.best].filter { !$0.isEmpty }.joined(separator: ", ")) }
                }
            case "count", "go":
                // (the game shows a count's label until the next and Go for a second)
                if let label = event.label { count = (label, event.type == "go", driven + 1); spoken.append(label) }
            case "count-restart":
                count = nil
            case "store", "forfeit":
                if let line = keepWrites(event) { spoken.append(line) }
            case "hint":
                break
            case "caption":
                if let text = event.text { caption = ((event.who.map { $0 + ": " } ?? "") + text, driven + (event.seconds ?? 4)) }
            case "finish":
                banner = event.banner
                result = RaceResult(title: event.title ?? "", clock: event.clock ?? "", banner: event.banner ?? "",
                                    place: event.place ?? 0, of: event.of ?? 0, seconds: event.seconds ?? 0,
                                    cents: event.cents ?? 0, first: event.first)
                // (a stake race's card: its stake and purse are booked at the line, so it is whole now)
                card = core.raceCard()
                let time = event.seconds.map { String(format: "%.1f seconds", $0) }
                spoken.append([event.title, time, event.banner].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", "))
            case "race-result":
                banner = nil
            case "bump":
                // (bumps/index.js answer: the number flies up from the box for 1.1 s; the rider's words
                // are not recorded yet, so VoiceOver says what the box now shows)
                bumpFly = (BumpAnswer(fly: event.fly, up: event.up ?? false, score: event.score), time + 1.1)
                if let box = core.bumpText() { spoken.append(box.label) }
            case "finish-show":
                // (finish/index.js show: the place has the screen for SHOW_S, its cue plays in the car)
                if var show = FinishShow(event) {
                    finishShown += 1
                    show.serial = finishShown
                    finishShow = (show, driven)
                }
            case "park":
                // (the game's note at the top, which asks nothing: the cab drives on to the pickup. It comes
                // once the place has had its SHOW_S, sticky/index.js: the place has gone by then)
                finishShow = nil
                if let title = event.title {
                    let note = FinishNote(course: event.name ?? "", title: title, line: event.line ?? "", instruction: event.instruction ?? "")
                    finishNote = (note, time + (event.seconds ?? 7))
                    spoken.append([note.title, note.line, note.instruction].filter { !$0.isEmpty }.joined(separator: ", "))
                }
            case "park-off":
                // (sticky/index.js: the list's calm ride row takes the finish's note away, `finishNote?.remove()`)
                finishNote = nil
            default:
                if let text = event.note { note = (text, driven + 1.6) }
            }
        }
        // The getaway's box, the list and its count, read again after ticks or a press (each closes by itself: the list once
        // driven away from, taken or counted out, race-end/view.js; the box at its clear); its street things after the ticks,
        // while it is on and until the last of them has landed.
        if ticks > 0 || screenAsked {
            if raceEndList != nil { raceEndList = core.raceEndList() }
            if getawayOn { getawayView = core.getawayView() }
        }
        if ticks > 0, getawayOn || !getawayThings.isEmpty { getawayThings = core.getawayThings() }
        if let shown = missionFlash, driven - shown.from >= shown.flash.seconds { missionFlash = nil }
        // Bay FM's host (core/bay-fm.mjs: the game's own radio host, city guide and voice budget), once
        // a frame as main.js updates the radio, where the cab is now; the radio's clock stands still
        // while the drive is paused, as a suspended audio context's does. A new drive keeps the host:
        // the game's lives as long as its page (each place is told once in a session).
        let radio = core.bayFm(dt: dt, radio: inputs.radio, running: phase != .paused)
        if let radio { radioCaption = radio.caption }
        // The cab's own sound (core/car-voice.mjs: the game's car-sound.mjs), once a frame after the
        // radio as main.js plays it: handed no engine while the drive is paused or held (main.js's
        // `silent`, `racePaused`), when its drive fades out and its loops stop.
        let carVoice = core.carVoice(dt: dt, silent: phase != .driving || hold.holdsSim)
        // The NOS's own sound after it, silent alike (main.js `nosSound?.frame(silent ? null : race.nos())`).
        let nosVoice = core.nosVoice(dt: dt, silent: phase != .driving || hold.holdsSim)
        // The loops' sounds after it (core/loop-sounds.mjs: the game's loop-sounds/index.js, once a drawn frame after the
        // flow's, with the ticks since the last): the chain's cues and a bank's pulse; held while the drive is paused (the
        // game's menu), spent unheard while the app's sound has not started.
        let loopCues = core.loopCues(dt: dt, silent: !inputs.sound, paused: phase == .paused)
        var hud: DriveHUD?
        hudClock += dt
        let garageMoved = hasGarage && Int(frame[.garageVersion]) != garageSeen
        // (the rank chip's gain and glow, a new note and the request card's change show on the frame they come, not up to a tenth
        // of a second later)
        let requestMoved = hasRequests && Int(frame[.requestVersion]) != requestSeen
        let bigTipMoved = hasBigTip && Int(frame[.bigtipVersion]) != bigTipSeen
        let gigsMoved = hasGigs && Int(frame[.gigsVersion]) != gigsSeen
        let frontMoved = Int(frame[.loopsFront]) != frontSeen
        let cardsMoved = requestMoved || bigTipMoved || gigsMoved || frontMoved
        let loopsMoved = (hasCareer && Int(frame[.careerVersion]) != careerSeen) || (hasNotes && Int(frame[.noteVersion]) != noteSeen) || cardsMoved
        if hudClock > 0.1 || hopShown || radio != nil || restarted || fareAsked || playgroundAsked || garageAsked || garageMoved || loopsMoved || screenAsked || (screenHas && screenPress.any) || phase != before || hold != heldBefore || events.contains(where: { DriveLoop.prompt.contains($0.type) || DriveLoop.screen.contains($0.type) || $0.type == "fare" || $0.type == "run" }) {
            hudClock = 0
            let fresh = makeHUD(frame)
            hud = fresh
            // What VoiceOver hears of the dashboard: a line when it first shows, not each time it counts down.
            if let turn = fresh.race?.turn {
                // (a new turn's line, with its side: the first after more than two seconds without one,
                // or one whose distance jumps back up, the next turn taking over from the last with no gap
                // between them; and, later in the same turn, its brake call as the dashboard words it)
                let metres = DriveLoop.metres(inLine: turn.text)
                let new = (turnSeen.map { driven - $0 > 2 } ?? true) || metres > turnMetres
                if new {
                    spoken.append(DriveLoop.speech(turn: turn))
                } else if turn.brake && !saidBrake {
                    spoken.append(DriveLoop.speech(turn.text))
                }
                saidBrake = turn.brake
                turnSeen = driven
                turnMetres = metres
            }
            if let back = fresh.race?.back {
                if !saidBack { spoken.append(DriveLoop.speech(back.text)) }
                saidBack = true
            } else {
                saidBack = false
            }
            if let hint = fresh.race?.hint {
                if saidHint != hint { spoken.append(DriveLoop.speech(hint)) }
                saidHint = hint
            } else {
                saidHint = nil
            }
            // (why the cab stands: said when the line first shows, not as its seconds count down)
            if fresh.wait != nil {
                if !saidWait { spoken.append(DriveLoop.speech(wait: frame.greenIn)) }
                saidWait = true
            } else {
                saidWait = false
            }
            // (a shift's fare line when it first shows: the rider to pick up, the street to drop
            // them on, the cab to hold for them, the fare paid)
            if let note = fresh.fare?.note, note != saidFare { spoken.append(DriveLoop.speech(note)) }
            if fresh.fare != nil { saidFare = fresh.fare?.note }
            // (the fare run's show: the passenger's line, the tip and the rating, each when it first shows)
            let run = fresh.fareRun
            if let caption = run?.caption, caption != saidRun.caption { spoken.append(DriveLoop.speech(FareRunText.speech(caption: caption))) }
            if let tip = run?.tip, tip != saidRun.tip { spoken.append(DriveLoop.speech(FareRunText.speech(tip: tip))) }
            if let rating = run?.rating, rating != saidRun.rating { spoken.append(DriveLoop.speech(FareRunText.speech(rating: rating))) }
            saidRun = (run?.caption, run?.tip, run?.rating)
            // (the shift's note at the top when it ends on the way, and its card when the cab stands)
            if let shown = run?.note, shown != saidNote { spoken.append(DriveLoop.speech(FareRunText.speech(note: shown))) }
            saidNote = run?.note
            // (the playground's offer and result card when they show, the count's 3, 2, 1 and GO!, and a passing line)
            let ground = fresh.playground
            let offer = ground?.offer.map { "\(ground?.id ?? ""):\($0.challenge)" }
            if let o = ground?.offer, offer != saidPlayground.offer { spoken.append(DriveLoop.speech(PlaygroundText.speech(offer: o))) }
            let card = ground?.card.map { "\(ground?.id ?? ""):\($0.kick):\($0.score ?? $0.title ?? "")" }
            if let c = ground?.card, card != saidPlayground.card { spoken.append(DriveLoop.speech(PlaygroundText.speech(card: c))) }
            let count = ground?.count?.text
            if let count, count != saidPlayground.count { spoken.append(count) }
            if let toast = ground?.toast, toast != saidPlayground.toast { spoken.append(DriveLoop.speech(toast)) }
            saidPlayground = (offer, card, count, ground?.toast)
            // (the garage's toast when it shows: "Harbor blue is yours", "Already yours")
            if let toast = fresh.garage?.toast, toast != saidGarage { spoken.append(toast) }
            saidGarage = fresh.garage?.toast
            // (the notes' layer is a polite live region: a note is read as it comes up, its label, title and line)
            if let shown = fresh.note, shown.seq != saidHudNote { spoken.append(DriveLoop.speech(shown.spoken)) }
            saidHudNote = fresh.note?.seq ?? -1
            // (the request card is a polite live region too: it is read as it comes up and as the request is met or missed,
            // not at each step of its value, a countdown or a distance, which would talk over the drive)
            let request = fresh.request.map { "\($0.title)|\($0.state)" }
            if let shown = fresh.request, request != saidRequest { spoken.append(DriveLoop.speech(shown.spoken)) }
            saidRequest = request
            // (the big tipper's card is a polite live region, role status: each step is read as it comes, "Big tipper!", then the amount)
            let tip = fresh.bigTip.map { "\($0.step)|\($0.title)" }
            if let shown = fresh.bigTip, tip != saidBigTip { spoken.append(DriveLoop.speech(shown.spoken)) }
            saidBigTip = tip
            // (the gigs' line: read as it comes up and as its words or count change, "New gig", a step, "Gig done"; not its lights,
            // and only while it is the column's one thing, so it never talks over a note or a card)
            let gig = fresh.loopsFront == .gigs ? fresh.gigs.map { "\($0.word)|\($0.title)|\($0.count)" } : nil
            if let shown = fresh.gigs, let gig, gig != saidGigs { spoken.append(DriveLoop.speech(shown.spoken)) }
            if gig != nil || fresh.gigs == nil { saidGigs = gig }
            if phase == .finished, before != .finished, let summary = shiftSummary {
                if let card = summary.run { spoken.append(DriveLoop.speech("\(card.title) · \(card.best) · \(card.line)")) }
                spoken.append(DriveLoop.speech("\(summary.line) · \(summary.label) \(summary.total)"))
            }
        }
        // (sticky/index.js frame: the paid finish's note goes once the park ride's fare is past its pickup)
        if finishNote != nil, core.shift != nil, frame.farePhase == .drop { finishNote = nil }
        // (the fare's stop and chevrons, read again after a tick, a new drive or a fare asked for or given up)
        if ticks > 0 || restarted || fareAsked { fareMark = core.shift != nil ? core.fareMarks() : nil }
        // (instruments.js paint, each frame: drawMap for the cab where the tick left it; a sheet the
        // display has not had comes with it once)
        var mapSheet: StreetMapSheet?
        if ticks > 0 || restarted || map == nil, let view = core.mapView() {
            map = view
            if view.sheet.fresh { mapSheet = core.mapSheet(for: view) }
        }
        return Step(pose: pose, frame: frame, ticks: ticks, events: events, phase: phase, phaseChanged: phase != before, restarted: restarted,
                    radio: radio, hud: hud, rivals: rivals, hold: hold, spoken: spoken, askedRecover: askedRecover, traffic: traffic, people: people, animals: animals, boats: boats, airTaxis: airTaxis, publicArt: publicArt,
                    fareMark: fareMark, rivalLamps: rivalLamps, streetcars: streetcars, streetcarRiders: streetcarRiders, ghost: ghost,
                    fans: fans, fansRead: fansRead, fanBodies: fanBodies, near: near, boarding: boarding, marks: marks, soil: soil, raceFx: raceFx,
                    parkLife: parkLife, parkPoses: parkPoses, crowdBodies: crowdBodies, crowdHidden: crowdHidden, parkRead: parkRead, parkProps: parkProps, parkBodyProps: parkBodyProps, parkBodyFigures: parkBodyFigures, kites: kites, trailBikes: trailBikes, trailKites: trailKites,
             cableCars: cableCars, cableCrew: cableCrew, map: map, mapSheet: mapSheet, carVoice: carVoice, nosVoice: nosVoice, wharfCars: wharfCars, getaway: getawayThings, loopCues: loopCues)
    }

    /// The marks the game's view changed, when the frame says they did (tyre-marks.mjs: its version).
    private func readMarks(_ frame: DriveFrame, into marks: inout [[Double]]) {
        guard marksInfo != nil, frame[.marks] != marksSeen else { return }
        marksSeen = frame[.marks]
        marks.append(core.tyreMarks())
    }

    /// The soil as the game's view draws it, when the frame says it moved (tyre-marks.mjs: its
    /// version); the newest reading of a frame's ticks is the one kept.
    private func readSoil(_ frame: DriveFrame, into soil: inout [Double]?) {
        guard soilInfo != nil, frame[.soil] != soilSeen else { return }
        soilSeen = frame[.soil]
        soil = core.tyreSoil()
    }

    /// A shift's drive does not end while a ride is in hand, its rider is still at the cab, or a ride
    /// set down is not yet paid.
    private func shiftBusy(_ frame: DriveFrame) -> Bool {
        guard core.shift != nil else { return false }
        if frame.fareInHand || awaitingPay { return true }
        switch frame.riderState {
        case .approaching, .boarding, .boarded, .exiting, .alighting: return true
        default: return false
        }
    }

    /// The shift as it ended: the wallet's words (fare-session.mjs text), what this shift added, and
    /// the fare run's card.
    private func summary(_ frame: DriveFrame, run: FareRunCard?) -> FareHUD.Summary {
        let wallet = core.fareText()?.shift
        return FareHUD.Summary(label: wallet?.label ?? "", total: wallet?.total ?? FareHUD.dollars(frame.shiftCents),
                               rides: frame.shiftRides - shiftFrom.rides, cents: frame.shiftCents - shiftFrom.cents, run: run)
    }

    /// This tick's controls. In a race: the game's race test driver when unattended, and after the
    /// line the game's driver brings the car to a stop whatever the controls (the slice ends just past it).
    private func input(_ inputs: Inputs, after frame: DriveFrame) -> DriveInput {
        if core.race != nil {
            if frame.finished { return .assist(cruise: 0, gas: 0, brake: 1, lane: 0) }
            if autodrive { return .driver(boost: true) }
        }
        return controls.input(mode: inputs.mode, pad: inputs.pad, touch: inputs.touch, assist: inputs.assist, keys: inputs.keys, racing: raceKeys(frame))
    }

    private func makeHUD(_ frame: DriveFrame) -> DriveHUD {
        var hud = DriveHUD()
        // (finish/index.js: the place stands SHOW_S from its show, then clear())
        var showing: FinishShow?
        if let shown = finishShow {
            var show = shown.show
            show.elapsed = driven - shown.from
            if show.standing { showing = show }
        }
        hud.finishShow = showing
        // (the getaway's box, its word, the list after the race and the loop's card)
        hud.getaway = getawayView
        if let shown = missionFlash {
            var flash = shown.flash
            flash.elapsed = driven - shown.from
            if !flash.done { hud.missionFlash = flash }
        }
        hud.raceEnd = raceEndList
        // (race/index.js race-card at `state.phase === 'result' && !state.openingRun`: a course race's card from the result's start,
        // beside the list, until it goes by itself or is closed with it; its timer bar runs down meanwhile)
        if core.race != nil, frame.racePhase == .result, let card, let left = core.raceCardLeft() {
            hud.raceCard = card
            hud.raceCardLeft = left
        }
        hud.runCard = runCardNow
        hud.runCardFocus = cardPad.at
        hud.speedMph = Int((abs(frame.speed) * 2.236_94).rounded())
        let left = max(0, slice.drive.finish - frame[.best])
        hud.toFinish = left > 0 ? String(format: "%@ %.1f mi", slice.drive.finishName, left / 1609.344) : slice.drive.finishName
        // ("Wrong way": race/index.js's notice; off the course or stuck, the reset prompt says so, as there)
        if frame.wrongWay { hud.warning = "Wrong way" }
        if frame[.resetHint] > 0, let words = core.resetHintWords() { hud.reset = ResetPrompt(words, device: device) }
        // (waterfront/instruments.js paint: `if (signalWait ...) 'Green in ' + signalWait + ' s'`; in a race
        // the dashboard is the race's, and no one waits for a light)
        if frame.greenIn > 0, !frame.inRace { hud.wait = "Green in \(frame.greenIn) s" }
        if let sight = slice.drive.sights?.first(where: { frame.routeS > $0.s - 160 && frame.routeS < $0.s + 40 }) {
            hud.sight = sight.name
            hud.sightLine = sight.line
        }
        hud.guide = radioCaption
        if let info = core.race, frame.inRace, frame.racePhase != .over {
            var race = RaceHUD()
            race.phase = frame.racePhase
            if case let .countIn(digit) = hold {
                race.count = String(digit)
            } else if let c = count, driven < c.until {
                race.count = c.label
                race.go = c.go
            }
            if let n = note, driven < n.until { race.note = n.text }
            if let c = caption, driven < c.until { race.caption = c.text }
            race.banner = banner
            // (one voice at a time: the race's own line and caption wait while the place stands)
            if showing != nil { race.banner = nil; race.caption = nil }
            if let text = core.raceText() {
                race.place = text.place
                race.gap = text.gap
                race.clock = text.clock
                race.rows = text.rows
                race.hint = text.hint?.line(for: device)
                race.turn = text.turn
                race.back = text.back
                race.ghostLine = text.ghost?.line
                race.ghostTone = text.ghost?.tone
                race.ghostLabel = text.ghost?.label
                // ("Get ready" under the count-in, where the game's notice shows it)
                if let ready = text.ready { race.note = ready }
            }
            race.pips = frame.pips
            race.maxPips = info.boost.pips
            race.rack = info.boost.rack ?? info.boost.pips
            race.meter = info.boost.max > 0 ? min(1, max(0, frame[.boost] / info.boost.max)) : 0
            race.firing = frame.boostFiring
            race.drifting = frame.drifting
            race.slipstream = frame.slipstream
            hud.race = race
        }
        if core.shift != nil, let text = core.fareText() { hud.fare = FareHUD(text) }
        // (the paid finish's note while it shows, and no arrow to the ride's stop under it: sticky/index.js hud)
        if let shown = finishNote, time < shown.until, showing == nil {
            hud.finishNote = shown.note
            hud.fare?.goal = nil
            // (and no calm ride's card under it: calmCardFrame's `!finishNote?.isConnected`)
            hud.fare?.card = nil
        }
        if core.shift != nil, let run = core.fareRunText(), !run.isEmpty { hud.fareRun = run }
        if core.shift != nil {
            if frame.fareRun == .over { hud.shiftCard = core.fareRunResult() }
            hud.bumps = core.bumpText()
            if let fly = bumpFly, time < fly.until { hud.bumpFly = fly.answer }
        }
        if hasGarage {
            // (the garage's screen and the loadout, read again only when the frame's garageVersion moves)
            let version = Int(frame[.garageVersion])
            let open = frame[.garage] > 0.5
            if version != garageSeen || (open && garageScreen == nil) {
                garageSeen = version
                garageLoadout = core.garageLoadout()
                garageScreen = open ? core.garageText() : nil
            }
            hud.garage = open ? garageScreen : nil
            hud.loadout = garageLoadout
        }
        if hasFlow {
            // (the flow's card, read again only when the frame's flowVersion moves; never said aloud: the game's card
            // is aria-hidden, "this card changes too often to be read out")
            let version = Int(frame[.flowVersion])
            if version != flowSeen {
                flowSeen = version
                flowNow = frame[.flow] > 0.5 ? core.flowCard() : nil
            }
            hud.flow = flowNow
        }
        if hasCareer {
            // (the rank chip, read again only when the frame's careerVersion moves)
            let version = Int(frame[.careerVersion])
            if version != careerSeen {
                careerSeen = version
                careerNow = core.careerChip()
            }
            hud.career = careerNow
        }
        if hasNotes {
            // (the note up, read again only when the frame's noteVersion moves)
            let version = Int(frame[.noteVersion])
            if version != noteSeen {
                noteSeen = version
                noteNow = core.hudNote()?.card
            }
            hud.note = noteNow
        }
        if hasRequests {
            // (the rider's request card, read again only when the frame's requestVersion moves)
            let version = Int(frame[.requestVersion])
            if version != requestSeen {
                requestSeen = version
                requestNow = core.requestCard()?.card
            }
            hud.request = requestNow
        }
        if hasBigTip {
            // (the big tipper's card, read again only when the frame's bigtipVersion moves)
            let version = Int(frame[.bigtipVersion])
            if version != bigTipSeen {
                bigTipSeen = version
                bigTipNow = core.bigTipCard()?.card
            }
            hud.bigTip = bigTipNow
        }
        if hasGigs {
            // (the gigs' line, read again only when the frame's gigsVersion moves)
            let version = Int(frame[.gigsVersion])
            if version != gigsSeen {
                gigsSeen = version
                gigsNow = core.gigsLine()?.line
            }
            hud.gigs = gigsNow
        }
        // (the left column's one thing, the core's call each frame: loops/hud.js arrange)
        frontSeen = Int(frame[.loopsFront])
        hud.loopsFront = LoopsFront(frame: frame[.loopsFront])
        if hasPlayground {
            hud.playground = core.playgroundText()
            hopShown = hud.playground?.hop != nil
            hud.keysFor = device
            if let bearing = hud.playground?.run?.target?.bearing {
                let turn = bearing - frame[.heading]
                hud.playgroundTurn = atan2(sin(turn), cos(turn))
            }
        }
        return hud
    }
}
