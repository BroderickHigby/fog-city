import Foundation
import simd

/// The race's own effects as the web game makes them (waterfront/race/fx.js, run by the drive core:
/// visionos/core/race-fx.mjs): the tyre smoke a drifting or loose car leaves (race/tyre-smoke.mjs),
/// the rubber a drift lays on the road for a minute (drift-visuals/skid-marks.mjs), the sparks off
/// the side of the player's car that met a wall or a car, and the boost's flames at the rear bumpers
/// of the player's car and Dax's.
///
/// One reading a tick while a race runs (DriveCore.raceFx()): the puffs now, each with its look
/// (size, width, alpha) as tyre-smoke.mjs look() gives it; the marks laid since the last reading
/// (reading takes them); the live sparks; and the two cars' flames. The game's views are three.js;
/// what each draws is mirrored here (RaceSmoke: tyre-smoke-view.js's quads; RaceRubber:
/// skid-marks-view.js's bands; RaceSparks: fx.js's streaks; RaceFlames: its flame groups) and held
/// to the game's own views by RaceFxTests (Fixtures/reference-race-fx.json).
public struct RaceFx: Equatable {
    /// The packed layout, in race-fx.mjs's order (FX_HEAD, SMOKE_ROW, SKID_ROW, SPARK_ROW, FLAME_ROW).
    public static let head = ["puffs", "marks", "sparks", "cleared", "now"]
    public static let smokeRow = ["own", "kind", "x", "y", "z", "size", "width", "alpha", "rot", "shape", "flip", "dirx", "dirz"]
    public static let skidRow = ["x", "y", "z", "ax", "ay", "az", "len", "width", "strength", "born"]
    public static let sparkRow = ["x", "y", "z", "vx", "vy", "vz", "age", "life", "wide"]
    public static let flameRow = ["on", "x", "y", "z", "heading", "flicker"]

    /// raceFxInfo(): whether a race's effects run, the layout and the game file.
    public struct Info: Decodable, Equatable {
        public var on: Bool
        public var head: [String]
        public var smokeRow: [String]
        public var skidRow: [String]
        public var sparkRow: [String]
        public var flameRow: [String]
        public var source: String
    }

    /// A puff of smoke (or spray): the player's own or another car's, where its middle is, its look now.
    public struct Puff: Equatable {
        public var own: Bool
        public var spray: Bool
        /// x, the height of its middle (its floor + look's mid), z: game metres.
        public var position: SIMD3<Double>
        public var size: Double
        public var width: Double
        public var alpha: Double
        public var rot: Double
        /// Its billow in the atlas (0...3) and whether it is mirrored.
        public var shape: Int
        public var flip: Bool
        /// The way its car's trail runs (flat, unit).
        public var dirx: Double
        public var dirz: Double
    }

    /// A band of rubber (skid-marks.mjs): its middle, the unit vector along it, its length and width, how dark, when it was laid.
    public struct Mark: Equatable {
        public var position: SIMD3<Double>
        public var along: SIMD3<Double>
        public var length: Double
        public var width: Double
        public var strength: Double
        /// On the effects' clock (`now`).
        public var born: Double
    }

    /// A spark: where it is, its velocity (m/s), its age and its life (s), and how wide its streak
    /// is drawn (fx.js `k.wide ?? 1`: 2 for those struck off the floor by a landing).
    public struct Spark: Equatable {
        public var position: SIMD3<Double>
        public var velocity: SIMD3<Double>
        public var age: Double
        public var life: Double
        public var wide: Double

        public init(position: SIMD3<Double>, velocity: SIMD3<Double>, age: Double, life: Double, wide: Double = 1) {
            self.position = position
            self.velocity = velocity
            self.age = age
            self.life = life
            self.wide = wide
        }
    }

    /// A car's flames while its burst fires: `punch` in the burst's first push (fx.js `on > 1`), at the car, its flicker now.
    public struct Flame: Equatable {
        public var punch: Bool
        public var position: SIMD3<Double>
        public var heading: Double
        public var flicker: Double
    }

    /// The marks' ring was emptied before these marks (a new race).
    public var cleared: Bool
    /// The effects' clock (s): a mark's `born` is on it.
    public var now: Double
    public var puffs: [Puff]
    public var marks: [Mark]
    public var sparks: [Spark]
    public var player: Flame?
    public var dax: Flame?

