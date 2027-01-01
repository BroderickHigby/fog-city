import XCTest
import simd
@testable import FogCityDriveKit

/// The figures of the people on the pavements. The web game draws everyone past its nearest few
/// as its humanoid figure, posed in the vertex shader from animation textures; the app shows that
/// figure a stored frame at a time (visionos/tools/game-figures.mjs bakes the frames with the
/// game's own decoder; visionos/tests/figures.spec-node.mjs holds them to it). Here: the kit's
/// pacing of a walk and framing of a clip against the game's own functions' numbers, the figure
/// file as Node baked it, the people between two ticks, and those in sight as Node lists them
/// (visionos/tools/export-reference.mjs wrote the numbers: reference-figures.json and the `sight`
/// of reference-people.json).
final class FigureTests: XCTestCase {
    struct Reference: Decodable {
        struct Level: Decodable {
            var lod: Int
            var vertices: Int
            var triangles: Int
            var indexSum: Int
            var firstTriangle: [Int]
            var lastTriangle: [Int]
            var slotCounts: [Int]
        }
        struct Stride: Decodable {
            var height: Double
            var phase: Double
            var speed: Double
            var dts: [Double]
            /// `[drawn frame, stride, f0, f1, t]`
            var steps: [[Double]]
        }
        struct Stand: Decodable {
            var clip: String
            var phase: Double
            /// `[time, f0, f1, t]`
            var steps: [[Double]]
        }
        struct Frame: Decodable {
            var lod: Int
            var shape: Int
            var id: String
            var frame: Int
            var vertices: [Int]
            var positions: [[Double]]
            var normals: [[Double]]
            var sum: Double
            var low: Double
            var high: Double
        }
        struct Blend: Decodable {
            var lod: Int
            var shape: Int
            var id: String
            var clip: String
            var f0: Int
            var f1: Int
            var t: Double
            var vertices: [Int]
            /// Where the app's blend puts the vertices, and the way they face (Node: blendFigureFrames).
            var positions: [[Double]]
            var normals: [[Double]]
            /// Where the game's shader draws them at that pose (Node: shaderPose).
            var game: [[Double]]
            var gameNormals: [[Double]]
        }
        var people: String
        var walk: PeopleInfo.Walk
        var clips: [FigureFile.Clip]
        var shapes: [String]
        var slots: Int
        var frameCount: Int
        var bytes: Int
        var lods: [Level]
        var strides: [Stride]
        var stands: [Stand]
        var frames: [Frame]
        var blends: [Blend]
    }

    func reference() throws -> Reference {
        try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-figures.json")))
    }

    static func person(_ index: Int, clip: Int, speed: Double = 0, at place: SIMD3<Double> = SIMD3(0, 0, 0), heading: Double = 0, tier: Int = 0) -> PersonInSight {
        PersonInSight(index: index, tier: tier, clip: clip, speed: speed, position: place, heading: heading)
    }

