import Foundation

/*
 * TV time for kids on Apple TV (#344, #364): the server's `kid_time` block
 * (backend tv/kid_time.py `block_for`) and what it means here, with the
 * Android TV app's field names and rules (tv-app KidTimeLogic.kt).
 *
 * What differs is what tvOS lets an app do. The Android TV app is the TV's
 * home screen: it sees the app in front, counts a kid's seconds in it, and at
 * the end takes the TV home with their apps locked. An Apple TV app sees no
 * other app, starts none, and is stopped soon after it leaves the screen. So
 * this app counts nothing and locks nothing (it never sends `used`): it asks
 * who's watching, shows each kid's time left, chores and bedtime as the server
 * keeps them, says when time is nearly up or up while it is open, and takes a
 * grown-up's PIN for more time, for "let them watch" and for console minutes.
 * No UI in here (unit-tested).
 */

/// Where in a kid's photo their face is (People's crop): 0...1 across and down, and how close.
struct FaceCrop: Equatable {
    var x = 0.5
    var y = 0.38
    var zoom = 1.0

    init(x: Double = 0.5, y: Double = 0.38, zoom: Double = 1) {
        self.x = x
        self.y = y
        self.zoom = zoom
    }

    init(_ j: J) {
        x = j["focal_x"].number ?? 0.5
        y = j["focal_y"].number ?? 0.38
        zoom = j["zoom"].number ?? 1
    }
}

/// One kid's TV day as the server last said it.
struct KidDay: Equatable, Identifiable {
    var id = ""
    var name = ""
    var colour = ""
    /// Their face on the picker: the server's address for their People photo, "" for none.
    var photo = ""
    var crop = FaceCrop()
    /// Picking them takes their PIN, or a grown-up's, so a sibling can't pick them.
    var pin = false
    /// False: no daily limit (the parents left them free).
    var limited = false
    var open = true
    var gateOpen = true
    var choresLeft = 0
    var allowed = 0
    var usedS = 0
    var leftS = 0
    /// Bedtime (#367): when today's TV time ends whatever is left, ms since 1970 (0: none).
    var endsMs: Double = 0
    var bedtimeUp = false
    /// Whether they have console time (#341): a grown-up can add to it here (#367).
    var hasConsole = false

    init(id: String = "", name: String = "", limited: Bool = false, leftS: Int = 0) {
        self.id = id
        self.name = name
        self.limited = limited
        self.leftS = leftS
    }

    init(_ j: J) {
        id = j["id"].str
        name = j["name"].str
        colour = j["colour"].str
        photo = j["photo"].str
        crop = FaceCrop(j["crop"])
        pin = j["pin"].bool ?? false
        limited = j["limited"].bool ?? false
        open = j["open"].bool ?? true
        gateOpen = j["gate_open"].bool ?? true
        choresLeft = j["chores_left"].int ?? 0
        allowed = j["allowed"].int ?? 0
        usedS = j["used_s"].int ?? 0
        leftS = j["left_s"].int ?? 0
        endsMs = j["ends_ms"].number ?? 0
        bedtimeUp = j["bedtime_up"].bool ?? false
        hasConsole = j["console"].exists
    }
}

/// The TV's `kid_time`: `viewer` is a kid's id, "adult", or "" for nobody picked yet.
struct KidTimeInfo: Equatable {
    var viewer = ""
    var people: [KidDay] = []
    var warnMinutes = 5
    /// Whether a grown-up's PIN can be taken at all (else Grown-up can't be picked).
    var pin = false
    /// The server's local day ("2026-12-29").
    var day = ""
    /// When the server worked this out, on its clock (ms since 1970).
    var atMs: Double = 0

    init(viewer: String = "", people: [KidDay] = [], warnMinutes: Int = 5, pin: Bool = false,
         day: String = "", atMs: Double = 0) {
        self.viewer = viewer
        self.people = people
        self.warnMinutes = warnMinutes
        self.pin = pin
        self.day = day
        self.atMs = atMs
    }

    /// The block, or nil when absent or off (a TV that doesn't ask).
    init?(_ j: J) {
        guard j["on"].bool == true else { return nil }
        viewer = j["viewer"].str
        people = j["people"].array.map(KidDay.init).filter { !$0.id.isEmpty }
        warnMinutes = j["warn_minutes"].int ?? 5
        pin = j["pin"].bool ?? false
        day = j["day"].str
        atMs = j["at_ms"].number ?? 0
    }
}