    public init(cleared: Bool = false, now: Double = 0, puffs: [Puff] = [], marks: [Mark] = [], sparks: [Spark] = [], player: Flame? = nil, dax: Flame? = nil) {
        self.cleared = cleared
        self.now = now
        self.puffs = puffs
        self.marks = marks
        self.sparks = sparks
        self.player = player
        self.dax = dax
    }

    /// One reading of the core (race-fx.mjs packed); nil for numbers that are not one.
    public init?(packed p: [Double]) {
        let h = RaceFx.head.count, s = RaceFx.smokeRow.count, m = RaceFx.skidRow.count, k = RaceFx.sparkRow.count, f = RaceFx.flameRow.count
        guard p.count >= h + 2 * f else { return nil }
        let counts = p.prefix(3).map { $0 }
        guard counts.allSatisfy({ $0 >= 0 && $0 == $0.rounded() && $0 < 1e6 }) else { return nil }
        let puffs = Int(counts[0]), marks = Int(counts[1]), sparks = Int(counts[2])
        guard p.count == h + puffs * s + marks * m + sparks * k + 2 * f else { return nil }
        var at = h
        self.cleared = p[3] > 0.5
        self.now = p[4]
        self.puffs = (0..<puffs).map { i in
            let o = at + i * s
            return Puff(own: p[o] > 0.5, spray: p[o + 1] > 0.5, position: SIMD3(p[o + 2], p[o + 3], p[o + 4]), size: p[o + 5], width: p[o + 6], alpha: p[o + 7],
                        rot: p[o + 8], shape: Int(p[o + 9].rounded()), flip: p[o + 10] > 0.5, dirx: p[o + 11], dirz: p[o + 12])
        }
        at += puffs * s
        self.marks = (0..<marks).map { i in
            let o = at + i * m
            return Mark(position: SIMD3(p[o], p[o + 1], p[o + 2]), along: SIMD3(p[o + 3], p[o + 4], p[o + 5]), length: p[o + 6], width: p[o + 7], strength: p[o + 8], born: p[o + 9])
        }
        at += marks * m
        self.sparks = (0..<sparks).map { i in
            let o = at + i * k
            return Spark(position: SIMD3(p[o], p[o + 1], p[o + 2]), velocity: SIMD3(p[o + 3], p[o + 4], p[o + 5]), age: p[o + 6], life: p[o + 7], wide: p[o + 8])
        }
        at += sparks * k
        let flame = { (o: Int) -> Flame? in
            p[o] > 0 ? Flame(punch: p[o] > 1, position: SIMD3(p[o + 1], p[o + 2], p[o + 3]), heading: p[o + 4], flicker: p[o + 5]) : nil
        }
        self.player = flame(at)
        self.dax = flame(at + f)
    }
}

/// The game's sums where its views draw with them: JavaScript's Math.hypot as V8 computes it (each
/// value over the largest, squared and summed with Kahan's compensation, then the root times the
/// largest), so a quad lands where the game's does to the last bit; and three.js's smoothstep.
enum GameMath {
    static func hypot(_ values: Double...) -> Double {
        var largest = 0.0
        for v in values {
            if v.isNaN { return .nan }
            largest = max(largest, abs(v))
        }
        if largest == .infinity { return .infinity }
        if largest == 0 { return 0 }
        var sum = 0.0, compensation = 0.0
        for v in values {
            let n = abs(v) / largest
            let summand = n * n - compensation
            let preliminary = sum + summand
            compensation = (preliminary - sum) - summand
            sum = preliminary
        }
        return sum.squareRoot() * largest
    }

