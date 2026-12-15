import SwiftUI
import FogCityDriveKit

/// The window before the drive: what it is, how to drive, comfort, and Start.
struct LauncherView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openImmersiveSpace) private var openImmersiveSpace
    @Environment(\.dismissWindow) private var dismissWindow
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        @Bindable var model = model
        VStack(alignment: .leading, spacing: 22) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Fog City").font(.extraLargeTitle)
                Text("Ferry Building to Pier 39 along The Embarcadero, in the open-top taxi.")
                    .font(.title3).foregroundStyle(.secondary)
            }
            SettingsForm()
            HStack(spacing: 16) {
                Button {
                    Task { await start() }
                } label: {
                    Label(model.phase == .loading ? "Loading the waterfront…" : "Start the drive", systemImage: "car.side.fill")
                        .frame(minWidth: 260)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.extraLarge)
                .disabled(model.phase == .loading)
                if !model.status.isEmpty { Text(model.status).font(.callout).foregroundStyle(.secondary) }
            }
            Text("You sit in the driver's seat. Look anywhere, including behind you: looking never steers. Pause any time with the Menu button or the pause button on the dashboard panel; End drive or the Digital Crown takes you out.")
                .font(.callout).foregroundStyle(.secondary)
        }
        .padding(36)
        .onAppear { model.systemReduceMotion = reduceMotion }
        .onChange(of: reduceMotion) { _, now in model.systemReduceMotion = now }
        .task {
            if model.autostart && model.phase == .launcher { await start() }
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
            }
        }
        .onChange(of: model.controlMode) { _, _ in model.savePreferences() }
        .onChange(of: model.comfort) { _, _ in model.savePreferences() }
        .onChange(of: model.bayFmOn) { _, _ in model.savePreferences() }
        .onChange(of: model.bayFmVoice) { _, _ in model.savePreferences() }
    }

    private var controlsHelp: String {
        switch model.controlMode {
        case .assisted:
            return "The taxi's Ride Along driver steers and keeps the lane. Pinch Go to roll, choose the pace, change lanes. A controller's triggers also work."
        case .gazePinch:
            return "Look at a pedal or steering button on the dashboard panel and pinch and hold it."
        case .controller:
            return "Left stick steers, right trigger accelerates, left trigger brakes and reverses, right bumper is the hand brake. Menu pauses, Y puts the car back on the road, View recenters."
        }
    }
}
