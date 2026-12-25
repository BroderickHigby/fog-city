import UIKit
import WebKit
import XCTest

@testable import FogCityGame

/// The rules the Mac app and the iPhone and iPad app share (`macos/Sources`), and this app's own rule.
final class GameSiteTests: XCTestCase {
  @MainActor
  func testPlayerOrientations() {
    let supported = GameController().supportedInterfaceOrientations
    if UIDevice.current.userInterfaceIdiom == .phone {
      XCTAssertEqual(supported, .landscape)
    } else {
      XCTAssertEqual(supported, .all)
    }
  }

  func testBundledGameKeepsOnlinePlayAndSendsNoCounts() {
    XCTAssertEqual(gameAddress(bundled: true).absoluteString, "fogcity-game://local/?analytics=off")
  }

  func testOnlineGameKeepsItsServices() {
    XCTAssertEqual(gameAddress(bundled: false).absoluteString, "https://fogcity.fun/")
    XCTAssertEqual(
      gameAddress(bundled: false, lightPicture: true).absoluteString,
      "https://fogcity.fun/?quality=low&texMax=256&raceCars=8")
  }

  func testOnlineCheckStaysOutOfTheLobbyBoardAndCounts() {
    XCTAssertEqual(
      gameAddress(bundled: false, qa: true).absoluteString,
      "https://fogcity.fun/?mp=0&board=0&analytics=off&perf=1&view=ferry")
  }

  func testCheckAddressHasTheTestHooksLast() {
    XCTAssertEqual(
      gameAddress(bundled: true, lightPicture: true, qa: true).absoluteString,
      "fogcity-game://local/?mp=0&board=0&analytics=off&quality=low&texMax=256&raceCars=8&perf=1&view=ferry")
  }

  func testOnlyTheGameCountsAsTheGame() throws {
    for address in [
      "https://fogcity.fun/", "https://FOGCITY.FUN/north-beach/credits.html",
      "https://fogcity.fun:443/?view=marina", "fogcity-game://local/credits/",
    ] {
      let url = try XCTUnwrap(URL(string: address))
      XCTAssertTrue(isGameSite(url), address)
    }
    for address in [
      "http://fogcity.fun/", "https://fogcity.fun.example.com/", "https://example.com/fogcity.fun",
      "https://user@fogcity.fun/", "https://fogcity.fun:8443/", "fogcity-game://other/",
      "fogcity-game://local:80/", "file:///index.html",
    ] {
      let url = try XCTUnwrap(URL(string: address))
      XCTAssertFalse(isGameSite(url), address)
    }
  }

  func testLinksOutsideTheGameOpenInTheSystemApps() throws {
    for address in ["https://example.com/", "http://example.com/", "mailto:support@fogcity.fun", "HTTPS://example.com/"] {
      XCTAssertTrue(opensOutside(try XCTUnwrap(URL(string: address))), address)
    }
    for address in ["fogcity-game://local/privacy/", "javascript:alert(1)", "file:///etc/hosts", "tel:5551234"] {
      XCTAssertFalse(opensOutside(try XCTUnwrap(URL(string: address))), address)
    }
    XCTAssertEqual(supportPage.absoluteString, "https://fogcity.fun/support/")
    XCTAssertEqual(privacyPage.absoluteString, "https://fogcity.fun/privacy/")
    XCTAssertTrue(isGameSite(supportPage))
    XCTAssertTrue(isGameSite(privacyPage))
  }

  func testOfflineRulesAreValidAndBlockHTTPAndWebSockets() throws {
    let rules = try XCTUnwrap(
      JSONSerialization.jsonObject(with: Data(offlineContentRules.utf8)) as? [[String: Any]])
    let filters = rules.compactMap { ($0["trigger"] as? [String: Any])?["url-filter"] as? String }
    XCTAssertEqual(filters, ["^https?://", "^wss?://"])
    for rule in rules {
      XCTAssertEqual((rule["action"] as? [String: Any])?["type"] as? String, "block")
    }
  }

