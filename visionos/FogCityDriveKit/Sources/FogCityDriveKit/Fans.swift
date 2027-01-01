import Foundation
import simd

/// The opening race's fans: the web game's cast along the course's kerbs, each with the look the
/// game's race view gives them (visionos/tools/export-fans.mjs writes the record from the game's own
/// waterfront/race/fans-city.mjs, fans-view.js member, park-life/figures.js lookFor and
/// near-bodies.js parkPrint). The app hands the record's text to the core (DriveCore.cheer) and
/// draws each fan the core poses (FanInSight) with this record's look.
public struct FansRecord: Decodable {
    /// The view's card recipe (fans-view.js makeCard and holdCard): a canvas of `canvas` pixels
    /// filled with the slogan's paper (`paper` by its place in `signs`, wrapping), a border of
    /// `line` pixels in `ink` round `border` (x, y, width, height), the slogan's lines in `ink`, in
    /// `font`, centred on `centre`, the first line's baseline at `baseline` and each next one
    /// `leading` lower, squeezed to `maxWidth`; on a plane of `size` metres lifted `lift` up, with
    /// a plain `back`, held `ahead` metres in front of the wrists.
    public struct Card: Decodable, Equatable {
        public struct Font: Decodable, Equatable {
            public var weight: Double
            public var px: Double
            public var family: String
        }
        public var canvas: [Double]
        public var paper: [String]
        public var ink: String
        public var line: Double
        public var border: [Double]
        public var font: Font
        public var centre: Double
        public var baseline: Double
        public var leading: Double
        public var maxWidth: Double
        public var size: [Double]
        public var lift: Double
        public var back: String
        public var ahead: Double

        /// The paper of the slogan at `sign` in the record's signs.
        public func paper(sign: Int) -> String { paper.isEmpty ? "#ffffff" : paper[((sign % paper.count) + paper.count) % paper.count] }
    }
    public struct Flags: Decodable, Equatable {
        public var skirt: Int
        public var shorts: Int
        public var shortSleeve: Int
        public var skates: Int
        public var print: Int
    }
    public struct View: Decodable, Equatable {
        public struct Setting: Decodable, Equatable {
            public var budget: Int
            public var reach: Double
        }
        public var full: Setting
        public var light: Setting
    }

    public var format: String
    public var formatVersion: Int
    public var count: Int
    public var columns: [String]
    /// The looks' colours, linear red, green and blue (three.js's, as the game's figures take them).
    public var colours: [[Double]]
    public var signs: [String]
    public var actions: [String]
    public var look: [String]
    public var flags: Flags
    public var card: Card
    public var view: View
    /// A row of `columns` numbers a fan, in the cast's order.
    public var fans: [[Double]]

    public static let format = "fog-city-vision-fans"
    public static let formatVersion = 1

    /// The record from its JSON (nil for one of another format or version).
    public static func decode(_ data: Data) -> FansRecord? {
        guard let record = try? JSONDecoder().decode(FansRecord.self, from: data),
              record.format == format, record.formatVersion == formatVersion, record.fans.count == record.count else { return nil }
        return record
    }

    /// The look of the fan at `index` of the cast (nil for a row the record cannot give one for).
    public func look(of index: Int) -> FanLook? {
        guard index >= 0, index < fans.count else { return nil }
        let row = fans[index]
        func at(_ name: String) -> Double? {
            guard let i = columns.firstIndex(of: name), i < row.count else { return nil }
            return row[i]
        }
        func colour(_ name: String) -> Int? {
            guard let v = at(name), v >= 0, Int(v) < colours.count else { return nil }
            return Int(v)
        }
        guard let skin = colour("skin"), let hair = colour("hair"), let torso = colour("torso"), let sleeve = colour("sleeve"),
              let pants = colour("pants"), let shoes = colour("shoes"), let style = at("style"), let flagged = at("flags") else { return nil }
        let bits = Int(flagged)
        return FanLook(skin: skin, hair: hair, torso: torso, sleeve: sleeve, pants: pants, shoes: shoes, style: Int(style),
                       skirt: bits & flags.skirt != 0, shorts: bits & flags.shorts != 0, shortSleeve: bits & flags.shortSleeve != 0,
                       skates: bits & flags.skates != 0, print: bits & flags.print != 0)
    }
}