    /// `smooth(a, b, x)` of the game's views: 0 below a, 1 above b, the cubic between.
    static func smooth(_ a: Double, _ b: Double, _ x: Double) -> Double {
        let t = min(1, max(0, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)
    }

    /// A colour as three.js's Color(hex) holds it: linear, from its sRGB hex text ("#d3d8dd").
    static func linear(hex: String) -> SIMD3<Double> {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        let value = Int(digits, radix: 16) ?? 0
        let srgb = SIMD3(Double((value >> 16) & 255), Double((value >> 8) & 255), Double(value & 255)) / 255
        let one = { (c: Double) -> Double in c < 0.04045 ? c * 0.0773993808 : pow(c * 0.9478672986 + 0.0521327014, 2.4) }
        return SIMD3(one(srgb.x), one(srgb.y), one(srgb.z))
    }
}

/// The smoke as the game's view draws it (waterfront/race/tyre-smoke-view.js write): each puff an
/// upright quad facing the eye (tilted to face it from above), as wide as its look and wider seen
/// side on to its trail, turned a little by its own curl; its normals rounded like a ball's; its
/// alpha thinned near the eye, far off and, for the player's own, between the eye and his car and in
/// a short zone round it. Back to front from the eye, the player's own in one draw and the rest in
/// another, each up to its cap.
public struct RaceSmoke {
    /// One quad: its corners in the game's order (0: bottom left, 1: bottom right, 2: top left, 3:
    /// top right, as the eye sees it; the triangles 0, 1, 2 and 2, 1, 3), each corner's normal and
    /// uv in the billows' atlas, the quad's alpha, and whether it is spray.
    public struct Quad: Equatable {
        public var corners: [SIMD3<Float>]
        public var normals: [SIMD3<Float>]
        public var uvs: [SIMD2<Float>]
        public var alpha: Float
        public var spray: Bool
    }

    public let look: SceneManifest.RaceFxShapes.Smoke
    /// The player's own smoke's extra under a low sun (tyre-smoke-view.js dimLift: 1 when the sun is high).
    public var ownGain: Double

    public init(look: SceneManifest.RaceFxShapes.Smoke, ownGain: Double = 1) {
        self.look = look
        self.ownGain = ownGain
    }

    /// The share of a low sun's lift (tyre-smoke-view.js dimness: 0 by day, toward 1 at the horizon),
    /// for a sun `elevation` radians up at `intensity`.
    public func dimness(elevation: Double, intensity: Double) -> Double {
        guard intensity >= look.dimLift.sunAtLeast else { return 0 }
        return 1 - GameMath.smooth(look.dimLift.elevation[0], look.dimLift.elevation[1], elevation)
    }

    /// The two draws (the player's own, the rest), each back to front from `eye` and up to its cap
    /// (TYRE_SMOKE.caps: the player's; Dax's and eight others' for the rest). `car`: the player's car.
    public func draws(_ fx: RaceFx, eye: SIMD3<Double>, car: (x: Double, z: Double, heading: Double)?) -> (own: [Quad], rest: [Quad]) {
        let far = { (p: RaceFx.Puff) -> Double in pow(p.position.x - eye.x, 2) + pow(p.position.z - eye.z, 2) }
        // (Array.prototype.sort is stable: a tie keeps the smoke's own order)
        let sorted = { (list: [RaceFx.Puff]) -> [RaceFx.Puff] in
            list.enumerated().map { (far($0.element), $0.offset, $0.element) }
                .sorted { $0.0 != $1.0 ? $0.0 > $1.0 : $0.1 < $1.1 }.map(\.2)
        }
        let mine = sorted(fx.puffs.filter(\.own)), others = sorted(fx.puffs.filter { !$0.own })
        let caps = look.caps
        return (write(mine, eye: eye, car: car, own: true, cap: caps.player), write(others, eye: eye, car: nil, own: false, cap: caps.dax + caps.other * 8))
    }

