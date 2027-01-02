import XCTest
@testable import FogCityDriveKit

/// The game's career (waterfront/career: XP for what a driver does, thirty ranks, a new rank's cash and its note, the rank
/// chip) and its HUD notes (waterfront/hud-notes) on the headset: the core runs the game's own modules under career/index.js's
/// and hud-notes/index.js's glue (core/career-session.mjs, core/loop-notes.mjs), the frame carries the rank and the chip's and
/// the notes' versions, and DriveCore.careerChip() and hudNote() read them as chip.js and the notes' card show them. Here:
/// along the drive by hand in the traffic (tools/flow-drives.mjs FLOW_DRIVE: three chains banked, the last at a stand, which
/// brings rank 2 and its note "Rank 2 · +$100"), replayed through the bridge's calls, JavaScriptCore moves the chip and the
/// note when Node did and reads the same each time (Fixtures/reference-flow.json `chips` and `notes`, export-reference.mjs
/// exportFlowReference); and a device's record is read at the start. visionos/tests/career.spec-node.mjs holds the core's
/// career to the game's own attachCareer, tick by tick.
final class CareerTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Chip: Decodable { var tick: Int; var rank: Int; var version: Int; var chip: CareerChip }
        struct Note: Decodable { var tick: Int; var version: Int; var card: HudNote? }
        var ticks: Int
        var script: [Step]
        var chips: [Chip]
        var notes: [Note]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-flow.json")))
    }

    func testTheChipAndTheNotesAlongTheDriveByHandAreNodesInJavaScriptCore() throws {
        let ref = try reference()
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        XCTAssertNotNil(core.careerChip(), "a core with the career")
        XCTAssertNil(core.hudNote()?.card, "no note at the start")
        var tick = 0, chipSeen = -1, noteSeen = -1, chipAt = 0, noteAt = 0
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                let frame = core.step(input)
                _ = core.takeEvents()
                let chipVersion = Int(frame[.careerVersion]), noteVersion = Int(frame[.noteVersion])
                if chipVersion != chipSeen {
                    chipSeen = chipVersion
                    guard chipAt < ref.chips.count else { XCTFail("the chip moved at tick \(tick), after Node's last"); return }
                    let want = ref.chips[chipAt]
                    XCTAssertEqual(tick, want.tick, "chip reading \(chipAt)")
                    XCTAssertEqual(Int(frame[.rank]), want.rank, "tick \(tick)")
                    XCTAssertEqual(chipVersion, want.version, "tick \(tick)")
                    XCTAssertEqual(core.careerChip(), want.chip, "tick \(tick)")
                    chipAt += 1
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
        XCTAssertEqual(chipAt, ref.chips.count, "every reading of the chip")
        XCTAssertEqual(noteAt, ref.notes.count, "every reading of the notes")
        let up = try XCTUnwrap(ref.chips.first { $0.rank == 2 }, "the drive reaches rank 2")
        XCTAssertEqual(up.chip.celebrations, 1)
        XCTAssertEqual(up.chip.title, "Meter Runner")
        XCTAssertTrue(ref.chips.contains { !$0.chip.gainText.isEmpty }, "a gain shows beside the chip")
        let note = try XCTUnwrap(ref.notes.compactMap(\.card).first { $0.kind == "rank" }, "the new rank's note")
        XCTAssertEqual(note.glyph, "2")
        XCTAssertEqual(note.tone, CareerChip.Colors.gold)
        XCTAssertEqual(note.label, "")
        // (rewards.mjs rankText keeps each part on one line with no-break spaces; VoiceOver hears its parts as a pause)
        XCTAssertEqual(note.title, "Rank\u{a0}2 · +$100")
        XCTAssertEqual(DriveLoop.speech(note.spoken), "Rank\u{a0}2, +$100")
    }

    func testTheDevicesCareerIsReadAtTheStart() throws {
        // (a record in the game's format under its key, career/record.mjs: 1,200 XP with rank 5's cash paid and the back pay given)
        let record = #"{"v":1,"xp":1200,"paid":5,"backPay":{"xp":0,"at":0},"by":{"fare":1200},"counts":{"fares":14},"log":[]}"#
        let kept = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, kept: ["fog-city-career.v1": record])
        let chip = try XCTUnwrap(kept.careerChip())
        XCTAssertEqual(chip.rank, 5, "the device's rank")
        XCTAssertEqual(Int(kept.frame[.rank]), 5)
        XCTAssertEqual(chip.celebrations, 0, "no new rank: its cash was paid before")
        XCTAssertTrue(chip.aria.hasPrefix("Career: rank 5, "), chip.aria)
        XCTAssertNil(kept.hudNote()?.card, "and nothing to say")
        let fresh = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice)
        XCTAssertEqual(fresh.careerChip()?.rank, 1, "no record: the first rank")
    }

    func testTheChipsLooksAreTheGamesKeyframes() {
        // (chip.js gain: in over the first tenth of 1.9 s from 5 px lower, held, out over the last fifth, the run eased out)
        XCTAssertEqual(CareerChip.gainLook(elapsed: -0.1, still: false).opacity, 0)
        XCTAssertEqual(CareerChip.gainLook(elapsed: 0, still: false).drop, 5)
        XCTAssertEqual(CareerChip.gainLook(elapsed: 0, still: true).drop, 0, "no rise with Reduce Motion")
        XCTAssertEqual(CareerChip.gainLook(elapsed: 0.9, still: false).opacity, 1)
        XCTAssertEqual(CareerChip.gainLook(elapsed: 1.9, still: false).opacity, 0)
        let late = CareerChip.gainLook(elapsed: 1.85, still: false).opacity
        XCTAssertTrue(late > 0 && late < 0.2, "\(late)")
        // (the glow: up by 0.12 of its run, 0.85 at 0.55, gone at 2.4 s; with Reduce Motion too)
        XCTAssertEqual(CareerChip.glowLook(elapsed: 0), 0)
        XCTAssertGreaterThan(CareerChip.glowLook(elapsed: 0.3), 0.9)
        XCTAssertEqual(CareerChip.glowLook(elapsed: 2.4), 0)
        // (the star: twice its size and 144° round at 0.35 of the swing curve, 288° at 1.1 s; not with Reduce Motion)
        XCTAssertEqual(CareerChip.starLook(elapsed: 0.5, still: true).scale, 1)
        let turn = CareerChip.starLook(elapsed: 0.2, still: false)
        XCTAssertGreaterThan(turn.scale, 1.5)
        XCTAssertGreaterThan(turn.degrees, 100)
        XCTAssertEqual(CareerChip.starLook(elapsed: 1.1, still: false).degrees, 0, "done: at rest")
        XCTAssertEqual(CareerChip.numberLook(elapsed: 0, still: false).drop, 6)
        XCTAssertEqual(CareerChip.numberLook(elapsed: 0.42, still: false).opacity, 1)
        XCTAssertEqual(CareerChip.keyframes(0.5, [(0, 0), (1, 10)]), 5)
        XCTAssertEqual(CareerChip.swing, CubicBezier(0.2, 0.8, 0.2, 1))
    }
}