/// A fan's look as figures.js lookFor gives it (the colours are places in FansRecord.colours):
/// the hair style (0 short, 1 long, 2 bun, 3 none), and whether the look is a print's
/// (near-bodies.js parkPrint: the hair drawn as the print's cap).
public struct FanLook: Equatable {
    public var skin: Int
    public var hair: Int
    public var torso: Int
    public var sleeve: Int
    public var pants: Int
    public var shoes: Int
    public var style: Int
    public var skirt: Bool
    public var shorts: Bool
    public var shortSleeve: Bool
    public var skates: Bool
    public var print: Bool

    public init(skin: Int, hair: Int, torso: Int, sleeve: Int, pants: Int, shoes: Int, style: Int, skirt: Bool, shorts: Bool, shortSleeve: Bool, skates: Bool, print: Bool) {
        self.skin = skin; self.hair = hair; self.torso = torso; self.sleeve = sleeve; self.pants = pants; self.shoes = shoes
        self.style = style; self.skirt = skirt; self.shorts = shorts; self.shortSleeve = shortSleeve; self.skates = skates; self.print = print
    }
}

/// The numbers of a fan's body that Figures.person reads (rig.mjs bodyDims's).
public struct FanBody: Equatable {
    public var H: Double
    public var girth: Double
    public var torso: Double
    public var headR: Double
    public var ankleY: Double
    public var footLen: Double
}

/// A fan's joints as rig.mjs solvePose gives them, in the fan's own frame: P (the hips' middle),
/// the pelvis's, chest's and head's turns (nine numbers each, row by row) and the other joints.
public struct FanJoints: Equatable {
    public var P = SIMD3<Double>()
    public var Rp = [Double](repeating: 0, count: 9)
    public var Rc = [Double](repeating: 0, count: 9)
    public var Rh = [Double](repeating: 0, count: 9)
    public var hipL = SIMD3<Double>(), hipR = SIMD3<Double>(), neck = SIMD3<Double>()
    public var shL = SIMD3<Double>(), shR = SIMD3<Double>(), head = SIMD3<Double>()
    public var elL = SIMD3<Double>(), elR = SIMD3<Double>(), wrL = SIMD3<Double>(), wrR = SIMD3<Double>()
    public var knL = SIMD3<Double>(), knR = SIMD3<Double>(), anL = SIMD3<Double>(), anR = SIMD3<Double>()
    public var toL = SIMD3<Double>(), toR = SIMD3<Double>()
    public init() {}
}

/// A fan the core drew after a tick (core/fans.mjs FAN_ROW): their place in the cast, where they
/// stand and face, the card when they hold it (its slogan's place in the record's signs, its
/// centre and its turns), how far from the eye, their body and their joints.
/// A fan the race's view gives one of the game's skinned crowd bodies in place of the figure
/// (core/fans.mjs FAN_BODY_ROW: fans-view.js `near.choose`, the nearest within 32 m, 14 at most):
/// which fan (its slot, FanInSight.fan), the near body it wears (the crowd's file fans-view.js
/// member deals; -1 for one the scene lacks), the mouth solvePose opens, and its switches
/// (FAN_BODY_FLAGS).
public struct FanSkinned: Equatable {
    public var fan: Int
    public var body: Int
    public var mouth: Double
    public var flags: Int
    /// A dancer or visitor standing (near-bodies.js pose's `upright`): the shoes turn with the step.
    public var upright: Bool { flags & 1 != 0 }
    public var pointL: Bool { flags & 2 != 0 }
    public var pointR: Bool { flags & 4 != 0 }
    /// Down: not stood on the ground.
    public var ground: Bool { flags & 8 != 0 }
    /// The look is a print, which near-bodies.js fits to the body (its flares and pressed hair): the
    /// headset keeps the figure, in the print's colours.
    public var print: Bool { flags & 16 != 0 }
    /// The game's person id of a fan (fans-view.js: `id: 9e6 + f.slot`), the near people's id of their body.
    public var id: Int { Self.idBase + fan }
    public static let idBase = 9_000_000

