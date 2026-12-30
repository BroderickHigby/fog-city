import XCTest
@testable import FogCityDriveKit

/// The bump meter of a taxi ride (the web game's waterfront/bumps): its box as the kit reads it, and
/// the small drawings the app draws it with, parsed from the game's own SVG text (bumps/faces.mjs).
final class BumpMeterTests: XCTestCase {
    /// Every face the game has, each a round head in `currentColor` under its eyes and mouth, all
    /// within the 24 by 24 box; the bump's sign a car's nose, a wheel and a burst.
    func testTheFacesAreTheGamesOwnDrawings() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        let drawings = try XCTUnwrap(core.bumpDrawings())
        XCTAssertEqual(Set(drawings.faces.keys), ["glad", "uneasy", "upset", "angry", "wild", "grin", "laugh", "stars"])
        XCTAssertEqual(drawings.colours["glad"], "#7fe08a")
        XCTAssertEqual(drawings.colours["stars"], "#ffd23e")
        for name in drawings.faces.keys.sorted() {
            let shapes = drawings.face(name)
            XCTAssertGreaterThanOrEqual(shapes.count, 3, name)
            XCTAssertEqual(shapes[0].kind, .circle(cx: 12, cy: 12, r: 11), name)
            XCTAssertEqual(shapes[0].fill, "currentColor", name)
            XCTAssertEqual(shapes[0].stroke, "#1b1420", name)
            XCTAssertEqual(shapes[0].lineWidth, 1.4, accuracy: 1e-9)
            for shape in shapes {
                guard case let .path(ops) = shape.kind else { continue }
                XCTAssertFalse(ops.isEmpty, name)
                for op in ops {
                    var points: [(Double, Double)] = []
                    switch op {
                    case let .move(x, y), let .line(x, y): points = [(x, y)]
                    case let .cubic(a, b, c, d, x, y): points = [(a, b), (c, d), (x, y)]
                    case .close: break
                    }
                    for (x, y) in points {
                        XCTAssertTrue(x > 0 && x < 24 && y > 0 && y < 24, "\(name): (\(x), \(y))")
                    }
                }
            }
        }
        // (a face's lines are round at their ends and joins, as the game draws them)
        XCTAssertTrue(drawings.face("glad").contains { $0.round && $0.fill == nil && $0.stroke == "#1b1420" })
        let sign = drawings.signShapes
        XCTAssertEqual(sign.count, 3)
        XCTAssertEqual(sign[0].fill, "#f4efe0")
        XCTAssertEqual(sign[1].kind, .circle(cx: 6.4, cy: 16.8, r: 2.3))
        XCTAssertEqual(sign[2].fill, "#ffb52e")
    }

    /// The path data reads as SVG reads it: relative commands, repeated pairs after a command, and
    /// numbers run together ("1.6-1.9", ".4-.7").
    func testPathDataReadsAsSVGReadsIt() {
        let ops = SVGShape.ops("M1.5 16.5v-3.6c0-1 .7-1.7 1.6-1.9l1.7-.3 1.6-3c.4-.7 1-1 1.8-1h4.3v9.8z")
        let expected: [SVGShape.Op] = [
            .move(1.5, 16.5), .line(1.5, 12.9), .cubic(1.5, 11.9, 2.2, 11.2, 3.1, 11.0), .line(4.8, 10.7), .line(6.4, 7.7),
            .cubic(6.8, 7.0, 7.4, 6.7, 8.2, 6.7), .line(12.5, 6.7), .line(12.5, 16.5), .close,
        ]
        XCTAssertEqual(ops.count, expected.count)
        for (got, want) in zip(ops, expected) {
            XCTAssertTrue(Self.near(got, want), "\(got) vs \(want)")
        }
        // (a smooth curve's first control mirrors the last one)
        let smooth = SVGShape.ops("M0 0C1 2 3 4 5 5S9 8 10 10")
        XCTAssertTrue(Self.near(smooth[2], .cubic(7, 6, 9, 8, 10, 10)), "\(smooth)")
        // (the faces' "2.7.3" is 2.7 then .3)
        XCTAssertEqual(SVGShape.tokens("l2.7.3-2 1.9"), ["l", "2.7", ".3", "-2", "1.9"])
    }

    /// The box as the core writes it (core/bump-meter.mjs paint), counted and settling.
    func testTheBoxDecodesAsTheCoreWritesIt() throws {
        // (two hashes: the colour's `"#` would end a one-hash raw string)
        let text = ##"{"trip":"vision-3","wild":false,"deal":false,"face":"uneasy","colour":"#ffd65a","bumps":2,"many":false,"tip":"$6","cents":600,"what":"−$2","label":"2 bumps, tip $6"}"##
        let box = try JSONDecoder().decode(BumpText.self, from: Data(text.utf8))
        XCTAssertEqual(box.bumps, 2)
        XCTAssertEqual(box.wild, false)
        XCTAssertEqual(box.tip, "$6")
        XCTAssertEqual(box.label, "2 bumps, tip $6")
        // (the mood not known yet: wild is null)
        let unknown = try JSONDecoder().decode(BumpText.self, from: Data(text.replacingOccurrences(of: #""wild":false"#, with: #""wild":null"#).utf8))
        XCTAssertNil(unknown.wild)
        // a shift with no rider aboard: no box
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        _ = try core.startShift(kept: [:])
        XCTAssertNil(core.bumpText())
    }

    static func near(_ a: SVGShape.Op, _ b: SVGShape.Op) -> Bool {
        func list(_ op: SVGShape.Op) -> [Double] {
            switch op {
            case let .move(x, y): return [0, x, y]
            case let .line(x, y): return [1, x, y]
            case let .cubic(p, q, r, s, x, y): return [2, p, q, r, s, x, y]
            case .close: return [3]
            }
        }
        let x = list(a), y = list(b)
        guard x.count == y.count else { return false }
        for i in x.indices where abs(x[i] - y[i]) > 1e-9 { return false }
        return true
    }
}
