import XCTest

/// What caught up with the Android TV app (#376), by the remote: the air line
/// in the At home card, the named-page tabs, the guests' Wi-Fi card, and the
/// Watch screen's Twitch and Jellyfin rows. Expects the app paired with the
/// stand-in server started as `tools/tv-standin.py <port> catchup`, and
/// `TEST_RUNNER_HF_KID=catchup`.
final class TVCatchUpUITests: XCTestCase {
    private let app = XCUIApplication()
    private let remote = XCUIRemote.shared
    private var scenario: String { ProcessInfo.processInfo.environment["HF_KID"] ?? "" }

    override func setUpWithError() throws {
        continueAfterFailure = false
        try XCTSkipUnless(scenario == "catchup", "needs the server's catchup scenario")
    }

    private func shot(_ name: String) {
        let image = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: image)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        guard let folder = ProcessInfo.processInfo.environment["HF_SHOTS"] else { return }
        try? image.pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name + ".png"))
    }

    private func press(_ button: XCUIRemote.Button, _ times: Int = 1) {
        for _ in 0..<times {
            remote.press(button)
            usleep(450_000)
        }
    }

    private var focused: String {
        let element = app.descendants(matching: .any).matching(NSPredicate(format: "hasFocus == true")).firstMatch
        guard element.exists else { return "" }
        return element.identifier.isEmpty ? element.label : element.identifier
    }

    private func walk(to id: String, file: StaticString = #filePath, line: UInt = #line) {
        for direction in [XCUIRemote.Button.left, .right] {
            var steps = 0
            while focused != id && steps < 10 { press(direction); steps += 1 }
        }
        XCTAssertEqual(focused, id, file: file, line: line)
    }

    private func gone(_ element: XCUIElement, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        let done = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: element)
        XCTAssertEqual(XCTWaiter.wait(for: [done], timeout: 6), .completed, what, file: file, line: line)
    }

    private func text(_ words: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    private func home(_ arguments: [String] = []) {
        app.launchArguments = arguments
        app.launch()
        XCTAssertTrue(app.buttons["tile-wifi"].waitForExistence(timeout: 30), "the home screen has the Wi-Fi tile")
        sleep(2)
    }

    /// The air line and the pages: Menu on a later page shows the first again.
    func testTheAirLineAndNamedPages() {
        home()
        XCTAssertTrue(text("Pollen high: trees").waitForExistence(timeout: 5), "the air line is in At home")
        XCTAssertTrue(app.buttons["page-tile-light.lamp"].exists, "the first page's tiles show")
        XCTAssertTrue(app.buttons["page-tile-light.desk"].label.contains("Desk"), "named by the house")
        shot("catchup-1-home")
        // From the apps row up into the pages row: its lit name takes the focus.
        press(.down, 3)
        press(.up)
        XCTAssertEqual(focused, "page-0")
        walk(to: "page-1")
        press(.select)
        XCTAssertTrue(app.buttons["page-tile-scene.movie"].waitForExistence(timeout: 3))
        XCTAssertFalse(app.buttons["page-tile-light.lamp"].exists)
        XCTAssertEqual(focused, "page-1", "the focus stays on the page picked")
        shot("catchup-2-page-movie")
        press(.menu)
        XCTAssertTrue(app.buttons["page-tile-light.lamp"].waitForExistence(timeout: 3), "Menu: the first page")
        XCTAssertEqual(focused, "page-0")
        walk(to: "page-2")
        press(.select)
        XCTAssertTrue(text("Nothing on this page").waitForExistence(timeout: 3))
        shot("catchup-3-page-empty")
        // Left on a later page, the row goes back to the first a minute after the focus leaves it.
        press(.down)
        XCTAssertNotEqual(focused, "page-2")
        sleep(UInt32(55))
        XCTAssertFalse(app.buttons["page-tile-light.lamp"].exists, "not yet")
        XCTAssertTrue(app.buttons["page-tile-light.lamp"].waitForExistence(timeout: 12), "back to the first page")
    }

    /// The guests' Wi-Fi: the code, the name and the password, asked for over the socket.
    func testTheGuestWifiCard() {
        home()
        press(.down, 3)
        walk(to: "tile-wifi")
        press(.select)
        let ssid = app.staticTexts["wifi-ssid"]
        XCTAssertTrue(ssid.waitForExistence(timeout: 8), "the card came")
        XCTAssertEqual(ssid.label, "Den Guests")
        XCTAssertEqual(app.staticTexts["wifi-password"].label, "sunny-otter-42")
        XCTAssertTrue(app.descendants(matching: .any)["wifi-code"].exists, "the code is drawn")
        sleep(1)
        shot("catchup-4-wifi")
        press(.menu)
        gone(ssid, "Menu goes home")
    }

    /// The Watch screen: Twitch's live channels, then Jellyfin's lists; without
    /// the apps on this Apple TV, Select says to install them.
    func testTheWatchScreen() {
        home()
        press(.down, 3)
        walk(to: "tile-watch")
        press(.select)
        let farm = app.buttons["twitch-11"]
        XCTAssertTrue(farm.waitForExistence(timeout: 8), "Twitch's row")
        XCTAssertTrue(farm.label.contains("Cozy Farm · 85 watching"), farm.label)
        XCTAssertTrue(app.buttons["media-jellyfin/m1"].waitForExistence(timeout: 5), "Jellyfin's New")
        XCTAssertTrue(app.buttons["media-jellyfin/e1"].label.contains("S2E5 · The Fog"))
        XCTAssertTrue(text("Basement · Continue watching").exists)
        XCTAssertFalse(text("Next up").exists, "an empty list is left out")
        sleep(2)
        shot("catchup-5-watch")
        XCTAssertEqual(focused, "twitch-11")
        press(.select)
        XCTAssertTrue(text("Install the Twitch app").waitForExistence(timeout: 6), "no Twitch here: say so")
        shot("catchup-6-no-twitch")
        press(.down)
        XCTAssertEqual(focused, "media-jellyfin/m1")
        press(.select)
        XCTAssertTrue(text("Install the Jellyfin app").waitForExistence(timeout: 6))
    }

    /// The same screens in Arabic, right to left.
    func testArabic() {
        home(["-AppleLanguages", "(ar)", "-AppleLocale", "ar"])
        XCTAssertTrue(app.buttons["page-0"].exists)
        shot("catchup-7-home-ar")
        press(.down, 3)
        walk(to: "tile-wifi")
        press(.select)
        XCTAssertTrue(app.staticTexts["wifi-ssid"].waitForExistence(timeout: 8))
        XCTAssertTrue(text("وجّه كاميرا هاتفك").exists)
        sleep(1)
        shot("catchup-8-wifi-ar")
        press(.menu)
        walk(to: "tile-watch")
        press(.select)
        XCTAssertTrue(app.buttons["twitch-11"].waitForExistence(timeout: 8))
        XCTAssertTrue(text("مباشر الآن على Twitch").exists)
        sleep(2)
        shot("catchup-9-watch-ar")
    }
}
