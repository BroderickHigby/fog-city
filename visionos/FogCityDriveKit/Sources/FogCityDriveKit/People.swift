import Foundation
import simd

/// The people on the pavements as they are drawn (DriveCore.figures(): visionos/core/drive-core.mjs
/// peopleInfo). The people are the web game's own promenade crowd; how each looks is what the
/// game's view picks for them (waterfront/promenade/view.js `lookOf`, followed with the game's own
/// wardrobe by visionos/tools/game-figures.mjs): one body shape of the game's humanoid figure, a
/// row of its palette, a height and a place in the walking cycle. DriveCore.peoplePoses() names a
/// person by their place in `looks`.
public struct PeopleInfo: Decodable, Equatable {
    /// The numbers of the game's view, which the core applies: the full figure within `lod0M` of
    /// the cab and the light one out to `farM`, at most `caps[0]` and `caps[1]` of each at once.
    public struct View: Decodable, Equatable {
        public var lod0M: Double
        public var farM: Double
        public var caps: [Int]
    }
    /// A clip of the figure (PersonInSight.clip counts them): how many frames it has, how many a
    /// second, how long it runs before it comes round again.
    public struct Clip: Decodable, Equatable {
        public var name: String
        public var fps: Double
        public var frames: Int
        public var duration: Double
    }
    /// The walk clip's own pace over the ground (metres a second at the figure's full height) and
    /// its length: a walker's legs turn by how fast they go against it (FigureGait.stride).
    public struct Walk: Decodable, Equatable {
        public var mps: Double
        public var duration: Double
    }
    /// One person's look.
    public struct Look: Equatable {
        /// Their body shape's place in `shapes`.
        public var shape: Int
        /// Their colours' place in `palette`.
        public var palette: Int
        /// The figure's scale.
        public var height: Double
        /// Where in its cycle the figure starts (seconds; view.js `look.phase`).
        public var phase: Double
    }
    /// How many people the pavements have.
    public var count: Int
    public var view: View
    public var clips: [Clip]
    public var walk: Walk
    /// What each of a palette row's colours is of (skin, hair, top and so on), in the row's order.
    public var slots: [String]
    /// The body shapes in use, by the game's names for them (the scene's figure file has their frames).
    public var shapes: [String]
    /// The palette rows in use: a colour a slot, "#rrggbb" (sRGB).
    public var palette: [[String]]
    /// A row `[shape, palette row, height, phase]` a person.
    public var looks: [[Double]]

    /// The look of the person at `index` of the drive's list; nil for a place the list does not have.
    public func look(of index: Int) -> Look? {
        guard index >= 0, index < looks.count else { return nil }
        let row = looks[index]
        guard row.count >= 4, row[0].isFinite, row[1].isFinite, row[2].isFinite, row[3].isFinite else { return nil }
        return Look(shape: Int(row[0].rounded()), palette: Int(row[1].rounded()), height: row[2], phase: row[3])
    }
}

/// One person in sight of the cab at a tick: their place in PeopleInfo.looks, the figure's tier
/// (0 full, 1 light), the clip they play (0 walk, 1 idle, 2 talk: PeopleInfo.clips), the speed that
/// paces a walk (m/s; 0 standing), where their feet are and the way they face (a compass heading).
public struct PersonInSight: Equatable {
    public var index: Int
    public var tier: Int
    public var clip: Int
    public var speed: Double
    public var position: SIMD3<Double>
    public var heading: Double

    public init(index: Int, tier: Int, clip: Int, speed: Double, position: SIMD3<Double>, heading: Double) {
        self.index = index; self.tier = tier; self.clip = clip; self.speed = speed; self.position = position; self.heading = heading
    }

    /// The figure's place in the world as the game's view sets it (view.js: `o3.position.set(x,y,z);
    /// o3.rotation.set(0,-w.heading,0);o3.scale.setScalar(look.height);`): the figure faces -Z, its
    /// feet at its origin.
    public func matrix(height: Double) -> simd_float4x4 {
        let turn = simd_quatf(angle: Float(-heading), axis: SIMD3<Float>(0, 1, 0))
        var m = simd_float4x4(turn)
        let k = Float(height)
        m.columns.0 *= k
        m.columns.1 *= k
        m.columns.2 *= k
        m.columns.3 = SIMD4<Float>(Float(position.x), Float(position.y), Float(position.z), 1)
        return m
    }
}

