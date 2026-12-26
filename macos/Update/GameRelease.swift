import CryptoKit
import Foundation

/// One file of the game: its bytes, by their SHA-256, and how many there are.
/// In JSON: `[sha256, bytes]`, or `[sha256, bytes, place]` when the website has the bytes in another place than the file's own.
struct GameFile: Decodable, Equatable, Hashable, Sendable {
    let sha256: String
    let bytes: Int
    let from: String?

    /// Far above the largest file of the game (13 MB): a limit for a damaged list.
    static let most = 200_000_000

    init(from decoder: Decoder) throws {
        var parts = try decoder.unkeyedContainer()
        sha256 = try parts.decode(String.self)
        bytes = try parts.decode(Int.self)
        from = try parts.isAtEnd ? nil : parts.decode(String.self)
        guard Self.isHash(sha256), 0...Self.most ~= bytes, from.map(Self.isPlace) ?? true else {
            throw DecodingError.dataCorruptedError(in: parts, debugDescription: "Not a file of the game")
        }
    }

    /// The bytes are the ones that the list means.
    func matches(_ data: Data) -> Bool { data.count == bytes && Self.hash(data) == sha256 }

    static func hash(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private static let hex = Set("0123456789abcdef".utf8)
    private static let plain = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-".utf8)

    static func isHex(_ text: String, _ count: Int) -> Bool {
        text.utf8.count == count && text.utf8.allSatisfy(hex.contains)
    }

    static func isHash(_ text: String) -> Bool { isHex(text, 64) }

    /// A plain place inside the website: no "..", no empty part, no character that an address would change
    /// (PLACE in scripts/mac-app/game-list.mjs).
    static func isPlace(_ text: String) -> Bool {
        text.utf8.count <= 400 && text.split(separator: "/", omittingEmptySubsequences: false).allSatisfy { part in
            !part.isEmpty && !part.hasPrefix(".") && part.utf8.allSatisfy(plain.contains)
        }
    }
}

/// What fogcity.fun says about its newest game: `mac/game/version.txt`. Its first line is the signature of all bytes after it
/// (Ed25519, base64). scripts/mac-app/game-list.mjs writes and signs it with each release of the website.
struct GameRelease: Equatable, Sendable {
    /// The commit that this game was built from.
    let revision: String
    /// When that commit was made, in seconds. A later release has a later time, so an old answer never replaces a newer game.
    let time: Int
    /// The oldest version of this app that can run this game.
    let app: String
    /// The list of the game's files, and where the website has it.
    let list: GameFile
    let place: String

    private struct Text: Decodable {
        let format: Int
        let `for`: String
        let revision: String
        let time: Int
        let app: String
        let list: GameFile
    }

    /// Nil when none of the keys signed the text, or when it is not about the game of this app.
    init?(signed data: Data, keys: [Curve25519.Signing.PublicKey]) {
        let data = Data(data)
        guard data.count < 20_000, let end = data.firstIndex(of: 10),
              let line = String(data: data[..<end], encoding: .utf8), let signature = Data(base64Encoded: line) else { return nil }
        let text = Data(data[(end + 1)...])
        guard keys.contains(where: { $0.isValidSignature(signature, for: text) }),
              let said = try? JSONDecoder().decode(Text.self, from: text),
              said.format == 1, said.for == "Fog City for Mac", Self.isRevision(said.revision), said.time > 0,
              said.app.range(of: #"^\d+(\.\d+){0,2}$"#, options: .regularExpression) != nil, let from = said.list.from else { return nil }
        revision = said.revision
        time = said.time
        app = said.app
        list = said.list
        place = from
    }

    static func isRevision(_ text: String) -> Bool { GameFile.isHex(text, 40) }

    /// The files of the game by their place, out of the bytes of its list. Nil when these are not the bytes that the signed text names.
    func files(_ data: Data) -> [String: GameFile]? {
        guard list.matches(data) else { return nil }
        return GameFileList.read(data)?.files
    }
}

/// The files of a game: `{ "files": { "index.html": [sha256, bytes], … } }`. The list inside the app also has its commit and time.
struct GameFileList: Decodable, Sendable {
    let revision: String?
    let time: Int?
    let files: [String: GameFile]

    static func read(_ data: Data) -> GameFileList? {
        guard let list = try? JSONDecoder().decode(GameFileList.self, from: data), list.files["index.html"] != nil,
              list.files.count <= 20_000, list.files.keys.allSatisfy(GameFile.isPlace),
              list.files.values.reduce(0, { $0 + $1.bytes }) <= 3_000_000_000 else { return nil }
        return list
    }
}
