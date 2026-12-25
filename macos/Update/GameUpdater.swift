import Foundation

/// Brings the newest game of the website into the store: the signed text, the list that it names, and the files that this Mac
/// does not have. A file counts only when its bytes are the ones that the list means.
struct GameUpdater: Sendable {
    /// What a question to the website led to.
    enum Found: Equatable, Sendable {
        /// The website has no newer game than this Mac.
        case newest
        /// A newer game came in. The next opening plays it.
        case ready
        /// The newest game needs a newer version of this app.
        case needsNewerApp
        /// The newest game did not start on this Mac today.
        case triedToday
        case noAnswer(String)
        /// The answer has no signature of ours.
        case notSigned
        /// The newest game needs this many bytes on the disk.
        case noRoom(Int)
        case failed(String)

        /// For the launch record and the automated checks.
        var text: String {
            switch self {
            case .newest: return "newest"
            case .ready: return "ready"
            case .needsNewerApp: return "needs a newer app"
            case .triedToday: return "did not start here today"
            case .noAnswer(let why): return "no answer: " + why
            case .notSigned: return "not signed by us"
            case .noRoom(let bytes): return "no room for \(bytes) bytes"
            case .failed(let why): return "failed: " + why
            }
        }
    }

    private struct NoRoom: Error { let bytes: Int }

    /// The website: https://fogcity.fun/ (Info.plist, FogCityUpdates).
    let site: URL
    let store: GameStore
    let progress = GameProgress()
    let fetcher = GameFetcher()

    /// Asks the website for its newest game, and brings it in when it is newer than the one on this Mac.
    func look() async -> Found {
        var failure: (revision: String, why: String)?
        while true {
            progress.expect(0)
            let signed: Data
            do {
                signed = try await fetcher.get(question, most: 20_000, patience: 10)
            } catch {
                return failure.map { Found.failed($0.why) } ?? .noAnswer(error.localizedDescription)
            }
            guard let release = GameRelease(signed: signed, keys: store.keys) else { return .notSigned }
            if release.time <= store.newest().time { return .newest }
            if !store.canRun(release) { return .needsNewerApp }
            if store.hasFailed(release.revision) { return .triedToday }
            if let failure, failure.revision == release.revision { return .failed(failure.why) }
            do {
                try await bring(release, signed)
                return .ready
            } catch let error as NoRoom {
                return .noRoom(error.bytes)
            } catch {
                // The website may have changed to a newer game while this one came in. So it asks once more.
                failure = (release.revision, error.localizedDescription)
            }
        }
    }

    /// The address of the signed text. The minute in it keeps a copy on the way (a cache) from answering with an old one.
    private var question: URL { address("mac/game/version.txt", "at=\(Int(Date().timeIntervalSince1970 / 60))") }

    private func address(_ place: String, _ query: String) -> URL {
        var parts = URLComponents(url: site.appendingPathComponent(place), resolvingAgainstBaseURL: false)!
        parts.query = query
        return parts.url!
    }

    private func bring(_ release: GameRelease, _ signed: Data) async throws {
        let list = try await bytes(of: release.list, at: release.place)
        guard let files = release.files(list) else { throw GameFetcher.Refused("the list is not the list of a game") }
        let wanted = store.wanted(files), bytes = wanted.reduce(0) { $0 + $1.file.bytes }
        guard store.hasRoom(for: bytes) else { throw NoRoom(bytes: bytes) }
        try store.note(release, signed: signed, list: list)
        progress.expect(bytes)
        try await withThrowingTaskGroup(of: Void.self) { group in
            for (index, one) in wanted.enumerated() {
                if index >= 8 { _ = try await group.next() } // (eight files on their way at a time)
                group.addTask { try store.add(await self.bytes(of: one.file, at: one.place), as: one.file) }
            }
            try await group.waitForAll()
        }
    }

    /// The bytes of a file, compared with the list. After a wrong or broken answer it asks again, two times, and each time under
    /// an address of its own, so that no copy on the way gives the same wrong bytes.
    private func bytes(of file: GameFile, at place: String) async throws -> Data {
        var failure: Error = GameFetcher.Refused("\(place) did not come in")
        for (trial, pause) in [0, 0.5, 2].enumerated() {
            if pause > 0 { try await Task.sleep(nanoseconds: UInt64(pause * 1_000_000_000)) }
            let query = String(file.sha256.prefix(16)) + (trial > 0 ? "-\(trial)" : "")
            do {
                let data = try await fetcher.get(address(place, query), most: file.bytes) { [progress] in progress.add($0, of: file) }
                if file.matches(data) { return data }
                failure = GameFetcher.Refused("\(place) is not the file of the list")
            } catch {
                if Task.isCancelled { throw error }
                failure = error
            }
            progress.startAgain(file)
        }
        throw failure
    }
}
