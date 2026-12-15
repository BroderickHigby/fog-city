import SwiftUI
import Observation
import FogCityDriveKit

/// What the launcher, the panels and the drive share. Preferences use the web game's own keys and
/// values (waterfront/radio.js: bayFmOn, bayFmVoice as "1" / "0", bayFmHost as the host id).
@MainActor
@Observable
final class AppModel {
    static let launcherID = "launcher"
    static let driveID = "drive"

    enum Phase: Equatable { case launcher, loading, driving, paused, finished }
    typealias Command = DriveCommand
    typealias HUD = DriveHUD

    /// The drive's names, from the exported slice (the game's course: start, finish and sights).
    struct Drive: Equatable {
        var name = ""
        var finishName = ""
    }

    var phase: Phase = .launcher
    let drive: Drive
    var status = ""
    var hud = HUD()
    var commands: [Command] = []
    var touch = TouchState()
    var assist = AssistState()
    var systemReduceMotion = false
    /// A controller is connected (the panel then says which buttons do what).
    var controllerConnected = false

    var controlMode: ControlMode
    var comfort: ComfortSettings
    var bayFmOn: Bool
    var bayFmVoice: Bool
    var bayFmHost: String

    /// Keep the choices (views call this when one changes).
    func savePreferences() {
        let d = UserDefaults.standard
        d.set(controlMode.rawValue, forKey: Keys.controls)
        if let data = try? JSONEncoder().encode(comfort) { d.set(data, forKey: Keys.comfort) }
        d.set(bayFmOn ? "1" : "0", forKey: Keys.music)
        d.set(bayFmVoice ? "1" : "0", forKey: Keys.voice)
        d.set(bayFmHost, forKey: Keys.host)
    }

    /// Launch arguments for unattended runs (the cloud simulator check): -autostart YES -autodrive YES.
    let autostart = UserDefaults.standard.bool(forKey: "autostart")
    let autodrive = UserDefaults.standard.bool(forKey: "autodrive")

    var reduceMotion: Bool { comfort.reduceMotion(system: systemReduceMotion) }

    enum Keys {
        // (the web game's localStorage keys, waterfront/radio.js, as exported in the slice's audio.bayFm.preferences)
        static let music = "bayFmOn", voice = "bayFmVoice", host = "bayFmHost"
        static let controls = "visionControls", comfort = "visionComfort"
    }

    init() {
        let d = UserDefaults.standard
        let slice = Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json").flatMap { try? SliceData.load($0) }
        drive = Drive(name: slice?.drive.name ?? "", finishName: slice?.drive.finishName ?? "")
        controlMode = ControlMode(rawValue: d.string(forKey: Keys.controls) ?? "") ?? .assisted
        comfort = (d.data(forKey: Keys.comfort)).flatMap { try? JSONDecoder().decode(ComfortSettings.self, from: $0) } ?? ComfortSettings()
        // radio.js: music off unless chosen, the host's voice on, host A by default
        bayFmOn = d.string(forKey: Keys.music) == "1"
        bayFmVoice = (d.string(forKey: Keys.voice) ?? "1") == "1"
        bayFmHost = d.string(forKey: Keys.host) ?? "a"
        if autodrive { controlMode = .assisted; assist.moving = true }
    }

    func send(_ command: Command) { commands.append(command) }

    func takeCommands() -> [Command] {
        let out = commands
        if !out.isEmpty { commands.removeAll() }
        return out
    }
}
