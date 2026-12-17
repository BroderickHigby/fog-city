import Foundation
import simd

/// The marks the cab's tyres leave as the web game draws them (waterfront/tire-trails.js, run by the
/// drive core: visionos/core/tyre-marks.mjs): a sliding tyre lays a dark stripe of rubber on the
/// pavement, a loaded one presses one into turf, sand or marsh, each a quad in a ring of
/// `info.segments`, fading over its last five of 32 seconds.
///
/// The core says after a tick which quads its view changed (DriveCore.tyreMarks(), read when the
/// frame's `marks` moves); `apply` keeps them here, as the game's geometry holds them: each quad's
/// four corners (game metres), its colour (linear, the game's vertex colour) and alpha. The game
/// draws the quads below `used`, and none while it does not show them (`visible`).
public struct TyreMarks {
    /// tyreMarksInfo(): the ring's size, the packed layout (MARK_HEAD, MARK_ROW, MARK_WIDTH in
    /// tyre-marks.mjs) and the stripe's edge as the game paints it.
    public struct Info: Decodable, Equatable {
        public var segments: Int
        public var head: [String]
        public var row: [String]
        public var width: Int
        public var imprint: Imprint
        public var source: String
        /// The stripe's edge: a `width` x 1 canvas filled across with a linear gradient (`stops`: offset, alpha).
        public struct Imprint: Decodable, Equatable {
            public var width: Int
            public var stops: [[Double]]
        }
    }

    /// One mark: corners 0 to 3 (corner 0 and 3 on one side of the stripe, 1 and 2 on the other; the
    /// game's quad is the triangles 0, 1, 2 and 0, 2, 3), its colour and its alpha.
    public struct Quad: Equatable {
        public var colour: SIMD3<Float>
        public var alpha: Float
        public var corners: [SIMD3<Float>]
    }

    public let info: Info
    public private(set) var quads: [Quad?]
    public private(set) var visible = false
    public private(set) var used = 0

    public init(info: Info) {
        self.info = info
        quads = Array(repeating: nil, count: max(info.segments, 0))
    }

    /// The head and row the core packs, in tyre-marks.mjs's order (TyreMarkTests checks them against the bundle).
    public static let head = ["cleared", "visible", "used", "changed"]
    public static let row = ["n", "r", "g", "b", "a"]

    /// Takes one reading of the core (tyre-marks.mjs packed): empties the ring first when the game's
    /// view was reset, then each changed quad. Returns the places changed (all of them after a reset:
    /// nil marks a reading that is not marks, which changes nothing).
    @discardableResult
    public mutating func apply(_ packed: [Double]) -> [Int]? {
        let h = TyreMarks.head.count, w = info.width
        guard packed.count >= h, w == TyreMarks.row.count + 12, packed[3] >= 0, packed[3] <= Double(packed.count), packed[2].isFinite else { return nil }
        let count = Int(packed[3])
        guard packed.count == h + count * w else { return nil }
        for i in 0..<count {
            let n = packed[h + i * w]
            guard n >= 0, n < Double(quads.count) else { return nil }
        }
        var changed: [Int] = []
        if packed[0] > 0.5 {
            changed = quads.indices.filter { quads[$0] != nil }
            quads = Array(repeating: nil, count: quads.count)
        }
        visible = packed[1] > 0.5
        used = Int(min(max(packed[2], 0), Double(quads.count)))
        for i in 0..<count {
            let k = h + i * w
            let n = Int(packed[k])
            let corners = (0..<4).map { c in SIMD3<Float>(Float(packed[k + 5 + c * 3]), Float(packed[k + 6 + c * 3]), Float(packed[k + 7 + c * 3])) }
            quads[n] = Quad(colour: SIMD3(Float(packed[k + 1]), Float(packed[k + 2]), Float(packed[k + 3])), alpha: Float(packed[k + 4]), corners: corners)
            changed.append(n)
        }
        return changed
    }

    /// The quads the game draws now: below `used`, while it shows them, with some alpha.
    public var drawn: [(n: Int, quad: Quad)] {
        guard visible else { return [] }
        var out: [(n: Int, quad: Quad)] = []
        for n in 0..<used { if let quad = quads[n], quad.alpha > 0 { out.append((n: n, quad: quad)) } }
        return out
    }

