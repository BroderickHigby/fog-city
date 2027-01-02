import Foundation
import simd

/// The parts of the exported slice (visionos/tools/export-slice.mjs) the app reads besides the drive core.
public struct SliceData: Decodable {
    public struct Drive: Decodable {
        public struct Sight: Decodable, Equatable {
            public var id: String
            public var name: String
            public var line: String
            public var s: Double
        }
        public struct Grid: Decodable { public var x: Double; public var z: Double; public var heading: Double; public var s: Double }
        public var id: String
        public var name: String
        public var short: String?
        public var start: Double
        public var finish: Double
        public var finishName: String
        public var sights: [Sight]?
        public var grid: Grid?
    }
    public struct Prop: Decodable, Equatable {
        public var id: String
        public var kind: String
        public var x: Double
        public var z: Double
        public var height: Double?
    }
    public struct Audio: Decodable {
        public struct BayFM: Decodable {
            public struct Track: Decodable { public var title: String; public var file: String }
            public struct Host: Decodable { public var id: String; public var label: String; public var voiceName: String? }
            public struct Preferences: Decodable { public var music: String; public var voice: String; public var host: String }
            public var playlist: [Track]
            public var hosts: [Host]
            public var preferences: Preferences
        }
        public struct GuidePlace: Decodable, Equatable {
            public var id: String
            public var place: String
            public var x: Double
            public var z: Double
            public var radius: Double
            public var text: String
            public var road: String?
            public var roadMetres: Double?
        }
        public var bayFm: BayFM
        public var guidePlaces: [GuidePlace]
    }
    public var format: String
    public var formatVersion: Int
    public var sliceId: String
    public var sliceVersion: String
    public var drive: Drive
    public var props: [Prop]
    public var audio: Audio
    /// The game's credits, for the launcher.
    public var credits: Credits?

    public static func load(_ url: URL) throws -> SliceData {
        try JSONDecoder().decode(SliceData.self, from: Data(contentsOf: url))
    }
}

/// The game's credits as the slice carries them (visionos/tools/credits.mjs): the list the web
/// game's menu shows, built by the game's own renderer, then the pages that list links to (the
/// storefront photographs, the Bay FM music). A line is runs of text, some of them links.
public struct Credits: Decodable, Equatable {
    public struct Run: Decodable, Equatable {
        public var text: String
        public var url: String?
        public init(text: String, url: String? = nil) {
            self.text = text
            self.url = url
        }
    }
    public struct Section: Decodable, Equatable {
        public var title: String
        /// 1: one of the game's groups, or a linked page's own heading; 2: a heading within a page.
        public var level: Int
        public var lines: [[Run]]
    }
    /// The list's name in the game's menu ("Credits").
    public var title: String
    /// The notice the game's menu always shows: "Map data © OpenStreetMap contributors (ODbL)".
    public var mapNotice: [Run]
    public var sections: [Section]

    /// A line's words alone.
    public static func plain(_ line: [Run]) -> String { line.map(\.text).joined() }

    /// A line as text whose linked runs open their pages.
    public static func attributed(_ line: [Run]) -> AttributedString {
        var out = AttributedString()
        for run in line {
            var part = AttributedString(run.text)
            if let address = run.url, let url = URL(string: address) { part.link = url }
            out.append(part)
        }
        return out
    }
}

/// visionos/tools/export-scene.mjs scene.json: what to draw and where.
public struct SceneManifest: Decodable {
    /// The city in squares of `chunkM` metres: its blocks ("chunk_<i>_<j>": ground, roads, buildings)
    /// and the road layers laid over them ("junctions_", "curbs_", "lanes_" and "wear_<i>_<j>": asphalt
    /// patches and paint, kerbs, lane stripes, the game's road wear). Blocks are drawn while their square is within
    /// `drawM` of the cab, the road layers within `detailM`. (A scene without these is drawn whole.)
    public struct City: Decodable {
        public var file: String
        public var materials: Int
        public var chunks: Int
        public var chunkM: Double?
        public var drawM: Double?
        public var detailM: Double?

        /// The square a city node lies in: its centre (x, z, game metres), and whether it is a road layer.
        public func chunk(_ name: String) -> (centre: SIMD2<Double>, detail: Bool)? {
            guard let size = chunkM else { return nil }
            let words = name.split(separator: "_")
            guard words.count == 3, let i = Int(words[1]), let j = Int(words[2]) else { return nil }
            return (SIMD2((Double(i) + 0.5) * size, (Double(j) + 0.5) * size), words[0] != "chunk")
        }
    }
    public struct Landmark: Decodable {
        public var id: String
        public var file: String
        public var matrix: [Float]
        /// How near and far across the ground it comes to the course, metres (nil in a scene exported
        /// before it): one coming farther than the land's knee is drawn placed for the eye as the land is.
        public struct Reach: Decodable { public var near: Double; public var far: Double }
        public var reachM: Reach?
    }
    public struct Cab: Decodable {
        public struct SteeringWheel: Decodable { public var radPerSteer: Double; public var maxSteer: Double?; public var maxTurnRad: Double? }
        public struct Wheel: Decodable { public var node: String; public var radius: Double; public var steer: Bool }
        /// The door the rider's boarding swings, as the game's vehicle.js names and turns it.
        public struct Door: Decodable {
            public var node: String
            public var hingeAxis: [Double]
            public var openAngle: Double
            /// The door's sounds by its events (a "door" event's `event`: unlatch, shut): files the
            /// game's street audio rendered (capture-door-sounds.mjs), to play as they are.
            public var sounds: [String: String]?
            /// Where they are heard: the middle of the door's panel, in the door's own frame.
            public var soundAt: [Double]?
            /// The door's turn at `fraction` (the frame's door: 0 shut ... 1 open) after its node's own
            /// place: vehicle.js's `door.rotation.y = door.userData.openAngle * doorFraction`.
            public func turn(at fraction: Double) -> simd_quatf {
                simd_quatf(angle: Float(openAngle * fraction), axis: SIMD3<Float>(0, 1, 0))
            }
        }
        public var file: String
        /// The driver's eyes in the cab's frame: where the game's own seated driver has theirs.
        public var eye: [Double]
        public var lengthM: Double?
        public var wheelbaseM: Double?
        public var steeringWheel: SteeringWheel?
        public var wheels: [Wheel]
        public var door: Door?
    }
    public struct Atmosphere: Decodable {
        public struct Sun: Decodable { public var azimuth: Double; public var elevation: Double; public var color: String; public var intensity: Double }
        public struct Hemi: Decodable { public var sky: String; public var ground: String; public var intensity: Double }
        public struct Water: Decodable { public var deep: String }
        public struct Sky: Decodable { public var image: String }
        public var weather: String
        public var sun: Sun
        public var hemi: Hemi
        public var envIntensity: Double
        public var water: Water
        public var sky: Sky
        /// The game's light beside the sun round the sphere (sky-light.mjs), which the world is lit from; the bay keeps `sky`.
        /// `scale`: the picture's light for one unit of the game's (the game's water reflects its sky at the sky's own level).
        public struct Light: Decodable { public var image: String; public var scale: Double }
        public var light: Light?
        /// How far ahead the sun's shadows reach, as the game's look fits its shadow map to what the
        /// camera sees (look/index.js applyShadow, shadow-fit.js shadowReach) for the driver's eye.
        public struct SunShadow: Decodable { public var reach: Double; public var lookLevel: String? }
        public var sunShadow: SunShadow?
        /// The sun's shadow reach the scene asks for (metres; 45 for a scene from before it said).
        public var sunShadowReach: Double { sunShadow?.reach ?? 45 }
    }
    /// A street prop on the game's ground (the drive core's obstacles; it may topple them).
    public struct Prop: Decodable, Equatable {
        public var id: String
        public var kind: String
        public var x: Double
        public var y: Double
        public var z: Double
        public var height: Double?
    }
    public struct Audio: Decodable {
        /// A Bay FM song: its title, its file, and its trim (radio.js `trim.gain.value =
        /// broadcasts[index][2] ?? 1`, the level that brings it to the others'; nil for 1).
        public struct Track: Decodable { public var title: String; public var file: String; public var level: Double? }
        public var radio: [Track]
        /// Bay FM's host lines as heard in the cab (the game's recordings through its radio tone,
        /// tools/capture-bay-fm-host.mjs): host id -> line id (a place's or a general line's) -> file.
        public var guide: [String: [String: String]]
        /// How long the game's audio decodes each of those lines to be: host id -> line id -> seconds
        /// (DriveCore.bayFmClips; the game's host times its lines by them).
        public var guideSeconds: [String: [String: Double]]?
        /// The web game's recorded kerb and crash clips: clip id (a "sound" event's SoundLayer.clip) -> file.
        public var contact: [String: String]?
        /// The sound bank's clips the headset plays as they are (capture-sound-bank.mjs): clip id
        /// (the horn, the car's loops CarVoice.clips, the start beeps, the cues) -> file, and `source`.
        public var bank: [String: String]?
        /// The NOS's own sounds (capture-nos-sound.mjs, rendered by the game's nos-sound.mjs): sound id
        /// (NosVoice.sounds: bang, surge, click, purge, jet, jet-loop) -> file, and `source`.
        public var nos: [String: String]?
        /// The end of a race's three cues (capture-finish-sounds.mjs, rendered by the game's own cue player
        /// from finish/look.mjs: 32-bit float WAV, mono): cue id (finish-triumph, finish-podium, finish-home,
        /// a 'finish-show' event's `score`) -> file, and `source`.
        public var finish: [String: String]?
        /// The loops' cues (capture-loop-sounds.mjs, rendered by the game's own cue player from loop-sounds/score.mjs:
        /// 32-bit float WAV, mono): clip (`<id>-<p>`, LoopCues.Cue.clip: tick-1 ... tick-5, lift-2 ..., bank-1 ...) -> file,
        /// and `source`.
        public var loop: [String: String]?
        /// The getaway chase's three cues (capture-chase-sounds.mjs, rendered by the game's own cue player from
        /// missions/chase/sounds.mjs at each cue's own level, `chaseLevel`): cue id (chase-honk, chase-screech,
        /// chase-bump, a 'street-sound' event's `id`) -> file, and `source`.
        public var chase: [String: String]?
        public var chaseLevel: [String: Double]?
        /// The game's recordings of what is said in the getaway (voices/clips.js): voice (passenger, bayfm-a) ->
        /// line id (voices/lines.mjs lineId, a 'voice-line' event's `id`) -> file.
        public var voices: [String: [String: String]]?
        /// The taxi's horn as the game's street-audio.js sounds the stock one (drive-core.mjs HORN):
        /// its recording, looped while held, up to `gain` in `attack` s, and let go down to nothing in
        /// `release` s and stopped at `stop` s; heard from `at` in the cab's frame.
        public struct Horn: Decodable, Equatable {
            public var file: String
            public var gain: Double
            public var attack: Double
            public var release: Double
            public var stop: Double
            public var loop: Bool
            public var at: [Double]
        }
        public var horn: Horn?
        /// The grind of the cab sliding along a wall, a car, a streetcar or a post, as the game's voice
        /// synthesises it (drive-core.mjs GRIND; capture-contact-synth.mjs renders it): its loops in
        /// the order FrameField.grindClip counts them (1 + the index), each a file in `contact`; the
        /// knock's clips; and how the voice fades a grind out when it ends (`fade`, a time constant,
        /// stopped after `stop` s) or changes material (`swap`).
        public struct Grind: Decodable, Equatable {
            public var clips: [String]
            public var knocks: [String]
            public var fade: Double
            public var stop: Double
            public var swap: Double
            public var source: String?

