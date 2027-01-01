import XCTest
import simd
@testable import FogCityDriveKit
#if canImport(RealityKit)
import RealityKit
import Metal
#endif

/// The street scenery captured from the running web game (node visionos/tools/capture-scenery.mjs):
/// the pack reads whole, matches its manifest, its images decode as the app decodes them, only the
/// chunks near the cab are drawn, and RealityKit builds it.
final class SceneryTests: XCTestCase {
    static let dir = Paths.visionos.appendingPathComponent("FogCityVision/Resources/Scenery/embarcadero")

    func manifest() throws -> SceneryManifest {
        try SceneryManifest.load(Self.dir.appendingPathComponent("scenery.json"))
    }

    func pack(_ m: SceneryManifest) throws -> FCMeshFile {
        let url = Self.dir.appendingPathComponent(m.file)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw XCTSkip("scenery.fcm is not captured on this machine (node visionos/tools/capture-scenery.mjs; CI captures it in the Node job)")
        }
        return try FCMeshFile(contentsOf: url)
    }

    func testTheManifestDescribesTheSlicesScenery() throws {
        let m = try manifest()
        XCTAssertEqual(m.format, "fog-city-vision-scenery")
        XCTAssertEqual(m.formatVersion, 11, "the pack names the props, the street's furnishings and the kerb cars it draws and holds them under their chunks, the buildings the game hides for its own models, the street trees the cab can come near, tree by tree, with their near and close-up models, the Marina trail's paint, the streets of the held time trials, Golden Gate Park's trees near the ways at the groves' levels, the street furniture kit's bins, benches and racks, and the buildings' relief in nodes of its own drawn near the cab")
        let relief = try XCTUnwrap(m.relief, "a pack of Dec 30 2026 or later holds the buildings' relief apart")
        XCTAssertEqual(relief.nearM, 140, "the game's BUILDING_DETAIL_RADIUS: it details the buildings within 140 m of its camera")
        XCTAssertGreaterThan(relief.nodes, 30)
        XCTAssertGreaterThan(relief.triangles, 0)
        XCTAssertEqual(m.slice.id, "embarcadero")
        XCTAssertEqual(m.slice.id, try SliceData.load(Paths.slice).sliceId, "captured for the slice the app drives")
        XCTAssertEqual(m.slice.corridor.count, 16)
        XCTAssertTrue(m.capture.complete, "a whole-route capture")
        XCTAssertEqual(m.chunkCentre("scenery:0_1"), SIMD2(m.capture.chunkM / 2, m.capture.chunkM * 1.5))
        XCTAssertEqual(m.chunkCentre("scenery:-2_-3"), SIMD2(-1.5 * m.capture.chunkM, -2.5 * m.capture.chunkM))
        XCTAssertNil(m.chunkCentre("city"))
        // the chunks of the far street trees alone (capture-scenery.mjs FAR_TREES_M), which -farTrees NO leaves out
        let far = try XCTUnwrap(m.farTreeChunks, "a pack of Dec 17 2026 or later names its far trees' chunks")
        XCTAssertFalse(far.isEmpty)
        for name in far { XCTAssertNotNil(m.chunkCentre(name), name) }
    }

    @MainActor
    func testThePackReadsWholeAndMatchesItsManifest() throws {
        let m = try manifest()
        let file = try pack(m)
        XCTAssertEqual(file.header.uvOrigin, "bottom-left")
        let under = (m.props?.nodes ?? 0) + (m.kerbCars?.nodes ?? 0) + (m.nearTrees?.nodes ?? 0) + (m.relief?.nodes ?? 0)
        XCTAssertEqual(file.header.nodes.count, m.chunks + under, "the chunks, and under some the parts that hold props and furnishings, those that hold kerb cars, those that hold the street trees the cab comes near and those of the buildings' relief")
        XCTAssertEqual(file.header.materials.count, m.materials)
        XCTAssertEqual(file.header.images.count, m.images)
        XCTAssertEqual(file.triangleCount, m.triangles)
        var chunks = 0
        for (i, node) in file.header.nodes.enumerated() {
            if m.chunkCentre(node.name) != nil {
                chunks += 1
                XCTAssertEqual(node.parent, -1, node.name)
                XCTAssertTrue(node.held.isEmpty, node.name)
            } else {
                // the node of a chunk's props, or of its kerb cars, hangs from its chunk, which comes before it
                XCTAssertTrue(node.parent >= 0 && node.parent < i, node.name)
                if node.parent >= 0, node.parent < i {
                    let chunk = file.header.nodes[node.parent].name
                    XCTAssertTrue([chunk + ":props", chunk + ":kerb", chunk + SceneryManifest.courseKerbSuffix, chunk + ":trees", chunk + SceneryManifest.reliefSuffix].contains(node.name), node.name)
                }
                // (the relief holds nothing to lift out: it is drawn near the cab, or not at all)
                let relief = node.name.hasSuffix(SceneryManifest.reliefSuffix)
                XCTAssertEqual(node.held.isEmpty, relief, node.name)
                XCTAssertFalse(node.parts.isEmpty, node.name)
            }
            XCTAssertEqual(node.matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], "\(node.name): in the game's own frame")
            for part in node.parts {
                XCTAssertLessThan(part.material, file.header.materials.count)
                let positions = file.positions(part), indices = file.indices(part)
                XCTAssertEqual(indices.count % 3, 0)
                XCTAssertLessThan(Int(indices.max() ?? 0), positions.count)
                XCTAssertTrue(positions.allSatisfy { $0.x.isFinite && $0.y.isFinite && $0.z.isFinite })
            }
        }
        XCTAssertEqual(chunks, m.chunks)
        for (i, image) in file.header.images.enumerated() {
            XCTAssertNotNil(FCMeshBuilder.decode(file.imageData(i)), "image \(i) (\(image.mime)) decodes through ImageIO")
        }
    }

    /// The pack says which of the slice's trees, signal poles and signs it draws as the game does
    /// (the app leaves those stand-ins out), and each chunk says which of its triangles are whose.
    func testThePackSaysWhichPropsItDrawsAndWhereTheyAre() throws {
        let m = try manifest()
        let props = try XCTUnwrap(m.props, "captured with the game's props picked out")
        let slice = try SliceData.load(Paths.slice)
        let ids = Set(slice.props.map(\.id))
        XCTAssertEqual(Set(props.drawn).count, props.drawn.count, "each once")
        XCTAssertEqual(m.drawnProps, Set(props.drawn))
        XCTAssertTrue(m.drawnProps.isSubset(of: ids), "the slice's own props")
        XCTAssertGreaterThan(props.drawn.count, 600, "the props within reach of the road")
        XCTAssertLessThan(props.drawn.count, ids.count, "beyond the capture's reach the app draws its stand-ins")
        XCTAssertGreaterThan(props.liftable, 600, "and the taxi can knock them over")
        XCTAssertLessThanOrEqual(props.liftable, props.drawn.count)
        XCTAssertGreaterThan(props.nodes, 30)
        XCTAssertLessThanOrEqual(props.nodes, m.chunks)
        for kind in ["tree:", "sig:", "stop:", "corner:", "curb:"] {
            XCTAssertTrue(props.drawn.contains { $0.hasPrefix(kind) }, "\(kind) props among them")
        }

        // (the street's lamp posts, bins, benches and racks are held the same way, under their own names)
        let street = try XCTUnwrap(m.furnishings, "captured with the street's furnishings named")
        let kitIDs: [String] = (street.kit ?? []).map { $0.id }
        XCTAssertGreaterThan(kitIDs.count, 5, "the street furniture kit's benches, bins and racks by the course")
        for id in kitIDs { XCTAssertTrue(id.hasPrefix("kit:"), "\(id): named by the kit's knock key") }
        // (and Jefferson Street's crab stands, held as furnishings: FurnishingsTests)
        let jeffersonIDs: [String] = (street.jefferson ?? []).map(\.id)
        // (and the Ferry Plaza market's stall parts, each held under its knock key)
        let marketIDs: [String] = (street.market ?? []).map(\.id)
        // (and the bike-share stations' bikes and rows of docks, each held under its knock key)
        let bikeIDs: [String] = (street.bikeShare ?? []).map(\.id)
        // (and the café patios' sets, each held under its knock key)
        let patioIDs: [String] = (street.patio ?? []).map(\.id)
        var furnishingIDs: [String] = street.lamps.map(\.id)
        furnishingIDs += street.knockables.map(\.id)
        for ids in [kitIDs, jeffersonIDs, marketIDs, bikeIDs, patioIDs] { furnishingIDs += ids }
        let furnishings = Set(furnishingIDs)
        let file = try pack(m)
        var liftable = 0, triangles = 0, holders = 0, furnished = 0, furnishedTriangles = 0
        var seen = Set<String>(), kinds = Set<String>()
        // (the kerb cars' nodes hold cars alone: KerbTests; a trees node holds the street trees the cab
        // comes near, the slice's tree props among them, the others under their places, and Golden Gate
        // Park's under theirs, `grove@x,z`: NearTreesTests, GroveTreesTests)
        for node in file.header.nodes where !node.held.isEmpty && (node.name.hasSuffix(":props") || TreeRows.isTrees(node.name)) {
            if node.name.hasSuffix(":props") { holders += 1 }
            guard node.parent >= 0, node.parent < file.header.nodes.count, let centre = m.chunkCentre(file.header.nodes[node.parent].name) else {
                XCTFail("\(node.name) is not under a chunk")
                continue
            }
            for held in node.held {
                if held.id.hasPrefix("tree@") || held.id.hasPrefix("grove@") {
                    XCTAssertTrue(TreeRows.isTrees(node.name), "\(held.id): a tree that is no prop is held among the street trees")
                    XCTAssertTrue(seen.insert(held.id).inserted, "\(held.id) is held once")
                    continue
                }
                if TreeRows.isTrees(node.name) { XCTAssertTrue(held.id.hasPrefix("tree:"), "\(node.name) holds street trees alone") }
                if furnishings.contains(held.id) {
                    furnished += 1
                    furnishedTriangles += held.triangles
                } else {
                    liftable += 1
                    triangles += held.triangles
                    kinds.insert(String(held.id.prefix(while: { $0 != ":" })))
                    XCTAssertTrue(m.drawnProps.contains(held.id), "\(held.id) is one the pack draws")
                }
                XCTAssertTrue(seen.insert(held.id).inserted, "\(held.id) is held once")
                // in the chunk its foot stands in
                XCTAssertEqual(held.foot.count, 3, held.id)
                XCTAssertLessThanOrEqual(abs(Double(held.footPoint.x) - centre.x), m.capture.chunkM / 2 + 0.001, held.id)
                XCTAssertLessThanOrEqual(abs(Double(held.footPoint.z) - centre.y), m.capture.chunkM / 2 + 0.001, held.id)
                XCTAssertGreaterThan(held.triangles, 0, held.id)
                for r in held.ranges {
                    guard r.count == 3, r[0] >= 0, r[0] < node.parts.count else { XCTFail("\(held.id): \(r)"); continue }
                    let first = r[1], count = r[2]
                    XCTAssertTrue(first >= 0 && first % 3 == 0, "\(held.id): whole triangles of part \(r[0])")
                    XCTAssertTrue(count > 0 && count % 3 == 0, "\(held.id): whole triangles of part \(r[0])")
                    XCTAssertLessThanOrEqual(first + count, node.parts[r[0]].indexCount, "\(held.id): inside part \(r[0])")
                }
                // its triangles, lifted out: all of them, about its foot, the size of a pole, a sign or a tree
                let pieces = file.pieces(of: held, in: node)
                XCTAssertEqual(pieces.map(\.part), held.parts, held.id)
                XCTAssertEqual(pieces.reduce(0) { $0 + $1.indices.count / 3 }, held.triangles, held.id)
                for piece in pieces {
                    XCTAssertEqual(piece.normals.count, piece.positions.count)
                    XCTAssertEqual(piece.uvs?.count ?? piece.positions.count, piece.positions.count)
                    XCTAssertEqual(piece.tangents?.count ?? piece.positions.count, piece.positions.count)
                    XCTAssertEqual(piece.uvs == nil, node.parts[piece.part].uvs == nil)
                    XCTAssertLessThan(Int(piece.indices.max() ?? 0), piece.positions.count)
                    XCTAssertLessThanOrEqual(piece.positions.count, piece.indices.count, "only the corners it uses")
                    var reach: Float = 0, low: Float = 0, high: Float = 0
                    for p in piece.positions {
                        reach = max(reach, abs(p.x), abs(p.z))
                        low = min(low, p.y)
                        high = max(high, p.y)
                    }
                    XCTAssertLessThan(reach, 20, held.id)
                    XCTAssertGreaterThan(low, -3, held.id)
                    XCTAssertLessThan(high, 45, held.id)
                    if furnishings.contains(held.id) { XCTAssertLessThan(high, 16, "\(held.id): a lamp post at the most") }
                }
            }
        }
        XCTAssertEqual(holders, props.nodes)
        XCTAssertEqual(liftable, props.liftable)
        XCTAssertEqual(triangles, props.triangles)
        XCTAssertEqual(kinds, ["tree", "sig", "stop", "corner", "curb"], "every kind of prop can be knocked over")
        XCTAssertEqual(furnished, street.liftable, "every lamp post, bin, bench and rack can be lifted out of its chunk")
        XCTAssertEqual(furnishedTriangles, street.triangles)
    }

    /// Lifting a prop out of the mesh that holds it takes exactly its triangles, corner for corner
    /// as the mesh has them, and the mesh keeps the rest; a new drive stands everything up again.
    func testAPropLiftedOutOfItsMeshLeavesTheRestOfIt() throws {
        let m = try manifest()
        let file = try pack(m)
        var props = SceneryProps(nodes: file.header.nodes)
        let placed = m.nearTrees?.trees.filter { $0.id.hasPrefix("tree@") }.count ?? 0
        let groves = m.nearTrees?.groves?.trees.count ?? 0
        let liftable = m.props?.liftable ?? 0
        let furnished = m.furnishings?.liftable ?? 0
        let kerbCars = m.kerbCars?.cars.count ?? 0
        let held = liftable + furnished + kerbCars
        // (none since Dec 29: the ride after the race goes to Fort Point, not through Golden Gate Park)
        if m.nearTrees?.groves != nil { XCTAssertGreaterThan(groves, 1000, "the park's trees near the ways") }
        XCTAssertEqual(props.count, held + placed + groves, "the props, the street's lamp posts and light furniture, the kerb cars, the street trees beside the ways that are no props, and the park's trees")
        XCTAssertNil(props.standing("tree:not-one"))
        XCTAssertFalse(props.knock("tree:not-one"))
        // (every fifth of the nodes that hold two props or more)
        let holders = file.header.nodes.enumerated().filter { $0.element.held.count >= 2 }
        XCTAssertGreaterThan(holders.count, 20)
        var checked = 0
        for (n, holder) in holders.enumerated() where n % 5 == 0 {
            let i = holder.offset, node = holder.element
            checked += 1
            let a = node.held[0], b = node.held[node.held.count - 1]
            let place = try XCTUnwrap(props.standing(a.id))
            XCTAssertEqual(place.node, i)
            XCTAssertTrue(props.gone(from: i).isEmpty)

            // a's pieces are the mesh's own corners, in the mesh's order, measured from a's foot
            let pieces = file.pieces(of: a, in: node)
            for piece in pieces {
                let part = node.parts[piece.part]
                let positions = file.positions(part), normals = file.normals(part), uvs = file.uvs(part), indices = file.indices(part)
                var k = 0
                for s in a.stretches(inPart: piece.part) {
                    for at in s[0]..<(s[0] + s[1]) {
                        let v = Int(indices[at]), w = Int(piece.indices[k])
                        XCTAssertEqual(piece.positions[w], positions[v] - a.footPoint)
                        XCTAssertEqual(piece.normals[w], normals[v])
                        if let uvs { XCTAssertEqual(piece.uvs?[w], uvs[v]) }
                        k += 1
                    }
                }
                XCTAssertEqual(k, piece.indices.count)
            }

            // out goes a, then b: the mesh keeps every other triangle
            let whole = node.parts.map { $0.indexCount / 3 }
            func left(_ gone: [Int: [[Int]]]) -> [Int] {
                node.parts.enumerated().map { part -> Int in
                    guard let stretches = gone[part.offset] else { return part.element.indexCount / 3 }
                    let kept = file.indices(part.element, without: stretches)
                    // (a part that lost everything keeps one triangle of no size)
                    return kept == [0, 0, 0] ? 0 : kept.count / 3
                }
            }
            let first = props.gone(from: i, with: [a.id])
            XCTAssertEqual(Set(first.keys), Set(a.parts))
            XCTAssertEqual(zip(whole, left(first)).map { $0 - $1 }.reduce(0, +), a.triangles)
            XCTAssertTrue(props.knock(a.id))
            XCTAssertNil(props.standing(a.id), "out already")
            XCTAssertFalse(props.knock(a.id))
            XCTAssertEqual(props.gone(from: i).mapValues { $0.count }, first.mapValues { $0.count })
            let both = props.gone(from: i, with: [b.id])
            XCTAssertEqual(zip(whole, left(both)).map { $0 - $1 }.reduce(0, +), a.triangles + b.triangles, "no triangle is two props'")
            XCTAssertTrue(props.knock(b.id))
            XCTAssertEqual(props.out[i], [a.id, b.id])
        }
        XCTAssertGreaterThanOrEqual(checked, 5)
        XCTAssertEqual(props.standAll().count, checked)
        XCTAssertTrue(props.out.isEmpty)
        XCTAssertNotNil(props.standing(holders[0].element.held[0].id), "standing again")
    }

    /// What is left of a part's indices when stretches of it are lifted out.
    func testIndicesWithoutTheStretchesLiftedOut() {
        let all: [UInt32] = Array(0..<12)
        XCTAssertEqual(FCMeshFile.kept(all, without: []), all)
        XCTAssertEqual(FCMeshFile.kept(all, without: [[3, 3]]), [0, 1, 2, 6, 7, 8, 9, 10, 11])
        XCTAssertEqual(FCMeshFile.kept(all, without: [[9, 3], [0, 3]]), [3, 4, 5, 6, 7, 8], "in any order")
        XCTAssertEqual(FCMeshFile.kept(all, without: [[3, 6], [6, 6]]), [0, 1, 2], "overlapping")
        XCTAssertEqual(FCMeshFile.kept(all, without: [[9, 30], [-3, 6]]), [3, 4, 5, 6, 7, 8], "kept inside the part")
        XCTAssertEqual(FCMeshFile.kept(all, without: [[4, 0], [5]]), all, "nothing to take")
        XCTAssertEqual(FCMeshFile.kept(all, without: [[0, 12]]), [0, 0, 0], "a part keeps one triangle of no size: its material's place stays")
    }

    /// A node's extras: the scenery's held props, and whatever else other packs keep there.
    func testANodeReadsTheHeldPropsFromItsExtras() throws {
        func node(_ extras: String?) throws -> FCMeshFile.Node {
            let json = "{\"name\":\"scenery:0_0\",\"parent\":-1,\"matrix\":[],\"parts\":[]" + (extras.map { ",\"extras\":\($0)" } ?? "") + "}"
            return try JSONDecoder().decode(FCMeshFile.Node.self, from: Data(json.utf8))
        }
        let held = try node("{\"props\":[{\"id\":\"sig:a\",\"foot\":[1,2.5,-3],\"ranges\":[[2,6,3],[0,30,9],[2,12,6]]}]}").held
        XCTAssertEqual(held.map(\.id), ["sig:a"])
        XCTAssertEqual(held[0].footPoint, SIMD3(1, 2.5, -3))
        XCTAssertEqual(held[0].parts, [0, 2])
        XCTAssertEqual(held[0].stretches(inPart: 2), [[6, 3], [12, 6]])
        XCTAssertEqual(held[0].stretches(inPart: 1), [])
        XCTAssertEqual(held[0].triangles, 6)
        // (the cab's seat, a block's buildings, nothing at all: no held props, and the pack still reads)
        for other in [nil, "null", "{\"cabin\":{\"eye\":[0,1.2,0]}}", "{\"buildings\":[[7,0,36]]}", "{\"props\":\"none\"}", "[1,2]", "\"x\"", "3"] {
            XCTAssertTrue(try node(other).held.isEmpty, other ?? "no extras")
        }
    }

    /// A knocked prop goes over as the web game draws it (src/render/street-detail.ts stepFallen).
    func testAKnockedPropGoesOverAsTheGameDrawsIt() {
        XCTAssertEqual(PropFall.seconds, 0.75)
        XCTAssertEqual(PropFall.angle(0), 0)
        XCTAssertEqual(PropFall.angle(0.5), 1.49 * 0.5 * 0.675, accuracy: 1e-12)
        XCTAssertEqual(PropFall.angle(1), 1.49, accuracy: 1e-12, "nearly flat: 85 degrees")
        XCTAssertEqual(PropFall.angle(3), 1.49, accuracy: 1e-12, "and it stays down")
        XCTAssertEqual(PropFall.angle(-1), 0)
        var last = -1.0
        for i in 0...30 {
            let a = PropFall.angle(Double(i) / 30)
            XCTAssertGreaterThan(a, last, "always further over")
            last = a
        }
    }

    func testOnlyTheChunksNearTheCabAreDrawn() throws {
        let m = try manifest()
        let culling = SceneryCulling(manifest: m, centres: [m.chunkCentre("scenery:0_0")!, m.chunkCentre("scenery:1_0")!, m.chunkCentre("scenery:-4_-9")!])
        XCTAssertEqual(culling.radius, m.drawM)
        XCTAssertEqual(culling.visible(x: 84, z: 150), [true, true, false])
        XCTAssertEqual(culling.visible(x: -600, z: -1350), [false, false, true])
        // a chunk's whole square counts, so nothing nearer than the radius is ever left out
        let one = SceneryCulling(centres: [SIMD2(0, 0)], chunkM: 150, radius: 100)
        XCTAssertEqual(one.visible(x: 160, z: 0), [true], "near edge 85 m away, centre 160 m")
        XCTAssertEqual(one.visible(x: 180, z: 0), [false], "near edge 105 m away")
        XCTAssertEqual(one.visible(x: 140, z: -140), [true], "near corner 92 m away")
    }

    /// The buildings' relief is drawn near the cab only, as the game details only the buildings within
    /// 140 m of its camera (building-character.ts): a chunk's relief comes on as its square comes
    /// within the relief's nearM, while the chunk itself is drawn from drawM (DriveSession.showRelief).
    func testTheBuildingsReliefIsDrawnNearTheCabOnly() throws {
        let m = try manifest()
        let relief = try XCTUnwrap(m.relief, "a pack of Dec 30 2026 or later holds the buildings' relief apart")
        let file = try pack(m)
        var centres: [SIMD2<Double>] = []
        for node in file.header.nodes where node.name.hasSuffix(SceneryManifest.reliefSuffix) {
            XCTAssertGreaterThanOrEqual(node.parent, 0, node.name)
            if node.parent < 0 { continue }
            let chunk = file.header.nodes[node.parent].name
            let centre = try XCTUnwrap(m.chunkCentre(chunk), chunk)
            centres.append(centre)
        }
        XCTAssertEqual(centres.count, relief.nodes)
        XCTAssertFalse(centres.isEmpty)
        if centres.isEmpty { return }
        let near = SceneryCulling(centres: centres, chunkM: m.capture.chunkM, radius: relief.nearM)
        let drawn = SceneryCulling(centres: centres, chunkM: m.capture.chunkM, radius: m.drawM)
        let c = centres[0]
        let inside = near.visible(x: c.x, z: c.y)
        XCTAssertTrue(inside[0], "the cab in the relief's chunk")
        let off = c.x + m.capture.chunkM / 2 + relief.nearM + 10
        let past = near.visible(x: off, z: c.y)
        let chunkPast = drawn.visible(x: off, z: c.y)
        XCTAssertFalse(past[0], "10 m past the relief's reach from the square's edge: the relief is out")
        XCTAssertTrue(chunkPast[0], "while its chunk is drawn")
    }

    func testChunksAreWantedAheadOfTheirDrawingAndLetGoWellPastIt() {
        // three 150 m squares along x; drawn within 100 m, wanted 150 m past that, let go 150 m past that again
        let culling = SceneryCulling(centres: [SIMD2(0, 0), SIMD2(300, 0), SIMD2(900, 0)], chunkM: 150, radius: 100)
        let stream = ChunkStreaming(culling: culling, ahead: 150, keep: 150)
        XCTAssertEqual(culling.gap(1, x: 0, z: 0), 225, "the second square's near edge")
        let atStart = stream.plan(x: 0, z: 0, built: [])
        XCTAssertEqual(atStart.want, [0, 1], "nearest first; the third is 825 m off")
        XCTAssertEqual(atStart.drop, [])
        // 400 m on: the first square is 325 m behind (past drawing and ahead, not past keeping), the third 425 m ahead
        let on = stream.plan(x: 400, z: 0, built: [0, 1])
        XCTAssertEqual(on.want, [1], "the third square is 425 m off, past 250")
        XCTAssertEqual(on.drop, [], "the first is 325 m behind: kept until 400")
        let far = stream.plan(x: 600, z: 0, built: [0, 1])
        XCTAssertEqual(far.want, [1, 2])
        XCTAssertEqual(far.drop, [0], "525 m behind: let go")
        XCTAssertEqual(stream.plan(x: 600, z: 0, built: [1]).drop, [], "a square not built is never let go")
    }

    @MainActor
    func testDeferredNodesHaveTheirModelsOnlyWhileBuilt() throws {
        if ProcessInfo.processInfo.environment["FOGCITY_SKIP_REALITYKIT"] != nil { throw XCTSkip("RealityKit skipped on this host (FOGCITY_SKIP_REALITYKIT)") }
        #if canImport(RealityKit)
        if MTLCreateSystemDefaultDevice() == nil { throw XCTSkip("no Metal device") }
        let m = try manifest()
        let file = try pack(m)
        // the chunks' own nodes and every node under them are deferred: none has a model until built
        let chunks = Set(file.header.nodes.indices.filter { file.header.nodes[$0].parent < 0 })
        func underChunk(_ i: Int) -> Bool {
            var at = i
            while file.header.nodes[at].parent >= 0 { at = file.header.nodes[at].parent }
            return chunks.contains(at)
        }
        let builder = FCMeshBuilder()
        let (root, parts) = try builder.entity(for: file, name: "scenery", deferring: underChunk)
        XCTAssertEqual(root.children.count, m.chunks)
        XCTAssertEqual(builder.stats.triangles, 0, "no mesh made yet")
        XCTAssertEqual(parts.entities.count, file.header.nodes.filter { !$0.parts.isEmpty }.count)
        XCTAssertTrue(parts.entities.values.allSatisfy { $0.components[ModelComponent.self] == nil })
        let first = try XCTUnwrap(parts.entities.keys.min())
        var lit = 0
        parts.onBuild = { _ in lit += 1 }
        let made = try parts.build(first)
        XCTAssertEqual(made, parts.triangles(first))
        XCTAssertGreaterThan(made, 0)
        let model = try XCTUnwrap(parts.entities[first]?.components[ModelComponent.self])
        XCTAssertEqual(model.materials.count, file.header.nodes[first].parts.count)
        XCTAssertEqual(try parts.build(first), 0, "made once")
        XCTAssertEqual(lit, 1)
        parts.drop(first)
        XCTAssertNil(parts.entities[first]?.components[ModelComponent.self])
        XCTAssertFalse(parts.built.contains(first))
        XCTAssertEqual(try parts.build(first), made, "and made again whole")
        // a node made by a maker of its own (the app's street trees nodes, in low-level meshes): built,
        // lit, its triangles as the maker says; the others still FCMeshBuilder's
        let second = try XCTUnwrap(parts.entities.keys.sorted().dropFirst().first)
        parts.custom = { index, _, _ in index == second ? 7 : nil }
        XCTAssertEqual(try parts.build(second), 7)
        XCTAssertTrue(parts.built.contains(second))
        XCTAssertNil(parts.entities[second]?.components[ModelComponent.self], "the maker sets the model: this one set none")
        XCTAssertEqual(lit, 3)
        parts.drop(first)
        XCTAssertEqual(try parts.build(first), made, "a node the maker leaves is made as before")
        #endif
    }

    @MainActor
    func testRealityKitBuildsTheScenery() throws {
        if ProcessInfo.processInfo.environment["FOGCITY_SKIP_REALITYKIT"] != nil { throw XCTSkip("RealityKit skipped on this host (FOGCITY_SKIP_REALITYKIT)") }
        #if canImport(RealityKit)
        if MTLCreateSystemDefaultDevice() == nil { throw XCTSkip("no Metal device") }
        let m = try manifest()
        let file = try pack(m)
        let started = Date()
        let builder = FCMeshBuilder()
        let entity = try builder.entity(for: file, name: "scenery")
        XCTAssertEqual(entity.children.count, m.chunks)
        XCTAssertEqual(builder.stats.triangles, m.triangles)
        // under each chunk, its props' node, its kerb cars', its near street trees' and its buildings' relief (a prop the
        // taxi knocks comes out of the mesh under its chunk as a model of its own, on that mesh's materials)
        let under = (m.props?.nodes ?? 0) + (m.kerbCars?.nodes ?? 0) + (m.nearTrees?.nodes ?? 0) + (m.relief?.nodes ?? 0)
        XCTAssertEqual(entity.children.reduce(0) { $0 + $1.children.count }, under)
        if let found = file.header.nodes.enumerated().first(where: { !$0.element.held.isEmpty }),
           let holder = entity.findEntity(named: found.element.name), let model = holder.components[ModelComponent.self] {
            let i = found.offset, node = found.element
            let held = node.held[0]
            XCTAssertEqual(model.materials.count, node.parts.count)
            let made = try FCMeshBuilder.entity(for: file.pieces(of: held, in: node), materials: model.materials, name: "prop:\(held.id)")
            let prop = try XCTUnwrap(made)
            XCTAssertEqual(prop.model?.materials.count, held.parts.count)
            let bounds = try XCTUnwrap(prop.model?.mesh.bounds)
            XCTAssertLessThan(simd_length(bounds.extents), 60, "a pole, a sign or a tree about its foot")
            var props = SceneryProps(nodes: file.header.nodes)
            let rest = try FCMeshBuilder.mesh(for: node, in: file, without: props.gone(from: i, with: [held.id]))
            XCTAssertTrue(props.knock(held.id))
            XCTAssertEqual(rest.expectedMaterialCount, node.parts.count, "each part keeps its material's place")
        } else {
            XCTFail("no mesh of the scenery holds a prop")
        }
        print("scenery: \(m.chunks) chunks, \(m.triangles) triangles, \(builder.stats.textures) textures built in \(String(format: "%.1f", Date().timeIntervalSince(started))) s")
        #endif
    }
}
