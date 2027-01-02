import SwiftUI
import FogCityDriveKit

/// A button that drives while it is held: look at it and pinch and hold (or touch it directly).
struct HoldButton: View {
    let title: String
    let systemImage: String
    @Binding var held: Bool
    var tint: Color = .white

    var body: some View {
        Label(title, systemImage: systemImage)
            .labelStyle(.iconOnly)
            .font(.system(size: 40, weight: .semibold))
            .frame(width: 112, height: 96)
            .foregroundStyle(held ? .black : tint)
            .background(held ? tint.opacity(0.95) : Color.black.opacity(0.35), in: RoundedRectangle(cornerRadius: 24))
            .contentShape(.hoverEffect, RoundedRectangle(cornerRadius: 24))
            .hoverEffect()
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { _ in if !held { held = true } }
                .onEnded { _ in held = false })
            .accessibilityLabel(title)
            .accessibilityAddTraits(.isButton)
    }
}

/// The panel on the passenger side of the dashboard: the gaze-and-pinch pedals and steering, or
/// assisted driving's pace and lane, and always pause, recenter and put back.
struct ControlPanel: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        VStack(spacing: 16) {
            switch model.controlMode {
            case .gazePinch:
                HStack(spacing: 14) {
                    HoldButton(title: "Steer left", systemImage: "arrow.left", held: $model.touch.left)
                    HoldButton(title: "Steer right", systemImage: "arrow.right", held: $model.touch.right)
                    HoldButton(title: "Brake and reverse", systemImage: "minus", held: $model.touch.brake, tint: .orange)
                    HoldButton(title: "Accelerate", systemImage: "plus", held: $model.touch.gas, tint: .green)
                }
                HStack(spacing: 14) {
                    if model.racing {
                        // the race's two extra buttons, named as the web game's touch buttons (its Space and Shift)
                        HoldButton(title: "Drift", systemImage: "arrow.triangle.turn.up.right.circle", held: $model.touch.handbrake, tint: .yellow)
                        HoldButton(title: "Boost", systemImage: "bolt.fill", held: $model.touch.boost, tint: .cyan)
                    }
                    // the web game's touch Horn (its H), held as long as it sounds
                    HoldButton(title: "Horn", systemImage: "horn.fill", held: $model.touch.horn)
                }
            case .assisted:
                HStack(spacing: 14) {
                    Button { model.assist.moving.toggle() } label: {
                        Label(model.assist.moving ? "Stop" : "Go", systemImage: model.assist.moving ? "stop.fill" : "play.fill")
                            .font(.title).frame(width: 150, height: 80)
                    }
                    .tint(model.assist.moving ? .orange : .green)
                    Picker("Pace", selection: $model.assist.pace) {
                        // (a race's paces are shares of the game's cautious race driver's speed)
                        Text(model.racing ? "Easy" : "20 mph").tag(0)
                        Text(model.racing ? "Quick" : "30 mph").tag(1)
                        Text(model.racing ? "Flat out" : "40 mph").tag(2)
                    }
                    .pickerStyle(.segmented)
                    .frame(width: 300)
                }
                HStack(spacing: 14) {
                    Button { model.assist.shiftLane(-1.5) } label: { Label("Lane left", systemImage: "arrow.left.to.line").frame(width: 160, height: 56) }
                    Button { model.assist.shiftLane(1.5) } label: { Label("Lane right", systemImage: "arrow.right.to.line").frame(width: 160, height: 56) }
                    HoldButton(title: "Brake", systemImage: "minus", held: $model.touch.brake, tint: .orange)
                    if model.racing {
                        HoldButton(title: "Boost", systemImage: "bolt.fill", held: $model.touch.boost, tint: .cyan)
                    }
                    HoldButton(title: "Horn", systemImage: "horn.fill", held: $model.touch.horn)
                }
            case .controller:
                Text(model.controllerConnected
                     ? (model.racing ? "Right bumper drifts. Left bumper or a click of the right stick fires NOS. A sounds the horn." : "Controller connected. A sounds the horn.")
                     : "Connect a game controller, or pick other controls in the pause menu.")
                    .font(.title3).multilineTextAlignment(.center).frame(width: 470)
            }
            if let fare = model.hud.fare, let title = fare.button {
                // the web game's fare button: Find a fare, Pick up rider, Cancel fare; Passenger exiting does nothing
                Button { model.send(.fare) } label: {
                    Label(title, systemImage: fare.cancels ? "xmark.circle" : "hand.raised.fill").font(.title2).frame(width: 300, height: 60)
                }
                .tint(fare.cancels ? .orange : .green)
                .disabled(!fare.buttonActs)
            }
            HStack(spacing: 14) {
                Button { model.send(.togglePause) } label: { Label("Pause", systemImage: "pause.fill").frame(width: 130, height: 50) }
                Button { model.send(.recenter) } label: { Label("Recenter", systemImage: "scope").frame(width: 150, height: 50) }
                Button { model.send(.recover) } label: { Label("Put back", systemImage: "arrow.uturn.backward").frame(width: 150, height: 50) }
            }
            if !model.frameRate.isEmpty {
                Text(model.frameRate).font(.caption).monospacedDigit().foregroundStyle(.secondary)
            }
        }
        .padding(22)
        .glassBackgroundEffect()
    }
}

/// The web game's reset prompt as reset-hint-view.js draws it: a dark card with a yellow edge, what to
/// press in large type and what is wrong under it (with the seconds before the car is put back by
/// itself), the tip on a device's first three; driving by look and pinch, a Reset button stands in
/// for the title, as the game's touch screen has it.
struct ResetPromptView: View {
    let prompt: ResetPrompt
    let reset: () -> Void
    // (the game's colours: #ffd23a, #1a1406, #fff4d7, #c3d1c2, #e6d9a8, the card rgba(12, 20, 22, .82))
    private static let yellow = Color(red: 1, green: 0.824, blue: 0.227)
    private static let ink = Color(red: 0.102, green: 0.078, blue: 0.024)
    private static let cream = Color(red: 1, green: 0.957, blue: 0.843)
    private static let sage = Color(red: 0.765, green: 0.820, blue: 0.761)
    private static let straw = Color(red: 0.902, green: 0.851, blue: 0.659)

    var body: some View {
        VStack(spacing: 6) {
            if prompt.button {
                Button(action: reset) {
                    Text("Reset").font(.title2.weight(.heavy)).foregroundStyle(Self.ink).frame(minWidth: 132, minHeight: 52)
                }
                .buttonStyle(.borderedProminent)
                .tint(Self.yellow)
                .accessibilityLabel("Reset the car")
            } else {
                Text(prompt.title).font(.title.weight(.heavy)).foregroundStyle(Self.cream)
            }
            Text(prompt.detail).font(.headline).foregroundStyle(Self.sage).monospacedDigit()
            if let tip = prompt.tip {
                Text(tip).font(.callout).foregroundStyle(Self.straw)
            }
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 20).padding(.vertical, 12)
        .background(Color(red: 0.047, green: 0.078, blue: 0.086).opacity(0.82))
        .overlay(alignment: .bottom) { Rectangle().fill(Self.yellow).frame(height: 3) }
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }
}

/// Speed, the way to the finish, the next sight and any warning, on the dashboard.
struct HUDView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        VStack(spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 18) {
                Text("\(model.hud.speedMph)").font(.system(size: 64, weight: .bold, design: .rounded)).monospacedDigit()
                Text("mph").font(.title2).foregroundStyle(.secondary)
                if let chip = model.hud.career {
                    // (the game's rank chip, one item after the driving numbers: loops/hud.js slot 'chips')
                    CareerChipView(chip: chip, still: model.reduceMotion)
                }
                Spacer(minLength: 12)
                Text(model.hud.toFinish).font(.title2)
            }
            if let reset = model.hud.reset {
                // (the game's reset prompt: flipped, stuck or off the course, and how to put the car back)
                ResetPromptView(prompt: reset) { model.send(.recover) }
            }
            if let warning = model.hud.warning {
                Text(warning).font(.title2.bold()).foregroundStyle(.orange)
            } else if let wait = model.hud.wait {
                // (standing at a red light: the web game's dashboard line)
                Text(wait).font(.title2.bold()).monospacedDigit()
            } else if let sight = model.hud.sight {
                VStack(spacing: 2) {
                    Text(sight).font(.title2.bold())
                    if let line = model.hud.sightLine { Text(line).font(.title3).foregroundStyle(.secondary) }
                }
            }
            if let race = model.hud.race, race.phase != .result {
                // (race/index.js `raceVisible = ACTIVE.includes(state.phase) && state.phase !== 'result'`: the card has the result)
                RaceStatus(race: race, ghostLook: model.ghostLine)
            } else if let fare = model.hud.fare {
                FareStatus(fare: fare, run: model.hud.fareRun?.panel, bumps: model.hud.bumps, drawings: model.bumpDrawings, fly: model.hud.bumpFly)
            }
            if let offer = model.hud.playground?.offer {
                // (the game's playground: a marker's offer, one line at the edge; pinched, it plays)
                PlaygroundOfferLine(offer: offer, device: model.hud.keysFor) { model.send(.playground(.start)) }
            }
            if let run = model.hud.playground?.run {
                // (the game's playground run: its clock, Stop, lines, gauge and bar)
                PlaygroundRunBox(run: run, colour: Color(hex: model.playgroundColours[run.kind] ?? "#f7c774"), device: model.hud.keysFor) { model.send(.playground(.later)) }
            }
            if let hold = model.hud.playground?.hold {
                // (hold X to stop: its line and bar while the controller's X is held)
                PlaygroundHoldLine(hold: hold)
            }
            // Bay FM's caption while the host is on air, as the game shows it (grid.js: the place, then the line)
            if let guide = model.hud.guide {
                VStack(spacing: 2) {
                    Text(guide.title).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    Text(guide.text).font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).lineLimit(3)
                }
            }
            // The game's nav card map: the streets round the cab heading up, the route and the stop
            if model.streetMapOn {
                StreetMapCard(state: model.streetMap)
            }
        }
        .padding(.horizontal, 26).padding(.vertical, 14)
        .frame(width: 560)
        .glassBackgroundEffect()
    }
}

/// The race on the dashboard, in the web game's words: the place, the clock and the way to the line,
/// the cars ahead and behind, the NOS meter with its note, and a rival's line.
struct RaceStatus: View {
    let race: RaceHUD
    /// The ghost's line's colours (scene.json race.ghost.line): ghost/index.js STYLE.
    var ghostLook: SceneManifest.Race.Ghost.Line? = nil

