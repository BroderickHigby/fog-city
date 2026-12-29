import XCTest
import simd
@testable import FogCityDriveKit

/// The game's garage and shop on the drive (visionos/core/progress-session.mjs over
/// waterfront/progress). visionos/tests/progress.spec-node.mjs holds the core to the game's own page,
/// run untouched beside it. Here: the bundle under JavaScriptCore runs export-reference.mjs
/// GARAGE_SCRIPT through the same bridge calls Node ran (a paint bought, a horn previewed, played and
/// bought, a toast that goes, the keys round the tabs, an upgrade too dear, B) and shows the same
/// screen, loadout and events after each; the kit's livery mask paints as apply-loadout.js's shader;
/// the belt cut keeps every triangle on its side; and a shop horn's sound file holds the game's samples.
final class GarageTests: XCTestCase {
    struct Reference: Decodable {
        struct Wallet: Decodable {
            var cents: Int
            var rides: Int
        }
        struct Script: Decodable {
            var wallet: Wallet
        }
        struct Event: Decodable, Equatable {
            var type: String
            var what: String?
            var key: String?
            var id: String?
        }
        struct Step: Decodable {
            var call: String
            var arg: String?
            var n: Int?
            var ok: Bool?
            var text: GarageText
            var loadout: GarageLoadout
            var events: [Event]
        }
        struct Texel: Decodable {
            var paint: String
            var colour: String
            var c: [Double]
            var out: [Double]
        }
        struct Horn: Decodable {
            var id: String
            var count: Int
            var sum: Double
            var sumAbs: Double
            var first: [Double]
            var last: [Double]
        }
        var script: Script
        var info: GarageInfo
        var steps: [Step]
        var texels: [Texel]
        var horns: [Horn]
        var stockHorn: Int
    }

    func reference() throws -> Reference {
        let url = Paths.fixtures.appendingPathComponent("reference-garage.json")
        return try JSONDecoder().decode(Reference.self, from: Data(contentsOf: url))
    }

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    func testTheGarageScriptShowsWhatNodeShowed() throws {
        let ref = try reference()
        let core = try makeCore()
        let wallet = "{\"cents\":\(ref.script.wallet.cents),\"rides\":\(ref.script.wallet.rides),\"recent\":{}}"
        core.keep(["fog-city-waterfront.wallet.v2": wallet])
        _ = core.takeEvents()
        XCTAssertEqual(core.garageInfo(), ref.info)
        for (i, step) in ref.steps.enumerated() {
            var ok: Bool?
            switch step.call {
            case "open":
                ok = core.openGarage(tab: step.arg)
            case "press":
                ok = core.garagePress(step.arg ?? "")
            case "key":
                let key = GarageKey(rawValue: step.arg ?? "")
                XCTAssertNotNil(key, "step \(i): a key the kit has")
                if let key { ok = core.garageKey(key) }
            case "close":
                core.closeGarage()
            case "tick":
                let n = step.n ?? 0
                for _ in 0..<n { _ = core.step(.raw(throttle: 0, steer: 0, handbrake: 0, kickdown: false)) }
            default:
                XCTFail("step \(i): \(step.call)")
            }
            XCTAssertEqual(ok, step.ok, "step \(i) \(step.call) \(step.arg ?? "")")
            var text = core.garageText()
            // (the marker's distance is Math.hypot's, whose last bits differ between engines)
            if let got = text?.marker.d, let want = step.text.marker.d {
                XCTAssertEqual(got, want, accuracy: 1e-6, "step \(i): the marker's distance")
                text?.marker.d = want
            }
            XCTAssertEqual(text, step.text, "step \(i) \(step.call) \(step.arg ?? ""): the screen")
            XCTAssertEqual(core.garageLoadout(), step.loadout, "step \(i): the loadout")
            var events: [Reference.Event] = []
            for e in core.takeEvents() where e.type == "garage" || e.type == "store" {
                events.append(Reference.Event(type: e.type, what: e.what, key: e.key, id: e.id))
            }
            XCTAssertEqual(events, step.events, "step \(i) \(step.call) \(step.arg ?? ""): the events")
        }
        // (the purchases are kept: the frame's garage flag is down once closed, the wallet is less)
        XCTAssertEqual(core.frame[.garage], 0)
        let last = ref.steps[ref.steps.count - 1]
        XCTAssertEqual(last.loadout.paint.id, "harbor-blue")
        XCTAssertEqual(last.text.balanceText, "$50.00")
    }