            /// The loop a frame's grindClip names, or nil for none (0) or one the scene does not have.
            public func clip(_ grindClip: Double) -> String? {
                guard grindClip.isFinite, grindClip >= 1 else { return nil }
                let index = Int(grindClip.rounded()) - 1
                return clips.indices.contains(index) ? clips[index] : nil
            }
        }
        public var grind: Grind?
        /// The cable cars' sounds as the game's cable-car/audio.js synthesises them
        /// (capture-cable-sounds.mjs renders them heard on the source): one strike of the gripman's
        /// bell, takes of one wheel's burst over a crossing (`clacks`), and two seconds of the cable's
        /// hum that loop; and how frame() plays them (`play`: CableCarSounds).
        public struct Cable: Decodable, Equatable {
            public struct Play: Decodable, Equatable {
                /// A ring's strikes apart (s) and at most how many.
                public var strikeGap: Double
                public var strikes: Int
                /// The clatter: a truck's axles apart and the trucks apart (m), at the car's speed;
                /// none under `clackMinV` m/s.
                public var axleM: Double
                public var truckM: Double
                public var clackMinV: Double
            }
            public var source: String?
            public var bell: String
            public var clacks: [String]
            public var hum: String
            public var play: Play
        }
        public var cable: Cable?
        /// The people's footsteps as the game's street audio plays them (capture-footsteps.mjs): each
        /// of footsteps.mjs's four recordings at each of a walker's six pitches, dulled through the
        /// lowpass heard from the bonnet (`cutoff`, Hz); a "footstep" event names one by its `clip`
        /// and `rate` (file(clip:rate:)) and gives its gain.
        public struct Footsteps: Decodable, Equatable {
            public struct Clip: Decodable, Equatable {
                public var clip: String
                public var rate: Double
                public var file: String
            }
            public var clips: [Clip]
            public var cutoff: Double
            public var source: String?

            /// The file of a recording at a rate (the core's rate is the game's `.94+.025*(id%6)`,
            /// the scene's the same sum made in Node), or nil for one the scene does not have.
            public func file(clip: String, rate: Double) -> String? {
                clips.first { $0.clip == clip && abs($0.rate - rate) < 1e-6 }?.file
            }
        }
        public var footsteps: Footsteps?
    }
    /// The race as drawn (export-scene.mjs): the field's cars from the game's fleet models in their
    /// drivers' paint, the game's NOS bottle and the gate at the line.
    public struct Race: Decodable {
        public struct Rival: Decodable {
            /// A rival's car at a distance tier other than the middle one (the middle one is `file`).
            public struct Tier: Decodable {
                public var file: String
                public var triangles: Int
                public var wheels: [Cab.Wheel]
            }
            public var id: String
            public var key: String
            public var name: String
            public var file: String
            /// The game's model the middle one is made from (the street fleet's, or one of the game's
            /// cabs as capture-game-cabs.mjs wrote it).
            public var source: String
            public var paint: String
            public var wheels: [Cab.Wheel]
            /// The lamps of a car the game draws as a cab (Moss's hard-top taxi, Dax's sports ride:
            /// vehicle.js createCab and taxi-lighting/index.js, as capture-game-cabs.mjs read each
            /// lens in the browser); none for the field's street cars, whose views light no lamp.
            public struct Lamps: Decodable, Equatable {
                /// A lens that lights: a part of a node of the model (dark in the file), the lamp it
                /// is (`brake`: the stop lamps; `reverse`), its glow at that lamp's full level (the
                /// emissive intensity the game sets) and its colour ("#rrggbb").
                public struct Lens: Decodable, Equatable {
                    public var node: String
                    public var part: Int
                    public var lamp: String
                    public var full: Double
                    public var colour: String
                    public init(node: String, part: Int, lamp: String, full: Double, colour: String) {
                        self.node = node; self.part = part; self.lamp = lamp; self.full = full; self.colour = colour
                    }
                }
                /// The stop lamps are LED banks, which follow their target at once (a filament rises and fades).
                public var led: Bool
                public var source: String
                public var lenses: [Lens]
                /// The soft flares round its lamps (LampGlow.CabFlare; lit as `traffic.glow` says the
                /// game's shader lights a flare); nil in a scene exported before them.
                public var flares: [LampGlow.CabFlare]?
            }
            public var lamps: Lamps?
            /// The close-up and far models, for a rival the game draws tiered (race/field-game.js
            /// TIERED: a family with tier files); none for the others, drawn in the middle model.
            public var near: Tier?
            public var far: Tier?
            /// The body the game seats at the wheel (game-occupants.mjs seatedDriver), in the car's
            /// sprung body's frame: by distance (`byDistance`, RivalView.seated) for the field's
            /// civilians, always for the taxi's own driver; none in a car the game seats no one in.
            public struct Driver: Decodable {
                public var file: String
                public var source: String
                public var triangles: Int
                public var byDistance: Bool
            }
            public var driver: Driver?
            /// The model file and wheels at a tier (RivalView.tier: 0 near, 1 middle, 2 far): the
            /// middle model where the car has none of its own at that tier.
            public func drawn(at tier: Int) -> (file: String, wheels: [Cab.Wheel]) {
                if tier <= 0, let near { return (near.file, near.wheels) }
                if tier >= 2, let far { return (far.file, far.wheels) }
                return (file, wheels)
            }
        }
        /// How far from the camera the game draws a rival in each model (race/field-game.js FIELD_VIEW):
        /// the close-up one within `nearTier` m, the middle one within `midTier`, the far one beyond,
        /// and none past `hide`. The distance is on the ground (x and z), as the game measures it.
        public struct RivalView: Decodable, Equatable {
            public var nearTier: Double
            public var midTier: Double
            public var hide: Double
            /// A driver is seated within `seat` m (FIELD_VIEW.far) and stands down past `standDown` (far * 1.25).
            public var seat: Double
            public var standDown: Double
            public init(nearTier: Double, midTier: Double, hide: Double, seat: Double, standDown: Double) {
                self.nearTier = nearTier
                self.midTier = midTier
                self.hide = hide
                self.seat = seat
                self.standDown = standDown
            }
            /// The game's field frame(): seated once nearer than `seat`, until farther than `standDown`.
            public func seated(distance d: Double, was: Bool) -> Bool { was ? !(d > standDown) : d < seat }
            /// The game's fieldTier: 0 near, 1 middle, 2 far.
            public func tier(distance d: Double) -> Int { d < nearTier ? 0 : d < midTier ? 1 : 2 }
            /// Whether the game draws a rival this far from the camera (`d < FIELD_VIEW.hide`).
            public func shows(distance d: Double) -> Bool { d < hide }
        }
        /// The rivals' name tags (race/field-game.js nameTag, its picture captured by
        /// capture-race-art.mjs): a `width` by `height` m quad, `tag:<id>` in `file`, turned to the
        /// eye `lift` m over its car, shown while the car is between `from` and `to` m of the camera
        /// on the ground, as the game shows its sprite.
        public struct Tags: Decodable, Equatable {
            public var file: String
            public var from: Double
            public var to: Double
            public var lift: Double
            public var width: Double
            public var height: Double
            /// The game's `d > FIELD_VIEW.tagFrom && d < FIELD_VIEW.tagTo`.
            public func shows(distance d: Double) -> Bool { d > from && d < to }
            /// The node that holds a rival's tag.
            public static func node(_ id: String) -> String { "tag:\(id)" }
        }
        public struct Cell: Decodable {
            public var file: String
            /// The bottle's node for each type of cell ("boost", "gold").
            public var types: [String]
            /// The bottle's origin over the road (m), its slow float (m) and turn (rad/s by type).
            public var hover: Double
            public var bob: Double
            public var spin: [String: Double]
            /// pickups-view.js update(): the float's rate (rad/s, each cell's phase its id) and the
            /// turn's phase a cell (times its id); the fly-up when a cell is taken (`fly` s: it turns
            /// `flySpin` rad more, rises `flyLift` m, swells by `flySwell` and shrinks away) and the pop
            /// when it comes back (`pop` s: to `popPeak` of its size `popTurn` of the way, then to 1).
            public var bobRate: Double
            public var spinPhase: Double
            public var fly: Double
            public var flySpin: Double
            public var flyLift: Double
            public var flySwell: Double
            public var pop: Double
            public var popPeak: Double
            public var popTurn: Double
            /// The far cue (glowMaterial and glowGeometry): a beam over each cell and a ring on the road.
            public var glow: Glow?

            public struct Glow: Decodable {
                /// The beam, its core and the ring (nodes "beam", "core", "ring"), each one quad as the game builds it.
                public var file: String
                /// The game's picture of them, one byte of alpha a texel, top row first (the beam's in its left half, the ring's in its right).
                public var picture: Picture
                /// Each type's light (linear; over 1: the game adds it to what is behind).
                public var colour: [String: [Double]]
                /// The beam fades in from `near` to `far` metres from the eye.
                public var near: Double
                public var far: Double
                /// The ring's glow: (pulseBase + pulseSwing * sin(seconds * pulse + x * pulseX + z * pulseZ)) * ringGain.
                public var pulse: Double
                public var ringGain: Double
                public var pulseBase: Double
                public var pulseSwing: Double
                public var pulseX: Double
                public var pulseZ: Double
                /// The beam's core: clamp(colour * coreShade + coreLift) laid over the sky at min(1, alpha * fade) * coreAlpha.
                public var coreAlpha: Double
                public var coreShade: Double
                public var coreLift: Double
                /// Where the game stands each cell's ring (and the foot of its beam): on the road, tilted to its slope; the gold cell's larger.
                public var rings: [Ring]