    var body: some View {
        VStack(spacing: 6) {
            HStack(alignment: .center, spacing: 14) {
                Text(race.place).font(.title.bold())
                Text(race.clock).font(.title3).monospacedDigit().foregroundStyle(.secondary)
                Spacer(minLength: 8)
                NOSMeter(pips: race.pips, maxPips: race.maxPips, rack: race.rack, meter: race.meter, firing: race.firing)
            }
            if !race.gap.isEmpty {
                Text(race.gap).font(.title3).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
            }
            if let line = race.ghostLine, let look = ghostLook {
                // the ghost race's pill under the status (ghost/index.js): "Ghost +1.2 s", green ahead, red behind
                let words = Color(hex: look.colour(tone: race.ghostTone))
                Text(line)
                    .font(.system(.title3, design: .monospaced).weight(.semibold))
                    .monospacedDigit()
                    .foregroundStyle(words)
                    .lineLimit(1)
                    .padding(.horizontal, 12).padding(.vertical, 4)
                    .background(Capsule().fill(Color(hex: look.fill).opacity(look.fillAlpha)))
                    .overlay(Capsule().stroke(words.opacity(look.edgeAlpha), lineWidth: 1))
            }
            if let turn = race.turn {
                // the game's turn warning: the way the course turns and how far off, red when it is time to brake
                HStack(spacing: 8) {
                    Image(systemName: "arrow.up").rotationEffect(.radians(turn.angle))
                    Text(turn.text)
                }
                .font(.title2.bold())
                .foregroundStyle(turn.brake ? Color.red : Color.primary)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(turn.text)
            }
            if let back = race.back {
                HStack(spacing: 8) {
                    Image(systemName: "arrow.up").rotationEffect(.radians(back.bearing))
                    Text(back.text)
                }
                .font(.title3.bold())
                .foregroundStyle(Color.orange)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(back.text)
            }
            if let hint = race.hint {
                // the game's first-race hint: where the NOS is and which control fires it
                Label(hint, systemImage: "bolt.fill").font(.title3.bold()).foregroundStyle(.yellow)
            }
            if let note = race.note {
                Text(note).font(.title3.bold()).foregroundStyle(.cyan)
            }
            if let caption = race.caption {
                Text(caption).font(.callout).italic().multilineTextAlignment(.center).lineLimit(3)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// The calm ride's card (sticky/index.js calmCardFrame, `#sticky-pickup`): the green kicker, the
/// passenger or the place in large type, how far and where to, and the stop control, over a dark
/// card with the pickup's green along its foot.
/// The game's free-roam flow card (flow/view.js #flow-chain), in its colours and words: with a chain alive the
/// multiplier (gold, grey at ×1) over the pot and "pts", the clock as a bar (gold, mint while a move holds it) and
/// the last move by name in mint with its points; when the chain ends, "Banked $8.40" in mint or "Chain lost" in
/// coral with its quiet line. It comes in from 6 pt above, the multiplier pops from 1.32 times its size as it rises
/// and a move slides in from the right, as the game's card animates, none of it with Reduce Motion (its
/// prefers-reduced-motion rule). Like the game's card it is not read out (aria-hidden: it changes too often).
struct FlowCardView: View {
    let card: FlowCard
    let still: Bool
    @State private var pop: CGFloat = 1
    @State private var slide: CGFloat = 0
    @State private var came = false

    var body: some View {
        let quiet = Color(hex: FlowCard.Colors.quiet)
        FlowColumn(minWidth: 210) {
            if card.state == .live {
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    Text(card.multiplier)
                        .font(.system(size: 38, weight: .heavy))
                        .foregroundStyle(Color(hex: card.x1 ? FlowCard.Colors.grey : FlowCard.Colors.gold))
                        .scaleEffect(pop, anchor: .leading)
                    Spacer(minLength: 22)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(card.points).font(.system(size: 32, weight: .bold)).monospacedDigit().lineLimit(1)
                        Text("PTS").font(.system(size: 15, weight: .semibold)).tracking(1.6).foregroundStyle(quiet)
                    }
                }
                GeometryReader { box in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(FlowCard.Colors.trackOpacity))
                        Capsule().fill(Color(hex: card.held ? FlowCard.Colors.mint : FlowCard.Colors.gold))
                            .frame(width: box.size.width * card.bar)
                            .animation(still ? nil : .linear(duration: 0.25), value: card.bar)
                            .animation(still ? nil : .linear(duration: 0.2), value: card.held)
                    }
                }
                .frame(height: 6)
                .padding(.top, 11)
                if !card.move.isEmpty {
                    HStack(spacing: 8) {
                        Text(card.move).font(.system(size: 19, weight: .semibold)).foregroundStyle(Color(hex: FlowCard.Colors.mint))
                        Text(card.gain).font(.system(size: 19, weight: .medium)).monospacedDigit().foregroundStyle(Color(hex: FlowCard.Colors.moveGain))
                    }
                    .lineLimit(1)
                    .padding(.top, 10)
                    .offset(x: slide)
                    .opacity(slide > 0 ? 0 : 1)
                }
            } else {
                Text(card.title)
                    .font(.system(size: card.state == .off ? 23 : 29, weight: .heavy))
                    .foregroundStyle(Color(hex: card.titleColor))
                    .lineLimit(1)
                if !card.sub.isEmpty {
                    Text(card.sub).font(.system(size: 17)).foregroundStyle(quiet).padding(.top, 4)
                }
            }
        }
        .foregroundStyle(Color(hex: FlowCard.Colors.text))
        .padding(.horizontal, 20)
        .padding(.top, 14)
        .padding(.bottom, 16)
        .background(Color(hex: FlowCard.Colors.ground).opacity(FlowCard.Colors.groundOpacity), in: RoundedRectangle(cornerRadius: 20))
        .shadow(color: .black.opacity(0.35), radius: 16, y: 6)
        .opacity(came || still ? 1 : 0)
        .offset(y: came || still ? 0 : -9)
        .onAppear {
            guard !still else { return }
            withAnimation(.easeOut(duration: 0.2)) { came = true }
            // (a chain's first move comes with the card, sliding in as it does)
            if card.state == .live { slide = 12; withAnimation(.easeOut(duration: 0.24)) { slide = 0 } }
        }
        .onChange(of: card.pops) { _, _ in
            guard !still else { return }
            pop = 1.32
            withAnimation(.easeOut(duration: 0.34)) { pop = 1 }
        }
        .onChange(of: card.moves) { _, _ in
            guard !still else { return }
            slide = 12
            withAnimation(.easeOut(duration: 0.24)) { slide = 0 }
        }
        .accessibilityHidden(true)
    }
}

/// The game's rank chip (career/chip.js) on the dashboard: a gold star and the rank's number after a thin line, a bar to the
/// next rank under them, "+120" in a pill beside them for a moment after XP is earned, and at a new rank a gold glow, the
/// star turning and the number coming up (CareerChip's looks, from the game's keyframes; the turn and the rises not with
/// Reduce Motion). The glow and the gain are drawn on their own clock from when they came; between them nothing moves.
struct CareerChipView: View {
    let chip: CareerChip
    let still: Bool
    @State private var gainAt: Date?
    @State private var upAt: Date?

    var body: some View {
        TimelineView(.animation(minimumInterval: nil, paused: gainAt == nil && upAt == nil)) { context in
            face(at: context.date)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(chip.aria)
        .onChange(of: chip.gains) { _, _ in gainAt = Date() }
        .onChange(of: chip.celebrations) { _, _ in upAt = Date() }
        .task(id: chip.gains) {
            do { try await Task.sleep(for: .seconds(CareerChip.Timing.gain)); gainAt = nil } catch {}
        }
        .task(id: chip.celebrations) {
            do { try await Task.sleep(for: .seconds(CareerChip.Timing.glow)); upAt = nil } catch {}
        }
    }

    private func face(at now: Date) -> some View {
        let gold = Color(hex: CareerChip.Colors.gold)
        let up: Double = upAt.map { now.timeIntervalSince($0) } ?? -1
        let gain = CareerChip.gainLook(elapsed: gainAt.map { now.timeIntervalSince($0) } ?? -1, still: still)
        let star = CareerChip.starLook(elapsed: up, still: still)
        let number = CareerChip.numberLook(elapsed: up, still: still)
        let glow: Double = CareerChip.glowLook(elapsed: up)
        return HStack(alignment: .firstTextBaseline, spacing: 20) {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text("★").font(.system(size: 24)).foregroundStyle(gold)
                    .scaleEffect(star.scale).rotationEffect(.degrees(star.degrees))
                Text("\(chip.rank)").font(.system(size: 28, weight: .bold)).monospacedDigit()
                    .foregroundStyle(Color(hex: CareerChip.Colors.number))
                    .offset(y: number.drop * 1.5).opacity(number.opacity)
            }
            .padding(.leading, 14)
            .padding(.bottom, 7)
            .overlay(alignment: .leading) {
                Rectangle().fill(Color(hex: CareerChip.Colors.track).opacity(0.3)).frame(width: 1.5)
            }
            .overlay(alignment: .bottom) { bar }
            .background {
                RoundedRectangle(cornerRadius: 8).stroke(gold, lineWidth: 1.5)
                    .shadow(color: gold.opacity(CareerChip.Colors.glowOpacity), radius: 18)
                    .padding(.horizontal, -12).padding(.vertical, -7)
                    .opacity(glow)
            }
            Text(chip.gainText)
                .font(.system(size: 19, weight: .bold, design: .monospaced))
                .foregroundStyle(gold)
                .padding(.horizontal, 11).padding(.vertical, 2)
                .background(Capsule().fill(Color(hex: CareerChip.Colors.gainGround).opacity(CareerChip.Colors.gainGroundOpacity)))
                .overlay(Capsule().stroke(gold.opacity(CareerChip.Colors.gainLineOpacity), lineWidth: 1.5))
                .fixedSize()
                .offset(y: gain.drop * 1.5)
                .opacity(gain.opacity)
        }
    }

