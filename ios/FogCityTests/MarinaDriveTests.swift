import XCTest

@testable import FogCity

final class MarinaDriveTests: XCTestCase {
  private let route = MarinaRoute(
    name: "Marina", centerline: [[-300, 0, 3], [600, 0, 3]], width: 16.6, bridge: [0, 0, 0, 0])
  func testAnalogInputAndReverse() {
    var partial = MarinaDrive(route)
    var full = partial
    partial.throttle = 0.35
    full.throttle = 1
    for _ in 0..<120 {
      partial.step(1 / 120)
      full.step(1 / 120)
    }
    XCTAssertGreaterThan(full.speed, partial.speed * 2)
    let heading = full.heading
    full.steering = 0.5
    for _ in 0..<24 { full.step(1 / 120) }
    XCTAssertGreaterThan(abs(full.heading - heading), 0.03)
    let forward = full.speed
    full.throttle = -1
    full.steering = 0
    full.step(1 / 120)
    XCTAssertGreaterThan(full.speed, 0)
    XCTAssertLessThan(full.speed, forward)
    for _ in 0..<220 { full.step(1 / 120) }
    XCTAssertLessThan(full.speed, -1)
    let backwards = full.speed
    full.throttle = 0
    for _ in 0..<30 { full.step(1 / 120) }
    XCTAssertGreaterThan(full.speed, backwards)
  }
  #if targetEnvironment(macCatalyst)
  func testDesktopKeyboardAxesAndShortcutRelease() {
    var keys = MarinaKeyboardInput()
    XCTAssertFalse(keys.apply(.keyboardW, modifiers: .command, down: true))
    XCTAssertFalse(keys.apply(.keyboardW, modifiers: .command, down: false))
    XCTAssertEqual(keys.throttle, 0)
    XCTAssertTrue(keys.apply(.keyboardW, modifiers: [], down: true))
    XCTAssertTrue(keys.apply(.keyboardUpArrow, modifiers: [], down: true))
    XCTAssertTrue(keys.apply(.keyboardA, modifiers: [], down: true))
    XCTAssertEqual(keys.throttle, 1)
    XCTAssertEqual(keys.steering, -1)
    XCTAssertTrue(keys.apply(.keyboardW, modifiers: [], down: false))
    XCTAssertEqual(keys.throttle, 1)
    XCTAssertTrue(keys.apply(.keyboardDownArrow, modifiers: [], down: true))
    XCTAssertEqual(keys.throttle, 0)
    XCTAssertTrue(keys.apply(.keyboardUpArrow, modifiers: [], down: false))
    XCTAssertEqual(keys.throttle, -1)
    XCTAssertTrue(keys.apply(.keyboardA, modifiers: [], down: false))
    XCTAssertTrue(keys.apply(.keyboardRightArrow, modifiers: [], down: true))
    XCTAssertEqual(keys.steering, 1)
    XCTAssertTrue(keys.apply(.keyboardRightArrow, modifiers: [], down: false))
    XCTAssertEqual(keys.steering, 0)
  }
  #endif

  func testPickupDropoffAndResumeService() {
    var game = MarinaDrive(route)
    for _ in 0..<2 {
      game.x = game.targetX
      game.z = game.targetZ
      for _ in 0..<95 { game.step(1 / 120) }
    }
    XCTAssertEqual(game.rides, 1)
    XCTAssertFalse(game.passenger)
    game.steering = 1
    game.throttle = 1
    game.resetCar()
    XCTAssertEqual(game.steering, 0)
    XCTAssertEqual(game.throttle, 0)
  }
}
