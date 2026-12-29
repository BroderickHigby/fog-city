import Foundation
import CoreGraphics
import CoreText

/// What the web game's dashboard map shows for the cab now (waterfront/instruments.js drawMap, as
/// the drive core hands it: DriveCore.mapView, visionos/core/street-map.mjs): the sheet the game's
/// street-map.js draws and where, the route's line and the stop's ring.
public struct StreetMapView: Decodable, Equatable, Sendable {
    /// A sheet of the streets round a place, heading up (street-map.js `cached`): its id (a new id
    /// is a new picture), its size in pixels, whether the caller has not had it yet (`fresh`), its
    /// centre (x, z in the game's metres) and heading, and the square it is drawn in about its
    /// centre in metres (x, y, width, height: street-map.js `drawImage(sheet, -R, -R, 2R, 2R)`).
    public struct Sheet: Decodable, Equatable, Sendable {
        public var id: String
        public var size: Int
        public var fresh: Bool
        public var centre: [Double]
        public var heading: Double
        public var place: [Double]
    }
    /// The main streets' names drawn upright over the map (street-map.js names, as drawMap has it
    /// since Dec 24): a canvas's operations (StreetMapPainter.Op) and the words they name, in the
    /// dashboard canvas's pixels.
    public struct Names: Decodable, Equatable, Sendable {
        public var words: [String]
        public var ops: [Double]

        public init(words: [String], ops: [Double]) { self.words = words; self.ops = ops }
    }
    /// The cab: x, z, heading.
    public var car: [Double]
    public var sheet: Sheet
    /// The route's line: x, z of every 3 m from 260 m back to 290 m on.
    public var route: [Double]
    /// The stop's ring (a ride's pickup or drop), x and z; nil with none.
    public var target: [Double]?
    /// The names over the map, or nil (a core from before them).
    public var names: Names?
}

/// A sheet's paint as the game's code gave it to a canvas (core/street-map.mjs recordingCanvas):
/// operations (StreetMapPainter.Op, each followed by its arguments) and the words they name by
/// place; and where it goes (StreetMapView.Sheet's size, centre, heading and square).
public struct StreetMapSheet: Equatable, Sendable {
    public var id: String
    public var words: [String]
    public var ops: [Double]
    public var size: Int
    public var centre: [Double]
    public var heading: Double
    public var place: [Double]

    public init(id: String, words: [String], ops: [Double], size: Int = 768, centre: [Double] = [0, 0], heading: Double = 0, place: [Double] = []) {
        self.id = id; self.words = words; self.ops = ops
        self.size = size; self.centre = centre; self.heading = heading; self.place = place
    }
}

/// Paints a recorded sheet with CoreGraphics as a canvas's 2D context paints what it is told: the
/// colours, the transform and its saves, paths kept through their fills and strokes (each point
/// placed by the transform when it is added, a stroke as wide as the transform makes its width
/// then), fills by the nonzero rule, round joins and caps, and the names in the system's type at
/// the weight and size the font names, centred and middled as the canvas's textAlign and
/// textBaseline say. The game paints its sheets on a 768 px canvas; `scale` paints them finer.
public enum StreetMapPainter {
    /// core/street-map.mjs MAP_OPS.
    public enum Op: Int {
        case fillStyle = 1, strokeStyle, lineWidth, lineJoin, lineCap, font, textAlign, textBaseline
        case save, restore, translate, rotate, scale, setTransform
        case fillRect, beginPath, moveTo, lineTo, closePath, arc, fill, stroke, fillText, strokeText

        /// How many numbers follow the code.
        public var arity: Int {
            switch self {
            case .fillStyle, .strokeStyle, .lineWidth, .lineJoin, .lineCap, .font, .textAlign, .textBaseline, .rotate: return 1
            case .save, .restore, .beginPath, .closePath, .fill, .stroke: return 0
            case .translate, .scale, .moveTo, .lineTo: return 2
            case .setTransform: return 6
            case .fillRect: return 4
            case .arc: return 5
            case .fillText, .strokeText: return 3
            }
        }
    }

    /// A CSS colour as the game writes them: #rgb, #rrggbb or #rrggbbaa (sRGB); nil for another.
    public static func colour(_ css: String) -> CGColor? {
        var hex = css.trimmingCharacters(in: .whitespaces)
        guard hex.hasPrefix("#") else { return nil }
        hex.removeFirst()
        if hex.count == 3 { hex = hex.map { "\($0)\($0)" }.joined() }
        guard hex.count == 6 || hex.count == 8, let value = UInt64(hex, radix: 16) else { return nil }
        let wide = hex.count == 8
        let r = Double((value >> (wide ? 24 : 16)) & 0xff) / 255
        let g = Double((value >> (wide ? 16 : 8)) & 0xff) / 255
        let b = Double((value >> (wide ? 8 : 0)) & 0xff) / 255
        let a = wide ? Double(value & 0xff) / 255 : 1
        return CGColor(srgbRed: r, green: g, blue: b, alpha: a)
    }

