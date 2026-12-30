import Foundation
import simd
import CoreGraphics
import ImageIO

/// A key in the game's garage (garage-view.js's keys and pad: the d-pad and arrows move the focus,
/// LB and RB change the tab, A presses, B goes back), as DriveCore.garageKey takes it.
public enum GarageKey: String, CaseIterable {
    case up, down, left, right, prev, next, press, back
}

/// The game's garage and shop on this drive (DriveCore.garageInfo: core/progress-session.mjs over
/// waterfront/progress): the marker at the Pier 39 entrance as progress/index.js draws it, the
/// screen's name, and the rate the shop's horns are drawn at.
public struct GarageInfo: Decodable, Equatable {
    /// progress/index.js GARAGE_MARKER: where it stands, the ring's radius, how far the cab goes
    /// before it opens again, the speed under which the cab stands still and for how long, and how
    /// far off it is shown; the ring, disc and tag as it draws them.
    public struct Marker: Decodable, Equatable {
        public struct Pulse: Decodable, Equatable {
            public var base: Double
            public var swing: Double
            public var msPerRad: Double
        }
        public struct Ring: Decodable, Equatable {
            public var inner: Double
            public var segments: Int
            public var colour: String
            public var opacity: Double
            public var pulse: Pulse
        }
        public struct Disc: Decodable, Equatable {
            public var opacity: Double
        }
        public struct Tag: Decodable, Equatable {
            public var text: String
            public var up: Double
            public var width: Double
            public var height: Double
        }
        public var x: Double
        public var z: Double
        public var r: Double
        public var leave: Double
        public var still: Double
        public var wait: Double
        public var show: Double
        public var ring: Ring
        public var disc: Disc
        public var tag: Tag
        public var lift: Double

        /// The ring's opacity at the page's clock `ms` (index.js: `.45 + .2 * Math.sin(now / 300)`).
        public func ringOpacity(atMs ms: Double) -> Double {
            ring.pulse.base + ring.pulse.swing * sin(ms / ring.pulse.msPerRad)
        }
    }
    public struct Words: Decodable, Equatable {
        public var title: String
        public var place: String
        public var aria: String
    }
    public var marker: Marker
    /// The game's ground under the marker (index.js: the marker at `y + lift`).
    public var y: Double
    public var words: Words
    public var hornRate: Int
}

/// What the garage screen shows (DriveCore.garageText: core/progress-session.mjs text, garage-view.js
/// render, renderDetail, renderCars, story-view.js renderRivals and shop-view.js renderClosed): read
/// when the frame's garageVersion moves.
public struct GarageText: Decodable, Equatable {
    public struct Tab: Decodable, Equatable {
        public var id: String
        public var label: String
        public var on: Bool
    }
    public struct Label: Decodable, Equatable {
        public var title: String
        public var line: String
    }
    /// A car in the garage's row (the taxi, and each rival's car once won).
    public struct Car: Decodable, Equatable {
        public var id: String
        public var label: String
        public var model: String
        public var paint: String
        public var onView: Bool
    }
    /// A tile's or the detail's button (shop-view.js actionFor): its words, whether it can be
    /// pressed, its kind ("buy", "use", "using", "locked", "closed"), and why not.
    public struct Action: Decodable, Equatable {
        public var label: String
        public var enabled: Bool
        public var kind: String
        public var reason: String?
    }
    /// A tile: a paint, a horn or an upgrade from the game's catalogue.
    public struct Item: Decodable, Equatable {
        public var id: String
        public var kind: String
        public var name: String
        public var about: String
        /// Its price in cents; nil for a thing not for sale (a career rank's reward: its action says how it is earned).
        public var price: Int?
        public var status: String
        public var using: Bool
        public var owned: Bool
        public var selected: Bool
        public var action: Action
        public var colour: String?
        public var top: String?
        public var finish: String?
        public var icon: String?
        public var loop: Bool?
    }
    /// The closed shop (shop-view.js renderClosed): the debt, why, and the two ways to pay it off.
    public struct ClosedCard: Decodable, Equatable {
        public var amount: String
        public var title: String
        public var why: String
        public var buttons: [String]
    }
    /// A rival's card (story-view.js renderRivals).
    public struct Rival: Decodable, Equatable {
        public var id: String
        public var name: String
        public var style: String
        public var paint: String
        public var model: String
        public var won: Bool
        public var offer: Bool
        public var beats: Int
        public var of: Int
        public var meter: String
        public var line: String
        public var prize: String?
        public var rematch: String?
        public var note: String?
    }
    /// The detail beside the list: a picked thing's name, its lines, its button, and for a horn
    /// the Play once button and the horn's id.
    public struct Detail: Decodable, Equatable {
        public var title: String?
        public var lines: [String]
        public var main: Action?
        public var play: String?
        public var horn: String?
    }
    public struct Marker: Decodable, Equatable {
        public var near: Bool
        public var shown: Bool
        public var opens: Int
        public var armed: Bool
        public var d: Double?
    }
    public var open: Bool
    public var tab: String
    /// The focused button's id (garage-view.js's focus: back, car:<id>, tab:<id>, item:<id>, main, play), or nil.
    public var focus: String?
    public var version: Int
    public var title: String
    public var place: String
    public var back: String
    public var balanceLabel: String
    public var balance: Int
    public var balanceText: String
    public var debt: Bool
    public var closed: Bool
    public var tabs: [Tab]
    public var next: String?
    public var label: Label
    public var cars: [Car]
    public var items: [Item]
    public var closedCard: ClosedCard?
    public var rivals: [Rival]
    public var detail: Detail?
    public var toast: String?
    public var marker: Marker

