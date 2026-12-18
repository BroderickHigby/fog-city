import XCTest

final class MarinaUITests: XCTestCase {
  #if targetEnvironment(macCatalyst)
  @MainActor func testDesktopDrivingControls() throws {
    let app = XCUIApplication()
    app.launch()
    defer { app.terminate() }
    let readout = app.staticTexts["speedometer"]
    XCTAssertTrue(readout.waitForExistence(timeout: 75))
    let guide = app.descendants(matching: .any).matching(identifier: "keyboard-guide").firstMatch
    XCTAssertTrue(guide.exists)
    for stick in ["drive-stick", "steer-stick"] {
      XCTAssertFalse(app.descendants(matching: .any).matching(identifier: stick).firstMatch.exists)
    }
    XCTAssertTrue(app.buttons["Restart cab"].exists)
  }
  #else
  @MainActor func testDrivingStaysLandscape() throws {
    let app = XCUIApplication()
    #if DEBUG
      app.launchArguments.append("-test-scene-orientation")
    #endif
    let original = XCUIDevice.shared.orientation
    defer { XCUIDevice.shared.orientation = original }
    for (orient, name) in [(UIDeviceOrientation.portrait, "upright-launch"),
                           (.landscapeLeft, "landscape-left"), (.landscapeRight, "landscape-right")] {
      XCUIDevice.shared.orientation = orient
      app.launch()
      let readout = app.staticTexts["speedometer"]
      XCTAssertTrue(readout.waitForExistence(timeout: 75))
      let drive = app.descendants(matching: .any).matching(identifier: "drive-stick").firstMatch
      let steer = app.descendants(matching: .any).matching(identifier: "steer-stick").firstMatch
      XCTAssertTrue(drive.isHittable && steer.isHittable)
      XCTAssertFalse(steer.frame.intersects(drive.frame))
      let window = app.windows.firstMatch.frame
      let viewport = app.otherElements["marina-playfield"].firstMatch.frame
      let capture = XCUIScreen.main.screenshot()
      let screen = CGRect(origin: .zero, size: capture.image.size)
      XCTAssertTrue(screen.contains(viewport), name)
      XCTAssertTrue(window.contains(viewport), name)
      XCTAssertTrue(viewport.contains(steer.frame) && viewport.contains(drive.frame), name)
      let restart = app.buttons["Restart cab"]
      XCTAssertTrue(viewport.contains(restart.frame), name)
      #if DEBUG
        if orient.isLandscape {
          // UIKit names the interface side opposite the physical device side.
          let expected = orient == .landscapeLeft ? "landscape-right" : "landscape-left"
          XCTAssertEqual(restart.value as? String, expected, name)
        }
      #endif
      XCTAssertEqual(viewport.width, window.width, accuracy: 1)
      XCTAssertEqual(viewport.height, min(window.height, window.width * 0.75), accuracy: 1)
      XCTAssertEqual(viewport.midY, window.midY, accuracy: 1)
      if UIDevice.current.userInterfaceIdiom == .pad && orient == .portrait {
        XCTAssertLessThan(window.width, window.height, "Fit the playfield in the upright iPad window")
      }
      XCTAssertGreaterThan(steer.frame.minX, viewport.minX)
      XCTAssertLessThan(drive.frame.maxX, viewport.maxX)
      XCTAssertGreaterThan(viewport.width, viewport.height, name)
      XCTAssertFalse(readout.frame.intersects(drive.frame))
      XCTAssertFalse(readout.frame.intersects(steer.frame))
      let initial = XCTAttachment(screenshot: capture)
      initial.name = name
      initial.lifetime = .keepAlways
      add(initial)
      let center = drive.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55))
      let forward = drive.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.09))
      center.press(
        forDuration: 0.09, thenDragTo: forward, withVelocity: .fast, thenHoldForDuration: 1.1)
      XCTAssertTrue((readout.value as? String)?.contains("· D") == true, readout.debugDescription)
      let back = drive.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95))
      center.press(
        forDuration: 0.09, thenDragTo: back, withVelocity: .fast, thenHoldForDuration: 2.4)
      XCTAssertTrue((readout.value as? String)?.contains("· R") == true, readout.debugDescription)
      XCTAssertEqual(drive.value as? String, "Centered")
      let moving = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      moving.name = name + "-reverse"
      moving.lifetime = .keepAlways
      add(moving)
      restart.tap()
      XCTAssertEqual(readout.value as? String, "0 MPH · N")
      app.terminate()
    }
  }
  #endif
}