    /// A CSS font as the game writes it ("600 10px system-ui"): its weight (400 when none) and size in px.
    public static func font(_ css: String) -> (weight: Int, size: Double) {
        var weight = 400
        var size = 10.0
        for part in css.split(separator: " ") {
            if part.hasSuffix("px"), let px = Double(part.dropLast(2)) { size = px }
            else if let w = Int(part), (100...900).contains(w) { weight = w }
            else if part == "bold" { weight = 700 }
        }
        return (weight, size)
    }

    /// The system's type at a CSS weight and size.
    public static func ctFont(_ css: String, scale: Double = 1) -> CTFont {
        let (weight, size) = font(css)
        let base = CTFontCreateUIFontForLanguage(.system, CGFloat(size * scale), nil) ?? CTFontCreateWithName("Helvetica" as CFString, CGFloat(size * scale), nil)
        // (CSS 100...900 onto CoreText's -1...1: 400 regular 0, 600 semibold about 0.3, 700 bold 0.4)
        let table: [Int: CGFloat] = [100: -0.8, 200: -0.6, 300: -0.4, 400: 0, 500: 0.23, 600: 0.3, 700: 0.4, 800: 0.56, 900: 0.62]
        let traits: [CFString: Any] = [kCTFontWeightTrait: table[weight] ?? 0]
        let descriptor = CTFontDescriptorCreateCopyWithAttributes(CTFontCopyFontDescriptor(base), [kCTFontTraitsAttribute: traits] as CFDictionary)
        return CTFontCreateWithFontDescriptor(descriptor, CGFloat(size * scale), nil)
    }

