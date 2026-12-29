import XCTest
@testable import HomeframeTV

/// The server's `kid_time` block as backend tv/kid_time.py `block_for` writes it.
private func block(viewer: String = "", day: String = "2026-12-29", atMs: Double = 0, pin: Bool = true,
                   warn: Int = 5, people: [[String: Any]]? = nil) -> [String: Any] {
    [
        "on": true, "viewer": viewer, "warn_minutes": warn, "pin": pin, "day": day, "at_ms": atMs,
        "people": people ?? [robin(), sam()],
    ]
}

private func robin(_ extra: [String: Any] = [:]) -> [String: Any] {
    ["id": "robin", "name": "Robin", "colour": "#3b82f6", "photo": "/api/tv/kid-time/photo/robin?v=3",
     "crop": ["focal_x": 0.4, "focal_y": 0.3, "zoom": 1.5], "pin": false, "limited": true,
     "open": true, "gate_open": true, "chores_left": 0, "allowed": 60, "used_s": 1500, "left_s": 2100,
     "ends_ms": 0, "bedtime_up": false, "blocked": ["com.netflix.ninja"], "free": [],
     "console": ["open": true]].merging(extra) { $1 }
}

private func sam(_ extra: [String: Any] = [:]) -> [String: Any] {
    ["id": "sam", "name": "Sam", "colour": "", "photo": "", "pin": true, "limited": true,
     "left_s": 900].merging(extra) { $1 }
}

private func info(_ raw: [String: Any]) -> KidTimeInfo? { KidTimeInfo(J(raw)) }

final class KidTimeLogicTests: XCTestCase {
    func testTheBlockReadsWithTheAndroidAppsFieldNames() throws {
        let read = try XCTUnwrap(info(block(viewer: "robin", atMs: 1_000)))
        XCTAssertEqual(read.viewer, "robin")
        XCTAssertEqual(read.day, "2026-12-29")
        XCTAssertEqual(read.atMs, 1_000)
        XCTAssertTrue(read.pin)
        XCTAssertEqual(read.people.map(\.id), ["robin", "sam"])
        let kid = read.people[0]
        XCTAssertEqual(kid.name, "Robin")
        XCTAssertEqual(kid.leftS, 2100)
        XCTAssertEqual(kid.crop, FaceCrop(x: 0.4, y: 0.3, zoom: 1.5))
        XCTAssertTrue(kid.hasConsole)
        XCTAssertFalse(kid.pin)
        XCTAssertTrue(read.people[1].pin)
        XCTAssertFalse(read.people[1].hasConsole)
        // Missing fields are the Android app's defaults: open, gate open, the usual crop.
        XCTAssertTrue(read.people[1].open)
        XCTAssertTrue(read.people[1].gateOpen)
        XCTAssertEqual(read.people[1].crop, FaceCrop())
    }

    func testABlockThatIsOffOrMissingIsATVThatDoesNotAsk() {
        XCTAssertNil(KidTimeInfo(J(nil)))
        XCTAssertNil(KidTimeInfo(J(["on": false, "viewer": "robin"])))
        XCTAssertNil(KidTimeInfo(J("text")))
    }

    func testTimeLeftIsTheServersAndStopsAtBedtimeByTheServersClock() {
        var kid = KidDay(id: "robin", name: "Robin", limited: true, leftS: 1800)
        XCTAssertEqual(KidTimeLogic.leftSeconds(kid, nowMs: 5_000_000), 1800)
        kid.endsMs = 5_000_000 + 600_000
        XCTAssertEqual(KidTimeLogic.leftSeconds(kid, nowMs: 5_000_000), 600, "bedtime in 10 minutes")
        XCTAssertEqual(KidTimeLogic.leftSeconds(kid, nowMs: 5_700_000), 0, "never below zero")
        XCTAssertTrue(KidTimeLogic.bedtime(kid, nowMs: 5_600_000))
        XCTAssertFalse(KidTimeLogic.bedtime(kid, nowMs: 5_599_999))
        kid.leftS = -5
        XCTAssertEqual(KidTimeLogic.leftSeconds(kid, nowMs: 0), 0)
    }

    func testTheSkewIsTakenFromAStampedBlockOnly() {
        XCTAssertEqual(KidTimeLogic.skew(KidTimeInfo(atMs: 10_000), localMs: 4_000), 6_000)
        XCTAssertEqual(KidTimeLogic.skew(KidTimeInfo(atMs: 0), localMs: 4_000), 0)
        XCTAssertEqual(KidTimeLogic.skew(nil, localMs: 4_000), 0)
    }

