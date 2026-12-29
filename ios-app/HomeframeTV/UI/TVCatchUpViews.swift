import SwiftUI

// MARK: - The guests' Wi-Fi (#370)

/// The guests' Wi-Fi (GuestWifi.swift): the code a phone's camera joins with,
/// the network's name, and the password in words where the server sent it.
/// Opened by the home screen's Wi-Fi tile; Menu goes back.
struct TVWifiView: View {
    @ObservedObject var house: TVHouse
    @State private var card: WifiCard?
    @State private var read = false

    var body: some View {
        ZStack {
            TVGround()
            VStack(alignment: .leading, spacing: 30) {
                TVScreenTitle(title: TVL10n.wifiTitle)
                if !read {
                    Text(TVL10n.wifiLoading).font(TVStyle.body).foregroundStyle(TVStyle.sub)
                } else if let card {
                    HStack(alignment: .center, spacing: 70) {
                        TVQRCode(text: card.qr)
                            .frame(width: 560, height: 560)
                            .accessibilityLabel(TVL10n.wifiCode)
                            .accessibilityIdentifier("wifi-code")
                        VStack(alignment: .leading, spacing: 10) {
                            Text(TVL10n.wifiNetwork).font(TVStyle.caption).foregroundStyle(TVStyle.sub)
                            Text(card.ssid).font(TVStyle.font(54, .semibold)).foregroundStyle(.white)
                                .lineLimit(2).accessibilityIdentifier("wifi-ssid")
                            if !card.password.isEmpty {
                                Text(TVL10n.wifiPassword).font(TVStyle.caption).foregroundStyle(TVStyle.sub)
                                    .padding(.top, 22)
                                // Up to 63 characters: it wraps rather than hides its end.
                                Text(card.password).font(TVStyle.font(44, .medium).monospaced())
                                    .foregroundStyle(.white).lineLimit(3)
                                    .accessibilityIdentifier("wifi-password")
                            }
                            VStack(alignment: .leading, spacing: 8) {
                                Text(TVL10n.wifiScan)
                                if card.asks { Text(TVL10n.wifiAsk) }
                                if card.hidden { Text(TVL10n.wifiHidden) }
                            }
                            .font(TVStyle.body).foregroundStyle(TVStyle.sub)
                            .padding(.top, 30)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else {
                    Text(TVL10n.wifiNone).font(TVStyle.body).foregroundStyle(TVStyle.sub)
                        .accessibilityIdentifier("wifi-none")
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, TVStyle.marginX + 20)
            .padding(.vertical, TVStyle.marginY)
            // Nothing on it is pressed: the screen itself takes the focus, so Menu goes back.
            .focusable()
        }
        .toolbar(.hidden, for: .navigationBar)
        .task {
            card = await house.wifiCard()
            read = true
        }
    }
}

/// The code, black on white whatever the theme (a scanner wants the contrast), with its quiet zone.
struct TVQRCode: View {
    let text: String

    var body: some View {
        let modules = QRModules.make(text)
        Canvas { context, size in
            guard let modules else { return }
            let box = CGFloat(modules.size + QRModules.quiet * 2)
            let cell = min(size.width, size.height) / box
            for y in 0..<modules.size {
                for x in 0..<modules.size where modules.isDark(x, y) {
                    // A hair over a cell, so no seam shows between neighbors.
                    let rect = CGRect(x: CGFloat(x + QRModules.quiet) * cell, y: CGFloat(y + QRModules.quiet) * cell,
                                      width: cell + 0.5, height: cell + 0.5)
                    context.fill(Path(rect), with: .color(.black))
                }
            }
        }
        .background(Color.white)
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

// MARK: - The Watch screen: Twitch's Live now (#343), Jellyfin's and Emby's rows (#354)

/// What is on: the followed Twitch channels live now, then each Jellyfin and
/// Emby list (New, Continue watching, Next up, Favorites). Select opens the
/// app (MediaRows.swift says how far an Apple TV can take it).
struct TVWatchView: View {
    @ObservedObject var house: TVHouse
    @Environment(\.openURL) private var openURL

    var body: some View {
        ZStack {
            TVGround()
            ScrollView(.vertical, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 44) {
                    TVScreenTitle(title: TVL10n.watchTitle)
                    if house.twitchShown && !house.twitchLive.isEmpty {
                        row(TVL10n.twitchRow, hint: TVL10n.twitchHint) {
                            ForEach(house.twitchLive) { channel in
                                TVTwitchCard(channel: channel, house: house) { open(MediaRows.link(channel)) }
                                    .accessibilityIdentifier("twitch-" + channel.id)
                            }
                        }
                    }
                    let rows = house.libraryShown ? MediaRows.rows(house.mediaServers) : []
                    ForEach(rows) { row in
                        self.row(TVL10n.libraryRow(row.server.name, listName(row.list)),
                                 hint: TVL10n.libraryHint(MediaRows.appName(row.server.kind))) {
                            ForEach(row.cards) { card in
                                TVPosterCard(card: card, house: house) { open(MediaRows.link(card)) }
                                    .accessibilityIdentifier("media-" + card.id)
                            }
                        }
                    }
                    if house.watchLoaded && rows.isEmpty && (house.twitchLive.isEmpty || !house.twitchShown) {
                        Text(TVL10n.watchNothing).font(TVStyle.body).foregroundStyle(TVStyle.sub)
                            .accessibilityIdentifier("watch-nothing")
                    }
                }
                .padding(.horizontal, TVStyle.marginX + 20)
                .padding(.vertical, TVStyle.marginY)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .task {
            // Home Assistant reads Twitch every five minutes; the server, Jellyfin every ten.
            while !Task.isCancelled {
                await house.refreshWatch()
                try? await Task.sleep(nanoseconds: 120 * 1_000_000_000)
            }
        }
    }

    private func row<Cards: View>(_ title: String, hint: String, @ViewBuilder cards: () -> Cards) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 20) {
                Text(title).font(TVStyle.title).foregroundStyle(.white).accessibilityAddTraits(.isHeader)
                TVHint(words: hint)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 36) { cards() }
                    .padding(.horizontal, 20).padding(.vertical, 26)
            }
            .padding(.horizontal, -20).padding(.vertical, -26)
            .scrollClipDisabled()
            .focusSection()
        }
    }

    private func listName(_ list: MediaServer.List) -> String {
        switch list {
        case .new: return TVL10n.libraryNew
        case .continueWatching: return TVL10n.libraryContinue
        case .nextUp: return TVL10n.libraryNextUp
        case .favorites: return TVL10n.libraryFavorites
        }
    }

    /// Each link in turn until one opens; none: the app isn't on this Apple TV.
    private func open(_ link: OpenLink, from index: Int = 0) {
        guard index < link.urls.count else {
            house.say(TVL10n.didNotWork, TVL10n.libraryInstall(link.app))
            return
        }
        openURL(link.urls[index]) { accepted in
            if !accepted { open(link, from: index + 1) }
        }
    }
}

/// A poster, its title and its episode or year, with how far in.
struct TVPosterCard: View {
    let card: MediaCard
    @ObservedObject var house: TVHouse
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                ZStack(alignment: .bottomLeading) {
                    TVRemoteImage(url: house.mediaURL(card.poster), server: house.server) {
                        ZStack {
                            Color.white.opacity(0.1)
                            Image(systemName: card.kind == "movie" ? "film" : "tv").font(.system(size: 54))
                        }
                    }
                    .frame(width: 220, height: 330)
                    .clipped()
                    if let progress = card.progress {
                        GeometryReader { size in
                            Rectangle().fill(Theme.accent).frame(width: size.size.width * progress, height: 8)
                                .frame(maxHeight: .infinity, alignment: .bottom)
                        }
                    }
                }
                .frame(width: 220, height: 330)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                Text(card.title).font(TVStyle.font(26, .semibold)).lineLimit(1)
                Text(card.subline.isEmpty ? " " : card.subline).font(TVStyle.font(23)).opacity(0.7).lineLimit(1)
            }
            .frame(width: 220)
            .padding(12)
        }
        .buttonStyle(TVButtonStyle(radius: 20, grow: 1.05))
        .accessibilityLabel(card.subline.isEmpty ? card.title : "\(card.title), \(card.subline)")
    }
}