    /// The id garagePress takes for a tile, a tab or a car.
    public static func itemButton(_ id: String) -> String { "item:" + id }
    public static func tabButton(_ id: String) -> String { "tab:" + id }
    public static func carButton(_ id: String) -> String { "car:" + id }
}

/// The taxi's paint and horn now (DriveCore.garageLoadout: core/progress-session.mjs loadout, as
/// apply-loadout.js createLoadout applies them).
public struct GarageLoadout: Decodable, Equatable {
    /// apply-loadout.js applyPaint's inputs (core/progress-session.mjs paintLook): `on` false for
    /// the stock yellow, which keeps the livery as it is; the body colour and a two-tone's top above
    /// the belt (`belt` of the way up the paint's height); the clearcoat where the game sets it (the
    /// stock taxi's gold and a pearl, 1; nil keeps the cab's own); the livery yellow the mask looks for.
    public struct Paint: Decodable, Equatable {
        public var id: String
        public var name: String
        public var on: Bool
        public var colour: String
        public var top: String
        public var twoTone: Bool
        public var finish: String?
        public var clearcoat: Double?
        public var stock: String
        public var belt: Double
    }
    public var paint: Paint
    public var horn: String
    /// A sustained horn loops while it is held; a tune plays once a press (street-audio.js setHorn).
    public var hornLoop: Bool
    public var version: Int
}

/// The game's livery paint (waterfront/progress/apply-loadout.js): the shader's mask, which takes a
/// texel near the livery yellow in hue and with colour in it and gives it the paint at the texel's
/// own brightness, leaving the black letters, the white checks and the greys as they are. The app
/// lays it into a copy of the paint's picture (the picture is shared with the trim, which keeps
/// its own), and cuts the paint's triangles at the belt for a two-tone.
public enum GaragePaint {
    /// "#rrggbb" in sRGB as linear (three's Color.set under its colour management).
    public static func linear(hex: String) -> SIMD3<Double> {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        let v = Int(digits, radix: 16) ?? 0
        let r = Double((v >> 16) & 255) / 255
        let g = Double((v >> 8) & 255) / 255
        let b = Double(v & 255) / 255
        return SIMD3(decode(r), decode(g), decode(b))
    }

