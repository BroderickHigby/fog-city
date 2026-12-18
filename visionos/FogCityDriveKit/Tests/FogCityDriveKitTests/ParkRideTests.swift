import XCTest
import simd
@testable import FogCityDriveKit

/// The Golden Gate Park fare after a paid opening run, in the app's loop: the core ends the race at
/// its line and books the game's ride (sticky/index.js showFinish, main.js startParkRide), and the
/// loop takes the drive on as that ride's: the game's note at the top, no rivals, the arrow to the
/// Marina Blvd pickup once the note has gone, and no end card while the ride is on.
/// (visionos/tests/park-ride.spec-node.mjs drives the whole ride to the park in Node.)
final class ParkRideTests: XCTestCase {
    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    func testAPaidLineBooksTheParkRideAndTheDriveGoesOn() throws {
        // (the ride is dispatched over the street graph the traffic's world brings)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: .race(rivals: 3, seed: 7))
        loop.autodrive = true
        var inputs = DriveLoop.Inputs()
        inputs.assist.moving = true
        var park: DriveEvent?, booked: DriveEvent?, note: FinishNote?, noteAt: Double?
        var hiddenUnderNote = true, arrow: FareText.ParkArrow?, arrowAt: Double?
        for _ in 0..<Int(220.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            XCTAssertNotEqual(out.phase, .finished, "no end card while the ride is on")
            for e in out.events where e.type == "park" { park = e }
            for e in out.events where e.type == "fare" && e.phase == "booked" { booked = e }
            guard park != nil, let hud = out.hud else { continue }
            XCTAssertNil(loop.core.race, "the race is over at its paid line")
            XCTAssertNotNil(loop.core.shift, "the drive is the ride's")
            XCTAssertTrue(out.rivals.isEmpty, "the race's cars go with it")
            if let n = hud.finishNote {
                if note == nil { note = n; noteAt = loop.time }
                if hud.fare?.park != nil { hiddenUnderNote = false }
            } else if note != nil, let a = hud.fare?.park {
                arrow = a; arrowAt = loop.time
                break
            }
        }
        let event = try XCTUnwrap(park, "the park ride was booked at the paid line")
        XCTAssertEqual(event.booked, true)
        XCTAssertEqual(booked?.park, true, "the fare booked is the park ride")
        XCTAssertEqual(booked?.pickup?.label, "Marina Boulevard")
        let result = try XCTUnwrap(loop.result, "the race's result is kept for the end card")
        XCTAssertEqual(note, FinishNote(course: "Ferry Building to Marina Boulevard", title: "You earned $1,000",
                                        line: "\(result.title) · \(result.clock)", instruction: "Brake · Marina Blvd pickup"))
        XCTAssertTrue(hiddenUnderNote, "no arrow under the note (sticky/index.js hud)")
        let shown = try XCTUnwrap(arrow, "the arrow to the stop comes in once the note has gone")
        XCTAssertTrue(shown.words.hasPrefix("Marina Blvd pickup · ") || shown.words.hasPrefix("Golden Gate Park · "), shown.words)
        // (the note goes after its 7 s, or sooner once the rider is aboard)
        let lasted = try XCTUnwrap(arrowAt) - XCTUnwrap(noteAt)
        XCTAssertLessThanOrEqual(lasted, 7.2)
        XCTAssertEqual(loop.phase, .driving)
        print("park ride: \(note?.line ?? "?"), the note for \(String(format: "%.1f", lasted)) s, then \(shown.words)")
    }
}