                public struct Picture: Decodable {
                    public var file: String
                    public var width: Int
                    public var height: Int
                }
                public struct Ring: Decodable {
                    public var id: Int
                    public var position: [Double]
                    public var turn: [Double]
                    public var scale: Double
                }
            }
        }
        public struct Gate: Decodable {
            public var file: String
            public var s: Double
        }
        /// One of the course list's other courses (slice.courses): its own gate at its line and its
        /// cells' rings on its road (race/index.js: each course its own gate; its cells' ids count from
        /// 0 as the opening's do, so a course's rings are its own list).
        public struct Course: Decodable {
            public var course: String
            public var gate: Gate
            public var rings: [Cell.Glow.Ring]
        }
        /// The waypoints' quads (nodes "gate-next", "gate-later" and "board"): the app stands a copy at
        /// each place DriveCore.race.arrows names.
        public struct Arrows: Decodable {
            public var file: String
        }
        /// The ghost car of the player's best run (waterfront/ghost/view.js): the game's sedan in one
        /// see-through pale material (`file`, made so by the export), casting no shadow, drawn while
        /// it is within `hide` m of the camera on the ground; its name tag, drawn on the device from
        /// the game's canvas recipe (`tag`), between `tagFrom` and `tagTo` m; and the colours of the
        /// line under the race's status (ghost/index.js STYLE).
        public struct Ghost: Decodable, Equatable {
            /// The game's canvas (ghost/view.js tagTexture), in its pixels: a band across it, a bar at
            /// its left in the ghost's colour, and the label in a 600-weight system font, its middle on
            /// `textY`, from `textX`, squeezed to fit `textMax` as the canvas's fillText does. The
            /// sprite is `width` by `height` m, its centre `lift` m over the car.
            public struct Tag: Decodable, Equatable {
                public var canvas: [Int]
                public var band: [Double]
                public var bandColour: [Double]
                public var bar: [Double]
                public var barColour: String
                public var textX: Double
                public var textY: Double
                public var textMax: Double
                public var textSize: Double
                public var textWeight: Int
                public var textColour: String
                public var width: Double
                public var height: Double
                public var lift: Double
            }
            /// The line's pill: its words' colour as it is, and with the player ahead of the ghost or
            /// behind it; its fill, and its edge (the words' colour at `edgeAlpha`).
            public struct Line: Decodable, Equatable {
                public var colour: String
                public var ahead: String
                public var behind: String
                public var fill: String
                public var fillAlpha: Double
                public var edgeAlpha: Double
                public func colour(tone: String?) -> String { tone == "ahead" ? ahead : tone == "behind" ? behind : colour }
            }
            public var file: String
            public var source: String
            public var triangles: Int
            /// GHOST_VIEW.near: no ghost nearer the eye than this (none in a scene from before it).
            public var near: Double?
            public var hide: Double
            public var tagFrom: Double
            public var tagTo: Double
            public var tag: Tag
            public var line: Line
            /// The game's `group.visible = loaded && d > GHOST_VIEW.near && d < GHOST_VIEW.hide`, on the ground:
            /// never a ghost inside the player's own car, on the grid or level with it.
            public func shows(distance d: Double) -> Bool {
                let nearest: Double = near ?? 0
                return d > nearest && d < hide
            }
            /// The game's `tag.visible = loaded && d > GHOST_VIEW.tagFrom && d < GHOST_VIEW.tagTo`.
            public func tagShows(distance d: Double) -> Bool { d > tagFrom && d < tagTo }
        }
        /// The opening race's fans (waterfront/race/fans-view.js draws them with park-life's
        /// Figures): `file` holds one node a shape of Figures (`parts`, by name: FanPart), coloured
        /// by the game's vertex colours as texels of one small palette picture, white in
        /// `roughness` (hair in `hairRoughness`); each piece takes its look's colour as a tint, as
        /// the game's instance colour multiplies the vertex colours. `record` is the cast
        /// (FansRecord), which the drive core poses.
        public struct Fans: Decodable, Equatable {
            public var file: String
            public var source: String
            public var record: String
            public var parts: [String]
            public var roughness: Double
            public var hairRoughness: Double
            public var tints: Int
            public var triangles: [String: Int]
        }
        public var rivals: [Rival]
        public var rivalView: RivalView?
        public var tags: Tags?
        public var cell: Cell?
        public var gate: Gate?
        /// The course list's other courses' gates and rings (nil in a scene made before them).
        public var courses: [Course]?
        public var arrows: Arrows?
        public var ghost: Ghost?
        public var fans: Fans?
    }
    /// The kerb-parked cars as drawn (export-scene.mjs): for each of the game's car families the
    /// drive core parks, the game's own model at its distance tiers (the close-up one where the
    /// family has it), in the finish the game gives parked cars. Every car of a family is drawn from these; `paint` names the
    /// parts of the model's one node that take a car's own colour (ParkedPaint).
    public struct Parked: Decodable {
        public struct Tier: Decodable, Equatable {
            public var file: String
            public var source: String
            public var triangles: Int
            public var paint: [Int]
        }
        public struct Model: Decodable, Equatable {
            /// The close-up model, drawn within 25 m, where the family has one (the game's
            /// family-models.js vehicleFamilyTiers draws the middle model there otherwise).
            public var near: Tier?
            public var mid: Tier
            public var far: Tier
            /// The model for a car at a distance tier (ParkedView: 0 near, 1 middle, 2 far).
            public func drawn(at tier: Int) -> Tier { tier >= 2 ? far : tier <= 0 ? (near ?? mid) : mid }
            /// Every tier's model the scene has, the close-up one first where there is one.
            public var tiers: [Tier] { [near, mid, far].compactMap { $0 } }
        }
        /// How many cars the drive core parks on this scene's slice.
        public var cars: Int
        /// By the game's car family id (ParkedInfo.Car.model).
        public var models: [String: Model]
    }
    /// The neighbourhood's kerb cars drawn whole (export-scene.mjs): for each body of the game's
    /// kit, the fleet model the game draws the nearest kerb cars from (street-life/real-cars.js),
    /// which is the family's middle model in the parked finish, so the parked fleet's own file.
    /// `paint` names the parts that take a car's colour; `length`, `width` and `low` are the
    /// model's own size, m, and how far under its origin it reaches (KerbInfo.Whole.scale and
    /// DrivePose.wholeCarMatrix use them).
    public struct Kerb: Decodable {
        public struct Model: Decodable, Equatable {
            public var file: String
            public var source: String
            public var triangles: Int
            public var paint: [Int]
            public var length: Double
            public var width: Double
            public var low: Double
        }
        /// By kit body (KerbInfo.Car.type).
        public var models: [String: Model]
    }
    /// The moving traffic's models (export-scene.mjs): for each of the game's car families in the
    /// traffic, the family's close-up model (where it has one) and middle model with their nodes
    /// kept, so that the wheels turn and the paint parts take each car's colour, and the far model
    /// the parked fleet draws. `tail`: the stop lamps' lenses, which the game lights while a car
    /// brakes or stands (TrafficCar.lamp says how brightly).
    public struct Traffic: Decodable {
        /// A part that is paint: the node's name in the file, and the part's place in that node.
        /// `shade`: where the part is one of the paint's darker levels, its own colour (linear),
        /// the game's vertex colours on the paint, which the car's colour goes over (three
        /// multiplies the two); none where the paint is white under the car's colour.
        public struct Paint: Decodable, Equatable {
            public var node: String
            public var part: Int
            public var shade: [Double]?
        }
        public struct Tier: Decodable {
            public var file: String
            public var source: String
            public var triangles: Int
            public var paint: [Paint]
            /// The parts that are stop lamp lenses (the game's `light_taillight` material); none in
            /// the lightest far models, which have no lamps of their own.
            public var tail: [Paint]?
            /// The wheels to turn, by their nodes (none in a far model: it is one mesh).
            public var wheels: [Cab.Wheel]
        }
        public struct Model: Decodable {
            /// The close-up model, drawn within 25 m, where the family has one (the game's
            /// family-models.js vehicleFamilyTiers draws the middle model there otherwise).
            public var near: Tier?
            public var mid: Tier
            public var far: Tier
            /// The model for a car at a distance tier (TrafficCar.tier: 0 near, 1 middle, 2 far).
            public func drawn(at tier: Int) -> Tier { tier >= 2 ? far : tier <= 0 ? (near ?? mid) : mid }
            /// Every tier's model the scene has, the close-up one first where there is one.
            public var tiers: [Tier] { [near, mid, far].compactMap { $0 } }
            /// Where the game's fleet lighting finds the family's lamps (LampGlow.Anchor), the same for
            /// every tier; nil in a scene exported before the lamps' flares.
            public var lamps: LampGlow.Anchors?
        }
        /// How many cars the drive core's traffic has on this scene's slice.
        public var cars: Int
        /// The numbers of the game's traffic view, as the core applies them.
        public var view: TrafficInfo.View
        /// By the game's car family id (TrafficInfo.Car.model).
        public var models: [String: Model]
        /// The soft flare round a car's lit lamps (LampGlow); nil in a scene exported before it.
        public var glow: LampGlow?
    }
    /// The figures of the people on the pavements (export-scene.mjs): the file of the game's
    /// humanoid figure's frames (FigureFile) for the body shapes the people have, and the
    /// figure's material as the game makes it. Who is in sight and what each plays is the drive's
    /// (PersonInSight); how each looks is the drive's too (PeopleInfo).
    public struct People: Decodable {
        public struct Level: Decodable, Equatable {
            public var lod: Int
            public var vertices: Int
            public var triangles: Int
        }
        public struct Finish: Decodable, Equatable {
            public var roughness: Double
            public var metallic: Double
        }
        public var file: String
        public var model: String
        /// The body shapes the file has, by the game's names (PeopleInfo.shapes).
        public var shapes: [String]
        public var slots: [String]
        public var clips: [FigureFile.Clip]
        public var frames: Int
        public var lods: [Level]
        public var material: Finish
    }
    /// The promenade's animals (export-scene.mjs exportAnimals): the dog and the pigeon as the web
    /// game's view merges them to draw (waterfront/promenade/view.js), in `file`: each kind's
    /// standing shape (`stand`) and its keys at full weight (`keys`: the dog's trot, the pigeon's
    /// peck), coloured by the game's material colours as texels of one small palette picture; a
    /// dog's first part is its coat, which takes the dog's coat colour (`coatTints`, sRGB) as a
    /// tint, as the game's instance colour multiplies the coat. Where each is and its pose is the
    /// drive's (AnimalInSight); AnimalShape makes its poses.
    public struct Animals: Decodable {
        public struct Shape: Decodable, Equatable {
            public var stand: String
            public var keys: [String]
            /// Corners of each part.
            public var vertices: [Int]
            public var triangles: Int
            public var roughness: Double
            public var metalness: Double
            /// A dog's: the part that is its coat.
            public var coat: Int?
            /// A dog's: the ground its trot covers in a cycle (metres; the model's root extra).
            public var strideM: Double?
            /// A dog's: its coats' colours ("#rrggbb", sRGB), by AnimalInSight.coat.
            public var coatTints: [String]?
        }
        public var file: String
        public var source: String
        public var colours: Int
        public var dog: Shape
        public var pigeon: Shape
    }
    /// Nil in a scene exported before the animals, or without the people's figures.
    public var animals: Animals?
    /// The Bay's boats (export-scene.mjs exportBoats): the shapes the web game's boats.js builds
    /// (the ferry, also the catamaran at the Ferry Building's float; the container ship; the
    /// sloop, with its sails on either tack; the motor launch), a node each, every face coloured
    /// by a texel of one palette picture. Where each boat floats is the drive's (BoatInSight).
    public struct Boats: Decodable {
        public struct Mesh: Decodable, Equatable {
            public var vertices: Int
            public var triangles: Int
            public var roughness: Double
            public var metalness: Double
            public var doubleSided: Bool
        }
        public struct Sails: Decodable, Equatable {
            public var port: String
            public var starboard: String
        }
        public var file: String
        public var source: String
        public var colours: Int
        /// The node that draws each kind, by BoatKind's raw value ("0": "ferry", …).
        public var kinds: [String: String]
        /// The lane number the drive gives the float's catamaran.
        public var docked: Int
        public var sails: Sails
        /// Each node's corners, triangles and finish, by name.
        public var meshes: [String: Mesh]
    }
    /// Nil in a scene exported before the boats.
    public var boats: Boats?
    /// The game's electric air taxis (export-scene.mjs exportAirTaxis: waterfront/air-taxis/model.js
    /// buildFleet's own shapes): the bodies by livery and detail, the navigation lamps (unlit) and
    /// one propeller disc (its turning picture, unlit and see-through) with where the six stand.
    /// Where each aircraft flies, and which it shows, comes from the drive (AirTaxiInSight).
    public struct AirTaxis: Decodable {
        public struct Mesh: Decodable, Equatable {
            public var vertices: Int
            public var triangles: Int
        }
        public struct Paint: Decodable, Equatable {
            public var roughness: Double
            public var metalness: Double
        }
        public var file: String
        public var source: String
        public var colours: Int
        /// The body nodes by livery: [far, near] each.
        public var bodies: [[String]]
        public var lamps: String
        public var prop: String
        /// Each propeller disc's centre on the aircraft, in its model's frame (metres).
        public var propCentres: [[Double]]
        public var paint: Paint
        public var meshes: [String: Mesh]
    }
    /// Nil in a scene exported before the air taxis.
    public var airTaxis: AirTaxis?
    /// The park's figures (export-scene.mjs exportParkLife): the shapes the web game's park life
    /// draws its people, dogs and ducks from (waterfront/park-life/figures.js: a head, three hair
    /// styles, torso, hips, skirt, limb, ball, shoe, skate boot and cone), a node each in `file`
    /// with its vertex colours, in the game's figure finish or, for the hair, its hair finish.
    /// Where each part is and its colour are the drive's (ParkLifeInfo, DriveCore.parkLifePoses).
    public struct ParkLife: Decodable {
        public struct Shape: Decodable, Equatable {
            public var node: String
            /// 0 the figure finish, 1 the hair's.
            public var material: Int
            public var vertices: Int
            public var triangles: Int
        }
        public var file: String
        public var source: String
        /// The shapes in the order a part names them (ParkLifeInfo.shapes).
        public var shapes: [String]
        /// Those drawn in the hair finish.
        public var hair: [String]
        /// The numbers a part takes in the drive's poses.
        public var part: Int
        public var nodes: [String: Shape]
        /// The groups' props (export-scene.mjs exportParkProps: the game's props.js Props), in the
        /// same file: each kind's node, its finish (0 the props', 1 the glow's, 2 the bubbles',
        /// 3 the chart board's, 4 the strings': the file's materials from `firstMaterial` on) and its tints.
        public struct Props: Decodable {
            public struct Chart: Decodable { public var image: String; public var sha256: String }
            public var source: String
            /// The kinds in the order a prop names them (ParkLifeInfo.props).
            public var kinds: [String]
            /// The numbers a prop takes in the drive's poses.
            public var part: Int
            public var firstMaterial: Int
            /// Each kind's tints (linear), in the order a prop's tint picks them.
            public var tints: [String: [[Double]]]
            public var nodes: [String: Shape]
            public var chart: Chart?
        }
        public var props: Props?
    }
    /// Nil in a scene exported before the park's figures.
    public var parkLife: ParkLife?
    /// Marina Green's kites (export-scene.mjs exportKites: the web game's marina-boulevard/index.js
    /// createKites, its own kite shapes and stakes): `pieces` as the park's props are listed, each
    /// kite's shape, a tail's ribbon piece, a line's cord and the stakes in `file`, in the cloth's,
    /// the stakes' and the lines' finishes. Where each piece is comes from the drive
    /// (DriveCore.kitePoses), as the props' do.
    public struct Kites: Decodable {
        public var file: String
        public var source: String
        public var pieces: ParkLife.Props
    }
    /// Nil in a scene exported before the kites.
    public var kites: Kites?
    /// The Marina trail's riders on their bikes (export-scene.mjs exportTrailLife: the web game's
    /// waterfront/marina-trail view.js and bikes.js): the drive core's record (`core`, handed to it
    /// whole), the bikes' parts (`bikes`: each frame paint, the wheel, cranks, pedal, each helmet and
    /// the contact shadow, in the bike's frame), each rider's body (`bodies`: its mesh and skin,
    /// node `node`) and their pedalling keys (`pedal`, TrailPedalFile); `parts` where the moving
    /// parts turn in the bike. Where each bike is and how it moves comes from the drive (TrailBike).
    public struct TrailLife: Decodable {
        public struct Body: Decodable, Equatable {
            public var file: String
            public var skin: String
            public var source: String
            public var joints: Int
            public var triangles: Int
        }
        public struct Pedals: Decodable, Equatable {
            /// A pedal's distance either side of the frame, the cranks' axle height and place along the bike, the cranks' length.
            public var pedalSide: Double
            public var crankY: Double
            public var pedalZ: Double
            public var crankRadius: Double
        }
        public struct Parts: Decodable, Equatable {
            /// Each wheel's centre (front, back) and the cranks' axle, in the bike's frame.
            public var wheels: [[Double]]
            public var cranks: [Double]
            public var pedals: Pedals
        }
        public var core: String
        public var bikes: String
        public var pedal: String
        public var node: String
        public var pool: Int
        public var riders: Int
        public var frames: [String]
        public var helmets: [String]
        public var wheel: String
        public var cranks: String
        public var pedalNode: String
        public var shadow: String
        public var parts: Parts
        public var bodies: [Body]
        /// The two kite fliers' kites beside the trail (view.js createKites): each kite's shape and a
        /// piece of a line, listed as the Green's kites are; where each flies is the drive's
        /// (DriveCore.trailKitePoses). Nil in a scene exported before them.
        public var kites: Kites?
    }
    /// Nil in a scene exported before the trail's riders.
    public var trailLife: TrailLife?
    /// The grass blades near the cab (GrassBlades.swift); nil in a scene exported before them.
    public var grass: Grass?
    /// The coastal lawns' darker thatch among those blades (ThatchShade.swift); nil in a scene exported before it.
    public var thatch: Thatch?
    /// The public art beside the course (export-scene.mjs exportPublicArt: main.js's createPublicArt
    /// made on the whole city, waterfront/public-art): the Promenade Ribbon's paving and glass as
    /// index.js drapes them (in the city's metres), Coralee's and Got Framed's near and far models,
    /// and those of each work of the city's art loop within the drive's sight, each piece's models
    /// about its origin. Which model of each shows comes from the drive (ArtLevel).
    public struct PublicArt: Decodable {
        public struct Item: Decodable, Equatable {
            public var id: String
            /// Where its group stands (metres) and its turn about +y (radians), as the game places it.
            public var position: [Double]
            public var yaw: Double
            /// The nodes of its near model and of its far model (the ribbon has no far model).
            public var near: [String]
            public var far: [String]
        }
        public struct Mesh: Decodable, Equatable {
            public var vertices: Int
            public var triangles: Int
        }
        public var file: String
        public var source: String
        public var colours: Int
        /// The pieces, in the order the drive gives their levels.
        public var items: [Item]
        public var meshes: [String: Mesh]
    }
    /// Nil in a scene exported before the public art.
    public var publicArt: PublicArt?
    /// The work zone's cones (export-scene.mjs): the game's cone model (waterfront/roadside.js
    /// draws one for each of its three cones). Where each cone is comes from the drive (ConePose).
    public struct Cones: Decodable {
        public var file: String
        public var source: String
        /// How many cones the drive core stands.
        public var count: Int
        public var triangles: Int
    }
    /// The trash a struck litter bin spills (export-scene.mjs exportSpill: waterfront/knockables/
    /// spill-view.js's own shapes and looks), a node of `file` for each of `kinds`, standing on its
    /// base. Where each piece lies is the drive's ("spill" events, SpillPieces). The game keeps at
    /// most `most` pieces about at once.
    public struct Spill: Decodable {
        public var file: String
        public var source: String
        public var kinds: [String]
        public var most: Int
        public var triangles: [Int]
    }
    /// The Marina run club's things (export-scene.mjs exportRunClub: waterfront/marina-trail/run-club.js
    /// and the coffee truck's model), each a node of `file` about its own base, already turned as it
    /// stands. `things` stand at their places until the drive's "knock" events for their keys say where
    /// they lie; the towel and bottles stand at the bench's foot until the bench (`hiddenBy`) is knocked.
    public struct RunClub: Decodable {
        public struct Thing: Decodable {
            public var node: String
            public var key: String
            public var x: Double
            public var y: Double
            public var z: Double
        }
        public struct Towel: Decodable {
            public var node: String
            public var x: Double
            public var y: Double
            public var z: Double
            public var hiddenBy: String
        }
        public var file: String
        public var source: String
        public var things: [Thing]
        public var towel: Towel
        public var triangles: [String: Int]
    }
    /// Nil in a scene exported before the run club's things.
    public var runClub: RunClub?
    /// A taxi shift's stop (export-scene.mjs exportFareMarks): the shapes of the web game's own fare
    /// marker (waterfront/markers.js), each piece a node `<piece>-<kind>` in the pickup's colour and
    /// in the drop's, and the stand-in rider; each with its own first turn in it, so FareMarkPose
    /// places it. Unlit and see-through but the stand-in rider. The pool of light, the curtain and
    /// the beam carry a picture of the game's shader in their alpha; the beam is a strip the app
    /// turns to the eye (`facing`).
    public struct Fare: Decodable {
        public struct Picture: Decodable, Equatable {
            public var width: Int
            public var height: Int
        }
        public var file: String
        public var source: String
        public var kinds: [String]
        public var pieces: [String]
        /// The stand-in rider's node.
        public var rider: String
        /// The pieces turned to the eye about the vertical (FareMarkPose's `eye`).
        public var facing: [String]?
        /// The shaded pieces' pictures, by piece.
        public var pictures: [String: Picture]?
        /// By piece (one kind's), and the stand-in rider's.
        public var triangles: [String: Int]
    }
    public var fare: Fare?
    /// The playground's markers (export-scene.mjs exportPlayground: waterfront/playground/view.js's
    /// own pieces): for each kind of thing to do on the drive, its light beam and ring (`beam-<kind>`,
    /// `ring-<kind>`; standing on the marker's foot, the ring laid flat and lifted), the run's target
    /// (`target-beam`, `target-ring`) and each marker's badge, the picture the game paints on a 1 by
    /// 1 m quad standing on its foot (`badges`: marker id -> node). A beam is a strip as wide as the
    /// game's cylinder with the game's beam shader's light in its picture's alpha, which the app turns
    /// to the eye about the vertical (`facing`). Unlit and see-through with whole alpha: `opacity` and
    /// `target` give each ring's, as the game paints it (a ring's pulses and a beam's strength:
    /// PlaygroundMarks).
    public struct Playground: Decodable {
        public struct Opacity: Decodable {
            public var ring: Double
        }
        public struct Picture: Decodable {
            public var width: Int
            public var height: Int
        }
        public var file: String
        public var source: String
        public var kinds: [String]
        public var pieces: [String]
        public var opacity: Opacity
        public var target: Opacity
        public var facing: [String]
        public var picture: Picture
        public var badges: [String: String]
        public var triangles: [String: Int]
    }
    public var playground: Playground?
    /// The cover of a change of place ("Start now" from the list after a race; export-scene.mjs hopCover over
    /// waterfront/playground/hop.js): the start's poster (`poster`, `size` in pixels), the background round it,
    /// the place's name (`text`, `weight`) and the line of what ended (`small`) at its foot over a shade from
    /// `shade.from` of its height down, and the thin bar (`bar.height` px, its track's white at `bar.track`)
    /// whose stripe (`width` of the bar) slides `travel` of its own width in `seconds`, to and fro. It fades in
    /// `fade` s. When it stands is the drive's (PlaygroundText.hop).
    public struct Hop: Decodable {
        public struct Shade: Decodable {
            public var from: Double
            public var colour: [Double]
            public var alpha: Double
        }
        public struct Bar: Decodable {
            public var colour: String
            public var width: Double
            public var seconds: Double
            public var travel: Double
            public var height: Double
            public var track: Double
        }
        public var poster: String
        public var source: String
        public var size: [Int]
        public var fade: Double
        public var background: String
        public var text: String
        public var small: String
        public var weight: Int
        public var shade: Shade
        public var bar: Bar
    }
    public var hop: Hop?
    /// The F line's streetcar (export-scene.mjs exportStreetcar): the web game's own procedural PCC car
    /// (waterfront/streetcar/model.js buildCarParts, its colours on one palette picture), in the car's
    /// frame (forward -z, the origin on the rail top under its middle): nodes `body`, `cabin` (its
    /// furnishings, drawn only near the viewer), `door` (one folding leaf, its hinge at the origin; the
    /// app places one for each jamb of `doors`) and a sign for each leg (`sign.nodes`).
    public struct Streetcars: Decodable {
        public struct Sign: Decodable {
            /// Its height and its distance from the middle along the car (model.js signY, signZ), its size.
            public var y: Double
            public var z: Double
            public var size: [Double]
            /// The sign's node for each leg (StreetcarInfo.Leg.id).
            public var nodes: [String: String]
        }
        public var file: String
        public var source: String
        public var halfWidth: Double
        /// model.js DOORS: each door's jambs along the car and its side, [z0, z1, side].
        public var doors: [[Double]]
        public var sign: Sign
        public var colours: Int
        public var triangles: [String: Int]
        /// The Fisherman's Wharf loop's cars (since Dec 30), as wharf-streetcar/index.js builds them:
        /// this model without its cabin, the body's glass part (`glassPart`) at the loop's own
        /// opacity, and the sign `sign` (a key of `sign.nodes`). Nil in a scene made before them.
        public struct Wharf: Decodable {
            public var source: String
            public var cabin: Bool
            public var glassPart: Int
            public var glassOpacity: Double
            public var sign: String
        }
        public var wharf: Wharf?
    }
    public var streetcars: Streetcars?
    /// The Powell–Hyde cable cars (export-scene.mjs exportCableCars): the web game's own line as
    /// waterfront/cable-car/index.js builds it on the whole city's ground, its colours on one
    /// palette picture: the track in the world's coordinates cut into squares of `track.cell` m
    /// (`track.nodes`), each table's deck in its own frame (placed at the table's x, y, z and turned
    /// by the crew rows' deck heading), and in the car's frame (forward -z) the whole car (`near`),
    /// its two route boards (model.js boardTexture's pictures, captured from the game's canvas) and
    /// the far car; and the two figures (`stand`, `sit`), each with its clothes and its skin parts,
    /// tinted by `colours` (linear light; the last clothes colour is the crew's uniform).
    public struct CableCars: Decodable {
        public struct Track: Decodable {
            public var cell: Double
            public var nodes: [String]
        }
        public struct Table: Decodable {
            public var id: String
            public var node: String
            public var x: Double
            public var y: Double
            public var z: Double
        }
        public struct Nodes: Decodable {
            public var near: String
            public var far: String
            /// The board node of each leg: `outbound` (Hyde & Beach ahead), `inbound` (Powell & Market).
            public var boards: [String: String]
            public var stand: String
            public var sit: String
        }
        public struct Colours: Decodable {
            public var clothes: [[Double]]
            public var skin: [[Double]]
        }
        public var file: String
        public var source: String
        public var track: Track
        public var tables: [Table]
        public var nodes: Nodes
        public var colours: Colours
        public var triangles: [String: Int]
    }
    public var cableCars: CableCars?
    /// The fare's rider seated beside the driver while aboard (export-scene.mjs exportRiders): each
    /// body the web game can seat (waterfront/occupants RIDER_FILES), seated by the game's own code
    /// in the cab's curbside `seat`, in the cab's frame (a child of the cab's sprung body at no
    /// offset), one file a body with its node `node`; and which body each look wears (`byLook`, by
    /// the place in DriveCore.peopleInfo().looks: the game's riderFileFor of the person's id).
    /// Each file also has the body as the F line's cabin poses it (`streetcar`: its two nodes).
    public struct Rider: Decodable {
        public struct Body: Decodable {
            /// The body as the cabin poses it: triangles seated and standing, the hair's top over
            /// the floor seated and the body's height standing (m).
            public struct InCar: Decodable {
                public var triangles: [String: Int]
                public var headTop: Double
                public var height: Double
            }
            public var file: String
            /// The body's skin for node `node` (visionos/tools/fcskin.mjs: SkinFile), so that its
            /// head can turn as the game's seated rider looks about; nil in a scene exported before it.
            public var skin: String?
            public var source: String
            public var triangles: Int
            public var streetcar: InCar?
        }
        /// The F line's riders (waterfront/streetcar/cabin/pose.mjs): the nodes of each body's file
        /// seated in the seat's frame (the floor at 0, facing -z, the cushion's front edge at z 0)
        /// and standing (the soles at 0 between the feet, facing -z).
        public struct InCars: Decodable {
            public struct Nodes: Decodable {
                public var seated: String
                public var standing: String
            }
            public var source: String
            public var nodes: Nodes
        }
        /// The game's seated rider looking about (waterfront/occupants/seat-pose.mjs pose, read from
        /// its line by game-occupants.mjs riderLook): the head's turn (rad) `t` seconds after the
        /// rider sat is `offset` plus the sum of size * sin(t * rate + phase), `terms` [size, rate, phase].
        public struct Look: Decodable {
            public var source: String
            public var terms: [[Double]]
            public var offset: Double

