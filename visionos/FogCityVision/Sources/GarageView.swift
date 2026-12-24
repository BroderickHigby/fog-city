import SwiftUI
import FogCityDriveKit

/// The game's garage and shop (waterfront/progress/garage-view.js), in front of the driver while it
/// is open: the balance, the cars, the tabs (Paint, Horn, Upgrades, Rivals), the catalogue's tiles
/// with their prices or "In use", the picked thing's detail with its button (Buy, Use) and a horn's
/// Play once, the closed shop while the race debt stands, the rivals' cards, and the toast. All of
/// it is the game's words and the game's rules from the drive core (DriveCore.garageText); a pinch
/// presses a button by its id, and a controller walks them as the game's pad does (the d-pad, LB
/// and RB for the tabs, A, B), the focused one outlined. The paint shows on the cab and on the
/// turntable beside this card.
struct GarageCard: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let text = model.hud.garage {
            GarageScreen(text: text) { model.send(.garagePress($0)) }
        }
    }
}

struct GarageScreen: View {
    let text: GarageText
    let press: (String) -> Void

    private func focused(_ id: String) -> Bool { text.focus == id }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            header
            HStack(spacing: 10) {
                ForEach(text.cars, id: \.id) { car in
                    GarageButton(id: GarageText.carButton(car.id), focus: text.focus, press: press) {
                        HStack(spacing: 8) {
                            Circle().fill(Color(hex: car.paint)).frame(width: 14, height: 14)
                            Text(car.label)
                        }
                    }
                    .opacity(car.onView ? 1 : 0.7)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(text.label.title).font(.callout).foregroundStyle(.secondary)
                    Text(text.label.line).font(.headline)
                }
            }
            HStack(spacing: 8) {
                ForEach(text.tabs, id: \.id) { tab in
                    GarageButton(id: GarageText.tabButton(tab.id), focus: text.focus, prominent: tab.on, press: press) {
                        Text(tab.label).frame(minWidth: 110)
                    }
                    .accessibilityAddTraits(tab.on ? .isSelected : [])
                }
            }
            HStack(alignment: .top, spacing: 20) {
                Group {
                    if let closed = text.closedCard {
                        ClosedShop(card: closed, focus: text.focus, press: press)
                    } else if text.tab == "rivals" {
                        RivalCards(rivals: text.rivals)
                    } else {
                        tiles
                    }
                }
                .frame(width: 600, alignment: .topLeading)
                detail.frame(maxWidth: .infinity, alignment: .topLeading)
            }
            if let next = text.next {
                Text(next).font(.callout).foregroundStyle(.secondary)
            }
        }
        .padding(28)
        .frame(width: 1020)
        .glassBackgroundEffect()
        .overlay(alignment: .top) {
            if let toast = text.toast {
                Text(toast)
                    .font(.title3.weight(.semibold))
                    .padding(.horizontal, 22).padding(.vertical, 10)
                    .background(.thinMaterial, in: Capsule())
                    .offset(y: -24)
                    .accessibilityAddTraits(.updatesFrequently)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Garage and shop")
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline, spacing: 14) {
            GarageButton(id: "back", focus: text.focus, press: press) { Text(text.back) }
            Text(text.title).font(.extraLargeTitle2)
            Text(text.place).font(.title3).foregroundStyle(.secondary)
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(text.balanceLabel).font(.callout).foregroundStyle(.secondary)
                Text(text.balanceText).font(.title2.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(text.debt ? Color(hex: "#ff8a7a") : Color.primary)
            }
            .accessibilityElement(children: .combine)
        }
    }

    private var tiles: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            ForEach(text.items, id: \.id) { item in
                GarageTile(item: item, focused: focused(GarageText.itemButton(item.id))) { press(GarageText.itemButton(item.id)) }
            }
        }
    }

    @ViewBuilder private var detail: some View {
        if let d = text.detail {
            VStack(alignment: .leading, spacing: 12) {
                if let title = d.title { Text(title).font(.title.weight(.semibold)) }
                ForEach(Array(d.lines.enumerated()), id: \.offset) { _, line in
                    Text(line).font(.body).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
                if let main = d.main {
                    GarageButton(id: "main", focus: text.focus, prominent: main.kind == "buy" || main.kind == "use", press: press) {
                        Text(main.label).frame(minWidth: 200)
                    }
                    .disabled(!main.enabled)
                    if let reason = main.reason { Text(reason).font(.callout).foregroundStyle(.secondary) }
                }
                if let play = d.play {
                    GarageButton(id: "play", focus: text.focus, press: press) { Text(play) }
                }
            }
        }
    }
}