    public init(fan: Int, body: Int, mouth: Double, flags: Int) {
        self.fan = fan
        self.body = body
        self.mouth = mouth
        self.flags = flags
    }

    /// A skinned fan's numbers in a packed list.
    public static let width = 4

    /// The skinned fans of a packed list (DriveCore.fanBodies; an unfinished last row is left out).
    public static func bodies(packed v: [Double]) -> [FanSkinned] {
        // (spelled out: CI's compiler gave up type-checking the stride-and-map of this)
        var out: [FanSkinned] = []
        var at = 0
        while at + width <= v.count {
            let fan: Int = Int(v[at]), body: Int = Int(v[at + 1]), flags: Int = Int(v[at + 3])
            out.append(FanSkinned(fan: fan, body: body, mouth: v[at + 2], flags: flags))
            at += width
        }
        return out
    }
}

public struct FanInSight: Equatable {
    public var fan: Int
    public var x: Double
    public var y: Double
    public var z: Double
    public var heading: Double
    /// The slogan of the card this fan holds (-1: none; one card a slogan, as the view has it).
    public var card: Int
    public var cardAt: SIMD3<Double>
    public var cardYaw: Double
    public var cardRoll: Double
    public var distance: Double
    public var body: FanBody
    public var joints: FanJoints

    /// A fan's numbers in a packed list (core/fans.mjs FAN_ROW).
    public static let width = 96

    /// The fans of a packed list (rows of `width` numbers; an unfinished last row is left out).
    public static func fans(packed v: [Double]) -> [FanInSight] {
        var out: [FanInSight] = []
        out.reserveCapacity(v.count / width)
        var at = 0
        while at + width <= v.count {
            var n = at
            func next() -> Double { defer { n += 1 }; return v[n] }
            func three() -> SIMD3<Double> { SIMD3(next(), next(), next()) }
            func nine() -> [Double] { (0..<9).map { _ in next() } }
            let fan = Int(next()), x = next(), y = next(), z = next(), heading = next()
            let card = Int(next()), cardAt = three(), cardYaw = next(), cardRoll = next(), distance = next()
            let body = FanBody(H: next(), girth: next(), torso: next(), headR: next(), ankleY: next(), footLen: next())
            var j = FanJoints()
            j.P = three(); j.Rp = nine(); j.Rc = nine(); j.Rh = nine()
            j.hipL = three(); j.hipR = three(); j.neck = three(); j.shL = three(); j.shR = three(); j.head = three()
            j.elL = three(); j.elR = three(); j.wrL = three(); j.wrR = three()
            j.knL = three(); j.knR = three(); j.anL = three(); j.anR = three(); j.toL = three(); j.toR = three()
            out.append(FanInSight(fan: fan, x: x, y: y, z: z, heading: heading, card: card, cardAt: cardAt, cardYaw: cardYaw, cardRoll: cardRoll,
                                  distance: distance, body: body, joints: j))
            at += width
        }
        return out
    }

    /// The fan's numbers as the core packed them (`width` of them, in its order).
    public var row: [Double] {
        var out: [Double] = [Double(fan), x, y, z, heading, Double(card), cardAt.x, cardAt.y, cardAt.z, cardYaw, cardRoll, distance,
                             body.H, body.girth, body.torso, body.headR, body.ankleY, body.footLen]
        out.reserveCapacity(Self.width)
        let j = joints
        func three(_ v: SIMD3<Double>) { out += [v.x, v.y, v.z] }
        three(j.P); out += j.Rp; out += j.Rc; out += j.Rh
        for v in [j.hipL, j.hipR, j.neck, j.shL, j.shR, j.head, j.elL, j.elR, j.wrL, j.wrR, j.knL, j.knR, j.anL, j.anR, j.toL, j.toR] { three(v) }
        return out
    }

