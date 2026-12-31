import XCTest
import simd
@testable import FogCityDriveKit
#if canImport(RealityKit)
import RealityKit
import Metal
#endif

/// The exported scene (node visionos/tools/export-scene.mjs) reads and builds.
final class SceneTests: XCTestCase {
    func manifest() throws -> SceneManifest {
        let url = Paths.scene.appendingPathComponent("scene.json")
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        return try SceneManifest.load(url)
    }

    /// Whether the drive reaches Golden Gate Park: today's game sends the ride after the opening race to
    /// Fort Point (waterfront/marina-fare.mjs), and the scene then says `city.parkGround.none` and draws
    /// none of the park's ground or edges (export-scene.mjs).
    func parkReached() throws -> Bool {
        let raw = try JSONSerialization.jsonObject(with: Data(contentsOf: Paths.scene.appendingPathComponent("scene.json"))) as? [String: Any]
        let park = (raw?["city"] as? [String: Any])?["parkGround"] as? [String: Any]
        return park?["none"] == nil
    }

    func testEveryMeshFileReadsAndHangsTogether() throws {
        let scene = try manifest()
        XCTAssertEqual(scene.format, "fog-city-vision-scene")
        let files = [scene.city.file, scene.cab.file] + scene.landmarks.map(\.file)
        for name in files {
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(name))
            XCTAssertEqual(file.header.uvOrigin, "bottom-left")
            XCTAssertGreaterThan(file.triangleCount, 0, name)
            for node in file.header.nodes {
                XCTAssertLessThan(node.parent, file.header.nodes.count)
                for part in node.parts {
                    XCTAssertLessThan(part.material, file.header.materials.count, name)
                    let indices = file.indices(part)
                    XCTAssertEqual(indices.count % 3, 0)
                    XCTAssertLessThan(Int(indices.max() ?? 0), part.vertexCount, "\(name) \(node.name)")
                    XCTAssertTrue(file.positions(part).allSatisfy { $0.x.isFinite && $0.y.isFinite && $0.z.isFinite })
                }
            }
        }
        // the eye is where the game's seated driver has theirs: across the driver's seat, over the
        // wheel's hub and behind it (the crossover's column pivots at y 1.0, z -0.5)
        XCTAssertEqual(scene.eye.x, -0.37, accuracy: 0.01)
        XCTAssertGreaterThan(scene.eye.y, 1.15)
        XCTAssertLessThan(scene.eye.y, 1.4)
        XCTAssertGreaterThan(scene.eye.z, -0.2)
        XCTAssertLessThan(scene.eye.z, 0.1)
        // and the rider's door is the crossover's rear right one, a node of the cab's own
        let door = try XCTUnwrap(scene.cab.door)
        XCTAssertEqual(door.node, "door_RR")
        XCTAssertEqual(door.hingeAxis, [0, 1, 0])
        XCTAssertEqual(door.openAngle, 1.1868, accuracy: 1e-4)
        let cab = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.cab.file))
        XCTAssertTrue(cab.header.nodes.contains { $0.name == door.node })
        // its sounds as the game's street audio rendered them (capture-door-sounds.mjs): short mono
        // WAVs for the headset to place, heard from the middle of the door's panel
        let sounds = try XCTUnwrap(door.sounds)
        XCTAssertEqual(Set(sounds.keys), ["unlatch", "shut"])
        for (event, file) in sounds {
            let data = try Data(contentsOf: Paths.scene.appendingPathComponent(file))
            XCTAssertGreaterThan(data.count, 44, event)
            XCTAssertEqual(String(decoding: data.prefix(4), as: UTF8.self), "RIFF", event)
            let word: (Int) -> Int = { Int(data[$0]) | Int(data[$0 + 1]) << 8 }
            let long: (Int) -> Int = { word($0) | word($0 + 2) << 16 }
            XCTAssertEqual(word(20), 1, "\(event): PCM")
            XCTAssertEqual(word(22), 1, "\(event): mono")
            XCTAssertEqual(long(24), 48000, event)
            XCTAssertEqual(word(34), 16, event)
            let seconds = Double(long(40)) / 2 / 48000
            XCTAssertGreaterThan(seconds, 0.1, event)
            XCTAssertLessThan(seconds, 0.7, event)
        }
        let at = try XCTUnwrap(door.soundAt)
        XCTAssertEqual(at.count, 3)
        XCTAssertGreaterThan(at[1], 0.3)
        XCTAssertLessThan(at[1], 0.5)
        // the horn as street-audio.js plays it, from the game's sound bank (audio/bank), heard from the cab's nose
        let horn = try XCTUnwrap(scene.audio.horn)
        XCTAssertEqual(horn.file, "audio/bank/horn.wav")
        XCTAssertEqual([horn.gain, horn.attack, horn.release, horn.stop], [0.34, 0.015, 0.035, 0.045])
        XCTAssertTrue(horn.loop)
        XCTAssertTrue(FileManager.default.fileExists(atPath: Paths.scene.appendingPathComponent(horn.file).path))
        XCTAssertEqual(horn.at.count, 3)
        XCTAssertEqual(horn.at[0], 0)
        XCTAssertLessThan(horn.at[2], -1.8)
        // the end of a race's three cues, as the game's own cue player renders finish/look.mjs's scores
        let finishCues = try XCTUnwrap(scene.audio.finish)
        for id in ["finish-triumph", "finish-podium", "finish-home"] {
            let file = try XCTUnwrap(finishCues[id], id)
            XCTAssertEqual(file, "audio/finish/\(id).wav")
            XCTAssertTrue(FileManager.default.fileExists(atPath: Paths.scene.appendingPathComponent(file).path), file)
        }
        XCTAssertEqual(scene.landmarks.contains { $0.id == "ferry-building" }, true)
    }

    /// The race's rivals as the game's race/field-game.js draws them: the close-up model within 32 m
    /// of the camera on the ground, the middle one to 120 m, the far one beyond, none past 420 m;
    /// tiered for every family with tier files (all but Moss's taxi), each file in the scene with the
    /// wheels the app turns (the numbers: tests/scene.spec-node.mjs, from field-game.js itself).
    func testATieredRivalIsDrawnByItsDistanceAsTheGameDrawsIt() throws {
        let race = try XCTUnwrap(try manifest().race, "the scene has the race")
        let view = try XCTUnwrap(race.rivalView, "the scene has the game's field view")
        XCTAssertEqual(view, SceneManifest.Race.RivalView(nearTier: 32, midTier: 120, hide: 420, seat: 30, standDown: 37.5))
        // (a driver sits in from 30 m and stands down past 37.5 m; between, as he was)
        XCTAssertEqual([10, 29.99, 30, 35, 37.5, 37.51].map { view.seated(distance: $0, was: false) }, [true, true, false, false, false, false])
        XCTAssertEqual([10, 29.99, 30, 35, 37.5, 37.51].map { view.seated(distance: $0, was: true) }, [true, true, true, true, true, false])
        // the field's civilians in every tiered car with a cabin; the taxi's own driver in Moss's and Dax
        // at his own wheel, always (race/index.js seats him while he races)
        XCTAssertEqual(race.rivals.filter { $0.driver?.byDistance == true }.map(\.id), ["priya", "juno", "tobias", "lark", "wes"])
        XCTAssertEqual(race.rivals.first { $0.id == "moss" }?.driver?.byDistance, false)
        XCTAssertEqual(race.rivals.first { $0.id == "dax" }?.driver?.byDistance, false)
        XCTAssertEqual(race.rivals.first { $0.id == "dax" }?.driver?.source, "public/models/crowd/dax.glb")
        for rival in race.rivals {
            guard let driver = rival.driver else { continue }
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(driver.file))
            XCTAssertEqual(file.header.nodes.map(\.name), ["driver"], rival.id)
            XCTAssertEqual(file.header.nodes.first?.parts.reduce(0) { $0 + $1.indexCount / 3 }, driver.triangles, rival.id)
        }
        XCTAssertEqual([0, 31.99, 32, 80, 119.99, 120, 400].map { view.tier(distance: $0) }, [0, 0, 1, 1, 1, 2, 2])
        XCTAssertTrue(view.shows(distance: 419.9))
        XCTAssertFalse(view.shows(distance: 420))
        // (the field's tiered cars; Moss's taxi and Dax's Riptide Spider are the game's cabs, one model at every distance)
        XCTAssertEqual(race.rivals.filter { $0.near != nil && $0.far != nil }.map(\.id), ["priya", "juno", "tobias", "lark", "wes"])
        XCTAssertEqual(race.rivals.filter { $0.near == nil && $0.far == nil }.map(\.source), [
            "visionos/FogCityVision/Resources/RaceArt/riptide-spider-ride.glb", "visionos/FogCityVision/Resources/RaceArt/hardtop-cab.glb"])
        // (the two cabs' lamps as the game's lighting sets them: Moss's filament lamps, his high stop
        // lamp split off the lens; Dax's LED stop banks; each lens one node of the car's model)
        XCTAssertEqual(race.rivals.filter { $0.lamps != nil }.map(\.id), ["dax", "moss"])
        let moss = try XCTUnwrap(race.rivals.first { $0.id == "moss" }?.lamps), dax = try XCTUnwrap(race.rivals.first { $0.id == "dax" }?.lamps)
        XCTAssertFalse(moss.led)
        XCTAssertTrue(dax.led)
        XCTAssertEqual(moss.lenses.map(\.node), ["body_11", "body_18", "chmsl"])
        XCTAssertEqual(moss.lenses.map(\.lamp), ["brake", "reverse", "brake"])
        XCTAssertEqual(moss.lenses.map(\.full), [2.6, 2.4, 2.4])
        XCTAssertEqual(dax.lenses.map(\.lamp), ["brake", "brake", "brake", "reverse"])
        XCTAssertEqual(dax.lenses.map(\.full), [2.85, 1.84, 2.65, 2.4])
        for rival in race.rivals {
            guard let lamps = rival.lamps else { continue }
            XCTAssertEqual(lamps.source, "waterfront/taxi-lighting/index.js")
            let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(rival.file))
            for lens in lamps.lenses {
                let nodes = file.header.nodes.filter { $0.name == lens.node }
                XCTAssertEqual(nodes.count, 1, "\(rival.id): one \(lens.node)")
                XCTAssertLessThan(lens.part, nodes.first?.parts.count ?? 0, "\(rival.id): \(lens.node) part \(lens.part)")
                XCTAssertTrue(lens.colour.hasPrefix("#") && lens.colour.count == 7, lens.colour)
            }
        }
        for rival in race.rivals {
            XCTAssertEqual(rival.drawn(at: 1).file, rival.file, rival.id)
            XCTAssertEqual(rival.drawn(at: 0).file, rival.near?.file ?? rival.file, rival.id)
            XCTAssertEqual(rival.drawn(at: 2).file, rival.far?.file ?? rival.file, rival.id)
            for tier in [0, 2] {
                let drawn = rival.drawn(at: tier)
                let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(drawn.file))
                for wheel in drawn.wheels {
                    XCTAssertEqual(file.header.nodes.filter { $0.name == wheel.node }.count, 1, "\(drawn.file): one \(wheel.node)")
                }
            }
            if let near = rival.near {
                XCTAssertEqual(near.file, "rival-\(rival.id)-near.fcm")
                XCTAssertEqual(near.wheels.map(\.node).sorted(), ["wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR"], rival.id)
                XCTAssertGreaterThan(near.triangles, 3 * (rival.far?.triangles ?? 0), rival.id)
            }
        }
    }

    /// The rivals' name tags as race/field-game.js shows them: 2.05 m over the car between 9 and 70 m
    /// of the camera, 2.6 by 0.65 m (Dax's, race/index.js's own, 1.3 by 0.49 m), one quad a driver in
    /// the field's order (the numbers: tests/scene.spec-node.mjs and race-art.spec-node.mjs, from the
    /// game's own code).
    func testEachRivalHasItsNameTagShownAsTheGameShowsIt() throws {
        let race = try XCTUnwrap(try manifest().race, "the scene has the race")
        let tags = try XCTUnwrap(race.tags, "the scene has the name tags")
        XCTAssertEqual([tags.from, tags.to, tags.lift, tags.width, tags.height], [9, 70, 2.05, 2.6, 0.65])
        XCTAssertEqual([9, 9.01, 40, 69.99, 70].map { tags.shows(distance: $0) }, [false, true, true, true, false])
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(tags.file))
        XCTAssertEqual(file.header.nodes.map(\.name), race.rivals.map { SceneManifest.Race.Tags.node($0.id) })
        for node in file.header.nodes {
            XCTAssertEqual(node.parts.count, 1, node.name)
            XCTAssertEqual(node.parts.first?.indexCount, 6, "\(node.name): one quad")
        }
        let dax = try XCTUnwrap(file.header.nodes.first { $0.name == SceneManifest.Race.Tags.node("dax") })
        let corners = try file.positions(XCTUnwrap(dax.parts.first))
        XCTAssertEqual(corners.map { abs($0.x) }.max() ?? 0, 0.65, accuracy: 1e-6, "Dax's own tag, 1.3 m wide")
        XCTAssertEqual(corners.map { abs($0.y) }.max() ?? 0, 0.245, accuracy: 1e-6, "and 0.49 m tall")
    }

    /// The F line's streetcar as the game builds it (model.js buildCarParts, cabin/furnish.js): the
    /// body with its glass, metal and lamps, the cabin, one door leaf the app places eight times and
    /// a sign for each leg the drive runs, its colours on one palette read unfiltered, its glass
    /// clear and lightly tinted from both sides. The doors are model.js's DOORS.
    func testTheStreetcarIsTheGamesCarWithItsDoorsAndSigns() throws {
        let scene = try XCTUnwrap(try manifest().streetcars, "the scene has the streetcar")
        XCTAssertEqual(scene.source, "waterfront/streetcar/model.js")
        XCTAssertEqual(scene.halfWidth, 1.37, accuracy: 1e-9)
        XCTAssertEqual(scene.doors.count, 4)
        XCTAssertEqual(scene.doors.filter { $0.count == 3 && $0[2] > 0 }.count, 2, "two doors on the platform side")
        XCTAssertEqual(scene.doors.first?[0] ?? 0, -5.70507, accuracy: 1e-9)
        XCTAssertEqual(scene.sign.y, 2.4, accuracy: 1e-9)
        XCTAssertEqual(scene.sign.z, 7.38645, accuracy: 1e-9)
        XCTAssertEqual(scene.sign.size, [1.3, 0.26])
        let info = try XCTUnwrap(DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice).streetcars())
        // (a sign for every leg the drive runs, and since Dec 30 the Fisherman's Wharf loop's cars' sign)
        var signs = Set(info.legs.map(\.id))
        if let wharf = scene.wharf { signs.insert(wharf.sign) }
        XCTAssertEqual(Set(scene.sign.nodes.keys), signs, "a sign for every leg the drive runs and the Wharf loop's")
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file))
        XCTAssertEqual(file.header.kind, "streetcar")
        let names = file.header.nodes.map(\.name)
        XCTAssertEqual(Set(names), Set(["body", "cabin", "door"] + scene.sign.nodes.values))
        for node in file.header.nodes {
            XCTAssertEqual(node.parts.reduce(0) { $0 + $1.indexCount / 3 }, scene.triangles[node.name], node.name)
        }
        XCTAssertGreaterThan(scene.triangles["body"] ?? 0, 4000)
        XCTAssertGreaterThan(scene.triangles["cabin"] ?? 0, 4000)
        let body = try XCTUnwrap(file.header.nodes.first { $0.name == "body" })
        let materials = body.parts.map { file.header.materials[$0.material] }
        XCTAssertEqual(materials.map(\.name), ["streetcar-paint", "streetcar-glass", "streetcar-metal", "streetcar-lights"])
        XCTAssertEqual(materials[0].filter, "nearest", "the colours a palette")
        XCTAssertEqual(materials[1].alpha, "blend")
        XCTAssertEqual(materials[1].doubleSided, true)
        XCTAssertEqual(materials[1].base.count, 4)
        XCTAssertEqual(materials[1].base[3], 0.3, accuracy: 1e-6, "index.js's glass opacity")
        XCTAssertNil(body.parts[1].uvs, "the glass takes none of the palette")
        XCTAssertEqual(materials[3].unlit, true, "the lamps unlit")
        // (the car stands on its trucks: its floor a little over the rail top, its roof about 3 m up)
        let low = body.parts.map { $0.min[1] }.min() ?? 0, high = body.parts.map { $0.max[1] }.max() ?? 0
        XCTAssertLessThan(low, 0.6)
        XCTAssertGreaterThan(high, 2.8)
        for (leg, name) in scene.sign.nodes {
            let sign = try XCTUnwrap(file.header.nodes.first { $0.name == name }, leg)
            let material = file.header.materials[sign.parts[0].material]
            XCTAssertEqual(material.unlit, true, leg)
            let picture = try XCTUnwrap(material.baseTex, leg)
            XCTAssertEqual(file.header.images[picture].mime, "image/png", leg)
            XCTAssertGreaterThan(file.imageData(picture).count, 1000, "\(leg): the game's sign canvas")
        }
    }

    func testTheSliceTheAppDrawsMatchesTheScene() throws {
        let scene = try manifest()
        let slice = try SliceData.load(Paths.slice)
        XCTAssertEqual(slice.sliceId, "embarcadero")
        XCTAssertEqual(slice.drive.finishName, "Marina Boulevard")
        XCTAssertGreaterThan(slice.props.count, 100)
        XCTAssertEqual(slice.audio.bayFm.preferences.music, "bayFmOn")
        XCTAssertFalse(scene.files.isEmpty)
    }

    /// The launcher's credits are the game's own (visionos/tools/credits.mjs; the Node check
    /// credits.spec-node.mjs holds them to the game's list and pages): they decode, every link is
    /// an address the system can open, and a line's words and links are all in what is shown.
    func testTheSliceCarriesTheGamesCredits() throws {
        let slice = try SliceData.load(Paths.slice)
        let credits = try XCTUnwrap(slice.credits, "the slice has no credits: run node visionos/tools/export-slice.mjs")
        XCTAssertEqual(credits.title, "Credits")
        XCTAssertEqual(Credits.plain(credits.mapNotice), "Map data © OpenStreetMap contributors (ODbL)")
        XCTAssertEqual(credits.mapNotice.compactMap(\.url), ["https://www.openstreetmap.org/copyright"])
        XCTAssertEqual(Array(credits.sections.prefix(4).map(\.title)), ["Map data", "Models", "Photograph textures", "Sound"])
        XCTAssertTrue(credits.sections.contains { $0.title == "Storefront sources" && $0.level == 1 })
        XCTAssertTrue(credits.sections.contains { $0.title == "Bay FM music credits" && $0.level == 1 })
        var lines = 0, links = 0
        for section in credits.sections {
            XCTAssertFalse(section.title.isEmpty)
            XCTAssertTrue(section.level == 1 || section.level == 2, section.title)
            for line in section.lines {
                lines += 1
                let words = Credits.plain(line)
                XCTAssertFalse(words.trimmingCharacters(in: .whitespaces).isEmpty, section.title)
                let shown = Credits.attributed(line)
                XCTAssertEqual(String(shown.characters), words)
                let addresses = line.compactMap(\.url)
                links += addresses.count
                for address in addresses {
                    let url = try XCTUnwrap(URL(string: address), address)
                    XCTAssertTrue(url.scheme == "https" || url.scheme == "http", address)
                    XCTAssertNotNil(url.host, address)
                }
                XCTAssertEqual(shown.runs.filter { $0.link != nil }.count, addresses.count, words)
            }
        }
        // (on Dec 15 2026: 18 sections, 73 lines, 121 links; the game's list may grow)
        XCTAssertGreaterThanOrEqual(credits.sections.count, 6)
        XCTAssertGreaterThanOrEqual(lines, 40)
        XCTAssertGreaterThanOrEqual(links, 60)
        // the kerb recording under CC BY, which the app plays, keeps its credit and its licence link
        let sound = try XCTUnwrap(credits.sections.first { $0.title == "Sound" })
        let kerb = try XCTUnwrap(sound.lines.first { Credits.plain($0).hasPrefix("Kerb sounds: a car landing hit") })
        XCTAssertTrue(kerb.contains(Credits.Run(text: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/")))
        XCTAssertTrue(Credits.plain(kerb).contains("JustInvoke (Freesound)"))
        // a line with no link is plain text, and one with a link carries it on those words alone
        XCTAssertEqual(Credits.attributed([Credits.Run(text: "by hand")]).runs.filter { $0.link != nil }.count, 0)
        let mixed = Credits.attributed([Credits.Run(text: "see "), Credits.Run(text: "here", url: "https://example.org/a")])
        XCTAssertEqual(String(mixed.characters), "see here")
        let linked = mixed.runs.filter { $0.link != nil }
        XCTAssertEqual(linked.count, 1)
        XCTAssertEqual(linked.first.map { String(mixed[$0.range].characters) }, "here")
        XCTAssertEqual(linked.first?.link, URL(string: "https://example.org/a"))
    }

    /// The city is drawn by distance: every node of city.fcm lies in a square the app can place,
    /// the blocks are drawn further off than the road layers over them, and the cab has its own
    /// square's blocks and roads around it at either end of the drive.
    func testTheCityIsDrawnBySquaresNearTheCab() throws {
        let city = try manifest().city
        guard let size = city.chunkM, let drawM = city.drawM, let detailM = city.detailM else {
            return XCTFail("the scene gives the city no squares")
        }
        XCTAssertEqual(size, 1000)
        XCTAssertGreaterThan(drawM, detailM)
        XCTAssertEqual(city.chunk("chunk_0_0")?.centre, SIMD2<Double>(500, 500))
        XCTAssertEqual(city.chunk("chunk_0_0")?.detail, false)
        XCTAssertEqual(city.chunk("junctions_-3_-2")?.centre, SIMD2<Double>(-2500, -1500))
        XCTAssertEqual(city.chunk("lanes_-1_0")?.detail, true)
        XCTAssertEqual(city.chunk("wear_0_0")?.detail, true, "the road wear is a road layer")
        XCTAssertNil(city.chunk("city"))
        XCTAssertNil(city.chunk("chunk_a_1"))

        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        XCTAssertEqual(file.header.nodes.count, city.chunks)
        var blocks: [SIMD2<Double>] = [], roads: [SIMD2<Double>] = []
        for node in file.header.nodes {
            guard let square = city.chunk(node.name) else { XCTFail("a city node the app cannot place: \(node.name)"); continue }
            if square.detail { roads.append(square.centre) } else { blocks.append(square.centre) }
        }
        XCTAssertGreaterThan(blocks.count, 10)
        XCTAssertGreaterThan(roads.count, 10)
        let far = SceneryCulling(centres: blocks, chunkM: size, radius: drawM)
        let near = SceneryCulling(centres: roads, chunkM: size, radius: detailM)
        func drawn(_ culling: SceneryCulling, _ square: SIMD2<Double>, x: Double, z: Double) -> Bool? {
            guard let i = culling.centres.firstIndex(of: square) else { return nil }
            return culling.visible(x: x, z: z)[i]
        }
        let ferry = SIMD2<Double>(500, 500), marina = SIMD2<Double>(-3500, -1500)
        // on the grid by the Ferry Building: its own square's blocks and road layers, none of the Marina's 3 km off
        XCTAssertEqual(drawn(far, ferry, x: 84, z: 150), true)
        XCTAssertEqual(drawn(near, ferry, x: 84, z: 150), true)
        XCTAssertEqual(drawn(far, marina, x: 84, z: 150), false)
        XCTAssertEqual(drawn(near, marina, x: 84, z: 150), false)
        // in the Marina's square: the other way round
        XCTAssertEqual(drawn(far, marina, x: -3700, z: -1250), true)
        XCTAssertEqual(drawn(near, marina, x: -3700, z: -1250), true)
        XCTAssertEqual(drawn(near, ferry, x: -3700, z: -1250), false)
        // a street's paint and kerbs are still drawn half a kilometre ahead
        XCTAssertEqual(drawn(near, ferry, x: -400, z: 500), true, "its square's near edge is 400 m away")
        XCTAssertGreaterThanOrEqual(detailM, 400)
    }

    /// The game's road wear (export-scene.mjs, road-wear.mjs): three looks (the shader's metal by
    /// shape) that blend over one colour picture and one opacity picture, grey, which the builder
    /// reads as how see-through each texel is.
    func testTheRoadWearBlendsOverAnOpacityPicture() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        let wear = file.header.materials.filter { $0.name.hasPrefix("road-wear-") }
        XCTAssertEqual(wear.map(\.name), ["road-wear-plain", "road-wear-manhole", "road-wear-drain"])
        XCTAssertEqual(wear.map { $0.metallic ?? -1 }, [0, 0.55, 0.45])
        guard let first = wear.first else { return }
        for m in wear {
            XCTAssertEqual(m.alpha, "blend")
            XCTAssertEqual(m.wrap, "clamp")
            XCTAssertEqual(m.base, [1, 1, 1, 1])
            XCTAssertNotNil(m.opacityTex)
            XCTAssertEqual(m.opacityTex, first.opacityTex)
            XCTAssertEqual(m.baseTex, first.baseTex)
        }
        // (PNG colour types: the colour RGB with no alpha, the opacity grey)
        let colourIndex = try XCTUnwrap(first.baseTex), opacityIndex = try XCTUnwrap(first.opacityTex)
        let colour = file.imageData(colourIndex), opacity = file.imageData(opacityIndex)
        XCTAssertEqual(colour[colour.startIndex + 25], 2)
        XCTAssertEqual(opacity[opacity.startIndex + 25], 0)
        // (and the road paint's six, the green bike lane, the far double yellow, the ground's grass, the four photographed coastal lawns,
        // Golden Gate Park's six ground patches, cut out by their outline, below, and the game's three paints over its ground) every
        // other material that blends keeps one opacity for all of it
        let park = try parkReached() ? ["park-concourse", "park-park1", "park-park2", "park-park3", "park-park4", "park-valley"] : []
        XCTAssertEqual(file.header.materials.filter { $0.opacityTex != nil }.map(\.name).sorted(),
                       (["bike-lane-green", "coastal-great-meadow", "coastal-marina", "coastal-upper-fort-mason", "coastal-west", "ground-cover",
                         "ground-paint-pier-27", "ground-paint-pier-half", "ground-paint-rincon", "lane-gold", "lane-green", "lane-white",
                         "repair-paint-red", "repair-paint-white", "road-air-yellow",
                         "road-paint", "road-wear-drain", "road-wear-manhole", "road-wear-plain"] + park).sorted())
    }

    /// The asphalt's saw-cut patches (export-scene.mjs, road-patches.mjs): their own file, a node a
    /// 100 m square named for the stream, five steps of the fill's darkening, each black and see-through
    /// by its ring picture with its own mip levels (the shader's fade with the pixel's footprint), clamped
    /// (the fill reads the picture's inside end).
    func testTheRoadPatchesAreSquaresOfSeeThroughBlackWithTheirOwnLevels() throws {
        let scene = try manifest()
        let entry = try XCTUnwrap(scene.roadPatches, "the scene has no road patches: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(entry.chunkM, 100)
        XCTAssertGreaterThanOrEqual(entry.drawM, 40, "the shader shows a patch up to a few tens of metres off")
        XCTAssertEqual(entry.chunkCentre("patches:-76_26") ?? .zero, SIMD2<Double>(-7550, 2650))
        XCTAssertNil(entry.chunkCentre("scenery:-76_26"))
        XCTAssertNil(entry.chunkCentre("patches:-76"))
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(entry.file))
        XCTAssertEqual(file.header.materials.map(\.name), (0..<5).map { "road-patch-\($0)" })
        for m in file.header.materials {
            XCTAssertEqual(m.alpha, "blend")
            XCTAssertEqual(m.wrap, "clamp")
            XCTAssertEqual(m.base, [0, 0, 0, 1])
            XCTAssertNotNil(m.opacityTex)
            XCTAssertEqual(m.opacityMips?.count, 4, "16 by 16 down to 1 by 1")
        }
        var triangles = 0
        for node in file.header.nodes {
            let centre = try XCTUnwrap(entry.chunkCentre(node.name), node.name)
            XCTAssertEqual(node.parent, -1)
            for part in node.parts {
                triangles += part.indexCount / 3
                // (a triangle is the square's by its middle: a patch's fan reaches a few metres past it)
                XCTAssertLessThan(Double(part.min[0]), centre.x + entry.chunkM / 2)
                XCTAssertGreaterThan(Double(part.max[0]), centre.x - entry.chunkM / 2)
                XCTAssertGreaterThan(Double(part.min[0]), centre.x - entry.chunkM / 2 - 5)
                XCTAssertLessThan(Double(part.max[2]), centre.y + entry.chunkM / 2 + 5)
            }
        }
        XCTAssertEqual(triangles, entry.triangles)
        XCTAssertGreaterThan(entry.patches, 1000)
    }

    /// The game's paints over its ground (capture-ground-edits.mjs, ground-edits.mjs paintPart): Pier ½'s
    /// panels, Pier 27's plaza and Rincon's pavers, each its own picture (a JPEG) cut out at half by how much
    /// the game paints (a grey picture), clamped; the record names the places the game cuts its ground away.
    func testTheGamesPaintsOverItsGroundAreCutOut() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        let paints = file.header.materials.filter { $0.name.hasPrefix("ground-paint-") }
        let names: [String] = paints.map(\.name).sorted()
        XCTAssertEqual(names, ["ground-paint-pier-27", "ground-paint-pier-half", "ground-paint-rincon"])
        for m in paints {
            XCTAssertEqual(m.alpha, "mask", m.name)
            let cutoff: Float = try XCTUnwrap(m.cutoff, m.name)
            XCTAssertEqual(cutoff, 0.5, accuracy: 1e-6)
            XCTAssertEqual(m.wrap, "clamp", m.name)
            XCTAssertNotNil(m.baseTex, m.name)
            XCTAssertNotNil(m.opacityTex, m.name)
        }
    }

    /// Golden Gate Park's ground along the park ride (capture-park-ground.mjs, export-scene.mjs parkPart):
    /// each of the game's six patches in its own material, its atlas (a JPEG) cut out by its outline (a
    /// grey picture) at the game's alpha test, 0.18, and lit as the game lights it (roughness 1).
    func testTheParksGroundIsCutOutByItsOutline() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        let park = file.header.materials.filter { $0.name.hasPrefix("park-") && !$0.name.hasPrefix("park-edge-") }
        // (none when the drive reaches no part of the park: parkReached)
        guard try parkReached() else { XCTAssertEqual(park.map(\.name), []); return }
        XCTAssertEqual(park.map(\.name).sorted(), ["park-concourse", "park-park1", "park-park2", "park-park3", "park-park4", "park-valley"])
        for m in park {
            XCTAssertEqual(m.alpha, "mask", m.name)
            XCTAssertEqual(try XCTUnwrap(m.cutoff, m.name), 0.18, accuracy: 1e-6)
            XCTAssertEqual(m.wrap, "clamp", m.name)
            XCTAssertEqual(m.roughness, 1, m.name)
            let colour = file.imageData(try XCTUnwrap(m.baseTex, m.name)), opacity = file.imageData(try XCTUnwrap(m.opacityTex, m.name))
            // (a JPEG's start, and a grey PNG's colour type)
            XCTAssertEqual(Array(colour.prefix(2)), [0xFF, 0xD8], m.name)
            XCTAssertEqual(opacity[opacity.startIndex + 25], 0, m.name)
        }
        let used = Set(file.header.nodes.flatMap { $0.parts.map(\.material) })
        for m in park { XCTAssertTrue(used.contains(try XCTUnwrap(file.header.materials.firstIndex { $0.name == m.name })), "\(m.name) is drawn") }
    }

    /// Golden Gate Park's edges as the game dresses them (park-edges.mjs runs its kerbs.js): the drives'
    /// shoulders in the city, the strips' walks and the verges behind them in the side kerbs' chunks,
    /// each family opaque over its own colour picture (capture-park-ground.mjs), and no strip of plain
    /// concrete left under a dressed walk.
    func testTheParksEdgesAreDrawnInTheirOwnPictures() throws {
        let scene = try manifest()
        let city = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.city.file))
        let sides = try XCTUnwrap(scene.sideCurbs, "the scene has no side kerbs: run node visionos/tools/export-scene.mjs")
        let kerbs = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(sides.file))
        // (none when the drive reaches no part of the park: parkReached)
        guard try parkReached() else {
            XCTAssertEqual((city.header.materials + kerbs.header.materials).map(\.name).filter { $0.hasPrefix("park-edge-") }, [])
            return
        }
        for (file, names) in [(city, ["park-edge-shoulders"]), (kerbs, ["park-edge-walks", "park-edge-verges"])] {
            for name in names {
                let index = try XCTUnwrap(file.header.materials.firstIndex { $0.name == name }, name)
                let m = file.header.materials[index]
                XCTAssertNil(m.alpha, name)
                XCTAssertNil(m.opacityTex, name)
                XCTAssertEqual(m.wrap, "clamp", name)
                XCTAssertEqual(try XCTUnwrap(m.roughness, name), name == "park-edge-walks" ? 0.88 : 1, accuracy: 1e-6, name)
                XCTAssertEqual(Array(file.imageData(try XCTUnwrap(m.baseTex, name)).prefix(2)), [0xFF, 0xD8], name)
                let parts = file.header.nodes.flatMap(\.parts).filter { $0.material == index }
                XCTAssertFalse(parts.isEmpty, "\(name) is drawn")
                for part in parts {
                    let uvs = try XCTUnwrap(file.uvs(part), name)
                    XCTAssertTrue(uvs.allSatisfy { (0...1).contains($0.x) && (0...1).contains($0.y) }, "\(name) reads inside its picture")
                }
            }
        }
        // (a chunk with dressed strips draws the walk and the verge with them)
        let walks = try XCTUnwrap(kerbs.header.materials.firstIndex { $0.name == "park-edge-walks" }), verges = try XCTUnwrap(kerbs.header.materials.firstIndex { $0.name == "park-edge-verges" })
        for node in kerbs.header.nodes where node.parts.contains(where: { $0.material == walks }) {
            XCTAssertTrue(node.parts.contains { $0.material == verges }, node.name)
        }
    }

    /// The street repairs' green bike lanes along the Embarcadero (export-scene.mjs, green-lane.mjs):
    /// one look that blends over its own colour picture and opacity picture (grey), in the `bike`
    /// layer with the repairs' white lines and red kerbs, which wear the road paint's film.
    func testTheGreenBikeLanesBlendOverTheirOwnPictures() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        let materials = file.header.materials
        let green = try XCTUnwrap(materials.firstIndex { $0.name == "bike-lane-green" })
        let m = materials[green]
        XCTAssertEqual(m.alpha, "blend")
        XCTAssertEqual(m.wrap, "clamp")
        XCTAssertEqual(m.base, [1, 1, 1, 1])
        XCTAssertEqual(m.roughness ?? -1, 0.78, accuracy: 1e-6)
        let colour = file.imageData(try XCTUnwrap(m.baseTex)), opacity = file.imageData(try XCTUnwrap(m.opacityTex))
        XCTAssertEqual(colour[colour.startIndex + 25], 2, "the colour RGB with no alpha")
        XCTAssertEqual(opacity[opacity.startIndex + 25], 0, "the opacity grey")
        let film = try XCTUnwrap(materials.first { $0.name == "road-paint" })
        let lines = materials.enumerated().filter { $0.element.name.hasPrefix("repair-paint-") }
        XCTAssertEqual(lines.map(\.element.name), ["repair-paint-white", "repair-paint-red"])
        for (_, l) in lines {
            XCTAssertEqual(l.alpha, "blend")
            XCTAssertEqual(l.base.last ?? 0, 0.94, accuracy: 1e-6, l.name)
            XCTAssertEqual(l.opacityTex, film.opacityTex)
            XCTAssertEqual(l.baseTex, film.baseTex)
        }
        let mine = Set([green] + lines.map(\.offset))
        var triangles = 0
        for node in file.header.nodes {
            for part in node.parts where mine.contains(part.material) {
                XCTAssertTrue(node.name.hasPrefix("bike_"), node.name)
                XCTAssertNotNil(part.uvs, node.name)
                if part.material == green { triangles += part.indexCount / 3 } else { XCTAssertNotNil(part.tangents, node.name) }
            }
        }
        // (the game's stripes: scene.json city.bikeLane.stripes, which tests/green-lane.spec-node.mjs counts from paint.mjs as the game lays them)
        let raw = try JSONSerialization.jsonObject(with: Data(contentsOf: Paths.scene.appendingPathComponent("scene.json"))) as? [String: Any]
        let stripes = try XCTUnwrap(((raw?["city"] as? [String: Any])?["bikeLane"] as? [String: Any])?["stripes"] as? Int)
        XCTAssertEqual(stripes, 934)
        XCTAssertEqual(triangles, 2 * stripes, "a quad a stripe, as the game's green mesh")
    }

    /// The game's worn road paint (capture-road-paint.mjs, export-scene.mjs wornPaintPart): the lane
    /// stripes (white, gold and the 1800 Montgomery bike lane's green), see-through at .92 as
    /// markings.js and the game's other lane paint paint them, and the junctions' bars, over the
    /// paint film's colour, its levels' opacity atlas (grey), its relief and its finish, one set of
    /// pictures for all three; every part that wears them carries tangents for the relief.
    func testTheRoadPaintIsWornOverTheGamesFilm() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        let paints = file.header.materials.enumerated().filter { ["road-paint", "lane-white", "lane-gold", "lane-green"].contains($0.element.name) }
        XCTAssertEqual(paints.map(\.element.name), ["road-paint", "lane-white", "lane-gold", "lane-green"])
        guard let first = paints.first?.element else { return }
        for (_, m) in paints {
            XCTAssertEqual(m.alpha, "blend", m.name)
            XCTAssertEqual(m.base.count, 4, m.name)
            XCTAssertEqual(m.base.last ?? 0, m.name == "road-paint" ? 1 : 0.92, accuracy: 1e-6, m.name)
            XCTAssertNotNil(m.opacityTex, m.name)
            XCTAssertNotNil(m.normalTex, m.name)
            XCTAssertEqual(m.opacityTex, first.opacityTex)
            XCTAssertEqual(m.baseTex, first.baseTex)
            XCTAssertEqual(m.normalTex, first.normalTex)
            XCTAssertEqual(m.mrTex, first.mrTex)
            XCTAssertEqual(m.occlusionTex, first.mrTex)
            XCTAssertEqual(m.opacityMips, first.opacityMips, m.name)
        }
        // (the opacity's own mip levels 1 to 8, each half the one before: the game's far fade, which
        // the app reads in place of the levels RealityKit would average)
        let mips = try XCTUnwrap(first.opacityMips)
        XCTAssertEqual(mips.count, 8)
        func side(_ index: Int) -> Int { let d = file.imageData(index); return d[(d.startIndex + 16)..<(d.startIndex + 20)].reduce(0) { $0 << 8 | Int($1) } }
        let top = side(try XCTUnwrap(first.opacityTex))
        XCTAssertEqual(top, 1024)
        for (i, mip) in mips.enumerated() { XCTAssertEqual(side(mip), top >> (i + 1), "level \(i + 1)") }
        let opacity = file.imageData(try XCTUnwrap(first.opacityTex)), colour = file.imageData(try XCTUnwrap(first.baseTex))
        XCTAssertEqual(opacity[opacity.startIndex + 25], 0, "the opacity atlas is grey")
        XCTAssertEqual(colour[colour.startIndex + 25], 2, "the colour RGB with no alpha")
        let worn = Set(paints.map(\.offset))
        var parts = 0
        for node in file.header.nodes {
            for part in node.parts where worn.contains(part.material) {
                parts += 1
                XCTAssertNotNil(part.uvs, node.name)
                XCTAssertNotNil(part.tangents, node.name)
            }
        }
        XCTAssertGreaterThan(parts, 10)
    }

    /// The game's far double yellow (road-air.mjs, city-air/shaders.js ROAD_AIR): the two lines as
    /// see-through yellow bands over a grey opacity picture 4 by 128 whose own mip levels, down to
    /// one texel, hold their fade-in with distance, in the city's `air` layer.
    func testTheFarDoubleYellowFadesInByItsOwnMipLevels() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        let index = try XCTUnwrap(file.header.materials.firstIndex { $0.name == "road-air-yellow" })
        let m = file.header.materials[index]
        XCTAssertEqual(m.alpha, "blend")
        XCTAssertEqual(m.base.count, 4)
        for (k, v) in [0.62, 0.42, 0.07, 1].enumerated() { XCTAssertEqual(Double(m.base[k]), v, accuracy: 1e-6) }
        XCTAssertNil(m.baseTex)
        func number(_ data: Data, _ at: Int) -> Int {
            var n = 0
            for k in 0..<4 { n = n << 8 | Int(data[data.startIndex + at + k]) }
            return n
        }
        let top = file.imageData(try XCTUnwrap(m.opacityTex))
        XCTAssertEqual(number(top, 16), 4)
        XCTAssertEqual(number(top, 20), 128)
        XCTAssertEqual(top[top.startIndex + 25], 0, "grey")
        let mips = try XCTUnwrap(m.opacityMips)
        XCTAssertEqual(mips.count, 7)
        for (i, mip) in mips.enumerated() {
            let data = file.imageData(mip)
            XCTAssertEqual(number(data, 16), max(1, 4 >> (i + 1)), "level \(i + 1)")
            XCTAssertEqual(number(data, 20), 128 >> (i + 1), "level \(i + 1)")
        }
        var parts = 0
        for node in file.header.nodes {
            for part in node.parts where part.material == index {
                parts += 1
                XCTAssertTrue(node.name.hasPrefix("air_"), node.name)
                XCTAssertNotNil(part.uvs, node.name)
            }
        }
        XCTAssertGreaterThan(parts, 3)
        XCTAssertEqual(city.chunk("air_0_0")?.detail, true, "a road layer, drawn within detailM")
    }

    /// The game's darker far asphalt (road-air.mjs darkPictures, city-air/shaders.js ROAD_AIR): the
    /// tiles' own road ribbons wear the asphalt scan with its own smaller levels made darker the
    /// farther each stands for, colour pictures 512 by 512 down to one texel, so the far road darkens
    /// as the game's does with no extra geometry.
    func testTheFarAsphaltDarkensByTheRoadPicturesOwnMipLevels() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        func number(_ data: Data, _ at: Int) -> Int {
            var n = 0
            for k in 0..<4 { n = n << 8 | Int(data[data.startIndex + at + k]) }
            return n
        }
        var air = Set<Int>()
        for (index, m) in file.header.materials.enumerated() {
            guard let mips = m.baseMips else { continue }
            air.insert(index)
            XCTAssertTrue(m.name.hasPrefix("road-") && m.name.hasSuffix("-air"), m.name)
            XCTAssertNil(m.opacityMips, m.name)
            let top = file.imageData(try XCTUnwrap(m.baseTex, m.name))
            XCTAssertEqual(number(top, 16), 1024, m.name)
            XCTAssertEqual(mips.count, 10, m.name)
            for (i, mip) in mips.enumerated() {
                let data = file.imageData(mip)
                XCTAssertEqual(number(data, 16), 512 >> i, "\(m.name) level \(i + 1)")
                XCTAssertEqual(number(data, 20), 512 >> i, "\(m.name) level \(i + 1)")
                XCTAssertEqual(data[data.startIndex + 25], 2, "\(m.name) level \(i + 1): colour, no opacity")
            }
            if let plain = file.header.materials.first(where: { $0.name == String(m.name.dropLast(4)) }) {
                XCTAssertNil(plain.baseMips, plain.name)
                XCTAssertEqual(plain.baseTex, m.baseTex, m.name)
                XCTAssertEqual(plain.base, m.base, m.name)
            }
        }
        XCTAssertGreaterThanOrEqual(air.count, 4)
        var parts = 0
        for node in file.header.nodes {
            for part in node.parts where air.contains(part.material) {
                parts += 1
                XCTAssertTrue(node.name.hasPrefix("chunk_"), node.name)
                XCTAssertNotNil(part.uvs, node.name)
            }
        }
        XCTAssertGreaterThan(parts, 10)
    }

    /// The city's walls wear the game's facades (capture-facades.mjs): each look's colour, glow,
    /// roughness-metal and normal pictures, the glow at its peak, the tint at or under one.
    func testTheWallsWearTheGamesFacadePictures() throws {
        let city = try manifest().city
        let file = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(city.file))
        let facades = file.header.materials.filter { $0.name.hasPrefix("facade-") }
        XCTAssertGreaterThan(facades.count, 20)
        XCTAssertFalse(file.header.materials.contains { $0.name.hasPrefix("wall-") }, "every wall wears a facade")
        for m in facades {
            let colour = try XCTUnwrap(m.baseTex, m.name), mr = try XCTUnwrap(m.mrTex, m.name)
            let normal = try XCTUnwrap(m.normalTex, m.name), glow = try XCTUnwrap(m.emissiveTex, m.name)
            XCTAssertEqual(Set([colour, mr, normal, glow]).count, 4, m.name)
            XCTAssertEqual(m.roughness ?? -1, 1, m.name); XCTAssertEqual(m.metallic ?? -1, 1, m.name)
            for k in 0..<3 { XCTAssertTrue(m.base[k] > 0 && m.base[k] <= 1, m.name) }
            let peak = try XCTUnwrap(m.emissive, m.name)
            XCTAssertEqual(peak.count, 3)
            XCTAssertTrue(peak[0] > 0.02 && peak[0] < 0.5 && peak[0] == peak[1] && peak[1] == peak[2], m.name)
            // (every picture RGB with no alpha: PNG colour type 2)
            for index in [colour, mr, normal, glow] {
                let data = file.imageData(index)
                XCTAssertEqual(data[data.startIndex + 25], 2, m.name)
            }
        }
        // the parts that wear them carry tangents, for the normal pictures
        let indices = Set(file.header.materials.indices.filter { file.header.materials[$0].name.hasPrefix("facade-") })
        var parts = 0
        for node in file.header.nodes { for part in node.parts where indices.contains(part.material) { XCTAssertNotNil(part.tangents); parts += 1 } }
        XCTAssertGreaterThan(parts, 100)
    }

    #if canImport(RealityKit)
    /// RealityKit needs a working Metal device: hosted Intel Mac VMs crash inside it (signal 8), so
    /// that job sets FOGCITY_SKIP_REALITYKIT and leaves these to the Apple silicon job.
    func requireRealityKit() throws {
        if ProcessInfo.processInfo.environment["FOGCITY_SKIP_REALITYKIT"] != nil { throw XCTSkip("RealityKit skipped on this host (FOGCITY_SKIP_REALITYKIT)") }
        if MTLCreateSystemDefaultDevice() == nil { throw XCTSkip("no Metal device") }
    }

    @MainActor
    func testRealityKitBuildsTheCabAndTheFerryBuilding() throws {
        try requireRealityKit()
        let scene = try manifest()
        let builder = FCMeshBuilder()
        let cabFile = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.cab.file))
        let cab = try builder.entity(for: cabFile, name: "cab")
        for name in ["steering_wheel", "wheel_FL", "wheel_RR", "body"] { XCTAssertNotNil(cab.findEntity(named: name), name) }
        // (the cab's glass and rear lens cover write no depth, as the game draws them: the glass
        // never hides the road's paint behind it, whatever order RealityKit draws them in)
        let looks = try builder.materials(for: cabFile)
        XCTAssertTrue(cabFile.header.materials.contains { $0.name == "glass" && $0.depthWrite == false })
        for (i, m) in cabFile.header.materials.enumerated() {
            guard let pbr = looks[i] as? PhysicallyBasedMaterial else { continue }
            XCTAssertEqual(pbr.writesDepth, m.depthWrite != false, m.name)
        }
        // (and an unlit one: the race's arrows write none either, as waypoints-view.js draws them)
        let arrowsFile = try FCMeshFile(contentsOf: Paths.scene.appendingPathComponent("race-arrows.fcm"))
        let arrowLooks = try builder.materials(for: arrowsFile)
        XCTAssertTrue(arrowsFile.header.materials.contains { $0.depthWrite == false })
        for (i, m) in arrowsFile.header.materials.enumerated() {
            guard let plain = arrowLooks[i] as? UnlitMaterial else { continue }
            XCTAssertEqual(plain.writesDepth, m.depthWrite != false, m.name)
        }
        guard let ferry = scene.landmarks.first(where: { $0.id == "ferry-building" }) else { return XCTFail("no Ferry Building") }
        let building = try builder.entity(for: FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(ferry.file)), name: ferry.id)
        let bounds = building.visualBounds(relativeTo: nil)
        XCTAssertGreaterThan(bounds.extents.y, 20, "the clock tower stands")
        print("RealityKit built \(builder.stats.meshes) meshes, \(builder.stats.materials) materials, \(builder.stats.textures) textures, \(builder.stats.triangles) triangles")
    }

    @MainActor
    func testRealityKitBuildsTheCity() throws {
        try requireRealityKit()
        let scene = try manifest()
        let builder = FCMeshBuilder()
        let t0 = Date()
        let city = try builder.entity(for: FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.city.file)), name: "city")
        print("city: \(city.children.count) chunks, \(builder.stats.triangles) triangles, \(builder.stats.materials) materials in \(String(format: "%.2f", Date().timeIntervalSince(t0))) s")
        XCTAssertEqual(city.children.count, scene.city.chunks)
    }

    @MainActor
    func testRealityKitBuildsTheStreetcar() throws {
        try requireRealityKit()
        let scene = try XCTUnwrap(try manifest().streetcars)
        let builder = FCMeshBuilder()
        let car = try builder.entity(for: FCMeshFile(contentsOf: Paths.scene.appendingPathComponent(scene.file)), name: "streetcar")
        for name in ["body", "cabin", "door"] + scene.sign.nodes.values.sorted() { XCTAssertNotNil(car.findEntity(named: name), name) }
        let bounds = try XCTUnwrap(car.findEntity(named: "body")).visualBounds(relativeTo: nil)
        XCTAssertEqual(bounds.extents.x, 2.74, accuracy: 0.3, "the car's width")
        XCTAssertGreaterThan(bounds.extents.z, 14, "and its length")
        print("streetcar: \(builder.stats.meshes) meshes, \(builder.stats.triangles) triangles, \(builder.stats.textures) textures")
    }
    #endif
}
