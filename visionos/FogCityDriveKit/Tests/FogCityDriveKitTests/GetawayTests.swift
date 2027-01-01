import XCTest
import simd
@testable import FogCityDriveKit

/// The getaway after the opening race, as the web game runs it (sticky/index.js offerAfterOpening, race-end/, missions/run.mjs over
/// getaway/mission.js, the chase's black cars, sticky's run card), from the core's events, views and packed street things; and what the
/// kit makes of them: the list's and the card's controller, the words in the middle, the things between ticks.
/// visionos/tests/getaway.spec-node.mjs holds the core to the game's modules in Node.
final class GetawayTests: XCTestCase {
    func decode(_ text: String) throws -> DriveEvent {
        try JSONDecoder().decode(DriveEvent.self, from: Data(text.utf8))
    }

    /// The opening run raced to its line by the game's test driver, then nobody at the wheel: the list after the race (the getaway lit,
    /// counting down; a press of the D-pad, down then up, starts its count again), the getaway by itself, the stranger who runs up, the
    /// card that holds the floored cab, four black hunters with three boxes of light bar each, $100 grabbed each 3 s while it stands,
    /// "Caught!", the card with Try again, which starts it again from right here.
    /// (Node through the same bridge, visionos/.scratch/kit/getaway.mjs: the line on tick 6479, the list 191 ticks on, rows getaway,
    /// crissy (the calm ride, since Jan 1), next, again and the two challenges close by; the card at 850, "Drive!" at 1055, grabs at 1259, 1440, 1621, 1802, 1983, Caught at 1983, the run card at 2079;
    /// the card held 205 ticks; 4 hunters; Try again: the card on the next tick.)
    func testAfterTheRaceTheListStartsTheGetawayAndAStandingCabIsCaught() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        _ = try core.startRace(rivals: 3, seed: 1)
        var finish: DriveEvent?, tick = 0
        while finish == nil, tick < 60 * 60 * 6 {
            core.step(.driver(boost: true))
            tick += 1
            finish = core.takeEvents().first { $0.type == "finish" }
        }
        XCTAssertEqual(finish?.how, "line")
        var list = -1, press = -1, card = -1, go = -1, over = -1, held = 0, most = 0, people = 0, door = 0.0
        var grabs: [Int] = [], lines: [String] = [], cues = 0, bars = 0, odd = 0
        var rows: [String] = [], lit: String?, left: Double?, pressed: [String?] = [], leftAfter: Double?
        var runCard: RunCard?, runCardAt = -1, caught: DriveEvent?
        for n in 0..<(60 * 120) where runCard == nil {
            let before = core.getawayView()
            if n == press {
                XCTAssertTrue(core.raceEndPad(down: true), "the list takes the press")
                let a = core.raceEndList()
                XCTAssertTrue(core.raceEndPad(up: true))
                let b = core.raceEndList()
                pressed = [a?.lit, b?.lit]
                leftAfter = b?.left
            }
            let f = core.step(.raw(throttle: before?.carding == true ? 1 : 0, steer: 0, handbrake: 0, kickdown: false))
            for e in core.takeEvents() {
                switch e.type {
                case "race-end" where e.go == "list":
                    list = n
                    press = n + 60
                    let shown = try XCTUnwrap(core.raceEndList())
                    rows = shown.rows.map(\.id)
                    lit = shown.lit
                    left = shown.left
                case "mission-card":
                    card = n
                    XCTAssertEqual(e.name, "Getaway driver")
                case "mission-go": go = n
                case "mission-flash": if e.text == "-$100" { grabs.append(n) }
                case "mission-over":
                    over = n
                    caught = e
                case "voice-line": if let id = e.id { lines.append(id) }
                case "street-sound": cues += 1
                case "run-card":
                    if e.clear != true {
                        runCardAt = n
                        runCard = core.runCard()
                    }
                default: break
                }
            }
            let view = core.getawayView()
            if view?.carding == true {
                if f[.throttle] == 0 { held += 1 }
                people = max(people, view?.people.count ?? 0)
                door = max(door, f[.door])
            }
            if let view, !view.live.isEmpty {
                let things = core.getawayThings()
                most = max(most, things.paints.count)
                if grabs.isEmpty, !things.paints.isEmpty {
                    bars += 1
                    if things.boxes.count != 3 * things.paints.count { odd += 1 }
                    for paint in things.paints.values {
                        // (chase/index.js PAINT '#0a0b0d', in linear light)
                        XCTAssertEqual(paint.x, 0.003035, accuracy: 2e-4)
                        XCTAssertEqual(paint.z, 0.004025, accuracy: 2e-4)
                    }
                }
            }
        }
        XCTAssertEqual(list, 191, "the list once the place has had the screen (Node 191)")
        XCTAssertEqual(rows, ["getaway", "crissy", "next", "again", "try:tt-pier39-ghirardelli", "try:trap-embarcadero"], "endList's rows over the drive's courses and the challenges close by, the calm ride's under the getaway's")
        XCTAssertEqual(lit, "getaway")
        let counted = try XCTUnwrap(left)
        XCTAssertEqual(counted, 10 - 1.0 / 60, accuracy: 1e-9, "AFTER_OPENING_S, counted from the tick it opened")
        XCTAssertEqual(pressed, ["crissy", "getaway"], "the D-pad moves the lit row")
        XCTAssertEqual(leftAfter, 10, "and the count starts again for the one lit")
        XCTAssertTrue((845...855).contains(card), "the getaway by itself, AFTER_OPENING_S after the press (card on \(card), Node 850)")
        XCTAssertEqual(people, 1, "the stranger runs up, one of the street's people")
        XCTAssertEqual(door, 1, "the passenger door opens wide for them")
        XCTAssertTrue((150...260).contains(held), "the card held the floored cab \(held) ticks (Node 205)")
        XCTAssertTrue(go > card, "Drive! after the card (\(go), Node 1055)")
        XCTAssertEqual(most, 4, "four hunters")
        XCTAssertTrue(bars > 0 && odd == 0, "three boxes of light bar on each hunter (\(odd) of \(bars) ticks not)")
        XCTAssertEqual(grabs.count, 5, "the bag emptied $100 at a time")
        for (a, b) in zip(grabs, grabs.dropFirst()) { XCTAssertTrue(abs(b - a - 180) <= 1, "one grab each 3 s (\(b - a) ticks)") }
        XCTAssertEqual(over, grabs.last)
        XCTAssertEqual(caught?.title, "Caught!")
        XCTAssertEqual(lines.first, "drive-drive-drive-affd98d8", "the passenger's first line, by its recording's name")
        XCTAssertTrue(lines.contains("and-there-goes-my-81749ecb"), "and the last")
        XCTAssertTrue(cues > 0, "the chase's horns, tyres and bumps")
        let shown = try XCTUnwrap(runCard, "the loop's card")
        XCTAssertTrue(runCardAt > over)
        XCTAssertEqual(shown.title, "Caught")
        XCTAssertEqual(shown.best, "")
        XCTAssertEqual(shown.buttons, ["retry", "again", "free"])
        XCTAssertEqual(shown.word("retry"), "Try again")
        XCTAssertEqual(shown.word("free"), "Keep driving")
        XCTAssertTrue(core.runCardPress("retry"))
        XCTAssertNil(core.runCard())
        var again = -1
        for n in 0..<120 where again < 0 {
            core.step(.idle)
            if core.takeEvents().contains(where: { $0.type == "mission-card" }) { again = n }
        }
        XCTAssertEqual(again, 0, "Try again: the getaway once more, from right here")
    }

    /// A course race of the list on a drive with the getaway (main.js raceEndFrame; race/index.js after a course): raced to its line by
    /// the game's test driver, then the player's own drive. As the result card comes up, TIMING.banner after the line, the list beside
    /// it (the next race and this one again: the slice's ladder is the wharf alone, next-course.mjs "a ladder of one races that one"),
    /// with no count; no pause menu at the line; the card's timer runs down its TIMING.result; then the card goes by itself, the race
    /// is left and the drive goes on with the list still up; Race again starts the course anew.
    /// (Node through the same bridge, visionos/.scratch/kit/wharf-list.mjs: the line on tick 4325, the result and the list 180 ticks
    /// on, rows next, again and the two challenges close by; the card "1st OF 5", its time left 1, then 0.8 120 ticks on; the race's end and the leave 780 ticks after
    /// the line; Race again asks for the wharf.)
    func testAfterACourseRaceTheCardAndTheListStandAndTheDriveGoesOn() throws {
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        let plan = DrivePlan.course(id: "wharf", rivals: 3, seed: 7)
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: CourseTests.eye, plan: plan)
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
        print("wharf list: the line on tick \(line) (Node 4325)")
        loop.autodrive = false
        // (the player's own controls after the line, none held: main.js offers the list to a driver, `mode === 'driver'`, not
        // on Ride Along, the assisted mode, which is the game's tour mode)
        inputs.mode = .gazePinch
        var result = -1, list = -1, end = -1, leave = -1, finished = false
        var rows: [String] = [], count: Double? = -1, card: RaceCard?, timer: [(Int, Double)] = [], afterLeave: DriveHUD?
        for m in 1...900 {
            let step = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
            if step.phase == .finished { finished = true }
            if result < 0, step.frame.racePhase == .result { result = m }
            for e in step.events {
                if e.type == "race-end", e.go == nil { end = m }
                if e.type == "leave" { leave = m }
            }
            guard let hud = step.hud else { continue }
            if list < 0, let shown = hud.raceEnd {
                list = m
                rows = shown.rows.map(\.id)
                count = shown.left
                card = hud.raceCard
            }
            if let left = hud.raceCardLeft { timer.append((m, left)) }
            if leave > 0, m > leave, afterLeave == nil { afterLeave = hud }
        }
        XCTAssertEqual(result, 180, "the result card TIMING.banner after the line")
        XCTAssertEqual(list, result, "the list as the card comes up")
        XCTAssertEqual(rows, ["next", "again", "try:tt-pier39-ghirardelli", "try:trap-embarcadero"])
        XCTAssertNil(count, "nothing starts by itself")
        let shown = try XCTUnwrap(card, "the card beside the list")
        XCTAssertTrue(shown.title.hasSuffix(" OF 5"), shown.title)
        XCTAssertTrue(shown.text.hasPrefix("Fisherman's Wharf sprint. Level 5. "), shown.text)
        XCTAssertNil(shown.next, "no course up the ladder on this slice")
        XCTAssertFalse(finished, "no pause menu at the line: the drive goes on")
        XCTAssertGreaterThan(timer.count, 10)
        var off = 0
        for (m, left) in timer where abs(left - (1 - Double(m - result) / 600)) > 1e-9 { off += 1 }
        XCTAssertEqual(off, 0, "the timer runs down TIMING.result from the card's first tick")
        XCTAssertEqual(end, result + 600, "the card goes by itself")
        XCTAssertEqual(leave, end, "and the race is left in the same tick")
        XCTAssertNil(loop.core.race)
        let after = try XCTUnwrap(afterLeave)
        XCTAssertNil(after.raceCard)
        XCTAssertNil(after.race)
        XCTAssertEqual(after.raceEnd?.rows.map(\.id), ["next", "again", "try:tt-pier39-ghirardelli", "try:trap-embarcadero"], "the list stays (`stays: true`)")
        XCTAssertEqual(loop.phase, .driving)

        // Race again: the course anew, from its grid, with the field asked for
        _ = loop.advance(dt: dt, inputs: inputs, commands: [.raceEndPick("again")], pace: .tick(away: false))
        let again = loop.advance(dt: dt, inputs: inputs, pace: .tick(away: false))
        XCTAssertTrue(again.restarted)
        guard case let .course(id, rivals, _) = loop.plan else { return XCTFail("a course: \(loop.plan)") }
        XCTAssertEqual(id, "wharf")
        XCTAssertEqual(rivals, 3)
        XCTAssertEqual(loop.core.race?.course, "wharf")
        XCTAssertEqual(loop.core.frame.racePhase, .countdown)
        XCTAssertNil(again.hud?.raceEnd)
    }

    func testTheEventsAndViewsDecodeAsTheCoreWritesThem() throws {
        let list = try JSONDecoder().decode(RaceEndList.self, from: Data(#"{"key":"opening:1","lit":"getaway","left":9.5,"rows":[{"id":"getaway","group":"next","heading":"Next","label":"Getaway","note":"Right here"},{"id":"wharf","group":"races","heading":"Races","label":"Fisherman's Wharf","note":"Level 2 · $2,000"}]}"#.utf8))
        XCTAssertEqual(list.rows.map(\.id), ["getaway", "wharf"])
        XCTAssertEqual(DriveLoop.speech(list: list), "What next? Getaway, Right here")
        let again = try decode(#"{"type":"race-end","go":"again"}"#)
        let race = try decode(#"{"type":"race-end","go":"race","id":"wharf"}"#)
        let opened = try decode(#"{"type":"race-end","go":"list","key":"opening:1"}"#)
        XCTAssertEqual(RaceEndGo(again), .again)
        XCTAssertEqual(RaceEndGo(race), .race("wharf"))
        XCTAssertNil(RaceEndGo(opened), "the list coming up starts nothing")
        let said = try decode(##"{"type":"mission-flash","text":"Caught!","seconds":1.5,"color":"#ff8a7a","end":true}"##)
        let flash = try XCTUnwrap(MissionFlash(said))
        XCTAssertEqual(flash.text, "Caught!")
        XCTAssertEqual(flash.color, "#ff8a7a")
        XCTAssertTrue(flash.end)
        let line = try decode(#"{"type":"voice-line","voice":"passenger","text":"Drive! Drive! Drive!","id":"drive-drive-drive-affd98d8","after":0}"#)
        XCTAssertEqual(GetawaySounds.line(line)?.voice, "passenger")
        XCTAssertEqual(line.id, "drive-drive-drive-affd98d8")
        let sound = try decode(#"{"type":"street-sound","id":"chase-honk","level":0.12,"after":0.1}"#)
        let cue = try XCTUnwrap(GetawaySounds.cue(sound))
        XCTAssertEqual(cue.id, "chase-honk")
        XCTAssertEqual(cue.level, 0.12, accuracy: 1e-12)
        let card = try JSONDecoder().decode(RunCard.self, from: Data(#"{"title":"2:14.4","best":"New best","stars":[{"got":true,"text":"a"},{"got":true,"text":"b"},{"got":true,"text":"c"}],"starCount":3,"next":null,"rows":[["Race","2nd of 4"]],"buttons":["again","free"],"words":{"retry":"Try again","again":"Race again","free":"Keep driving"}}"#.utf8))
        XCTAssertEqual(card.main, "again")
        XCTAssertEqual(card.word("again"), "Race again")
    }

    func testTheWordsInTheMiddleSlamInStandAndGo() {
        var flash = MissionFlash(text: "Lost one!", color: "#fff", seconds: 1.2, end: false)
        XCTAssertEqual(flash.look().opacity, 0)
        XCTAssertEqual(flash.look().scale, 2.1, accuracy: 1e-9)
        // (the ease-out run reaches the in keyframe, offset .14/1.2, early: whole and near .94 within a tenth of a second)
        flash.elapsed = 0.06
        XCTAssertTrue(flash.look().opacity > 0.5 && flash.look().scale < 2.1)
        flash.elapsed = 0.6
        XCTAssertEqual(flash.look().opacity, 1)
        XCTAssertEqual(flash.look().scale, 1)
        flash.elapsed = 1.2
        XCTAssertEqual(flash.look().opacity, 0, accuracy: 1e-9)
        XCTAssertEqual(flash.look().scale, 1.08, accuracy: 1e-9)
        XCTAssertTrue(flash.done)
        // (a short one: its keyframes capped at .4 and .5 of it)
        var go = MissionFlash(text: "GO!", color: "#ff4f8b", seconds: 0.3, end: false)
        go.elapsed = 0.29
        XCTAssertLessThan(go.look().opacity, 0.2)
    }

    func testTheListAndTheCardTakeTheControllerAsTheGamesMenuDoes() {
        var pad = ScreenPad()
        var p = PadState()
        p.dpadDown = true
        let first = pad.edges(p)
        let held = pad.edges(p)
        XCTAssertTrue(first.down)
        XCTAssertFalse(held.down, "held is no new press")
        p.dpadDown = false
        p.x = true
        let x = pad.edges(p)
        XCTAssertTrue(x.x && !ScreenPad.listTakes(x), "X is the road's beside the list")
        // (menu-clean: the focus on the first button; for 600 ms A and B take nothing, and a press in that time starts it again)
        var card = ChoiceCardPad()
        var press = ScreenPad.Press()
        let opened = card.press(press, count: 3, now: 0)
        XCTAssertNil(opened)
        press.a = true
        let quiet = card.press(press, count: 3, now: 0.5)
        XCTAssertNil(quiet, "in the quiet")
        let again = card.press(press, count: 3, now: 1.0)
        XCTAssertNil(again, "the press at 0.5 s started the quiet again")
        let taken = card.press(press, count: 3, now: 1.7)
        XCTAssertEqual(taken, 0, "A takes the focused button")
        press = ScreenPad.Press()
        press.right = true
        let moved = card.press(press, count: 3, now: 1.8)
        XCTAssertNil(moved)
        XCTAssertEqual(card.at, 1)
        press = ScreenPad.Press()
        press.up = true
        _ = card.press(press, count: 3, now: 1.9)
        _ = card.press(press, count: 3, now: 2.0)
        XCTAssertEqual(card.at, 2, "round the buttons")
        press = ScreenPad.Press()
        press.b = true
        let last = card.press(press, count: 3, now: 2.5)
        XCTAssertEqual(last, 2, "B the last button: Keep driving")
        card.reset()
        XCTAssertEqual(card.at, 0)
    }

    func testTheThingsUnpackAndMoveBetweenTicks() {
        // [boxes, streaks, puffs, box (14), streak (14), puff (12), painted, (index, r, g, b)]
        var packed: [Double] = [1, 0, 1]
        packed += [7, 1, 2, 3, 0, 0, 0, 2, 0.3, 0.1, 0.9, 1, 0.5, 0]
        packed += [3, 4, 1, 5, 0.8, 0.2, 0.2, 0.2, 0.6, 1.5, 0, 0.2]
        packed += [1, 12, 0.003, 0.0033, 0.004]
        let a = GetawayThings(packed: packed)
        XCTAssertEqual(a.boxes.count, 1)
        XCTAssertEqual(a.boxes[0].slot, 7)
        XCTAssertEqual(a.boxes[0].at, SIMD3<Double>(1, 2, 3))
        XCTAssertEqual(a.boxes[0].turn.real, 1, accuracy: 1e-12, "the turn comes normalized")
        XCTAssertEqual(a.boxes[0].size, SIMD3<Double>(0.3, 0.1, 0.9))
        XCTAssertEqual(a.puffs.count, 1)
        XCTAssertEqual(a.puffs[0].slot, 3)
        XCTAssertEqual(a.puffs[0].thick, 0.6, accuracy: 1e-12)
        XCTAssertEqual(a.paints[12]?.y ?? 0, 0.0033, accuracy: 1e-12)
        XCTAssertTrue(GetawayThings(packed: [2, 0, 0, 1, 2]).boxes.isEmpty, "a list cut short keeps what came whole")
        var moved = packed
        moved[4] = 3
        let b = GetawayThings(packed: moved)
        let mid = GetawayThings.between(a, b, 0.5)
        XCTAssertEqual(mid.boxes[0].at.x, 2, accuracy: 1e-12, "half way along")
        var far = packed
        far[4] = 40
        XCTAssertEqual(GetawayThings.between(a, GetawayThings(packed: far), 0.5).boxes[0].at.x, 40, "a slot given to another thing jumps")
    }
}