    /// The bar to the next rank (chip.js .bar: the track, the gold fill scaled to the progress, moved over 0.6 s).
    private var bar: some View {
        GeometryReader { box in
            ZStack(alignment: .leading) {
                Capsule().fill(Color(hex: CareerChip.Colors.track).opacity(CareerChip.Colors.trackOpacity))
                Capsule().fill(Color(hex: CareerChip.Colors.gold))
                    .frame(width: box.size.width * max(0, min(1, chip.progress)))
                    .animation(still ? nil : .timingCurve(0.2, 0.8, 0.2, 1, duration: CareerChip.Timing.bar), value: chip.progress)
            }
        }
        .frame(height: 3)
        .padding(.leading, 14)
    }
}

/// The game's HUD note (hud-notes/): a dark card with its tone's line down the left, a round glyph in the tone ("2" at a
/// new rank), the kind's label in the tone over the title and its line. Its words are read by VoiceOver as it comes (the
/// drive loop's spoken lines, as the game's polite live region).
struct HudNoteView: View {
    let note: HudNote

    var body: some View {
        let tone = Color(hex: note.tone)
        HStack(spacing: 14) {
            if !note.glyph.isEmpty {
                Text(note.glyph)
                    .font(.system(size: 19, weight: .heavy))
                    .foregroundStyle(Color(hex: HudNote.Colors.glyphInk))
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(tone))
            }
            VStack(alignment: .leading, spacing: 2) {
                if !note.label.isEmpty {
                    Text(note.label.uppercased()).font(.system(size: 15, weight: .bold)).tracking(1.8).foregroundStyle(tone)
                }
                Text(note.title).font(.system(size: 23, weight: .bold)).lineLimit(2)
                if !note.line.isEmpty {
                    Text(note.line).font(.system(size: 19)).foregroundStyle(Color(hex: HudNote.Colors.line)).lineLimit(2)
                }
            }
        }
        .foregroundStyle(Color(hex: HudNote.Colors.text))
        .padding(.leading, 16).padding(.trailing, 19).padding(.top, 13).padding(.bottom, 14)
        .frame(maxWidth: 435, alignment: .leading)
        .background(Color(hex: HudNote.Colors.ground).opacity(HudNote.Colors.groundOpacity))
        .overlay(alignment: .leading) { Rectangle().fill(tone).frame(width: 6) }
        .clipShape(RoundedRectangle(cornerRadius: 17))
        .shadow(color: .black.opacity(0.35), radius: 16, y: 8)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(note.spoken)
    }
}

/// A rider's request (fare-requests/card.js): a dark card with the kind's line down the left, its glyph, the request and
/// its live value in the kind's tone over what the rider wants, one line each. Met, the tone turns mint and the card pops
/// (1.05 to none in 0.32 s, not with Reduce Motion); missed, the value turns coral and the words fade. The game's sizes
/// (13 px words, a 12 px goal, 6/11/6/13 px padding, 12 px corners, a 3 px line inset 6 px) at the HUD's 1.45.
struct RequestCardView: View {
    let card: RequestCard
    let still: Bool
    @State private var scale = 1.0

    var body: some View {
        let accent = Color(hex: card.accent)
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(card.glyph).font(.system(size: 19)).foregroundStyle(accent).frame(width: 23)
                Text(card.title).font(.system(size: 19, weight: .bold)).lineLimit(2).opacity(card.fade)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(card.value).font(.system(size: 19, weight: .bold)).monospacedDigit().foregroundStyle(Color(hex: card.valueColor))
            }
            Text(card.goal).font(.system(size: 17)).foregroundStyle(Color(hex: RequestCard.Colors.goal)).lineLimit(1).truncationMode(.tail)
                .opacity(card.fade).padding(.leading, 35)
        }
        .foregroundStyle(Color(hex: RequestCard.Colors.text))
        .padding(.leading, 19).padding(.trailing, 16).padding(.vertical, 9)
        .frame(width: 362, alignment: .leading)
        .background(Color(hex: RequestCard.Colors.ground).opacity(RequestCard.Colors.groundOpacity))
        .overlay(alignment: .leading) { UnevenRoundedRectangle(bottomTrailingRadius: 3, topTrailingRadius: 3).fill(accent).frame(width: 4).padding(.vertical, 9) }
        .clipShape(RoundedRectangle(cornerRadius: 17))
        .shadow(color: .black.opacity(0.22), radius: 18, y: 6)
        .scaleEffect(scale)
        .onChange(of: card.pops) { _, _ in
            // (card.js: `node.animate?.(POP, { duration: 320, easing: 'ease-out' })` when an open request is met)
            guard !still else { return }
            scale = RequestCard.Timing.popScale
            withAnimation(.easeOut(duration: RequestCard.Timing.pop)) { scale = 1 }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(card.spoken)
    }
}

/// The big tipper's card (waterfront/big-tipper/card.js) at the HUD's 1.45: 13 px words and a 15 px title, a 22 px round "$" badge
/// in the card's tone, 7/11/7/9 px padding, 12 px corners, a ground of rgba(15,26,29,.84); gold for "Big tipper!", mint for the
/// amount. Each step comes in from 0.92 of its size and nothing (0.26 s, cubic-bezier(.2,1.4,.4,1)), at once with Reduce Motion.
struct BigTipCardView: View {
    let card: BigTipCard
    let still: Bool

    var body: some View {
        // (a new face for each step, so each comes in as card.js's `node.animate?.(IN, ...)` plays at each)
        BigTipCardFace(card: card, still: still).id(card.pops)
    }
}

private struct BigTipCardFace: View {
    let card: BigTipCard
    let still: Bool
    @State private var entered = false

    var body: some View {
        let accent = Color(hex: card.accent)
        let inside = entered || still
        HStack(alignment: .center, spacing: 12) {
            Text("$").font(.system(size: 19, weight: .heavy)).foregroundStyle(Color(hex: BigTipCard.Colors.badgeText))
                .frame(width: 32, height: 32).background(Circle().fill(accent))
            VStack(alignment: .leading, spacing: 0) {
                Text(card.title).font(.system(size: 22, weight: .heavy)).foregroundStyle(accent).lineLimit(1)
                Text(card.line).font(.system(size: 19)).foregroundStyle(Color(hex: BigTipCard.Colors.line)).lineLimit(2)
            }
            .shadow(color: .black.opacity(0.5), radius: 2, y: 1)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .foregroundStyle(Color(hex: BigTipCard.Colors.text))
        .padding(.leading, 13).padding(.trailing, 16).padding(.vertical, 10)
        .frame(width: 362, alignment: .leading)
        .background(Color(hex: BigTipCard.Colors.ground).opacity(BigTipCard.Colors.groundOpacity))
        .clipShape(RoundedRectangle(cornerRadius: 17))
        .shadow(color: .black.opacity(0.22), radius: 18, y: 6)
        .scaleEffect(inside ? 1 : BigTipCard.Timing.enterScale)
        .opacity(inside ? 1 : 0)
        .onAppear {
            guard !still else { return }
            let (x1, y1, x2, y2) = BigTipCard.Timing.easing
            withAnimation(.timingCurve(x1, y1, x2, y2, duration: BigTipCard.Timing.enter)) { entered = true }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(card.spoken)
    }
}

/// The gigs' one line (waterfront/gigs/tracker.js) at the HUD's 1.45: as wide as its words up to the column's 300 px, a ground of
/// rgba(15,26,29,.8) with 10 px corners; a 3 px edge at the left in the gig's tone (blue small, gold medium, violet large, mint once
/// paid), the "GIG" label in that tone (10.5 px bold, spaced .13em), the title (13 px semibold, two lines at most, a mint ✓ before it
/// once paid) and the count (#d9e0dc, mint and bolder once paid); a 2 px bar of the share done along the bottom unless the gig has
/// one step, sliding over 0.35 s. Its lights: a glow of the tone over the line (0.55 to nothing in 0.9 s), the count popping from
/// 1.3 (0.38 s) and the title rising 7 px into view (0.32 s); with Reduce Motion the glow alone, and the bar jumps.
struct GigsLineView: View {
    let line: GigsLine
    let still: Bool

    var body: some View {
        // (a new face for each line that comes up: it plays the lights it came with, then those that come while it stands)
        GigsLineFace(line: line, still: still).id(line.up)
    }
}

private struct GigsLineFace: View {
    let line: GigsLine
    let still: Bool
    @State private var glow = 0.0
    @State private var popped = false
    @State private var risen = true
    @State private var share: Double?

    private static let s = 1.45

    var body: some View {
        let tone = Color(hex: line.tone)
        let mint = Color(hex: RequestCard.Tones.mint)
        GigsLineWidth(maxWidth: 300 * Self.s) {
            HStack(alignment: .firstTextBaseline, spacing: 8 * Self.s) {
                Text(GigsLine.label).font(.system(size: 10.5 * Self.s, weight: .bold)).tracking(0.13 * 10.5 * Self.s).foregroundStyle(tone)
                (line.done ? Text("\u{2713}\u{00a0}").fontWeight(.heavy).foregroundColor(mint) + Text(line.title) : Text(line.title))
                    .font(.system(size: 13 * Self.s, weight: .semibold)).lineLimit(2)
                    .shadow(color: .black.opacity(0.5), radius: 2, y: 1)
                    .offset(y: risen ? 0 : GigsLine.Timing.riseFrom * Self.s).opacity(risen ? 1 : 0)
                    .layoutPriority(1)
                if !line.count.isEmpty {
                    Text(line.count).font(.system(size: 13 * Self.s, weight: line.done ? .heavy : .semibold)).monospacedDigit()
                        .foregroundStyle(line.done ? mint : Color(hex: GigsLine.Colors.count))
                        .scaleEffect(popped ? GigsLine.Timing.popScale : 1)
                        .fixedSize()
                }
            }
            .padding(.top, 3 * Self.s).padding(.bottom, 4 * Self.s).padding(.leading, 12 * Self.s).padding(.trailing, 11 * Self.s)
            .background(alignment: .leading) {
                // (`.gt-line::before`: the tone's edge, 4 px in from the top and 5 from the bottom, square at the left)
                UnevenRoundedRectangle(bottomTrailingRadius: 2 * Self.s, topTrailingRadius: 2 * Self.s).fill(tone)
                    .frame(width: 3 * Self.s).padding(.top, 4 * Self.s).padding(.bottom, 5 * Self.s)
            }
            .background(alignment: .bottomLeading) {
                if !line.single {
                    // (`.gt-bar`: 12 px from the left, 11 from the right, 1 from the bottom, its fill scaled by the share done)
                    GeometryReader { box in
                        ZStack(alignment: .leading) {
                            Capsule().fill(.white.opacity(GigsLine.Colors.trackOpacity))
                            Capsule().fill(tone).frame(width: box.size.width * CGFloat(min(1, max(0, share ?? line.scale))))
                        }
                    }
                    .frame(height: 2 * Self.s).padding(.leading, 12 * Self.s).padding(.trailing, 11 * Self.s).padding(.bottom, 1 * Self.s)
                }
            }
            .overlay { tone.opacity(glow).allowsHitTesting(false) }
            .padding(.vertical, 3 * Self.s)
        }
        .foregroundStyle(Color(hex: GigsLine.Colors.text))
        .background(Color(hex: GigsLine.Colors.ground).opacity(GigsLine.Colors.groundOpacity))
        .clipShape(RoundedRectangle(cornerRadius: 10 * Self.s))
        .shadow(color: .black.opacity(0.22), radius: 13, y: 6)
        .onAppear {
            share = line.scale
            // (the lights played in the frame that brought the line up show as it appears)
            if line.glows > line.came.glows { playGlow() }
            if line.pops > line.came.pops { playPop() }
            if line.rises > line.came.rises { playRise() }
        }
        .onChange(of: line.glows) { playGlow() }
        .onChange(of: line.pops) { playPop() }
        .onChange(of: line.rises) { playRise() }
        .onChange(of: line.scale) { _, scale in
            if still { share = scale } else { withAnimation(.easeOut(duration: GigsLine.Timing.bar)) { share = scale } }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(line.spoken)
    }

    /// tracker.js GLOW: the tone over the line, 0.55 to nothing, ease-out (with Reduce Motion too: it does not move).
    private func playGlow() {
        glow = GigsLine.Timing.glowFrom
        withAnimation(.easeOut(duration: GigsLine.Timing.glow)) { glow = 0 }
    }
    /// tracker.js POP on the count: from 1.3 of its size back to 1, cubic-bezier(.2,.9,.3,1.5); not with Reduce Motion.
    private func playPop() {
        guard !still else { return }
        popped = true
        let (x1, y1, x2, y2) = GigsLine.Timing.popEasing
        withAnimation(.timingCurve(x1, y1, x2, y2, duration: GigsLine.Timing.pop)) { popped = false }
    }
    /// tracker.js RISE on the title: 7 px below and unseen, then in place, ease-out; not with Reduce Motion.
    private func playRise() {
        guard !still else { return }
        risen = false
        withAnimation(.easeOut(duration: GigsLine.Timing.rise)) { risen = true }
    }
}

/// The gigs' line as wide as its own words, up to `maxWidth` (tracker.js `width: fit-content; max-width: 100%` in the column):
/// the title wraps only past that width.
struct GigsLineWidth: Layout {
    var maxWidth: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let line = subviews.first else { return .zero }
        let width = lineWidth(line, proposal)
        return CGSize(width: width, height: line.sizeThatFits(ProposedViewSize(width: width, height: nil)).height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let line = subviews.first else { return }
        line.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: bounds.width, height: nil))
    }

    private func lineWidth(_ line: LayoutSubview, _ proposal: ProposedViewSize) -> CGFloat {
        min(line.sizeThatFits(.unspecified).width, maxWidth, proposal.width ?? maxWidth)
    }
}

/// The flow card's rows: a column as wide as its widest row's own width and at least `minWidth`, whatever it is
/// offered, each row offered that width (the game's card is as wide as its words, min-width 172px, and its rows
/// span it: the multiplier at the left and the pot at the right, the bar across).
struct FlowColumn: Layout {
    var minWidth: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = columnWidth(subviews)
        let offer = ProposedViewSize(width: width, height: nil)
        var height: CGFloat = 0
        for row in subviews { height += row.sizeThatFits(offer).height }
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let width = columnWidth(subviews)
        let offer = ProposedViewSize(width: width, height: nil)
        var y = bounds.minY
        for row in subviews {
            let size = row.sizeThatFits(offer)
            row.place(at: CGPoint(x: bounds.minX, y: y), anchor: .topLeading, proposal: offer)
            y += size.height
        }
    }

