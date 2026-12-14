import Foundation

/// Where the game is and which addresses belong to it. The Mac app and the iPhone and iPad app share
/// these rules (`ios/project.yml` names this file).

/// The public game.
let gameSite = URL(string: "https://fogcity.fun/")!

/// The copy of the game inside the app (`BundledSite` serves it).
let bundledGameSite = URL(string: "fogcity-game://local/")!

/// The support and privacy pages. App Store Connect names the same addresses, and Apple asks that the
/// privacy policy can be reached from inside the app.
let supportPage = URL(string: "https://fogcity.fun/support/")!
let privacyPage = URL(string: "https://fogcity.fun/privacy/")!

/// A link that leaves the game opens in the system's own app: the browser, or Mail for an email address.
/// Other schemes (file, javascript, app links) are ignored.
func opensOutside(_ url: URL) -> Bool {
    ["https", "http", "mailto"].contains(url.scheme?.lowercased() ?? "")
}

func isGameSite(_ url: URL) -> Bool {
    if url.scheme == "fogcity-game" {
        return url.host == "local" && url.port == nil && url.user == nil && url.password == nil
    }
    return url.scheme == "https" && url.host?.lowercased() == "fogcity.fun"
        && (url.port == nil || url.port == 443) && url.user == nil && url.password == nil
}

/// The address the app opens.
/// - bundled: the game files are inside the app, and the app makes no network connection. The page is
///   told, so it shows no lobby, shared leaderboard or visit count that could never connect. Local best
///   times stay.
/// - lightPicture: the game's lighter picture (`?quality=low`), for a device with little memory.
/// - qa: the test hooks and the fixed start of the automated check. A check never joins a real lobby,
///   writes to the shared leaderboard or counts as a visit, also when it opens the live website.
func gameAddress(bundled: Bool, lightPicture: Bool = false, qa: Bool = false) -> URL {
    var options: [URLQueryItem] = []
    if bundled || qa {
        options += [URLQueryItem(name: "mp", value: "0"), URLQueryItem(name: "board", value: "0"),
                    URLQueryItem(name: "analytics", value: "off")]
    }
    if lightPicture { options.append(URLQueryItem(name: "quality", value: "low")) }
    if qa { options += [URLQueryItem(name: "perf", value: "1"), URLQueryItem(name: "view", value: "ferry")] }
    let base = bundled ? bundledGameSite : gameSite
    return options.isEmpty ? base : base.appending(queryItems: options)
}

/// WebKit content rules for the bundled game: no HTTP request and no web socket leaves the app.
/// (WebKit's filter has no "or", so web sockets get their own rule.)
let offlineContentRules = #"[{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}}]"#
