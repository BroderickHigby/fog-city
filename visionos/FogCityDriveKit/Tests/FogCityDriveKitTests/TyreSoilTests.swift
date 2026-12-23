import XCTest
import JavaScriptCore
import simd
@testable import FogCityDriveKit

/// The turf, grass and earth the tyres lift from soft ground as the web game draws them
/// (waterfront/contact-effects/soil-view.js, run and read by the drive core: visionos/core/
/// tyre-marks.mjs; visionos/tests/tyre-marks.spec-node.mjs holds the core's readings to an untouched
/// copy of the game's view, every bit's matrix to the bit and its colour within float32's rounding).
/// Here: the layout the bundle packs, a reading's bits written into a mesh's corners as three's
/// shader moves the game's (Fixtures/reference-tyre-soil.json: the game's own corners, normals and
/// colours of the fullest reading), the palette picture's colours at each bit's uv, and the
/// representative drive's opening under JavaScriptCore against Node's readings.
final class TyreSoilTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Drawn: Decodable { var colour: [Double]; var corners: [Double]; var normals: [Double] }
        struct Fullest: Decodable { var tick: Int; var bits: Int; var packed: [Double]; var drawn: [[Drawn]] }
        var source: String
        var info: TyreSoil.Info
        var row: [String]
        var script: [Step]
        var ticks: Int
        var readings: [[Double]]
        var fullest: Fullest
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-tyre-soil.json")))
    }

    func testTheLayoutIsTheBundles() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let info = try XCTUnwrap(core.tyreSoilInfo(), "the core reads the game's soil view")
        let ref = try reference()
        XCTAssertEqual(info.head, TyreSoil.head)
        XCTAssertEqual(info.row, TyreSoil.row)
        XCTAssertEqual(ref.row, TyreSoil.row)
        XCTAssertEqual(info.width, TyreSoil.row.count)
        XCTAssertEqual(info.kinds, ["clippings", "blades", "earth"])
        XCTAssertEqual(info.capacity, 720)
        XCTAssertEqual(info.source, "waterfront/contact-effects/soil-view.js")
        // (the grass two-sided, the clods not; the view's roughness .82 for grass, .97 for earth)
        XCTAssertEqual(info.shapes.map(\.doubleSided), [true, true, false])
        XCTAssertEqual(info.shapes.map(\.roughness), [0.82, 0.82, 0.97])
        XCTAssertEqual(info.shapes.map(\.castShadow), [false, false, false])
        XCTAssertEqual(info.rows.count, 19)
        XCTAssertEqual(info, ref.info)
    }

    func testAReadingIsWrittenAsTheGamesShaderMovesItsBits() throws {
        let ref = try reference()
        var soil = TyreSoil(info: ref.info)
        let applied = soil.apply(ref.fullest.packed)
        XCTAssertTrue(applied)
        XCTAssertEqual(soil.count, ref.fullest.bits)
        let places = soil.layout()
        // (clippings: 3 crossed strips of 4 corners, twice; blades: 5 corners, twice; earth: 20 faces of 3)
        XCTAssertEqual((0..<3).map { soil.cornersABit(kind: $0) }, [24, 10, 60])
        XCTAssertEqual(places.vertexCount, 720 * (24 + 10 + 60))
        XCTAssertEqual(places.vertices, [0, 720 * 24, 720 * 34])
        let indices = soil.poolIndices()
        XCTAssertEqual(indices.count, places.indexCount)
        XCTAssertEqual(Int(indices.max() ?? 0), places.vertexCount - 1)
        var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: places.vertexCount)
        var uvs = [SIMD2<Float>](repeating: .zero, count: places.vertexCount)
        var farthest: Float = 0, turned: Float = 0, colour: Float = 0, sampled: Float = 0
        let picture = soil.paletteTexels()
        XCTAssertEqual(picture.width, 2)
        XCTAssertEqual(picture.height, 19 * TyreSoil.texelsARow)
        for k in 0..<3 {
            let wrote = vertices.withUnsafeMutableBufferPointer { soil.writeCorners(kind: k, into: $0) }
            let shown = try XCTUnwrap(wrote, "kind \(k) is written")
            XCTAssertEqual(shown.bits, soil.bits[k].count)
            let painted = uvs.withUnsafeMutableBufferPointer { soil.writeUVs(kind: k, into: $0) }
            XCTAssertEqual(painted, soil.bits[k].count)
            let shape = ref.info.shapes[k], corners = shape.positions.count / 3, step = soil.cornersABit(kind: k)
            for (b, game) in ref.fullest.drawn[k].enumerated() {
                let first = places.vertices[k] + b * step
                for c in 0..<corners {
                    let want = SIMD3<Float>(Float(game.corners[c * 3]), Float(game.corners[c * 3 + 1]), Float(game.corners[c * 3 + 2]))
                    let normal = SIMD3<Float>(Float(game.normals[c * 3]), Float(game.normals[c * 3 + 1]), Float(game.normals[c * 3 + 2]))
                    let front = vertices[first + c]
                    farthest = max(farthest, simd_length(front.position - want))
                    turned = max(turned, simd_length(front.normal - normal))
                    let above: Float = simd_reduce_min(front.position - shown.low)
                    let below: Float = simd_reduce_min(shown.high - front.position)
                    XCTAssertTrue(above >= -1e-6 && below >= -1e-6, "inside its bounds")
                    if shape.doubleSided {
                        // (the back: the same corner, its normal turned over, as three's two-sided lighting turns it)
                        let back = vertices[first + corners + c]
                        XCTAssertEqual(back.position, front.position)
                        turned = max(turned, simd_length(back.normal + normal))
                    }
                }
                // (the colour: the row's fade toward the turf is the game's; the picture gives it at the bit's uv)
                let bit = soil.bits[k][b]
                let want = SIMD3<Float>(Float(game.colour[0]), Float(game.colour[1]), Float(game.colour[2]))
                colour = max(colour, simd_length(soil.colour(row: bit.row, share: bit.share) - want))
                let uv = uvs[first]
                XCTAssertEqual(uv, soil.uv(row: bit.row, share: bit.share))
                XCTAssertEqual(uvs[first + step - 1], uv, "every corner of a bit has its uv")
                sampled = max(sampled, simd_length(TyreSoilTests.sample(picture, uv) - want))
            }
        }
        print("tyre soil written as the game draws it: \(soil.count) bits, corners within \(farthest) m, normals within \(turned), colours within \(colour) (the picture's \(sampled))")
        // (float32 over the game's metres: a corner 160 m from the clock tower is good to about 2e-5 m)
        XCTAssertLessThan(farthest, 1e-4)
        XCTAssertLessThan(turned, 1e-4)
        XCTAssertLessThan(colour, 1e-6)
        // (the picture's texels are 8-bit sRGB: the palette's own hex colours)
        XCTAssertLessThan(sampled, 2e-3)
        // (a back is the front's triangles turned round: first a blade's front, then its back)
        let blade = places.indices[1], bladeFirst = UInt32(places.vertices[1])
        let shape = ref.info.shapes[1], front = shape.indices.count
        XCTAssertEqual(Array(indices[blade..<(blade + 3)]), shape.indices.prefix(3).map { bladeFirst + UInt32($0) })
        let back = bladeFirst + UInt32(shape.positions.count / 3)
        XCTAssertEqual(Array(indices[(blade + front)..<(blade + front + 3)]), [back + UInt32(shape.indices[0]), back + UInt32(shape.indices[2]), back + UInt32(shape.indices[1])])
    }

    func testAReadingThatIsNotSoilChangesNothing() throws {
        let ref = try reference()
        var soil = TyreSoil(info: ref.info)
        let applied = soil.apply(ref.fullest.packed)
        XCTAssertTrue(applied)
        let kept = soil.count
        let short = soil.apply([1, 0, 0])
        XCTAssertFalse(short, "a bit missing")
        let tooMany = soil.apply([0, 0, 5000] + [Double](repeating: 0, count: 14))
        XCTAssertFalse(tooMany, "more bits than the pool")
        var row = Array(ref.fullest.packed.prefix(3 + 14))
        row[0] = 1
        row[1] = 0
        row[2] = 0
        row[3 + 12] = 99
        let pastThePalette = soil.apply(row)
        XCTAssertFalse(pastThePalette, "a row past the palette")
        XCTAssertEqual(soil.count, kept)
        let none = soil.apply([0, 0, 0])
        XCTAssertTrue(none)
        XCTAssertEqual(soil.count, 0)
        var corners = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: 8)
        let written = corners.withUnsafeMutableBufferPointer { soil.writeCorners(kind: 0, into: $0) }
        XCTAssertNil(written, "no bits, nothing written")
    }

    func testTheReferenceDriveThrowsTheGamesSoilUnderJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        var soil = TyreSoil(info: try XCTUnwrap(core.tyreSoilInfo()))
        var tick = 0, seen = -1.0, most = 0
        var readings: [[Double]] = []
        var cost = 0.0, written = 0
        let places = soil.layout()
        var vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: places.vertexCount)
        var uvs = [SIMD2<Float>](repeating: .zero, count: places.vertexCount)
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                let frame = core.step(input)
                _ = core.takeEvents()
                if frame[.soil] != seen {
                    seen = frame[.soil]
                    let packed = core.tyreSoil()
                    let applied = soil.apply(packed)
                    XCTAssertTrue(applied, "tick \(tick): a reading of soil")
                    var sum = 0.0
                    for k in 3..<packed.count { sum += packed[k] }
                    readings.append([Double(tick)] + packed.prefix(3) + [sum])
                    most = max(most, soil.count)
                    // (what the app does with a reading: every kind's corners and uvs)
                    let t0 = DispatchTime.now().uptimeNanoseconds
                    for k in 0..<3 {
                        _ = vertices.withUnsafeMutableBufferPointer { soil.writeCorners(kind: k, into: $0) }
                        _ = uvs.withUnsafeMutableBufferPointer { soil.writeUVs(kind: k, into: $0) }
                    }
                    cost += Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6
                    written += soil.count
                }
                tick += 1
            }
        }
        let each = written > 0 ? cost / Double(written) * 1000 : 0
        print("tyre soil under JavaScriptCore: \(tick) ticks, \(readings.count) readings (Node \(ref.readings.count)), up to \(most) bits; written in \(String(format: "%.2f", cost)) ms, \(String(format: "%.2f", each)) us a bit (the whole pool of 720: \(String(format: "%.2f", each * 720 / 1000)) ms)")
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertGreaterThan(most, 100, "the drive onto the grass throws a spray of soil")
        XCTAssertEqual(readings.count, ref.readings.count)
        for (got, want) in zip(readings, ref.readings) {
            XCTAssertEqual(Array(got.prefix(4)), Array(want.prefix(4)), "the tick and the bits of each kind")
            XCTAssertEqual(got[4], want[4], accuracy: 1e-6 * max(1, abs(want[4])), "tick \(Int(want[0])): the bits' numbers")
        }
    }

    /// The palette picture's colour (linear) at a uv as a filtering sampler gives it: the four
    /// nearest texels' centres, mixed by the uv's place between them (v from the bottom).
    static func sample(_ picture: (bytes: [UInt8], width: Int, height: Int), _ uv: SIMD2<Float>) -> SIMD3<Float> {
        func linear(_ byte: UInt8) -> Float {
            let s = Float(byte) / 255
            return s <= 0.04045 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4)
        }
        func texel(_ x: Int, _ y: Int) -> SIMD3<Float> {
            let cx = min(max(x, 0), picture.width - 1), cy = min(max(y, 0), picture.height - 1)
            let at = (cy * picture.width + cx) * 4
            return SIMD3<Float>(linear(picture.bytes[at]), linear(picture.bytes[at + 1]), linear(picture.bytes[at + 2]))
        }
        let fx = uv.x * Float(picture.width) - 0.5
        let fy = (1 - uv.y) * Float(picture.height) - 0.5
        let x0 = Int(fx.rounded(.down)), y0 = Int(fy.rounded(.down))
        let ax = fx - Float(x0), ay = fy - Float(y0)
        let top: SIMD3<Float> = texel(x0, y0) * (1 - ax) + texel(x0 + 1, y0) * ax
        let bottom: SIMD3<Float> = texel(x0, y0 + 1) * (1 - ax) + texel(x0 + 1, y0 + 1) * ax
        return top * (1 - ay) + bottom * ay
    }
}
