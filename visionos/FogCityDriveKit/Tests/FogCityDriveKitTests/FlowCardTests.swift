import XCTest
@testable import FogCityDriveKit

/// The game's free-roam flow (waterfront/flow: near misses, drifts, air and speed chained into a multiplier and
/// banked as tips) on the headset: the core runs the game's own flow modules under index.js's glue
/// (core/flow-session.mjs), the frame carries the card's state and a version, and DriveCore.flowCard() reads the
/// card as view.js shows it. Here: along the drive by hand in the traffic (tools/flow-drives.mjs FLOW_DRIVE: 60 mph,
/// flat out and a drift banked as the guided cab takes over, a crash, then a near miss banked at a stand), replayed through the bridge's calls,
/// JavaScriptCore moves the card when Node did and reads the same card each time (Fixtures/reference-flow.json,
/// export-reference.mjs exportFlowReference). visionos/tests/flow.spec-node.mjs holds the core's flow to the
/// game's own, tick by tick.
final class FlowCardTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Reading: Decodable {
            var tick: Int
            /// The frame's flow (the card's state by number) and flowVersion.
            var flow: Int
            var version: Int
            var card: FlowCard
        }
        var states: [String]
        var ticks: Int
        var script: [Step]
        var cards: [Reading]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-flow.json")))
    }

    func testTheCardAlongTheDriveByHandIsNodesInJavaScriptCore() throws {
        let ref = try reference()
        XCTAssertEqual(ref.states, ["", "live", "bank", "bust", "off"], "FlowCard.State in FLOW_CARD's order")
        XCTAssertEqual(ref.states.map { FlowCard.State(rawValue: $0) }, [.hidden, .live, .bank, .bust, .off])
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        XCTAssertNotNil(core.flowCard(), "a core with the flow")
        var tick = 0, seen = -1, at = 0
        var states: Set<FlowCard.State> = []
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                let frame = core.step(input)
                _ = core.takeEvents()
                let version = Int(frame[.flowVersion])
                if version != seen {
                    seen = version
                    guard at < ref.cards.count else { XCTFail("the card moved at tick \(tick), after Node's last"); return }
                    let want = ref.cards[at]
                    XCTAssertEqual(tick, want.tick, "reading \(at)")
                    XCTAssertEqual(version, want.version, "tick \(tick)")
                    XCTAssertEqual(Int(frame[.flow]), want.flow, "tick \(tick)")
                    XCTAssertEqual(core.flowCard(), want.card, "tick \(tick)")
                    states.insert(want.card.state)
                    at += 1
                }
                tick += 1
            }
        }
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertEqual(at, ref.cards.count, "every reading of the card")
        XCTAssertTrue(states.isSuperset(of: [.hidden, .live, .bank, .bust]), "\(states)")
        XCTAssertTrue(ref.cards.contains { $0.card.move == "Drift" })
    }

    func testACardReadsAsTheGamesCardShowsIt() throws {
        let text = """
        {"version":12,"shown":true,"state":"bank","multiplier":"×4","points":"5,700","move":"Clean landing","gain":"+300","bar":0.825,\
        "held":false,"first":false,"title":"Best chain: $57","sub":"9 moves · ×4","x1":false,"pops":3,"moves":9}
        """
        let card = try JSONDecoder().decode(FlowCard.self, from: Data(text.utf8))
        XCTAssertEqual(card.state, .bank)
        XCTAssertEqual(card.title, "Best chain: $57")
        XCTAssertEqual(card.titleColor, FlowCard.Colors.mint)
        XCTAssertEqual(card.bar, 0.825)
        var lost = card
        lost.state = .bust
        XCTAssertEqual(lost.titleColor, FlowCard.Colors.coral)
        lost.state = .off
        XCTAssertEqual(lost.titleColor, FlowCard.Colors.coral)
        XCTAssertEqual(FlowCard.Colors.ground, "#0f1a1d")
        XCTAssertEqual(FlowCard.Colors.groundOpacity, 0.88)
    }

    func testTheGuidedCabsTourShowsNoCard() throws {
        // (the flow is in every core the app makes, with or without the street's traffic; the guided cab's tour is not free roam)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        let frame = core.step(.assist(cruise: 0, gas: 1, brake: 0, lane: 0))
        XCTAssertEqual(Int(frame[.flow]), 0, "no chain in the guided cab's tour")
        XCTAssertEqual(core.flowCard()?.state, .hidden)
    }
}
