import Foundation
import simd

/// The Powell–Hyde cable car line, as the drive core runs it (DriveCore.cableCars():
/// visionos/core/drive-core.mjs cableCarInfo). Its line, its six cars' service and the people
/// riding, pushing and waiting are the web game's own (waterfront/cable-car: route.mjs, service.mjs,
/// index.js), run in the core beside the traffic; the core hands each car's pose a tick at a time
/// (CableCarPose) and the tables' decks and crews after each tick (CableCarCrew). Nothing here
/// decides where a car is: this only says what index.js draw() would draw for a viewer.
public struct CableCarInfo: Decodable, Equatable {
    /// A turntable: Powell & Market, Hyde & Beach. `heading` is where its deck was turned when the
    /// info was read (the crew rows carry it after every tick).
    public struct Table: Decodable, Equatable {
        public var id: String
        public var name: String
        public var x: Double
        public var y: Double
        public var z: Double
        public var heading: Double
    }
    /// index.js's distances: a car is drawn whole within `nearM` of the viewer and as its far model
    /// within `viewM`; its riders within `peopleM`; the line at all while the viewer is within
    /// `viewM` of `track` (x, z pairs: every sixth metre of the path, index.js trackDistance).
    public struct View: Decodable, Equatable {
        public var nearM: Double
        public var peopleM: Double
        public var viewM: Double
        public var track: [Double]
    }
    /// The figures' two kinds (standing, seated), how many clothes and skin colours they are tinted
    /// by, and the clothes colour of the crew's uniform.
    public struct People: Decodable, Equatable {
        public var kinds: [String]
        public var clothes: Int
        public var skin: Int
        public var uniform: Int
    }
    /// Each car's riders (index.js riderLayout, in the car's order), `fields` numbers each, in the
    /// car's frame: kind, x, y, z, yaw, clothes, skin, crew (1: the gripman or the conductor, who
    /// step off while the car is pushed round).
    public struct Riders: Decodable, Equatable {
        public var source: String
        public var fields: [String]
        public var cars: [[Double]]
    }
    /// The waiting lines at the tables, `fields` numbers each, in the world: x, y, z, yaw, clothes, skin.
    public struct Queues: Decodable, Equatable {
        /// One waiting line: its rows (from the `from`-th, `count` of them) and the park group of the
        /// real people who stand there near the camera (DriveCore.cableCarInfo, core/cable-line-crowds.mjs).
        public struct Line: Decodable, Equatable {
            public var from: Int
            public var count: Int
            public var group: Int
        }
        public var fields: [String]
        public var rows: [Double]
        /// The lines the rows make (none from an older core: every row is drawn then).
        public var lines: [Line]?
    }
    /// The crew rows' fields (DriveCore.cableCarCrew after the decks' headings).
    public struct Crew: Decodable, Equatable {
        public var fields: [String]
    }
    public var source: String
    public var cars: [Int]
    public var tables: [Table]
    public var view: View
    public var fields: [String]
    /// Nil from a core that does not hand the line's people.
    public var people: People?
    public var riders: Riders?
    public var queues: Queues?
    public var crew: Crew?

    /// How far the viewer at (x, z) is from the line (index.js trackDistance: the nearest of every
    /// sixth metre of its path).
    public func trackDistance(x: Double, z: Double) -> Double {
        var best = Double.infinity
        var at = 0
        let points = view.track
        while at + 1 < points.count {
            let dx = points[at] - x
            let dz = points[at + 1] - z
            let d = dx * dx + dz * dz
            if d < best { best = d }
            at += 2
        }
        return best.squareRoot()
    }

    /// The point of the line (of every sixth metre of its path) nearest (x, z), and how far it is.
    public func nearestTrack(x: Double, z: Double) -> (x: Double, z: Double, distance: Double) {
        var best = Double.infinity
        var at = (x: x, z: z)
        var i = 0
        let points = view.track
        while i + 1 < points.count {
            let dx = points[i] - x
            let dz = points[i + 1] - z
            let d = dx * dx + dz * dz
            if d < best {
                best = d
                at = (x: points[i], z: points[i + 1])
            }
            i += 2
        }
        return (x: at.x, z: at.z, distance: best.squareRoot())
    }

    /// Whether index.js view() draws the line at all for a viewer at (x, z).
    public func shown(x: Double, z: Double) -> Bool {
        trackDistance(x: x, z: z) < view.viewM
    }
}

