import XCTest
@testable import FogCityDriveKit

/// The side streets' kerbs: the game's own stream (waterfront/neighborhood-curbs.mjs, as
/// roadside.js createCurbView makes it) run by the drive core round the cab, and the chunks the app
/// draws put together from its "curbView" events. The numbers are Node's, through the same bundle
/// and the same bridge calls (visionos/tests/side-curbs.spec-node.mjs holds the core's stream equal
/// to the game's whole-city one every tick).
final class SideCurbTests: XCTestCase {
    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    func events(_ text: String) throws -> [DriveEvent] {
        try JSONDecoder().decode([DriveEvent].self, from: Data(text.utf8))
    }

    func testAChunksKeyIsTheGamesKey() {
        XCTAssertEqual(SideCurbView.key((0 + 1024) * 2048 + (0 + 1024)), "0,0")
        XCTAssertEqual(SideCurbView.key((-2 + 1024) * 2048 + (3 + 1024)), "-2,3")
        XCTAssertEqual(SideCurbView.key((5 + 1024) * 2048 + (-6 + 1024)), "5,-6")
    }

    func testTheViewKeepsTheLastWordOnEachChunk() throws {
        var view = SideCurbView()
        let code = { (cx: Int, cz: Int) in (cx + 1024) * 2048 + (cz + 1024) }
        XCTAssertTrue(view.apply([DriveEvent(type: "hit")]).isEmpty, "other events are not its business")
        var changes = view.apply(try events("[{\"type\":\"curbView\",\"reset\":true,\"show\":[\(code(0, 0)),\(code(1, 0)),\(code(0, -1))],\"hide\":[]}]"))
        XCTAssertEqual(changes.show, ["0,-1", "0,0", "1,0"])
        XCTAssertEqual(changes.hide, [])
        // one frame, two ticks: a chunk goes up and comes down again, another comes down
        changes = view.apply(try events("[{\"type\":\"curbView\",\"reset\":false,\"show\":[\(code(2, 0))],\"hide\":[\(code(0, -1))]},"
            + "{\"type\":\"curbView\",\"reset\":false,\"show\":[],\"hide\":[\(code(2, 0))]}]"))
        XCTAssertEqual(changes.show, [])
        XCTAssertEqual(changes.hide, ["0,-1"])
        XCTAssertEqual(view.shown, [code(0, 0), code(1, 0)])
        // a new drive: only what it puts up stays up
        changes = view.apply(try events("[{\"type\":\"curbView\",\"reset\":true,\"show\":[\(code(1, 0)),\(code(-3, 4))],\"hide\":[]}]"))
        XCTAssertEqual(changes.show, ["-3,4"])
        XCTAssertEqual(changes.hide, ["0,0"])
    }

    /// The Ride Along driver at 16 m/s from the Ferry Building: the chunks up at the start, how
    /// often they change, and those up 30 s on, as Node has them.
    func testTheCoreStreamsTheSideStreetsKerbsRoundTheCab() throws {
        let core = try makeCore()
        var view = SideCurbView()
        let begun = core.takeEvents().filter { $0.type == "curbView" }
        XCTAssertEqual(begun.count, 1, "a new drive says what is up")
        XCTAssertEqual(begun.first?.reset, true)
        XCTAssertEqual(begun.first?.hide, [Int]())
        let start = view.apply(begun)
        XCTAssertEqual(start.show, ["-2,1", "-2,2", "-2,3", "-1,0", "-1,1", "-1,2", "-1,3", "-1,4", "0,-1", "0,0", "0,1", "0,2", "0,3",
                                    "1,-1", "1,0", "1,1", "1,2", "1,3", "2,-1", "2,0", "2,1", "2,2", "2,3", "3,0"].sorted(by: Self.byCode))
        var changed: [(tick: Int, show: Int, hide: Int)] = []
        for tick in 0..<1800 {
            core.step(.assist(cruise: 16, gas: 0, brake: 0, lane: 0))
            let events = core.takeEvents()
            guard events.contains(where: { $0.type == "curbView" }) else { continue }
            let changes = view.apply(events)
            changed.append((tick, changes.show.count, changes.hide.count))
        }
        XCTAssertNil(core.lastScriptError)
        print("side kerbs: \(changed.count) frames changed; \(view.shown.count) chunks up after 30 s")
        // (visionos/.scratch/kit/side-curbs.mjs replays these calls in Node: the same numbers)
        XCTAssertEqual(changed.count, 81)
        XCTAssertEqual(changed.prefix(6).map(\.tick), [114, 122, 146, 254, 268, 331])
        XCTAssertEqual(changed.prefix(6).map(\.show), [1, 1, 0, 0, 1, 0])
        XCTAssertEqual(changed.prefix(6).map(\.hide), [0, 0, 1, 1, 0, 1])
        XCTAssertEqual(view.shown.sorted().map(SideCurbView.key),
                       ["-6,-5", "-6,-4", "-6,-3", "-6,-2", "-5,-6", "-5,-5", "-5,-4", "-5,-3", "-5,-2", "-4,-6", "-4,-5", "-4,-4", "-4,-3", "-4,-2",
                        "-3,-6", "-3,-5", "-3,-4", "-3,-3", "-3,-2", "-2,-6", "-2,-5", "-2,-4", "-2,-3", "-2,-2", "-1,-5", "-1,-4"])
    }