    /// sRGB to linear (one channel, 0...1).
    public static func decode(_ s: Double) -> Double {
        s <= 0.04045 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4)
    }

    /// Linear to sRGB (one channel, 0...1).
    public static func encode(_ l: Double) -> Double {
        let c = max(0, min(1, l))
        return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1 / 2.4) - 0.055
    }

    private static func smooth(_ e0: Double, _ e1: Double, _ x: Double) -> Double {
        let t = max(0, min(1, (x - e0) / (e1 - e0)))
        return t * t * (3 - 2 * t)
    }

    private static func luma(_ v: SIMD3<Double>) -> Double {
        let r = 0.2126 * v.x
        let g = 0.7152 * v.y
        let b = 0.0722 * v.z
        return r + g + b
    }

    /// How much of the paint a linear texel `c` takes (apply-loadout.js: `near * sat`).
    public static func mask(_ c: SIMD3<Double>, stock: SIMD3<Double>) -> Double {
        let lifted = c + SIMD3<Double>(repeating: 1e-4)
        let a = simd_normalize(lifted)
        let b = simd_normalize(stock)
        let near = 1 - smooth(0.08, 0.22, simd_distance(a, b))
        let spread = max(c.x, max(c.y, c.z)) - min(c.x, min(c.y, c.z))
        let sat = smooth(0.08, 0.22, spread)
        return near * sat
    }

    /// The painted texel (apply-loadout.js: `mix(c, pgTarget * lum, pgMask)`), all linear.
    public static func texel(_ c: SIMD3<Double>, target: SIMD3<Double>, stock: SIMD3<Double>) -> SIMD3<Double> {
        mixed(c, mask: mask(c, stock: stock), target: target, stock: stock)
    }

    private static func mixed(_ c: SIMD3<Double>, mask m: Double, target: SIMD3<Double>, stock: SIMD3<Double>) -> SIMD3<Double> {
        let lum = luma(c) / max(1e-3, luma(stock))
        let painted = target * lum
        return c + (painted - c) * m
    }

    /// A picture's RGBA bytes (sRGB, 4 a texel) painted `target` where the livery yellow `stock` is,
    /// in place. Alpha is kept.
    public static func paint(rgba: inout [UInt8], target: String, stock: String) {
        let t = linear(hex: target)
        let s = linear(hex: stock)
        var toLinear = [Double](repeating: 0, count: 256)
        for i in 0..<256 { toLinear[i] = decode(Double(i) / 255) }
        // (back to sRGB through a fine table: 4,096 steps of linear light)
        let steps = 4096
        var toByte = [UInt8](repeating: 0, count: steps + 1)
        for i in 0...steps {
            let v = encode(Double(i) / Double(steps)) * 255
            toByte[i] = UInt8(max(0, min(255, v.rounded())))
        }
        let texels = rgba.count / 4
        var i = 0
        while i < texels {
            let o = i * 4
            let c = SIMD3<Double>(toLinear[Int(rgba[o])], toLinear[Int(rgba[o + 1])], toLinear[Int(rgba[o + 2])])
            let m = mask(c, stock: s)
            if m > 0 {
                let out = mixed(c, mask: m, target: t, stock: s)
                rgba[o] = toByte[Int((max(0, min(1, out.x)) * Double(steps)).rounded())]
                rgba[o + 1] = toByte[Int((max(0, min(1, out.y)) * Double(steps)).rounded())]
                rgba[o + 2] = toByte[Int((max(0, min(1, out.z)) * Double(steps)).rounded())]
            }
            i += 1
        }
    }

    /// A picture as the scene file keeps it (PNG or JPEG bytes) painted `target` where the livery
    /// yellow `stock` is: RGBA in sRGB, as RealityKit takes a colour picture.
    public static func paintedPicture(_ data: Data, target: String, stock: String) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
        return painted(image, target: target, stock: stock)
    }

    public static func painted(_ image: CGImage, target: String, stock: String) -> CGImage? {
        guard var bytes = rgba(image), let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        paint(rgba: &bytes, target: target, stock: stock)
        let w = image.width
        let h = image.height
        guard let provider = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
        let info = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue)
        return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space,
                       bitmapInfo: info, provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }

    /// A picture's texels as RGBA bytes in sRGB (top row first).
    public static func rgba(_ image: CGImage) -> [UInt8]? {
        let w = image.width
        let h = image.height
        guard w > 0, h > 0, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        var bytes = [UInt8](repeating: 0, count: w * h * 4)
        let info = CGImageAlphaInfo.premultipliedLast.rawValue
        let drawn = bytes.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) -> Bool in
            guard let context = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space, bitmapInfo: info) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        return drawn ? bytes : nil
    }

    /// The belt's height in the paint parts' own frame (apply-loadout.js patch: `lo + BELT * (hi - lo)`
    /// over the painted meshes' bounding boxes), from each part's lowest and highest y.
    public static func belt(lows: [Float], highs: [Float], at share: Double) -> Float {
        guard let lo = lows.min(), let hi = highs.max() else { return 0 }
        return lo + Float(share) * (hi - lo)
    }

    /// A paint part cut at the belt (y = `belt` in its own frame) for a two-tone: its corners with
    /// the new ones where an edge crosses the belt (position, normal and uv carried along the edge),
    /// and the triangles below and above. The game blends the two colours over 24 mm about the belt
    /// (`smoothstep(uPgBelt - 0.012, uPgBelt + 0.012, vPgY)`); the cut is sharp at its middle.
    public struct Cut: Equatable {
        public var positions: [SIMD3<Float>]
        public var normals: [SIMD3<Float>]
        public var uvs: [SIMD2<Float>]?
        public var below: [UInt32]
        public var above: [UInt32]
    }

    public static func cut(positions: [SIMD3<Float>], normals: [SIMD3<Float>], uvs: [SIMD2<Float>]?, indices: [UInt32], belt: Float) -> Cut {
        var out = Cut(positions: positions, normals: normals, uvs: uvs, below: [], above: [])
        // (a corner on an edge, made once for the edge however many triangles share it)
        var made: [UInt64: UInt32] = [:]
        func corner(_ a: UInt32, _ b: UInt32) -> UInt32 {
            let key = a < b ? (UInt64(a) << 32) | UInt64(b) : (UInt64(b) << 32) | UInt64(a)
            if let known = made[key] { return known }
            let pa = positions[Int(a)]
            let pb = positions[Int(b)]
            let t = (belt - pa.y) / (pb.y - pa.y)
            let p = pa + (pb - pa) * t
            let na = normals[Int(a)]
            let nb = normals[Int(b)]
            let n = na + (nb - na) * t
            let length = simd_length(n)
            out.positions.append(SIMD3(p.x, belt, p.z))
            out.normals.append(length > 0 ? n / length : na)
            if let uv = uvs {
                let ua = uv[Int(a)]
                let ub = uv[Int(b)]
                out.uvs?.append(ua + (ub - ua) * t)
            }
            let index = UInt32(out.positions.count - 1)
            made[key] = index
            return index
        }
        var k = 0
        while k + 2 < indices.count {
            let tri: [UInt32] = [indices[k], indices[k + 1], indices[k + 2]]
            k += 3
            var up: [Bool] = []
            for v in tri { up.append(positions[Int(v)].y >= belt) }
            var count = 0
            for side in up where side { count += 1 }
            if count == 3 { out.above.append(contentsOf: tri); continue }
            if count == 0 { out.below.append(contentsOf: tri); continue }
            // (the lone corner on its side of the belt, then the other two in the triangle's turn)
            let lone = count == 1 ? up.firstIndex(of: true)! : up.firstIndex(of: false)!
            let a = tri[lone]
            let b = tri[(lone + 1) % 3]
            let c = tri[(lone + 2) % 3]
            let ab = corner(a, b)
            let ac = corner(a, c)
            let loneSide: [UInt32] = [a, ab, ac]
            let twoSide: [UInt32] = [ab, b, c, ab, c, ac]
            if count == 1 {
                out.above.append(contentsOf: loneSide)
                out.below.append(contentsOf: twoSide)
            } else {
                out.below.append(contentsOf: loneSide)
                out.above.append(contentsOf: twoSide)
            }
        }
        return out
    }
}