/// One cable car at a tick, as index.js draw() places it: its body on the slot (lifted over the
/// street as makeLift lifts it), its compass heading and pitch, which route board it shows
/// (`inbound`: Powell & Market), whether its crew is pushing it round on a table (`pushing`),
/// the table it stands on (its place in CableCarInfo.tables; nil on the line) and its speed (m/s).
public struct CableCarPose: Equatable {
    public enum Level: Equatable { case near, far, none }
    public var x: Double
    public var y: Double
    public var z: Double
    public var heading: Double
    public var pitch: Double
    public var inbound: Bool
    public var pushing: Bool
    public var table: Int?
    public var v: Double

    public init(x: Double, y: Double, z: Double, heading: Double, pitch: Double, inbound: Bool, pushing: Bool, table: Int?, v: Double) {
        self.x = x; self.y = y; self.z = z; self.heading = heading; self.pitch = pitch
        self.inbound = inbound; self.pushing = pushing; self.table = table; self.v = v
    }

    /// A car's numbers in a packed list (drive-core.mjs CABLE_CAR_FIELDS).
    public static let width = 9
    /// A car further than this from where it was a tick ago was put there (a new drive spaces the
    /// cars round the line again): it is drawn where it is, not on the way there.
    public static let jumpM = 8.0

    /// The cars of a packed list (rows of `width` numbers; an unfinished last row is left out).
    public static func cars(packed values: [Double]) -> [CableCarPose] {
        var out: [CableCarPose] = []
        var at = 0
        while at + width <= values.count {
            let v = values[at..<(at + width)].map { $0.isFinite ? $0 : 0 }
            let base = v.startIndex
            let table = Int(v[base + 7].rounded())
            out.append(CableCarPose(x: v[base], y: v[base + 1], z: v[base + 2], heading: v[base + 3], pitch: v[base + 4],
                                    inbound: v[base + 5] > 0.5, pushing: v[base + 6] > 0.5, table: table >= 0 ? table : nil, v: v[base + 8]))
            at += width
        }
        return out
    }

    /// The cars a share `t` (0...1) of the way from one tick's to the next. A car that came onto or
    /// left a table, or jumped, is drawn as the later tick has it.
    public static func between(_ a: [CableCarPose], _ b: [CableCarPose], _ t: Double) -> [CableCarPose] {
        guard t < 1, a.count == b.count else { return b }
        let share = min(max(t, 0), 1)
        func mix(_ p: Double, _ q: Double) -> Double { p + (q - p) * share }
        var out: [CableCarPose] = []
        out.reserveCapacity(b.count)
        for i in 0..<b.count {
            let was = a[i]
            let now = b[i]
            let gap = hypot(now.x - was.x, now.z - was.z)
            if was.table != now.table || !(gap < jumpM) {
                out.append(now)
                continue
            }
            let turn = remainder(now.heading - was.heading, 2 * Double.pi)
            let heading = was.heading + turn * share
            out.append(CableCarPose(x: mix(was.x, now.x), y: mix(was.y, now.y), z: mix(was.z, now.z), heading: heading,
                                    pitch: mix(was.pitch, now.pitch), inbound: now.inbound, pushing: now.pushing, table: now.table, v: mix(was.v, now.v)))
        }
        return out
    }

    /// The car in the game's coordinates as index.js draws it: at (x, y, z), turned YXZ by (pitch, -heading, 0).
    public var matrix: simd_float4x4 {
        translation(x, y, z) * rotationY(-heading) * rotationX(pitch)
    }

    /// Which model index.js draw() gives the car for a viewer at (x, z): the whole car (with its
    /// board) within nearM, the far car within viewM, none beyond.
    public func level(x: Double, z: Double, view: CableCarInfo.View) -> Level {
        let d = hypot(self.x - x, self.z - z)
        if d < view.nearM { return .near }
        return d < view.viewM ? .far : .none
    }
}

/// One of the figures index.js draw() draws of the line's people: standing or seated, where (in the
/// world, as the game composes its instance matrix) and tinted by which clothes colour (a place in
/// the scene's cableCars.colours.clothes, the last the crew's uniform) and which skin colour.
public struct CableCarPerson: Equatable {
    public enum Kind: Int { case stand = 0, sit = 1 }
    public var kind: Kind
    public var matrix: simd_float4x4
    public var clothes: Int
    public var skin: Int

    public init(kind: Kind, matrix: simd_float4x4, clothes: Int, skin: Int) {
        self.kind = kind; self.matrix = matrix; self.clothes = clothes; self.skin = skin
    }
}

/// The tables' decks and the crews after a tick (DriveCore.cableCarCrew: each table's deck heading
/// in CableCarInfo.tables' order, then CableCarInfo.crew's fields for each crew member: clothes,
/// skin, x, y, z, yaw, pitch, and the anchor ax, az whose distance from the viewer index.js tests).
public struct CableCarCrew: Equatable {
    public struct Member: Equatable {
        public var clothes: Int
        public var skin: Int
        public var x: Double
        public var y: Double
        public var z: Double
        public var yaw: Double
        public var pitch: Double
        public var ax: Double
        public var az: Double
    }
    public var decks: [Double]
    public var members: [Member]