    /// A walk moves on by how fast the walker goes against the clip's own pace, and a clip shows
    /// the frame the game's shader shows: the game's own numbers, step for step.
    func testAWalkIsPacedAndAClipFramedAsTheGameDoes() throws {
        let ref = try reference()
        let walk = try XCTUnwrap(ref.clips.first { $0.name == "walk" })
        XCTAssertEqual(ref.walk, PeopleInfo.Walk(mps: 1.287, duration: 1))
        XCTAssertEqual(ref.strides.count, 5)
        for (k, s) in ref.strides.enumerated() {
            var stride = s.phase
            var kept = 0
            for n in 0..<240 {
                stride = FigureGait.stride(stride, height: s.height, speed: s.speed, dt: s.dts[n % s.dts.count], walk: ref.walk)
                guard kept < s.steps.count, Int(s.steps[kept][0]) == n else { continue }
                let want = s.steps[kept]
                XCTAssertEqual(stride, want[1], accuracy: 1e-12, "walk \(k), drawn frame \(n)")
                let got = FigureGait.frames(of: walk.frames, fps: walk.fps, at: stride)
                XCTAssertEqual(got.f0, Int(want[2]), "walk \(k), drawn frame \(n)")
                XCTAssertEqual(got.f1, Int(want[3]), "walk \(k), drawn frame \(n)")
                XCTAssertEqual(got.t, want[4], accuracy: 1e-9, "walk \(k), drawn frame \(n)")
                XCTAssertEqual(FigureGait.nearest(of: walk.frames, fps: walk.fps, at: stride), want[4] < 0.5 ? Int(want[2]) : Int(want[3]))
                let pose = FigureGait.pose(of: walk.frames, fps: walk.fps, at: stride)
                XCTAssertEqual(pose, FigurePose(f0: got.f0, f1: got.f1, t: got.t), "walk \(k), drawn frame \(n): the pose is the frames the shader blends")
                XCTAssertEqual(pose.nearest, FigureGait.nearest(of: walk.frames, fps: walk.fps, at: stride))
                kept += 1
            }
            XCTAssertEqual(kept, s.steps.count, "walk \(k): every step compared")
        }
        // (the fastest a walk is played: a sprint's legs turn no faster than 2.2 clips a second)
        XCTAssertEqual(FigureGait.stride(0, height: 1, speed: 99, dt: 0.1, walk: ref.walk), 0.22, accuracy: 1e-12)
        XCTAssertEqual(FigureGait.stride(0.95, height: 1, speed: 1.287, dt: 0.1, walk: ref.walk), 0.05, accuracy: 1e-12, "and comes round")

        for (k, s) in ref.stands.enumerated() {
            let clip = try XCTUnwrap(ref.clips.first { $0.name == s.clip })
            for want in s.steps {
                let got = FigureGait.frames(of: clip.frames, fps: clip.fps, at: want[0] + s.phase)
                XCTAssertEqual(got.f0, Int(want[1]), "\(s.clip) \(k) at \(want[0]) s")
                XCTAssertEqual(got.f1, Int(want[2]), "\(s.clip) \(k) at \(want[0]) s")
                XCTAssertEqual(got.t, want[3], accuracy: 1e-7, "\(s.clip) \(k) at \(want[0]) s")
            }
        }
        // (nothing to show for a clip with no frames or a time that is no number)
        XCTAssertEqual(FigureGait.nearest(of: 0, fps: 20, at: 1), 0)
        XCTAssertEqual(FigureGait.nearest(of: 20, fps: 20, at: .nan), 0)
        XCTAssertEqual(FigureGait.nearest(of: 20, fps: 20, at: -3), 0, "before its start a clip shows its first frame")
    }