    /// tyre-smoke-view.js write: the quads of `list` (already back to front) as the game writes them.
    public func write(_ list: [RaceFx.Puff], eye: SIMD3<Double>, car: (x: Double, z: Double, heading: Double)?, own: Bool, cap: Int) -> [Quad] {
        let Sh = look.shade, Z = look.zone, near = own ? look.near.own : look.near.other, F = look.far, V = look.veil
        let smooth = GameMath.smooth
        var out: [Quad] = []
        let fx = car.map { sin($0.heading) } ?? 0, fz = car.map { -cos($0.heading) } ?? 0
        for p in list {
            if out.count >= cap { break }
            let cy = p.position.y
            let dx = p.position.x - eye.x, dz = p.position.z - eye.z, dc = GameMath.hypot(dx, cy - eye.y, dz)
            var a = p.alpha * smooth(near[0], near[1], dc) * (own ? ownGain * (V.keep + (1 - V.keep) * smooth(V.from, V.to, dc)) : 1) * (1 - F.most * smooth(F.from, F.to, dc))
            if own, let car {
                let along = (p.position.x - car.x) * fx + (p.position.z - car.z) * fz, side = abs((p.position.x - car.x) * -fz + (p.position.z - car.z) * fx)
                let inZone = smooth(Z.from - 0.5, Z.from, along) * (1 - smooth(Z.to, Z.to + 0.6, along)) * (1 - smooth(0.95 + Z.side, 0.95 + Z.side + 0.8, side))
                a *= 1 - (1 - Z.keep) * inZone
            }
            if a < 0.004 { continue }
            var h = GameMath.hypot(dx, dz)
            if h == 0 { h = 1 }
            let cxr = -dz / h, czr = dx / h
            let sideOn = abs(p.dirx * cxr + p.dirz * czr)
            let w = p.width * (1 + look.along * sideOn) / 2, up = p.size / 2
            let nx = -dx / h, nz = -dz / h
            let u0 = Double(p.shape % 2) * 0.5, v0 = Double(p.shape / 2) * 0.5
            var tl = GameMath.hypot(dx, cy - eye.y, dz)
            if tl == 0 { tl = 1 }
            let tx = -dx / tl, ty = (eye.y - cy) / tl, tz = -dz / tl
            var bux = ty * czr, buy = tz * cxr - tx * czr, buz = -ty * cxr
            var bl = GameMath.hypot(bux, buy, buz)
            if bl == 0 { bl = 1 }
            bux /= bl; buy /= bl; buz /= bl
            if buy < 0 { bux = -bux; buy = -buy; buz = -buz }
            let rc = cos(p.rot * 0.35), rs = sin(p.rot * 0.35)
            var quad = Quad(corners: [], normals: [], uvs: [], alpha: Float(min(1, a)), spray: p.spray)
            for k in 0..<4 {
                let sx: Double = k % 2 == 1 ? 1 : -1, sy: Double = k < 2 ? -1 : 1
                let qx = sx * w * rc - sy * up * rs, qy = sx * w * rs + sy * up * rc
                quad.corners.append(SIMD3(Float(p.position.x + cxr * qx + bux * qy), Float(cy + buy * qy), Float(p.position.z + czr * qx + buz * qy)))
                let ex = nx * Sh.toward + cxr * Sh.side * sx, ey = sy > 0 ? Sh.top : Sh.bottom, ez = nz * Sh.toward + czr * Sh.side * sx, el = GameMath.hypot(ex, ey, ez)
                quad.normals.append(SIMD3(Float(ex / el), Float(ey / el), Float(ez / el)))
                quad.uvs.append(SIMD2(Float(u0 + ((p.flip ? -sx : sx) > 0 ? 0.5 : 0)), Float(v0 + (sy > 0 ? 0.5 : 0))))
            }
            out.append(quad)
        }
        return out
    }

    /// The triangles of a quad's corners, as the game's index (i, i+1, i+2, i+2, i+1, i+3).
    public static let corners: [UInt32] = [0, 1, 2, 2, 1, 3]

    /// How many steps of alpha the app's picture holds (RaceSmoke.level), each a copy of the billows.
    public static let alphaLevels = 16
    /// The atlas of levels: `alphaLevels` copies of the billows in a square of side `levelGrid`.
    public static let levelGrid = 4

    /// The step of the app's picture a quad of alpha `alpha` reads: steps squared, so a fading puff
    /// steps finely (level 0: nothing).
    public static func level(alpha: Float) -> Int {
        let n = Float(alphaLevels - 1)
        return Int((min(max(alpha, 0), 1).squareRoot() * n).rounded())
    }

    /// The alpha of a step of the app's picture.
    public static func levelAlpha(_ level: Int) -> Float {
        let t = Float(level) / Float(alphaLevels - 1)
        return t * t
    }

