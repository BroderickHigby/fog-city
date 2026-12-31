import SwiftUI
import RealityKit
import FogCityDriveKit

/// The immersive space: the drive's scene, its update loop and its panels.
struct DriveView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openWindow) private var openWindow
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var session: DriveSession?
    @State private var updates: EventSubscription?

    var body: some View {
        RealityView { content, attachments in
            let session = DriveSession(model: model)
            self.session = session
            content.add(session.root)
            session.attach(controlPanel: attachments.entity(for: "controls"), hud: attachments.entity(for: "hud"),
                           pause: attachments.entity(for: "pause"), loading: attachments.entity(for: "loading"),
                           race: attachments.entity(for: "race"), garage: attachments.entity(for: "garage"), hop: attachments.entity(for: "hop"))
            updates = content.subscribe(to: SceneEvents.Update.self) { event in
                session.update(dt: event.deltaTime)
            }
            await session.head.start()
            await session.load()
        } attachments: {
            Attachment(id: "controls") { ControlPanel().environment(model) }
            Attachment(id: "hud") { HUDView().environment(model) }
            Attachment(id: "pause") { PauseMenu().environment(model) }
            Attachment(id: "loading") { LoadingCard().environment(model) }
            Attachment(id: "race") { RaceOverlay().environment(model) }
            Attachment(id: "garage") { GarageCard().environment(model) }
            Attachment(id: "hop") { HopCard().environment(model) }
        }
        .onAppear { model.systemReduceMotion = reduceMotion }
        .onChange(of: reduceMotion) { _, now in model.systemReduceMotion = now }
        // Out of sight (the Home view, the headset taken off): the drive pauses, and a race counts in when it resumes.
        .onChange(of: scenePhase) { _, now in
            if now != .active, model.phase == .driving, !model.autodrive { model.send(.pause) }
        }
        .onDisappear {
            updates?.cancel()
            session?.stop()
            session = nil
            if model.phase != .launcher {
                model.phase = .launcher
                openWindow(id: AppModel.launcherID)
            }
        }
    }
}