    private func columnWidth(_ subviews: Subviews) -> CGFloat {
        var width = minWidth
        for row in subviews { width = max(width, row.sizeThatFits(.unspecified).width) }
        return width
    }
}

struct CalmRideCard: View {
    let card: FareText.PickupCard
    private static let green = Color(red: 0x3d / 255, green: 0xdc / 255, blue: 0x84 / 255)

    var body: some View {
        VStack(spacing: 3) {
            Text(card.kicker.uppercased()).font(.caption.weight(.semibold)).tracking(1.6).foregroundStyle(CalmRideCard.green)
            Text(card.title).font(.title2.weight(.heavy)).multilineTextAlignment(.center)
            if !card.line.isEmpty {
                Text(card.line).font(.body).monospacedDigit().foregroundStyle(Color(red: 0xe9 / 255, green: 0xdc / 255, blue: 0xc0 / 255))
            }
            if !card.how.isEmpty {
                Text(card.how).font(.callout.bold()).padding(.top, 3)
            }
        }
        .padding(.horizontal, 22)
        .padding(.vertical, 9)
        .background(Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255).opacity(0.9), in: RoundedRectangle(cornerRadius: 14))
        .overlay(alignment: .bottom) {
            CalmRideCard.green.frame(height: 3).clipShape(Capsule()).padding(.horizontal, 10)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(DriveLoop.speech([card.title, card.line, card.how].filter { !$0.isEmpty }.joined(separator: ", ")))
    }
}

/// A taxi shift on the dashboard, in the web game's words: the way to the fare's stop, the fare's
/// line, the trip meter (the price now, the time left, what was taken off) and the shift's total.
/// While the game's fare run is on, its panel stands where the trip meter was (the game hides the
/// trip meter then: `body.sticky-shift #trip-meter{display:none}`).
struct FareStatus: View {
    let fare: FareHUD
    var run: FareRunText.Panel? = nil
    var bumps: BumpText? = nil
    var drawings: BumpDrawings? = nil
    var fly: BumpAnswer? = nil

    var body: some View {
        VStack(spacing: 6) {
            if let card = fare.card {
                CalmRideCard(card: card)
            }
            if let goal = fare.goal {
                // the arrow to the goal (sticky/index.js hud, goal-arrow.mjs: turned by the goal's
                // bearing in a straight line, hidden within 8 m, its words beside it; on the calm
                // ride the card says where and the arrow only points)
                HStack(spacing: 10) {
                    Image(systemName: "location.north.fill")
                        .font(.title2)
                        .rotationEffect(.radians(goal.bearing))
                        .opacity(goal.hidden ? 0 : 1)
                    if fare.card == nil {
                        Text(goal.words).font(.title3.bold()).monospacedDigit()
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(DriveLoop.speech(goal.words))
            }
            // (instruments.js: the street the cab is on, large, and under it the street ahead or the
            // way to the stop with the map card's sign)
            if let street = fare.street {
                Text(street).font(.title.bold()).lineLimit(1).accessibilityLabel(DriveLoop.speech(street))
            }
            if let direction = fare.direction {
                HStack(spacing: 10) {
                    if let arrow = fare.arrow { Text(arrow).font(.title2.bold()) }
                    Text(direction).font(.title3.bold()).monospacedDigit().foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(DriveLoop.speech(direction))
            }
            if let note = fare.note {
                Text(note).font(.title3.bold()).foregroundStyle(.cyan).multilineTextAlignment(.center).lineLimit(2)
            } else if let prompt = fare.prompt {
                Text(prompt).font(.title3.bold()).foregroundStyle(.cyan)
            }
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                if let run {
                    FareRunPanel(panel: run)
                }
                if let meter = fare.shownMeter {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(meter.label).font(.callout).foregroundStyle(.secondary)
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text(meter.price).font(.title2.bold()).monospacedDigit()
                            Text(meter.time).font(.title3).monospacedDigit().foregroundStyle(meter.urgent ? Color.red : Color.primary)
                        }
                        if let loss = meter.loss { Text(loss).font(.callout).foregroundStyle(.orange) }
                    }
                    .accessibilityElement(children: .combine)
                }
                Spacer(minLength: 12)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(fare.shift.label).font(.callout).foregroundStyle(.secondary)
                    Text(fare.shift.total).font(.title2.bold()).monospacedDigit().foregroundStyle(fare.shift.debt ? Color.orange : Color.primary)
                    Text(fare.shift.rides).font(.callout).foregroundStyle(.secondary)
                    // (bumps/index.js: the bump meter in a row with the shift's money, while a rider rides)
                    if let bumps { BumpBox(box: bumps, drawings: drawings, fly: fly).padding(.top, 5) }
                }
                .accessibilityElement(children: .contain)
            }
        }
    }
}

/// The game's fare panel (sticky/index.js hud, its #sticky-fare): with a rider in the car its ride
/// box (ride-box.mjs: the money this ride pays now, the combo with the rides in a row, the fare clock,
/// the bar running down with the clock, the move just made) and the kind of rider for the first
/// seconds; with none, only a move just made and its combo.
struct FareRunPanel: View {
    let panel: FareRunText.Panel
    // (the game's colours: the panel rgba(15, 26, 29, .88); the money #ffd35c; the clock #f4efe0, #ff8a78
    // in the last seconds; the bar #ffffff24 under #5fe3a1, #ffc53d under half, #ff5a47 at the end; the
    // combo #f7c774, #8b9a9a at ×1; the moves #96f3d1; the mood #e9dcc0; a red ring in the last seconds)
    private var hot: Bool { panel.level == .hot || panel.level == .late }
    private var barColour: Color {
        switch panel.level {
        case .warm: return Color(hex: "#ffc53d")
        case .hot, .late: return Color(hex: "#ff5a47")
        default: return Color(hex: "#5fe3a1")
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if panel.ride {
                HStack(alignment: .center, spacing: 10) {
                    Text(panel.cash ?? "")
                        .font(.system(size: 40, weight: .heavy)).monospacedDigit()
                        .foregroundStyle(Color(hex: "#ffd35c"))
                        .shadow(color: Color(hex: "#ffb52e").opacity(0.6), radius: 9)
                    if panel.showsCombo, let combo = panel.combo {
                        Text(combo).font(.system(size: 26, weight: .heavy)).foregroundStyle(Color(hex: panel.comboClass > 1 ? "#f7c774" : "#8b9a9a"))
                    }
                    Spacer(minLength: 8)
                    Text(panel.clock ?? "").font(.system(size: 24, weight: .heavy)).monospacedDigit()
                        .foregroundStyle(hot ? Color(hex: "#ff8a78") : Color(hex: "#f4efe0"))
                }
                GeometryReader { box in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0x24 / 255.0))
                        Capsule().fill(barColour).frame(width: box.size.width * max(0, min(1, panel.share ?? 0)))
                    }
                }
                .frame(height: 8)
                .padding(.top, 5)
            } else if panel.showsCombo, let combo = panel.combo {
                Text(combo).font(.system(size: 26, weight: .heavy)).foregroundStyle(Color(hex: panel.comboClass > 1 ? "#f7c774" : "#8b9a9a"))
            }
            if !panel.move.isEmpty {
                Text(panel.move).font(.callout).foregroundStyle(Color(hex: "#96f3d1")).lineLimit(1).minimumScaleFactor(0.7)
            }
            if let mood = panel.mood {
                Text(mood).font(.callout).italic().foregroundStyle(Color(hex: "#e9dcc0")).lineLimit(2)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(width: 300)
        .background(Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255).opacity(0.88), in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color(hex: "#ff5a47"), lineWidth: panel.ride && panel.level == .hot ? 2 : 0))
        .accessibilityElement(children: .combine)
    }
}

