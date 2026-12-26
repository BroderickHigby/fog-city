import CryptoKit
import Foundation
import os

/// One version of the game on this Mac, ready to play. A file that the app itself carries comes from the app. The others come
/// from the store, and each of them is compared with the signed list the first time it is read.
final class GameVersion: GameFiles {
    enum Source: Sendable {
        case app(place: String)
        case store(GameFile, URL)
    }

    /// The commit that this game was built from.
    let revision: String
    let time: Int
    /// This is the game that the app carries.
    let isCarried: Bool
    private let app: GameFolder
    private let sources: [String: Source]
    private let compared = OSAllocatedUnfairLock(initialState: Set<String>())

    init(revision: String, time: Int, isCarried: Bool, app: GameFolder, sources: [String: Source]) {
        self.revision = revision
        self.time = time
        self.isCarried = isCarried
        self.app = app
        self.sources = sources
    }

    func bytes(_ place: String) -> Data? {
        switch sources[place] {
        case nil:
            return nil
        case .app(let own):
            return app.bytes(own)
        case .store(let file, let url):
            guard let data = try? Data(contentsOf: url, options: .mappedIfSafe) else { return nil }
            if compared.withLock({ $0.contains(file.sha256) }) { return data }
            guard file.matches(data) else {
                // A damaged file: without it this version is not complete at the next start, and the app gets the file again.
                try? FileManager.default.removeItem(at: url)
                return nil
            }
            compared.withLock { _ = $0.insert(file.sha256) }
            return data
        }
    }
}

/// The versions of the game on this Mac. The app carries one. Newer ones lie in the app's own folder:
///
///     files/<sha256>                 bytes that came from the website, each once
///     versions/<commit>/version.txt  what the website signed (GameRelease)
///     versions/<commit>/list.json    the files of that version
///     versions/<commit>/started      this version has shown its first picture on this Mac
///     versions/<commit>/failed       it did not start, and when (seconds): for a day the app opens the version before it
///
/// Each call reads the disk, and a version counts only when its signature is right and all its files are there. So a start
/// after a cut download or a power failure finds a whole game.
struct GameStore: Sendable {
    /// A file that a version needs and this Mac does not have: its bytes, and where the website has them.
    struct Wanted: Equatable, Sendable {
        let file: GameFile
        let place: String
    }

    private struct Stored {
        let release: GameRelease
        let files: [String: GameFile]
    }

    let carried: GameVersion
    let keys: [Curve25519.Signing.PublicKey]
    let appVersion: String
    private let folder: URL
    private let app: GameFolder
    /// The place in the app of each file that the app carries, by its SHA-256.
    private let inside: [String: String]
    private var filesFolder: URL { folder.appendingPathComponent("files", isDirectory: true) }
    private var versionsFolder: URL { folder.appendingPathComponent("versions", isDirectory: true) }

    /// Nil when the app carries no list of its game (macos/package.sh writes it).
    init?(game: URL, list: URL, folder: URL, keys: [Curve25519.Signing.PublicKey], appVersion: String) {
        guard let data = try? Data(contentsOf: list), let own = GameFileList.read(data), let revision = own.revision, let time = own.time else { return nil }
        app = GameFolder(game)
        inside = Dictionary(own.files.map { ($1.sha256, $0) }, uniquingKeysWith: { first, _ in first })
        carried = GameVersion(revision: revision, time: time, isCarried: true, app: app, sources: own.files.reduce(into: [:]) { $0[$1.key] = .app(place: $1.key) })
        self.folder = folder
        self.keys = keys
        self.appVersion = appVersion
    }

    // MARK: Which version to play

    /// The newest version that can be played: complete, newer than the one in the app, and not one that failed today.
    func newest() -> GameVersion {
        let here = sizes()
        return stored().filter { isPlayable($0, here) }.max { $0.release.time < $1.release.time }.map(version) ?? carried
    }

    /// Whether this app is new enough for a game.
    func canRun(_ release: GameRelease) -> Bool { appVersion.compare(release.app, options: .numeric) != .orderedAscending }

    /// The version has shown its first picture on this Mac, or it could not start.
    func mark(_ version: GameVersion, started: Bool) {
        guard !version.isCarried else { return }
        let now = Data(String(Int(Date().timeIntervalSince1970)).utf8)
        try? now.write(to: mark(started ? "started" : "failed", version.revision), options: .atomic)
        if started { try? FileManager.default.removeItem(at: mark("failed", version.revision)) }
    }

    func hasStarted(_ revision: String) -> Bool { FileManager.default.fileExists(atPath: mark("started", revision).path) }

    /// The version did not start in the last 24 hours.
    func hasFailed(_ revision: String) -> Bool {
        guard let text = try? String(contentsOf: mark("failed", revision), encoding: .utf8), let time = Double(text) else { return false }
        return abs(Date().timeIntervalSince1970 - time) < 24 * 3600
    }

    // MARK: A newer version comes in

    /// The files of a version that are not on this Mac, the largest first.
    func wanted(_ files: [String: GameFile]) -> [Wanted] {
        let here = sizes()
        var seen = Set<String>()
        return files.filter { !has($1, here) && seen.insert($1.sha256).inserted }
            .map { Wanted(file: $1, place: $1.from ?? $0) }
            .sorted { ($0.file.bytes, $0.place) > ($1.file.bytes, $1.place) }
    }