/// What a kid's face says beside their name.
enum KidState: Equatable {
    case free, chores, bedtime, done, left
}

/// What the kid-time screen shows: who's watching, or why it came up.
enum KidCard: Equatable {
    case who
    case timeUp(bedtime: Bool)
    case chores
}

/// What a grown-up's or a kid's PIN on the pad is for.
enum KidPinFor: Equatable {
    /// Grown-up watching.
    case adult
    /// Picking a kid who has their own PIN: theirs, or a grown-up's (#364).
    case kid(String)
    /// Minutes more of a kid's TV time.
    case more(String, Int)
    /// "Let them watch" before the chores are done.
    case gate(String)
    /// Minutes more of a kid's console time (#367).
    case console(String)
}

/// The server's answer to the screen's last request (`kid_time_result`): its op, and "" when it worked.
struct KidAnswer: Equatable {
    var op: String
    var code: String
    var id = UUID()
}

/// Why the last request did not go through, for the screen to say.
enum KidProblem: Equatable {
    case offline, pinWrong, pinWrongKid, pinWait, failed
}

enum KidTimeLogic {
    static let adult = "adult"
    /// A grown-up's choices for more time, in minutes; console time gets the first.
    static let moreMinutes = [15, 30, 60]

    static func kid(_ info: KidTimeInfo?, _ id: String) -> KidDay? {
        info?.people.first { $0.id == id }
    }

    /// The viewer, when it is a kid.
    static func viewer(_ info: KidTimeInfo?) -> KidDay? {
        guard let info else { return nil }
        return kid(info, info.viewer)
    }

    /// How far the server's clock is ahead of this TV's (#367), from a block
    /// straight from the server received at `localMs`: so a TV whose clock is
    /// wrong still says bedtime at the server's time. 0 for a block with no stamp.
    static func skew(_ info: KidTimeInfo?, localMs: Double) -> Double {
        guard let info, info.atMs > 0, localMs > 0 else { return 0 }
        return info.atMs - localMs
    }

    /// Seconds `kid` has left at `nowMs` (the server's time): the server's,
    /// never past their bedtime, never below zero. Nothing is taken off here:
    /// this app counts nothing, so the server's figure is the whole story.
    static func leftSeconds(_ kid: KidDay, nowMs: Double) -> Int {
        let left = max(0, kid.leftS)
        guard kid.endsMs > 0, nowMs > 0 else { return left }
        return min(left, max(0, Int((kid.endsMs - nowMs) / 1000)))
    }

    /// Whether `kid`'s bedtime has come at `nowMs`: the server said so, or its time has passed.
    static func bedtime(_ kid: KidDay, nowMs: Double) -> Bool {
        kid.bedtimeUp || (kid.endsMs > 0 && nowMs > 0 && nowMs >= kid.endsMs)
    }

    static func state(_ kid: KidDay, nowMs: Double) -> KidState {
        if !kid.limited { return .free }
        if !kid.gateOpen { return .chores }
        if bedtime(kid, nowMs: nowMs) { return .bedtime }
        if !kid.open || kid.leftS <= 0 { return .done }
        return .left
    }

    /// What the screen shows for whoever is watching: why it is up, or the picker.
    static func card(_ info: KidTimeInfo?, nowMs: Double) -> KidCard {
        guard let kid = viewer(info), kid.limited else { return .who }
        if !kid.gateOpen { return .chores }
        if bedtime(kid, nowMs: nowMs) { return .timeUp(bedtime: true) }
        if !kid.open || leftSeconds(kid, nowMs: nowMs) <= 0 { return .timeUp(bedtime: false) }
        return .who
    }

    /// The heads-up: once a viewer's day, when `leftS` first falls to the warning or under.
    static func shouldWarn(leftS: Int, warnMinutes: Int, warned: String, key: String) -> Bool {
        leftS > 0 && leftS <= warnMinutes * 60 && warned != key
    }

    /// Time's up while the app is open: it had time at the last look and has none now,
    /// once a viewer's day. A kid whose time was already up when the app opened is
    /// not shown it again: the home screen's tile says "Done for today".
    static func timeRanOut(before: Int?, now: Int, shown: String, key: String) -> Bool {
        guard let before else { return false }
        return before > 0 && now <= 0 && shown != key
    }

    /// The key a heads-up and time's up are said once for.
    static func key(_ info: KidTimeInfo) -> String { info.viewer + ":" + info.day }