  func testOnlineRulesLetOnlyTheTwoGameServersThrough() throws {
    let rules = try XCTUnwrap(
      JSONSerialization.jsonObject(with: Data(onlineContentRules.utf8)) as? [[String: Any]])
    let filters = rules.compactMap { ($0["trigger"] as? [String: Any])?["url-filter"] as? String }
    XCTAssertEqual(
      filters,
      [
        "^https?://", "^wss?://",
        #"^https://fog-city-mp\.broderickhigby\.workers\.dev/"#,
        #"^wss://fog-city-mp\.broderickhigby\.workers\.dev/"#,
        #"^https://fog-city-board\.broderickhigby\.workers\.dev/"#,
      ])
    let actions = rules.compactMap { ($0["action"] as? [String: Any])?["type"] as? String }
    XCTAssertEqual(
      actions,
      ["block", "block", "ignore-previous-rules", "ignore-previous-rules", "ignore-previous-rules"])
  }

  /// WebKit itself must accept both rule lists (the app shows an error and stays closed if it does not).
  @MainActor func testWebKitCompilesBothRuleLists() {
    for (name, rules) in [
      ("FogCityTestOffline", offlineContentRules), ("FogCityTestOnline", onlineContentRules),
    ] {
      let compiled = expectation(description: name)
      WKContentRuleListStore.default().compileContentRuleList(
        forIdentifier: name, encodedContentRuleList: rules
      ) { list, error in
        XCTAssertNotNil(list, "\(name): \(String(describing: error))")
        compiled.fulfill()
      }
    }
    waitForExpectations(timeout: 20)
  }

  @MainActor func testDevicesWithLittleMemoryStartOnTheLighterPicture() {
    XCTAssertTrue(GameController.startsLight(memory: 4 << 30))
    XCTAssertTrue(GameController.startsLight(memory: 5_918_638_080))  // an iPhone sold with 6 GB
    XCTAssertFalse(GameController.startsLight(memory: 8 << 30))
    XCTAssertFalse(GameController.startsLight(memory: 16 << 30))
  }

  func testPageMessagesBecomeRecordLines() {
    XCTAssertEqual(
      PageBridge.line(from: ["kind": "error", "detail": "x is not defined (main.js:12)"]),
      "Page error: x is not defined (main.js:12)")
    XCTAssertEqual(
      PageBridge.line(from: ["kind": "rejection", "detail": "No road data"]),
      "Page promise failed: No road data")
    XCTAssertNil(PageBridge.line(from: ["kind": "error", "detail": ""]))
    XCTAssertNil(PageBridge.line(from: ["kind": "other", "detail": "x"]))
    let painted = ["kind": "painted", "detail": "first picture"]
    XCTAssertNil(PageBridge.line(from: painted))
    XCTAssertTrue(PageBridge.painted(painted))
    XCTAssertFalse(PageBridge.painted(["kind": "error", "detail": "x"]))
    XCTAssertFalse(PageBridge.painted("text"))
    let step = ["kind": "start", "detail": "The menu answers (page 5.1 s)"]
    XCTAssertEqual(PageBridge.start(from: step), "The menu answers (page 5.1 s)")
    XCTAssertNil(PageBridge.start(from: painted))
    XCTAssertNil(PageBridge.line(from: step))
    XCTAssertNil(PageBridge.line(from: "text"))
    XCTAssertEqual(PageBridge.buzz(from: ["kind": "buzz", "detail": "0.60"]), 0.6)
    XCTAssertEqual(PageBridge.buzz(from: ["kind": "buzz", "detail": "7"]), 1)
    XCTAssertNil(PageBridge.buzz(from: ["kind": "buzz", "detail": "hard"]))
    XCTAssertNil(PageBridge.buzz(from: painted))
  }

  func testPageScriptNamesTheApp() {
    XCTAssertTrue(PageBridge.script(shell: "ios").contains("root.dataset.fogCityShell = 'ios';"))
    let answer: [String: Any] = ["mode": "tour", "pad": 12.5, "hidden": false]
    let state = PageBridge.Activity(answer)
    XCTAssertEqual(state.mode, "tour")
    XCTAssertEqual(state.pad, 12.5)
    XCTAssertFalse(state.hidden)
    XCTAssertTrue(PageBridge.Activity(nil).hidden)
  }
}