    public init(decks: [Double] = [], members: [Member] = []) {
        self.decks = decks; self.members = members
    }

    /// A crew member's numbers.
    public static let width = 9

    /// The decks and crew of a packed list, with `tables` decks first.
    public init(packed values: [Double], tables: Int) {
        let clean = values.map { $0.isFinite ? $0 : 0 }
        let count = min(max(tables, 0), clean.count)
        decks = Array(clean.prefix(count))
        var list: [Member] = []
        var at = count
        while at + Self.width <= clean.count {
            list.append(Member(clothes: Int(clean[at].rounded()), skin: Int(clean[at + 1].rounded()), x: clean[at + 2], y: clean[at + 3], z: clean[at + 4],
                               yaw: clean[at + 5], pitch: clean[at + 6], ax: clean[at + 7], az: clean[at + 8]))
            at += Self.width
        }
        members = list
    }

    /// The deck of table `i` in the game's coordinates (index.js: at the table's centre and deck
    /// height, `rotation.y = -heading`), from the scene's table position.
    public func deck(_ i: Int, x: Double, y: Double, z: Double) -> simd_float4x4 {
        translation(x, y, z) * rotationY(-(i < decks.count ? decks[i] : 0))
    }
}

public enum CableCarPeople {
    /// The people index.js draw() draws for a viewer at (x, z): each car's riders while the car is
    /// within peopleM (the gripman and the conductor off while it is pushed round), each crew member
    /// while their anchor is, each one in line while they are. A rider's matrix is the car's frame
    /// times its place in it (turned `yaw` about up); a crew member pushing is leant forward
    /// (YXZ: pitch, yaw), one idle is only turned.
    ///
    /// `standing`: the park groups drawn now (ParkLifeInfo's ids). index.js draw leaves out a waiting
    /// line's simple figures while its real people stand there (`if (!waiting[k < rail ? 0 : 1].visible)
    /// return;`): here, the rows of a line whose group is among them.
    public static func placed(info: CableCarInfo, cars: [CableCarPose], crew: CableCarCrew, x: Double, z: Double, standing: Set<Int> = []) -> [CableCarPerson] {
        var out: [CableCarPerson] = []
        let range = info.view.peopleM
        func near(_ px: Double, _ pz: Double) -> Bool { hypot(px - x, pz - z) <= range }
        func kind(_ value: Double) -> CableCarPerson.Kind { value > 0.5 ? .sit : .stand }
        if let riders = info.riders {
            let width = max(riders.fields.count, 8)
            for (i, car) in cars.enumerated() where i < riders.cars.count && near(car.x, car.z) {
                let frame = car.matrix
                let rows = riders.cars[i]
                var at = 0
                while at + width <= rows.count {
                    let crewman = rows[at + 7] > 0.5
                    if !(car.pushing && crewman) {
                        let local = translation(rows[at + 1], rows[at + 2], rows[at + 3]) * rotationY(rows[at + 4])
                        out.append(CableCarPerson(kind: kind(rows[at]), matrix: frame * local, clothes: Int(rows[at + 5].rounded()), skin: Int(rows[at + 6].rounded())))
                    }
                    at += width
                }
            }
        }
        for m in crew.members where near(m.ax, m.az) {
            let turn = translation(m.x, m.y, m.z) * rotationY(m.yaw)
            let matrix = m.pitch == 0 ? turn : turn * rotationX(m.pitch)
            out.append(CableCarPerson(kind: .stand, matrix: matrix, clothes: m.clothes, skin: m.skin))
        }
        if let queues = info.queues {
            let width = max(queues.fields.count, 6)
            let rows = queues.rows
            var hidden = [Bool](repeating: false, count: rows.count / width)
            for line in queues.lines ?? [] where standing.contains(line.group) {
                let end = min(line.from + line.count, hidden.count)
                if line.from >= 0, line.from < end {
                    for k in line.from..<end { hidden[k] = true }
                }
            }
            var at = 0
            var k = 0
            while at + width <= rows.count {
                if !hidden[k], near(rows[at], rows[at + 2]) {
                    let matrix = translation(rows[at], rows[at + 1], rows[at + 2]) * rotationY(rows[at + 3])
                    out.append(CableCarPerson(kind: .stand, matrix: matrix, clothes: Int(rows[at + 4].rounded()), skin: Int(rows[at + 5].rounded())))
                }
                at += width
                k += 1
            }
        }
        return out
    }
}