/// One of the game's small drawings (bumps/faces.mjs: a face or the bump's sign), 24 by 24 units,
/// drawn shape by shape as its SVG text has them; `current` stands for `currentColor`.
struct SVGIcon: View {
    let shapes: [SVGShape]
    var current: Color = .white

    var body: some View {
        Canvas { context, size in
            let k = min(size.width, size.height) / 24
            for shape in shapes {
                var path = Path()
                switch shape.kind {
                case let .circle(cx, cy, r):
                    path.addEllipse(in: CGRect(x: (cx - r) * k, y: (cy - r) * k, width: 2 * r * k, height: 2 * r * k))
                case let .path(ops):
                    for op in ops {
                        switch op {
                        case let .move(x, y): path.move(to: CGPoint(x: x * k, y: y * k))
                        case let .line(x, y): path.addLine(to: CGPoint(x: x * k, y: y * k))
                        case let .cubic(a, b, c, d, x, y):
                            path.addCurve(to: CGPoint(x: x * k, y: y * k), control1: CGPoint(x: a * k, y: b * k), control2: CGPoint(x: c * k, y: d * k))
                        case .close: path.closeSubpath()
                        }
                    }
                }
                if let fill = shape.fill { context.fill(path, with: .color(fill == "currentColor" ? current : Color(hex: fill))) }
                if let stroke = shape.stroke {
                    let style = StrokeStyle(lineWidth: shape.lineWidth * k, lineCap: shape.round ? .round : .butt, lineJoin: shape.round ? .round : .miter)
                    context.stroke(path, with: .color(stroke == "currentColor" ? current : Color(hex: stroke)), style: style)
                }
            }
        }
    }
}

/// The game's bump meter beside the shift's money (bumps/index.js, its #bump-meter): the bump's sign
/// and the cars bumped, the rider's face in its feeling's colour, and the tip left; while the rider
/// gets settled, the deal ("Bumps −$2"). At a bump the change flies up from it.
struct BumpBox: View {
    let box: BumpText
    let drawings: BumpDrawings?
    var fly: BumpAnswer? = nil
    // (the game's colours: the box #142721ed edged #8fb3a55c, its type #f4efe0, the tip #ffd35c, the
    // deal's change #ff9b8c (#8df0a4 for a wild rider), a rising change #8df0a4, a falling one #ff9b8c)
    var body: some View {
        HStack(spacing: 7) {
            if !box.deal {
                HStack(spacing: 3) {
                    if let drawings { SVGIcon(shapes: drawings.signShapes).frame(width: 22, height: 22) }
                    Text("\(box.bumps)")
                }
            }
            if let drawings { SVGIcon(shapes: drawings.face(box.face), current: Color(hex: box.colour)).frame(width: 24, height: 24) }
            if box.deal {
                (Text("Bumps ") + Text(box.what).foregroundStyle(Color(hex: box.wild == true ? "#8df0a4" : "#ff9b8c")))
            } else {
                (Text("Tip ") + Text(box.tip).foregroundStyle(Color(hex: "#ffd35c")))
            }
        }
        .font(.system(size: 17, weight: .semibold)).monospacedDigit()
        .foregroundStyle(Color(hex: "#f4efe0"))
        .padding(.leading, 5).padding(.trailing, 9)
        .frame(height: 30)
        .background(Color(red: 0x14 / 255, green: 0x27 / 255, blue: 0x21 / 255).opacity(0xed / 255.0), in: RoundedRectangle(cornerRadius: 4))
        .overlay(RoundedRectangle(cornerRadius: 4).stroke(Color(hex: "#8fb3a5").opacity(0x5c / 255.0), lineWidth: 1))
        .overlay(alignment: .topTrailing) {
            if let fly, let words = fly.fly {
                Text(words).font(.system(size: 20, weight: .black))
                    .foregroundStyle(Color(hex: fly.up ? "#8df0a4" : "#ff9b8c"))
                    .shadow(color: .black.opacity(0.8), radius: 3, y: 2)
                    .offset(x: -9, y: 30)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(box.label)
    }
}

/// The shift's card when it ends with the cab standing (sticky/index.js endShift, its
/// .sticky-shift-card): "3 fares · 5:00", "Shift total $41" with "New best!" or the best kept, each
/// fare's pay, and Again, Race, Drive free. Driving off puts it away, as the game's does.
struct ShiftCardView: View {
    let card: FareRunCard
    let again: () -> Void
    let race: () -> Void
    let done: () -> Void
    // (the game's colours: the card rgba(15, 26, 29, .95), its small line #f7c774, the best #96f3d1)
    var body: some View {
        VStack(spacing: 8) {
            Text(card.line).font(.callout.weight(.semibold)).textCase(.uppercase).tracking(2).foregroundStyle(Color(hex: "#f7c774"))
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(card.title).font(.system(size: 34, weight: .heavy))
                Text(card.best).font(.title3.weight(.semibold)).foregroundStyle(Color(hex: "#96f3d1"))
            }
            if let fares = card.fares, !fares.isEmpty { Text(fares).font(.title3).foregroundStyle(.secondary) }
            HStack(spacing: 8) {
                Button("Again", action: again).buttonStyle(.borderedProminent)
                Button("Race", action: race)
                Button("Drive free", action: done)
            }
            .padding(.top, 6)
        }
        .padding(22)
        .frame(width: 440)
        .background(Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255).opacity(0.95), in: RoundedRectangle(cornerRadius: 18))
        .accessibilityElement(children: .contain)
    }
}

/// The note at the top a shift ends with while the cab is on the move (sticky/index.js
/// showFinishNote, its #sticky-finish-note): "Shift" small, "Shift total $41" bold, "3 fares · New
/// best!" under it, edged below in gold. It asks nothing and goes by itself.
struct ShiftNoteView: View {
    let note: FareRunText.Note

    var body: some View {
        VStack(spacing: 2) {
            if let kicker = note.kicker { Text(kicker).font(.caption.weight(.semibold)).textCase(.uppercase).tracking(2).foregroundStyle(Color(hex: "#f7c774")) }
            Text(note.title).font(.system(size: 30, weight: .heavy))
            Text(note.line).foregroundStyle(Color(hex: "#e9dcc0"))
        }
        .padding(.horizontal, 24).padding(.top, 10).padding(.bottom, 12)
        .background(Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255).opacity(0.88), in: RoundedRectangle(cornerRadius: 14))
        .overlay(alignment: .bottom) { Rectangle().fill(Color(hex: "#f7c774")).frame(height: 3).padding(.horizontal, 8) }
        .accessibilityElement(children: .combine)
    }
}

/// The game's lively fares over the bonnet (lively-fares/index.js): the passenger's line as a film
/// caption, the tip popping in gold ("+$12.40", "Tip · fare $40.12"), the rating in its dark pill
/// ("★★★★★ Fast!") and the next fare's tag. Nothing moves: the game's own motion is a pop and a
/// bob, and the notes flying off the tip are not drawn.
struct LivelyFare: View {
    let run: FareRunText
    // (the game's colours: #ffd769 the tip and the stars, #6b4a00 the tip's shadow, #fff3cf its
    // small type, the rating's pill rgba(8, 12, 14, .8) edged #f7c774, the next tag #f7c774 on #16272b)
    var body: some View {
        VStack(spacing: 10) {
            if let note = run.note {
                ShiftNoteView(note: note)
            }
            if let tip = run.tip {
                VStack(spacing: 2) {
                    Text(tip.text).font(.system(size: 54, weight: .black)).foregroundStyle(Color(hex: "#ffd769"))
                        .shadow(color: Color(hex: "#6b4a00"), radius: 0, x: 0, y: 4)
                    Text(tip.small).font(.callout.weight(.heavy)).textCase(.uppercase).tracking(3).foregroundStyle(Color(hex: "#fff3cf"))
                }
                .accessibilityElement(children: .combine)
            }
            if let rating = run.rating {
                HStack(spacing: 10) {
                    Text(rating.stars).foregroundStyle(Color(hex: "#ffd769"))
                    Text(rating.word).foregroundStyle(.white)
                }
                .font(.system(size: 30, weight: .black))
                .padding(.horizontal, 18).padding(.vertical, 8)
                .background(Color(red: 8 / 255, green: 12 / 255, blue: 14 / 255).opacity(0.8), in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(hex: "#f7c774"), lineWidth: 2))
                .rotationEffect(.degrees(-3))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(DriveLoop.speech(FareRunText.speech(rating: rating)))
            }
            if let caption = run.caption {
                (Text(caption.who + "  ").bold().foregroundStyle(Color(hex: "#f7c774")) + Text(caption.text))
                    .font(.title3)
                    .multilineTextAlignment(.center)
                    .lineLimit(3)
                    .padding(.horizontal, 18).padding(.vertical, 8)
                    .background(Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255).opacity(0.82), in: RoundedRectangle(cornerRadius: 12))
            }
            if let next = run.next {
                Text(next.text).font(.headline.weight(.black)).textCase(.uppercase).tracking(2)
                    .foregroundStyle(Color(hex: "#16272b"))
                    .padding(.horizontal, 16).padding(.vertical, 7)
                    .background(Capsule().fill(Color(hex: "#f7c774")))
            }
        }
    }
}