/// A button on the garage screen: pressed by a pinch (its id to the drive), outlined while a
/// controller's focus is on it.
struct GarageButton<Label: View>: View {
    let id: String
    let focus: String?
    var prominent = false
    let press: (String) -> Void
    @ViewBuilder let label: () -> Label

    var body: some View {
        let button = Button { press(id) } label: { label() }
        Group {
            if prominent { button.buttonStyle(.borderedProminent) } else { button.buttonStyle(.bordered) }
        }
        .overlay {
            if focus == id {
                Capsule().strokeBorder(Color(hex: "#46c8ff"), lineWidth: 3).allowsHitTesting(false)
            }
        }
    }
}

/// A tile in the list (garage-view.js render): the swatch, the horn or the upgrade's sign, the name
/// and its price or state.
struct GarageTile: View {
    let item: GarageText.Item
    let focused: Bool
    let press: () -> Void

    var body: some View {
        Button(action: press) {
            VStack(alignment: .leading, spacing: 8) {
                swatch.frame(height: 54)
                Text(item.name).font(.headline).lineLimit(2).multilineTextAlignment(.leading)
                Text(item.status).font(.callout).foregroundStyle(item.using ? Color(hex: "#96f3d1") : Color.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
        }
        .buttonStyle(.plain)
        .background(RoundedRectangle(cornerRadius: 16).fill(item.selected ? Color.white.opacity(0.18) : Color.white.opacity(0.06)))
        .overlay {
            RoundedRectangle(cornerRadius: 16).strokeBorder(focused ? Color(hex: "#46c8ff") : Color.clear, lineWidth: 3)
        }
        .hoverEffect()
        .accessibilityLabel(item.name)
        .accessibilityValue(item.status)
        .accessibilityHint(item.about)
    }

    @ViewBuilder private var swatch: some View {
        switch item.kind {
        case "paint":
            if let top = item.top {
                VStack(spacing: 0) { Color(hex: top); Color(hex: item.colour ?? "#f2b51d") }.clipShape(RoundedRectangle(cornerRadius: 10))
            } else {
                RoundedRectangle(cornerRadius: 10).fill(Color(hex: item.colour ?? "#f2b51d"))
            }
        case "horn":
            Image(systemName: item.loop == false ? "music.note" : "speaker.wave.2.fill").font(.title)
        default:
            Text(item.icon ?? "").font(.title2.weight(.semibold)).monospaced()
        }
    }
}

/// The closed shop (shop-view.js renderClosed): the debt, why, and the way to pay it off.
struct ClosedShop: View {
    let card: GarageText.ClosedCard
    let focus: String?
    let press: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(card.amount).font(.extraLargeTitle2).foregroundStyle(Color(hex: "#ff8a7a")).monospacedDigit()
            Text(card.title).font(.title2.weight(.semibold))
            Text(card.why).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 12) {
                ForEach(Array(card.buttons.enumerated()), id: \.offset) { i, label in
                    GarageButton(id: i == 0 ? "fares" : "race", focus: focus, prominent: i == 0, press: press) { Text(label) }
                }
            }
        }
    }
}

/// The rivals' cards (story-view.js renderRivals): each one's colour, name and style, the beats so
/// far, their line, the prize, and a rematch's course once they ask.
struct RivalCards: View {
    let rivals: [GarageText.Rival]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(rivals, id: \.id) { r in
                    HStack(alignment: .top, spacing: 12) {
                        Circle().fill(Color(hex: r.paint)).frame(width: 18, height: 18).padding(.top, 4)
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(alignment: .firstTextBaseline) {
                                Text(r.name).font(.headline)
                                Text(r.style).font(.callout).foregroundStyle(.secondary)
                                Spacer()
                                Text(r.meter).font(.callout.weight(.semibold)).foregroundStyle(r.won ? Color(hex: "#96f3d1") : Color.secondary)
                            }
                            Text(r.line).font(.callout)
                            if let prize = r.prize { Text(prize).font(.caption).foregroundStyle(.secondary) }
                            if let rematch = r.rematch { Text(rematch).font(.callout.weight(.semibold)).foregroundStyle(Color(hex: "#f7c774")) }
                            if let note = r.note { Text(note).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                    .padding(12)
                    .background(RoundedRectangle(cornerRadius: 14).fill(Color.white.opacity(0.06)))
                    .accessibilityElement(children: .combine)
                }
            }
        }
        .frame(maxHeight: 420)
    }
}
