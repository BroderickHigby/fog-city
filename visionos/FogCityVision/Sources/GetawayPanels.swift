import SwiftUI
import FogCityDriveKit

// The getaway's words on the screen, as the web game draws them: missions/hud.js (the start card, the box
// with the goal, the bag and the hunters' signs, the words in the middle), race-end/view.js (the list after
// the opening race, "What next?") and sticky/index.js showRunCard (the loop's card). Colours and sizes are
// the game's CSS (missions/hud.js CSS, waterfront/style.css #race-end-choice, sticky/index.js .sticky-card).
// The mission's icon and the hunters' car signs (icons.mjs, hud.js CAR: SVG paths with arcs) are drawn as the
// system's car symbol.

/// The words in the middle (hud.js say): they slam in from 2.1 times their size, stand and go, in their
/// colour, a result's higher up. The HUD hands the word ten times a second with how long it had shown;
/// the view moves it each frame on its own clock from when it came (the drive's count, or the time since
/// it came, whichever is further, as the finish's place). With Reduce Motion it only fades.
struct MissionFlashView: View {
    let flash: MissionFlash
    let still: Bool
    @State private var came = Date()

    var body: some View {
        TimelineView(.animation) { context in
            let now = min(flash.seconds, max(flash.elapsed, context.date.timeIntervalSince(came)))
            let look = { () -> (opacity: Double, scale: Double) in
                var at = flash
                at.elapsed = now
                return at.look()
            }()
            Text(flash.text)
                .font(.system(size: 46, weight: .black).italic())
                .tracking(-0.9)
                .foregroundStyle(Color(hex: flash.color))
                .shadow(color: .black.opacity(0.45), radius: 0, y: 3)
                .shadow(color: .black.opacity(0.6), radius: 11, y: 6)
                .lineLimit(1)
                .scaleEffect(still ? 1 : look.scale)
                .opacity(look.opacity)
        }
        .accessibilityHidden(true)
    }
}

/// The start card (hud.js card): the mission's colour round its icon, its name small and its goal large.
struct MissionCardView: View {
    let card: GetawayView.Card

    var body: some View {
        let k = Color(hex: card.color)
        HStack(spacing: 18) {
            Image(systemName: "car.side.fill")
                .font(.system(size: 38, weight: .bold))
                .foregroundStyle(Color(hex: "#10151b"))
                .frame(width: 84, height: 84)
                .background(Circle().fill(k))
            VStack(alignment: .leading, spacing: 3) {
                Text(card.name).font(.system(size: 14, weight: .heavy)).tracking(1.4).textCase(.uppercase).foregroundStyle(k)
                Text(card.goal).font(.system(size: 38, weight: .black)).tracking(-0.8).lineLimit(2).minimumScaleFactor(0.6)
            }
        }
        .padding(.leading, 18).padding(.trailing, 26).padding(.vertical, 16)
        .background(Color(red: 12 / 255, green: 16 / 255, blue: 22 / 255).opacity(0.92), in: RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).strokeBorder(k, lineWidth: 3))
        .accessibilityElement(children: .combine)
    }
}

/// The box while the mission runs (hud.js .box): its icon, the goal, under it the bag's money and the
/// hunters' signs (red after you, grey next, gold blind, green out), and the bag's bar, red when low.
struct MissionBoxView: View {
    let view: GetawayView

    var body: some View {
        let k = Color(hex: view.card?.color ?? "#ff4f8b")
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: "car.side.fill")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(Color(hex: "#10151b"))
                    .frame(width: 36, height: 36)
                    .background(Circle().fill(k))
                VStack(alignment: .leading, spacing: 2) {
                    if !view.goal.isEmpty { Text(view.goal).font(.system(size: 20, weight: .heavy)).lineLimit(2) }
                    HStack(spacing: 10) {
                        if !view.live.isEmpty { Text(view.live).font(.system(size: 14, weight: .bold)).monospacedDigit().foregroundStyle(Color(hex: "#dfe7ea")) }
                        if !view.signs.isEmpty {
                            HStack(spacing: 4) {
                                ForEach(Array(view.signs.enumerated()), id: \.offset) { _, sign in
                                    Image(systemName: "car.side.fill")
                                        .font(.system(size: 13))
                                        .foregroundStyle(Color(hex: MissionBoxView.signColour[sign] ?? "#ff5a4d"))
                                        .opacity(sign == "next" ? 0.7 : 1)
                                }
                            }
                        }
                    }
                }
            }
            if let bar = view.bar {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0.16))
                        Capsule().fill(view.hot ? Color(hex: "#ff4a38") : k).frame(width: geo.size.width * min(max(bar, 0), 1))
                    }
                }
                .frame(height: 7)
                .padding(.top, 7).padding(.trailing, 4)
            }
        }
        .padding(.leading, 10).padding(.trailing, 10).padding(.vertical, 8)
        .frame(minWidth: 230, maxWidth: 360, alignment: .leading)
        .background(Color(red: 12 / 255, green: 16 / 255, blue: 22 / 255).opacity(0.86), in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(k, lineWidth: 2))
        .accessibilityElement(children: .combine)
        .accessibilityLabel([view.goal, view.live].filter { !$0.isEmpty }.joined(separator: ", "))
    }

    static let signColour = ["": "#ff5a4d", "next": "#6d7680", "blind": "#f7c774", "out": "#63d68f"]
}