// The game's playground (waterfront/playground/index.js), in its words and colours: the card
// rgba(15, 26, 29, .94) edged on top in the kind's colour, its kick in that colour, #d9e0dc its line,
// #a9b6b3 its meta and best, #f8f1df its words; buttons edged #f7c774, the first filled #f7c774 with
// #16272b, each with its key; the medals #f7c774 gold, #cfd8dc silver, #c98a4b bronze; NEW BEST
// #16272b on #96f3d1; the count #f7c774; the run box rgba(15, 26, 29, .88) edged left in the kind's
// colour, its clock #ff7a62 when urgent, its lines #e9dcc0.
private let playgroundInk = Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255)
private let medalColour = ["gold": "#f7c774", "silver": "#cfd8dc", "bronze": "#c98a4b"]

/// The name a playground button's key shows (key-names.mjs holding(): the controller's button with a
/// controller, the keyboard's key with keys; none by touch, as the game hides keys on a touch screen).
func playgroundKey(_ keys: [String?]?, _ device: HintDevice) -> String? {
    device == .touch ? nil : PlaygroundText.keyName(keys, pad: device == .pad)
}

/// A button of the playground's with its key (index.js: `Retry` with its Y or A, `Drive on` with its X
/// or B, `Stop` with its X).
struct PlaygroundButton: View {
    let words: String
    let key: String?
    let go: Bool
    let press: () -> Void
    var body: some View {
        Button(action: press) {
            HStack(spacing: 8) {
                Text(words).fontWeight(go ? .bold : .medium)
                if let key {
                    Text(key).font(.caption.monospaced().weight(.semibold)).padding(.horizontal, 4)
                        .overlay(RoundedRectangle(cornerRadius: 4).stroke(lineWidth: 1)).opacity(0.75)
                }
            }
            .foregroundStyle(go ? Color(hex: "#16272b") : Color(hex: "#f8f1df"))
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(Capsule().fill(go ? Color(hex: "#f7c774") : playgroundInk.opacity(0.9)))
            .overlay(Capsule().stroke(Color(hex: "#f7c774"), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .hoverEffect()
    }
}

/// A marker's offer (index.js #pg-offer, issue 489): one line at the edge, edged in the kind's colour:
/// its letter on a disc of that colour, the kind ("Speed trap") over the goal ("Gold: 110 mph", left
/// out while the cab rolls), and Play with its key. Pinching it plays, as the game's click does.
struct PlaygroundOfferLine: View {
    let offer: PlaygroundText.Offer
    let device: HintDevice
    let play: () -> Void

    var body: some View {
        let tint = Color(hex: offer.colour)
        Button(action: play) {
            HStack(spacing: 9) {
                Text(offer.glyph).font(.system(size: 17, weight: .black)).foregroundStyle(Color(hex: "#12171c"))
                    .frame(width: 32, height: 32).background(Circle().fill(tint))
                VStack(alignment: .leading, spacing: 1) {
                    Text(offer.name).font(.system(size: 16, weight: .heavy)).foregroundStyle(.white)
                    if !offer.rolls {
                        Text(offer.goal).font(.system(size: 12.5, weight: .semibold)).foregroundStyle(Color(hex: "#cfd8dc"))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                let key = playgroundKey(offer.keys, device)
                Text(key.map { "\(offer.play) · \($0)" } ?? offer.play).font(.system(size: 11.5, weight: .heavy))
                    .foregroundStyle(Color(hex: "#12171c")).padding(.horizontal, 9).padding(.vertical, 2)
                    .background(RoundedRectangle(cornerRadius: 9).fill(tint))
            }
            .padding(.leading, 7).padding(.trailing, 10).padding(.vertical, 5)
            .frame(width: 300, alignment: .leading)
            .frame(minHeight: 44)
            .background(Color(red: 12 / 255, green: 16 / 255, blue: 22 / 255).opacity(0.9), in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(tint, lineWidth: 2))
        }
        .buttonStyle(.plain)
        .hoverEffect()
        .accessibilityLabel(PlaygroundText.speech(offer: offer))
    }
}

/// Hold to stop (loops/hold-stop.js): "Hold X to stop" over a bar that fills while the controller's
/// X is held in a run.
struct PlaygroundHoldLine: View {
    let hold: PlaygroundText.Hold

    var body: some View {
        VStack(spacing: 5) {
            Text(hold.words).font(.footnote.weight(.semibold)).foregroundStyle(Color(hex: "#f8f1df"))
            GeometryReader { box in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.white.opacity(0.14))
                    Capsule().fill(Color(hex: "#f7c774")).frame(width: box.size.width * CGFloat(min(max(hold.part, 0), 1)))
                }
            }
            .frame(height: 5)
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .frame(width: 220)
        .background(playgroundInk.opacity(0.88), in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(hold.words)
        .accessibilityValue("\(Int((hold.part * 100).rounded())) %")
    }
}

/// Over the bonnet: a run's result card, the 3, 2, 1 and GO! with the task under it, a passing line,
/// and the arrow to the run's target with its words. Pinching a button presses the game's key for it.
struct PlaygroundOverlay: View {
    let text: PlaygroundText
    let turn: Double?
    let colour: Color
    let device: HintDevice
    let press: (PlaygroundKey) -> Void

    var body: some View {
        VStack(spacing: 12) {
            if let toast = text.toast {
                Text(toast).font(.title3.weight(.semibold)).foregroundStyle(Color(hex: "#f8f1df"))
                    .padding(.horizontal, 18).padding(.vertical, 8)
                    .background(playgroundInk.opacity(0.88), in: RoundedRectangle(cornerRadius: 12))
            }
            if let count = text.count {
                VStack(spacing: 4) {
                    Text(count.text).font(.system(size: 120, weight: .black)).foregroundStyle(Color(hex: "#f7c774"))
                        .shadow(color: .black.opacity(0.6), radius: 12, y: 6)
                    if let task = count.task {
                        let key = playgroundKey(count.keys, device)
                        Text(key.map { "\(task) · \($0)" } ?? task).font(.title3.weight(.bold)).foregroundStyle(Color(hex: "#f8f1df"))
                            .shadow(color: .black.opacity(0.6), radius: 6, y: 3)
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.updatesFrequently)
            } else if let target = text.run?.target, let turn {
                VStack(spacing: 4) {
                    Image(systemName: "location.north.fill").font(.system(size: 44)).foregroundStyle(Color(hex: "#ffd36b"))
                        .rotationEffect(.radians(turn)).shadow(color: .black.opacity(0.6), radius: 4, y: 3)
                    Text(target.words).font(.callout).foregroundStyle(Color(hex: "#f8f1df"))
                        .padding(.horizontal, 10).padding(.vertical, 2)
                        .background(Capsule().fill(playgroundInk.opacity(0.8)))
                }
                .accessibilityElement(children: .combine)
            }
            if let card = text.card {
                PlaygroundCard(card: card, colour: colour, device: device, press: press)
            }
        }
    }
}

/// The result card (index.js end): the thing's name as the kick; the score, the medal or "No medal
/// this time", NEW BEST, the detail and the best line; or why the run ended; Retry and Drive on.
struct PlaygroundCard: View {
    let card: PlaygroundText.Card
    let colour: Color
    let device: HintDevice
    let press: (PlaygroundKey) -> Void

    var body: some View {
        VStack(alignment: .center, spacing: 6) {
            Text(card.kick).font(.caption.weight(.bold)).textCase(.uppercase).tracking(2).foregroundStyle(colour)
            if let score = card.score {
                Text(score).font(.system(size: 54, weight: .heavy)).foregroundStyle(Color(hex: "#f8f1df"))
                if let medal = card.medal {
                    HStack(spacing: 8) {
                        Circle().fill(Color(hex: medalColour[medal] ?? "#f7c774")).frame(width: 26, height: 26)
                            .shadow(color: Color(hex: medalColour[medal] ?? "#f7c774"), radius: 9)
                        Text(medal.capitalized).font(.title3.weight(.bold))
                    }
                } else if let none = card.noMedal {
                    Text(none).foregroundStyle(Color(hex: "#d9e0dc"))
                }
                if card.newBest == true {
                    Text("NEW BEST").font(.callout.weight(.heavy)).tracking(1).foregroundStyle(Color(hex: "#16272b"))
                        .padding(.horizontal, 12).padding(.vertical, 3).background(Capsule().fill(Color(hex: "#96f3d1")))
                }
                if let detail = card.detail { Text(detail).foregroundStyle(Color(hex: "#d9e0dc")) }
                if let best = card.best { Text(best).font(.footnote).foregroundStyle(Color(hex: "#a9b6b3")) }
            } else {
                // (a run that ended without a score: why, its head and the rest)
                if let title = card.title { Text(title).font(.system(size: 27, weight: .heavy)).foregroundStyle(Color(hex: "#f8f1df")) }
                if let detail = card.detail { Text(detail).foregroundStyle(Color(hex: "#d9e0dc")) }
            }
            HStack(spacing: 8) {
                if card.buttons.count > 0 {
                    PlaygroundButton(words: card.buttons[0], key: playgroundKey(card.keys.first, device), go: true) { press(.start) }
                }
                if card.buttons.count > 1 {
                    PlaygroundButton(words: card.buttons[1], key: playgroundKey(card.keys.count > 1 ? card.keys[1] : nil, device), go: false) { press(.later) }
                }
            }
            .padding(.top, 6)
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 16)
        .frame(width: 420, alignment: .center)
        .background(playgroundInk.opacity(0.94), in: RoundedRectangle(cornerRadius: 18))
        .overlay(alignment: .top) { Rectangle().fill(colour).frame(height: 5) }
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .shadow(color: .black.opacity(0.55), radius: 25, y: 14)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(PlaygroundText.speech(card: card))
    }
}

/// The run box (index.js hud: #pg-run): the clock and Stop in a row, then the lines, the kind's gauge
/// and the bar. (The player has just picked the run, so it does not say its name.)
struct PlaygroundRunBox: View {
    let run: PlaygroundText.Run
    let colour: Color
    let device: HintDevice
    let stop: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            Rectangle().fill(colour).frame(width: 5)
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(run.clock).font(.system(size: 30, weight: .bold, design: .monospaced)).monospacedDigit()
                        .foregroundStyle(run.urgent ? Color(hex: "#ff7a62") : Color(hex: "#f8f1df"))
                    Spacer(minLength: 8)
                    PlaygroundButton(words: run.stop, key: playgroundKey(run.keys, device), go: false, press: stop).frame(width: 110).font(.footnote)
                }
                if !run.lines.isEmpty {
                    Text(run.lines.joined(separator: "\n")).font(.footnote).foregroundStyle(Color(hex: "#e9dcc0"))
                }
                if let meter = run.meter {
                    let hot = meter.hot
                    HStack(spacing: 8) {
                        Text(meter.label).frame(minWidth: 64, alignment: .leading)
                        GeometryReader { box in
                            ZStack(alignment: .leading) {
                                Capsule().fill(Color.white.opacity(0.14))
                                Capsule().fill(hot ? Color(hex: "#ff7a62") : Color(hex: meter.tone ?? "#96f3d1"))
                                    .frame(width: box.size.width * CGFloat(min(max(meter.value, 0), 100)) / 100)
                            }
                        }
                        .frame(height: 8)
                    }
                    .font(.caption.weight(hot ? .bold : .regular))
                    .foregroundStyle(hot ? Color(hex: "#ff8a6b") : Color(hex: "#d9e0dc"))
                }
                GeometryReader { box in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0.12))
                        Capsule().fill(colour).frame(width: box.size.width * CGFloat(min(max(run.progress, 0), 100)) / 100)
                    }
                }
                .frame(height: 4)
            }
            .padding(.horizontal, 14).padding(.vertical, 11)
        }
        .frame(width: 300, alignment: .leading)
        .background(playgroundInk.opacity(0.88))
        .clipShape(RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .contain)
    }
}

