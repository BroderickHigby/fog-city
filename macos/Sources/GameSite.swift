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
/// - bundled: the game files are inside the app. The page sends no visit counts (`analytics=off`):
///   the apps never send analytics. Multiplayer and the shared leaderboard stay on, and
///   `onlineContentRules` lets the page reach only their two servers.
/// - lightPicture: a device with little memory, or one where the game stopped before: the lighter picture
///   (`quality=low`), pictures at half their size a side (`texMax=256`) and 8 cars in a race.
/// - qa: the test hooks and the fixed start of the automated check. A check never joins a real lobby,
///   writes to the shared leaderboard or counts as a visit (`mp=0`, `board=0`, `analytics=off`), also
///   when it opens the live website. (The App Store screenshots set the same three in StoreShots.swift.)
func gameAddress(bundled: Bool, lightPicture: Bool = false, qa: Bool = false) -> URL {
    var options: [URLQueryItem] = []
    if qa {
        options += [URLQueryItem(name: "mp", value: "0"), URLQueryItem(name: "board", value: "0"),
                    URLQueryItem(name: "analytics", value: "off")]
    } else if bundled {
        options.append(URLQueryItem(name: "analytics", value: "off"))
    }
    if lightPicture {
        // (An iPhone chooses `quality=low` by itself: without the other two, a restart loaded the same game again.)
        options += [URLQueryItem(name: "quality", value: "low"), URLQueryItem(name: "texMax", value: "256"),
                    URLQueryItem(name: "raceCars", value: "8")]
    }
    if qa { options += [URLQueryItem(name: "perf", value: "1"), URLQueryItem(name: "view", value: "ferry")] }
    let base = bundled ? bundledGameSite : gameSite
    return options.isEmpty ? base : base.appending(queryItems: options)
}

// The two Fog City game servers that the bundled game can reach. They must match the content of
// <meta name="fog-city-multiplayer"> and <meta name="fog-city-board"> in waterfront/index.html
// (scripts/qa/apple/online-servers.spec-node.mjs checks this).

/// The multiplayer rooms, the online account and the who-is-online socket: HTTPS and WSS.
let multiplayerServerHost = "fog-city-mp.broderickhigby.workers.dev"
/// The shared leaderboard: HTTPS only.
let leaderboardServerHost = "fog-city-board.broderickhigby.workers.dev"

/// A host name as a WebKit url-filter pattern inside the JSON of a content rule: each dot is escaped
/// (`\.` in the pattern, `\\.` in the JSON text).
private func urlFilter(_ host: String) -> String {
    host.replacingOccurrences(of: ".", with: #"\\."#)
}

/// WebKit content rules for an automated run of the bundled game (the check and the App Store
/// screenshots): no HTTP request and no web socket leaves the app.
/// (WebKit's filter has no "or", so web sockets get their own rule.)
let offlineContentRules = #"[{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}}]"#

/// WebKit content rules for the bundled game that players get. The first two rules block every HTTP
/// request and web socket, as `offlineContentRules` does. Each rule after them lets one scheme and
/// host through: "ignore-previous-rules" cancels the blocks for a request that it matches. Only the
/// two game servers get through. Everything else stays blocked, for example the analytics relay and
/// Google's sign-in script (the game hides Google sign-in inside the apps).
let onlineContentRules = #"""
    [{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://\#(urlFilter(multiplayerServerHost))/"},"action":{"type":"ignore-previous-rules"}},
     {"trigger":{"url-filter":"^wss://\#(urlFilter(multiplayerServerHost))/"},"action":{"type":"ignore-previous-rules"}},
     {"trigger":{"url-filter":"^https://\#(urlFilter(leaderboardServerHost))/"},"action":{"type":"ignore-previous-rules"}}]
    """#
