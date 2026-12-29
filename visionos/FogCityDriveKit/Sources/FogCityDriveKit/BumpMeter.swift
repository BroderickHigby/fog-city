import Foundation

/// The bump meter of a taxi ride (the web game's waterfront/bumps, issue 585) as its box shows it
/// after the last tick (core/bump-meter.mjs info, bridge.mjs bumpText): with a rider aboard, the
/// rider's face, the cars bumped beside the bump's sign, and what is left of the tip; while the rider
/// gets settled, the deal ("Bumps −$2"). Most riders take $2 off a $10 tip for each bump; the two
/// moods that love a wild ride add $2 for each, up to $20. Every word and colour is the game's.
public struct BumpText: Decodable, Equatable {
    public var trip: String
    /// The rider loves a wild ride (nil while their mood is not known yet).
    public var wild: Bool?
    /// The first seconds of the ride, with no bump yet: the box shows the deal instead of the count.
    public var deal: Bool
    /// The face (bumps/faces.mjs: glad, uneasy, upset, angry; wild, grin, laugh, stars) and its colour.
    public var face: String
    public var colour: String
    public var bumps: Int
    /// Ten bumps or more.
    public var many: Bool
    /// What is left of the tip ("$6"), in cents.
    public var tip: String
    public var cents: Int
    /// What each bump does to the tip ("−$2", "+$2").
    public var what: String
    /// What VoiceOver says of the box ("2 bumps, tip $6", or the deal's words).
    public var label: String
}

/// A 'bump' event's answer: the number that flies up from the box and the rider's short sound.
public struct BumpAnswer: Equatable {
    public var fly: String?
    public var up: Bool
    /// The game's score for the answer (bumps/sounds.mjs: bump-ouch, bump-gone, bump-whee, bump-full), nil when nothing changed.
    public var score: String?
}

/// The bump meter's small drawings, from the game's own SVG text (bumps/faces.mjs, bridge.mjs
/// bumpDrawings): each face is a round head in its feeling's colour with thick dark lines, and the
/// bump's sign a car's nose and a burst; 24 by 24 units each. The app draws the shapes as they are.
public struct BumpDrawings: Decodable, Equatable {
    public var faces: [String: String]
    public var colours: [String: String]
    public var sign: String

    /// One face's shapes (the head's fill is `currentColor`: the face's colour).
    public func face(_ name: String) -> [SVGShape] { SVGShape.parse(faces[name] ?? faces["glad"] ?? "") }
    public var signShapes: [SVGShape] { SVGShape.parse(sign) }
}

/// One shape of a small SVG drawing as the game writes its icons: a circle or a path, with a fill, a
/// stroke and its width. Paths are flattened to absolute moves, lines and cubic curves.
public struct SVGShape: Equatable {
    public enum Op: Equatable {
        case move(Double, Double)
        case line(Double, Double)
        case cubic(Double, Double, Double, Double, Double, Double)
        case close
    }
    public enum Kind: Equatable {
        case circle(cx: Double, cy: Double, r: Double)
        case path([Op])
    }
    public var kind: Kind
    /// "#rrggbb", "currentColor", or nil for none.
    public var fill: String?
    public var stroke: String?
    public var lineWidth: Double
    /// Round ends and joins (the faces' lines).
    public var round: Bool

    /// The `<circle>` and `<path>` elements of `svg`, in order. Paths use M, L, H, V, C, S and Z, in
    /// either case; fill defaults to black, as in SVG.
    public static func parse(_ svg: String) -> [SVGShape] {
        var shapes: [SVGShape] = []
        var rest = Substring(svg)
        while let open = rest.range(of: "<") {
            rest = rest[open.upperBound...]
            guard let close = rest.range(of: ">") else { break }
            let tag = rest[..<close.lowerBound]
            rest = rest[close.upperBound...]
            let name = tag.prefix { $0.isLetter }
            guard name == "circle" || name == "path" else { continue }
            let attrs = attributes(of: tag)
            let fillText = attrs["fill"] ?? "#000000"
            let fill: String? = fillText == "none" ? nil : fillText
            let stroke = attrs["stroke"].flatMap { $0 == "none" ? nil : $0 }
            let width = Double(attrs["stroke-width"] ?? "") ?? 1
            let round = attrs["stroke-linecap"] == "round" || attrs["stroke-linejoin"] == "round"
            if name == "circle" {
                let cx = Double(attrs["cx"] ?? "") ?? 0
                let cy = Double(attrs["cy"] ?? "") ?? 0
                let r = Double(attrs["r"] ?? "") ?? 0
                shapes.append(SVGShape(kind: .circle(cx: cx, cy: cy, r: r), fill: fill, stroke: stroke, lineWidth: width, round: round))
            } else {
                shapes.append(SVGShape(kind: .path(ops(attrs["d"] ?? "")), fill: fill, stroke: stroke, lineWidth: width, round: round))
            }
        }
        return shapes
    }