    /// Notes a version before its files come, so that a cut download goes on at the next start.
    func note(_ release: GameRelease, signed: Data, list: Data) throws {
        let slot = versionsFolder.appendingPathComponent(release.revision, isDirectory: true)
        try FileManager.default.createDirectory(at: slot, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: filesFolder, withIntermediateDirectories: true)
        try list.write(to: slot.appendingPathComponent("list.json"), options: .atomic)
        try signed.write(to: slot.appendingPathComponent("version.txt"), options: .atomic)
        var own = folder, values = URLResourceValues()
        values.isExcludedFromBackup = true // (the website has it all)
        try? own.setResourceValues(values)
    }

    /// Keeps the bytes of a file. (GameUpdater has compared them with the list.)
    func add(_ data: Data, as file: GameFile) throws {
        try data.write(to: filesFolder.appendingPathComponent(file.sha256), options: .atomic)
    }

    /// Room on the disk for a number of bytes, with half a gigabyte to spare.
    func hasRoom(for bytes: Int) -> Bool {
        let values = try? URL.homeDirectory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        guard let free = values?.volumeAvailableCapacityForImportantUsage else { return true }
        return free > Int64(bytes) + 500_000_000
    }

    // MARK: Order

    /// Removes what no start needs any more. Three versions stay: the one that opens now; the one before it, until this one has
    /// shown its first picture; and the newest after it (it still comes in, or it failed today). Only at the start of the app,
    /// before a new version comes in.
    func tidy(opening version: GameVersion) {
        let files = FileManager.default, here = sizes(), all = stored().sorted { $0.release.time < $1.release.time }
        let now = all.filter { $0.release.revision == version.revision }
        let before = hasStarted(version.revision) ? nil : all.last { $0.release.time < version.time && isPlayable($0, here) }
        let after = all.last { $0.release.time > version.time }
        let keep = now + [before, after].compactMap { $0 }
        let names = Set(keep.map(\.release.revision)), hashes = Set(keep.flatMap { $0.files.values.map(\.sha256) })
        for name in (try? files.contentsOfDirectory(atPath: versionsFolder.path)) ?? [] where !names.contains(name) {
            try? files.removeItem(at: versionsFolder.appendingPathComponent(name))
        }
        for name in here.keys where !hashes.contains(name) { try? files.removeItem(at: filesFolder.appendingPathComponent(name)) }
    }

    // MARK: For the automated checks (macos/Tests/update-flow.mjs)

    /// Removes every stored version.
    func empty() { try? FileManager.default.removeItem(at: folder) }

    /// Cuts the stored file of a place in the newest version to half its length, as a fault of the disk could.
    func damage(_ place: String) {
        let newest = stored().max { $0.release.time < $1.release.time }
        guard let file = newest?.files[place], let data = try? Data(contentsOf: filesFolder.appendingPathComponent(file.sha256)) else { return }
        try? data.prefix(data.count / 2).write(to: filesFolder.appendingPathComponent(file.sha256))
    }

    /// The commits of the stored versions, and the bytes of all stored files.
    var contents: (versions: [String], bytes: Int) { (stored().map(\.release.revision).sorted(), sizes().values.reduce(0, +)) }

    // MARK: The disk

    /// The versions with a right signature and the list that it names, complete or not.
    private func stored() -> [Stored] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: versionsFolder.path)) ?? []
        return names.filter { GameFile.isHex($0, 40) }.compactMap { name in
            let slot = versionsFolder.appendingPathComponent(name, isDirectory: true)
            guard let signed = try? Data(contentsOf: slot.appendingPathComponent("version.txt")),
                  let release = GameRelease(signed: signed, keys: keys), release.revision == name,
                  let list = try? Data(contentsOf: slot.appendingPathComponent("list.json")), let files = release.files(list) else { return nil }
            return Stored(release: release, files: files)
        }
    }

    /// The files in the store with their sizes, by their SHA-256.
    private func sizes() -> [String: Int] {
        let found = (try? FileManager.default.contentsOfDirectory(at: filesFolder, includingPropertiesForKeys: [.fileSizeKey])) ?? []
        return found.reduce(into: [:]) { $0[$1.lastPathComponent] = (try? $1.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? -1 }
    }

    private func has(_ file: GameFile, _ here: [String: Int]) -> Bool { inside[file.sha256] != nil || here[file.sha256] == file.bytes }

    private func isComplete(_ files: [String: GameFile], _ here: [String: Int]) -> Bool { files.values.allSatisfy { has($0, here) } }

    private func version(_ stored: Stored) -> GameVersion {
        let sources = stored.files.mapValues { file -> GameVersion.Source in
            if let own = inside[file.sha256] { return .app(place: own) }
            return .store(file, filesFolder.appendingPathComponent(file.sha256))
        }
        return GameVersion(revision: stored.release.revision, time: stored.release.time, isCarried: false, app: app, sources: sources)
    }

    /// Complete, newer than the game in the app, and not one that failed to start today.
    private func isPlayable(_ stored: Stored, _ here: [String: Int]) -> Bool {
        stored.release.time > carried.time && canRun(stored.release) && !hasFailed(stored.release.revision) && isComplete(stored.files, here)
    }

    private func mark(_ name: String, _ revision: String) -> URL {
        versionsFolder.appendingPathComponent(revision, isDirectory: true).appendingPathComponent(name)
    }
}
