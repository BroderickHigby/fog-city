import GameController
import FogCityDriveKit

/// A connected controller (extended gamepad) in the standard layout the web game reads, and a
/// Bluetooth keyboard's driving keys (arrows or WASD, Space hand brake, R put back).
@MainActor
final class GameInput {
    private var lastButtons: (menu: Bool, options: Bool, y: Bool, keyR: Bool, keyEsc: Bool, x: Bool, keyE: Bool) = (false, false, false, false, false, false, false)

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

    /// The horn's key (the web game's H; a controller's A and the panel's Horn are read with it: HornKey.isDown).
    func hornKey() -> Bool { GCKeyboard.coalesced?.keyboardInput?.button(forKeyCode: .keyH)?.isPressed ?? false }

    /// Buttons pressed since the last call: pause (Menu, Esc), recenter (View/Options), put back (Y, R),
    /// and in a taxi shift ask for a ride (the web game's E, and its controller's button 2: X).
    func pressed(pad: PadState?) -> [AppModel.Command] {
        let kb = GCKeyboard.coalesced?.keyboardInput
        let keyR = kb?.button(forKeyCode: .keyR)?.isPressed ?? false
        let keyEsc = kb?.button(forKeyCode: .escape)?.isPressed ?? false
        let keyE = kb?.button(forKeyCode: .keyE)?.isPressed ?? false
        let now = (menu: pad?.menu ?? false, options: pad?.options ?? false, y: pad?.y ?? false, keyR: keyR, keyEsc: keyEsc, x: pad?.x ?? false, keyE: keyE)
        var out: [AppModel.Command] = []
        if (now.menu && !lastButtons.menu) || (now.keyEsc && !lastButtons.keyEsc) { out.append(.togglePause) }
        if now.options && !lastButtons.options { out.append(.recenter) }
        if (now.y && !lastButtons.y) || (now.keyR && !lastButtons.keyR) { out.append(.recover) }
        if (now.x && !lastButtons.x) || (now.keyE && !lastButtons.keyE) { out.append(.askFare) }
        lastButtons = now
        return out
    }
}
