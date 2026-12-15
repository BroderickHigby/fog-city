import Foundation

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
    /// and the road layers laid over them ("junctions_", "curbs_" and "lanes_<i>_<j>": asphalt
    /// patches and paint, kerbs, lane stripes). Blocks are drawn while their square is within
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
    public struct Landmark: Decodable { public var id: String; public var file: String; public var matrix: [Float] }
    public struct Cab: Decodable {
        public struct SteeringWheel: Decodable { public var radPerSteer: Double; public var maxSteer: Double?; public var maxTurnRad: Double? }
        public struct Wheel: Decodable { public var node: String; public var radius: Double; public var steer: Bool }
        public var file: String
        public var eye: [Double]
        public var lengthM: Double?
        public var wheelbaseM: Double?
        public var steeringWheel: SteeringWheel?
        public var wheels: [Wheel]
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
        public struct Track: Decodable { public var title: String; public var file: String }
        public var radio: [Track]
        /// host id -> guide place id -> file
        public var guide: [String: [String: String]]
        /// The web game's recorded kerb and crash clips: clip id (a "sound" event's SoundLayer.clip) -> file.
        public var contact: [String: String]?
    }
    /// The race as drawn (export-scene.mjs): the field's cars from the game's fleet models in their
    /// drivers' paint, the game's NOS bottle and the gate at the line.
    public struct Race: Decodable {
        public struct Rival: Decodable {
            public var id: String
            public var key: String
            public var name: String
            public var file: String
            public var paint: String
            public var wheels: [Cab.Wheel]
        }
        public struct Cell: Decodable {
            public var file: String
            /// The bottle's node for each type of cell ("boost", "gold").
            public var types: [String]
            /// The bottle's origin over the road (m), its slow float (m) and turn (rad/s by type).
            public var hover: Double
            public var bob: Double
            public var spin: [String: Double]
        }
        public struct Gate: Decodable {
            public var file: String
            public var s: Double
        }
        /// The waypoints' quads (nodes "gate-next", "gate-later" and "board"): the app stands a copy at
        /// each place DriveCore.race.arrows names.
        public struct Arrows: Decodable {
            public var file: String
        }
        public var rivals: [Rival]
        public var cell: Cell?
        public var gate: Gate?
        public var arrows: Arrows?
    }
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
    public var materials: Int
    public var images: Int
    public var triangles: Int

    public static func load(_ url: URL) throws -> SceneryManifest {
        try JSONDecoder().decode(SceneryManifest.self, from: Data(contentsOf: url))
    }

    /// The centre (x, z, game metres) of a chunk node named "scenery:<i>_<j>".
    public func chunkCentre(_ name: String) -> SIMD2<Double>? {
        guard name.hasPrefix("scenery:") else { return nil }
        let ij = name.dropFirst("scenery:".count).split(separator: "_").compactMap { Int($0) }
        guard ij.count == 2 else { return nil }
        return SIMD2((Double(ij[0]) + 0.5) * capture.chunkM, (Double(ij[1]) + 0.5) * capture.chunkM)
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