/// The NOS meter as the game's HUD draws it (hud-boost.js): a rack of four bottles filling as the
/// meter does, and the bottles held past them as a number beside it.
struct NOSMeter: View {
    let pips: Int
    let maxPips: Int
    let rack: Int
    let meter: Double
    let firing: Bool

    var body: some View {
        let held: Double = meter * Double(max(maxPips, 1))
        let split = NOSRack.split(held: held, rack: max(rack, 1))
        let tint: Color = firing ? Color.orange : Color.cyan
        HStack(spacing: 5) {
            Image(systemName: "bolt.fill").foregroundStyle(tint)
            ForEach(Array(split.fills.enumerated()), id: \.offset) { item in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.white.opacity(0.18))
                    Capsule().fill(tint).frame(width: 34 * item.element)
                }
                .frame(width: 34, height: 12)
            }
            if split.more > 0 {
                Text("+\(split.more)").font(.callout.monospacedDigit().weight(.semibold)).foregroundStyle(tint)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("NOS")
        .accessibilityValue("\(pips) of \(maxPips) bursts ready")
    }
}

/// Over the bonnet, ahead of the driver: the count, Go, and the banner at the line.
struct RaceOverlay: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let race = model.hud.race
        ZStack {
            if let show = model.hud.finishShow {
                // the end of a race (finish/index.js): the place large in its colour and what it paid; the
                // race's own line and the note wait until it has gone
                FinishPlaceView(show: show, still: model.reduceMotion).id(show.serial)
            } else if let card = model.hud.raceCard {
                // a course race's result (race/index.js race-card, on the right, and the list after a race, race-end/view.js, on the
                // left): what it paid and what next, until the card goes by itself or is closed with the list
                ZStack {
                    if let list = model.hud.raceEnd {
                        RaceEndListView(list: list, device: model.hud.keysFor) { model.send(.raceEndPick($0)) }
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    }
                    RaceResultCardView(card: card, left: model.hud.raceCardLeft ?? 0, device: model.hud.keysFor) { model.send(.raceEndPick($0)) }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                }
            } else if race == nil, let card = model.hud.runCard {
                // the loop's card after the getaway (sticky showRunCard): its clock or Caught, its stars and rows, its buttons
                RunCardView(card: card, focus: model.hud.runCardFocus, device: model.hud.keysFor) { model.send(.runCardPress($0)) }
            } else if race == nil, let list = model.hud.raceEnd {
                // the list after a race (race-end/view.js), on the left: after the opening race the getaway lit and counting down
                RaceEndListView(list: list, device: model.hud.keysFor) { model.send(.raceEndPick($0)) }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else if race == nil, let getaway = model.hud.getaway {
                // the getaway (missions/hud.js): its start card in the middle, then the box at the top left
                if getaway.carding, let card = getaway.card {
                    MissionCardView(card: card).frame(maxHeight: .infinity, alignment: .top).padding(.top, 40)
                } else {
                    MissionBoxView(view: getaway).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                }
            } else if let count = race?.count {
                Text(count)
                    .font(.system(size: 150, weight: .heavy, design: .rounded))
                    .foregroundStyle(race?.go == true ? Color.green : Color.white)
                    .shadow(color: .black.opacity(0.6), radius: 8)
                    .accessibilityAddTraits(.updatesFrequently)
            } else if let banner = race?.banner {
                Text(banner)
                    .font(.system(size: 54, weight: .bold, design: .rounded))
                    .padding(.horizontal, 30).padding(.vertical, 16)
                    .glassBackgroundEffect()
            } else if race == nil, let note = model.hud.finishNote {
                // the opening run paid at its line, the park ride booked: the game's note, which asks nothing
                FinishNoteView(note: note)
            } else if race == nil, let ground = model.hud.playground, ground.card != nil || ground.count != nil || ground.toast != nil || ground.run?.target != nil {
                // the game's playground: a run's result, the 3, 2, 1, a passing line, the arrow to the target
                PlaygroundOverlay(text: ground, turn: model.hud.playgroundTurn, colour: Color(hex: model.playgroundColours[ground.card?.kind ?? ground.run?.kind ?? ""] ?? "#f7c774"),
                                  device: model.hud.keysFor) { model.send(.playground($0)) }
            } else if race == nil, let card = model.hud.shiftCard {
                // a shift over with the cab standing: the game's card, its Again, Race and Drive free
                ShiftCardView(card: card, again: { model.send(.shiftAgain) },
                              race: { model.choice = .race; model.send(.start(model.nextPlan())) },
                              done: { model.send(.shiftDone) })
            } else if race == nil, let run = model.hud.fareRun {
                // a shift's fare: the passenger's line, the tip, the rating, the next fare's tag
                LivelyFare(run: run)
            }
        }
        // (the free-roam flow's card on the right, as the game's HUD has it in its right column, while no race or its result stands there)
        .overlay(alignment: .topTrailing) {
            if race == nil, model.hud.raceCard == nil, let card = model.hud.flow {
                FlowCardView(card: card, still: model.reduceMotion)
            }
        }
        // (the game's note at the top left, as its HUD has it, or under a list or card that stands there; it comes in from the
        // left, at once with Reduce Motion, and slides away left as it goes: hud-notes/index.js CSS)
        .overlay(alignment: model.hud.raceEnd != nil || model.hud.getaway != nil || model.hud.runCard != nil ? .bottomLeading : .topLeading) {
            ZStack(alignment: .topLeading) {
                // (one thing of the left column at a time, the core's call: loops/hud.js arrange with front.mjs's order)
                if model.hud.loopsFront == .note, let note = model.hud.note {
                    HudNoteView(note: note)
                        .id(note.seq)
                        .transition(.asymmetric(insertion: model.reduceMotion ? .identity : .opacity.combined(with: .offset(x: -HudNote.Timing.arriveFrom * 1.45)),
                                                removal: .opacity.combined(with: .offset(x: -HudNote.Timing.leaveTo * 1.45))))
                } else if model.hud.loopsFront == .request, let request = model.hud.request, model.hud.raceEnd == nil, model.hud.getaway == nil, model.hud.runCard == nil {
                    // (the rider's request in the same place, the left column's card (fare-requests/card.js, order 12): one thing at a
                    // time there (loops/front.mjs arrange: a note goes before it, and it comes back by itself when the note has gone),
                    // and nothing of the column while a card of the game's stands (loops/hud.js `.card .loops-col>*`))
                    RequestCardView(card: request, still: model.reduceMotion)
                        .transition(.opacity)
                } else if model.hud.loopsFront == .bigTip, let tip = model.hud.bigTip {
                    // (the big tipper's card in the same place (big-tipper/card.js, order 9): what the rider does at the drop-off, so
                    // it shows under the fare run's end card too; it holds the notes back while it stands (front.mjs `hands`), and
                    // each step comes in by itself and goes at once, as card.js's)
                    BigTipCardView(card: tip, still: model.reduceMotion)
                        .transition(.identity)
                } else if model.hud.loopsFront == .gigs, let gig = model.hud.gigs, model.hud.raceEnd == nil, model.hud.getaway == nil, model.hud.runCard == nil {
                    // (the gigs' one line in the same place (gigs/tracker.js, order 10): the last of the column's things, but a paid
                    // line goes before a note (front.mjs `with: 'paid', hands`); it waits behind another thing and its time runs only
                    // on the screen, the core's call; it comes and goes at once, as the page's `.one` shows and hides it)
                    GigsLineView(line: gig, still: model.reduceMotion)
                        .transition(.identity)
                }
            }
            .animation(.easeOut(duration: HudNote.Timing.arrive), value: model.hud.note?.seq)
        }
        // (the getaway's words in the middle over whatever shows: hud.js .flash, a result's higher up)
        .overlay(alignment: .top) {
            if let flash = model.hud.missionFlash {
                MissionFlashView(flash: flash, still: model.reduceMotion).id(flash.serial).padding(.top, flash.end ? 30 : 90)
            }
        }
        // (tall enough for the playground's result card with its medal, best line and buttons)
        .frame(width: 720, height: 380)
    }
}

/// The end of a race's place (finish/index.js #finish-show): the place large in its colour, its suffix
/// raised, a dark drop under it and a glow of its colour round it, and what it paid under it in white.
/// It lands from 2.6 times its size and the money rises in after it, unless Reduce Motion (the game's
/// `if (!still?.matches)`); the whole fades at its end (FinishShow's timings, from the game's). The HUD
/// says it ten times a second; the view moves it each frame on its own clock from when it came.
struct FinishPlaceView: View {
    let show: FinishShow
    let still: Bool
    @State private var came = Date()