    /// The scene draws every chunk the stream can put up along the course that has kerbs, one node
    /// a chunk named by the game's key.
    func testTheSceneDrawsTheChunksWithKerbs() throws {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let scene = try SceneManifest.load(url)
        let sides = try XCTUnwrap(scene.sideCurbs, "the scene has no side kerbs: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(sides.source, "waterfront/neighborhood-curbs.mjs")
        XCTAssertEqual(sides.chunkM, 64)
        XCTAssertEqual(sides.reachM, 185)
        // (since the ride after the opening race goes to Fort Point, not Golden Gate Park: fewer chunks within reach)
        XCTAssertEqual(sides.chunks, 1115)
        XCTAssertEqual(sides.drawn, 606)
        XCTAssertEqual(sides.strips, 25028)
        let fileURL = Paths.scene.appendingPathComponent(sides.file)
        guard FileManager.default.fileExists(atPath: fileURL.path) else { throw XCTSkip("no \(sides.file): run node visionos/tools/export-scene.mjs") }
        let file = try FCMeshFile(contentsOf: fileURL)
        XCTAssertEqual(file.header.nodes.count, sides.drawn)
        // (the game's poured concrete: the walk's tops and the kerb faces, the deck's two pictures;
        // Marina Blvd's walk in its own window of the scans (concrete.js finish -3), its two pictures;
        // Market St's brick walk, the game's paver picture and its relief. Golden Gate Park's dressed
        // strips are not within reach of today's drive: SceneTests.parkReached)
        XCTAssertEqual(file.header.materials.map(\.name), ["sidewalk-deck", "sidewalk-marina", "sidewalk-brick", "sidewalk-face"])
        XCTAssertEqual(file.header.images.map(\.name), ["sidewalk-deck-colour", "sidewalk-deck-normal", "sidewalk-marina-colour", "sidewalk-marina-normal",
                                                       "sidewalk-brick-colour", "sidewalk-brick-normal"])
        XCTAssertEqual(file.header.materials.map(\.normalTex), [1, 3, 5, nil])
        XCTAssertTrue(file.header.nodes.allSatisfy { $0.parent < 0 && !$0.parts.isEmpty })
        let keys = Set(file.header.nodes.map(\.name))
        XCTAssertEqual(keys.count, sides.drawn)
        XCTAssertTrue(keys.allSatisfy { $0.split(separator: ",").compactMap { Int($0) }.count == 2 }, "named \"cx,cz\"")
        // of the chunks up at the start and 30 s on, those with kerbs (the others have none to draw)
        let start = ["-2,1", "-2,2", "-2,3", "-1,0", "-1,1", "-1,2", "-1,3", "-1,4", "0,-1", "0,0", "0,1", "0,2", "0,3",
                     "1,-1", "1,0", "1,1", "1,2", "1,3", "2,-1", "2,0", "2,1", "2,2", "2,3", "3,0"]
        XCTAssertEqual(start.filter(keys.contains), ["-2,1", "-2,2", "-2,3", "-1,0", "-1,1", "-1,2", "-1,3", "-1,4", "0,1", "0,2", "0,3", "1,2", "1,3", "2,3"])
        XCTAssertTrue(keys.isSuperset(of: ["-6,-4", "-5,-6", "-4,-5", "-3,-3", "-2,-2"]))
        XCTAssertFalse(keys.contains("-6,-5"))
    }

    static func byCode(_ a: String, _ b: String) -> Bool {
        let code = { (key: String) -> Int in
            let p = key.split(separator: ",").map { Int($0)! }
            return (p[0] + 1024) * 2048 + (p[1] + 1024)
        }
        return code(a) < code(b)
    }
}
