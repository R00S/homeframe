import XCTest

/// TV time for kids (#364) by the remote: the home screen's who's-watching
/// tile, the picker, a kid's own PIN on the pad, a grown-up's PIN for more time.
/// Like TVFlowUITests it expects a paired app: here, paired with the stand-in
/// server `tools/kid-time-standin.py` (kids Robin, Sam with PIN 4321, Kai; the
/// grown-up PIN 1234). `TEST_RUNNER_HF_KID=who` (nobody picked yet) or `up`
/// (Robin picked, no time left) says which way the stand-in was started.
final class TVKidTimeUITests: XCTestCase {
    private let app = XCUIApplication()
    private let remote = XCUIRemote.shared
    private var scenario: String { ProcessInfo.processInfo.environment["HF_KID"] ?? "" }

    override func setUp() {
        continueAfterFailure = false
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
            while focused != id && steps < 8 { press(direction); steps += 1 }
        }
        XCTAssertEqual(focused, id, file: file, line: line)
    }

    /// The PIN pad's keys by the arrows, from wherever the focus is on it.
    private func type(_ keys: [String]) {
        let grid = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["del", "0", "ok"]]
        func spot(_ key: String) -> (Int, Int) {
            for (r, row) in grid.enumerated() { if let c = row.firstIndex(of: key) { return (r, c) } }
            return (0, 0)
        }
        for key in keys {
            let here = spot(String(focused.dropFirst("kidtime-pin-".count)))
            let there = spot(key)
            press(there.0 > here.0 ? .down : .up, abs(there.0 - here.0))
            press(there.1 > here.1 ? .right : .left, abs(there.1 - here.1))
            XCTAssertEqual(focused, "kidtime-pin-" + key)
            press(.select)
        }
    }

    /// Wait until `element` is gone (the pad or the screen closed).
    private func gone(_ element: XCUIElement, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        let done = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: element)
        XCTAssertEqual(XCTWaiter.wait(for: [done], timeout: 6), .completed, what, file: file, line: line)
    }

    private func openPicker() -> XCUIElement {
        app.launch()
        let tile = app.buttons["tile-kidtime"]
        XCTAssertTrue(tile.waitForExistence(timeout: 30), "the home screen has the who's-watching tile")
        sleep(2)
        shot("kid-1-home")
        press(.down, 2)
        walk(to: "tile-kidtime")
        return tile
    }

    /// Nobody picked yet: the tile asks; Sam has a PIN, so picking Sam opens the
    /// pad; a wrong one is refused, the right one picks Sam and goes back home.
    func testPickingAKidWithAPinByTheRemote() throws {
        try XCTSkipUnless(scenario == "who", "needs the server's who scenario")
        let tile = openPicker()
        XCTAssertTrue(tile.label.contains("Who's watching?"), tile.label)
        press(.select)
        XCTAssertTrue(app.buttons["kidtime-face-robin"].waitForExistence(timeout: 5))
        sleep(1)
        XCTAssertEqual(focused, "kidtime-face-robin", "focus starts on the first face")
        shot("kid-2-picker")
        walk(to: "kidtime-face-sam")
        press(.select)
        XCTAssertTrue(app.buttons["kidtime-pin-1"].waitForExistence(timeout: 5), "Sam has a PIN: the pad")
        sleep(1)
        XCTAssertEqual(focused, "kidtime-pin-1")
        type(["9", "9", "9", "9", "ok"])
        let error = app.staticTexts["kidtime-error"]
        XCTAssertTrue(error.waitForExistence(timeout: 5), "a wrong PIN is said")
        XCTAssertEqual(error.label, "That PIN isn't right")
        shot("kid-3-pin-wrong")
        type(["4", "3", "2", "1"])
        shot("kid-4-pin-typed")
        type(["ok"])
        gone(app.buttons["kidtime-pin-1"], "picked: back home")
        sleep(2)
        XCTAssertTrue(tile.label.contains("Sam"), tile.label)
        XCTAssertTrue(tile.label.contains("25 min left"), tile.label)
        shot("kid-5-home-sam")
        // Menu on the pad goes back to the picker, not out of it.
        press(.select)
        XCTAssertTrue(app.buttons["kidtime-face-robin"].waitForExistence(timeout: 5))
        sleep(1)
        walk(to: "kidtime-adult")
        press(.select)
        XCTAssertTrue(app.buttons["kidtime-pin-1"].waitForExistence(timeout: 5))
        press(.menu)
        XCTAssertTrue(app.buttons["kidtime-face-robin"].waitForExistence(timeout: 5), "Menu closes the pad")
        press(.menu)
        gone(app.buttons["kidtime-face-robin"], "and Menu again goes home")
        XCTAssertTrue(tile.exists)
    }

    /// Robin's time is up: the screen says so and a grown-up's PIN adds 15 minutes.
    func testTimesUpTakesAGrownUpsPin() throws {
        try XCTSkipUnless(scenario == "up", "needs the server's up scenario")
        let tile = openPicker()
        XCTAssertTrue(tile.label.contains("Robin"), tile.label)
        XCTAssertTrue(tile.label.contains("Done for today"), tile.label)
        press(.select)
        let more = app.buttons["kidtime-more-15"]
        XCTAssertTrue(more.waitForExistence(timeout: 5), "time's up: the more-time buttons")
        sleep(1)
        XCTAssertEqual(focused, "kidtime-more-15")
        shot("kid-6-time-up")
        press(.select)
        XCTAssertTrue(app.buttons["kidtime-pin-1"].waitForExistence(timeout: 5))
        sleep(1)
        type(["1", "2", "3", "4"])
        shot("kid-7-grown-up-pin")
        type(["ok"])
        gone(app.buttons["kidtime-pin-1"], "taken: back home")
        sleep(2)
        XCTAssertTrue(tile.label.contains("15 min left"), tile.label)
        shot("kid-8-home-more")
    }
}