    /// The clock of a drawn frame: the view's time runs on by each frame, idle and talk play on it
    /// from a person's own phase, and a walker's stride moves on only in the frames they walk.
    func testTheClockPlaysEachPersonsClipAsTheViewDoes() throws {
        let ref = try reference()
        let s = ref.strides[2], stand = ref.stands[0]
        let clips = ref.clips.map { PeopleInfo.Clip(name: $0.name, fps: $0.fps, frames: $0.frames, duration: $0.duration) }
        let info = PeopleInfo(count: 2, view: PeopleInfo.View(lod0M: 70, farM: 175, caps: [56, 170]), clips: clips, walk: ref.walk, slots: [], shapes: ["a"], palette: [],
                              looks: [[0, 0, s.height, s.phase], [0, 0, 1, stand.phase]])
        XCTAssertEqual(info.look(of: 0), PeopleInfo.Look(shape: 0, palette: 0, height: s.height, phase: s.phase))
        XCTAssertNil(info.look(of: 2))
        XCTAssertNil(info.look(of: -1))
        let walkClip = clips[0], idle = try XCTUnwrap(clips.firstIndex { $0.name == stand.clip })

        var clock = FigureClock(info)
        // (a second clock asked for the pose itself: the frames the shader blends and the share between them)
        var posed = FigureClock(info)
        XCTAssertEqual(clock.strides, [s.phase, stand.phase], "a stride starts at the look's phase")
        var kept = 0
        for n in 0..<240 {
            clock.begin(dt: s.dts[n % s.dts.count])
            posed.begin(dt: s.dts[n % s.dts.count])
            let frame = clock.frame(of: Self.person(0, clip: 0, speed: s.speed))
            let pose = posed.pose(of: Self.person(0, clip: 0, speed: s.speed))
            XCTAssertEqual(pose.nearest, frame, "drawn frame \(n)")
            XCTAssertEqual(posed.strides[0], clock.strides[0], "drawn frame \(n): asking for the pose moves the stride on as asking for the frame does")
            guard kept < s.steps.count, Int(s.steps[kept][0]) == n else { continue }
            let want = s.steps[kept]
            XCTAssertEqual(clock.strides[0], want[1], accuracy: 1e-12, "drawn frame \(n)")
            XCTAssertEqual(frame, want[4] < 0.5 ? Int(want[2]) : Int(want[3]), "drawn frame \(n)")
            XCTAssertEqual(pose.f0, Int(want[2]), "drawn frame \(n)")
            XCTAssertEqual(pose.f1, Int(want[3]), "drawn frame \(n)")
            XCTAssertEqual(pose.t, want[4], accuracy: 1e-9, "drawn frame \(n)")
            XCTAssertTrue(frame >= 0 && frame < walkClip.frames)
            kept += 1
        }
        XCTAssertEqual(kept, s.steps.count)
        // standing a while: the stride waits where it was, and walking takes it up from there
        let was = clock.strides[0]
        clock.begin(dt: 0.5)
        _ = clock.frame(of: Self.person(0, clip: idle))
        XCTAssertEqual(clock.strides[0], was)
        clock.begin(dt: 1.0 / 90)
        _ = clock.frame(of: Self.person(0, clip: 0, speed: s.speed))
        XCTAssertEqual(clock.strides[0], FigureGait.stride(was, height: s.height, speed: s.speed, dt: 1.0 / 90, walk: ref.walk), accuracy: 1e-12)
        // a held drive (a frame of no time) moves nothing on
        let held = clock.strides[0], time = clock.time
        clock.begin(dt: 0)
        _ = clock.frame(of: Self.person(0, clip: 0, speed: s.speed))
        XCTAssertEqual(clock.strides[0], held)
        XCTAssertEqual(clock.time, time)
        clock.begin(dt: -1)
        XCTAssertEqual(clock.time, time)

        // idle and talk: on the view's clock from the person's own phase
        for want in stand.steps {
            var fresh = FigureClock(info)
            fresh.begin(dt: want[0])
            XCTAssertEqual(fresh.time, want[0])
            XCTAssertEqual(fresh.frame(of: Self.person(1, clip: idle)), want[3] < 0.5 ? Int(want[1]) : Int(want[2]), "\(stand.clip) at \(want[0]) s")
            let pose = fresh.pose(of: Self.person(1, clip: idle))
            XCTAssertEqual(pose.f0, Int(want[1]), "\(stand.clip) at \(want[0]) s")
            XCTAssertEqual(pose.f1, Int(want[2]), "\(stand.clip) at \(want[0]) s")
            XCTAssertEqual(pose.t, want[3], accuracy: 1e-7, "\(stand.clip) at \(want[0]) s")
        }
        // someone the list does not have, or a clip the figure does not have, shows the first frame
        XCTAssertEqual(clock.frame(of: Self.person(7, clip: 0, speed: 1)), 0)
        XCTAssertEqual(clock.frame(of: Self.person(0, clip: 9)), 0)
        XCTAssertEqual(clock.pose(of: Self.person(0, clip: 9)), FigurePose(f0: 0, f1: 0, t: 0))
    }