    static func line(_ text: String, font: CTFont) -> CTLine {
        let attributes: [NSAttributedString.Key: Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String): true,
        ]
        return CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attributes))
    }

    /// How wide a canvas measures a text in a CSS font (px): what the drive core asks the app
    /// (DriveCore.useFonts) for the street names' room.
    public static func measure(font css: String, text: String) -> Double {
        Double(CTLineGetTypographicBounds(line(text, font: ctFont(css)), nil, nil, nil))
    }

    private struct State {
        var fill: CGColor = CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1)
        var stroke: CGColor = CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1)
        var lineWidth: CGFloat = 1
        var join: CGLineJoin = .miter
        var cap: CGLineCap = .butt
        var font = "10px sans-serif"
        var align = "start"
        var baseline = "alphabetic"
        var transform = CGAffineTransform.identity
    }

    /// The sheet painted on a square bitmap `size` px a side at the game's scale times `scale`.
    public static func image(_ sheet: StreetMapSheet, size: Int, scale: CGFloat = 1) -> CGImage? {
        let pixels = Int((CGFloat(size) * scale).rounded())
        guard pixels > 0, let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        paint(sheet, into: context, height: CGFloat(pixels), scale: scale)
        return context.makeImage()
    }

    /// The sheet painted into a bitmap context `height` px tall whose origin is at its foot (the
    /// canvas's top-left is the bitmap's top-left).
    public static func paint(_ sheet: StreetMapSheet, into context: CGContext, height: CGFloat, scale: CGFloat = 1) {
        // (the canvas's px, y down, onto the bitmap's)
        let base = CGAffineTransform(a: scale, b: 0, c: 0, d: -scale, tx: 0, ty: height)
        paint(words: sheet.words, ops: sheet.ops, into: context, base: base)
    }

    /// A canvas's recorded operations and words painted into `context`, the canvas's pixels (y
    /// down) placed by `base` over the context's user space (identity where that space is already
    /// the canvas's pixels).
    public static func paint(words: [String], ops: [Double], into context: CGContext, base: CGAffineTransform) {
        context.setAllowsAntialiasing(true)
        context.setShouldAntialias(true)
        var state = State()
        var stack: [State] = []
        var path = CGMutablePath()
        var i = 0
        func number(_ k: Int) -> Double { ops[i + 1 + k] }
        func word(_ k: Int) -> String {
            let place = ops[i + 1 + k]
            guard place.isFinite, abs(place) < 1e9 else { return "" }
            let at = Int(place)
            return words.indices.contains(at) ? words[at] : ""
        }
        func point(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x, y: y).applying(state.transform) }
        func text(_ value: String, _ x: Double, _ y: Double, stroke: Bool) {
            let font = ctFont(state.font)
            let made = line(value, font: font)
            var ascent: CGFloat = 0
            var descent: CGFloat = 0
            let width = CGFloat(CTLineGetTypographicBounds(made, &ascent, &descent, nil))
            var dx: CGFloat = 0
            switch state.align {
            case "center": dx = -width / 2
            case "right", "end": dx = -width
            default: dx = 0
            }
            var dy: CGFloat = 0
            switch state.baseline {
            case "middle": dy = (ascent - descent) / 2
            case "top", "hanging": dy = ascent
            case "bottom", "ideographic": dy = -descent
            default: dy = 0
            }
            context.saveGState()
            context.concatenate(base)
            context.concatenate(state.transform)
            context.translateBy(x: CGFloat(x) + dx, y: CGFloat(y) + dy)
            // (type is drawn y up: the canvas is y down)
            context.scaleBy(x: 1, y: -1)
            context.textMatrix = .identity
            context.textPosition = .zero
            if stroke {
                context.setTextDrawingMode(.stroke)
                context.setLineWidth(state.lineWidth)
                context.setLineJoin(state.join)
                context.setStrokeColor(state.stroke)
            } else {
                context.setTextDrawingMode(.fill)
                context.setFillColor(state.fill)
            }
            CTLineDraw(made, context)
            context.restoreGState()
        }
        while i < ops.count {
            guard ops[i].isFinite, abs(ops[i]) < 1e9, let op = Op(rawValue: Int(ops[i])), i + op.arity < ops.count else { break }
            switch op {
            case .fillStyle: if let c = colour(word(0)) { state.fill = c }
            case .strokeStyle: if let c = colour(word(0)) { state.stroke = c }
            case .lineWidth: if number(0) > 0 { state.lineWidth = CGFloat(number(0)) }
            case .lineJoin: state.join = word(0) == "round" ? .round : word(0) == "bevel" ? .bevel : .miter
            case .lineCap: state.cap = word(0) == "round" ? .round : word(0) == "square" ? .square : .butt
            case .font: state.font = word(0)
            case .textAlign: state.align = word(0)
            case .textBaseline: state.baseline = word(0)
            case .save: stack.append(state)
            case .restore: if let last = stack.popLast() { state = last }
            case .translate: state.transform = CGAffineTransform(translationX: CGFloat(number(0)), y: CGFloat(number(1))).concatenating(state.transform)
            case .rotate: state.transform = CGAffineTransform(rotationAngle: CGFloat(number(0))).concatenating(state.transform)
            case .scale: state.transform = CGAffineTransform(scaleX: CGFloat(number(0)), y: CGFloat(number(1))).concatenating(state.transform)
            case .setTransform:
                state.transform = CGAffineTransform(a: CGFloat(number(0)), b: CGFloat(number(1)), c: CGFloat(number(2)), d: CGFloat(number(3)), tx: CGFloat(number(4)), ty: CGFloat(number(5)))
            case .fillRect:
                context.saveGState()
                context.concatenate(base)
                context.concatenate(state.transform)
                context.setFillColor(state.fill)
                context.fill(CGRect(x: number(0), y: number(1), width: number(2), height: number(3)))
                context.restoreGState()
            case .beginPath: path = CGMutablePath()
            case .moveTo: path.move(to: point(number(0), number(1)))
            case .lineTo:
                if path.isEmpty { path.move(to: point(number(0), number(1))) } else { path.addLine(to: point(number(0), number(1))) }
            case .closePath: if !path.isEmpty { path.closeSubpath() }
            case .arc:
                let start = number(3)
                let end = number(4)
                path.addArc(center: CGPoint(x: number(0), y: number(1)), radius: CGFloat(number(2)), startAngle: CGFloat(start), endAngle: CGFloat(end), clockwise: false, transform: state.transform)
            case .fill:
                context.saveGState()
                context.concatenate(base)
                context.addPath(path)
                context.setFillColor(state.fill)
                context.fillPath(using: .winding)
                context.restoreGState()
            case .stroke:
                // (the width is the transform's now, as a canvas strokes: the path back in its own units)
                var inverse = state.transform.inverted()
                if let own = path.copy(using: &inverse) {
                    context.saveGState()
                    context.concatenate(base)
                    context.concatenate(state.transform)
                    context.addPath(own)
                    context.setStrokeColor(state.stroke)
                    context.setLineWidth(state.lineWidth)
                    context.setLineJoin(state.join)
                    context.setLineCap(state.cap)
                    context.strokePath()
                    context.restoreGState()
                }
            case .fillText: text(word(0), number(1), number(2), stroke: false)
            case .strokeText: text(word(0), number(1), number(2), stroke: true)
            }
            i += 1 + op.arity
        }
    }
}