    func testAFacesWordsFollowTheAndroidOrder() {
        var kid = KidDay(id: "k", limited: false, leftS: 0)
        XCTAssertEqual(KidTimeLogic.state(kid, nowMs: 0), .free)
        kid.limited = true
        kid.gateOpen = false
        XCTAssertEqual(KidTimeLogic.state(kid, nowMs: 0), .chores, "chores first comes before anything")
        kid.gateOpen = true
        kid.bedtimeUp = true
        XCTAssertEqual(KidTimeLogic.state(kid, nowMs: 0), .bedtime)
        kid.bedtimeUp = false
        XCTAssertEqual(KidTimeLogic.state(kid, nowMs: 0), .done)
        kid.leftS = 60
        XCTAssertEqual(KidTimeLogic.state(kid, nowMs: 0), .left)
        kid.open = false
        XCTAssertEqual(KidTimeLogic.state(kid, nowMs: 0), .done)
    }

    func testTheCardIsWhyTheScreenIsUp() {
        XCTAssertEqual(KidTimeLogic.card(nil, nowMs: 0), .who)
        XCTAssertEqual(KidTimeLogic.card(info(block(viewer: "")), nowMs: 0), .who)
        XCTAssertEqual(KidTimeLogic.card(info(block(viewer: "adult")), nowMs: 0), .who)
        XCTAssertEqual(KidTimeLogic.card(info(block(viewer: "robin")), nowMs: 0), .who, "time left: the picker")
        XCTAssertEqual(KidTimeLogic.card(info(block(viewer: "robin", people: [robin(["left_s": 0])])), nowMs: 0),
                       .timeUp(bedtime: false))
        XCTAssertEqual(KidTimeLogic.card(info(block(viewer: "robin", people: [robin(["ends_ms": 1_000.0])])),
                                         nowMs: 2_000), .timeUp(bedtime: true))
        XCTAssertEqual(KidTimeLogic.card(info(block(viewer: "robin", people: [robin(["gate_open": false])])),
                                         nowMs: 0), .chores)
        XCTAssertEqual(KidTimeLogic.card(info(block(viewer: "robin", people: [robin(["limited": false, "left_s": 0])])),
                                         nowMs: 0), .who, "a kid with no limit is never stopped")
    }

    func testTheHeadsUpComesOnceAViewersDay() {
        XCTAssertTrue(KidTimeLogic.shouldWarn(leftS: 300, warnMinutes: 5, warned: "", key: "robin:d"))
        XCTAssertFalse(KidTimeLogic.shouldWarn(leftS: 301, warnMinutes: 5, warned: "", key: "robin:d"))
        XCTAssertFalse(KidTimeLogic.shouldWarn(leftS: 0, warnMinutes: 5, warned: "", key: "robin:d"))
        XCTAssertFalse(KidTimeLogic.shouldWarn(leftS: 120, warnMinutes: 5, warned: "robin:d", key: "robin:d"))
        XCTAssertTrue(KidTimeLogic.shouldWarn(leftS: 120, warnMinutes: 5, warned: "robin:d", key: "robin:e"))
    }

    func testTimeRanOutOnlyWhenItWasSeenRunning() {
        XCTAssertTrue(KidTimeLogic.timeRanOut(before: 5, now: 0, shown: "", key: "k"))
        XCTAssertFalse(KidTimeLogic.timeRanOut(before: nil, now: 0, shown: "", key: "k"), "already up when opened")
        XCTAssertFalse(KidTimeLogic.timeRanOut(before: 0, now: 0, shown: "", key: "k"))
        XCTAssertFalse(KidTimeLogic.timeRanOut(before: 5, now: 0, shown: "k", key: "k"))
        XCTAssertFalse(KidTimeLogic.timeRanOut(before: 50, now: 45, shown: "", key: "k"))
    }

    func testMinutesRoundUp() {
        XCTAssertEqual(KidTimeLogic.minutes(1), 1)
        XCTAssertEqual(KidTimeLogic.minutes(60), 1)
        XCTAssertEqual(KidTimeLogic.minutes(61), 2)
        XCTAssertEqual(KidTimeLogic.minutes(0), 0)
        XCTAssertEqual(KidTimeLogic.minutes(-3), 0)
    }

    func testThePinPadTakesFourToTwelveDigits() {
        var pin = ""
        for key in ["1", "2", "x", "3", "٤", "del", "4"] { pin = KidTimeLogic.pinAfter(pin, key) }
        XCTAssertEqual(pin, "124")
        XCTAssertFalse(KidTimeLogic.pinReady(pin))
        pin = KidTimeLogic.pinAfter(pin, "5")
        XCTAssertTrue(KidTimeLogic.pinReady(pin))
        for _ in 0..<20 { pin = KidTimeLogic.pinAfter(pin, "9") }
        XCTAssertEqual(pin.count, 12)
        XCTAssertEqual(KidTimeLogic.pinAfter("", "del"), "")
    }

