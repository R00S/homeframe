import CoreGraphics
import CoreImage
import XCTest
@testable import HomeframeTV

/// The guests' Wi-Fi card (#370) as the server's `tv_answer` to `tv_wifi` carries it.
final class GuestWifiTests: XCTestCase {
    private func answer(_ wifi: [String: Any], ok: Bool = true) -> J {
        J(["id": 4, "ok": ok, "wifi": wifi] as [String: Any])
    }

    func testTheCardReadsAsTheAndroidTVAppReadsIt() throws {
        let card = try XCTUnwrap(WifiCard(answer: answer([
            "ssid": "Our Guests", "security": "WPA", "qr": "WIFI:T:WPA;S:Our Guests;P:hunter22;;",
            "password": "hunter22", "hidden": true,
        ])))
        XCTAssertEqual(card.ssid, "Our Guests")
        XCTAssertEqual(card.password, "hunter22")
        XCTAssertTrue(card.hidden)
        XCTAssertFalse(card.asks)
    }

    func testAKidOrGuestTVGetsTheCodeOnlyAndSaysToAsk() throws {
        // The server leaves the password out for a Kid or Guest TV; the code still joins.
        let card = try XCTUnwrap(WifiCard(answer: answer(["ssid": "Home", "qr": "WIFI:T:WPA;S:Home;P:x;;"])))
        XCTAssertEqual(card.security, "WPA")
        XCTAssertEqual(card.password, "")
        XCTAssertTrue(card.asks)
        // An open network has no password to ask for.
        let open = try XCTUnwrap(WifiCard(answer: answer(["ssid": "Cafe", "security": "nopass", "qr": "WIFI:T:nopass;S:Cafe;;"])))
        XCTAssertFalse(open.asks)
    }

    func testNoCardWhenRefusedOrBroken() {
        XCTAssertNil(WifiCard(answer: nil))
        XCTAssertNil(WifiCard(answer: answer(["ssid": "Home", "qr": "WIFI:S:Home;;"], ok: false)))
        XCTAssertNil(WifiCard(answer: answer(["ssid": "", "qr": "WIFI:S:x;;"])))
        XCTAssertNil(WifiCard(answer: answer(["ssid": "Home", "qr": "https://example.com"])))
    }

    func testTheCodeReadsBackAsTheServersText() throws {
        for text in ["WIFI:T:WPA;S:Our Guests;P:hunter22;;", "WIFI:T:WPA;S:Café \\;Bar;P:pässwörd;H:true;;"] {
            let modules = try XCTUnwrap(QRModules.make(text))
            // Level M, version 1 is 21 modules a side; a version adds four.
            XCTAssertEqual((modules.size - 21) % 4, 0)
            XCTAssertTrue(modules.isDark(0, 0) && modules.isDark(6, 6) && !modules.isDark(1, 1),
                          "the finder pattern sits in the corner")
            XCTAssertEqual(try decode(modules), text)
        }
        XCTAssertNil(QRModules.make(""))
    }

    /// The modules drawn as the screen draws them (black on white, the quiet
    /// zone around), read back by Core Image's QR reader as a phone's camera would.
    /// (Vision's barcode reader needs the Neural Engine, which the Simulator lacks.)
    private func decode(_ modules: QRModules) throws -> String? {
        let cell = 8, side = (modules.size + QRModules.quiet * 2) * cell
        let context = try XCTUnwrap(CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side,
                                              space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue))
        context.setFillColor(gray: 1, alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: side, height: side))
        context.setFillColor(gray: 0, alpha: 1)
        for y in 0..<modules.size {
            for x in 0..<modules.size where modules.isDark(x, y) {
                context.fill(CGRect(x: (x + QRModules.quiet) * cell, y: side - (y + QRModules.quiet + 1) * cell,
                                    width: cell, height: cell))
            }
        }
        let image = try XCTUnwrap(context.makeImage())
        let detector = try XCTUnwrap(CIDetector(ofType: CIDetectorTypeQRCode, context: nil,
                                                options: [CIDetectorAccuracy: CIDetectorAccuracyHigh]))
        let found = detector.features(in: CIImage(cgImage: image)).compactMap { $0 as? CIQRCodeFeature }
        return found.first?.messageString
    }
}