    /// The u of each corner (the game's uv across the stripe: corners 0 and 3 at 0, 1 and 2 at 1).
    public static let cornerU: [Float] = [0, 1, 1, 0]

    /// The stripe's edge at texel `x` of the canvas (tire-trails.js: a linear gradient across its
    /// `width` x 1 canvas, sampled at the texel's middle), 0...1, as an 8-bit canvas keeps it.
    public func imprint(texel x: Int) -> Double {
        let t = (Double(x) + 0.5) / Double(info.imprint.width)
        let stops = info.imprint.stops.filter { $0.count == 2 }
        guard let first = stops.first, let last = stops.last else { return 1 }
        var value = t <= first[0] ? first[1] : last[1]
        for (a, b) in zip(stops, stops.dropFirst()) where t >= a[0] && t <= b[0] {
            value = b[0] > a[0] ? a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]) : b[1]
            break
        }
        return (min(max(value, 0), 1) * 255).rounded() / 255
    }

    /// The opacity the app draws a mark with is the stripe's edge times the mark's alpha, from one
    /// picture: `info.imprint.width` texels across (the edge), `alphaLevels` rows of alpha. The row of
    /// level L (alpha L / (levels - 1)) is image row levels - 1 - L (image row 0 is the top; the
    /// mesh's v runs up), at v = (L + 0.5) / levels.
    public static let alphaLevels = 256
    public static func level(alpha: Float) -> Int { Int(min(max(alpha, 0), 1) * Float(alphaLevels - 1) + 0.5) }
    public static func v(alpha: Float) -> Float { (Float(level(alpha: alpha)) + 0.5) / Float(alphaLevels) }

    /// The picture's opacity, row by row from the top: `width` x alphaLevels bytes.
    public func opacityTexels() -> [UInt8] {
        let width = info.imprint.width, levels = TyreMarks.alphaLevels
        let edge = (0..<width).map { imprint(texel: $0) }
        var bytes = [UInt8](repeating: 0, count: width * levels)
        for row in 0..<levels {
            let alpha = Double(levels - 1 - row) / Double(levels - 1)
            for x in 0..<width { bytes[row * width + x] = UInt8(min(max((edge[x] * alpha * 255).rounded(), 0), 255)) }
        }
        return bytes
    }

    /// A linear colour as sRGB (the game's vertex colours are linear; a drawn colour is given in sRGB).
    public static func sRGB(_ linear: SIMD3<Float>) -> SIMD3<Float> {
        func encode(_ c: Float) -> Float {
            let v = min(max(c, 0), 1)
            return v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1 / 2.4) - 0.055
        }
        return SIMD3(encode(linear.x), encode(linear.y), encode(linear.z))
    }
}

/// A controller's pulse as the web game asks one (waterfront/gamepad-feedback.mjs impactFeedback,
/// played by main.js with the Gamepad API's `playEffect('dual-rumble', pulse)`): `duration` in
/// milliseconds, the heavy low motor's strength and the light high one's, 0...1. A "rumble" event of
/// the drive core, one at most every six ticks while a controller drives.
public struct RumblePulse: Equatable {
    public var duration: Double
    public var strong: Double
    public var weak: Double

    public init?(_ event: DriveEvent) {
        guard event.type == "rumble", let duration = event.duration, duration > 0 else { return nil }
        self.duration = duration
        strong = min(max(event.strongMagnitude ?? 0, 0), 1)
        weak = min(max(event.weakMagnitude ?? 0, 0), 1)
    }

    /// A dual-rumble pad's two motors as Core Haptics plays them on a controller: the heavy one in
    /// the left handle (soft, low), the light one in the right (crisp, high), each for the pulse's
    /// length at its strength. Motors at rest are left out.
    public struct Motor: Equatable {
        public var leftHandle: Bool
        public var intensity: Double
        public var sharpness: Double
        public var seconds: Double
    }

    public var motors: [Motor] {
        [Motor(leftHandle: true, intensity: strong, sharpness: 0.2, seconds: duration / 1000),
         Motor(leftHandle: false, intensity: weak, sharpness: 0.8, seconds: duration / 1000)].filter { $0.intensity > 0 }
    }
}