    /// The card's turn: three's Euler (0, yaw, roll) in the order YXZ (fans-view.js holdCard).
    public var cardTurn: simd_quatd {
        simd_quatd(angle: cardYaw, axis: SIMD3(0, 1, 0)) * simd_quatd(angle: cardRoll, axis: SIMD3(0, 0, 1))
    }
}

/// The shapes Figures.person draws a person with (figures.js `this.m`; the scene's fans file has
/// one node each, by name).
public enum FanPart: Int, CaseIterable {
    case torso, hips, skirt, head, hair0, hair1, hair2, limb, ball, shoe, skate

    public var name: String { String(describing: self) }
    /// Hair is drawn in the hair material (figures.js hairMat: roughness 0.6).
    public var isHair: Bool { self == .hair0 || self == .hair1 || self == .hair2 }
}

/// One instance Figures.put writes: a shape, its colour (a place in FansRecord.colours) and its
/// basis columns X, Y, Z (world, scaled) at P.
public struct FanPiece: Equatable {
    public var part: FanPart
    public var colour: Int
    public var x: SIMD3<Double>
    public var y: SIMD3<Double>
    public var z: SIMD3<Double>
    public var p: SIMD3<Double>

    /// The piece as RealityKit can place it: a turn, a scale along each of the shape's axes and a
    /// place (all in the game's frame). Figures.limb's basis is right-handed (Z = X x u); a basis
    /// handed the other way (as limb's was) has its Z turned round, and its shape, the same seen
    /// mirrored through Z, is drawn unmirrored, as RealityKit needs.
    public var placement: (rotation: simd_quatd, scale: SIMD3<Double>, translation: SIMD3<Double>) {
        let sx = simd_length(x), sy = simd_length(y), sz = simd_length(z)
        var zz = z
        if simd_dot(simd_cross(x, y), z) < 0 { zz = -z }
        let unit = { (v: SIMD3<Double>, s: Double) in s > 1e-12 ? v / s : SIMD3<Double>() }
        var ux = unit(x, sx), uy = unit(y, sy), uz = unit(zz, sz)
        // (a shape squashed flat along one axis keeps a turn made from the other two)
        if sx <= 1e-12 { ux = simd_normalize(simd_cross(uy, uz)) }
        if sy <= 1e-12 { uy = simd_normalize(simd_cross(uz, ux)) }
        if sz <= 1e-12 { uz = simd_normalize(simd_cross(ux, uy)) }
        let turn = simd_quatd(simd_double3x3(columns: (ux, uy, uz)))
        return (turn, SIMD3(sx, sy, sz), p)
    }

    /// The piece's matrix as Figures.put writes it (columns X, Y, Z, P).
    public var matrix: simd_double4x4 {
        simd_double4x4(columns: (SIMD4(x, 0), SIMD4(y, 0), SIMD4(z, 0), SIMD4(p, 1)))
    }
}

/// waterfront/park-life/figures.js Figures.person and the pieces it draws through (limb, framed,
/// hand, ball), line for line (FANS_FIGURE_LINES in visionos/tests/drift-guard.spec-node.mjs holds them):
/// a solved person as the shapes the game instances, in the game's order. The drive core poses
/// the fans; this draws them, as the game draws its fans past its few skinned bodies.
public enum FanFigure {
    /// figures.js REF_H: the adult the shapes are made for.
    public static let refH = 1.72