/// A live channel: its picture with LIVE on it, its name, the game and how many watch.
struct TVTwitchCard: View {
    let channel: TwitchChannel
    @ObservedObject var house: TVHouse
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                ZStack(alignment: .topLeading) {
                    TVRemoteImage(url: house.mediaURL(channel.thumbnail), server: house.server) {
                        ZStack {
                            Color(red: 0.39, green: 0.25, blue: 0.65).opacity(0.5)
                            Image(systemName: "dot.radiowaves.left.and.right").font(.system(size: 54))
                        }
                    }
                    .frame(width: 400, height: 225)
                    .clipped()
                    Text(TVL10n.twitchLiveMark).font(TVStyle.font(22, .bold)).foregroundStyle(.white)
                        .padding(.horizontal, 10).padding(.vertical, 4)
                        .background(Color.red, in: RoundedRectangle(cornerRadius: 6))
                        .padding(12)
                }
                .frame(width: 400, height: 225)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                Text(channel.name).font(TVStyle.font(27, .semibold)).lineLimit(1)
                Text(subline.isEmpty ? " " : subline).font(TVStyle.font(23)).opacity(0.7).lineLimit(1)
            }
            .frame(width: 400)
            .padding(12)
        }
        .buttonStyle(TVButtonStyle(radius: 20, grow: 1.05))
        .accessibilityLabel(subline.isEmpty ? channel.name : "\(channel.name), \(subline)")
    }

    /// "Cozy Farm · 85 watching": either left out when there is none.
    private var subline: String {
        [channel.game.isEmpty ? nil : channel.game, channel.viewers.map(TVL10n.twitchWatching)]
            .compactMap { $0 }.joined(separator: " · ")
    }
}

