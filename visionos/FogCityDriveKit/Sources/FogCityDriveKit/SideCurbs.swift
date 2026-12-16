import Foundation

/// Which chunks of the side streets' kerbs are drawn now: the drive core's "curbView" events put
/// together, frame by frame. The web game streams those kerbs round the cab in 64 m chunks
/// (waterfront/neighborhood-curbs.mjs) and draws a chunk while it is up (roadside.js
/// createCurbView); the core runs that stream and says which chunks it put up and took down, by
/// their codes (visionos/core/side-curbs.mjs chunkCode). No rule is here: this only keeps the last
/// word, so that what draws the kerbs swaps only the chunks that changed.
public struct SideCurbView {
    /// What a frame's events changed: chunks by the game's key ("cx,cz"), in order.
    public struct Changes: Equatable {
        public var show: [String] = []
        public var hide: [String] = []
        public var isEmpty: Bool { show.isEmpty && hide.isEmpty }
        public init() {}
    }

    /// The chunks up now, by code.
    public private(set) var shown: Set<Int> = []

    public init() {}

    /// The game's key of a chunk ("cx,cz") from its code: (cx + 1024) * 2048 + (cz + 1024).
    public static func key(_ code: Int) -> String {
        let cx = code / 2048 - 1024, cz = code % 2048 - 1024
        return "\(cx),\(cz)"
    }

    /// Take a frame's events, in their order. A "curbView" takes chunks down and puts others up;
    /// with `reset` (the car put down anew) no chunk is up but those it puts up.
    public mutating func apply(_ events: [DriveEvent]) -> Changes {
        let before = shown
        var any = false
        for event in events where event.type == "curbView" {
            any = true
            if event.reset == true { shown.removeAll() }
            for code in event.hide ?? [] { shown.remove(code) }
            for code in event.show ?? [] where code >= 0 { shown.insert(code) }
        }
        var changes = Changes()
        guard any else { return changes }
        changes.show = shown.subtracting(before).sorted().map(Self.key)
        changes.hide = before.subtracting(shown).sorted().map(Self.key)
        return changes
    }
}