/// The air line (#371) in the At home card.
final class AirLineTests: XCTestCase {
    func testTheAirLineShowsWhereTheCardAsksForIt() {
        let top = J(["config": ["info_panel": ["air"]], "air": ["text": "Pollen high: trees", "kind": "pollen"]] as [String: Any])
        let bundle = TVBundle(top)
        XCTAssertEqual(bundle.air, AirLine(text: "Pollen high: trees", kind: "pollen"))
        let lines = HomeLogic.infoLines(bundle.config, states: [:], hour: 10, air: bundle.air)
        XCTAssertEqual(lines.map(\.text), ["Pollen high: trees"])
        XCTAssertEqual(lines.first?.symbol, "leaf.fill")
        // Not asked for, or nothing to say: no line.
        XCTAssertTrue(HomeLogic.infoLines(TVConfig(J(["info_panel": ["people"]] as [String: Any])), states: [:],
                                          hour: 10, air: bundle.air).isEmpty)
        XCTAssertNil(TVBundle(J(["air": ["text": " "]] as [String: Any])).air)
        XCTAssertEqual(HomeLogic.airSymbol("uv"), "sun.max.fill")
        XCTAssertEqual(HomeLogic.airSymbol("damp"), "humidity.fill")
        XCTAssertEqual(HomeLogic.airSymbol("smoke"), "aqi.medium")
    }
}

/// The room board's named pages (#353).
final class BoardPagesTests: XCTestCase {
    private let raw: [[String: Any]] = [
        ["name": "Lights", "tiles": [["entity": "light.lamp", "label": "Lamp"], ["entity": "light.desk", "label": ""]]],
        ["name": "Movie", "tiles": [["entity": "scene.movie", "label": "Movie time"], ["entity": "scene.movie", "label": ""]]],
        ["name": "Empty", "tiles": []],
    ]

    func testPagesReadAndShowFromTwoUp() {
        let config = TVConfig(J(["pages": raw] as [String: Any]))
        XCTAssertEqual(config.pages.map(\.name), ["Lights", "Movie", "Empty"])
        XCTAssertTrue(BoardPages.shown(config.pages))
        XCTAssertFalse(BoardPages.shown(Array(config.pages.prefix(1))))
        XCTAssertEqual(BoardPages.ids(config.pages[1]), ["scene.movie"])
        XCTAssertEqual(BoardPages.labels(config.pages[0]), ["light.lamp": "Lamp"])
        XCTAssertEqual(BoardPages.page(config.pages, at: 9)?.name, "Empty")
        // Their tiles are subscribed to, so they show their state.
        let ids = HAStates.subscribed(config, lights: [])
        XCTAssertTrue(ids.contains("light.desk") && ids.contains("scene.movie"))
        XCTAssertFalse(HAStates.subscribed(TVConfig(J(["pages": Array(raw.prefix(1))] as [String: Any])), lights: [])
            .contains("light.lamp"), "one page is not shown, so not subscribed")
    }

    func testALaterPageGoesBackToTheFirst() {
        XCTAssertEqual(BoardPages.backTo(2, inRow: true), 0)
        XCTAssertNil(BoardPages.backTo(0, inRow: true), "Menu on the first page leaves as always")
        XCTAssertNil(BoardPages.backTo(2, inRow: false))
        XCTAssertTrue(BoardPages.returns(1, inRow: false))
        XCTAssertFalse(BoardPages.returns(1, inRow: true), "not while the focus is in the row")
        XCTAssertFalse(BoardPages.returns(0, inRow: false))
        XCTAssertEqual(BoardPages.returnSeconds, 60)
    }
}

