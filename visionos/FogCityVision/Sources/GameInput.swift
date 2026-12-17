import CoreHaptics
import GameController
import FogCityDriveKit

/// A connected controller (extended gamepad) in the standard layout the web game reads, and a
/// Bluetooth keyboard's driving keys (arrows or WASD, Space hand brake, R put back).
@MainActor
final class GameInput {
    private var lastButtons: (menu: Bool, options: Bool, y: Bool, keyR: Bool, keyEsc: Bool, x: Bool, keyE: Bool, up: Bool) = (false, false, false, false, false, false, false, false)
    /// The playground's keys (the web game's Y, X and K) as they were at the last call.
    private var lastPlayground: [PlaygroundKey: Bool] = [:]

    init() {
    }

    var controllerConnected: Bool { GCController.controllers().contains { $0.extendedGamepad != nil } }

    func pad() -> PadState? {
        guard let g = (GCController.current ?? GCController.controllers().first)?.extendedGamepad else { return nil }
        var p = PadState()
        p.stickX = Double(g.leftThumbstick.xAxis.value)
        p.stickY = Double(g.leftThumbstick.yAxis.value)
        p.rightTrigger = Double(g.rightTrigger.value)
        p.leftTrigger = Double(g.leftTrigger.value)
        p.rightShoulder = Double(g.rightShoulder.value)
        p.leftShoulder = Double(g.leftShoulder.value)
        p.rightStickClick = g.rightThumbstickButton?.isPressed ?? false
        p.a = g.buttonA.isPressed; p.b = g.buttonB.isPressed; p.x = g.buttonX.isPressed; p.y = g.buttonY.isPressed
        p.menu = g.buttonMenu.isPressed
        p.options = g.buttonOptions?.isPressed ?? false
        p.dpadLeft = g.dpad.left.isPressed; p.dpadRight = g.dpad.right.isPressed
        p.dpadUp = g.dpad.up.isPressed; p.dpadDown = g.dpad.down.isPressed
        return p
    }

    func keys() -> DigitalKeys {
        guard let kb = GCKeyboard.coalesced?.keyboardInput else { return [] }
        func down(_ codes: GCKeyCode...) -> Bool { codes.contains { kb.button(forKeyCode: $0)?.isPressed ?? false } }
        var k: DigitalKeys = []
        if down(.upArrow, .keyW) { k.insert(.gas) }
        if down(.downArrow, .keyS) { k.insert(.reverse) }
        if down(.leftArrow, .keyA) { k.insert(.left) }
        if down(.rightArrow, .keyD) { k.insert(.right) }
        if down(.spacebar) { k.insert(.handbrake) }
        if down(.leftShift, .rightShift) { k.insert(.kickdown) }
        return k
    }

    /// A controller's pulse as the web game plays one (main.js: `actuator.playEffect('dual-rumble',
    /// pulse)` with gamepad-feedback.mjs's pulse, while a controller drives): the heavy motor in the
    /// left handle and the light one in the right, as Core Haptics plays a controller's handles. A
    /// controller that has no handles of its own plays the stronger of the two on its whole body;
    /// one with no haptics plays nothing.
    func rumble(_ pulse: RumblePulse) {
        guard let pad = GCController.current ?? GCController.controllers().first(where: { $0.extendedGamepad != nil }),
              let haptics = pad.haptics else { return }
        if pad !== rumbled { engines.removeAll(); rumbled = pad }
        let handles = haptics.supportedLocalities.contains(.leftHandle) && haptics.supportedLocalities.contains(.rightHandle)
        let motors = handles ? pulse.motors : Array(pulse.motors.sorted { $0.intensity > $1.intensity }.prefix(1))
        for motor in motors {
            let locality: GCHapticsLocality = !handles ? .default : motor.leftHandle ? .leftHandle : .rightHandle
            guard let engine = engines[locality] ?? haptics.createEngine(withLocality: locality) else { continue }
            do {
                if engines[locality] == nil { try engine.start(); engines[locality] = engine }
                let event = CHHapticEvent(eventType: .hapticContinuous, parameters: [
                    CHHapticEventParameter(parameterID: .hapticIntensity, value: Float(motor.intensity)),
                    CHHapticEventParameter(parameterID: .hapticSharpness, value: Float(motor.sharpness)),
                ], relativeTime: 0, duration: motor.seconds)
                try engine.makePlayer(with: CHHapticPattern(events: [event], parameters: [])).start(atTime: CHHapticTimeImmediate)
            } catch {
                // (a stopped engine is made again for the next pulse)
                engines[locality] = nil
            }
        }
    }
    private var engines: [GCHapticsLocality: CHHapticEngine] = [:]
    private weak var rumbled: GCController?

    /// The horn's key (the web game's H; a controller's A and the panel's Horn are read with it: HornKey.isDown).
    func hornKey() -> Bool { GCKeyboard.coalesced?.keyboardInput?.button(forKeyCode: .keyH)?.isPressed ?? false }

    /// Buttons pressed since the last call: pause (Menu, Esc), recenter (View/Options), put back (Y, R,
    /// and the web game's own reset on a controller, D-pad up: reset-hint.mjs RESET_HINT.padButton 12),
    /// and in a taxi shift ask for a ride (the web game's E, and its controller's button 2: X); the
    /// playground's Y (start, retry), X (not now, drive on, stop) and K (a hunt's photo), as the web
    /// game's page reads them (its controller has none for the playground: its card's buttons are pinched).
    func pressed(pad: PadState?) -> [AppModel.Command] {
        let kb = GCKeyboard.coalesced?.keyboardInput
        let keyR = kb?.button(forKeyCode: .keyR)?.isPressed ?? false
        let keyEsc = kb?.button(forKeyCode: .escape)?.isPressed ?? false
        let keyE = kb?.button(forKeyCode: .keyE)?.isPressed ?? false
        let now = (menu: pad?.menu ?? false, options: pad?.options ?? false, y: pad?.y ?? false, keyR: keyR, keyEsc: keyEsc, x: pad?.x ?? false, keyE: keyE,
                   up: pad?.dpadUp ?? false)
        var out: [AppModel.Command] = []
        if (now.menu && !lastButtons.menu) || (now.keyEsc && !lastButtons.keyEsc) { out.append(.togglePause) }
        if now.options && !lastButtons.options { out.append(.recenter) }
        if (now.y && !lastButtons.y) || (now.keyR && !lastButtons.keyR) || (now.up && !lastButtons.up) { out.append(.recover) }
        if (now.x && !lastButtons.x) || (now.keyE && !lastButtons.keyE) { out.append(.askFare) }
        lastButtons = now
        for (key, code) in [(PlaygroundKey.start, GCKeyCode.keyY), (.later, .keyX), (.snap, .keyK)] {
            let down = kb?.button(forKeyCode: code)?.isPressed ?? false
            if down && !(lastPlayground[key] ?? false) { out.append(.playground(key)) }
            lastPlayground[key] = down
        }
        return out
    }
}