    /// `put`: what Figures.put is handed, an instance at a time.
    public static func pieces(_ fan: FanInSight, look: FanLook) -> [FanPiece] {
        var out: [FanPiece] = []
        out.reserveCapacity(24)
        let j = fan.joints, d = fan.body
        let c = cos(fan.heading), s = sin(fan.heading)
        let (wx, wy, wz) = (fan.x, fan.y, fan.z)
        func W(_ v: SIMD3<Double>) -> SIMD3<Double> { SIMD3(wx + v.x * c - v.z * s, wy + v.y, wz + v.x * s + v.z * c) }
        func Wd(_ x: Double, _ y: Double, _ z: Double) -> SIMD3<Double> { SIMD3(x * c - z * s, y, x * s + z * c) }
        func col(_ R: [Double], _ k: Int) -> SIMD3<Double> { Wd(R[k], R[3 + k], R[6 + k]) }
        func put(_ part: FanPart, _ X: SIMD3<Double>, _ Y: SIMD3<Double>, _ Z: SIMD3<Double>, _ P: SIMD3<Double>, _ colour: Int) {
            out.append(FanPiece(part: part, colour: colour, x: X, y: Y, z: Z, p: P))
        }
        func limb(_ A: SIMD3<Double>, _ B: SIMD3<Double>, _ r: Double, _ colour: Int) {
            let yx = B.x - A.x, yy = B.y - A.y, yz = B.z - A.z
            var l = hypot3(yx, yy, yz)
            if l == 0 { l = 1e-4 }
            let ux = yx / l, uy = yy / l, uz = yz / l
            var rx = 0.0, ry = 1.0
            let rz = 0.0
            if abs(uy) > 0.9 { rx = 1; ry = 0 }
            var xx = uy * rz - uz * ry, xy = uz * rx - ux * rz, xz = ux * ry - uy * rx
            var xl = hypot3(xx, xy, xz)
            if xl == 0 { xl = 1 }
            xx /= xl; xy /= xl; xz /= xl
            // (Z = X x u, so X, u, Z is right-handed, figures.js limb)
            let zx = xy * uz - xz * uy, zy = xz * ux - xx * uz, zz = xx * uy - xy * ux
            put(.limb, SIMD3(xx * r, xy * r, xz * r), SIMD3(yx, yy, yz), SIMD3(zx * r, zy * r, zz * r), A, colour)
        }
        func framed(_ part: FanPart, _ cx: SIMD3<Double>, _ cy: SIMD3<Double>, _ cz: SIMD3<Double>, _ sc: SIMD3<Double>, _ P: SIMD3<Double>, _ colour: Int) {
            put(part, cx * sc.x, cy * sc.y, cz * sc.z, P, colour)
        }
        func ball(_ P: SIMD3<Double>, _ r: Double, _ colour: Int, _ stretch: Double = 1) {
            put(.ball, SIMD3(r, 0, 0), SIMD3(0, r * stretch, 0), SIMD3(0, 0, r), P, colour)
        }
        // figures.js hand: a flattened ball past the wrist, long along the forearm
        func hand(_ E: SIMD3<Double>, _ Wr: SIMD3<Double>, _ k: Double, _ colour: Int) {
            var yx = Wr.x - E.x, yy = Wr.y - E.y, yz = Wr.z - E.z
            var l = hypot3(yx, yy, yz)
            if l == 0 { l = 1 }
            yx /= l; yy /= l; yz /= l
            let flat = abs(yy) > 0.9
            let rx: Double = flat ? 1 : 0, ry: Double = flat ? 0 : 1
            var xx = -yz * ry, xy = yz * rx, xz = yx * ry - yy * rx
            var n = hypot3(xx, xy, xz)
            if n == 0 { n = 1 }
            xx /= n; xy /= n; xz /= n
            let zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx
            let a = 0.026 * k, b = 0.078 * k, c = 0.042 * k
            let at = SIMD3(Wr.x + yx * 0.06 * k, Wr.y + yy * 0.06 * k, Wr.z + yz * 0.06 * k)
            put(.ball, SIMD3(xx * a, xy * a, xz * a), SIMD3(yx * b, yy * b, yz * b), SIMD3(zx * c, zy * c, zz * c), at, colour)
        }

        // (d.child is false: every fan is a grown-up, member's `kind: 'adult'`)
        let k = d.H / refH, g = d.girth * k
        let Rp = j.Rp, Rc = j.Rc, Rh = j.Rh
        // torso and hips
        let P = W(j.P)
        framed(.torso, col(Rc, 0), col(Rc, 1), col(Rc, 2), SIMD3(g, d.torso, g), P, look.torso)
        framed(look.skirt ? .skirt : .hips, col(Rp, 0), col(Rp, 1), col(Rp, 2), SIMD3(g, k, g), P, look.pants)
        if look.skirt { framed(.hips, col(Rp, 0), col(Rp, 1), col(Rp, 2), SIMD3(g * 0.95, k * 0.9, g * 0.95), P, look.pants) }
        // neck and head
        let neck = W(j.neck), head = W(j.head)
        limb(SIMD3(neck.x, neck.y - 0.03 * k, neck.z), head, 0.056 * g, look.skin)
        let hs = SIMD3(d.headR * 0.9, d.headR * 1.04, d.headR * 0.98)
        let hx = col(Rh, 0), hy = col(Rh, 1), hz = col(Rh, 2)
        framed(.head, hx, hy, hz, hs, head, look.skin)
        if look.print {
            let r = d.headR * 1.48
            framed(.hair0, hx, hy, hz, SIMD3(r, r, r), head + 0.031 * k * hy + 0.023 * k * hz, look.hair)
        } else if look.style < 3, let hair = FanPart(rawValue: FanPart.hair0.rawValue + max(0, look.style)) {
            framed(hair, hx, hy, hz, hs, head, look.hair)
        }
        // arms
        let sl = look.shortSleeve ? look.skin : look.sleeve
        for (sh, el, wr) in [(j.shL, j.elL, j.wrL), (j.shR, j.elR, j.wrR)] {
            let S = W(sh), E = W(el), Wr = W(wr)
            limb(S, E, 0.05 * g, look.sleeve)
            limb(E, Wr, 0.04 * g, sl)
            ball(S, 0.05 * g, look.sleeve)
            ball(E, 0.04 * g, sl)
            hand(E, Wr, k, look.skin)
        }
        // legs
        let leg2 = look.shorts || look.skirt ? look.skin : look.pants
        for (hip, kn, an, toe) in [(j.hipL, j.knL, j.anL, j.toL), (j.hipR, j.knR, j.anR, j.toR)] {
            let H = W(hip), K = W(kn), A = W(an), To = W(toe)
            limb(H, K, 0.078 * g, look.skirt ? look.skin : look.pants)
            limb(K, A, 0.054 * g, leg2)
            ball(K, 0.056 * g, look.shorts && !look.skirt ? look.skin : leg2)
            // shoe: from the ankle toward the toe
            var f = To - A
            var fl = hypot3(f.x, f.y, f.z)
            if fl == 0 { fl = 1 }
            f /= fl
            // shoe basis: Z = back (from toe to heel), Y ~ up, X = Y x Z
            let Z = -f
            var u = SIMD3<Double>(0, 1, 0)
            let dd = simd_dot(u, Z)
            u -= Z * dd
            var ul = hypot3(u.x, u.y, u.z)
            if ul == 0 { ul = 1 }
            let Y = u / ul
            let X = SIMD3(Y.y * Z.z - Y.z * Z.y, Y.z * Z.x - Y.x * Z.z, Y.x * Z.y - Y.y * Z.x)
            let base = A - Y * d.ankleY * 0.95 + f * 0.06 * k
            framed(look.skates ? .skate : .shoe, X, Y, Z, SIMD3(k, k, k * (d.footLen / 0.258)), base, look.shoes)
        }
        return out
    }

    /// Math.hypot of three numbers.
    static func hypot3(_ a: Double, _ b: Double, _ c: Double) -> Double { (a * a + b * b + c * c).squareRoot() }
}
