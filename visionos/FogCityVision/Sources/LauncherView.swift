import SwiftUI
import FogCityDriveKit

/// The window before the drive: what it is, how to drive, comfort, and Start.
struct LauncherView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openImmersiveSpace) private var openImmersiveSpace
    @Environment(\.dismissWindow) private var dismissWindow
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var showingCredits = false

    var body: some View {
        @Bindable var model = model
        VStack(alignment: .leading, spacing: 22) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Fog City").font(.extraLargeTitle)
                Text(subtitle)
                    .font(.title3).foregroundStyle(.secondary)
            }
            SettingsForm()
            HStack(spacing: 16) {
                Button {
                    Task { await start() }
                } label: {
                    Label(model.phase == .loading ? "Loading the waterfront…" : startTitle, systemImage: "car.side.fill")
                        .frame(minWidth: 260)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.extraLarge)
                .disabled(model.phase == .loading)
                if !model.status.isEmpty { Text(model.status).font(.callout).foregroundStyle(.secondary) }
            }
            Text("You sit in the driver's seat. Look anywhere, including behind you: looking never steers. Pause any time with the Menu button or the pause button on the dashboard panel; End drive or the Digital Crown takes you out.")
                .font(.callout).foregroundStyle(.secondary)
            if let credits = model.credits {
                // as the web game's menu: the map notice always in view, the whole list a press away
                HStack(spacing: 16) {
                    Text(Credits.attributed(credits.mapNotice)).font(.footnote)
                    Spacer()
                    Button(credits.title) { showingCredits = true }
                }
            }
        }
        .padding(36)
        .sheet(isPresented: $showingCredits) {
            if let credits = model.credits { CreditsView(credits: credits) }
        }
        .onAppear { model.systemReduceMotion = reduceMotion }
        .onChange(of: reduceMotion) { _, now in model.systemReduceMotion = now }
        .task {
            if model.autostart && model.phase == .launcher { await start() }
        }
    }

    private var subtitle: String {
        switch model.choice {
        case .race: return "The opening race: \(model.drive.name), in the open-top taxi."
        case .shift: return "A taxi shift on the waterfront: \(model.drive.name), in the open-top taxi."
        case .sightseeing: return "\(model.drive.name), in the open-top taxi."
        }
    }

    private var startTitle: String {
        switch model.choice {
        case .race: return "Start the race"
        case .shift: return "Start the shift"
        case .sightseeing: return "Start the drive"
        }
    }

    private func start() async {
        model.savePreferences()
        model.phase = .loading
        model.status = ""
        switch await openImmersiveSpace(id: AppModel.driveID) {
        case .opened:
            dismissWindow(id: AppModel.launcherID)
        case .userCancelled:
            model.phase = .launcher
        case .error:
            model.phase = .launcher
            model.status = "The drive could not open."
        @unknown default:
            model.phase = .launcher
        }
    }
}

