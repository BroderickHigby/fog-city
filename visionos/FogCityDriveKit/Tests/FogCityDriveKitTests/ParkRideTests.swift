import XCTest
import simd
@testable import FogCityDriveKit

/// The opening run's finish in the app's loop, as the web game's sticky/index.js has it since
/// 2026-12-24: the core leaves the race at its line, and once the place has had the screen the
/// note shows; by default no ride, and the drive goes on (the getaway the game starts there is not
/// carried). With the loop fare asked for (the game's ?loopFare=1) the note books the ride to Fort
/// Point (main.js startParkRide), and the loop takes the drive on as that ride's: no rivals, the
/// arrow to the Marina Blvd pickup once the note has gone, and no end card while the ride is on.
/// (visionos/tests/park-ride.spec-node.mjs drives the whole ride to Fort Point in Node.)
final class ParkRideTests: XCTestCase {
    static let eye = SIMD3<Double>(-0.37, 1.155, 0.855)
    static let display = 1.0 / 90

    func testAPaidLineLeavesTheRaceAndTheDriveGoesOn() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: .race(rivals: 3, seed: 7))
        loop.autodrive = true
        var inputs = DriveLoop.Inputs()
        inputs.assist.moving = true
        var leftAt: Double?, note: FinishNote?, noteAt: Double?, after = 0
        // (finish/index.js: the place has the screen from the line until the note, and nothing else is said meanwhile)
        var shownFrom: Double?, placeShown: FinishShow?
        for _ in 0..<Int(240.0 / Self.display) {
            let out = loop.update(dt: Self.display, inputs: inputs)
            XCTAssertNotEqual(out.phase, .finished, "the drive goes on after the line")
            if let show = out.hud?.finishShow {
                if shownFrom == nil { shownFrom = loop.time; placeShown = show }
                XCTAssertNil(out.hud?.finishNote, "the note waits while the place stands")
                XCTAssertNil(out.hud?.race?.banner, "and the race's own line")
            }
            if leftAt == nil, out.events.contains(where: { $0.type == "leave" }) { leftAt = loop.time }
            XCTAssertFalse(out.events.contains(where: { $0.type == "fare" && $0.phase == "booked" }), "no ride is booked")
            guard leftAt != nil else { continue }
            XCTAssertNil(loop.core.race, "the race is left at its line")
            XCTAssertNil(loop.core.shift, "no ride: no shift")
            XCTAssertTrue(out.rivals.isEmpty, "the race's cars go with it")
            if note == nil, let n = out.hud?.finishNote { note = n; noteAt = loop.time }
            if noteAt != nil { after += 1 }
            if after > Int(20.0 / Self.display) { break }
        }
        let left = try XCTUnwrap(leftAt, "the race was left at its line")
        let shown = try XCTUnwrap(note, "the note came")
        let result = try XCTUnwrap(loop.result, "the race's result is kept")
        // (the place has the screen for finish/'s SHOW_S, 3.2 s, before the note)
        XCTAssertEqual(try XCTUnwrap(noteAt) - left, 3.2, accuracy: 0.05)
        let came = try XCTUnwrap(shownFrom, "the place had the screen")
        let place = try XCTUnwrap(placeShown)
        XCTAssertEqual(came, left, accuracy: 0.001, "from the line")
        XCTAssertEqual(place.number, String(result.place))
        XCTAssertEqual(place.pay, "+$1,000")
        XCTAssertEqual(shown, FinishNote(course: "", title: "You earned $1,000", line: "\(result.title) · \(result.clock)", instruction: ""))
        XCTAssertGreaterThan(after, Int(20.0 / Self.display), "the drive went on for 20 s after the note")
        XCTAssertEqual(loop.phase, .driving)
    }

    func testTheLoopFareBooksTheRideToFortPointAndTheDriveGoesOn() throws {
        // (the ride is dispatched over the street graph the traffic's world brings)
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true, loopFare: true)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: .race(rivals: 3, seed: 7))
        loop.autodrive = true
        var inputs = DriveLoop.Inputs()
        inputs.assist.moving = true
        var park: DriveEvent?, booked: DriveEvent?, note: FinishNote?, noteAt: Double?
        var hiddenUnderNote = true, arrow: FareText.GoalArrow?, arrowAt: Double?
        var told: [String] = [], lastTypes: [String] = []
        for _ in 0..<Int(220.0 / Self.display) {
            // (the note says "Brake · Marina Blvd pickup": the cab comes to the stop near the course's end, and since
            // Dec 24 a pickup driven past ends by itself, pickup-left.mjs (within 45 m, then on above 9 m/s for 1.6 s).
            // So the player brakes once the ride is booked, and lets go as the cab stands)
            if park != nil { inputs.touch.brake = loop.core.frame.speed > 0.3 }
            let out = loop.update(dt: Self.display, inputs: inputs)
            // (what led up to an end card or a new race, said once, for the log)
            let types = out.events.map(\.type).filter { ["finish", "leave", "park", "fare", "race-end", "count-restart"].contains($0) }
            if !types.isEmpty { lastTypes = Array((lastTypes + types).suffix(12)) }
            if (out.phase == .finished || out.restarted), told.count < 2 {
                let f = loop.core.frame
                told.append("t \(String(format: "%.2f", loop.time)) s: phase \(out.phase), restarted \(out.restarted), race \(loop.core.race != nil), shift \(loop.core.shift != nil), finished \(f.finished), speed \(String(format: "%.2f", f.speed)), race phase \(f.racePhase), routeS \(String(format: "%.1f", f.routeS)), park \(park != nil), events before \(lastTypes)")
                print("park ride: \(told.last ?? "")")
            }
            XCTAssertNotEqual(out.phase, .finished, "no end card while the ride is on")
            XCTAssertFalse(out.restarted, "the drive is not begun again")
            // (the arrow is for the player's own hands on the wheel: the guided cab, the assisted drive among
            // the street's traffic, has none, fare-session.mjs goalArrow `tour`; so the player takes the wheel,
            // the touch controls with nothing held, once the ride is booked)
            for e in out.events where e.type == "park" { park = e; inputs.mode = .gazePinch }
            for e in out.events where e.type == "fare" && e.phase == "booked" { booked = e }
            guard park != nil, let hud = out.hud else { continue }
            XCTAssertNil(loop.core.race, "the race is over at its paid line")
            XCTAssertNotNil(loop.core.shift, "the drive is the ride's")
            XCTAssertTrue(out.rivals.isEmpty, "the race's cars go with it")
            if let n = hud.finishNote {
                if note == nil { note = n; noteAt = loop.time }
                if hud.fare?.goal != nil { hiddenUnderNote = false }
            } else if note != nil, let a = hud.fare?.goal {
                arrow = a; arrowAt = loop.time
                break
            }
        }
        let event = try XCTUnwrap(park, "the ride to Fort Point was booked with the note")
        XCTAssertEqual(event.booked, true)
        XCTAssertEqual(booked?.park, true, "the fare booked is the park ride")
        XCTAssertEqual(booked?.pickup?.label, "Marina Boulevard")
        let result = try XCTUnwrap(loop.result, "the race's result is kept for the end card")
        XCTAssertEqual(note, FinishNote(course: "", title: "You earned $1,000",
                                        line: "\(result.title) · \(result.clock)", instruction: "Brake · Marina Blvd pickup"))
        XCTAssertTrue(hiddenUnderNote, "no arrow under the note (sticky/index.js hud)")
        let shown = try XCTUnwrap(arrow, "the arrow to the stop comes in once the note has gone")
        XCTAssertTrue(shown.words.hasPrefix("Marina Blvd pickup · ") || shown.words.hasPrefix("Fort Point · "), shown.words)
        // (the note goes after its 7 s, or sooner once the rider is aboard)
        let lasted = try XCTUnwrap(arrowAt) - XCTUnwrap(noteAt)
        XCTAssertLessThanOrEqual(lasted, 7.2)
        XCTAssertEqual(loop.phase, .driving)
        print("park ride: \(note?.line ?? "?"), the note for \(String(format: "%.1f", lasted)) s, then \(shown.words)")
    }

    /// The list after the opening race with no loop fare: its calm ride row, "Passenger at Crissy Field" after the getaway, books
    /// the game's rider on Mason St at Crissy Field (marina-fare.mjs makeMarinaFare at 'crissy', sticky/index.js offerAfterOpening,
    /// issue 911). The finish's note goes with the pick, and the loop takes the drive on as that ride's: the card says who waits,
    /// how far, where to and the stop control in the headset's own words (pickup-card.mjs pickupCard, fare-session.mjs calmCard);
    /// the arrow points with no words beside it and the trip meter waits for the rider (`body.calm-ride`, `body.calm-pickup`).
    /// (Node through the same bridge, visionos/.scratch/calm-probe.mjs: rows getaway, crissy, next, again and the two challenges; the
    /// ride booked in the tick of the pick, 1.8 km off; "LT to stop in the green circle" with the controller; paid at Fort Point.)
    func testTheListsCalmRideBooksTheRiderAtCrissyFieldAndItsCardSaysHowToStop() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: Self.eye, plan: .race(rivals: 3, seed: 1))
        loop.autodrive = true
        var inputs = DriveLoop.Inputs()
        inputs.assist.moving = true
        let dt = 1.0 / 60
        var line = false, n = 0
        while !line, n < 60 * 60 * 6 {
            let step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            if step.events.contains(where: { $0.type == "finish" }) { line = true }
            n += 1
        }
        XCTAssertTrue(line, "the opening run reached its line")
        // (the player's own controls after the line, none held: the list is a driver's, not Ride Along's)
        loop.autodrive = false
        inputs.mode = .gazePinch
        inputs.assist.moving = false
        var rows: [String] = [], picked = false, parkOff = false, booked: DriveEvent?
        var fare: FareHUD?, noteAfter: FinishNote?
        for _ in 0..<(60 * 30) where fare == nil {
            let ask: [DriveCommand] = !rows.isEmpty && !picked ? [.raceEndPick("crissy")] : []
            if !ask.isEmpty { picked = true }
            let step = loop.advance(dt: dt, inputs: inputs, commands: ask, pace: .tick(away: false))
            for e in step.events {
                if e.type == "park-off" { parkOff = true }
                if e.type == "fare", e.phase == "booked" { booked = e }
            }
            if rows.isEmpty, let list = step.hud?.raceEnd { rows = list.rows.map(\.id) }
            if booked != nil, let hud = step.hud, hud.fare?.card != nil { fare = hud.fare; noteAfter = hud.finishNote }
        }
        XCTAssertEqual(Array(rows.prefix(2)), ["getaway", "crissy"], "the calm ride's row after the getaway's (\(rows))")
        XCTAssertTrue(parkOff, "the pick takes the finish's note away")
        XCTAssertNil(noteAfter)
        let ride = try XCTUnwrap(booked, "the row booked a ride")
        XCTAssertEqual(ride.park, true, "the park ride's fare")
        XCTAssertEqual(ride.pickup?.label, "Crissy Field")
        XCTAssertNotNil(loop.core.shift, "the drive is the ride's")
        let shown = try XCTUnwrap(fare)
        let card = try XCTUnwrap(shown.card)
        XCTAssertEqual(card.kicker, "Your passenger")
        XCTAssertEqual(card.title, "Passenger at Crissy Field")
        XCTAssertTrue(card.line.hasSuffix(" km · to Fort Point · the Presidio"), card.line)
        XCTAssertEqual(card.how, "Pinch Brake to stop in the green circle", "the headset's look and pinch: its Brake stops the cab")
        XCTAssertTrue(card.pickup)
        XCTAssertNil(shown.shownMeter, "no trip meter on the way to the rider")
        XCTAssertTrue(shown.goal?.words.hasPrefix("Passenger at Crissy Field · ") == true, shown.goal?.words ?? "no arrow")
        XCTAssertEqual(loop.phase, .driving)
        print("calm ride: \(card.title) · \(card.line) · \(card.how)")
    }

    func testTheCalmRidesCardDecodesAsTheCoreWritesIt() throws {
        let json = #"{"shift":{"total":"$0.00","label":"Shift total","rides":"0 rides","debt":false},"card":{"kicker":"Taking them to","title":"Fort Point · the Presidio","line":"90 m","how":"LT to stop in the gold circle","pickup":false}}"#
        let text = try JSONDecoder().decode(FareText.self, from: Data(json.utf8))
        XCTAssertEqual(text.card, FareText.PickupCard(kicker: "Taking them to", title: "Fort Point · the Presidio", line: "90 m", how: "LT to stop in the gold circle", pickup: false))
        var hud = FareHUD(text)
        hud.meter = FareText.Meter(label: "Fare remaining", price: "$42.22", time: "1:30", loss: nil, urgent: false)
        XCTAssertEqual(hud.shownMeter?.price, "$42.22", "the meter shows on the way to the drop")
        hud.card?.pickup = true
        XCTAssertNil(hud.shownMeter)
        XCTAssertNil(try JSONDecoder().decode(FareText.self, from: Data(#"{"shift":{"total":"$0.00","label":"Shift total","rides":"0 rides","debt":false},"card":null}"#.utf8)).card)
    }
}
