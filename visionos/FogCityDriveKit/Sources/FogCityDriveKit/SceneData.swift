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

    public static func load(_ url: URL) throws -> SliceData {
        try JSONDecoder().decode(SliceData.self, from: Data(contentsOf: url))
    }
}

/// visionos/tools/export-scene.mjs scene.json: what to draw and where.
public struct SceneManifest: Decodable {
    public struct City: Decodable { public var file: String; public var materials: Int; public var chunks: Int }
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
    }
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