/// The cable cars' sounds as the web game's waterfront/cable-car/audio.js hears them once a frame
/// (frame({ listener, events, track })), for clips rendered from its own code heard on the source
/// (SceneManifest.Audio.Cable): each sound falls with the square of its distance from the listener
/// to nothing at its earshot (audio-rules.mjs earshotGain); a bell rings min(4, count) strikes
/// 0.32 s apart; a crossing clatters under each axle of each truck at the car's speed, over 0.3 m/s
/// only; the hum follows the listener's distance from the line, eased with a quarter-second time
/// constant. The game hears from its camera, as the app does from the eye.
public enum CableCarSounds {
    public enum Kind: String { case hum, bell, clack }

    /// audio-rules.mjs EARSHOT: silent from here on (m).
    public static func earshot(_ kind: Kind) -> Double {
        switch kind {
        case .hum: return 45
        case .bell: return 170
        case .clack: return 80
        }
    }

    /// audio-rules.mjs NEAR: at full level within this (m).
    public static func near(_ kind: Kind) -> Double {
        switch kind {
        case .hum: return 4
        case .bell: return 8
        case .clack: return 4
        }
    }

    /// audio-rules.mjs earshotGain: 1 at the source, falling with the square of distance to 0 at the earshot.
    public static func earshotGain(_ kind: Kind, _ metres: Double) -> Double {
        let far = earshot(kind)
        let close = near(kind)
        guard metres < far else { return 0 }
        if metres <= close { return 1 }
        let u = 1 - (metres - close) / (far - close)
        return u * u
    }

    /// One clip to play for an event: the bell or a clatter take, `delay` s after the event, at
    /// `gain` against the clip as rendered (linear), at (x, y, z) in the game's coordinates.
    public struct Play: Equatable {
        public var kind: Kind
        public var take: Int
        public var delay: Double
        public var gain: Double
        public var x: Double
        public var y: Double
        public var z: Double

        public init(kind: Kind, take: Int, delay: Double, gain: Double, x: Double, y: Double, z: Double) {
            self.kind = kind; self.take = take; self.delay = delay; self.gain = gain; self.x = x; self.y = y; self.z = z
        }
    }

    /// What frame() plays for one 'cable' event heard at `listener` (none for another event, out of
    /// earshot, or a car clattering slower than the clatter's least speed). A clatter's bursts take
    /// the `takes` rendered takes in turn from `nextTake`, which it moves on.
    public static func plays(_ event: DriveEvent, listener: SIMD3<Double>, play: SceneManifest.Audio.Cable.Play, takes: Int, nextTake: inout Int) -> [Play] {
        guard event.type == "cable", let x = event.x, let z = event.z else { return [] }
        let y = event.y ?? 0
        let dx = x - listener.x
        let dy = y - listener.y
        let dz = z - listener.z
        let d = (dx * dx + dy * dy + dz * dz).squareRoot()
        if event.kind == "bell" {
            let g = earshotGain(.bell, d)
            guard g > 0 else { return [] }
            let strikes = min(play.strikes, max(event.count ?? 2, 0))
            return (0..<strikes).map { k in Play(kind: .bell, take: 0, delay: Double(k) * play.strikeGap, gain: g, x: x, y: y, z: z) }
        }
        guard event.kind == "clack", takes > 0 else { return [] }
        let v = event.speed ?? 0
        let g = earshotGain(.clack, d)
        guard g > 0, v > play.clackMinV else { return [] }
        let truck = play.truckM / v
        let axle = play.axleM / v
        var out: [Play] = []
        for delay in [0, axle, truck, truck + axle] {
            out.append(Play(kind: .clack, take: nextTake % takes, delay: delay, gain: g, x: x, y: y, z: z))
            nextTake += 1
        }
        return out
    }

    /// The hum's level against its clip as rendered for a listener `track` m from the line. The
    /// game's loop is the sound bank's rolling voice at 0.13 of the earshot's gain (cable-car/audio.js
    /// `cable(target * .13)`), and that voice stops at a level of 0.0001 or less (sound-bank.mjs
    /// rollingEffect `if (!(gain > .0001))`): so silent from about 44.88 m, short of the earshot.
    public static func humTarget(track: Double) -> Double {
        let gain = earshotGain(.hum, track)
        return gain * 0.13 > 0.0001 ? gain : 0
    }

    /// The hum's level after `dt` s easing from `current` toward `target` (Web Audio's
    /// setTargetAtTime with the 0.045 s time constant of the sound bank's rolling voices, which
    /// loop the hum's recording since Dec 24).
    public static func humStep(_ current: Double, target: Double, dt: Double) -> Double {
        guard dt > 0 else { return current }
        return target + (current - target) * exp(-dt / 0.045)
    }
}