    func testANewDayOnThisTVsClockAsksAgain() {
        XCTAssertFalse(KidTimeLogic.newDay(last: "", today: "2026-12-29"), "the first look is not a new day")
        XCTAssertFalse(KidTimeLogic.newDay(last: "2026-12-29", today: "2026-12-29"))
        XCTAssertTrue(KidTimeLogic.newDay(last: "2026-12-29", today: "2026-12-30"))
        XCTAssertEqual(KidTimeLogic.localDay(Fixed.date(2026, 12, 29, 23, 59), calendar: Fixed.calendar), "2026-12-29")
        XCTAssertEqual(KidTimeLogic.localDay(Fixed.date(2026, 12, 30, 0, 1), calendar: Fixed.calendar), "2026-12-30")
    }

    func testAPhotoIsOnTheTVsOwnServerAndAColorIsReadFromHex() {
        XCTAssertEqual(KidTimeLogic.photoURL(hub: "http://192.0.2.7:8520/", photo: "/api/tv/kid-time/photo/robin?v=3")?
            .absoluteString, "http://192.0.2.7:8520/api/tv/kid-time/photo/robin?v=3")
        XCTAssertEqual(KidTimeLogic.photoURL(hub: "http://192.0.2.7:8520", photo: "x.jpg")?.absoluteString,
                       "http://192.0.2.7:8520/x.jpg")
        XCTAssertNil(KidTimeLogic.photoURL(hub: "http://192.0.2.7:8520", photo: " "))
        XCTAssertNil(KidTimeLogic.photoURL(hub: "", photo: "/a"))
        let blue = KidTimeLogic.rgb("#3b82f6")
        XCTAssertEqual(blue?.r ?? 0, 0x3b / 255, accuracy: 0.001)
        XCTAssertEqual(blue?.b ?? 0, 0xf6 / 255, accuracy: 0.001)
        XCTAssertEqual(KidTimeLogic.rgb("#fff")?.g ?? 0, 1, accuracy: 0.001)
        XCTAssertNil(KidTimeLogic.rgb("blue"))
        XCTAssertNil(KidTimeLogic.rgb("#12345g"))
        XCTAssertNil(KidTimeLogic.rgb("#+12345"))
        let face = KidTimeLogic.face(FaceCrop(x: 1.4, y: -1, zoom: 9))
        XCTAssertEqual(face.x, 1)
        XCTAssertEqual(face.y, 0)
        XCTAssertEqual(face.zoom, 4)
    }

    func testWhatThePadSendsIsTheServersSocketOps() {
        let pick = J(KidTimeLogic.send(.kid("sam"), pin: "4321"))
        XCTAssertEqual(pick["type"].str, "kid_time")
        XCTAssertEqual(pick["op"].str, "viewer")
        XCTAssertEqual(pick["person"].str, "sam")
        XCTAssertEqual(pick["pin"].str, "4321")
        let adult = J(KidTimeLogic.send(.adult, pin: "1234"))
        XCTAssertEqual(adult["op"].str, "viewer")
        XCTAssertEqual(adult["person"].str, "adult")
        let more = J(KidTimeLogic.send(.more("robin", 30), pin: "1234"))
        XCTAssertEqual(more["op"].str, "more")
        XCTAssertEqual(more["minutes"].int, 30)
        XCTAssertFalse(more["kind"].exists, "TV time is the server's default kind")
        let console = J(KidTimeLogic.send(.console("robin"), pin: "1234"))
        XCTAssertEqual(console["op"].str, "more")
        XCTAssertEqual(console["kind"].str, "console")
        XCTAssertEqual(console["minutes"].int, 15)
        let gate = J(KidTimeLogic.send(.gate("robin"), pin: "1234"))
        XCTAssertEqual(gate["op"].str, "gate")
        XCTAssertEqual(gate["person"].str, "robin")
        let free = J(KidTimeLogic.pick("robin"))
        XCTAssertFalse(free["pin"].exists, "a kid without a PIN is picked with none")
        XCTAssertEqual(J(KidTimeLogic.ask)["op"].str, "ask")
    }

