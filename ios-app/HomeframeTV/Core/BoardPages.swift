import Foundation

/// One of the room board's named pages (#309, #353): its name and the tiles a
/// TV can press or read on it (backend tv/board_pages.py), as the Android TV
/// app's BoardPagesUi.kt reads them.
struct BoardPage: Equatable {
    struct Tile: Equatable {
        var entity: String
        var label: String
    }

    var name: String
    var tiles: [Tile]

    init(name: String, tiles: [Tile]) {
        self.name = name
        self.tiles = tiles
    }

    init(_ j: J) {
        name = j["name"].str
        tiles = j["tiles"].array.map { Tile(entity: $0["entity"].str, label: $0["label"].str) }
    }
}

enum BoardPages {
    /// A later page goes back to the first this long after it was picked, once
    /// the focus has left the row (TilePages.kt `RETURN_MS`).
    static let returnSeconds: TimeInterval = 60

    /// Only a board of two pages or more has pages to switch between.
    static func shown(_ pages: [BoardPage]) -> Bool { pages.count >= 2 }

    /// The page at `at`, kept in range.
    static func page(_ pages: [BoardPage], at: Int) -> BoardPage? {
        pages.isEmpty ? nil : pages[min(max(at, 0), pages.count - 1)]
    }

    /// The page's entities, each once, in its order.
    static func ids(_ page: BoardPage?) -> [String] {
        var seen = Set<String>()
        return (page?.tiles ?? []).map(\.entity).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty && seen.insert($0).inserted }
    }

    /// The board's own names for its tiles, by entity.
    static func labels(_ page: BoardPage?) -> [String: String] {
        var out: [String: String] = [:]
        for tile in page?.tiles ?? [] where !tile.label.trimmingCharacters(in: .whitespaces).isEmpty {
            out[tile.entity] = tile.label
        }
        return out
    }

    /// Every page's entities, for the subscription.
    static func allIds(_ pages: [BoardPage]) -> [String] {
        shown(pages) ? pages.flatMap { ids($0) } : []
    }

    /// Where Menu goes from the pages row: a later page goes back to the first; on the first, nil.
    static func backTo(_ at: Int, inRow: Bool) -> Int? { inRow && at > 0 ? 0 : nil }

    /// Does a later page go back to the first on its own? Not while the focus is in the row.
    static func returns(_ at: Int, inRow: Bool) -> Bool { at > 0 && !inRow }
}