    /// The scene's figure file reads as Node baked it: the clips, both levels of detail, every
    /// body shape the people have, sampled frames to the vertex, and a colour slot a vertex.
    func testTheFigureFileReadsAsNodeBakedIt() throws {
        let ref = try reference()
        // (scene.json is committed: what it says of the figures is the fixture's bake)
        let scene = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let listed = try XCTUnwrap(scene.people, "the scene has no figures: run node visionos/tools/export-scene.mjs")
        XCTAssertEqual(listed.file, "figures.fcfig")
        XCTAssertEqual(listed.model, "adult")
        XCTAssertEqual(listed.shapes, ref.shapes)
        XCTAssertEqual(listed.clips, ref.clips)
        XCTAssertEqual(listed.frames, ref.frameCount)
        XCTAssertEqual(listed.slots.count, ref.slots)
        XCTAssertEqual(listed.lods.map(\.vertices), ref.lods.map(\.vertices))
        XCTAssertEqual(listed.material, SceneManifest.People.Finish(roughness: 0.8, metallic: 0))

        let url = Paths.scene.appendingPathComponent(listed.file)
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let data = try Data(contentsOf: url)
        XCTAssertEqual(data.count, ref.bytes)
        let file = try FigureFile(data: data)
        XCTAssertEqual(file.header.format, "fog-city-vision-figures")
        XCTAssertEqual(file.header.clips, ref.clips)
        XCTAssertEqual(file.header.frames, ref.frameCount)
        XCTAssertEqual(file.header.slots, ref.slots)
        XCTAssertEqual(file.header.lods.count, ref.lods.count)
        XCTAssertEqual(file.header.clips.map(\.name), ["walk", "idle", "talk"], "in the order the drive numbers them")
        XCTAssertEqual(file.frame(clip: 0, at: 3), 3)
        XCTAssertEqual(file.frame(clip: 1, at: 0), ref.clips[0].frames)
        XCTAssertEqual(file.frame(clip: 2, at: 999), ref.frameCount - 1, "kept inside the clip")
        XCTAssertEqual(file.frame(clip: 5, at: 1), 0)

        for (lod, want) in ref.lods.enumerated() {
            let level = file.header.lods[lod]
            XCTAssertEqual(level.lod, want.lod)
            XCTAssertEqual(level.vertices, want.vertices)
            XCTAssertEqual(level.triangles, want.triangles)
            XCTAssertEqual(level.shapes.map(\.id), ref.shapes)
            let indices = file.indices(lod: lod)
            XCTAssertEqual(indices.count, want.triangles * 3)
            XCTAssertEqual(indices.reduce(0) { $0 + Int($1) }, want.indexSum)
            XCTAssertEqual(indices.prefix(3).map { Int($0) }, want.firstTriangle)
            XCTAssertEqual(indices.suffix(3).map { Int($0) }, want.lastTriangle)
            XCTAssertLessThan(Int(indices.max() ?? 0), level.vertices)
            let slots = file.slots(lod: lod)
            XCTAssertEqual(slots.count, level.vertices)
            XCTAssertEqual((0..<ref.slots).map { k in slots.filter { Int($0) == k }.count }, want.slotCounts)
            // a triangle is one colour: its corners read the same texel of the palette row
            let uvs = file.textureCoordinates(lod: lod)
            XCTAssertEqual(uvs.count, level.vertices)
            for t in stride(from: 0, to: indices.count, by: 3) {
                let a = uvs[Int(indices[t])], b = uvs[Int(indices[t + 1])], c = uvs[Int(indices[t + 2])]
                XCTAssertTrue(a == b && b == c, "lod \(lod) triangle \(t / 3)")
            }
            for (i, uv) in uvs.enumerated() {
                XCTAssertEqual(uv.x, (Float(slots[i]) + 0.5) / Float(ref.slots), accuracy: 1e-6)
                XCTAssertEqual(uv.y, 0.5)
            }
            for (k, id) in ref.shapes.enumerated() { XCTAssertEqual(file.shape(named: id, lod: lod), k) }
            XCTAssertNil(file.shape(named: "no one", lod: lod))
        }
        XCTAssertNil(file.shape(named: ref.shapes[0], lod: 9))

        for want in ref.frames {
            let positions = file.positions(lod: want.lod, shape: want.shape, frame: want.frame)
            let normals = file.normals(lod: want.lod, shape: want.shape, frame: want.frame)
            let what = "lod \(want.lod) \(want.id) frame \(want.frame)"
            XCTAssertEqual(file.header.lods[want.lod].shapes[want.shape].id, want.id)
            XCTAssertEqual(positions.count, file.header.lods[want.lod].vertices)
            XCTAssertEqual(normals.count, positions.count)
            for (k, vertex) in want.vertices.enumerated() {
                for axis in 0..<3 {
                    XCTAssertEqual(Double(positions[vertex][axis]), want.positions[k][axis], accuracy: 2e-6, "\(what) vertex \(vertex)")
                    XCTAssertEqual(Double(normals[vertex][axis]), want.normals[k][axis], accuracy: 1e-5, "\(what) vertex \(vertex) normal")
                }
            }
            var sum = 0.0, low = Double.infinity, high = -Double.infinity
            for p in positions {
                sum += Double(p.x) + Double(p.y) + Double(p.z)
                low = min(low, Double(p.y))
                high = max(high, Double(p.y))
            }
            XCTAssertEqual(sum, want.sum, accuracy: 0.01, what)
            XCTAssertEqual(low, want.low, accuracy: 1e-5, what)
            XCTAssertEqual(high, want.high, accuracy: 1e-5, what)
            XCTAssertTrue(normals.allSatisfy { abs(simd_length($0) - 1) < 1e-4 }, what)
            // (a grown-up standing on the ground at the figure's origin)
            XCTAssertTrue(low > -0.02 && low < 0.06 && high > 1.5 && high < 2, what)
        }

        // what is not a figure file is refused; a file cut short is refused, not read past its end
        XCTAssertThrowsError(try FigureFile(data: Data("FCM1....".utf8)))
        XCTAssertThrowsError(try FigureFile(data: Data()))
        XCTAssertThrowsError(try FigureFile(data: data.prefix(data.count / 2)))
        XCTAssertThrowsError(try FigureFile(data: data.prefix(6)))
    }