            /// The head's turn (rad) `t` seconds after the rider sat.
            public func angle(at t: Double) -> Double {
                terms.reduce(offset) { sum, term in term.count == 3 ? sum + term[0] * sin(t * term[1] + term[2]) : sum }
            }
        }
        public var source: String
        public var seat: String
        public var node: String
        public var bodies: [Body]
        public var byLook: [Int]
        /// Nil in a scene exported before the F line's riders.
        public var streetcar: InCars?
        /// Nil in a scene exported before the rider looked about.
        public var look: Look?
    }
    public var rider: Rider?
    /// The people nearest the cab as the game's skinned crowd bodies (export-scene.mjs
    /// exportNearBodies: waterfront/promenade/view.js's near tier). The bodies are the riders'
    /// (`node` of each `file`, skinned by `skin`), then the joggers' runner bodies (the view's
    /// runners: promenade/runners, each `runner-<id>.fcm` with its own node), then the crowd's
    /// bodies the riders leave out, which Marina Green's visitors wear (`visitor-<id>.fcm`, made as
    /// a runner's), the clips' keyframes
    /// are `file` (NearClipFile, its bodies in the same order) and `core` is the record the drive
    /// core takes (DriveCore.nearPeople). Nil in a scene exported before them, or without people.
    public struct NearBodies: Decodable {
        public struct Body: Decodable {
            public var file: String
            public var skin: String
            public var source: String
            /// The body's node in its file where it is not the riders' `node` (a runner's; nil for a rider's body).
            public var node: String?
            /// One of the crowd's bodies: its own height as park-life/near-bodies.js load() measures it
            /// (its Box3), which scales a figure crowd's person wearing it (CrowdBodyPose); nil for a runner's.
            public var height: Double?
        }
        public struct Feet: Decodable {
            /// HumanFeet's CLEARANCE_M and MAX_CORRECTION_M.
            public var clearance: Double
            public var most: Double
        }
        public var source: String
        public var file: String
        public var core: String
        public var node: String
        /// view.js's NEAR_CAP, NEAR_M and NEAR_KEEP_M.
        public var cap: Int
        public var nearM: Double
        public var keepM: Double
        public var feet: Feet
        public var bodies: [Body]
        public var tracks: Int
        public var keys: Int
        /// The canvas totes some of them carry (export-scene.mjs exportTotes: market-bags.js's sewn
        /// bag as the game makes it, split by its sewn colours), a node for each tote colour.
        public struct Totes: Decodable {
            public var file: String
            public var source: String
            /// `tote:<k>`, one for each of NearTote.colours, the bag's own colours times that tote's.
            public var nodes: [String]
            public var colours: [String]
            /// The size each colour's ids get (market-bags.js `.93+(w.id%5)*.025`).
            public var scales: [Double]
            public var cant: Double
            public var triangles: Int
            /// How many of the bodies have a grip bone in each hand.
            public var gripped: Int
        }
        public var totes: Totes?
        /// The phone one who films a car going by fast holds up (export-scene.mjs exportPhone:
        /// view.js's own phones, a dark slab with its screen lit toward its owner), node `phone`.
        public struct Phone: Decodable {
            public var file: String
            public var source: String
            public var node: String
            /// The box's width, height and depth (m).
            public var size: [Double]
            /// Which way the lit screen faces in the phone's own frame.
            public var screen: [Double]?
            public var triangles: Int
            /// How many of the bodies have both arms (gestures.mjs's rig).
            public var armed: Int
        }
        public var phone: Phone?
    }
    public var nearBodies: NearBodies?
    /// The fare's rider getting into and out of the cab (export-scene.mjs exportBoarding:
    /// waterfront/boarding on the bodies the game seats): `file` is the record the drive core takes
    /// (DriveCore.boarding), its bodies the riders' (`rider.bodies`, each posed through its skin),
    /// `row`, `joint` and `modes` the shape of what the core gives back (BoardingPose). Nil in a
    /// scene exported before it, or without people.
    public struct Boarding: Decodable {
        public var source: String
        public var file: String
        public var row: [String]
        public var joint: Int
        public var modes: [String]
        public var bodies: Int
    }
    public var boarding: Boarding?
    /// The side streets' kerbs (export-scene.mjs exportSideCurbs): one node a chunk of the game's
    /// stream with strips (waterfront/neighborhood-curbs.mjs, `chunkM` squares), named by the game's
    /// key "cx,cz", for every chunk the stream can put up while the cab is near the course (within
    /// `reachM` of it). A node is drawn while the core's stream has its chunk up (SideCurbView).
    public struct SideCurbs: Decodable {
        public var file: String
        public var source: String
        public var chunkM: Double
        public var reachM: Double
        /// Chunks within reach, and those of them with strips (the file's nodes).
        public var chunks: Int
        public var drawn: Int
        public var strips: Int
    }
    /// Nil in a scene exported before the side streets' kerbs.
    public var sideCurbs: SideCurbs?
    /// The asphalt's saw-cut repair patches, which the game's road shader darkens in near the eye
    /// (waterfront/city/asphalt-wear.mjs; export-scene.mjs road-patches.mjs): see-through black over
    /// the road, cut from its own triangles along the course and the park ride, fading out with the
    /// pixel's footprint by their pictures' own mip levels. One node a square of `chunkM` metres
    /// ("patches:<i>_<j>"), drawn while it is within `drawM` of the cab (the shader shows them only a
    /// few metres off).
    public struct RoadPatches: Decodable {
        public var file: String
        public var source: String
        public var chunkM: Double
        public var drawM: Double
        public var patches: Int
        public var triangles: Int
        /// The middle of the square a node of the file stands for (x, z, game metres), or nil.
        public func chunkCentre(_ name: String) -> SIMD2<Double>? {
            guard name.hasPrefix("patches:") else { return nil }
            let ij = name.dropFirst("patches:".count).split(separator: "_").compactMap { Int($0) }
            guard ij.count == 2 else { return nil }
            return SIMD2((Double(ij[0]) + 0.5) * chunkM, (Double(ij[1]) + 0.5) * chunkM)
        }
    }
    /// Nil in a scene exported before the patches.
    public var roadPatches: RoadPatches?
    /// The land round the bay (export-scene.mjs far-land.mjs): the web game's landform masses
    /// (waterfront/art/landforms.js buildLandGeometry), a node of `file` each, in true metres, wearing
    /// pictures of the game's own land material drawn for each eye of `stations` along the course
    /// (capture-landforms.mjs: one material a mass and eye, `materials` in eye order). FarLandView
    /// places their vertices for the eye as the game's vertex shader places them, with `fit`
    /// (FarLandFit), and blends the pictures of the two eyes either side of the cab.
    public struct FarLand: Decodable {
        public struct Fit: Decodable {
            /// The water's disc's and the land's shares of the far plane, the knee's share of the land's.
            public var water: Double
            public var land: Double
            public var knee: Double
            public var earthRadius: Double
            /// The share of the sky's dome the water reaches (the app's).
            public var skyShare: Double
        }
        public struct Mass: Decodable {
            public var id: String
            public var node: String
            /// "top" (a picture from above) or "palette" (a colour a triangle).
            public var kind: String
            public var materials: [String]
            public var vertices: Int
            public var triangles: Int
            /// Nearest and farthest the mass comes to the eyes along the course, metres across the ground.
            public var nearM: Double
            public var farM: Double
            /// False where the game's shader does not lower the mass by the Earth's curve (the far
            /// city's cells); nil (the land) is lowered.
            public var curve: Bool?
            /// The far city's cell the mass is part of: drawn while the game's skyline picks that cell.
            public var cell: String?
            /// The far city's piece on one of the course's own tiles: drawn only while the app does
            /// not draw that square of the city (scene.json city: `chunk_<i>_<j>`).
            public var chunk: String?
        }
        /// A far cell and its bounds [x0, z0, x1, z1] (manifest.json far: the game's selection reads them).
        public struct Cell: Decodable {
            public var id: String
            public var bbox: [Double]
        }
        /// The game's skyline in street view (far-budget.js STREET_SKYLINE).
        public struct Budget: Decodable {
            public var radius: Double
            public var retainRadius: Double
            public var maxCells: Int
        }
        public var file: String
        public var source: String
        /// The eyes the pictures were drawn for, [x, y, z] each, first to last along the course.
        public var stations: [[Double]]
        public var fit: Fit
        public var weather: String
        public var masses: [Mass]
        /// The far city's cells and how the game picks them (nil for the land round the bay).
        public var cells: [Cell]?
        public var budget: Budget?
    }
    /// Nil in a scene exported before the land round the bay.
    public var farLand: FarLand?
    /// The far city past the course's tiles (export-scene.mjs far-city.mjs), the same kind of
    /// record as the land's: nil in a scene exported before it.
    public var farCity: FarLand?
    /// The bay as the game's water shader draws it (export-scene.mjs, tools/bay-water.mjs bayPack):
    /// its body by the game's distance from the shore in squares round the course (`node` of `file`,
    /// a part a level, at `y`), each level a material that is black, glows with its body times the
    /// wave light picture, reflects with the game's F0 (`specular`) and roughness and wears the
    /// waves' normal picture at uv (x, -z) / `tileM`; `farMaterial` is the far body's, for the disc
    /// past the squares (at `farY`, under them). The bay reflects `sky.image` (the sky in the game's
    /// scene light with its far mirror cap folded in) at the game's level, and its pictures drift with the
    /// look's wind (`driftMps`, x and z). BayWaves works out the disc's place and the drift.
    public struct Bay: Decodable {
        /// `scale`: the picture's light for one unit of the game's scene light (it is the sky in the
        /// game's light before its tone curve, as the game's water mixes it in, with the far mirror cap).
        public struct Sky: Decodable { public var image: String; public var sha256: String; public var scale: Double }
        public var file: String
        public var source: String
        public var node: String
        public var y: Double
        public var farY: Double
        public var farMaterial: String
        public var materials: [String]
        public var tileM: Double
        public var driftMps: [Double]
        public var levels: Int
        public var cellM: Double
        /// [x0, z0, x1, z1], metres: the squares' field.
        public var region: [Double]
        public var rectangles: Int
        public var triangles: Int
        public var roughness: Double
        public var specular: Double
        public var sky: Sky
        /// The surf line along the shore (the game's BAY_FOAM surf at its first frame): `node` of the
        /// file, a square of `cellM` a quad at `y` (just over the body), see-through by the foam's
        /// own picture (a cell of it a square, `texelM` a texel, `levels` mip levels) and glowing in
        /// the game's foam light, `material`. It stands still: the waves' drift is not its.
        public struct Surf: Decodable {
            public var node: String
            public var material: String
            public var squares: Int
            public var triangles: Int
            public var y: Double
            public var texelM: Double
            public var levels: Int
        }
        /// Nil in a scene exported before the surf.
        public var surf: Surf?
        /// The wakes the game's water draws behind its boats (BAY_WAVES and BAY_FOAM): a shape for
        /// each kind of boat at each speed its lanes sail it, a node of the file in the boat's own
        /// frame (x the side, starboard +; z = back - length / 2, the bow toward -z), laid at `y`,
        /// see-through by its cell of the wakes' pictures and glowing in the foam light, `material`.
        /// BoatWakes picks a boat's shape and places it.
        public struct Wakes: Decodable {
            public struct Cell: Decodable {
                public var node: String
                /// BoatKind's raw value.
                public var kind: Int
                /// m/s, as the drive's rows give a boat's (lanes.mjs boatState).
                public var speed: Double
                public var length: Double
                /// How far behind the bow it reaches, metres.
                public var reach: Double
            }
            public var material: String
            public var y: Double
            /// Rows of four quads over the wedge.
            public var bands: Int
            public var triangles: Int
            public var levels: Int
            public var cells: [Cell]
        }
        /// Nil in a scene exported before the wakes.
        public var wakes: Wakes?
    }
    /// Nil in a scene exported before the bay's own water (the bay then one colour, as before Dec 23).
    public var bay: Bay?
    /// The splash where the cab goes into the bay (export-scene.mjs exportWaterSplash): the web
    /// game's two shapes for it (waterfront/water-crash-view.js), the cloud's sphere and the ring of
    /// spray lying flat, each a node of `file` at its own size; WaterSplash places, sizes, colours
    /// and fades the parts made of them.
    public struct WaterSplashShapes: Decodable {
        public var file: String
        public var source: String
        /// The nodes.
        public var sphere: String
        public var ring: String
        public var triangles: [String: Int]
    }
    /// Nil in a scene exported before the water crash.
    public var waterSplash: WaterSplashShapes?
    /// The race's own effects (export-scene.mjs exportRaceFx, from waterfront/race/fx.js and its
    /// views): the flames' cones and their light on the road (nodes of `file`, each part where the
    /// game's flame group puts it), the smoke's billows and the rubber's band as the game paints them
    /// (one byte of alpha a texel, top row first, files of their own), and the numbers its views draw
    /// with. RaceSmoke, RaceRubber, RaceSparks and RaceFlames draw with them.
    public struct RaceFxShapes: Decodable {
        public var file: String
        public var source: String
        public struct Flames: Decodable {
            /// The flames' colours (sRGB hex): the player's, Dax's.
            public var player: String
            public var dax: String
            /// The group's parts in its order: two cones (outer, then white-hot inner) and a halo a
            /// side, then the light on the road; `node` the cone's or the light's node, `core` a cone's
            /// heat (0 outer, 1 inner), `opacity` a halo's or the light's.
            public struct Part: Decodable {
                public var node: String?
                public var kind: String
                public var core: Double?
                public var position: [Double]
                public var scale: [Double]
                public var opacity: Double?
            }
            public var parts: [Part]
        }
        public var flames: Flames
        public struct Picture: Decodable {
            public var file: String
            public var width: Int
            public var height: Int
            public var cells: Int?
        }
        public struct Smoke: Decodable {
            public var shapes: Picture
            /// The smoke's and the spray's colours (sRGB hex), and the share of the sky's light it scatters.
            public var smoke: String
            public var spray: String
            public var scatter: Double
            public struct Near: Decodable { public var own: [Double]; public var other: [Double] }
            public var near: Near
            public struct Zone: Decodable { public var from: Double; public var to: Double; public var side: Double; public var keep: Double }
            public var zone: Zone
            public var along: Double
            public struct Veil: Decodable { public var from: Double; public var to: Double; public var keep: Double }
            public var veil: Veil
            public struct Far: Decodable { public var from: Double; public var to: Double; public var most: Double }
            public var far: Far
            public struct Shade: Decodable { public var core: Double; public var toward: Double; public var side: Double; public var top: Double; public var bottom: Double }
            public var shade: Shade
            public struct DimLift: Decodable { public var elevation: [Double]; public var sunAtLeast: Double; public var alpha: Double; public var glow: Double }
            public var dimLift: DimLift
            public struct Caps: Decodable { public var player: Int; public var dax: Int; public var other: Int }
            public var caps: Caps
        }
        public var smoke: Smoke
        public struct Skid: Decodable {
            public var mark: Picture
            public var count: Int
            public var hold: Double
            public var life: Double
            public var lift: Double
            public var pull: Double
            public var colour: String
            public var opacity: Double
        }
        public var skid: Skid
        public struct Sparks: Decodable {
            public var count: Int
            public var life: Double
            public var perHit: Int
            public var speed: Double
            public var colour: String
        }
        public var sparks: Sparks
        public var smokeFar: Double
    }
    /// Nil in a scene exported before the race's effects.
    public var raceFx: RaceFxShapes?
    public var parked: Parked?
    public var kerb: Kerb?
    public var traffic: Traffic?
    public var people: People?
    public var cones: Cones?
    public var spill: Spill?
    public var race: Race?
    public var format: String
    public var formatVersion: Int
    public var sceneVersion: String
    public var props: [Prop]
    public var audio: Audio
    public var city: City
    public var landmarks: [Landmark]
    public var cab: Cab
    public var atmosphere: Atmosphere
    public var files: [String: String]

