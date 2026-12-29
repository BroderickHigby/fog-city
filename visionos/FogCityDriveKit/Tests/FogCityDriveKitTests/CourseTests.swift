import XCTest
import simd
@testable import FogCityDriveKit

/// The web game's course list and its stake races in the kit (visionos/core/race-session.mjs over
/// waterfront/race: field.mjs, settle.mjs, forfeit.mjs, the race card's words). Node holds the core
/// to the game's own headless race tick for tick (visionos/tests/courses.spec-node.mjs). Here: the
/// list where the drive starts in the game's words, the Fisherman's Wharf sprint for the stake run
/// under JavaScriptCore against what Node recorded through the same bridge calls
/// (export-reference.mjs exportCourseReference), and the app's loop racing a pick from the list to
/// its result card and starting it again.
final class CourseTests: XCTestCase {
    struct Reference: Decodable {
        struct Course: Decodable { var course: String; var rivals: Int; var seed: Int; var every: Int }
        struct Event: Decodable {
            var tick: Int
            var type: String
            var banner: String?
            var won: Bool?
            var stakeCents: Double?
            var purseCents: Double?
            var place: Int?
            var key: String?
            var text: String?
        }
        var fields: [String]
        var every: Int
        var ticks: Int
        var course: Course
        var list: CourseList
        var info: RaceInfo
        var start: [Double]
        var frames: [[Double]]
        var events: [Event]
        var final: [Double]
        var text: RaceText
        var card: RaceCard?
    }

    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90
    static let wallet = "fog-city-waterfront.wallet.v2"

    func reference() throws -> Reference {
        let url = Paths.fixtures.appendingPathComponent("reference-course.json")
        return try JSONDecoder().decode(Reference.self, from: Data(contentsOf: url))
    }

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    static func close(_ a: [Double], _ b: [Double]) -> Bool {
        a.count == b.count && zip(a, b).allSatisfy { abs($0 - $1) <= 1e-9 * max(1, abs($1)) }
    }

    func testTheCourseListIsTheGames() throws {
        let ref = try reference()
        let core = try makeCore()
        let list = core.courseList()
        XCTAssertEqual(list, ref.list, "the list where the drive starts, in the game's words")
        XCTAssertEqual(list.title, "Race · choose a course")
        let ids: [String] = list.items.map(\.id)
        XCTAssertTrue(ids.contains("opening"))
        XCTAssertTrue(ids.contains("wharf"))
        let wharf = try XCTUnwrap(list.items.first { $0.id == "wharf" })
        XCTAssertEqual(wharf.name, "Fisherman's Wharf sprint")
        XCTAssertTrue(wharf.line.hasPrefix("2.7 km · 1 lap · "), wharf.line)
        // (nearest start first: the list's own order)
        var last = -1.0
        for item in list.items {
            XCTAssertGreaterThanOrEqual(item.dist, last)
            last = item.dist
        }
    }

