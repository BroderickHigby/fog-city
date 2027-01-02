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
/// The same rides carry the big tipper (waterfront/big-tipper, core/bigtip-session.mjs: the first rider tips big, as the game's
/// `?bigtip=1` makes it, DriveCore(forceBigTip:)) and the HUD's left column (loops/hud.js and front.mjs, core/loops-hud.mjs:
/// which one of the note, the request card and the tip card shows): JavaScriptCore moves the tip card and the column when Node
/// did, and reads the same; visionos/tests/bigtip.spec-node.mjs holds both to the game's own modules. And the gigs
/// (waterfront/gigs, core/gigs-session.mjs: the core's own first deal, "Finish 2 fares" counted at each drop-off and paid at the
/// second): JavaScriptCore moves their line when Node did, reads the same, and keeps the same record; visionos/tests/
/// gigs.spec-node.mjs holds them to the game's own attachGigs.
final class RequestCardTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Act: Decodable { var tick: Int; var act: String; var kind: String? }
        struct Card: Decodable { var tick: Int; var version: Int; var card: RequestCard? }
        struct Note: Decodable { var tick: Int; var version: Int; var card: HudNote? }
        struct Tip: Decodable { var tick: Int; var version: Int; var card: BigTipCard? }
        struct Front: Decodable { var tick: Int; var front: Int }
        struct Gig: Decodable { var tick: Int; var version: Int; var line: GigsLine? }
        var kept: [String: String]
        var bigtipForce: Bool
        var people: Int
        var ticks: Int
        var script: [Step]
        var acts: [Act]
        var cards: [Card]
        var notes: [Note]
        var tips: [Tip]
        var fronts: [Front]
        var gigs: [Gig]
        var stored: [String: String]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-requests.json")))
    }

    func testTheRequestCardAlongTwoRidesByHandIsNodesInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true, kept: ref.kept, forceBigTip: ref.bigtipForce)
        XCTAssertEqual(try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8)), ref.people)
        _ = try core.startShift(kept: ref.kept)
        let start = try XCTUnwrap(core.requestCard(), "a core with the requests")
        XCTAssertNil(start.card, "no rider aboard yet")
        XCTAssertNil(try XCTUnwrap(core.bigTipCard(), "a core with the big tipper").card)
        var tick = 0, cardSeen = Int(core.frame[.requestVersion]), noteSeen = Int(core.frame[.noteVersion]), cardAt = 0, noteAt = 0, actAt = 0
        var tipSeen = Int(core.frame[.bigtipVersion]), frontSeen = Int(core.frame[.loopsFront]), tipAt = 0, frontAt = 0
        XCTAssertNotNil(core.gigsLine(), "a core with the gigs")
        var gigSeen = Int(core.frame[.gigsVersion]), gigAt = 0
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
                let tipVersion = Int(frame[.bigtipVersion]), front = Int(frame[.loopsFront])
                if tipVersion != tipSeen {
                    tipSeen = tipVersion
                    guard tipAt < ref.tips.count else { XCTFail("the tip card moved at tick \(tick), after Node's last"); return }
                    let want = ref.tips[tipAt], read = core.bigTipCard()
                    XCTAssertEqual(tick, want.tick, "tip card reading \(tipAt)")
                    XCTAssertEqual(read?.version, want.version, "tick \(tick)")
                    XCTAssertEqual(read?.card, want.card, "tick \(tick)")
                    tipAt += 1
                }
                let gigVersion = Int(frame[.gigsVersion])
                if gigVersion != gigSeen {
                    gigSeen = gigVersion
                    guard gigAt < ref.gigs.count else { XCTFail("the gigs' line moved at tick \(tick), after Node's last"); return }
                    let want = ref.gigs[gigAt], read = core.gigsLine()
                    XCTAssertEqual(tick, want.tick, "gigs' line reading \(gigAt)")
                    XCTAssertEqual(read?.version, want.version, "tick \(tick)")
                    XCTAssertEqual(read?.line, want.line, "tick \(tick)")
                    gigAt += 1
                }
                if front != frontSeen {
                    frontSeen = front
                    guard frontAt < ref.fronts.count else { XCTFail("the column changed at tick \(tick), after Node's last"); return }
                    XCTAssertEqual(tick, ref.fronts[frontAt].tick, "column reading \(frontAt)")
                    XCTAssertEqual(front, ref.fronts[frontAt].front, "tick \(tick)")
                    frontAt += 1
                }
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
        XCTAssertEqual(tipAt, ref.tips.count, "every reading of the tip card")
        XCTAssertEqual(frontAt, ref.fronts.count, "every change of the column")
        XCTAssertEqual(gigAt, ref.gigs.count, "every reading of the gigs' line")
        // (the record written as the drive leaves sight, as the app does on pause: fare-requests/index.js `leaving`)
        core.flowFlush()
        for e in core.takeEvents() where e.type == "store" { if let key = e.key, let text = e.text { stored[key] = text } }
        XCTAssertEqual(stored["fog-city-requests.v1"], ref.stored["fog-city-requests.v1"], "the requests' record")
        XCTAssertEqual(stored["fog-city-waterfront.wallet.v2"], ref.stored["fog-city-waterfront.wallet.v2"], "the wallet, with the tip")
        XCTAssertEqual(stored["fog-city-bigtip.v1"], ref.stored["fog-city-bigtip.v1"], "the big tipper's record")
        XCTAssertEqual(stored["fog-city-gigs.v1"], ref.stored["fog-city-gigs.v1"], "the gigs' record")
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
        // The first rider tipped big: "Big tipper!" in gold at the drop-off, then the amount in mint, then gone; no note over it.
        let steps = ref.tips.map { $0.card?.step }
        XCTAssertEqual(steps, ["first", "then", nil])
        let first = try XCTUnwrap(ref.tips[0].card), then = try XCTUnwrap(ref.tips[1].card)
        XCTAssertEqual(first.title, "Big tipper!")
        XCTAssertEqual(first.accent, RequestCard.Tones.gold)
        XCTAssertTrue(then.paid)
        XCTAssertTrue(then.title.hasPrefix("+$") && then.title.hasSuffix(" tip"), then.title)
        XCTAssertEqual(then.accent, RequestCard.Tones.mint)
        XCTAssertEqual(then.pops, 2, "each step came in")
        let up = ref.tips[0].tick, gone = ref.tips[2].tick
        XCTAssertTrue(ref.fronts.contains { $0.tick == up && $0.front == LoopsFront.bigTip.rawValue }, "the tip card in front")
        XCTAssertFalse(ref.notes.contains { $0.tick > up && $0.tick <= gone && $0.card != nil }, "the notes waited for it")
        let wallet = try XCTUnwrap(stored["fog-city-waterfront.wallet.v2"])
        XCTAssertTrue(wallet.contains("\"bigtip:"), "the big tip's own line in the wallet")
        // The gigs: "Finish 2 fares" counted at the first drop-off in the medium gig's gold, then "Gig done" with "+$120" in mint,
        // and its pay in the wallet.
        let lines = ref.gigs.compactMap(\.line)
        let half = try XCTUnwrap(lines.first { $0.title == "Finish 2 fares" && $0.count == "1/2" })
        XCTAssertEqual(half.size, "M")
        XCTAssertEqual(half.tone, RequestCard.Tones.gold)
        XCTAssertFalse(half.single)
        XCTAssertEqual(half.scale, 0.5)
        let done = try XCTUnwrap(lines.first { $0.title == "Finish 2 fares" && $0.done })
        XCTAssertEqual(done.word, "Gig done")
        XCTAssertEqual(done.count, "+$120")
        XCTAssertEqual(done.tone, RequestCard.Tones.mint)
        XCTAssertEqual(done.scale, 1)
        XCTAssertGreaterThan(done.pops, done.came.pops, "the paid line came up with its count popping")
        XCTAssertTrue(wallet.contains("\"gig:"), "the gig's pay in the wallet")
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

    func testTheTipCardsLooksAreCardJs() {
        // (card.js: gold with the rider's line, mint for the amount; each step in from 0.92 over 0.26 s; read as title, then line)
        let first = BigTipCard(step: "first", title: "Big tipper!", line: "Your rider is digging deep…", paid: false, pops: 1)
        XCTAssertEqual(first.accent, "#f7c774")
        XCTAssertEqual(first.spoken, "Big tipper!, Your rider is digging deep…")
        let then = BigTipCard(step: "then", title: "+$35 tip", line: "A big tipper: $35 on top of the fare", paid: true, pops: 2)
        XCTAssertEqual(then.accent, "#96f3d1")
        XCTAssertEqual(BigTipCard.Timing.enter, 0.26)
        XCTAssertEqual(BigTipCard.Timing.enterScale, 0.92)
        XCTAssertEqual(BigTipCard.Colors.groundOpacity, 0.84)
        XCTAssertEqual(LoopsFront(frame: 3), .bigTip)
        XCTAssertEqual(LoopsFront(frame: 9), .none, "an unknown one is none")
    }

    func testTheGigsLinesLooksAreTrackerJs() {
        // (tracker.js: the size's tone, mint once done; the glow 0.55 to nothing in 0.9 s, the count's pop from 1.3 in 0.38 s, the
        // title's rise of 7 px in 0.32 s, the bar's slide 0.35 s; the button's ground rgba(15,26,29,.8))
        let line = GigsLine(size: "L", name: "Large", word: "New gig", title: "Win a medal in a challenge", count: "", done: false, single: true,
                            scale: 0, tone: "#b99bff", glows: 1, pops: 0, rises: 1, up: 1, came: .init(glows: 0, pops: 0, rises: 0))
        XCTAssertEqual(GigsLine.label, "GIG")
        XCTAssertEqual(line.spoken, "New gig, Large: Win a medal in a challenge", "a gig of one step has no count to read")
        XCTAssertEqual(GigsLine.Timing.glow, 0.9)
        XCTAssertEqual(GigsLine.Timing.glowFrom, 0.55)
        XCTAssertEqual(GigsLine.Timing.pop, 0.38)
        XCTAssertEqual(GigsLine.Timing.popScale, 1.3)
        XCTAssertEqual(GigsLine.Timing.rise, 0.32)
        XCTAssertEqual(GigsLine.Timing.riseFrom, 7)
        XCTAssertEqual(GigsLine.Timing.bar, 0.35)
        XCTAssertEqual(GigsLine.Colors.groundOpacity, 0.8)
        XCTAssertEqual(LoopsFront(frame: 4), .gigs)
    }
}