    static func attributes(of tag: Substring) -> [String: String] {
        var out: [String: String] = [:]
        var rest = tag
        while let eq = rest.range(of: "=\"") {
            let before = rest[..<eq.lowerBound]
            let key = String(before.reversed().prefix { !$0.isWhitespace }.reversed())
            let after = rest[eq.upperBound...]
            guard let end = after.range(of: "\"") else { break }
            out[key] = String(after[..<end.lowerBound])
            rest = after[end.upperBound...]
        }
        return out
    }

    /// The path's numbers and commands: "2.7.3-2" is 2.7, 0.3 and −2, as SVG reads them.
    static func tokens(_ d: String) -> [String] {
        var out: [String] = []
        var number = ""
        var dotted = false
        func flush() { if !number.isEmpty { out.append(number) }; number = ""; dotted = false }
        for ch in d {
            if ch.isLetter && ch != "e" && ch != "E" {
                flush()
                out.append(String(ch))
            } else if ch == "-" {
                if let last = number.last, last == "e" || last == "E" { number.append(ch) } else { flush(); number = "-" }
            } else if ch == "." {
                if dotted { flush() }
                number.append(ch)
                dotted = true
            } else if ch.isNumber || ch == "e" || ch == "E" {
                number.append(ch)
            } else {
                flush()
            }
        }
        flush()
        return out
    }

    /// The path data as absolute operations.
    public static func ops(_ d: String) -> [Op] {
        let list = tokens(d)
        var ops: [Op] = []
        var i = 0
        var command: Character = "M"
        var x = 0.0, y = 0.0, startX = 0.0, startY = 0.0
        var lastControl: (Double, Double)? = nil
        func number() -> Double? {
            guard i < list.count, let v = Double(list[i]) else { return nil }
            i += 1
            return v
        }
        while i < list.count {
            if let ch = list[i].first, ch.isLetter {
                command = ch
                i += 1
                if ch == "z" || ch == "Z" {
                    ops.append(.close); x = startX; y = startY; lastControl = nil
                    continue
                }
            }
            let relative = command.isLowercase
            switch command {
            case "M", "m":
                guard let a = number(), let b = number() else { return ops }
                x = relative ? x + a : a; y = relative ? y + b : b
                startX = x; startY = y
                ops.append(.move(x, y))
                // (numbers after a move's first pair are lines)
                command = relative ? "l" : "L"
                lastControl = nil
            case "L", "l":
                guard let a = number(), let b = number() else { return ops }
                x = relative ? x + a : a; y = relative ? y + b : b
                ops.append(.line(x, y)); lastControl = nil
            case "H", "h":
                guard let a = number() else { return ops }
                x = relative ? x + a : a
                ops.append(.line(x, y)); lastControl = nil
            case "V", "v":
                guard let b = number() else { return ops }
                y = relative ? y + b : b
                ops.append(.line(x, y)); lastControl = nil
            case "C", "c":
                guard let a = number(), let b = number(), let c = number(), let e = number(), let f = number(), let g = number() else { return ops }
                let ox = relative ? x : 0, oy = relative ? y : 0
                let c1x = ox + a, c1y = oy + b, c2x = ox + c, c2y = oy + e
                x = ox + f; y = oy + g
                ops.append(.cubic(c1x, c1y, c2x, c2y, x, y)); lastControl = (c2x, c2y)
            case "S", "s":
                guard let c = number(), let e = number(), let f = number(), let g = number() else { return ops }
                let ox = relative ? x : 0, oy = relative ? y : 0
                var c1x = x, c1y = y
                if let last = lastControl { c1x = 2 * x - last.0; c1y = 2 * y - last.1 }
                let c2x = ox + c, c2y = oy + e
                x = ox + f; y = oy + g
                ops.append(.cubic(c1x, c1y, c2x, c2y, x, y)); lastControl = (c2x, c2y)
            default:
                // (a command these icons do not use: stop here rather than draw it wrong)
                return ops
            }
        }
        return ops
    }
}
