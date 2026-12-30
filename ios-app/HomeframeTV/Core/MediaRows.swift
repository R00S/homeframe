import Foundation

/*
 * The Watch screen's rows: Jellyfin's and Emby's lists (#354, the Android TV
 * app's LibraryRows.kt) and Twitch's Live now (#343, Twitch.kt), read from the
 * server's /api/tv/library and /api/tv/twitch. Their pictures are the server's
 * own /media/... addresses, asked for with this TV's key: the TV never holds a
 * media server's or Home Assistant's key. No UI in here (unit-tested).
 *
 * Opening a title or a channel is where tvOS differs. An Apple TV app can
 * start another only through a link the other app registered, and none of
 * these apps documents one for Apple TV:
 * - Jellyfin's tvOS app (Swiftfin) registers `jellyfin://` and, in its source,
 *   opens an item from `jellyfin://<server id>/<user id>/item/<id>`. The
 *   server's cards carry neither id, so this app opens Swiftfin on its home.
 * - Emby for TV opens on `emby://`; its forum says items don't open from a
 *   link on Apple TV yet. Its home, then.
 * - Twitch documents `twitch://stream/<login>` for its phone apps only. Tried
 *   on Apple TV; when nothing takes it, the TV says to open Twitch.
 * Without the app, the link opens nothing and the TV says to install it.
 */

/// One poster: a movie, a show or an episode, in the Plex rows' shape.
struct MediaCard: Equatable, Identifiable {
    var key: String
    var server: String
    var kind: String
    var title: String
    var poster: String
    var year: Int?
    /// "S2E5", for an episode.
    var episode: String
    var episodeTitle: String
    /// 0...1 watched, for Continue watching; nil: none.
    var progress: Double?
    var id: String { server + "/" + key }

    init(_ j: J) {
        key = j["rating_key"].str
        server = j["server"].str
        kind = j["type"].str
        title = j["title"].str
        poster = j["poster"].str
        year = j["year"].int
        episode = j["episode"].str
        episodeTitle = j["episode_title"].str
        progress = j["progress"].number.flatMap { $0 > 0 ? min(1, $0) : nil }
    }

    /// What is said under the poster: the episode, else the year.
    var subline: String {
        if !episode.isEmpty { return episodeTitle.isEmpty ? episode : "\(episode) · \(episodeTitle)" }
        return year.map(String.init) ?? ""
    }
}

/// One media server's lists, as the server sends them.
struct MediaServer: Equatable {
    enum List: String, CaseIterable {
        case new, continueWatching = "continue", nextUp = "next_up", favorites
    }

    var kind: String
    var name: String
    var lists: [List: [MediaCard]] = [:]
}

/// One row of the Watch screen.
struct MediaRow: Equatable, Identifiable {
    var server: MediaServer
    var list: MediaServer.List
    var cards: [MediaCard]
    var id: String { server.kind + "/" + list.rawValue }
}

/// One followed channel live now.
struct TwitchChannel: Equatable, Identifiable {
    var id: String
    var name: String
    /// "" when the server could not tell it.
    var login: String
    var game: String
    var title: String
    var viewers: Int?
    var thumbnail: String
    var avatar: String
}

/// How a title or a channel is opened: the links to try, in order.
struct OpenLink: Equatable {
    /// The app's name, as the TV says it ("Install the Jellyfin app…").
    var app: String
    var urls: [URL]
}

enum MediaRows {
    static let jellyfin = "jellyfin"
    static let emby = "emby"

    /// The server's /api/tv/library answer: Jellyfin and Emby, each with its lists.
    static func servers(_ body: J) -> [MediaServer] {
        body["servers"].array.compactMap { s in
            let kind = s["kind"].str
            guard kind == jellyfin || kind == emby else { return nil }
            var server = MediaServer(kind: kind, name: s["name"].str.isEmpty ? appName(kind) : s["name"].str)
            for list in MediaServer.List.allCases {
                server.lists[list] = s["rows"][list.rawValue].array.map(MediaCard.init).filter { !$0.key.isEmpty }
            }
            return server
        }
    }

    /// The rows to draw, a server's lists in the Android TV app's order; an empty list left out.
    static func rows(_ servers: [MediaServer]) -> [MediaRow] {
        servers.flatMap { server in
            MediaServer.List.allCases.compactMap { list in
                let cards = server.lists[list] ?? []
                return cards.isEmpty ? nil : MediaRow(server: server, list: list, cards: cards)
            }
        }
    }

    /// The server's /api/tv/twitch answer, in its order.
    static func live(_ body: J) -> [TwitchChannel] {
        body["live"].array.compactMap { c in
            let id = c["id"].str, name = c["name"].str
            guard !id.trimmingCharacters(in: .whitespaces).isEmpty,
                  !name.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
            let login = c["login"].str
            return TwitchChannel(
                id: id, name: name, login: isLogin(login) ? login : "", game: c["game"].str,
                title: c["title"].str, viewers: c["viewers"].int.flatMap { $0 >= 0 ? $0 : nil },
                thumbnail: onServer(c["thumbnail"].str) ? c["thumbnail"].str : "",
                avatar: onServer(c["avatar"].str) ? c["avatar"].str : "")
        }
    }

    /// A Twitch login as Twitch writes them; anything else is not put in a link.
    static func isLogin(_ login: String) -> Bool {
        (1...25).contains(login.count)
            && login.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "_" }
    }

    /// A picture only from the server's own pictures, never another host.
    static func onServer(_ path: String) -> Bool {
        path.hasPrefix("/media/") || path.hasPrefix("/api/tv/") || path.hasPrefix("/plex/")
    }

    static func appName(_ kind: String) -> String {
        switch kind {
        case emby: return "Emby"
        case jellyfin: return "Jellyfin"
        default: return "Twitch"
        }
    }

    /// How a title opens: its server's app on Apple TV, on its home (see the top).
    static func link(_ card: MediaCard) -> OpenLink {
        switch card.server {
        case emby: return OpenLink(app: "Emby", urls: [URL(string: "emby://")!])
        default: return OpenLink(app: "Jellyfin", urls: [URL(string: "jellyfin://")!, URL(string: "swiftfin://")!])
        }
    }

    /// How a channel opens: its stream's link, then the app (see the top).
    static func link(_ channel: TwitchChannel) -> OpenLink {
        var urls: [URL] = []
        if isLogin(channel.login), let stream = URL(string: "twitch://stream/" + channel.login) { urls.append(stream) }
        urls.append(URL(string: "twitch://")!)
        return OpenLink(app: "Twitch", urls: urls)
    }
}