/// A horn the shop sells as a sound file (horns.mjs hornSamples, drawn by the game's own synthesis
/// in the drive core): 16-bit mono PCM in a RIFF wave, which RealityKit's audio loads from a file.
public enum HornWave {
    public static func wav(samples: [Double], rate: Int) -> Data {
        var data = Data()
        func u32(_ v: UInt32) { var le = v.littleEndian; withUnsafeBytes(of: &le) { data.append(contentsOf: $0) } }
        func u16(_ v: UInt16) { var le = v.littleEndian; withUnsafeBytes(of: &le) { data.append(contentsOf: $0) } }
        let bytes = UInt32(samples.count * 2)
        data.append(contentsOf: Array("RIFF".utf8))
        u32(36 + bytes)
        data.append(contentsOf: Array("WAVE".utf8))
        data.append(contentsOf: Array("fmt ".utf8))
        u32(16)
        u16(1)
        u16(1)
        u32(UInt32(rate))
        u32(UInt32(rate * 2))
        u16(2)
        u16(16)
        data.append(contentsOf: Array("data".utf8))
        u32(bytes)
        for s in samples {
            let clipped = max(-1, min(1, s.isFinite ? s : 0))
            let v = Int16((clipped * 32767).rounded())
            u16(UInt16(bitPattern: v))
        }
        return data
    }
}
