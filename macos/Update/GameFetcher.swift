import Foundation
import os

/// Reads files of the website for GameUpdater. It keeps no cookies and no copies, follows no link to another server, and tells
/// the website nothing about the player or the Mac: only the address of the file and the name of this app.
final class GameFetcher: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    struct Refused: LocalizedError {
        let errorDescription: String?
        init(_ why: String) { errorDescription = why }
    }

    /// One file on its way. After its start only the session's own queue touches the bytes, and that does one thing at a time.
    private final class Job: @unchecked Sendable {
        let most: Int
        let heard: @Sendable (Int) -> Void
        let answer: CheckedContinuation<Data, Error>
        var data = Data()

        init(most: Int, heard: @escaping @Sendable (Int) -> Void, answer: CheckedContinuation<Data, Error>) {
            self.most = most
            self.heard = heard
            self.answer = answer
        }
    }

    /// The files on their way, by the number of their task.
    private let jobs = OSAllocatedUnfairLock(initialState: [Int: Job]())
    private var session: URLSession!

    override init() {
        super.init()
        let settings = URLSessionConfiguration.ephemeral
        settings.urlCache = nil
        settings.requestCachePolicy = .reloadIgnoringLocalCacheData
        settings.httpCookieStorage = nil
        settings.httpShouldSetCookies = false
        settings.urlCredentialStorage = nil
        settings.httpMaximumConnectionsPerHost = 8
        settings.httpAdditionalHeaders = ["User-Agent": "Fog City for Mac", "Accept-Language": "en"]
        session = URLSession(configuration: settings, delegate: self, delegateQueue: nil)
    }

    /// The bytes at an address. More than `most` bytes are refused. `patience`: the seconds without a new byte after which it gives
    /// up. `heard` gets the size of each piece that comes in.
    func get(_ url: URL, most: Int, patience: TimeInterval = 30, heard: @escaping @Sendable (Int) -> Void = { _ in }) async throws -> Data {
        let task = session.dataTask(with: URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: patience))
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (answer: CheckedContinuation<Data, Error>) in
                let job = Job(most: most, heard: heard, answer: answer)
                jobs.withLock { $0[task.taskIdentifier] = job }
                if Task.isCancelled { end(task, .failure(CancellationError())) } else { task.resume() }
            }
        } onCancel: {
            task.cancel()
        }
    }

    private func job(_ task: URLSessionTask) -> Job? { jobs.withLock { $0[task.taskIdentifier] } }

    /// Gives the answer for a file, once.
    private func end(_ task: URLSessionTask, _ result: Result<Data, Error>) {
        jobs.withLock { $0.removeValue(forKey: task.taskIdentifier) }?.answer.resume(with: result)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 200 { completionHandler(.allow); return }
        end(dataTask, .failure(Refused("the website answered \(status) for \(dataTask.originalRequest?.url?.path ?? "a file")")))
        completionHandler(.cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let job = job(dataTask) else { return }
        job.data.append(data)
        job.heard(data.count)
        guard job.data.count > job.most else { return }
        end(dataTask, .failure(Refused("\(dataTask.originalRequest?.url?.path ?? "a file") is longer than it should be")))
        dataTask.cancel()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error { end(task, .failure(error)) } else { end(task, .success(job(task)?.data ?? Data())) }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        let from = task.originalRequest?.url, to = request.url
        completionHandler(to?.scheme == from?.scheme && to?.host == from?.host && to?.port == from?.port ? request : nil)
    }
}

/// How far the newest game is on its way. GameUpdater writes it, the loading picture reads it.
final class GameProgress: Sendable {
    struct Now: Sendable {
        /// The bytes that have to come in. 0: the website has not answered yet, or nothing is missing.
        var wanted = 0
        var come = 0
        /// When the last bytes came in.
        var heard = Date()
        fileprivate var parts: [String: Int] = [:]
    }

    private let state = OSAllocatedUnfairLock(initialState: Now())

    var now: Now { state.withLock { $0 } }

    func expect(_ bytes: Int) {
        state.withLock {
            $0 = Now()
            $0.wanted = bytes
        }
    }

    func add(_ bytes: Int, of file: GameFile) {
        state.withLock {
            $0.come += bytes
            $0.parts[file.sha256, default: 0] += bytes
            $0.heard = Date()
        }
    }

    /// The file comes again from its first byte.
    func startAgain(_ file: GameFile) { state.withLock { $0.come -= $0.parts.removeValue(forKey: file.sha256) ?? 0 } }
}
