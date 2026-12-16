import Foundation

/// The splash the web game draws where the cab goes into the bay (waterfront/water-crash-view.js,
/// createWaterCrashView's draw, which main.js calls each frame with water-crash.mjs info()): a ring
/// of spray spreading on the water, a hot core and a column rising, and a cap of ten lobes that
/// billow up and cool from orange to smoke, all about the point where the cab met the water,
/// `lift` m above it, for the crash's first `shownFor` seconds. The view is browser code (three.js),
/// so its numbers are mirrored here, under a drift guard (visionos/tests/drift-guard.spec-node.mjs),
/// and held to the game's own draw run in Node (WaterSplashTests, Fixtures/reference-splash.json).
/// Its two shapes, the cloud's sphere and the ring lying flat, are the game's own, in the scene
/// (SceneManifest.WaterSplash); this says where each part is, how big, in what colour and how faded.
public enum WaterSplash {
    /// The game draws the splash while the crash is younger than this (s).
    public static let shownFor = 1.98
    /// Its frame's origin over the point where the cab met the water (m).
    public static let lift = 0.16
    public static let lobeCount = 10
    /// The parts in the view's order (its root's children).
    public static let names: [String] = ["core", "stem"] + (0..<lobeCount).map { "lobe-\($0)" } + ["ring"]

    /// One part of the splash at a moment.
    public struct Part: Equatable {
        /// In the splash's frame (origin(x:y:z:); +y up, the game's axes).
        public var position: SIMD3<Double>
        public var scale: SIMD3<Double>
        /// Linear RGB, three.js's working colour (the scene's materials are linear too).
        public var color: SIMD3<Double>
        public var opacity: Double
        /// The ring of spray's shape; else the cloud's sphere.
        public var ring: Bool
    }

    /// Where the splash's frame stands for a crash at x, y, z (the "water" event: where the cab met the water).
    public static func origin(x: Double, y: Double, z: Double) -> SIMD3<Double> { SIMD3(x, y + lift, z) }

    /// The parts `age` seconds after the cab met the water (the frame's waterAge), in `names` order;
    /// nil once the game draws none.
    public static func parts(age: Double) -> [Part]? {
        guard age < shownFor else { return nil }
        let t = age
        let swell = 1 - exp(-5 * t), fade = min(1, max(0, (shownFor - t) / 0.9))
        var out: [Part] = []
        out.reserveCapacity(names.count)
        out.append(Part(position: SIMD3(0, 1 + 1.2 * t, 0), scale: SIMD3(repeating: 0.65 + 2.4 * swell),
                        color: coreColor, opacity: max(0, 1 - t / 0.85), ring: false))
        out.append(Part(position: SIMD3(0, 1.3 + 1.5 * t, 0), scale: SIMD3(0.75 + swell, 1.1 + 1.85 * t, 0.75 + swell),
                        color: stemColor, opacity: 0.88 * fade, ring: false))
        let cooled = min(1, t * 0.87)
        for i in 0..<lobeCount {
            let a = Double(i) * 2.39996, r = (i < 7 ? 2.35 : 1.05) * swell
            let hot = i % 2 == 1 ? lobeOddColor : lobeEvenColor
            let y = 1.4 + 4.1 * t + (i >= 7 ? 0.65 : 0) + 0.3 * sin(Double(i) * 2.1)
            out.append(Part(position: SIMD3(sin(a) * r, y, cos(a) * r),
                            scale: SIMD3(1.55 * swell + 0.3, 1.18 * swell + 0.28, 1.55 * swell + 0.3),
                            color: hot + (smokeColor - hot) * cooled, opacity: 0.95 * fade, ring: false))
        }
        out.append(Part(position: .zero, scale: SIMD3(repeating: 1 + 8.2 * t), color: ringColor, opacity: max(0, 0.88 - t * 0.60), ring: true))
        return out
    }

    // The view's colours, sRGB as it writes them, made linear as three.js takes them.
    public static let coreColor = linear(0xffdf73)
    public static let stemColor = linear(0xf57819)
    /// The lobes' hot colours (the even lobes', the odd lobes'), and the smoke they cool to.
    public static let lobeEvenColor = linear(0xff5d13)
    public static let lobeOddColor = linear(0xffaa3e)
    public static let smokeColor = linear(0x594a48)
    public static let ringColor = linear(0xbbeaff)

    /// An sRGB colour as three.js's Color.setHex makes it linear (ColorManagement's SRGBToLinear).
    public static func linear(_ hex: Int) -> SIMD3<Double> {
        func channel(_ byte: Int) -> Double {
            let c = Double(byte & 255) / 255
            return c < 0.04045 ? c * 0.0773993808 : pow(c * 0.9478672986 + 0.0521327014, 2.4)
        }
        return SIMD3(channel(hex >> 16), channel(hex >> 8), channel(hex))
    }
}