    /// A full figure between two stored frames is drawn where the game's shader draws it at that
    /// pose (the blend of the two frames, as Node's blendFigureFrames makes it, within a millimetre
    /// and a degree of the shader: visionos/tests/figures.spec-node.mjs measures every body shape),
    /// and at a share of 0 or 1 it is the stored frame itself.
    func testAFullFigureIsBlendedBetweenTwoStoredFramesAsTheGameDrawsIt() throws {
        let ref = try reference()
        let scene = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let listed = try XCTUnwrap(scene.people)
        let url = Paths.scene.appendingPathComponent(listed.file)
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let file = try FigureFile(contentsOf: url)
        XCTAssertEqual(ref.blends.count, 4)
        let most = file.header.lods.map(\.vertices).max() ?? 0
        var out = [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: most)
        var worst = 0.0, worstTurn = 0.0
        for want in ref.blends {
            let what = "lod \(want.lod) \(want.id) \(want.clip) \(want.f0) to \(want.f1) at \(want.t)"
            XCTAssertEqual(file.header.lods[want.lod].shapes[want.shape].id, want.id)
            let n = file.header.lods[want.lod].vertices
            let written = out.withUnsafeMutableBufferPointer { file.blend(lod: want.lod, shape: want.shape, from: want.f0, to: want.f1, share: Float(want.t), into: $0) }
            XCTAssertEqual(written, n, what)
            for (k, vertex) in want.vertices.enumerated() {
                let got = out[vertex]
                for axis in 0..<3 {
                    XCTAssertEqual(Double(got.position[axis]), want.positions[k][axis], accuracy: 2e-6, "\(what) vertex \(vertex)")
                    XCTAssertEqual(Double(got.normal[axis]), want.normals[k][axis], accuracy: 1e-5, "\(what) vertex \(vertex) normal")
                    worst = max(worst, abs(Double(got.position[axis]) - want.game[k][axis]))
                }
                let normal = SIMD3<Double>(Double(got.normal.x), Double(got.normal.y), Double(got.normal.z))
                let game = SIMD3<Double>(want.gameNormals[k][0], want.gameNormals[k][1], want.gameNormals[k][2])
                XCTAssertEqual(simd_length(normal), 1, accuracy: 1e-5, "\(what) vertex \(vertex)")
                worstTurn = max(worstTurn, acos(min(1, simd_dot(normal, game))) * 180 / .pi)
            }
            // at a share of 0 the first frame as the reader reads it, at 1 the second
            for (share, frame) in [(Float(0), want.f0), (Float(1), want.f1)] {
                _ = out.withUnsafeMutableBufferPointer { file.blend(lod: want.lod, shape: want.shape, from: want.f0, to: want.f1, share: share, into: $0) }
                let positions = file.positions(lod: want.lod, shape: want.shape, frame: frame)
                let normals = file.normals(lod: want.lod, shape: want.shape, frame: frame)
                for i in stride(from: 0, to: n, by: 37) {
                    XCTAssertLessThan(simd_length(out[i].position - positions[i]), 2e-6, "\(what): vertex \(i) at a share of \(share)")
                    XCTAssertLessThan(simd_length(out[i].normal - normals[i]), 2e-6, "\(what): normal \(i) at a share of \(share)")
                }
            }
        }
        print("figures blended between stored frames: within \(String(format: "%.3f", worst * 1000)) mm and \(String(format: "%.2f", worstTurn)) degrees of the game's shader at \(ref.blends.count) poses")
        XCTAssertLessThan(worst, 1e-3, "within a millimetre of where the game's shader draws the vertex")
        XCTAssertLessThan(worstTurn, 1, "within a degree of the way the game's shader turns the face")

        // nothing written for what the file does not have, or into too little room
        let marker = ParkVertex(position: SIMD3(7, 7, 7), normal: SIMD3(0, 0, 1))
        var few = [ParkVertex](repeating: marker, count: 10)
        let short = few.withUnsafeMutableBufferPointer { file.blend(lod: 0, shape: 0, from: 0, to: 1, share: 0.5, into: $0) }
        let noLevel = out.withUnsafeMutableBufferPointer { file.blend(lod: 9, shape: 0, from: 0, to: 1, share: 0.5, into: $0) }
        let noShape = out.withUnsafeMutableBufferPointer { file.blend(lod: 0, shape: 99, from: 0, to: 1, share: 0.5, into: $0) }
        let noFrame = out.withUnsafeMutableBufferPointer { file.blend(lod: 0, shape: 0, from: -1, to: 1, share: 0.5, into: $0) }
        let pastEnd = out.withUnsafeMutableBufferPointer { file.blend(lod: 0, shape: 0, from: 0, to: file.header.frames, share: 0.5, into: $0) }
        XCTAssertEqual([short, noLevel, noShape, noFrame, pastEnd], [0, 0, 0, 0, 0])
        XCTAssertTrue(few.allSatisfy { $0 == marker })
        // (a share that is no number is the first frame)
        _ = out.withUnsafeMutableBufferPointer { file.blend(lod: 0, shape: 0, from: 3, to: 4, share: .nan, into: $0) }
        XCTAssertLessThan(simd_length(out[5].position - file.positions(lod: 0, shape: 0, frame: 3)[5]), 2e-6)
    }