    public static func load(_ url: URL) throws -> SceneManifest {
        try JSONDecoder().decode(SceneManifest.self, from: Data(contentsOf: url))
    }

    public var eye: SIMD3<Double> { SIMD3(cab.eye[0], cab.eye[1], cab.eye[2]) }

    /// Unit vector toward the sun in the game's frame (atmosphere.js sunDirection: compass azimuth, elevation).
    public var sunDirection: SIMD3<Float> {
        let a = atmosphere.sun.azimuth * .pi / 180, e = atmosphere.sun.elevation * .pi / 180
        return SIMD3<Float>(Float(sin(a) * cos(e)), Float(sin(e)), Float(-cos(a) * cos(e)))
    }
}

/// visionos/tools/capture-scenery.mjs scenery.json: the street scenery taken from the web game itself
/// (trees, palms, signals, lamps, furniture, facades), baked to world space in square chunks.
public struct SceneryManifest: Decodable {
    public struct Capture: Decodable { public var stationM: Double; public var reachM: Double; public var chunkM: Double; public var complete: Bool }
    /// `corridor`: the stretch of the route the capture ran along (visionos/tools/capture-scenery.mjs corridorKey).
    public struct Slice: Decodable { public var id: String; public var corridor: String }
    public var format: String
    public var formatVersion: Int
    public var slice: Slice
    public var capture: Capture
    public var file: String
    /// Chunks are drawn while their square is within this many metres of the cab.
    public var drawM: Double
    public var chunks: Int
    /// The chunks past the near ones, which hold only the game's far street trees (out to
    /// `capture.treeReachM` off the route): -farTrees NO leaves them out. Absent in a pack captured
    /// before Dec 17 2026.
    public var farTreeChunks: [String]?
    public var materials: Int
    public var images: Int
    public var triangles: Int
    /// The street props (trees, signal poles, signs) the pack draws as the game does, which the game
    /// itself picked out (capture-scenery.mjs asks its knock-over for each prop alone). `drawn`: their
    /// ids; the app leaves their stand-ins out. They are part of their chunk: the chunk's parts
    /// that hold props are a node under the chunk's, "scenery:<i>_<j>:props" (`nodes` of them),
    /// which says which of its triangles are whose (FCMeshFile.Node.Held), so the app can lift one
    /// out and tip it over: `liftable` of them (`triangles` in all; a sign that shares its post and
    /// faces with another is lifted as that one).
    public struct Props: Decodable {
        public var nodes: Int
        public var liftable: Int
        public var triangles: Int
        public var drawn: [String]
    }
    public var props: Props?

