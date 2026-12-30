import XCTest
import CoreGraphics
import CoreText
import ImageIO
import JavaScriptCore
@testable import FogCityDriveKit

/// The dashboard's street map: the game's street-map.js painting its sheets in the drive core on
/// tools/export-map.mjs's record (visionos/tests/street-map.spec-node.mjs holds the record's sheets
/// to the game's sheets of its whole city, shape for shape, wherever the dash can show them). Here:
/// the sheets JavaScriptCore paints against Node's at five places along the drive
/// (Fixtures/reference-street-map.json, tools/capture-street-map.mjs); the kit's paint of a sheet and
/// of the dashboard against Chromium's pictures of the game's own street-map.js and instruments.js
/// drawMap (names left out of the pictures: a browser's type is not the Mac's); the names, upright
/// over the map since Dec 24 (street-map.js names), placed as Node places them and measured in the
/// system's type; and the loop handing the display the map and each sheet once.
final class StreetMapTests: XCTestCase {
    struct Reference: Decodable {
        struct Pose: Decodable { var place: String; var car: [Double] }
        struct Sheet: Decodable { var id: String; var words: [String]; var ops: [Double] }
        struct Picture: Decodable { var place: Int; var target: [Double]; var sheet: String; var dash: String; var sheetSize: [Int]; var dashSize: [Int] }
        var format: String
        var ops: [String: Int]
        var letterEm: Double
        var poses: [Pose]
        var views: [StreetMapView]
        var sheets: [Sheet]
        var pictures: [Picture]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-street-map.json")))
    }

    static func record() throws -> String {
        try String(contentsOf: Paths.resources.appendingPathComponent("embarcadero.map.json"), encoding: .utf8)
    }

    static func close(_ a: [Double], _ b: [Double], _ tolerance: Double) -> Bool {
        guard a.count == b.count else { return false }
        for i in 0..<a.count where abs(a[i] - b[i]) > tolerance { return false }
        return true
    }

    /// Where a sheet's names begin (the atlas sets their font first; nothing before them sets one):
    /// the operations before are the sheet without its names.
    static func namesStart(_ ops: [Double]) -> Int {
        var i = 0
        while i < ops.count {
            guard let op = StreetMapPainter.Op(rawValue: Int(ops[i])) else { return ops.count }
            if op == .font { return i }
            i += 1 + op.arity
        }
        return ops.count
    }