// MARK: - The room board's named pages (#353)

/// The page names as a row of tabs over the home screen's controls, the one
/// shown lit, and the picked page's tiles beside them (BoardPages.swift). The
/// first page is the calm one: a later page goes back to it a minute after it
/// was picked once the focus has left the row, and when the home screen is
/// left; Menu on a later page shows the first again, the focus on its name.
struct TVPagesRow: View {
    @ObservedObject var house: TVHouse
    @State private var at = 0
    @State private var picked = Date()
    @FocusState private var focus: String?

    private var inRow: Bool { focus != nil }

    var body: some View {
        let pages = house.config.pages
        let on = min(max(at, 0), max(pages.count - 1, 0))
        let page = BoardPages.page(pages, at: on)
        let ids = BoardPages.ids(page)
        let labels = BoardPages.labels(page)
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 20) {
                ForEach(Array(pages.enumerated()), id: \.offset) { index, one in
                    TVPillButton(title: one.name, active: index == on) {
                        at = index
                        picked = Date()
                    }
                    .focused($focus, equals: "page-\(index)")
                    .accessibilityIdentifier("page-\(index)")
                    .accessibilityAddTraits(index == on ? .isSelected : [])
                }
                Rectangle().fill(TVStyle.glassStroke).frame(width: 2, height: 90).padding(.horizontal, 6)
                if ids.isEmpty {
                    Text(TVL10n.pagesEmpty).font(TVStyle.font(26)).foregroundStyle(TVStyle.sub)
                }
                ForEach(ids, id: \.self) { id in
                    let state = house.states[id]
                    let lit = ["on", "open", "unlocked", "playing"].contains(state?.state ?? "")
                    TVTile(symbol: HomeLogic.controlSymbol(id, on: lit),
                           title: labels[id] ?? house.config.entities.label(id, house.states),
                           detail: HomeLogic.controlState(state), active: lit, width: 240) {
                        house.press(id)
                    }
                    .disabled(!house.bundle.access.maySwitch(id))
                    .focused($focus, equals: "tile-" + id)
                    .accessibilityIdentifier("page-tile-" + id)
                }
            }
            .padding(.horizontal, 20).padding(.vertical, 18)
            .id(on)
        }
        .padding(.horizontal, -20).padding(.vertical, -18)
        .scrollClipDisabled()
        .focusSection()
        // Coming in from another row lands on the lit page's name, not on whichever tile is nearest.
        .defaultFocus($focus, "page-\(on)")
        .onChange(of: focus) { old, new in
            if old == nil, let new, new.hasPrefix("tile-") { focus = "page-\(on)" }
        }
        .onExitCommand(perform: BoardPages.backTo(on, inRow: inRow) == nil ? nil : {
            at = 0
            focus = "page-0"
        })
        .task(id: "\(on)|\(inRow)|\(picked.timeIntervalSince1970)") {
            guard BoardPages.returns(on, inRow: inRow) else { return }
            try? await Task.sleep(nanoseconds: UInt64(BoardPages.returnSeconds * 1_000_000_000))
            if !Task.isCancelled { at = 0 }
        }
        .onChange(of: house.path.isEmpty) { _, home in if !home { at = 0 } }
    }
}