    /// Where a quad's uv in the game's atlas lies in the app's picture of levels (`levelGrid` square;
    /// level 0 at the top left, rows downward; uv from the bottom left, as the game's canvas texture is flipped).
    public static func atlasUV(_ uv: SIMD2<Float>, level: Int) -> SIMD2<Float> {
        let g = Float(levelGrid), column = Float(level % levelGrid), row = Float(level / levelGrid)
        return SIMD2((column + uv.x) / g, (g - 1 - row + uv.y) / g)
    }

    /// The app's picture of levels from the game's billows' alpha (`shapes`, width x height, top row
    /// first): each level a copy at that alpha, one byte a texel (`side` = width x levelGrid).
    public static func levelTexels(shapes: [UInt8], width: Int, height: Int) -> [UInt8] {
        let g = levelGrid, side = width * g
        var out = [UInt8](repeating: 0, count: side * height * g)
        for level in 0..<alphaLevels {
            let scale = levelAlpha(level), ox = (level % g) * width, oy = (level / g) * height
            for y in 0..<height {
                for x in 0..<width {
                    out[(oy + y) * side + ox + x] = UInt8((Float(shapes[y * width + x]) * scale).rounded())
                }
            }
        }
        return out
    }
}

/// The rubber as the game's view draws it (drift-visuals/skid-marks-view.js): a ring of
/// SKID.count flat bands, the oldest going first, each lying on the road along its own slope (the
/// basis: across = up x along, the road's normal = along x across), dark (the view's colour at its
/// opacity), held whole for `hold` s and faded out by `life` s, each pulled `pull` m toward the eye
/// so it shows over the drawn asphalt.
public struct RaceRubber {
    /// A band in the ring: its corners (game metres, as the view's flat plane, PlaneGeometry(1, 1)
    /// laid flat: 0 and 1 at its far end, 2 and 3 at its near one; 0 and 2 on its left), when it was laid, how dark.
    public struct Band: Equatable {
        public var corners: [SIMD3<Double>]
        public var born: Double
        public var strength: Double
    }

    public let look: SceneManifest.RaceFxShapes.Skid
    public private(set) var ring: [Band?]
    /// How many bands have been laid since the ring was last emptied (the next goes at `laid % count`).
    public private(set) var laid = 0

    public init(look: SceneManifest.RaceFxShapes.Skid) {
        self.look = look
        ring = Array(repeating: nil, count: max(look.count, 1))
    }

    /// The view's instance matrix for a mark (column major: across x width, the road's normal, along x length, the middle).
    public static func matrix(_ k: RaceFx.Mark) -> simd_double4x4 {
        // (three's crossVectors, then normalize: times one over its length, or 1)
        let cross = { (a: SIMD3<Double>, b: SIMD3<Double>) -> SIMD3<Double> in SIMD3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x) }
        let unit = { (v: SIMD3<Double>) -> SIMD3<Double> in
            var l = (v.x * v.x + v.y * v.y + v.z * v.z).squareRoot()
            if l == 0 { l = 1 }
            return v * (1 / l)
        }
        let across = unit(cross(SIMD3(0, 1, 0), k.along)), normal = unit(cross(k.along, across))
        return simd_double4x4(columns: (SIMD4(across * k.width, 0), SIMD4(normal, 0), SIMD4(k.along * k.length, 0), SIMD4(k.position, 1)))
    }

    /// The four corners of the view's flat plane (x across, z along: (-.5, -.5), (.5, -.5), (-.5, .5), (.5, .5)) through a mark's matrix.
    public static func corners(_ k: RaceFx.Mark) -> [SIMD3<Double>] {
        let m = matrix(k)
        return [(-0.5, -0.5), (0.5, -0.5), (-0.5, 0.5), (0.5, 0.5)].map { (x, z) in
            let v = m * SIMD4<Double>(x, 0, z, 1)
            return SIMD3(v.x, v.y, v.z)
        }
    }

    /// The plane's uv at each corner (u across the band, as the rubber's picture runs).
    public static let cornerU: [Float] = [0, 1, 0, 1]

    /// The reading's marks into the ring (after emptying it when the reading says so).
    public mutating func apply(_ fx: RaceFx) {
        if fx.cleared {
            ring = Array(repeating: nil, count: ring.count)
            laid = 0
        }
        for k in fx.marks {
            ring[laid % ring.count] = Band(corners: RaceRubber.corners(k), born: k.born, strength: k.strength)
            laid += 1
        }
    }