    /// A picture's pixels as 8-bit RGBA in its own colour space (no conversion between the two).
    static func pixels(_ image: CGImage) -> [UInt8] {
        let w = image.width
        let h = image.height
        var out = [UInt8](repeating: 0, count: w * h * 4)
        let own = image.colorSpace
        let space = own.flatMap { $0.model == .rgb ? $0 : nil } ?? CGColorSpace(name: CGColorSpace.sRGB)!
        out.withUnsafeMutableBytes { raw in
            let context = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space,
                                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            context?.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        return out
    }

    static func png(_ name: String) throws -> CGImage {
        let url = Paths.fixtures.appendingPathComponent(name)
        let source = try XCTUnwrap(CGImageSourceCreateWithURL(url as CFURL, nil), name)
        return try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil), name)
    }

    struct Difference {
        /// The mean difference of a channel (0...255).
        var mean: Double
        /// The share of pixels with a channel more than 40 apart.
        var far: Double
        /// The mean difference of 8 x 8 blocks' averages (the drawing, its edges' smoothing aside).
        var blocks: Double
    }

    static func difference(_ a: CGImage, _ b: CGImage) -> Difference {
        let w = a.width
        let h = a.height
        let pa = pixels(a)
        let pb = pixels(b)
        var sum = 0.0
        var far = 0
        for p in 0..<(w * h) {
            var worst = 0
            for c in 0..<3 {
                let d = abs(Int(pa[p * 4 + c]) - Int(pb[p * 4 + c]))
                sum += Double(d)
                worst = max(worst, d)
            }
            if worst > 40 { far += 1 }
        }
        var blockSum = 0.0
        var blocks = 0
        var by = 0
        while by + 8 <= h {
            var bx = 0
            while bx + 8 <= w {
                for c in 0..<3 {
                    var ta = 0
                    var tb = 0
                    for y in by..<(by + 8) {
                        for x in bx..<(bx + 8) {
                            ta += Int(pa[(y * w + x) * 4 + c])
                            tb += Int(pb[(y * w + x) * 4 + c])
                        }
                    }
                    blockSum += abs(Double(ta - tb)) / 64
                }
                blocks += 3
                bx += 8
            }
            by += 8
        }
        return Difference(mean: sum / Double(w * h * 3), far: Double(far) / Double(w * h), blocks: blockSum / Double(max(1, blocks)))
    }

    /// The cab stood at a pose (x, z, heading) behind the bridge, as the drive leaves it after a tick.
    static func stand(_ core: DriveCore, _ pose: [Double]) throws {
        let place = try XCTUnwrap(core.context.evaluateScript("(function (b, x, z, h) { var c = b.core.car; c.x = x; c.z = z; c.heading = h; return c.x; })"))
        let at = place.call(withArguments: [core.bridge as Any, pose[0], pose[1], pose[2]])
        XCTAssertEqual(at?.toDouble() ?? .nan, pose[0])
    }

    /// The kit reads the core's operations by the core's codes.
    func testTheKitReadsTheCoresOperations() throws {
        let ref = try reference()
        XCTAssertEqual(ref.format, "fog-city-vision-street-map-reference")
        XCTAssertEqual(ref.ops.count, 24)
        for (name, code) in ref.ops {
            let op = try XCTUnwrap(StreetMapPainter.Op(rawValue: code), name)
            XCTAssertEqual("\(op)", name)
        }
        XCTAssertEqual(StreetMapPainter.colour("#203134"), CGColor(srgbRed: 0x20 / 255.0, green: 0x31 / 255.0, blue: 0x34 / 255.0, alpha: 1))
        XCTAssertEqual(StreetMapPainter.colour("#10161de8")?.alpha ?? 0, 0xe8 / 255.0, accuracy: 1e-9)
        XCTAssertEqual(StreetMapPainter.colour("#fff")?.components ?? [], [1, 1, 1, 1])
        XCTAssertNil(StreetMapPainter.colour("rgba(0,0,0,.5)"))
        XCTAssertEqual(StreetMapPainter.font("600 10px system-ui").weight, 600)
        XCTAssertEqual(StreetMapPainter.font("600 10px system-ui").size, 10)
        XCTAssertEqual(StreetMapPainter.font("10px sans-serif").weight, 400)
    }

    /// JavaScriptCore paints the sheets Node paints: the cab stood at each place in turn, the same
    /// view (the sheet, the route's line, no stop on a free drive) and the same sheet, number for
    /// number (a name's place within a millimetre of a pixel: the engines' sines may differ in
    /// their last bit) and word for word.
    func testTheCorePaintsTheSheetsNodePaints() throws {
        let ref = try reference()
        XCTAssertEqual(ref.poses.count, 5)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        // (the map's features: 12,927 since the ride after the opening race goes to Fort Point)
        XCTAssertGreaterThan(core.streetMap(record: try Self.record()), 10000)
        for (k, pose) in ref.poses.enumerated() {
            try Self.stand(core, pose.car)
            let view = try XCTUnwrap(core.mapView(), pose.place)
            let want = ref.views[k]
            XCTAssertEqual(view.car, want.car, pose.place)
            XCTAssertEqual(view.sheet.id, want.sheet.id, pose.place)
            XCTAssertTrue(view.sheet.fresh, pose.place)
            XCTAssertEqual(view.sheet.size, 768)
            XCTAssertTrue(Self.close(view.sheet.centre, want.sheet.centre, 1e-6), pose.place)
            XCTAssertEqual(view.sheet.heading, want.sheet.heading, accuracy: 1e-6)
            XCTAssertTrue(Self.close(view.sheet.place, want.sheet.place, 1e-6), pose.place)
            XCTAssertTrue(Self.close(view.route, want.route, 1e-6), "\(pose.place): the route's line")
            XCTAssertNil(view.target)
            // (the names over the map: the same streets, placed within a millimetre of a pixel)
            let names = try XCTUnwrap(view.names, "\(pose.place): the streets' names over the map")
            let theirNames = try XCTUnwrap(want.names, pose.place)
            XCTAssertEqual(names.words, theirNames.words, pose.place)
            XCTAssertTrue(Self.close(names.ops, theirNames.ops, 0.0011), "\(pose.place): the names where Node puts them")
            let sheet = try XCTUnwrap(core.mapSheet(for: view), pose.place)
            let theirs = ref.sheets[k]
            XCTAssertEqual(sheet.id, theirs.id)
            XCTAssertEqual(sheet.words, theirs.words, pose.place)
            XCTAssertEqual(sheet.ops.count, theirs.ops.count, pose.place)
            var worst = 0.0
            for i in 0..<min(sheet.ops.count, theirs.ops.count) { worst = max(worst, abs(sheet.ops[i] - theirs.ops[i])) }
            XCTAssertLessThanOrEqual(worst, 0.0011, "\(pose.place): the sheets differ by \(worst)")
            XCTAssertEqual(sheet.centre, view.sheet.centre)
            // (handed once: the next view of the same sheet is not fresh)
            XCTAssertEqual(core.mapView()?.sheet.fresh, false)
            // (the sheet itself names nothing: street-map.js paints it `paintAtlasSteps(..., false)`, the names stand upright over it)
            XCTAssertEqual(Self.namesStart(sheet.ops), sheet.ops.count, "\(pose.place): a sheet without names")
            XCTAssertTrue(names.words.contains(where: { $0.hasPrefix("700 ") && $0.contains("px system-ui") }), "\(pose.place): the names' type")
        }
    }

    /// The kit paints a sheet and the dashboard as the game's code paints them in a browser: the
    /// core's sheet (its names left out) against Chromium's picture of street-map.js's sheet, and the
    /// dashboard (the sheet under the route's line, a stop's ring and the cab's arrow) against
    /// Chromium's picture of instruments.js drawMap. Smoothing at the edges differs between the two;
    /// the drawing must not.
    func testTheKitPaintsTheSheetsAndTheDashAsTheBrowserDoes() throws {
        let ref = try reference()
        XCTAssertEqual(ref.pictures.map(\.place), [0, 2])
        for picture in ref.pictures {
            let sheet = ref.sheets[picture.place]
            var view = ref.views[picture.place]
            let cut = Self.namesStart(sheet.ops)
            let bare = StreetMapSheet(id: sheet.id, words: sheet.words, ops: Array(sheet.ops[0..<cut]), size: view.sheet.size,
                                      centre: view.sheet.centre, heading: view.sheet.heading, place: view.sheet.place)
            let mine = try XCTUnwrap(StreetMapPainter.image(bare, size: bare.size), "the sheet at \(ref.poses[picture.place].place)")
            let theirs = try Self.png(picture.sheet)
            XCTAssertEqual([mine.width, mine.height], picture.sheetSize)
            XCTAssertEqual([theirs.width, theirs.height], picture.sheetSize)
            let sheetDifference = Self.difference(mine, theirs)
            print("street map sheet at \(ref.poses[picture.place].place): mean \(sheetDifference.mean), far \(sheetDifference.far), blocks \(sheetDifference.blocks)")
            XCTAssertLessThan(sheetDifference.mean, 6, "the sheet at \(ref.poses[picture.place].place)")
            XCTAssertLessThan(sheetDifference.far, 0.06, "the sheet at \(ref.poses[picture.place].place)")
            XCTAssertLessThan(sheetDifference.blocks, 3, "the sheet at \(ref.poses[picture.place].place)")

            view.target = picture.target
            let painted = StreetMapPicture(id: bare.id, image: mine, centre: bare.centre, heading: bare.heading, place: bare.place)
            let dash = try XCTUnwrap(StreetMapPainter.dashImage(view, picture: painted, withNames: false))
            let drawn = try Self.png(picture.dash)
            XCTAssertEqual([dash.width, dash.height], picture.dashSize)
            XCTAssertEqual([drawn.width, drawn.height], picture.dashSize)
            let dashDifference = Self.difference(dash, drawn)
            print("street map dash at \(ref.poses[picture.place].place): mean \(dashDifference.mean), far \(dashDifference.far), blocks \(dashDifference.blocks)")
            XCTAssertLessThan(dashDifference.mean, 6, "the dash at \(ref.poses[picture.place].place)")
            XCTAssertLessThan(dashDifference.far, 0.06, "the dash at \(ref.poses[picture.place].place)")
            XCTAssertLessThan(dashDifference.blocks, 3, "the dash at \(ref.poses[picture.place].place)")
            // (the cab's arrow where drawMap puts it: 70% of the way down the middle, #fff2cd)
            let px = Self.pixels(dash)
            let at = (Int(248 * 0.7) * 384 + 192) * 4
            XCTAssertEqual([px[at], px[at + 1], px[at + 2]], [0xff, 0xf2, 0xcd])
        }
    }

    /// The names are measured in the system's type at the canvas's weight and size, and the dash
    /// drawn with them names the streets round the cab.
    func testNamesAreMeasuredInTheSystemsType() throws {
        let short = StreetMapPainter.measure(font: "600 10px system-ui", text: "Bay St")
        let long = StreetMapPainter.measure(font: "600 10px system-ui", text: "Marina Boulevard")
        let large = StreetMapPainter.measure(font: "600 20px system-ui", text: "Bay St")
        XCTAssertGreaterThan(short, 20)
        XCTAssertLessThan(short, 45)
        XCTAssertGreaterThan(long, short * 2)
        // (the system's type is set at its optical size, so larger it is drawn tighter: 0.91 of twice
        // the width at 20 px on the macOS 26 runner)
        XCTAssertGreaterThan(large, short * 1.75)
        XCTAssertLessThan(large, short * 2.05)
        let measurer = StreetMapMeasurer()
        XCTAssertEqual(measurer.width(font: "600 10px system-ui", text: "Bay St"), short)
        XCTAssertEqual(measurer.width(font: "600 10px system-ui", text: "Bay St"), short, "kept")
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        core.useFonts(measure: { font, text in StreetMapPainter.measure(font: font, text: text) })
        // (the map's features: 12,927 since the ride after the opening race goes to Fort Point)
        XCTAssertGreaterThan(core.streetMap(record: try Self.record()), 10000)
        try Self.stand(core, ref.poses[2].car)
        let view = try XCTUnwrap(core.mapView())
        let sheet = try XCTUnwrap(core.mapSheet(for: view))
        let names = try XCTUnwrap(view.names)
        var filled = 0
        var stroked = 0
        var i = 0
        while i < names.ops.count {
            let op = try XCTUnwrap(StreetMapPainter.Op(rawValue: Int(names.ops[i])))
            if op == .fillText { filled += 1 }
            if op == .strokeText { stroked += 1 }
            i += 1 + op.arity
        }
        // (map-names.mjs: at most four main streets on the desktop's card, each outlined and filled)
        XCTAssertGreaterThanOrEqual(filled, 2, "the streets round Hyde St named in the Mac's type")
        XCTAssertLessThanOrEqual(filled, 4)
        XCTAssertEqual(stroked, filled)
        // (the dash drawn with them, at twice the canvas)
        let painted = try XCTUnwrap(StreetMapPicture.painted(sheet, scale: 1))
        let image = try XCTUnwrap(StreetMapPainter.dashImage(view, picture: painted, scale: 2))
        XCTAssertEqual(image.width, 768)
    }

    /// The map between two ticks: the cab eased, the heading the short way round.
    func testTheMapIsDrawnBetweenTicks() throws {
        let ref = try reference()
        var a = ref.views[0]
        var b = ref.views[0]
        a.car = [0, 0, 3.0]
        b.car = [10, -4, -3.0]
        let half = try XCTUnwrap(StreetMapView.between(a, b, 0.5))
        XCTAssertEqual(half.car[0], 5, accuracy: 1e-12)
        XCTAssertEqual(half.car[1], -2, accuracy: 1e-12)
        XCTAssertEqual(abs(atan2(sin(half.car[2]), cos(half.car[2]))), Double.pi, accuracy: 0.15, "through south, not round by north")
        XCTAssertEqual(StreetMapView.between(nil, b, 0.5)?.car, b.car)
        XCTAssertNil(StreetMapView.between(a, nil, 0.5))
    }

    /// The loop hands the display the map every frame and each sheet once, as the game paints a
    /// fresh sheet while the cab moves on.
    func testTheLoopCarriesTheMapAndEachSheetOnce() throws {
        let display = 1.0 / 90
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        // (the map's features: 12,927 since the ride after the opening race goes to Fort Point)
        XCTAssertGreaterThan(core.streetMap(record: try Self.record()), 10000)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: SIMD3<Double>(-0.37, 1.155, 0.855), plan: .cruise)
        var sheets: [String] = []
        var views = 0
        for _ in 0..<Int(12 / display) {
            let out = loop.update(dt: display, inputs: DriveLoop.Inputs())
            if let map = out.map {
                views += 1
                if let sheet = out.mapSheet {
                    XCTAssertEqual(sheet.id, map.sheet.id)
                    XCTAssertGreaterThan(sheet.ops.count, 1000)
                    sheets.append(sheet.id)
                }
            } else {
                XCTAssertNil(out.mapSheet)
            }
        }
        XCTAssertGreaterThan(views, Int(11 / display))
        XCTAssertGreaterThanOrEqual(sheets.count, 1)
        XCTAssertEqual(Set(sheets).count, sheets.count, "each sheet handed once")
        // (and without the map, none)
        let plain = DriveLoop(core: try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice), slice: try SliceData.load(Paths.slice), eye: SIMD3<Double>(-0.37, 1.155, 0.855), plan: .cruise)
        XCTAssertNil(plain.update(dt: display, inputs: DriveLoop.Inputs()).map)
    }
}