/// The people in sight as DriveCore.peoplePoses() tells them, and as they are drawn between two
/// ticks. No rule of the game is here: who is in sight, each one's tier and clip are the core's.
public enum PeoplePoses {
    /// A row's length (PEOPLE_ROW in drive-core.mjs): index, tier, clip, speed, x, y, z, heading.
    public static let width = 8
    /// Someone further than this from where they were a tick ago was put there, not walked there
    /// (a new drive stands everyone where they stood when the game loaded): they are drawn where
    /// they are, not on the way there.
    public static let jumpM = 2.0

    /// The people of a packed list (rows of `width` numbers; an unfinished last row is left out).
    public static func people(packed values: [Double]) -> [PersonInSight] {
        guard values.count >= width else { return [] }
        var out: [PersonInSight] = []
        out.reserveCapacity(values.count / width)
        var at = 0
        while at + width <= values.count {
            let index = values[at], tier = values[at + 1], clip = values[at + 2], speed = values[at + 3]
            let place = SIMD3<Double>(values[at + 4], values[at + 5], values[at + 6])
            let heading = values[at + 7]
            if index.isFinite, index >= 0, tier.isFinite, clip.isFinite, place.x.isFinite, place.y.isFinite, place.z.isFinite, heading.isFinite {
                out.append(PersonInSight(index: Int(index.rounded()), tier: min(max(Int(tier.rounded()), 0), 1),
                                         clip: max(Int(clip.rounded()), 0), speed: speed.isFinite ? max(speed, 0) : 0,
                                         position: place, heading: heading))
            }
            at += width
        }
        return out
    }

    /// The people a share `t` (0...1) of the way from one tick's to the next: the later tick's
    /// people, tiers and clips, each one who was also in sight a tick before on their way from
    /// there (where they are and the way they face, by the shorter turn), and one who was not, or
    /// who was put somewhere else, where the later tick has them.
    public static func between(_ a: [PersonInSight], _ b: [PersonInSight], _ t: Double) -> [PersonInSight] {
        guard t < 1, !a.isEmpty, !b.isEmpty else { return b }
        var before: [Int: PersonInSight] = [:]
        before.reserveCapacity(a.count)
        for person in a { before[person.index] = person }
        let share = max(t, 0)
        return b.map { person in
            guard let was = before[person.index] else { return person }
            let gone = person.position - was.position
            guard gone.x * gone.x + gone.z * gone.z < jumpM * jumpM else { return person }
            var mixed = person
            mixed.position = was.position + gone * share
            let turn = person.heading - was.heading
            mixed.heading = was.heading + atan2(sin(turn), cos(turn)) * share
            return mixed
        }
    }
}

/// How a figure's clips are paced, as the web game paces them. A walk does not run on the clock:
/// each drawn frame moves it on by how fast the walker goes against the clip's own pace
/// (waterfront/promenade/gait.mjs stepStride), so the feet do not slide and do not jump when a
/// walker speeds up. The frame a clip shows at a time is the game's (assets/blender/runtime/
/// humanoid-vat.ts clipFrame, which its shader follows). visionos/tests/drift-guard.spec-node.mjs
/// holds both to the game's lines; PeopleTests holds them to the game's numbers.
public enum FigureGait {
    /// The fastest a walk clip is played, in clips a second per clip second (gait.mjs: `Math.min(2.2, …)`).
    public static let topRate = 2.2

    /// A walker's stride after a drawn frame of `dt` seconds at `speed` m/s (gait.mjs stepStride:
    /// `const rate = Math.min(2.2, speed / (walkMps * look.height));
    /// look.stride = ((look.stride ?? look.phase) + dt * rate) % duration;`). `stride`: where it was
    /// (the look's phase before the first step). The stride is the walk clip's time.
    public static func stride(_ stride: Double, height: Double, speed: Double, dt: Double, walk: PeopleInfo.Walk) -> Double {
        guard walk.mps > 0, height > 0, walk.duration > 0, speed.isFinite, dt.isFinite, stride.isFinite else { return 0 }
        let rate = min(topRate, speed / (walk.mps * height))
        return (stride + dt * rate).truncatingRemainder(dividingBy: walk.duration)
    }