    /// A band's opacity at `now` on the effects' clock (the view's shader: its strength, whole for
    /// `hold` s, gone by `life`; none before it is laid), times the view's own opacity.
    public func alpha(_ band: Band, now: Double) -> Double {
        let age = now - band.born
        guard age >= -0.05 else { return 0 }
        return look.opacity * band.strength * (1 - GameMath.smooth(look.hold, look.life, age))
    }

    /// A corner pulled toward the eye (the view's vertex shader: `pull` m nearer, never past the eye; within half a metre as at half a metre).
    public func pulled(_ v: SIMD3<Double>, eye: SIMD3<Double>) -> SIMD3<Double> {
        let d = v - eye, l = simd_length(d)
        return eye + d * max(0, 1 - look.pull / max(l, 0.5))
    }

    /// The rubber's band across (the game's picture, 64 x 8, one row of it: its rows are alike).
    public static func bandAlpha(_ mark: [UInt8], width: Int) -> [UInt8] { Array(mark.prefix(width)) }

    /// The app's picture of levels for the rubber: `levels` rows, each the band across at that alpha.
    public static let alphaLevels = 256
    public static func levelTexels(band: [UInt8]) -> [UInt8] {
        var out = [UInt8](repeating: 0, count: band.count * alphaLevels)
        for row in 0..<alphaLevels {
            let level = Float(alphaLevels - 1 - row) / Float(alphaLevels - 1)
            for (x, a) in band.enumerated() { out[row * band.count + x] = UInt8((Float(a) * level).rounded()) }
        }
        return out
    }
    /// The v of a band of `alpha` in that picture (row `255 - level` from the top, at its middle).
    public static func v(alpha: Double) -> Float {
        let level = Int((min(max(alpha, 0), 1) * Double(alphaLevels - 1)).rounded())
        return (Float(level) + 0.5) / Float(alphaLevels)
    }
}

/// The sparks as fx.js draws them: each a thin streak along its motion with its face turned to the
/// eye, never a line seen edge on (the unit quad's y along its velocity, its x across that and the
/// way to the eye; as wide as `(.008 x life + .006) x wide`, as long as `.05 + speed x .035` up to
/// 0.55 m), its colour from yellow-white to red as it dies, over the view's own colour.
public enum RaceSparks {
    public struct Streak: Equatable {
        public var position: SIMD3<Double>
        /// fx.js's basis (makeBasis(wide, dir, face)): across the flight, along it, toward the eye.
        public var across: SIMD3<Double>
        public var along: SIMD3<Double>
        public var facing: SIMD3<Double>
        public var scale: SIMD3<Double>
        public var colour: SIMD3<Double>
    }

    /// A spark's streak seen from `eye` (the camera's place, the game's metres).
    public static func streak(_ k: RaceFx.Spark, eye: SIMD3<Double>) -> Streak {
        let v = k.velocity, sp = GameMath.hypot(v.x, v.y, v.z), len = min(0.55, 0.05 + sp * 0.035), life = 1 - k.age / k.life
        let along = unit(v)
        let toEye: SIMD3<Double> = eye - k.position
        let across = unit(cross(along, toEye))
        let facing = cross(across, along)
        let width = (0.008 * life + 0.006) * k.wide
        return Streak(position: k.position, across: across, along: along, facing: facing, scale: SIMD3(width, len, 1), colour: SIMD3(1, 0.55 + 0.4 * life, 0.2 + 0.5 * life))
    }

    /// three's Vector3.normalize: times one over its length, or 1.
    static func unit(_ v: SIMD3<Double>) -> SIMD3<Double> {
        var l = (v.x * v.x + v.y * v.y + v.z * v.z).squareRoot()
        if l == 0 { l = 1 }
        return v * (1 / l)
    }