extension StreetMapView {
    /// The map between two ticks' views, as the cab is drawn between them: the cab's place and
    /// heading eased (the heading the short way round); the rest is the later view's.
    public static func between(_ a: StreetMapView?, _ b: StreetMapView?, _ t: Double) -> StreetMapView? {
        guard let a, var b else { return b }
        guard a.car.count >= 3, b.car.count >= 3 else { return b }
        let k = min(max(t, 0), 1)
        let turn = atan2(sin(b.car[2] - a.car[2]), cos(b.car[2] - a.car[2]))
        b.car = [a.car[0] + (b.car[0] - a.car[0]) * k, a.car[1] + (b.car[1] - a.car[1]) * k, a.car[2] + turn * k]
        return b
    }
}

/// Measures names as StreetMapPainter.measure does, keeping each font and each name's width (a
/// sheet asks for up to 120 names in one 2 ms slice, and the same names sheet after sheet). For
/// one thread: the drive's.
public final class StreetMapMeasurer {
    private var fonts: [String: CTFont] = [:]
    private var widths: [String: Double] = [:]

    public init() {}

    public func width(font css: String, text: String) -> Double {
        let key = css + "\u{1}" + text
        if let known = widths[key] { return known }
        let font: CTFont
        if let made = fonts[css] {
            font = made
        } else {
            font = StreetMapPainter.ctFont(css)
            fonts[css] = font
        }
        let width = Double(CTLineGetTypographicBounds(StreetMapPainter.line(text, font: font), nil, nil, nil))
        if widths.count > 20000 { widths.removeAll(keepingCapacity: true) }
        widths[key] = width
        return width
    }
}

/// A painted sheet of the street map and where it goes (StreetMapSheet's centre, heading and
/// square), as the dashboard draws it.
public struct StreetMapPicture: @unchecked Sendable {
    public var id: String
    public var image: CGImage
    public var centre: [Double]
    public var heading: Double
    public var place: [Double]

    public init(id: String, image: CGImage, centre: [Double], heading: Double, place: [Double]) {
        self.id = id; self.image = image; self.centre = centre; self.heading = heading; self.place = place
    }

    /// The sheet painted `scale` times finer than the game's canvas paints it, or nil when it has no square.
    public static func painted(_ sheet: StreetMapSheet, scale: CGFloat = 2) -> StreetMapPicture? {
        guard sheet.centre.count >= 2, sheet.place.count >= 4, let image = StreetMapPainter.image(sheet, size: sheet.size, scale: scale) else { return nil }
        return StreetMapPicture(id: sheet.id, image: image, centre: sheet.centre, heading: sheet.heading, place: sheet.place)
    }
}

extension StreetMapPainter {
    /// The dashboard's canvas (waterfront/index.html `<canvas id="map" width="384" height="248">`).
    public static let dashWidth: CGFloat = 384
    public static let dashHeight: CGFloat = 248
    /// What the game's page shows the canvas as on the desktop's nav card (style.css #navcard
    /// width 190px, #map height 118px since Dec 24: the canvas stretched to fill it).
    public static let dashShownAspect: CGFloat = 190.0 / 118.0