    func testTheLiveryMaskIsTheGamesShader() throws {
        let ref = try reference()
        XCTAssertFalse(ref.texels.isEmpty)
        let stock = GaragePaint.linear(hex: "#f2b51d")
        for t in ref.texels {
            let c = SIMD3<Double>(t.c[0], t.c[1], t.c[2])
            let target = GaragePaint.linear(hex: t.colour)
            let out = GaragePaint.texel(c, target: target, stock: stock)
            XCTAssertEqual(out.x, t.out[0], accuracy: 1e-12, "\(t.paint) \(t.c)")
            XCTAssertEqual(out.y, t.out[1], accuracy: 1e-12, "\(t.paint) \(t.c)")
            XCTAssertEqual(out.z, t.out[2], accuracy: 1e-12, "\(t.paint) \(t.c)")
        }
        // (a picture painted: the yellow takes the blue at its own shade, black letters stay black)
        var rgba: [UInt8] = [242, 181, 29, 255, 10, 10, 10, 255, 121, 90, 14, 128]
        GaragePaint.paint(rgba: &rgba, target: "#1f5f9e", stock: "#f2b51d")
        let blue: [Int] = [31, 95, 158]
        for i in 0..<3 { XCTAssertEqual(Int(rgba[i]), blue[i], accuracy: 1, "channel \(i)") }
        XCTAssertEqual(rgba[3], 255)
        XCTAssertEqual(Array(rgba[4..<8]), [10, 10, 10, 255])
        XCTAssertEqual(rgba[11], 128, "alpha kept")
        XCTAssertGreaterThan(rgba[10], rgba[8], "the darker yellow went blue")
        // (a whole picture through ImageIO and back: the same texels)
        let space = try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB))
        var pixels: [UInt8] = [242, 181, 29, 255, 10, 10, 10, 255, 230, 230, 230, 255, 121, 90, 14, 255]
        let provider = try XCTUnwrap(CGDataProvider(data: Data(pixels) as CFData))
        let picture = try XCTUnwrap(CGImage(width: 2, height: 2, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 8, space: space,
                                            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                                            provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent))
        let painted = try XCTUnwrap(GaragePaint.painted(picture, target: "#1f5f9e", stock: "#f2b51d"))
        let back = try XCTUnwrap(GaragePaint.rgba(painted))
        GaragePaint.paint(rgba: &pixels, target: "#1f5f9e", stock: "#f2b51d")
        XCTAssertEqual(back, pixels)
    }

    func testTheBeltCutKeepsEachPieceOnItsSide() {
        // (a quad standing across the belt, and a triangle wholly below it)
        let positions: [SIMD3<Float>] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, -1, 1], [1, -1, 1], [0, -0.5, 1]]
        let normals = [SIMD3<Float>](repeating: [0, 0, 1], count: positions.count)
        let uvs: [SIMD2<Float>] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0], [1, 0], [0, 0.5]]
        let indices: [UInt32] = [0, 1, 2, 0, 2, 3, 4, 5, 6]
        let cut = GaragePaint.cut(positions: positions, normals: normals, uvs: uvs, indices: indices, belt: 0.25)
        XCTAssertEqual(cut.below.count % 3, 0)
        XCTAssertEqual(cut.above.count % 3, 0)
        for i in cut.below { XCTAssertLessThanOrEqual(cut.positions[Int(i)].y, 0.25 + 1e-6) }
        for i in cut.above { XCTAssertGreaterThanOrEqual(cut.positions[Int(i)].y, 0.25 - 1e-6) }
        // (the area is kept: 1 m² of quad and the triangle's 0.25 m²)
        func area(_ list: [UInt32]) -> Float {
            var sum: Float = 0
            var k = 0
            while k + 2 < list.count {
                let a = cut.positions[Int(list[k])]
                let b = cut.positions[Int(list[k + 1])]
                let c = cut.positions[Int(list[k + 2])]
                sum += simd_length(simd_cross(b - a, c - a)) / 2
                k += 3
            }
            return sum
        }
        XCTAssertEqual(area(cut.below) + area(cut.above), 1.25, accuracy: 1e-5)
        XCTAssertEqual(area(cut.above), 0.75, accuracy: 1e-5)
        // (a corner made on an edge carries the uv along it, once for the edge two triangles share)
        let made = cut.positions.count - positions.count
        XCTAssertEqual(made, 3, "the quad's two sides and its diagonal")
        if let uv = cut.uvs { XCTAssertEqual(uv.count, cut.positions.count) }
        for i in positions.count..<cut.positions.count {
            XCTAssertEqual(cut.positions[i].y, 0.25)
            XCTAssertEqual(cut.uvs?[i].y ?? -1, 0.25, accuracy: 1e-6)
        }
        XCTAssertEqual(GaragePaint.belt(lows: [-0.1, 0.2], highs: [1.3, 0.9], at: 0.5), 0.6, accuracy: 1e-6)
    }

    func testAShopHornIsTheGamesSamplesInAWave() throws {
        let ref = try reference()
        let core = try makeCore()
        XCTAssertEqual(core.hornSamples("stock").count, ref.stockHorn)
        XCTAssertFalse(ref.horns.isEmpty)
        for horn in ref.horns {
            let samples = core.hornSamples(horn.id)
            XCTAssertEqual(samples.count, horn.count, horn.id)
            var sum = 0.0
            var sumAbs = 0.0
            for v in samples { sum += v; sumAbs += abs(v) }
            XCTAssertEqual(sum, horn.sum, accuracy: 1e-6, horn.id)
            XCTAssertEqual(sumAbs, horn.sumAbs, accuracy: 1e-6, horn.id)
            XCTAssertEqual(Array(samples.prefix(8)), horn.first, horn.id)
            XCTAssertEqual(Array(samples.suffix(8)), horn.last, horn.id)
        }
        let foghorn = core.hornSamples("foghorn")
        let wav = HornWave.wav(samples: foghorn, rate: ref.info.hornRate)
        XCTAssertEqual(wav.count, 44 + foghorn.count * 2)
        XCTAssertEqual(String(decoding: wav.prefix(4), as: UTF8.self), "RIFF")
        XCTAssertEqual(String(decoding: wav[8..<12], as: UTF8.self), "WAVE")
        let rate = UInt32(wav[24]) | UInt32(wav[25]) << 8 | UInt32(wav[26]) << 16 | UInt32(wav[27]) << 24
        XCTAssertEqual(Int(rate), ref.info.hornRate)
        // (a sample written as the nearest 16-bit step)
        let k = foghorn.count / 2
        let lo = UInt16(wav[44 + 2 * k])
        let hi = UInt16(wav[45 + 2 * k])
        let written = Int16(bitPattern: lo | hi << 8)
        XCTAssertEqual(Double(written) / 32767, max(-1, min(1, foghorn[k])), accuracy: 1.0 / 32767)
    }

    func testTheMarkerPulsesAsTheGamesRing() throws {
        let info = try XCTUnwrap(try makeCore().garageInfo())
        XCTAssertEqual(info.marker.x, -1568.9)
        XCTAssertEqual(info.marker.z, -1367.2)
        XCTAssertEqual(info.marker.ringOpacity(atMs: 0), 0.45, accuracy: 1e-12)
        XCTAssertEqual(info.marker.ringOpacity(atMs: 300 * Double.pi / 2), 0.65, accuracy: 1e-12)
        XCTAssertEqual(info.marker.tag.text, "Garage")
    }
}