    func testARefusalIsSaidByItsCode() {
        XCTAssertNil(KidTimeLogic.problem(code: "", picking: false))
        XCTAssertEqual(KidTimeLogic.problem(code: "pin_wrong", picking: false), .pinWrong)
        XCTAssertEqual(KidTimeLogic.problem(code: "pin_wrong", picking: true), .pinWrongKid)
        XCTAssertEqual(KidTimeLogic.problem(code: "rate_limited", picking: false), .pinWait)
        XCTAssertEqual(KidTimeLogic.problem(code: "off", picking: false), .failed)
        XCTAssertTrue(KidTimeLogic.closes(op: "viewer"))
        XCTAssertTrue(KidTimeLogic.closes(op: "more"))
        XCTAssertTrue(KidTimeLogic.closes(op: "gate"))
        XCTAssertFalse(KidTimeLogic.closes(op: "ask"))
    }

    func testTheWordsAreThereInEnglish() {
        XCTAssertEqual(TVL10n.kidLeft(35), "35 min left")
        XCTAssertEqual(TVL10n.kidMinutesLeft(1), "1 minute left")
        XCTAssertEqual(TVL10n.kidMinutesLeft(4), "4 minutes left")
        XCTAssertEqual(TVL10n.kidChoresBody(1), "1 chore to go before TV")
        XCTAssertEqual(TVL10n.kidConsoleMore("Robin", 15), "Robin · +15 min")
        XCTAssertEqual(TVL10n.kidPinConsole(15, "Robin"), "A grown-up's PIN: 15 more min of console time for Robin")
        XCTAssertEqual(TVL10n.kidWarnTitle("Robin"), "Robin, TV time is almost up")
    }
}

private let identity = TVIdentity(version: "0.1.0", bundleId: "app.homeframe.ios", model: "AppleTV14,1",
                                  system: "tvOS 26.2")
private let pairing = TVPairing(hubURL: "http://192.0.2.7:8520", pairServer: "http://192.0.2.7:8080",
                                tvId: "den-tv", room: "den", token: "k1", discoverySecret: "d1")

@MainActor
final class TVHouseKidTimeTests: XCTestCase {
    private func connected() async -> (TVHouse, FakeHubSocket) {
        let connector = FakeHubConnector()
        let house = TVHouse(pairing: pairing, connector: connector, transport: FakeTVServer(), identity: identity)
        house.start()
        await until("dialed") { connector.sockets.count == 1 }
        let socket = connector.sockets[0]
        return (house, socket)
    }

    func testTheConfigsBlockAndItsOwnMessageBothArrive() async {
        let (house, socket) = await connected()
        socket.say(["type": "config", "tv": ["id": "den-tv"], "kid_time": block(viewer: "")])
        await until("block") { house.kidTime != nil }
        XCTAssertEqual(house.kidTime?.people.count, 2)
        socket.say(["type": "kid_time"].merging(block(viewer: "robin")) { $1 })
        await until("viewer") { house.kidTime?.viewer == "robin" }
        // A config without it: the TV stopped asking, and the screen goes.
        house.show(.kidTime)
        socket.say(["type": "config", "tv": ["id": "den-tv"]])
        await until("gone") { house.kidTime == nil }
        XCTAssertFalse(house.path.contains(.kidTime))
        house.stop()
    }

    func testPickingSendsTheOpAndTheAnswerComesBack() async {
        let (house, socket) = await connected()
        socket.say(["type": "config", "tv": ["id": "den-tv"], "kid_time": block()])
        await until("up") { house.hubConnected && house.kidTime != nil }
        XCTAssertTrue(house.kidPick("robin"))
        XCTAssertTrue(house.kidPin(.more("robin", 15), pin: "1234"))
        await until("sent") { socket.sent(type: "kid_time").count == 2 }
        let sent = socket.sent(type: "kid_time")
        XCTAssertEqual(sent[0]["op"].str, "viewer")
        XCTAssertEqual(sent[0]["person"].str, "robin")
        XCTAssertEqual(sent[1]["op"].str, "more")
        XCTAssertEqual(sent[1]["pin"].str, "1234")
        XCTAssertTrue(socket.sent(type: "kid_time").allSatisfy { $0["op"].str != "used" },
                      "an Apple TV counts nothing")
        socket.say(["type": "kid_time_result", "op": "more", "ok": false, "code": "pin_wrong"])
        await until("answer") { house.kidAnswer != nil }
        XCTAssertEqual(house.kidAnswer?.op, "more")
        XCTAssertEqual(house.kidAnswer?.code, "pin_wrong")
        socket.say(["type": "kid_time_result", "op": "viewer", "ok": true])
        await until("ok") { house.kidAnswer?.code == "" }
        house.stop()
    }

    func testOfflineAPickIsNotSent() {
        let house = TVHouse(pairing: pairing, connector: FakeHubConnector(), transport: FakeTVServer(),
                            identity: identity)
        house.apply(kidTime: J(block()))
        XCTAssertFalse(house.kidPick("robin"))
    }