    /// Minutes left as said: rounded up, so the last seconds still say "1 min".
    static func minutes(_ leftS: Int) -> Int { (max(0, leftS) + 59) / 60 }

    /// The PIN pad's digits after `key` ("0"-"9", "del"): up to 12 digits, as the server takes.
    static func pinAfter(_ pin: String, _ key: String) -> String {
        if key == "del" { return String(pin.dropLast()) }
        if key.count == 1, key.first?.isNumber == true, key.first?.isASCII == true, pin.count < 12 {
            return pin + key
        }
        return pin
    }

    static func pinReady(_ pin: String) -> Bool { (4...12).contains(pin.count) }

    /// A new day on this TV's clock: ask "Who's watching?" again.
    static func newDay(last: String, today: String) -> Bool { !last.isEmpty && last != today }

    /// This TV's local date as the server writes days ("2026-12-29").
    static func localDay(_ date: Date, calendar: Calendar = .current) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// Where the photo's face is, as an anchor (0...1), and how close, clamped as the Android TV app does.
    static func face(_ crop: FaceCrop) -> (x: Double, y: Double, zoom: Double) {
        (min(1, max(0, crop.x)), min(1, max(0, crop.y)), min(4, max(1, crop.zoom)))
    }

    /// A kid's color ("#3b82f6" or "#38f") as red, green and blue in 0...1; nil: not a color.
    static func rgb(_ hex: String) -> (r: Double, g: Double, b: Double)? {
        guard hex.hasPrefix("#") else { return nil }
        var digits = String(hex.dropFirst())
        if digits.count == 3 { digits = digits.map { "\($0)\($0)" }.joined() }
        guard digits.count == 6, digits.allSatisfy(\.isHexDigit), let value = UInt32(digits, radix: 16) else { return nil }
        return (Double((value >> 16) & 0xFF) / 255, Double((value >> 8) & 0xFF) / 255, Double(value & 0xFF) / 255)
    }

    /// A kid's photo address on this TV's server; nil: draw their color.
    static func photoURL(hub: String, photo: String) -> URL? {
        let path = photo.trimmingCharacters(in: .whitespaces)
        guard !path.isEmpty, !hub.isEmpty else { return nil }
        var base = hub
        while base.hasSuffix("/") { base.removeLast() }
        return URL(string: base + (path.hasPrefix("/") ? path : "/" + path))
    }

    // MARK: what the screen asks the server (tv/kid_time.py's socket ops)

    static func message(_ op: String, _ extra: [String: Any] = [:]) -> [String: Any] {
        var message = extra
        message["type"] = "kid_time"
        message["op"] = op
        return message
    }

    static func pick(_ person: String, pin: String = "") -> [String: Any] {
        message("viewer", pin.isEmpty ? ["person": person] : ["person": person, "pin": pin])
    }

    /// A grown-up's minutes more: TV time, or with `kind` "console" console time (#367).
    static func more(_ person: String, minutes: Int, pin: String, kind: String = "") -> [String: Any] {
        var extra: [String: Any] = ["person": person, "minutes": minutes, "pin": pin]
        if !kind.isEmpty { extra["kind"] = kind }
        return message("more", extra)
    }

    static func gate(_ person: String, pin: String) -> [String: Any] {
        message("gate", ["person": person, "pin": pin])
    }

    static var ask: [String: Any] { message("ask") }

    /// The message a PIN on the pad sends.
    static func send(_ target: KidPinFor, pin: String) -> [String: Any] {
        switch target {
        case .adult: return self.pick(adult, pin: pin)
        case .kid(let id): return self.pick(id, pin: pin)
        case .more(let id, let minutes): return self.more(id, minutes: minutes, pin: pin)
        case .gate(let id): return gate(id, pin: pin)
        case .console(let id): return self.more(id, minutes: moreMinutes[0], pin: pin, kind: "console")
        }
    }

    /// The server's refusal code as what the screen says; nil: it worked.
    static func problem(code: String, picking: Bool) -> KidProblem? {
        switch code {
        case "": return nil
        case "pin_wrong": return picking ? .pinWrongKid : .pinWrong
        case "rate_limited": return .pinWait
        default: return .failed
        }
    }

    /// The ops whose success closes the screen: the pick or the PIN was taken.
    static func closes(op: String) -> Bool { ["viewer", "more", "gate"].contains(op) }
}