    func testTheWharfSprintReplaysInJavaScriptCore() throws {
        let ref = try reference()
        XCTAssertEqual(ref.fields, FrameField.names)
        let core = try makeCore()
        let info = try core.startRace(rivals: ref.course.rivals, seed: ref.course.seed, kept: [:], course: ref.course.course)
        XCTAssertEqual(info.course, "wharf")
        XCTAssertEqual(info.course, ref.info.course)
        XCTAssertEqual(info.finish, ref.info.finish)
        XCTAssertEqual(info.gates, ref.info.gates)
        XCTAssertEqual(info.rivals, ref.info.rivals, "the same rivals on the course's grid slots")
        XCTAssertEqual(info.cells.map(\.id), ref.info.cells.map(\.id))
        XCTAssertEqual(info.cells.count, 20, "every NOS cell of the wharf course")
        XCTAssertEqual(info.arrows, ref.info.arrows, "the course's arrow gates and turn boards")
        XCTAssertEqual(info.openingRun, false, "a pick from the list is the stake race")
        let wantStake: Double = 100_000
        XCTAssertEqual(info.stakeCents, wantStake)
        XCTAssertEqual(info.status, ref.info.status)
        XCTAssertEqual(core.frame.racePhase, .countdown, "the count begins at once")
        XCTAssertTrue(Self.close(core.frame.values, ref.start), "the grid is the same grid")

        var tick = 0, sample = 0
        var firstDivergence: Int?
        var finish: DriveEvent?
        var wallet: String?
        var frame = core.frame
        while tick < ref.ticks {
            // (as DriveLoop drives the unattended race: the game's test driver, then its driver braking past the line)
            frame = core.step(frame.finished ? .assist(cruise: 0, gas: 0, brake: 1, lane: 0) : .driver())
            for e in core.takeEvents() {
                if e.type == "finish" { finish = e }
                if e.type == "store", e.key == CourseTests.wallet { wallet = e.text }
            }
            if tick % ref.every == 0 && sample < ref.frames.count {
                let want = ref.frames[sample]
                if firstDivergence == nil && !Self.close(frame.values, want) { firstDivergence = tick }
                sample += 1
            }
            tick += 1
        }
        let wantFinish = ref.events.first { $0.type == "finish" }
        let diverged = firstDivergence.map { String($0) } ?? "none"
        let banner = finish?.banner ?? "none"
        print("JSC wharf replay: \(tick) ticks; first divergence at tick \(diverged); \(banner) (Node: \(wantFinish?.banner ?? "?") at tick \(wantFinish?.tick ?? -1))")
        let line = try XCTUnwrap(finish, "the race reaches the line under JavaScriptCore")
        let won = try XCTUnwrap(line.won)
        let stake: Double = won ? 100_000 : -100_000
        XCTAssertEqual(line.stakeCents, stake, "$1,000 on Dax")
        XCTAssertEqual(line.of, ref.course.rivals + 1)
        XCTAssertTrue(frame.finished)
        let kept = try XCTUnwrap(wallet, "the stake and the purse are kept in the wallet")
        let saved = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(kept.utf8)) as? [String: Any])
        let purse = line.purseCents ?? 0
        let cents = (saved["cents"] as? NSNumber)?.doubleValue ?? .nan
        XCTAssertEqual(cents, stake + purse, "the wallet: the stake and the purse")
        let card = try XCTUnwrap(core.raceCard(), "the stake race's result card")
        XCTAssertTrue(card.title.hasSuffix(" OF 4"), card.title)
        XCTAssertTrue(card.text.hasPrefix("Fisherman's Wharf sprint. "), card.text)
        XCTAssertEqual(card.won, won)
        var labels: [String] = []
        for row in card.rows { labels.append(row.first ?? "") }
        XCTAssertTrue(labels.contains("Race"), "\(labels)")
        XCTAssertTrue(labels.contains("Purse"), "\(labels)")
        if firstDivergence == nil {
            XCTAssertEqual(line.banner, wantFinish?.banner)
            XCTAssertEqual(line.won, wantFinish?.won)
            XCTAssertEqual(line.purseCents, wantFinish?.purseCents)
            XCTAssertEqual(card, ref.card, "the card's words and rows")
            XCTAssertEqual(core.raceText(), ref.text, "the HUD's words")
            XCTAssertTrue(Self.close(core.frame.values, ref.final))
        } else {
            let seconds = line.seconds ?? 0
            let wantSeconds = ref.final[FrameField.raceClock.rawValue]
            XCTAssertLessThan(abs(seconds - wantSeconds), 5, "a last-bit divergence stays the same race")
        }
    }

    func testTheLoopRacesAPickFromTheListToItsCard() throws {
        let core = try makeCore()
        let plan = DrivePlan.course(id: "wharf", rivals: 1, seed: 3)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: CourseTests.eye, plan: plan)
        loop.autodrive = true
        XCTAssertTrue(plan.isRace)
        XCTAssertEqual(loop.core.race?.course, "wharf")
        XCTAssertEqual(loop.core.race?.rivals.count, 1)
        XCTAssertNil(loop.card)
        let inputs = DriveLoop.Inputs()
        var finishedAt: Int?
        for i in 0..<Int(150.0 / CourseTests.display) {
            let out = loop.update(dt: CourseTests.display, inputs: inputs)
            if out.phase == .finished { finishedAt = i; break }
        }
        XCTAssertNotNil(finishedAt, "the wharf sprint is run and the car stops past the line within 150 s")
        let card = try XCTUnwrap(loop.card, "the pause card's result card")
        XCTAssertTrue(card.title.hasSuffix(" OF 2"), card.title)
        let result = try XCTUnwrap(loop.result)
        XCTAssertEqual(result.of, 2)
        print("unattended wharf sprint: \(result.title) in \(result.clock); \(card.text)")
        // (after a second at the finish the same pick starts again by itself, from its grid; the card goes)
        var restarted = false
        for _ in 0..<200 {
            let out = loop.update(dt: CourseTests.display, inputs: inputs)
            if out.restarted { restarted = true; break }
        }
        XCTAssertTrue(restarted)
        XCTAssertEqual(loop.plan, plan)
        XCTAssertNil(loop.card)
        XCTAssertEqual(loop.core.race?.course, "wharf")
        XCTAssertEqual(loop.core.frame.racePhase, .countdown)
    }
}