    /// instruments.js drawMap into `context`, whose user space is the dashboard canvas's pixels
    /// (384 x 248, y down): the ground's colour, the map turned heading-up about a point 70% of
    /// the way down, the sheet street-map.js draws (`picture`: the one the view names, or the last
    /// painted until it comes), the route's line, the stop's ring, the streets' names upright over
    /// them (`withNames`: the view's names) and the cab's arrow.
    public static func drawDash(_ view: StreetMapView, picture: StreetMapPicture?, into context: CGContext,
                                width: CGFloat = dashWidth, height: CGFloat = dashHeight, withNames: Bool = true) {
        guard view.car.count >= 3 else { return }
        let carX = view.car[0]
        let carZ = view.car[1]
        let heading = CGFloat(view.car[2])
        context.saveGState()
        context.setAllowsAntialiasing(true)
        context.setShouldAntialias(true)
        // ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#203134'; ctx.fillRect(0, 0, w, h)
        if let ground = colour("#203134") { context.setFillColor(ground) }
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        // ctx.translate(w * 0.5, h * 0.7); ctx.scale(1.12, 1.12); ctx.rotate(-heading)
        context.saveGState()
        context.translateBy(x: width * 0.5, y: height * 0.7)
        context.scaleBy(x: 1.12, y: 1.12)
        context.rotate(by: -heading)
        // map.draw(ctx, car): save, translate(cached.x - car.x, cached.z - car.z), rotate(cached.heading), drawImage(sheet, -R, -R, 2R, 2R), restore
        if let picture, picture.centre.count >= 2, picture.place.count >= 4 {
            context.saveGState()
            context.translateBy(x: CGFloat(picture.centre[0] - carX), y: CGFloat(picture.centre[1] - carZ))
            context.rotate(by: CGFloat(picture.heading))
            let square = CGRect(x: picture.place[0], y: picture.place[1], width: picture.place[2], height: picture.place[3])
            // (an image is drawn y up: turned over about the square's middle so its top row is at the square's top)
            context.translateBy(x: 0, y: square.minY + square.maxY)
            context.scaleBy(x: 1, y: -1)
            context.interpolationQuality = .medium
            context.draw(picture.image, in: square)
            context.restoreGState()
        }
        // the route from 260 m back to 290 m on, every 3 m: stroke '#e4ba69', lineWidth 4
        let route = view.route
        if route.count >= 4 {
            let line = CGMutablePath()
            var k = 0
            while k + 1 < route.count {
                let p = CGPoint(x: route[k] - carX, y: route[k + 1] - carZ)
                if k == 0 { line.move(to: p) } else { line.addLine(to: p) }
                k += 2
            }
            context.addPath(line)
            if let ink = colour("#e4ba69") { context.setStrokeColor(ink) }
            context.setLineWidth(4)
            context.setLineJoin(.miter)
            context.setLineCap(.butt)
            context.setMiterLimit(10)
            context.strokePath()
        }
        // the stop: arc(target.x - car.x, target.z - car.z, 6, 0, 2pi), stroke '#96f3d1', lineWidth 3
        if let target = view.target, target.count >= 2 {
            let ring = CGMutablePath()
            ring.addArc(center: CGPoint(x: target[0] - carX, y: target[1] - carZ), radius: 6, startAngle: 0, endAngle: .pi * 2, clockwise: false)
            context.addPath(ring)
            if let ink = colour("#96f3d1") { context.setStrokeColor(ink) }
            context.setLineWidth(3)
            context.strokePath()
        }
        context.restoreGState()
        // map.names(ctx, car, view, letters, street, namesMost): save, setTransform to the canvas's pixels, each name
        // stroked and filled where placeNames put it, restore
        if withNames, let names = view.names, !names.ops.isEmpty {
            paint(words: names.words, ops: names.ops, into: context, base: .identity)
        }
        // ctx.rotate(heading) after the map's turn: the cab's arrow upright at the map's point, fill '#fff2cd', lineWidth 1.4 stroke '#16272b'
        context.translateBy(x: width * 0.5, y: height * 0.7)
        context.scaleBy(x: 1.12, y: 1.12)
        let arrow = CGMutablePath()
        arrow.move(to: CGPoint(x: 0, y: -11))
        arrow.addLine(to: CGPoint(x: 7, y: 8))
        arrow.addLine(to: CGPoint(x: 0, y: 5))
        arrow.addLine(to: CGPoint(x: -7, y: 8))
        arrow.closeSubpath()
        context.addPath(arrow)
        if let ink = colour("#fff2cd") { context.setFillColor(ink) }
        context.fillPath(using: .winding)
        context.addPath(arrow)
        context.setLineWidth(1.4)
        context.setLineJoin(.miter)
        if let ink = colour("#16272b") { context.setStrokeColor(ink) }
        context.strokePath()
        context.restoreGState()
    }

    /// The dashboard's map as a bitmap `scale` times the canvas's 384 x 248 (for tests and stills).
    public static func dashImage(_ view: StreetMapView, picture: StreetMapPicture?, scale: CGFloat = 1, withNames: Bool = true) -> CGImage? {
        let w = Int((dashWidth * scale).rounded())
        let h = Int((dashHeight * scale).rounded())
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        // (the canvas's px, y down)
        context.translateBy(x: 0, y: CGFloat(h))
        context.scaleBy(x: scale, y: -scale)
        drawDash(view, picture: picture, into: context, withNames: withNames)
        return context.makeImage()
    }
}