    /// The street's furnishings the pack draws where the game stood them (it places them in the code
    /// that draws its scene, so the capture is where they are read): lamp posts, which stop the cab
    /// or go over; the Ferry Building's granite bollards, which stand fast; and the bins, benches
    /// and racks the cab sends sliding. The drive core is given this record whole
    /// (DriveCore.furnish) and runs the game's rules on it; the app only draws what the core's
    /// "topple" and "knock" events say. Lamps and light things are held in their chunk's props
    /// node under their `id`, like the props (`triangles` in all). So are the game's street
    /// furniture kit's bins, benches and racks the pack draws (`kit`, each under its knock key),
    /// which the core has from the slice (its `kit`) and knocks about as the game does.
    public struct Furnishings: Decodable {
        public struct Lamp: Decodable, Equatable { public var id: String; public var x: Double; public var y: Double; public var z: Double; public var style: String }
        public struct Stone: Decodable, Equatable { public var id: String; public var x: Double; public var y: Double; public var z: Double }
        public struct Knockable: Decodable, Equatable { public var id: String; public var x: Double; public var y: Double; public var z: Double; public var kind: String; public var yaw: Double }
        public var lamps: [Lamp]
        public var stones: [Stone]
        public var knockables: [Knockable]
        /// The street furniture kit's things the pack holds (absent in a pack captured before Dec 23 2026).
        public var kit: [Knockable]?
        /// Jefferson Street's crab stands the pack holds apart, under their knock keys (`crab-stand:<i>`:
        /// core/jefferson.mjs; absent in a pack captured before Dec 30 2026).
        public var jefferson: [Knockable]?
        /// The Ferry Plaza market's stall parts the pack holds apart, under their knock keys (`stall:<tent>:<part>`,
        /// promenade/ferry-stalls.js stallSource: each stall's canopy, table, trays and crates, which a car takes apart;
        /// the drive core has them over the people record; absent in a pack captured before Dec 31 2026).
        public var market: [Knockable]?
        /// The bike-share stations' bikes and rows of docks the pack holds apart, under their knock keys
        /// (`bike-share/<station>/<bike>` and `bike-share/<station>`: bike-share-layer.js's items, which a car scatters and
        /// shoves; the drive core places them as the game does; absent in a pack captured before Dec 31 2026).
        public var bikeShare: [Knockable]?
        /// The café patios' sets the pack holds apart, under their knock keys (the patio plan's `key`, such as `hillstone-table-4`:
        /// patio-layer.js's source of the knockables, each set placed on its stone offered whole; the drive core places them as the
        /// game's layer does; absent in a pack captured before Dec 31 2026).
        public var patio: [Knockable]?
        public var triangles: Int
        /// How many the drive core takes from this record (lamps, bollards and light things; the kit's come with the slice).
        public var count: Int { lamps.count + stones.count + knockables.count }
        /// How many of them the app can lift out of the pack's meshes.
        public var liftable: Int {
            // (one list at a time: a sum of five optional counts is past what the compiler type-checks in time)
            let held: [[Knockable]?] = [kit, jefferson, market, bikeShare, patio]
            var n = lamps.count + knockables.count
            for list in held { n += list?.count ?? 0 }
            return n
        }
    }
    public var furnishings: Furnishings?

