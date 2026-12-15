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
            case .assisted:
                HStack(spacing: 14) {
                    Button { model.assist.moving.toggle() } label: {
                        Label(model.assist.moving ? "Stop" : "Go", systemImage: model.assist.moving ? "stop.fill" : "play.fill")
                            .font(.title).frame(width: 150, height: 80)
                    }
                    .tint(model.assist.moving ? .orange : .green)
                    Picker("Pace", selection: $model.assist.pace) {
                        Text("20 mph").tag(0)
                        Text("30 mph").tag(1)
                        Text("40 mph").tag(2)
                    }
                    .pickerStyle(.segmented)
                    .frame(width: 300)
                }
                HStack(spacing: 14) {
                    Button { model.assist.shiftLane(-1.5) } label: { Label("Lane left", systemImage: "arrow.left.to.line").frame(width: 160, height: 56) }
                    Button { model.assist.shiftLane(1.5) } label: { Label("Lane right", systemImage: "arrow.right.to.line").frame(width: 160, height: 56) }
                    HoldButton(title: "Brake", systemImage: "minus", held: $model.touch.brake, tint: .orange)
                }
            case .controller:
                Text(model.controllerConnected ? "Controller connected" : "Connect a game controller, or pick other controls in the pause menu.")
                    .font(.title3).multilineTextAlignment(.center).frame(width: 470)
            }
            HStack(spacing: 14) {
                Button { model.send(.togglePause) } label: { Label("Pause", systemImage: "pause.fill").frame(width: 130, height: 50) }
                Button { model.send(.recenter) } label: { Label("Recenter", systemImage: "scope").frame(width: 150, height: 50) }
                Button { model.send(.recover) } label: { Label("Put back", systemImage: "arrow.uturn.backward").frame(width: 150, height: 50) }
            }
        }
        .padding(22)
        .glassBackgroundEffect()
    }
}

/// Speed, the way to Pier 39, the next sight and any warning, on the dashboard.
struct HUDView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        VStack(spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 18) {
                Text("\(model.hud.speedMph)").font(.system(size: 64, weight: .bold, design: .rounded)).monospacedDigit()
                Text("mph").font(.title2).foregroundStyle(.secondary)
                Spacer(minLength: 12)
                Text(model.hud.toFinish).font(.title2)
            }
            if let warning = model.hud.warning {
                Text(warning).font(.title2.bold()).foregroundStyle(.orange)
            } else if let sight = model.hud.sight {
                VStack(spacing: 2) {
                    Text(sight).font(.title2.bold())
                    if let line = model.hud.sightLine { Text(line).font(.title3).foregroundStyle(.secondary) }
                }
            }
            if let guide = model.hud.guide {
                Text(guide).font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).lineLimit(3)
            }
        }
        .padding(.horizontal, 26).padding(.vertical, 14)
        .frame(width: 560)
        .glassBackgroundEffect()
    }
}

/// Shown in front of the player when paused or at the finish.
struct PauseMenu: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismissImmersiveSpace) private var dismissImmersiveSpace
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text(model.phase == .finished ? "Pier 39" : "Paused").font(.extraLargeTitle2)
            if model.phase == .finished {
                Text("You drove The Embarcadero from the Ferry Building to Pier 39.").font(.title3).foregroundStyle(.secondary)
            }
            HStack(spacing: 14) {
                if model.phase != .finished {
                    Button { model.send(.resume) } label: { Label("Resume", systemImage: "play.fill").frame(minWidth: 150) }
                        .buttonStyle(.borderedProminent)
                }
                Button { model.send(.restart) } label: { Label("Drive again", systemImage: "arrow.counterclockwise").frame(minWidth: 150) }
                Button { model.send(.recenter) } label: { Label("Recenter", systemImage: "scope").frame(minWidth: 130) }
                Button(role: .destructive) {
                    Task {
                        openWindow(id: AppModel.launcherID)
                        await dismissImmersiveSpace()
                    }
                } label: { Label("End drive", systemImage: "xmark").frame(minWidth: 130) }
            }
            .controlSize(.large)
            SettingsForm()
        }
        .padding(32)
        .frame(width: 820)
        .glassBackgroundEffect()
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