    func testTheHeadsUpThenTimesUpWhileOpen() {
        let house = TVHouse(pairing: pairing, connector: FakeHubConnector(), transport: FakeTVServer(),
                            identity: identity)
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let nowMs = now.timeIntervalSince1970 * 1000
        // Bedtime in 6 minutes, by the server's clock, which is 2 minutes ahead of this box's.
        let skew = 120_000.0
        let ends = nowMs + skew + 360_000
        house.apply(kidTime: J(block(viewer: "robin", atMs: nowMs + skew, people: [robin(["ends_ms": ends])])),
                    localNow: now)
        XCTAssertEqual(house.kidSkewMs, skew, accuracy: 1)
        XCTAssertEqual(house.kidLeft(house.kidTime!.people[0], localNow: now), 360)
        XCTAssertNil(house.banner, "6 minutes left: no heads-up yet")
        house.kidTick(localNow: now.addingTimeInterval(70))
        XCTAssertEqual(house.banner?.title, "Robin, TV time is almost up")
        XCTAssertEqual(house.banner?.message, "5 minutes left")
        house.banner = nil
        house.kidTick(localNow: now.addingTimeInterval(80))
        XCTAssertNil(house.banner, "once a viewer's day")
        house.show(.cameras)
        house.kidTick(localNow: now.addingTimeInterval(361))
        XCTAssertEqual(house.path, [.kidTime], "bedtime while open: home, with the reason")
        house.path = []
        house.kidTick(localNow: now.addingTimeInterval(400))
        XCTAssertEqual(house.path, [], "said once")
    }

    func testTimeAlreadyUpWhenOpenedDoesNotInterrupt() {
        let house = TVHouse(pairing: pairing, connector: FakeHubConnector(), transport: FakeTVServer(),
                            identity: identity)
        house.show(.music)
        house.apply(kidTime: J(block(viewer: "robin", people: [robin(["left_s": 0])])))
        house.kidTick()
        XCTAssertEqual(house.path, [.music])
        XCTAssertEqual(KidTimeLogic.card(house.kidTime, nowMs: house.kidServerNow()), .timeUp(bedtime: false))
    }

    func testAGrownUpOrAFreeKidIsNeverStopped() {
        let house = TVHouse(pairing: pairing, connector: FakeHubConnector(), transport: FakeTVServer(),
                            identity: identity)
        house.apply(kidTime: J(block(viewer: "adult", people: [robin(["left_s": 10])])))
        house.kidTick(localNow: Date().addingTimeInterval(60))
        XCTAssertNil(house.banner)
        XCTAssertEqual(house.path, [])
    }

    func testANewDayAsksWhosWatchingAgain() async {
        let (house, socket) = await connected()
        socket.say(["type": "config", "tv": ["id": "den-tv"], "kid_time": block(viewer: "robin")])
        await until("up") { house.hubConnected && house.kidTime != nil }
        // 23:59 on this box's own clock, whatever its zone.
        let evening = Calendar.current.date(bySettingHour: 23, minute: 59, second: 0, of: Date())!
        house.kidTick(localNow: evening)
        try? await Task.sleep(nanoseconds: 100_000_000)
        let before = socket.sent(type: "kid_time").count
        house.kidTick(localNow: evening.addingTimeInterval(30))
        house.kidTick(localNow: evening.addingTimeInterval(120))
        await until("asked") { socket.sent(type: "kid_time").count == before + 1 }
        XCTAssertEqual(socket.sent(type: "kid_time").last?["op"].str, "ask")
        house.kidTick(localNow: evening.addingTimeInterval(180))
        try? await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertEqual(socket.sent(type: "kid_time").count, before + 1, "once a day")
        house.stop()
    }

    func testTheHomeTileSaysWhosWatching() {
        let house = TVHouse(pairing: pairing, connector: FakeHubConnector(), transport: FakeTVServer(),
                            identity: identity)
        house.apply(kidTime: J(block(viewer: "")))
        XCTAssertEqual(KidTimeTile.words(house, now: Date()).title, "Who's watching?")
        house.apply(kidTime: J(block(viewer: "adult")))
        XCTAssertEqual(KidTimeTile.words(house, now: Date()).title, "Grown-up watching")
        house.apply(kidTime: J(block(viewer: "robin")))
        let words = KidTimeTile.words(house, now: Date())
        XCTAssertEqual(words.title, "Robin")
        XCTAssertEqual(words.detail, "35 min left")
        XCTAssertEqual(TVScreen.named("kid_time"), .kidTime)
    }
}