    /// The street trees the cab can come near (within `bandM` of the drive's ways), each held tree by
    /// tree in its chunk's trees node, "scenery:<i>_<j>:trees" (`nodes` of them), under its prop's id
    /// or its place's ("tree@x,z"), with the record of where it stands and what it is: the app draws
    /// those the game's foliage layer has near and close up from near-trees.fcm, leaving their far
    /// cards out of the node (NearTreesRecord, NearTreePicker). Absent in a pack captured before Dec 18 2026.
    public var nearTrees: NearTreesRecord?

    /// The cars the game's street life parks at the kerbs within reach of the road, as the running
    /// game planned them (its own records). Each is drawn from the game's kit of pieces inside a
    /// node of its own kind under its chunk's, "scenery:<i>_<j>:kerb", or "…:kerb-course" for the
    /// `course` of them the opening race keeps off its street (`nodes` of both), and is held there
    /// under its `id` like a prop (`triangles` in all). The drive core is given this record with
    /// the furnishings (DriveCore.furnish) and runs the game's rules on the cars; the app draws
    /// what the core's "kerb" and "kerbView" events say.
    public struct KerbCars: Decodable {
        /// The game's record of a car: where it stands, `angle` turning its nose to (sin, cos), its
        /// half length and half width `r`, its kit body.
        public struct Car: Decodable, Equatable {
            public var id: String
            public var type: String
            public var x: Double
            public var y: Double
            public var z: Double
            public var angle: Double
            public var pitch: Double
            public var half: Double
            public var r: Double
            public var course: Bool?
        }
        public var nodes: Int
        public var course: Int
        public var triangles: Int
        public var cars: [Car]
    }
    public var kerbCars: KerbCars?

