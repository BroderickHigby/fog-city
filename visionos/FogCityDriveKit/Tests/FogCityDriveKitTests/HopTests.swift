import XCTest
@testable import FogCityDriveKit

/// "Start now" from the list after a race (race-end/offer.mjs over playground/index.js startFromMap and hop.js), under
/// JavaScriptCore through the kit: the list's challenges close by, the race stopped and left at the pick, the cab put at
/// the challenge's line under the cover, the cover standing HOP.least and fading HOP.fade, no black fade over it, then the
/// challenge's count.
final class HopTests: XCTestCase {
    /// (Node, visionos/tests/list-try.spec-node.mjs and .scratch/kit/wharf-try.mjs: after the wharf sprint the list's rows
    /// next, again, try:tt-pier39-ghirardelli, try:trap-embarcadero; the pick puts the cab at (-1510.79, -1373.14); the cover
    /// stands 42 ticks and fades 21; the trial begins the tick after, its count up.)
    func testStartNowFromTheListCoversTheMoveAndTheChallengeCountsIn() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: CourseTests.eye, plan: .course(id: "wharf", rivals: 3, seed: 7))
        loop.autodrive = true
        var inputs = DriveLoop.Inputs()
        inputs.assist.moving = false
        let dt = 1.0 / 60
        var line = -1, n = 0
        while line < 0, n < 60 * 60 * 5 {
            let step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            if step.events.contains(where: { $0.type == "finish" }) { line = n }
            n += 1
        }
        XCTAssertGreaterThan(line, 0, "the wharf sprint reached its line")
        loop.autodrive = false
        // (the player's own controls, none held: the list after a race is a driver's, not Ride Along's, main.js `mode === 'driver'`)
        inputs.mode = .gazePinch
        var presenter = DrivePresenter(eye: CourseTests.eye)
        var rows: [String] = []
        for _ in 1...400 where rows.isEmpty {
            let step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            _ = presenter.present(step, dt: dt, inputs: inputs)
            if let shown = step.hud?.raceEnd { rows = shown.rows.map(\.id) }
        }
        XCTAssertEqual(rows, ["next", "again", "try:tt-pier39-ghirardelli", "try:trap-embarcadero"], "endOffer's challenges close by, one of each kind")
        // (the view has come out of its opening black)
        for _ in 0..<60 { _ = presenter.present(loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false)), dt: dt, inputs: inputs) }
        XCTAssertEqual(presenter.fade, 0)

        let picked = loop.advance(dt: dt, inputs: inputs, commands: [.raceEndPick("try:tt-pier39-ghirardelli")], pace: .tick(away: false))
        var out = presenter.present(picked, dt: dt, inputs: inputs)
        XCTAssertTrue(picked.events.contains(where: { $0.type == "leave" }), "the race stopped and left at the pick")
        XCTAssertNil(loop.core.race)
        let hud = try XCTUnwrap(picked.hud)
        XCTAssertNil(hud.raceCard, "the result card goes with the race")
        XCTAssertEqual(hud.playground?.hop, PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", line: nil, phase: "load"), "hop.js: the place's name on the cover")
        XCTAssertEqual(picked.frame[.x], -1510.794, accuracy: 0.01)
        XCTAssertEqual(picked.frame[.z], -1373.139, accuracy: 0.01)
        XCTAssertEqual(out.fade, 0, "the cover's own picture hides the move, not the black")

        var cover = HopCover(fade: 0.35, seconds: 1.1, travel: 1.78)
        cover.update(hud.playground?.hop, dt: dt)
        var loads = 1, fades = 0, start = -1, blackest = out.fade, opacities: [Double] = [cover.opacity], stage: PlaygroundPhase?
        for m in 1...120 where start < 0 {
            let step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            out = presenter.present(step, dt: dt, inputs: inputs)
            blackest = max(blackest, out.fade)
            let hop = (step.hud ?? hud).playground?.hop
            XCTAssertNotNil(step.hud, "tick \(m): the hud each frame while the cover stands")
            cover.update(hop, dt: dt)
            opacities.append(cover.opacity)
            if hop?.phase == "load" { loads += 1 } else if hop?.phase == "fade" { fades += 1 }
            if step.events.contains(where: { $0.type == "playground" && $0.what == "start" }) {
                start = m
                stage = step.hud?.playground?.stage
            }
        }
        print("start now: cover \(loads) + \(fades) ticks, the trial from tick \(start) (Node 42 + 21, 63; Apple's engine 42 + 22, 64 on Jan 1)")
        XCTAssertTrue((41...43).contains(loads), "the cover stands HOP.least: \(loads) ticks")
        XCTAssertTrue((20...22).contains(fades), "it fades HOP.fade: \(fades) ticks")
        XCTAssertEqual(start, loads + fades, "the challenge begins once the cover has gone")
        XCTAssertEqual(stage, .count, "its count")
        XCTAssertEqual(blackest, 0, "no black fade under the cover, nor at the challenge's start on its line")
        XCTAssertTrue(opacities.prefix(loads).allSatisfy { $0 == 1 }, "whole while it stands")
        let going = Array(opacities[loads...])
        XCTAssertTrue(zip(going, going.dropFirst()).allSatisfy { $0 >= $1 }, "then it goes")
        XCTAssertEqual(going.last ?? 1, 0, "and it is gone")
        XCTAssertEqual(loop.phase, .driving)
    }

    /// The cover as drawn: whole while it stands, `ease-in` out over its fade (CSS), on after the drive has let it go until
    /// its fade is done, the stripe to and fro in its seconds, still under Reduce Motion.
    func testTheCoverFadesAsTheGamesPictureDoes() {
        var cover = HopCover(fade: 0.35, seconds: 1.1, travel: 1.78)
        XCTAssertFalse(cover.on)
        cover.update(PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", phase: "load"), dt: 1.0 / 60)
        XCTAssertEqual(cover.opacity, 1)
        XCTAssertEqual(cover.name, "Pier 39 to Ghirardelli")
        XCTAssertEqual(cover.stripe, 1.78 * HopCover.easeInOut.y(atX: (1.0 / 60) / 1.1), accuracy: 1e-12)
        for _ in 0..<79 { cover.update(PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", phase: "load"), dt: 1.0 / 60) }
        // (80 sixtieths: past one sweep of 1.1 s, on its way back)
        XCTAssertEqual(cover.stripe, 1.78 * HopCover.easeInOut.y(atX: 1 - (80.0 / 60 - 1.1) / 1.1), accuracy: 1e-9)
        cover.update(PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", phase: "fade"), dt: 0.175)
        XCTAssertEqual(cover.opacity, 1 - HopCover.easeIn.y(atX: 0.5), accuracy: 1e-12)
        XCTAssertGreaterThan(cover.opacity, 0.5, "ease-in: slow at first")
        cover.update(nil, dt: 0.1)
        XCTAssertTrue(cover.on, "the drive has let it go; its fade runs out")
        XCTAssertEqual(cover.name, "Pier 39 to Ghirardelli")
        cover.update(nil, dt: 0.1)
        XCTAssertFalse(cover.on)
        XCTAssertNil(cover.name)

        // (hop.mjs sums its steps' seconds, so its fade may last a tick past HOP.fade, as it did in the wharf's Start now on
        // Jan 1: 22 ticks; once gone the picture stays gone until the next hop)
        var late = HopCover(fade: 0.35, seconds: 1.1, travel: 1.78)
        late.update(PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", phase: "load"), dt: 1.0 / 60)
        for _ in 0..<22 { late.update(PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", phase: "fade"), dt: 1.0 / 60) }
        XCTAssertFalse(late.on, "gone at the end of its fade")
        late.update(PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", phase: "fade"), dt: 1.0 / 60)
        XCTAssertFalse(late.on, "a tick more of the fade does not bring it back")
        XCTAssertEqual(late.opacity, 0)
        late.update(PlaygroundText.Hop(name: "Embarcadero speed trap", phase: "load"), dt: 1.0 / 60)
        XCTAssertEqual(late.opacity, 1, "the next hop stands it whole again")
        XCTAssertEqual(late.name, "Embarcadero speed trap")

        var still = HopCover(fade: 0.35, seconds: 1.1, travel: 1.78)
        still.update(PlaygroundText.Hop(name: "Embarcadero speed trap", line: "Run ended", phase: "load"), dt: 0.5, reduceMotion: true)
        XCTAssertEqual(still.stripe, 0, "Reduce Motion: the stripe stands")
        XCTAssertEqual(still.line, "Run ended")
    }

    func testTheHopDecodesAsTheCoreWritesIt() throws {
        let text = try JSONDecoder().decode(PlaygroundText.self, from: Data(#"{"phase":0,"id":null,"offer":null,"card":null,"count":null,"toast":null,"run":null,"hold":null,"view":{"hidden":false,"active":null,"target":null,"quiet":false,"zone":null},"hop":{"name":"Pier 39 to Ghirardelli","line":null,"phase":"load"}}"#.utf8))
        XCTAssertEqual(text.hop, PlaygroundText.Hop(name: "Pier 39 to Ghirardelli", phase: "load"))
        XCTAssertTrue(text.hop?.covers ?? false)
        let none = try JSONDecoder().decode(PlaygroundText.self, from: Data(#"{"phase":0,"id":null,"offer":null,"card":null,"count":null,"toast":null,"run":null,"hold":null,"view":{"hidden":false,"active":null,"target":null,"quiet":false,"zone":null}}"#.utf8))
        XCTAssertNil(none.hop)
    }
}