    /// The frames a looping clip of `count` frames at `fps` shows at `time` seconds into it
    /// (humanoid-vat.ts clipFrame: `const elapsed = Math.max(timeS, 0) * clip.fps; const f =
    /// elapsed % n; const i0 = Math.floor(f); const i1 = (i0 + 1) % n;`): the game's shader shows
    /// frame `f0` on its way to `f1`, the share `t` of the way there.
    public static func frames(of count: Int, fps: Double, at time: Double) -> (f0: Int, f1: Int, t: Double) {
        guard count > 0, fps.isFinite, time.isFinite else { return (0, 0, 0) }
        let elapsed = max(time, 0) * fps
        let f = elapsed.truncatingRemainder(dividingBy: Double(count))
        let i0 = min(max(Int(f.rounded(.down)), 0), count - 1)
        return (i0, (i0 + 1) % count, f - Double(i0))
    }

    /// The one stored frame nearest what the shader shows (a figure drawn a whole frame at a time).
    public static func nearest(of count: Int, fps: Double, at time: Double) -> Int {
        let (f0, f1, t) = frames(of: count, fps: fps, at: time)
        return t < 0.5 ? f0 : f1
    }

    /// The pose a looping clip of `count` frames at `fps` is in at `time` seconds into it: the two
    /// stored frames the game's shader blends and the share of the way from one to the other.
    public static func pose(of count: Int, fps: Double, at time: Double) -> FigurePose {
        let (f0, f1, t) = frames(of: count, fps: fps, at: time)
        return FigurePose(f0: f0, f1: f1, t: t)
    }
}

/// Where a figure's clip is, as the game's shader draws it (humanoid-vat.ts clipFrame `{ f0, f1, t }`):
/// on its way from the clip's stored frame `f0` to `f1`, the share `t` (0 ..< 1) of the way there.
/// Frames count in the clip (FigureFile.frame(clip:at:) finds them in the file).
public struct FigurePose: Equatable {
    public var f0: Int
    public var f1: Int
    public var t: Double

    public init(f0: Int, f1: Int, t: Double) {
        self.f0 = f0; self.f1 = f1; self.t = t
    }

    /// The one stored frame nearest the pose (a figure drawn a whole frame at a time).
    public var nearest: Int { t < 0.5 ? f0 : f1 }
}

/// The clock of the figures' clips, as the game's view keeps it (view.js render): a time that runs
/// on by each drawn frame, which the idle and talk clips play on from each person's own phase
/// (`startTime = -look.phase`), and a stride a walker, moved on each frame they are drawn walking
/// (`startTime = time - stepStride(…)`).
public struct FigureClock {
    public private(set) var time = 0.0
    public private(set) var strides: [Double]
    private var dt = 0.0
    private let info: PeopleInfo
    private let looks: [PeopleInfo.Look?]

    public init(_ info: PeopleInfo) {
        self.info = info
        looks = (0..<info.looks.count).map { info.look(of: $0) }
        strides = looks.map { $0?.phase ?? 0 }
    }

    /// A drawn frame of `dt` seconds begins (view.js: `time+=dt`).
    public mutating func begin(dt: Double) {
        let step = dt.isFinite ? max(dt, 0) : 0
        self.dt = step
        time += step
    }

    /// The frame of their clip a person shows this drawn frame (0 ..< the clip's frames), the stored
    /// frame nearest their pose. Asked once a person a drawn frame, as pose(of:) is (it is that call).
    public mutating func frame(of person: PersonInSight) -> Int {
        pose(of: person).nearest
    }