/// Jellyfin's and Emby's rows (#354) and Twitch's Live now (#343).
final class MediaRowsTests: XCTestCase {
    func testTheLibraryReadsInTheAndroidTVAppsOrder() {
        let body = J(["servers": [
            ["kind": "jellyfin", "name": "Basement", "app": "org.jellyfin.androidtv", "rows": [
                "new": [["rating_key": "a1", "server": "jellyfin", "type": "movie", "title": "Up", "year": 2009,
                         "poster": "/media/jellyfin/image/a1/poster"]],
                "continue": [["rating_key": "e5", "server": "jellyfin", "type": "episode", "title": "Bluey",
                              "episode": "S2E5", "episode_title": "Daddy Robot", "progress": 0.4, "poster": ""]],
                "next_up": [], "favorites": [["rating_key": "", "title": "no id"]],
            ]],
            ["kind": "emby", "name": "", "rows": ["favorites": [["rating_key": "m9", "server": "emby", "title": "Heat"]]]],
            ["kind": "plex", "name": "not ours", "rows": ["new": [["rating_key": "x"]]]],
        ]] as [String: Any])
        let servers = MediaRows.servers(body)
        XCTAssertEqual(servers.map(\.name), ["Basement", "Emby"])
        let rows = MediaRows.rows(servers)
        XCTAssertEqual(rows.map(\.id), ["jellyfin/new", "jellyfin/continue", "emby/favorites"])
        XCTAssertEqual(rows[0].cards[0].subline, "2009")
        XCTAssertEqual(rows[1].cards[0].subline, "S2E5 · Daddy Robot")
        XCTAssertEqual(rows[1].cards[0].progress, 0.4)
        XCTAssertNil(rows[0].cards[0].progress)
        XCTAssertEqual(MediaRows.servers(J(nil)), [])
    }

    func testTitlesOpenTheirServersApp() {
        let jelly = MediaCard(J(["rating_key": "a1", "server": "jellyfin"] as [String: Any]))
        XCTAssertEqual(MediaRows.link(jelly).app, "Jellyfin")
        XCTAssertEqual(MediaRows.link(jelly).urls.map(\.absoluteString), ["jellyfin://", "swiftfin://"])
        let emby = MediaCard(J(["rating_key": "m9", "server": "emby"] as [String: Any]))
        XCTAssertEqual(MediaRows.link(emby).urls.map(\.absoluteString), ["emby://"])
    }

    func testLiveChannelsReadSafely() {
        let body = J(["live": [
            ["id": "1", "name": "Farmer", "login": "farmer_99", "game": "Cozy Farm", "viewers": 85,
             "thumbnail": "/media/twitch/image/1/thumb?v=2", "avatar": "https://evil.example/a.png"],
            ["id": "2", "name": "Ünïcode", "login": "Ünïcode", "viewers": -3],
            ["id": "", "name": "no id"],
        ]] as [String: Any])
        let live = MediaRows.live(body)
        XCTAssertEqual(live.map(\.id), ["1", "2"])
        XCTAssertEqual(live[0].thumbnail, "/media/twitch/image/1/thumb?v=2")
        XCTAssertEqual(live[0].avatar, "", "pictures come only from the server")
        XCTAssertEqual(live[1].login, "", "a login Twitch would not write is not put in a link")
        XCTAssertNil(live[1].viewers)
        XCTAssertEqual(MediaRows.link(live[0]).urls.map(\.absoluteString), ["twitch://stream/farmer_99", "twitch://"])
        XCTAssertEqual(MediaRows.link(live[1]).urls.map(\.absoluteString), ["twitch://"])
        XCTAssertEqual(TVL10n.twitchWatching(85), "85 watching")
    }

    func testTheConfigSaysWhichRowsThisTVShows() {
        let top = J(["config": ["library_rows": true, "twitch_live": true,
                                "entities": ["guest_mode": "input_boolean.guest"]],
                     "media_servers": [["kind": "jellyfin", "name": "Basement"]], "wifi": true] as [String: Any])
        let bundle = TVBundle(top)
        XCTAssertTrue(bundle.config.libraryRows && bundle.config.twitchLive && bundle.wifi)
        XCTAssertTrue(bundle.config.guestHidePersonal)
        XCTAssertEqual(bundle.mediaServers, ["jellyfin"])
        XCTAssertTrue(bundle.config.entities.ids.contains("input_boolean.guest"))
        XCTAssertFalse(TVBundle(J([:] as [String: Any])).wifi)
    }
}
