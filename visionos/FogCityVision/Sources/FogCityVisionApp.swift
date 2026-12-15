import SwiftUI

/// Fog City on Apple Vision Pro: a seated drive in the open-top taxi from the Ferry Building along
/// The Embarcadero and the web game's opening course to Marina Boulevard, in a full immersive space.
/// The launcher window picks the controls and comfort options; the drive itself is the immersive space.
@main
struct FogCityVisionApp: App {
    @State private var model = AppModel()
    @State private var immersion: ImmersionStyle = .full

    var body: some Scene {
        WindowGroup(id: AppModel.launcherID) {
            LauncherView()
                .environment(model)
        }
        .defaultSize(width: 760, height: 700)

        ImmersiveSpace(id: AppModel.driveID) {
            DriveView()
                .environment(model)
        }
        .immersionStyle(selection: $immersion, in: .full)
        .upperLimbVisibility(.visible)
    }
}