    /// The node names end this way where a chunk's kerb cars are those the opening race keeps off its street.
    public static let courseKerbSuffix = ":kerb-course"

    /// The buildings' relief, the game's details of the buildings near its camera (src/render/
    /// building-character.ts: the nearest 36 within 140 m of their footprints): a node of its own
    /// under each chunk's that has any ("scenery:<i>_<j>:relief", `nodes` of them, `triangles` in
    /// all), which the app draws while the cab is within `nearM` of the chunk's square
    /// (SceneryCulling with that radius). Nil in a pack made before Dec 30 2026, whose relief is
    /// drawn with its chunk.
    public struct Relief: Decodable {
        public var nodes: Int
        public var nearM: Double
        public var triangles: Int
    }
    public var relief: Relief?

    /// The node names end this way where a chunk's node holds the buildings' relief.
    public static let reliefSuffix = ":relief"

    public static func load(_ url: URL) throws -> SceneryManifest {
        try JSONDecoder().decode(SceneryManifest.self, from: Data(contentsOf: url))
    }

    /// The props the pack draws as the game does (they need no stand-in); none for an older pack.
    public var drawnProps: Set<String> { Set(props?.drawn ?? []) }

    /// The centre (x, z, game metres) of a chunk node named "scenery:<i>_<j>".
    public func chunkCentre(_ name: String) -> SIMD2<Double>? {
        guard name.hasPrefix("scenery:") else { return nil }
        let ij = name.dropFirst("scenery:".count).split(separator: "_").compactMap { Int($0) }
        guard ij.count == 2 else { return nil }
        return SIMD2((Double(ij[0]) + 0.5) * capture.chunkM, (Double(ij[1]) + 0.5) * capture.chunkM)
    }
}

/// How a knocked street prop goes over, as the web game draws it (src/render/street-detail.ts
/// stepFallen): about its foot, turning on the level axis across the push, for `seconds`.
public enum PropFall {
    public static let seconds = 0.75
    /// The turn, radians, at `t` (0 standing, 1 down).
    public static func angle(_ t: Double) -> Double {
        let t = min(max(t, 0), 1)
        return 1.49 * t * (0.35 + 0.65 * t)
    }
}

/// How a street lamp the cab broke goes over, as the web game draws it (waterfront/falling-lamps.js):
/// about its foot, turning on the level axis across the push, slowly at first and ever faster
/// (0.60 rad/s and 2.25 rad/s² more each second), until it lies at 0.49 of a half turn.
public enum LampFall {
    public static let rate = 0.60
    public static let gather = 2.25
    public static let rest = Double.pi * 0.49
    /// The seconds from the strike to lying still (about 0.70).
    public static let seconds = (-rate + (rate * rate + 4 * gather * rest).squareRoot()) / (2 * gather)
    /// The turn, radians, `age` seconds after the strike.
    public static func angle(age: Double) -> Double {
        let age = max(age, 0)
        return min(rest, rate * age + gather * age * age)
    }
    /// The turn, radians, at `t` (0 standing, 1 down).
    public static func angle(_ t: Double) -> Double { angle(age: min(max(t, 0), 1) * seconds) }
}

/// The scenery's props that are drawn inside its meshes and can be knocked out of them: which
/// node of the pack holds each, and which are out now.
public struct SceneryProps {
    public struct Place {
        /// The holding node's place among the pack's nodes.
        public var node: Int
        public var held: FCMeshFile.Node.Held
    }
    public private(set) var places: [String: Place] = [:]
    /// The props knocked out of each node, in the order they went.
    public private(set) var out: [Int: [String]] = [:]

    public init() {}
    public init(nodes: [FCMeshFile.Node]) {
        for (i, node) in nodes.enumerated() {
            for held in node.held where places[held.id] == nil && held.triangles > 0 {
                places[held.id] = Place(node: i, held: held)
            }
        }
    }

    public var count: Int { places.count }

    /// Where a prop stands that can be knocked out (nil: not one the pack holds, or out already).
    public func standing(_ id: String) -> Place? {
        guard let place = places[id], out[place.node]?.contains(id) != true else { return nil }
        return place
    }

    /// The stretches of a node's parts that are not drawn in it: those of the props out of it,
    /// and of `next` if they go too. By part, `[first index, how many indices]` each.
    public func gone(from node: Int, with next: [String] = []) -> [Int: [[Int]]] {
        var gone: [Int: [[Int]]] = [:]
        var ids = out[node] ?? []
        for id in next where !ids.contains(id) { ids.append(id) }
        for id in ids {
            guard let place = places[id], place.node == node else { continue }
            for r in place.held.ranges where r.count == 3 { gone[r[0], default: []].append([r[1], r[2]]) }
        }
        return gone
    }

    /// `id` is out of its node from now on. False when it was not standing.
    @discardableResult
    public mutating func knock(_ id: String) -> Bool {
        guard let place = standing(id) else { return false }
        out[place.node, default: []].append(id)
        return true
    }

    /// `id` stands in its node again (a kerb car no longer drawn whole). False when it was not out.
    @discardableResult
    public mutating func stand(_ id: String) -> Bool {
        guard let place = places[id], let at = out[place.node]?.firstIndex(of: id) else { return false }
        out[place.node]?.remove(at: at)
        if out[place.node]?.isEmpty == true { out[place.node] = nil }
        return true
    }

    /// Every prop stands in its node again; returns the nodes that had lost some.
    @discardableResult
    public mutating func standAll() -> [Int] {
        let nodes = out.keys.sorted()
        out.removeAll()
        return nodes
    }
}

/// Which chunks to draw (the street scenery's, the city's blocks, the city's road layers): those
/// whose square comes within `radius` of the cab, so everything nearer than that is always drawn.
public struct SceneryCulling {
    public var radius: Double
    public var half: Double
    public var centres: [SIMD2<Double>]
    public init(centres: [SIMD2<Double>], chunkM: Double, radius: Double) {
        self.centres = centres
        self.half = chunkM / 2
        self.radius = radius
    }
    public init(manifest: SceneryManifest, centres: [SIMD2<Double>]) {
        self.init(centres: centres, chunkM: manifest.capture.chunkM, radius: manifest.drawM)
    }
    public func visible(x: Double, z: Double) -> [Bool] {
        centres.map { c in
            let dx = max(abs(x - c.x) - half, 0), dz = max(abs(z - c.y) - half, 0)
            return dx * dx + dz * dz < radius * radius
        }
    }
    /// How far (x, z) is from chunk `i`'s square (0 inside it).
    public func gap(_ i: Int, x: Double, z: Double) -> Double {
        let c = centres[i]
        let dx = max(abs(x - c.x) - half, 0), dz = max(abs(z - c.y) - half, 0)
        return (dx * dx + dz * dz).squareRoot()
    }
}

/// Which of a culling's chunks to have built, as the cab moves (the app makes a far chunk's meshes
/// only as the cab comes near it, and frees them once it has gone): a chunk is wanted within
/// `ahead` m past the drawing radius, and one that is built is let go only past `keep` m more, so
/// a chunk at the edge is not made and dropped over and over.
public struct ChunkStreaming {
    public var culling: SceneryCulling
    public var ahead: Double
    public var keep: Double
    public init(culling: SceneryCulling, ahead: Double = 150, keep: Double = 150) {
        self.culling = culling
        self.ahead = ahead
        self.keep = keep
    }
    /// The chunks to have built from (x, z), nearest first, and those built (`built`) to let go.
    public func plan(x: Double, z: Double, built: Set<Int>) -> (want: [Int], drop: [Int]) {
        var want: [(Int, Double)] = [], drop: [Int] = []
        for i in culling.centres.indices {
            let gap = culling.gap(i, x: x, z: z)
            if gap < culling.radius + ahead { want.append((i, gap)) }
            else if built.contains(i), gap > culling.radius + ahead + keep { drop.append(i) }
        }
        return (want.sorted { $0.1 < $1.1 || ($0.1 == $1.1 && $0.0 < $1.0) }.map(\.0), drop)
    }
}

/// "#rrggbb" to linear RGB (the presets are display colours).
public func linearRGB(hex: String) -> SIMD3<Float> {
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    let v = UInt32(digits, radix: 16) ?? 0xffffff
    func lin(_ c: UInt32) -> Float {
        let s = Float(c) / 255
        return s <= 0.04045 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4)
    }
    return SIMD3(lin((v >> 16) & 0xff), lin((v >> 8) & 0xff), lin(v & 0xff))
}

/// Linear to sRGB-encoded (for UIColor and NSColor tints).
public func srgbEncoded(_ linear: Float) -> Float {
    let c = max(0, min(1, linear))
    return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1 / 2.4) - 0.055
}