    /// What blending costs a drawn frame: every full figure the game has in sight at once (56),
    /// each its own body shape's level-0 vertices between two frames. Read the release build's
    /// line (CI's step for what posing costs in a release build): the headset runs one.
    func testBlendingTheFullFiguresTiming() throws {
        let scene = try SceneManifest.load(Paths.scene.appendingPathComponent("scene.json"))
        let listed = try XCTUnwrap(scene.people)
        let url = Paths.scene.appendingPathComponent(listed.file)
        guard FileManager.default.fileExists(atPath: url.path) else { throw XCTSkip("no exported scene: run node visionos/tools/export-scene.mjs") }
        let file = try FigureFile(contentsOf: url)
        let level = file.header.lods[0]
        let figures = 56
        var meshes = [[ParkVertex]](repeating: [ParkVertex](repeating: ParkVertex(position: .zero, normal: .zero), count: level.vertices), count: figures)
        var times: [Double] = []
        for frame in 0..<60 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            for k in 0..<figures {
                let f0 = (frame + k) % 20
                let share = Float((frame * 7 + k) % 90) / 90
                _ = meshes[k].withUnsafeMutableBufferPointer { file.blend(lod: 0, shape: k % level.shapes.count, from: f0, to: (f0 + 1) % 20, share: share, into: $0) }
            }
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
        }
        times.sort()
        let median = times[times.count / 2], worst = times[times.count - 1]
        print("figures blended: \(figures) full figures (\(figures * level.vertices) vertices) in \(String(format: "%.3f", median)) ms a drawn frame (median), worst \(String(format: "%.3f", worst)) ms")
        XCTAssertTrue(meshes.allSatisfy { $0[0].position.y.isFinite && simd_length($0[0].normal) > 0.99 })
        // (a debug build's bound: a release build is many times faster at this arithmetic)
        XCTAssertLessThan(median, 200, "blending the full figures must not take a drawn frame's worth of seconds")
    }

    /// Between two ticks a walker is on their way from where they were, turning the shorter way;
    /// someone new, or put somewhere else by a new drive, is where the later tick has them.
    func testPeopleAreDrawnOnTheirWayBetweenTwoTicks() throws {
        let a = [Self.person(4, clip: 0, speed: 1.3, at: SIMD3(10, 2, -5), heading: 3.1, tier: 1), Self.person(9, clip: 1, at: SIMD3(0, 0, 0), heading: 0.2)]
        let b = [Self.person(9, clip: 2, at: SIMD3(40, 0, 0), heading: 0.4), Self.person(4, clip: 0, speed: 1.4, at: SIMD3(10.02, 2.01, -5.01), heading: -3.1, tier: 0),
                 Self.person(12, clip: 1, at: SIMD3(1, 1, 1), heading: 1)]
        let half = PeoplePoses.between(a, b, 0.5)
        XCTAssertEqual(half.map(\.index), [9, 4, 12], "the later tick's people, in its order")
        XCTAssertEqual(half[0], b[0], "put 40 m away: drawn there")
        XCTAssertEqual(half[2], b[2], "new in sight: drawn where they are")
        XCTAssertEqual(half[1].position.x, 10.01, accuracy: 1e-12)
        XCTAssertEqual(half[1].position.y, 2.005, accuracy: 1e-12)
        XCTAssertEqual(half[1].position.z, -5.005, accuracy: 1e-12)
        // (3.1 to -3.1 is 0.083 round by the back, not 6.2 round by the front)
        XCTAssertEqual(abs(half[1].heading), Double.pi, accuracy: 1e-9)
        XCTAssertEqual(half[1].tier, 0)
        XCTAssertEqual(half[1].speed, 1.4, "the later tick's tier, clip and pace")
        XCTAssertEqual(PeoplePoses.between(a, b, 1), b)
        XCTAssertEqual(PeoplePoses.between(a, b, 0)[1].position, a[0].position)
        XCTAssertEqual(PeoplePoses.between([], b, 0.3), b)
        XCTAssertEqual(PeoplePoses.between(a, [], 0.3), [])

        // rows as the core packs them; what is not a whole row, or not a number, is left out
        let rows: [Double] = [4, 1, 0, 1.3, 10, 2, -5, 3.1, 9, 0, 2, 0, 0, 0, 0, 0.2, 7, 0, 1, 0, .nan, 0, 0, 0, 5, 0]
        let people = PeoplePoses.people(packed: rows)
        XCTAssertEqual(people, [a[0], Self.person(9, clip: 2, at: SIMD3(0, 0, 0), heading: 0.2)])
        XCTAssertEqual(PeoplePoses.people(packed: [1, 2, 3]), [])
        XCTAssertEqual(PeoplePoses.width, 8)

        // where the figure is put: its feet at the person's place, facing the way they face (north
        // is -z, east +x), as tall as their look
        let north = Self.person(0, clip: 1, at: SIMD3(3, 4, 5), heading: 0).matrix(height: 1.05)
        let east = Self.person(0, clip: 1, at: SIMD3(3, 4, 5), heading: .pi / 2).matrix(height: 1)
        let front = SIMD4<Float>(0, 0, -1, 0), top = SIMD4<Float>(0, 1.78, 0, 1)
        XCTAssertEqual((north * front).z, -1.05, accuracy: 1e-5)
        XCTAssertEqual((north * front).x, 0, accuracy: 1e-5)
        XCTAssertEqual((east * front).x, 1, accuracy: 1e-5)
        XCTAssertEqual((east * front).z, 0, accuracy: 1e-5)
        XCTAssertEqual((north * top).y, 4 + 1.78 * 1.05, accuracy: 1e-5)
        XCTAssertEqual((east * SIMD4<Float>(0, 0, 0, 1)).x, 3, accuracy: 1e-6)
        XCTAssertEqual((east * SIMD4<Float>(0, 0, 0, 1)).z, 5, accuracy: 1e-6)
    }

    /// How everyone looks and who is in sight, under Apple's JavaScript engine as Node has them,
    /// before the first tick and ten seconds on; the drive's loop hands them on to the frame that
    /// draws them.
    func testEveryonesLookAndThoseInSightAreNodes() throws {
        let ref = try reference()
        let drive = try JSONDecoder().decode(PeopleTests.Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-people.json")))
        let sight = try XCTUnwrap(drive.sight, "reference-people.json has no people in sight: run node visionos/tools/export-reference.mjs")
        XCTAssertEqual(drive.row, ["index", "tier", "clip", "speed", "x", "y", "z", "heading"])
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        XCTAssertNil(core.figures(), "no figures on empty pavements")
        XCTAssertEqual(core.peoplePoses(), [])
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8))
        let info = try XCTUnwrap(core.figures())
        XCTAssertEqual(info.count, 1656)
        // (the residents, then the 997 riders a taxi fare's dispatch may send, by their ids' order,
        // then the F line's first 1,000 riders, then the 24 people at the crosswalks, then the 1,033
        // walkers of the side streets the record keeps (the course's and the park ride's) and the market's,
        // then the Marina trail's two kite fliers, then the lagoon walk's ten walkers and West Bluff's shop visitor)
        XCTAssertEqual(info.looks.count, 1656 + 997 + 1000 + 24 + 1033 + 2 + 11)
        XCTAssertEqual(info.shapes, ref.shapes, "the body shapes the scene's figure file has")
        XCTAssertEqual(info.walk, ref.walk)
        XCTAssertEqual(info.clips.map(\.name), ref.clips.map(\.name))
        XCTAssertEqual(info.clips.map(\.frames), ref.clips.map(\.frames))
        XCTAssertEqual(info.clips.map(\.fps), ref.clips.map(\.fps))
        XCTAssertEqual(info.view, PeopleInfo.View(lod0M: 70, farM: 175, caps: [56, 170]))
        XCTAssertEqual(info.slots.count, ref.slots)
        XCTAssertTrue(info.palette.count > 100 && info.palette.allSatisfy { $0.count == ref.slots && $0.allSatisfy { $0.hasPrefix("#") && $0.count == 7 } })
        for index in 0..<info.looks.count {
            let look = try XCTUnwrap(info.look(of: index))
            XCTAssertTrue(look.shape >= 0 && look.shape < info.shapes.count && look.palette >= 0 && look.palette < info.palette.count, "person \(index)")
            XCTAssertTrue(look.height > 0.85 && look.height < 1.1 && look.phase >= 0 && look.phase < 4.5, "person \(index)")
        }
        // (the strides' looks in the fixture are these people's)
        XCTAssertEqual(info.look(of: 0)?.height, ref.strides[0].height)
        XCTAssertEqual(info.look(of: 0)?.phase, ref.strides[0].phase)

        func rows(_ tick: Int) throws -> [PersonInSight] {
            PeoplePoses.people(packed: try XCTUnwrap(sight.first { $0.tick == tick }, "no sample at tick \(tick)").rows)
        }
        // (Node's numbers to a thousandth of a millimetre, PeopleTests.alike: the two engines' Math
        // may differ in a last bit, as for the cab's frames; from here on `standing` is this engine's own)
        let standing = core.peoplePoses()
        XCTAssertTrue(PeopleTests.alike(standing, try rows(-1)), "before the first tick")
        // (100 of the pavements' people and 13 of the F line's riders on the Ferry Building's platform)
        XCTAssertEqual(standing.count, 113)
        XCTAssertEqual(standing.filter { $0.index >= 1656 + 997 }.count, 13)
        XCTAssertTrue(standing.contains { $0.tier == 0 } && standing.contains { $0.tier == 1 })
        // (the nearest first, all within the view's reach of the cab)
        let cab = SIMD3<Double>(core.frame[.x], 0, core.frame[.z])
        var last = 0.0
        for person in standing {
            let d = simd_length(SIMD3<Double>(person.position.x, 0, person.position.z) - cab)
            XCTAssertGreaterThanOrEqual(d, last - 1e-9)
            XCTAssertLessThanOrEqual(d, info.view.farM + 1e-9)
            if person.tier == 0 { XCTAssertLessThan(d, info.view.lod0M) }
            last = d
        }
        for tick in 0..<600 {
            core.step(PeopleTests.cruise)
            _ = core.takeEvents()
            if tick == 0 || tick == 599 { XCTAssertTrue(PeopleTests.alike(core.peoplePoses(), try rows(tick)), "tick \(tick)") }
        }
        // (ten seconds on: 159 of the pavements' people, 12 of the F line's riders, and 28 of the market's
        // people and the side streets' walkers, whose looks come after the crosswalks')
        XCTAssertEqual(try rows(599).count, 199)
        XCTAssertEqual(try rows(599).filter { $0.index >= 1656 + 997 + 1000 + 24 }.count, 28)

        // the drive's loop: those in sight with every step, standing and under way; a new drive
        // shows everyone where they stood
        core.reset()
        let loop = DriveLoop(core: core, slice: try SliceData.load(Paths.slice), eye: TrafficTests.eye)
        XCTAssertEqual(loop.standing().people, standing)
        XCTAssertEqual(loop.standing().animals, [], "the view draws no dog or pigeon before its first frame")
        let inputs = TrafficTests.cruising()
        var step = loop.standing()
        for _ in 0..<120 { step = loop.advance(dt: core.info.dt, inputs: inputs, pace: .tick(away: false)) }
        XCTAssertEqual(step.people, core.peoplePoses(), "a tick's own people")
        XCTAssertNotEqual(step.people, standing)
        XCTAssertFalse(step.people.isEmpty)
        // (and the plaza's pigeons, from the first tick: the Ferry Building's 18)
        XCTAssertEqual(step.animals, core.animalPoses(), "a tick's own animals")
        XCTAssertEqual(step.animals.filter { $0.kind == .pigeon }.count, 18)
        // (drawn by a display between two ticks: everyone within a tick's walk of where the tick has them)
        let out = loop.update(dt: 1.0 / 90, inputs: TrafficTests.cruising())
        XCTAssertEqual(out.people.count, core.peoplePoses().count)
        XCTAssertEqual(out.animals.count, core.animalPoses().count)
        for (drawn, now) in zip(out.people, core.peoplePoses()) {
            XCTAssertEqual(drawn.index, now.index)
            XCTAssertLessThan(simd_length(drawn.position - now.position), 0.2)
        }

        // beside a race the pavements can be kept empty, and a free drive after it has its people again
        try core.populate(people: try String(contentsOf: Paths.people, encoding: .utf8), inRace: false)
        XCTAssertEqual(core.people, 1656)
        XCTAssertEqual(core.peoplePoses(), standing)
        try core.startRace(rivals: 3, seed: 7)
        XCTAssertEqual(core.peoplePoses(), [])
        XCTAssertEqual(core.peopleDigest(), 0)
        XCTAssertNotNil(core.figures(), "how they look is still told")
        core.reset()
        XCTAssertEqual(core.peoplePoses(), standing)
    }
}
