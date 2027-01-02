import XCTest
@testable import FogCityDriveKit

/// The riders' requests on the headset (waterfront/fare-requests: a rider who gets in may ask for the scenic way, to be there
/// early, not to spill their drink, quiet for a call, a little air or a drift; met, a tip of its own): the core runs the
/// game's own rules, sights and record under fare-requests/index.js's glue (core/request-session.mjs), the frame carries the
/// card's version, and DriveCore.requestCard() reads the card as card.js shows it. Here: two rides by hand on a fare run's
/// shift (Fixtures/reference-requests.json, export-reference.mjs exportRequestsReference: a rider who wants no spill, a
/// smooth ride and its tip; a rider on a call, and the horn), replayed through the bridge's calls, JavaScriptCore moves the
/// card and the notes when Node did, reads the same each time, and keeps the same record and wallet.
/// visionos/tests/requests.spec-node.mjs holds the core's requests to the game's own attachFareRequests, tick by tick.
final class RequestCardTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Act: Decodable { var tick: Int; var act: String; var kind: String? }
        struct Card: Decodable { var tick: Int; var version: Int; var card: RequestCard? }
        struct Note: Decodable { var tick: Int; var version: Int; var card: HudNote? }
        var kept: [String: String]
        var people: Int
        var ticks: Int
        var script: [Step]
        var acts: [Act]
        var cards: [Card]
        var notes: [Note]
        var stored: [String: String]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-requests.json")))
    }

    func testTheRequestCardAlongTwoRidesByHandIsNodesInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true, kept: ref.kept)
        XCTAssertEqual(try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8)), ref.people)
        _ = try core.startShift(kept: ref.kept)
        let start = try XCTUnwrap(core.requestCard(), "a core with the requests")
        XCTAssertNil(start.card, "no rider aboard yet")
        var tick = 0, cardSeen = Int(core.frame[.requestVersion]), noteSeen = Int(core.frame[.noteVersion]), cardAt = 0, noteAt = 0, actAt = 0
        var stored: [String: String] = [:]
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                while actAt < ref.acts.count, ref.acts[actAt].tick == tick {
                    let act = ref.acts[actAt]
                    switch act.act {
                    case "ask": XCTAssertEqual(core.askRequest(act.kind ?? ""), act.kind, "tick \(tick)")
                    case "fare": XCTAssertTrue(core.requestFare(assisted: false), "tick \(tick)")
                    default: _ = core.horn()
                    }
                    actAt += 1
                }
                let frame = core.step(input)
                for e in core.takeEvents() where e.type == "store" { if let key = e.key, let text = e.text { stored[key] = text } }
                let cardVersion = Int(frame[.requestVersion]), noteVersion = Int(frame[.noteVersion])
                if cardVersion != cardSeen {
                    cardSeen = cardVersion
                    guard cardAt < ref.cards.count else { XCTFail("the card moved at tick \(tick), after Node's last"); return }
                    let want = ref.cards[cardAt], read = core.requestCard()
                    XCTAssertEqual(tick, want.tick, "card reading \(cardAt)")
                    XCTAssertEqual(read?.version, want.version, "tick \(tick)")
                    XCTAssertEqual(read?.card, want.card, "tick \(tick)")
                    cardAt += 1
                }
                if noteVersion != noteSeen {
                    noteSeen = noteVersion
                    guard noteAt < ref.notes.count else { XCTFail("the note moved at tick \(tick), after Node's last"); return }
                    let want = ref.notes[noteAt], read = core.hudNote()
                    XCTAssertEqual(tick, want.tick, "note reading \(noteAt)")
                    XCTAssertEqual(read?.version, want.version, "tick \(tick)")
                    XCTAssertEqual(read?.card, want.card, "tick \(tick)")
                    noteAt += 1
                }
                tick += 1
            }
        }
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertEqual(actAt, ref.acts.count, "every ask, the ride and the horn")
        XCTAssertEqual(cardAt, ref.cards.count, "every reading of the card")
        XCTAssertEqual(noteAt, ref.notes.count, "every reading of the notes")
        // (the record written as the drive leaves sight, as the app does on pause: fare-requests/index.js `leaving`)
        core.flowFlush()
        for e in core.takeEvents() where e.type == "store" { if let key = e.key, let text = e.text { stored[key] = text } }
        XCTAssertEqual(stored["fog-city-requests.v1"], ref.stored["fog-city-requests.v1"], "the requests' record")
        XCTAssertEqual(stored["fog-city-waterfront.wallet.v2"], ref.stored["fog-city-waterfront.wallet.v2"], "the wallet, with the tip")
        // What the rides showed: the first rider's card in gold, the second's in blue, missed at the horn.
        let shown = ref.cards.compactMap(\.card)
        let spill = try XCTUnwrap(shown.first { $0.title == "Don't spill" })
        XCTAssertEqual(spill.accent, RequestCard.Tones.gold)
        XCTAssertEqual(spill.value, "steady")
        let honked = try XCTUnwrap(shown.first { $0.missed })
        XCTAssertEqual(honked.title, "Quiet, please")
        XCTAssertEqual(honked.value, "honked")
        XCTAssertEqual(honked.valueColor, RequestCard.Tones.coral)
        XCTAssertEqual(honked.accent, RequestCard.Tones.blue)
        XCTAssertEqual(honked.fade, 0.7)
        let said = ref.notes.compactMap(\.card).filter { $0.kind == "request" }.map(\.title)
        XCTAssertEqual(said, ["Don't spill", "Met · tip $5", "Quiet, please", "Not this time"])
    }

    func testTheCardsLooksAreCardJs() {
        // (card.js CSS: the kind's tone, mint once met, a missed value coral and the words at 0.7; the pop 1.05 over 0.32 s)
        let open = RequestCard(title: "Scenic way · Ferry Building", value: "420 m ↗", goal: "Pass the Ferry Building", state: "open", tone: "violet", glyph: "◎", pops: 0)
        XCTAssertEqual(open.accent, "#b99bff")
        XCTAssertEqual(open.valueColor, "#b99bff")
        XCTAssertEqual(open.fade, 1)
        XCTAssertEqual(open.spoken, "Scenic way · Ferry Building, 420 m ↗, Pass the Ferry Building")
        var met = open
        met.state = "met"
        met.pops = 1
        XCTAssertTrue(met.met)
        XCTAssertEqual(met.accent, RequestCard.Tones.mint)
        XCTAssertEqual(met.valueColor, RequestCard.Tones.mint)
        XCTAssertEqual(RequestCard.Tones.hex("nothing"), RequestCard.Tones.gold, "an unknown tone is gold, as TONES[tone] ?? TONES.gold")
        XCTAssertEqual(RequestCard.Timing.pop, 0.32)
        XCTAssertEqual(RequestCard.Timing.popScale, 1.05)
    }
}