    /// Where a person's clip is this drawn frame: the two stored frames of the clip the game's shader
    /// blends and the share of the way between them. Asked once a person a drawn frame: a walker's
    /// stride moves on by the frame. Someone the list does not have, or a clip the figure does not
    /// have, is at the clip's first frame.
    public mutating func pose(of person: PersonInSight) -> FigurePose {
        guard person.clip >= 0, person.clip < info.clips.count, person.index >= 0, person.index < looks.count, let look = looks[person.index] else {
            return FigurePose(f0: 0, f1: 0, t: 0)
        }
        let clip = info.clips[person.clip]
        if person.clip == 0 {
            let next = FigureGait.stride(strides[person.index], height: look.height, speed: person.speed, dt: dt, walk: info.walk)
            strides[person.index] = next
            return FigureGait.pose(of: clip.frames, fps: clip.fps, at: next)
        }
        return FigureGait.pose(of: clip.frames, fps: clip.fps, at: time + look.phase)
    }
}

/// The scene's file of figure frames (visionos/tools/game-figures.mjs bakeFigures, written by
/// export-scene.mjs): the game's humanoid figure at its two levels of detail, for each body shape
/// the people have, one whole mesh frame after another for the walk, idle and talk clips, as the
/// game's own decoder of its animation data poses them. The game poses the figure in its vertex
/// shader; RealityKit has no custom vertex shaders on visionOS, so the app shows a full figure
/// blended between the two stored frames its clip is between (blend), and a light one the stored
/// frame nearest its pose.
///
/// Layout: "FCFG", the header's byte length (uint32), the header (JSON), then the data the
/// header's offsets count into from its own start, little-endian: a level's triangles as uint16
/// corners and a palette slot a vertex as a byte; a shape's frames as uint16 x 3 a vertex (0...65535
/// across the box all its frames lie in) and its normals as int8 x 3 a vertex (127 long).
public struct FigureFile {
    public struct Clip: Decodable, Equatable {
        public var name: String
        /// The clip's first frame among the file's frames.
        public var first: Int
        public var frames: Int
        public var fps: Double
        public var duration: Double
    }
    public struct Shape: Decodable {
        public var id: String
        public var min: [Double]
        public var size: [Double]
        public var positions: Int
        public var normals: Int
    }
    public struct Level: Decodable {
        public var lod: Int
        public var vertices: Int
        public var triangles: Int
        public var indices: Int
        public var slots: Int
        public var shapes: [Shape]
    }
    public struct Header: Decodable {
        public var format: String
        public var version: Int
        public var model: String
        /// How many colours a palette row has.
        public var slots: Int
        public var clips: [Clip]
        /// Frames a shape, all clips together.
        public var frames: Int
        public var lods: [Level]
    }

    public enum ReadError: Error { case notFigures, truncated(String) }

    public let header: Header
    let data: Data
    let body: Int