/// Controls, comfort and Bay FM: shown in the launcher and in the pause menu.
struct SettingsForm: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        VStack(alignment: .leading, spacing: 14) {
            Picker("Drive", selection: $model.choice) {
                Text("Opening race").tag(AppModel.Choice.race)
                Text("Taxi shift").tag(AppModel.Choice.shift)
                Text("Sightseeing drive").tag(AppModel.Choice.sightseeing)
            }
            .pickerStyle(.segmented)
            if model.choice == .shift {
                Text(model.traffic
                     ? "Pick up riders along the waterfront and drop them where they ask, on the meter: the web game's fares, quotes and deadlines. A rider waits at the kerb; stop beside them and they hop in. Late or dented, the fare pays less. The money stays in your wallet between shifts."
                     : "A taxi shift needs the street's traffic, which this launch turned off (-traffic NO): the sightseeing drive runs instead.")
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            if model.raceOn {
                Picker("Rivals", selection: $model.rivalCount) {
                    ForEach(AppModel.fields, id: \.self) { n in
                        Text(n == 7 ? "7 rivals (full field)" : n == 1 ? "1 rival" : "\(n) rivals").tag(n)
                    }
                }
                .pickerStyle(.segmented)
                Text("Race the web game's field, \(model.drive.name), for $1,000 at the line. Take the blue NOS bottles, drift the corners, tuck in behind a car for a tow. The choice applies from the next start.")
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                // (the web game's choice of ghost: on this course every choice but "No ghost" races your best)
                Toggle("Race the ghost of my best run", isOn: $model.ghostOn)
            }
            Picker("Controls", selection: $model.controlMode) {
                Text("Assisted").tag(ControlMode.assisted)
                Text("Look and pinch").tag(ControlMode.gazePinch)
                Text("Game controller").tag(ControlMode.controller)
            }
            .pickerStyle(.segmented)
            Text(controlsHelp).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Toggle("Reduce motion (keeps the cab level and still)", isOn: Binding(
                get: { model.reduceMotion },
                set: { model.comfort.reduceMotionOverride = ($0 == model.systemReduceMotion) ? nil : $0 }))
            Picker("Comfort vignette", selection: $model.comfort.vignette) {
                Text("Off").tag(ComfortSettings.Vignette.off)
                Text("Gentle").tag(ComfortSettings.Vignette.gentle)
                Text("Strong").tag(ComfortSettings.Vignette.strong)
            }
            .pickerStyle(.segmented)
            HStack(spacing: 24) {
                Toggle("Bay FM music", isOn: $model.bayFmOn)
                Toggle("City guide voice", isOn: $model.bayFmVoice)
                // (the game's switch and its label: voices/switch.mjs voicesLabel)
                Toggle(model.voices ? "Voices on" : "Voices off", isOn: $model.voices)
            }
        }
        .onChange(of: model.controlMode) { _, _ in model.savePreferences() }
        .onChange(of: model.choice) { _, _ in model.savePreferences() }
        .onChange(of: model.rivalCount) { _, _ in model.savePreferences() }
        .onChange(of: model.comfort) { _, _ in model.savePreferences() }
        .onChange(of: model.bayFmOn) { _, _ in model.savePreferences() }
        .onChange(of: model.bayFmVoice) { _, _ in model.savePreferences() }
        .onChange(of: model.voices) { _, _ in model.savePreferences() }
    }

    private var controlsHelp: String {
        switch model.controlMode {
        case .assisted:
            if model.choice == .shift {
                return "The taxi's Ride Along driver finds the fares, steers and keeps the lane, and stops for the riders. Pinch Go to roll and choose the pace: the meter runs on the game's time, so a slow pace can make a rider late."
            }
            return model.raceOn
                ? "The game's careful race driver steers the race line. Choose the pace, change lanes, brake, and hold NOS for a burst. A controller's triggers also work."
                : "The taxi's Ride Along driver steers and keeps the lane. Pinch Go to roll, choose the pace, change lanes. A controller's triggers also work."
        case .gazePinch:
            if model.choice == .shift {
                return "Look at a pedal or steering button on the dashboard panel and pinch and hold it. Find a fare on the panel asks for a ride; stop beside the rider to let them in."
            }
            return model.raceOn
                ? "Look at a pedal or steering button on the dashboard panel and pinch and hold it. In the race the panel adds Drift and NOS."
                : "Look at a pedal or steering button on the dashboard panel and pinch and hold it."
        case .controller:
            if model.choice == .shift {
                return "Left stick steers, right trigger accelerates, left trigger brakes and reverses. X asks for a ride; stop beside the rider to let them in. Menu pauses, Y puts the car back on the road, View recenters."
            }
            return model.raceOn
                ? "Left stick steers, right trigger accelerates, left trigger brakes. In the race the right bumper drifts and the left bumper or a click of the right stick fires NOS. Menu pauses, Y puts the car back on the road, View recenters."
                : "Left stick steers, right trigger accelerates, left trigger brakes and reverses, right bumper is the hand brake. Menu pauses, Y puts the car back on the road, View recenters."
        }
    }
}

/// The game's credits, as its menu lists them: every source whose licence asks for a credit, the
/// storefront photographs and the Bay FM music. Links open their pages.
struct CreditsView: View {
    let credits: Credits
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(credits.sections.enumerated()), id: \.offset) { _, section in
                        Text(section.title)
                            .font(section.level == 1 ? .title2 : .headline)
                            .padding(.top, section.level == 1 ? 18 : 8)
                            .accessibilityAddTraits(.isHeader)
                        ForEach(Array(section.lines.enumerated()), id: \.offset) { _, line in
                            Text(Credits.attributed(line))
                                .font(.callout)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 36)
                .padding(.bottom, 36)
            }
            .navigationTitle(credits.title)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .frame(minWidth: 720, minHeight: 620)
    }
}