    var body: some View {
        TimelineView(.animation) { context in
            let look = moment(context.date)
            let place = look.placeLook(still: still), pay = look.payLook(still: still)
            let colour = Color(hex: show.color)
            VStack(spacing: 6) {
                // (`font: 900 ...; letter-spacing: -.04em`, the suffix `.42em`, raised)
                (Text(show.number).font(.system(size: 170, weight: .black)).kerning(-6.8)
                 + Text(show.suffix).font(.system(size: 71, weight: .black)).baselineOffset(76))
                    .foregroundStyle(colour)
                    .shadow(color: .black.opacity(0.35), radius: 0, x: 0, y: 6)
                    .shadow(color: colour.opacity(0.55), radius: 22)
                    .scaleEffect(place.scale)
                    .opacity(place.opacity)
                if !show.pay.isEmpty {
                    Text(show.pay)
                        .font(.system(size: 44, weight: .heavy)).monospacedDigit()
                        .foregroundStyle(.white)
                        .shadow(color: .black.opacity(0.7), radius: 6, x: 0, y: 3)
                        .offset(y: pay.drop)
                        .opacity(pay.opacity)
                }
            }
            .opacity(look.opacity)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([show.number + show.suffix, show.pay].filter { !$0.isEmpty }.joined(separator: ", "))
        .accessibilityAddTraits(.isStaticText)
    }

    /// The show as it stands now: the drive's own count, or the time since it came, whichever is further.
    private func moment(_ now: Date) -> FinishShow {
        var s = show
        s.elapsed = min(show.seconds, max(show.elapsed, now.timeIntervalSince(came)))
        return s
    }
}

/// The game's note when the opening run pays at its line (sticky/index.js showFinishNote, its
/// #sticky-finish-note: the course's name small, the title bold, the place and time, and what to do
/// now in italics). It asks nothing and goes by itself.
struct FinishNoteView: View {
    let note: FinishNote

    var body: some View {
        VStack(spacing: 4) {
            if !note.course.isEmpty { Text(note.course).font(.callout).foregroundStyle(.secondary) }
            Text(note.title).font(.system(size: 44, weight: .bold, design: .rounded))
            if !note.line.isEmpty { Text(note.line).font(.title2).monospacedDigit() }
            if !note.instruction.isEmpty { Text(note.instruction).font(.title3).italic().foregroundStyle(.secondary) }
        }
        .padding(.horizontal, 30).padding(.vertical, 16)
        .glassBackgroundEffect()
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }
}

/// Shown in front of the player when paused or at the finish.
struct PauseMenu: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismissImmersiveSpace) private var dismissImmersiveSpace
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if let list = model.courseList {
                // the game's course list (race/field-game.js createCourseMenu): nearest start first
                CourseListView(list: list)
            } else if model.phase == .finished, let card = model.raceCard {
                // a stake race's result card, in the web game's words (race/index.js race-card)
                StakeCard(card: card)
            } else if model.phase == .finished, let result = model.raceResult {
                // the race's result, in the web game's words
                Text(result.title).font(.extraLargeTitle2)
                Text([result.clock, result.banner].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.title3).foregroundStyle(.secondary)
                if let rows = model.hud.race?.rows, !rows.isEmpty {
                    Standings(rows: rows)
                }
                if let shift = model.shiftSummary {
                    // the park ride the paid line booked, set down and paid: what it took, and the wallet
                    Text(shift.line).font(.title2)
                    Text("\(shift.label): \(shift.total)").font(.title3).foregroundStyle(.secondary)
                }
            } else if model.phase == .finished, let shift = model.shiftSummary {
                // the shift's end: the game's fare run's card (sticky/index.js endShift: "2 fares ·
                // 6:40", "Shift total $153" with "New best!" or the best kept, each fare's pay), then what
                // the shift took and the wallet as the game's shift meter words it
                if let card = shift.run {
                    Text(card.line).font(.callout.weight(.semibold)).textCase(.uppercase).tracking(2).foregroundStyle(Color(hex: "#f7c774"))
                    HStack(alignment: .firstTextBaseline, spacing: 14) {
                        Text(card.title).font(.extraLargeTitle2)
                        Text(card.best).font(.title3.weight(.semibold)).foregroundStyle(Color(hex: "#96f3d1"))
                    }
                    if let fares = card.fares, !fares.isEmpty { Text(fares).font(.title3).foregroundStyle(.secondary) }
                } else {
                    Text(model.drive.finishName).font(.extraLargeTitle2)
                }
                Text(shift.line).font(.title2)
                Text("\(shift.label): \(shift.total)").font(.title3).foregroundStyle(.secondary)
            } else {
                Text(model.phase == .finished ? model.drive.finishName : "Paused").font(.extraLargeTitle2)
                if model.phase == .finished {
                    Text("Drive complete: \(model.drive.name).").font(.title3).foregroundStyle(.secondary)
                }
            }
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 14) {
                    if model.phase != .finished {
                        Button { model.send(.resume) } label: { Label("Resume", systemImage: "play.fill").frame(minWidth: 150) }
                            .buttonStyle(.borderedProminent)
                    }
                    if let course = model.raceCourse {
                        // (the course list's pick again, a fresh grid draw: the stake race on that course)
                        Button { model.courseList = nil; model.send(.start(model.coursePlan(course))) } label: {
                            Label("Race again", systemImage: "arrow.counterclockwise").frame(minWidth: 150)
                        }
                    } else {
                        Button { model.courseList = nil; model.send(.start(model.nextPlan())) } label: {
                            Label(model.choice == .race ? "Race from the grid" : model.choice == .shift ? "New shift" : "Drive again", systemImage: "arrow.counterclockwise").frame(minWidth: 150)
                        }
                    }
                    // the game's Start race: its course list (race/index.js startPress: only with no race
                    // on, and closed while a fare is in hand); at the finish the drive is over
                    if coursesOffered {
                        Button {
                            if model.courseList == nil { model.coursesAsked = true } else { model.courseList = nil }
                        } label: { Label(model.courseList == nil ? "Courses" : "Close courses", systemImage: "flag.checkered").frame(minWidth: 150) }
                    }
                }
                HStack(spacing: 14) {
                    Button { model.send(.recenter) } label: { Label("Recenter", systemImage: "scope").frame(minWidth: 130) }
                    // the game's options menu's Garage and shop (progress/index.js): the menu goes and the
                    // garage opens over the drive; not while a race is on
                    if model.phase != .finished, model.hud.race == nil, model.hud.loadout != nil {
                        Button { model.send(.openGarage(nil)) } label: { Label("Garage and shop", systemImage: "wrench.and.screwdriver").frame(minWidth: 150) }
                    }
                    Button(role: .destructive) {
                        Task {
                            openWindow(id: AppModel.launcherID)
                            await dismissImmersiveSpace()
                        }
                    } label: { Label("End drive", systemImage: "xmark").frame(minWidth: 130) }
                }
            }
            .controlSize(.large)
            SettingsForm()
        }
        .padding(32)
        .frame(width: 820)
        .glassBackgroundEffect()
        .onChange(of: coursesOffered) { _, offered in
            if !offered { model.courseList = nil }
        }
    }

    /// The course list is offered with no race on and no fare in hand (race/index.js startPress:
    /// `state.phase !== 'idle'` and main.js raceBlocked's 'fare'), or once the drive is over.
    private var coursesOffered: Bool {
        if model.phase == .finished { return true }
        return model.hud.race == nil && model.hud.fare?.arrow == nil
    }
}

/// The game's course list (race/field-game.js createCourseMenu): its title, then each course nearest
/// start first, its number, name, length, laps and streets, and how far its start is. A pick races
/// for the stake there: $1,000 on Dax and the purse by place, from its grid.
struct CourseListView: View {
    @Environment(AppModel.self) private var model
    let list: CourseList

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(list.title).font(.title.weight(.bold))
            ForEach(Array(list.items.enumerated()), id: \.offset) { i, item in
                Button {
                    model.courseList = nil
                    model.send(.start(model.coursePlan(item.id)))
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("\(i + 1). \(item.name)").font(.title3.weight(.bold))
                        Text(item.line).font(.callout).foregroundStyle(.secondary)
                        // (the nearest in the game's yellow, the rest in its slate)
                        Text(item.away).font(.callout).foregroundStyle(i == 0 ? Color(hex: "#ffd23a") : Color(hex: "#9fb3c8"))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.bordered)
                .accessibilityLabel("\(item.name), \(item.line), \(item.away)")
            }
            Text("$1,000 on Dax · the purse by place").font(.callout).foregroundStyle(.secondary)
        }
        .frame(width: 560, alignment: .leading)
    }
}

/// A stake race's result card in the game's words (race/index.js race-card): "2nd OF 8", the course
/// and who pays whom, then its rows (the time, the gap, the drift, the boost, the stake, the purse,
/// the wallet, the field in the order it finished, the garage's lines).
struct StakeCard: View {
    let card: RaceCard

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(card.title).font(.extraLargeTitle2)
            Text(card.text).font(.title3).foregroundStyle(card.won ? Color(hex: "#96f3d1") : Color(hex: "#f7c774"))
            Grid(alignment: .leading, horizontalSpacing: 18, verticalSpacing: 3) {
                ForEach(Array(card.rows.enumerated()), id: \.offset) { _, row in
                    GridRow {
                        Text(row.first ?? "").foregroundStyle(.secondary)
                        Text(row.dropFirst().joined(separator: " ")).monospacedDigit()
                    }
                }
            }
            .font(.callout)
        }
        .frame(width: 560, alignment: .leading)
    }
}

/// The field's order at the line: place, the driver's colour and name, and the gap to the leader.
struct Standings: View {
    let rows: [RaceText.Row]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                HStack(spacing: 10) {
                    Text("\(i + 1)").monospacedDigit().frame(width: 24, alignment: .trailing)
                    RoundedRectangle(cornerRadius: 3).fill(Color(hex: row.colour)).frame(width: 12, height: 12)
                    Text(row.name + (row.done ? " ✓" : "")).fontWeight(row.player ? .bold : .regular)
                    Spacer(minLength: 20)
                    Text(row.gap).monospacedDigit().foregroundStyle(.secondary)
                }
                .foregroundStyle(row.player ? Color.yellow : Color.primary)
            }
        }
        .font(.title3)
        .frame(width: 360)
    }
}

extension Color {
    /// "#rrggbb" as the web game writes colours.
    init(hex: String) {
        let v = UInt32(hex.dropFirst(hex.hasPrefix("#") ? 1 : 0), radix: 16) ?? 0xffffff
        self.init(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
    }
}

/// While the city loads.
struct LoadingCard: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        VStack(spacing: 12) {
            ProgressView()
            Text(model.status.isEmpty ? "Loading the waterfront…" : model.status).font(.title2)
        }
        .padding(30)
        .glassBackgroundEffect()
    }
}