    /// three's Vector3.crossVectors(a, b).
    static func cross(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> SIMD3<Double> {
        let x = a.y * b.z - a.z * b.y
        let y = a.z * b.x - a.x * b.z
        let z = a.x * b.y - a.y * b.x
        return SIMD3(x, y, z)
    }

    /// three's Matrix4.makeBasis(across, along, facing).scale(scale).setPosition(position), column major.
    public static func matrix(_ s: Streak) -> simd_double4x4 {
        let c0: SIMD3<Double> = s.across * s.scale.x
        let c1: SIMD3<Double> = s.along * s.scale.y
        let c2: SIMD3<Double> = s.facing * s.scale.z
        return simd_double4x4(columns: (SIMD4(c0, 0), SIMD4(c1, 0), SIMD4(c2, 0), SIMD4(s.position, 1)))
    }
}

/// The boost's flames as fx.js places them: the car's flame group at the car, turned with it; each
/// cone fattened (more in the burst's first push) and stretched along the car by the flicker, each
/// halo sized by it, the light on the road brighter with it.
public enum RaceFlames {
    /// A cone's scale: across (x and y, `on > 1 ? 1.45 : 1.1`) and along the car (z, by the flicker).
    public static func coneScale(_ f: RaceFx.Flame) -> SIMD3<Double> {
        let girth = f.punch ? 1.45 : 1.1
        let along = (f.punch ? 1.9 : 1.2) * (0.9 + 0.15 * f.flicker)
        return SIMD3(girth, girth, along)
    }
    /// A halo's scale (all three) or the light on the road's opacity, for a flame now.
    public static func haloScale(_ f: RaceFx.Flame) -> Double { (f.punch ? 1.8 : 1.05) * (0.85 + 0.3 * f.flicker) }
    public static func lightOpacity(_ f: RaceFx.Flame) -> Double { (f.punch ? 0.6 : 0.36) * (0.8 + 0.25 * f.flicker) }
    /// The group's turn about up (three's rotation.y): the car's heading, negated (it faces -z).
    public static func yaw(_ f: RaceFx.Flame) -> Double { -f.heading }

    /// fx.js flameMaterial's fragment at `t` along the flame (0 at the nozzle, 1 at the tip), its
    /// knots run on by `phase` (the shader's `uTime * 38`), for a cone of `core` (0 the outer, 1 the
    /// white-hot inner) in `colour` (linear): the colour it adds. Seen straight on (the view's turn
    /// is the head's, so `through` is taken as its middle) and the shader's fine lick at its mean.
    public static func shade(t: Double, phase: Double, core: Double, colour: SIMD3<Double>, through: Double = 0.5, lick: Double = 0.85) -> SIMD3<Double> {
        let knots = 0.72 + 0.28 * sin(t * 26 - phase)
        let a = pow(1 - t, 1.5) * GameMath.smooth(0, 0.06, t) * knots * lick * (0.55 + 0.45 * pow(through, 0.7))
        let hot = SIMD3<Double>(1, 0.97, 0.9), m = GameMath.smooth(0, 0.55 + (0.2 - 0.55) * (1 - core), t)
        let col = hot + (colour - hot) * m
        return col * a * (1 + 0.6 * core)
    }

    /// The flames' glow picture (fx.js glowTexture: a 64-px canvas, a radial gradient from 1 to 31 px
    /// round its middle, white, alpha 1 at its heart, .45 at three tenths, 0 at its edge), one byte of alpha a texel.
    public static func glowTexels(side: Int = 64) -> [UInt8] {
        let stops: [(Double, Double)] = [(0, 1), (0.3, 0.45), (1, 0)]
        var out = [UInt8](repeating: 0, count: side * side)
        let c = Double(side) / 2
        for y in 0..<side {
            for x in 0..<side {
                let d = ((Double(x) + 0.5 - c) * (Double(x) + 0.5 - c) + (Double(y) + 0.5 - c) * (Double(y) + 0.5 - c)).squareRoot()
                let t = min(1, max(0, (d - 1) / (c - 2)))
                var a = 0.0
                for i in 1..<stops.count where t <= stops[i].0 || i == stops.count - 1 {
                    let (t0, a0) = stops[i - 1], (t1, a1) = stops[i]
                    a = a0 + (a1 - a0) * min(1, max(0, (t - t0) / (t1 - t0)))
                    break
                }
                out[y * side + x] = UInt8((a * 255).rounded())
            }
        }
        return out
    }
}
