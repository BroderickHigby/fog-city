import XCTest
@testable import FogCityDriveKit

/// The end of a race as the web game's finish/ has it (waterfront/finish/index.js and look.mjs): the
/// core's 'finish-show' at the line, the place's and the money's timings, the confetti's flights in the
/// game's own keyframes, and the cab that nobody drives easing off along its street after the line
/// (main.js afterFinish). visionos/tests/finish.spec-node.mjs holds the core's to the game's functions
/// tick by tick in Node.
final class FinishShowTests: XCTestCase {
    /// A 'finish-show' event as the core writes it for second place on the opening run.
    static let second = """
    {"type":"finish-show","place":2,"number":"2","suffix":"nd","color":"#dfe7ee","colors":["#dfe7ee","#ffffff","#9fb4c4","#3ec9ff"],"pieces":64,"rank":"top","score":"finish-podium","pay":"+$1,000","seconds":3.2}
    """

    func decode(_ text: String) throws -> DriveEvent {
        try JSONDecoder().decode(DriveEvent.self, from: Data(text.utf8))
    }

    func testTheEventIsThePlaceAsLookMjsDrawsIt() throws {
        let event = try decode(Self.second)
        let show = try XCTUnwrap(FinishShow(event))
        XCTAssertEqual(show.place, 2)
        XCTAssertEqual(show.number + show.suffix, "2nd")
        XCTAssertEqual(show.color, "#dfe7ee")
        XCTAssertEqual(show.colors, ["#dfe7ee", "#ffffff", "#9fb4c4", "#3ec9ff"])
        XCTAssertEqual(show.pieces, 64)
        XCTAssertEqual(show.rank, "top")
        XCTAssertEqual(show.score, "finish-podium")
        XCTAssertEqual(show.pay, "+$1,000")
        XCTAssertEqual(show.seconds, 3.2)
        let other = try decode(#"{"type":"finish","place":2}"#)
        XCTAssertNil(FinishShow(other), "only a finish-show is one")
    }

    func testThePlaceLandsTheMoneyRisesAndTheWholeFades() throws {
        let event = try decode(Self.second)
        var show = try XCTUnwrap(FinishShow(event))
        // (index.js: the place from scale 2.6 and nothing to .92 and whole at 0.7 of 340 ms, ease-out, then 1)
        let landing = show.placeLook(still: false)
        XCTAssertEqual(landing.scale, 2.6, accuracy: 1e-9)
        XCTAssertEqual(landing.opacity, 0, accuracy: 1e-9)
        show.elapsed = 0.1
        let mid = show.placeLook(still: false)
        XCTAssertTrue(mid.scale < 2.6 && mid.scale > 0.92 && mid.opacity > 0 && mid.opacity < 1, "\(mid)")
        show.elapsed = 0.34
        XCTAssertEqual(show.placeLook(still: false).scale, 1)
        // (the money: 16 px below and unseen until 420 ms, there by 680 ms)
        show.elapsed = 0.4
        XCTAssertEqual(show.payLook(still: false).drop, 16, accuracy: 1e-9)
        XCTAssertEqual(show.payLook(still: false).opacity, 0, accuracy: 1e-9)
        show.elapsed = 0.7
        XCTAssertEqual(show.payLook(still: false).drop, 0, accuracy: 1e-9)
        XCTAssertEqual(show.payLook(still: false).opacity, 1, accuracy: 1e-9)
        // (Reduce Motion: it stands, no animation)
        show.elapsed = 0
        XCTAssertEqual(show.placeLook(still: true).scale, 1)
        XCTAssertEqual(show.payLook(still: true).opacity, 1)
        // (the whole layer: whole to 0.88 of SHOW_S, then gone at its end)
        show.elapsed = 0.88 * 3.2
        XCTAssertEqual(show.opacity, 1, accuracy: 1e-9)
        show.elapsed = 0.94 * 3.2
        XCTAssertEqual(show.opacity, 0.5, accuracy: 1e-9)
        show.elapsed = 3.2
        XCTAssertEqual(show.opacity, 0, accuracy: 1e-9)
        XCTAssertFalse(show.standing)
    }

    func testTheCurvesAreTheBrowsers() {
        // (CSS cubic-bezier, as browsers solve it: the values a fine bisection of each curve gives)
        XCTAssertEqual(CubicBezier.easeOut.y(atX: 0.5), 0.684_643_187, accuracy: 1e-5)
        XCTAssertEqual(FinishConfetti.rise.y(atX: 0.5), 0.898_185_526, accuracy: 1e-5)
        XCTAssertEqual(FinishConfetti.fall.y(atX: 0.5), 0.269_114_434, accuracy: 1e-5)
        for curve in [CubicBezier.easeOut, FinishConfetti.rise, FinishConfetti.fall] {
            XCTAssertEqual(curve.y(atX: 0), 0)
            XCTAssertEqual(curve.y(atX: 1), 1)
            var last = 0.0
            for i in 1...100 {
                let y = curve.y(atX: Double(i) / 100)
                XCTAssertGreaterThanOrEqual(y, last - 1e-9)
                last = y
            }
        }
    }

    func testTheConfettiFliesFromBothLowerCornersUpOverThePlaceAndDownThrough() throws {
        let event = try decode(Self.second)
        let show = try XCTUnwrap(FinishShow(event))
        let w = 1920.0, h = 1080.0
        var random = SeededRandom(seed: 7)
        let pieces = FinishConfetti.pieces(for: show, width: w, height: h, using: &random)
        XCTAssertEqual(pieces.count, 64)
        var again = SeededRandom(seed: 7)
        XCTAssertEqual(FinishConfetti.pieces(for: show, width: w, height: h, using: &again), pieces, "the same throw from the same seed")
        for (k, p) in pieces.enumerated() {
            XCTAssertEqual(p.left, k % 2 == 0)
            XCTAssertEqual(p.color, show.colors[k % show.colors.count])
            XCTAssertEqual(p.x0, p.left ? -20 : w + 20)
            XCTAssertTrue(p.y0 >= 0.62 * h && p.y0 < 0.82 * h)
            XCTAssertTrue(p.y1 >= 0.02 * h && p.y1 < 0.42 * h, "over the place")
            let reach = p.left ? p.x1 : w - p.x1
            XCTAssertTrue(reach >= 0.12 * w && reach < 0.74 * w)
            XCTAssertTrue(abs(p.turn) >= 400 && abs(p.turn) < 1100)
            XCTAssertTrue(p.duration >= (3.2 - 0.35) * 0.75 && p.duration < 3.2 - 0.35 + 1e-9)
            XCTAssertTrue(p.delay >= 0 && p.delay < 0.22)
            // (fill both: at its corner before its delay; at the top of its flight at 0.3 of it; 30 px past the bottom at its end)
            let start = FinishConfetti.pose(p, at: 0, height: h)
            XCTAssertEqual(start.x, p.x0); XCTAssertEqual(start.y, p.y0); XCTAssertEqual(start.spin, 0)
            let top = FinishConfetti.pose(p, at: p.delay + 0.3 * p.duration, height: h)
            XCTAssertEqual(top.x, p.x1, accuracy: 1e-6); XCTAssertEqual(top.y, p.y1, accuracy: 1e-6)
            XCTAssertEqual(top.spin, p.turn * 0.4, accuracy: 1e-6); XCTAssertEqual(top.flip, p.turn * 0.5, accuracy: 1e-6)
            let end = FinishConfetti.pose(p, at: 3.2, height: h)
            XCTAssertEqual(end.x, p.x1 + p.drift, accuracy: 1e-6)
            XCTAssertEqual(end.y, h + 30, accuracy: 1e-6)
            XCTAssertEqual(end.spin, p.turn, accuracy: 1e-6); XCTAssertEqual(end.flip, p.turn * 1.6, accuracy: 1e-6)
        }
        XCTAssertEqual(FinishConfetti.pieceWidth(w), 20)
        XCTAssertEqual(FinishConfetti.pieceWidth(800), 11)
    }

    /// The opening run raced to its line by the game's own test driver among the slice's traffic, then let go.
    /// (Node, through the same bridge, visionos/.scratch/kit/finish.mjs: second, its place on tick 6480; then
    /// 118 ticks of the firm brake from 44.2 m/s, the first steering -0.00976 along Marina Blvd, to 1.35 m/s.)
    func testTheLineHasThePlaceAndTheCabNobodyDrivesEasesOff() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        _ = try core.startRace(rivals: 3, seed: 1)
        var show: FinishShow?, finish: DriveEvent?, tick = 0
        while show == nil, tick < 60 * 60 * 6 {
            core.step(.driver(boost: true))
            tick += 1
            let events = core.takeEvents()
            if let e = events.first(where: { $0.type == "finish" }) { finish = e }
            if let e = events.first(where: { $0.type == "finish-show" }) {
                show = FinishShow(e)
                XCTAssertNotNil(finish, "the place with the race's result, in the same tick")
            }
        }
        let shown = try XCTUnwrap(show, "the place had the screen at the line")
        let result = try XCTUnwrap(finish)
        XCTAssertEqual(result.how, "line")
        XCTAssertTrue((6400...6560).contains(tick), "the line on tick \(tick) (Node 6480)")
        XCTAssertEqual(shown.place, result.place)
        XCTAssertEqual(shown.number, String(result.place ?? 0))
        XCTAssertEqual(shown.pay, "+$1,000", "the opening run's reward")
        XCTAssertEqual(shown.seconds, 3.2, accuracy: 1e-9)
        let place: Int = result.place ?? 0
        var cue = "finish-home"
        if place == 1 { cue = "finish-triumph" } else if place <= 3 { cue = "finish-podium" }
        XCTAssertEqual(shown.score, cue, "look.mjs: TRIUMPH for first, PODIUM for second and third, HOME after")
        // Let go: the firm brake along the street until it is down to walking pace, then nothing
        var eased = 0, firstSteer: Double?, after: Double?
        for _ in 0..<420 {
            let f = core.step(.idle)
            if f[.throttle] == -0.75 {
                XCTAssertNil(after, "once it stands the ease is over")
                eased += 1
                if firstSteer == nil { firstSteer = f[.steerInput] }
            } else if after == nil {
                after = f.speed
                XCTAssertEqual(f[.throttle], 0)
            }
        }
        XCTAssertTrue((60..<360).contains(eased), "eased for \(eased) ticks (Node 118)")
        let steer = try XCTUnwrap(firstSteer), standing = try XCTUnwrap(after)
        XCTAssertLessThan(abs(steer), 0.6, "along the street (followStreet's at most 0.6)")
        XCTAssertLessThanOrEqual(standing, 1.5, "down to walking pace by itself")
    }
}
