import Foundation
import WebKit
import UniformTypeIdentifiers

/// The files of one version of the game.
protocol GameFiles: Sendable {
    /// The bytes of a file by its place in the game ("index.html", "assets/game.js"). Nil when this version has no such file.
    func bytes(_ place: String) -> Data?
}

/// The game in a folder: the copy inside the signed app.
struct GameFolder: GameFiles {
    private let root: URL

    init(_ root: URL) { self.root = root.resolvingSymlinksInPath().standardizedFileURL }

    func bytes(_ place: String) -> Data? {
        let file = root.appendingPathComponent(place).resolvingSymlinksInPath().standardizedFileURL
        guard file.path.hasPrefix(root.path + "/") else { return nil }
        return try? Data(contentsOf: file, options: .mappedIfSafe)
    }
}

/// Serve the published static site from the signed bundle. No socket or background server is opened.
@MainActor
final class BundledSite: NSObject, WKURLSchemeHandler {
    static let origin = bundledGameSite
    /// The version of the game that the page gets. (The Mac app from the website changes it for a newer one: macos/Update.)
    var files: GameFiles
    private var pending: [ObjectIdentifier: Task<Void, Never>] = [:]

    init(files: GameFiles) { self.files = files }

    convenience init(root: URL) { self.init(files: GameFolder(root)) }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let key = ObjectIdentifier(task)
        let request = task.request
        let files = self.files
        pending[key] = Task { @MainActor in
            let file = await Task.detached(priority: .userInitiated) { Self.load(request, from: files) }.value
            guard !Task.isCancelled else { return }
            defer { pending[key] = nil }
            guard let response = file.response else {
                task.didFailWithError(URLError(.badURL))
                return
            }
            task.didReceive(response)
            if !file.data.isEmpty { task.didReceive(file.data) }
            task.didFinish()
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        pending.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }

    private nonisolated static func load(_ request: URLRequest, from files: GameFiles) -> (response: HTTPURLResponse?, data: Data) {
        guard let url = request.url else { return (nil, Data()) }
        func answer(_ status: Int, _ headers: [String: String] = [:], _ data: Data = Data()) -> (HTTPURLResponse?, Data) {
            (HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers), data)
        }
        guard url.scheme == "fogcity-game", url.host == "local", url.user == nil, url.password == nil,
              request.httpMethod == "GET" || request.httpMethod == "HEAD" else { return answer(403) }
        // Foundation removes the trailing slash from url.path (e.g. /mac/ becomes /mac).
        var parts = url.path.split(separator: "/").map(String.init)
        guard !parts.contains("..") else { return answer(403) }
        if url.hasDirectoryPath || parts.isEmpty { parts.append("index.html") }
        let place = parts.joined(separator: "/")
        guard let bytes = files.bytes(place) else { return answer(404) }
        let ext = (place as NSString).pathExtension.lowercased()
        let mime = ["js":"text/javascript", "mjs":"text/javascript", "json":"application/json",
                    "glb":"model/gltf-binary", "ktx2":"image/ktx2", "wasm":"application/wasm"][ext]
            ?? UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        var headers = ["Content-Type": mime, "Accept-Ranges":"bytes", "Content-Length":String(bytes.count)]
        guard let range = request.value(forHTTPHeaderField: "Range") else {
            return answer(200, headers, request.httpMethod == "HEAD" ? Data() : bytes)
        }
        guard let span = byteRange(range, count: bytes.count) else {
            return answer(416, ["Content-Range":"bytes */\(bytes.count)", "Content-Length":"0"])
        }
        headers["Content-Range"] = "bytes \(span.lowerBound)-\(span.upperBound - 1)/\(bytes.count)"
        headers["Content-Length"] = String(span.count)
        return answer(206, headers, request.httpMethod == "HEAD" ? Data() : bytes.subdata(in: span))
    }

    private nonisolated static func byteRange(_ value: String, count: Int) -> Range<Int>? {
        guard count > 0, value.hasPrefix("bytes=") else { return nil }
        let parts = value.dropFirst(6).split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        if parts[0].isEmpty {
            guard let suffix = Int(parts[1]), suffix > 0 else { return nil }
            return (count - min(suffix, count))..<count
        }
        guard let start = Int(parts[0]), 0..<count ~= start else { return nil }
        if parts[1].isEmpty { return start..<count }
        guard let end = Int(parts[1]), end >= start else { return nil }
        return start..<(min(end, count - 1) + 1)
    }
}