    public init(data: Data) throws {
        guard data.count >= 8, String(data: data.prefix(4), encoding: .ascii) == "FCFG" else { throw ReadError.notFigures }
        let length = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self).littleEndian })
        guard length > 0, data.count >= 8 + length else { throw ReadError.truncated("header") }
        header = try JSONDecoder().decode(Header.self, from: data.subdata(in: 8..<(8 + length)))
        guard header.format == "fog-city-vision-figures", header.version == 1, header.slots > 0, header.frames > 0 else { throw ReadError.notFigures }
        self.data = data
        body = 8 + length
        for level in header.lods {
            guard level.vertices > 0, level.vertices <= 65536, level.triangles > 0 else { throw ReadError.truncated("lod \(level.lod)") }
            var end = Swift.max(level.indices + level.triangles * 6, level.slots + level.vertices)
            for shape in level.shapes {
                guard shape.min.count == 3, shape.size.count == 3 else { throw ReadError.truncated(shape.id) }
                end = Swift.max(end, shape.positions + header.frames * level.vertices * 6, shape.normals + header.frames * level.vertices * 3)
            }
            guard level.indices >= 0, level.slots >= 0, body + end <= data.count else { throw ReadError.truncated("lod \(level.lod)") }
        }
        for clip in header.clips {
            guard clip.first >= 0, clip.frames > 0, clip.first + clip.frames <= header.frames else { throw ReadError.truncated(clip.name) }
        }
    }

    public init(contentsOf url: URL) throws {
        try self.init(data: Data(contentsOf: url, options: .mappedIfSafe))
    }

    /// A shape's place among a level's shapes, by the game's name for it.
    public func shape(named id: String, lod: Int) -> Int? {
        guard lod >= 0, lod < header.lods.count else { return nil }
        return header.lods[lod].shapes.firstIndex { $0.id == id }
    }

    /// A level's triangles, three corners each.
    public func indices(lod: Int) -> [UInt32] {
        let level = header.lods[lod]
        let at = body + level.indices
        return data.withUnsafeBytes { raw in
            var out: [UInt32] = []
            out.reserveCapacity(level.triangles * 3)
            for i in 0..<(level.triangles * 3) {
                out.append(UInt32(raw.loadUnaligned(fromByteOffset: at + i * 2, as: UInt16.self).littleEndian))
            }
            return out
        }
    }

    /// The palette slot of each of a level's vertices (0 ..< header.slots).
    public func slots(lod: Int) -> [UInt8] {
        let level = header.lods[lod]
        let at = body + level.slots
        return data.withUnsafeBytes { raw in
            var out: [UInt8] = []
            out.reserveCapacity(level.vertices)
            for i in 0..<level.vertices { out.append(raw.load(fromByteOffset: at + i, as: UInt8.self)) }
            return out
        }
    }

    /// Where a palette row's colours are read for a level's vertices: the row is a picture one
    /// texel a slot wide, and a vertex reads the middle of its slot's texel. (The game's shader
    /// reads its palette texture by the vertex's `_SLOT` the same way; a triangle's corners share
    /// a slot, so a triangle is one colour.)
    public func textureCoordinates(lod: Int) -> [SIMD2<Float>] {
        let wide = Float(header.slots)
        return slots(lod: lod).map { SIMD2<Float>((Float($0) + 0.5) / wide, 0.5) }
    }

    /// A frame's vertices (metres, the figure's own frame: +Y up, facing -Z, feet at the origin).
    public func positions(lod: Int, shape: Int, frame: Int) -> [SIMD3<Float>] {
        let level = header.lods[lod]
        let s = level.shapes[shape]
        let n = level.vertices
        let at = body + s.positions + frame * n * 6
        let low = SIMD3<Float>(Float(s.min[0]), Float(s.min[1]), Float(s.min[2]))
        let step = SIMD3<Float>(Float(s.size[0] / 65535), Float(s.size[1] / 65535), Float(s.size[2] / 65535))
        return data.withUnsafeBytes { raw in
            var out: [SIMD3<Float>] = []
            out.reserveCapacity(n)
            for i in 0..<n {
                let o = at + i * 6
                let x = Float(raw.loadUnaligned(fromByteOffset: o, as: UInt16.self).littleEndian)
                let y = Float(raw.loadUnaligned(fromByteOffset: o + 2, as: UInt16.self).littleEndian)
                let z = Float(raw.loadUnaligned(fromByteOffset: o + 4, as: UInt16.self).littleEndian)
                out.append(low + SIMD3<Float>(x, y, z) * step)
            }
            return out
        }
    }

    /// A frame's normals, a vertex each, of length 1.
    public func normals(lod: Int, shape: Int, frame: Int) -> [SIMD3<Float>] {
        let level = header.lods[lod]
        let s = level.shapes[shape]
        let n = level.vertices
        let at = body + s.normals + frame * n * 3
        return data.withUnsafeBytes { raw in
            var out: [SIMD3<Float>] = []
            out.reserveCapacity(n)
            for i in 0..<n {
                let o = at + i * 3
                let x = Float(raw.load(fromByteOffset: o, as: Int8.self))
                let y = Float(raw.load(fromByteOffset: o + 1, as: Int8.self))
                let z = Float(raw.load(fromByteOffset: o + 2, as: Int8.self))
                let v = SIMD3<Float>(x, y, z)
                let long = simd_length(v)
                out.append(long > 0 ? v / long : SIMD3<Float>(0, 1, 0))
            }
            return out
        }
    }

    /// A figure on its way from one stored frame to the next, as the game's shader draws it
    /// (humanoid-vat-three.ts: `vec3 vatP = mix(texelFetch(vatPos, vatTexel(vatF0), 0).xyz,
    /// texelFetch(vatPos, vatTexel(vatF1), 0).xyz, vatA);`): each vertex the share `t` of the way
    /// from where file frame `f0` has it to where `f1` has it, its normal the two frames' normals
    /// mixed by the same share and made length 1 again (the shader turns the rest normal by the two
    /// frames' bone rotations mixed and made length 1, `normalize(mix(vatQ0, vatQ1, vatA))`; the
    /// stored frames hold normals already turned, so they are mixed instead:
    /// visionos/tests/figures.spec-node.mjs measures what that leaves). Writes a level's vertices
    /// into `out` and returns how many: 0, writing nothing, for a level, shape or frame the file
    /// does not have, or room for fewer. At `t` 0 it is frame `f0` as positions() and normals() read it.
    public func blend(lod: Int, shape: Int, from f0: Int, to f1: Int, share t: Float, into out: UnsafeMutableBufferPointer<ParkVertex>) -> Int {
        guard lod >= 0, lod < header.lods.count else { return 0 }
        let level = header.lods[lod]
        let n = level.vertices
        guard shape >= 0, shape < level.shapes.count, f0 >= 0, f0 < header.frames, f1 >= 0, f1 < header.frames, out.count >= n else { return 0 }
        let s = level.shapes[shape]
        let from = body + s.positions + f0 * n * 6
        let to = body + s.positions + f1 * n * 6
        let turnedFrom = body + s.normals + f0 * n * 3
        let turnedTo = body + s.normals + f1 * n * 3
        let low = SIMD3<Float>(Float(s.min[0]), Float(s.min[1]), Float(s.min[2]))
        let step = SIMD3<Float>(Float(s.size[0] / 65535), Float(s.size[1] / 65535), Float(s.size[2] / 65535))
        let share: Float = t.isFinite ? Swift.min(Swift.max(t, 0), 1) : 0
        let up = SIMD3<Float>(0, 1, 0)
        data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            for i in 0..<n {
                let a = from + i * 6
                let b = to + i * 6
                let ax = Float(raw.loadUnaligned(fromByteOffset: a, as: UInt16.self).littleEndian)
                let ay = Float(raw.loadUnaligned(fromByteOffset: a + 2, as: UInt16.self).littleEndian)
                let az = Float(raw.loadUnaligned(fromByteOffset: a + 4, as: UInt16.self).littleEndian)
                let bx = Float(raw.loadUnaligned(fromByteOffset: b, as: UInt16.self).littleEndian)
                let by = Float(raw.loadUnaligned(fromByteOffset: b + 2, as: UInt16.self).littleEndian)
                let bz = Float(raw.loadUnaligned(fromByteOffset: b + 4, as: UInt16.self).littleEndian)
                let p0 = SIMD3<Float>(ax, ay, az)
                let p1 = SIMD3<Float>(bx, by, bz)
                let mixed: SIMD3<Float> = p0 + (p1 - p0) * share
                let position: SIMD3<Float> = low + mixed * step
                let c = turnedFrom + i * 3
                let d = turnedTo + i * 3
                let n0 = SIMD3<Float>(Float(raw.load(fromByteOffset: c, as: Int8.self)), Float(raw.load(fromByteOffset: c + 1, as: Int8.self)),
                                      Float(raw.load(fromByteOffset: c + 2, as: Int8.self)))
                let n1 = SIMD3<Float>(Float(raw.load(fromByteOffset: d, as: Int8.self)), Float(raw.load(fromByteOffset: d + 1, as: Int8.self)),
                                      Float(raw.load(fromByteOffset: d + 2, as: Int8.self)))
                let long0 = simd_length(n0)
                let long1 = simd_length(n1)
                let u0: SIMD3<Float> = long0 > 0 ? n0 / long0 : up
                let u1: SIMD3<Float> = long1 > 0 ? n1 / long1 : up
                let turned: SIMD3<Float> = u0 + (u1 - u0) * share
                let long = simd_length(turned)
                out[i] = ParkVertex(position: position, normal: long > 1e-6 ? turned / long : u0)
            }
        }
        return n
    }

    /// The file's frame for a clip's frame (PersonInSight.clip, FigureClock.frame), kept inside the file.
    public func frame(clip: Int, at frame: Int) -> Int {
        guard clip >= 0, clip < header.clips.count else { return 0 }
        let c = header.clips[clip]
        return c.first + Swift.min(Swift.max(frame, 0), c.frames - 1)
    }
}
