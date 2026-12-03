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