/// The list after the opening race (race-end/view.js): "What next?" and ×, its rows under their group's
/// heading, the lit one edged in gold with its count, the controls at the foot. A row looked at and pinched
/// takes it; × closes it and the drive goes on.
struct RaceEndListView: View {
    let list: RaceEndList
    let device: HintDevice
    let pick: (String) -> Void

    private static let gold = Color(hex: "#f7c774"), pink = Color(hex: "#d4127a")

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("What next?").font(.system(size: 17, weight: .bold))
                Spacer()
                Button { pick("drive") } label: { Text("×").font(.system(size: 24)) }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Close and drive on")
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(list.rows) { row in
                        if let heading = row.heading {
                            Text(heading).font(.system(size: 11, weight: .semibold)).foregroundStyle(Color(hex: "#c3d1c2")).padding(.top, 6)
                        }
                        let lit = row.id == list.lit
                        Button { pick(row.id) } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack {
                                    Text(row.label).font(.system(size: 13, weight: .semibold))
                                    Spacer()
                                    if lit, let left = list.left { Text("\(Int(max(0, left).rounded(.up))) s").foregroundStyle(RaceEndListView.gold) }
                                }
                                if !row.note.isEmpty { Text(row.note).font(.system(size: 11.5)).foregroundStyle(Color(hex: "#d6cdb8")) }
                            }
                            .padding(.horizontal, 9).padding(.vertical, 6)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color(hex: lit ? "#3f1c32" : "#2a1222"), in: RoundedRectangle(cornerRadius: 4))
                            .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(lit ? RaceEndListView.gold : RaceEndListView.pink.opacity(0.33), lineWidth: lit ? 2 : 1))
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(lit ? .isSelected : [])
                    }
                }
            }
            if device == .pad {
                Text("D-pad choose · A go · B close").font(.system(size: 11, weight: .bold)).foregroundStyle(Color(hex: "#fff4d7").opacity(0.8))
            }
        }
        .foregroundStyle(Color(hex: "#fff4d7"))
        .padding(.leading, 12).padding(.trailing, 6).padding(.vertical, 10)
        .frame(width: 300, alignment: .leading)
        .frame(maxHeight: 360)
        .background(Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255).opacity(0.87), in: RoundedRectangle(cornerRadius: 6))
        .overlay(alignment: .leading) { Rectangle().fill(RaceEndListView.pink).frame(width: 3) }
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("What to do next")
    }
}

/// The loop's card (sticky showRunCard): the run's clock or "Caught" with "New best", its three stars and
/// the next one's line, the rows (the race, the getaway, the best), the buttons ("Try again" when caught,
/// "Race again", "Keep driving"), the one with the controller's focus ringed.
struct RunCardView: View {
    let card: RunCard
    let focus: Int
    let device: HintDevice
    let press: (String) -> Void

    private static let gold = Color(hex: "#f7c774")

    var body: some View {
        VStack(spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(card.title).font(.system(size: 34, weight: .heavy))
                if !card.best.isEmpty { Text(card.best).font(.system(size: 16, weight: .semibold)).foregroundStyle(Color(hex: "#96f3d1")) }
            }
            HStack(spacing: 4) {
                ForEach(0..<max(card.stars.count, 3), id: \.self) { i in
                    Text("★").foregroundStyle(i < card.starCount ? RunCardView.gold : Color(hex: "#46575a"))
                }
            }
            .font(.system(size: 30))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(card.starCount) of 3 stars")
            if let next = card.next { Text(next).font(.system(size: 13)).foregroundStyle(Color(hex: "#cdbf9f")) }
            VStack(spacing: 0) {
                ForEach(Array(card.rows.enumerated()), id: \.offset) { _, row in
                    HStack {
                        Text(row.first ?? "")
                        Spacer()
                        Text(row.count > 1 ? row[1] : "").bold()
                    }
                    .padding(.horizontal, 8).padding(.vertical, 4)
                }
            }
            .padding(.vertical, 6)
            HStack(spacing: 8) {
                ForEach(Array(card.buttons.enumerated()), id: \.offset) { i, id in
                    let main = i == 0
                    Button { press(id) } label: {
                        Text(card.word(id)).font(.system(size: 16, weight: .bold)).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .tint(main ? RunCardView.gold : nil)
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color.white, lineWidth: device == .pad && i == focus ? 2 : 0))
                }
            }
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 22).padding(.top, 22).padding(.bottom, 18)
        .frame(width: 440)
        .background(Color(red: 15 / 255, green: 26 / 255, blue: 29 / 255).opacity(0.95), in: RoundedRectangle(cornerRadius: 18))
        .shadow(color: .black.opacity(0.55), radius: 25, y: 14)
        .accessibilityElement(children: .contain)
    }
}
