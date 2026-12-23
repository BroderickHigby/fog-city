import Foundation
import simd

/// The kinds of animal the promenade has (ANIMALS in visionos/core/animals.mjs).
public enum AnimalKind: Int, Equatable {
    case dog = 0
    case pigeon = 1
}

/// One of the promenade's animals after a tick, as DriveCore.animalPoses() tells it (the web game's
/// waterfront/promenade/view.js render, run by the drive core: visionos/core/animals.mjs): its kind;
/// its key (a dog: its walker's place among the crowd's people; a pigeon: its place in the flocks);
/// where its feet are; the way it faces (a compass heading); its pose (a dog: its trot's phase, 0 to
/// 1; a pigeon: 1 while it pecks); its weight (a dog: how far its trot has eased in, 0 to 1) and
/// its coat (a dog: its tint's place in the scene's coatTints).
public struct AnimalInSight: Equatable {
    public var kind: AnimalKind
    public var key: Int
    public var position: SIMD3<Double>
    public var heading: Double
    public var pose: Double
    public var weight: Double
    public var coat: Int

    public init(kind: AnimalKind, key: Int, position: SIMD3<Double>, heading: Double, pose: Double, weight: Double, coat: Int) {
        self.kind = kind; self.key = key; self.position = position; self.heading = heading; self.pose = pose; self.weight = weight; self.coat = coat
    }

    /// The animal's place in the world as the game's view sets it (view.js: `o3.position.set(x,dy,z);
    /// o3.rotation.set(0,-h,0);o3.scale.setScalar(1);` for a dog, and the same for a pigeon): the
    /// shape faces -Z, its feet at its origin.
    public func matrix() -> simd_float4x4 {
        var m = simd_float4x4(simd_quatf(angle: Float(-heading), axis: SIMD3<Float>(0, 1, 0)))
        m.columns.3 = SIMD4<Float>(Float(position.x), Float(position.y), Float(position.z), 1)
        return m
    }
}

/// The animals as DriveCore.animalPoses() tells them, and as they are drawn between two ticks. No
/// rule of the game is here: which are shown, where each is and its pose are the core's.
public enum AnimalPoses {
    /// A row's length (ANIMAL_ROW in visionos/core/animals.mjs): kind, key, x, y, z, heading, pose, weight, coat.
    public static let width = 9
    /// An animal further than this from where it was a tick ago was put there (a new drive), not
    /// walked there: it is drawn where it is, not on the way there.
    public static let jumpM = 2.0

    /// The animals of a packed list (rows of `width` numbers; an unfinished last row, and a row of
    /// a kind this does not know, are left out).
    public static func animals(packed values: [Double]) -> [AnimalInSight] {
        guard values.count >= width else { return [] }
        var out: [AnimalInSight] = []
        out.reserveCapacity(values.count / width)
        var at = 0
        while at + width <= values.count {
            let row = values[at..<(at + width)].map { $0 }
            at += width
            guard row.allSatisfy({ $0.isFinite }), let kind = AnimalKind(rawValue: Int(row[0].rounded())), row[1] >= 0 else { continue }
            out.append(AnimalInSight(kind: kind, key: Int(row[1].rounded()), position: SIMD3(row[2], row[3], row[4]), heading: row[5],
                                     pose: row[6], weight: min(max(row[7], 0), 1), coat: max(Int(row[8].rounded()), 0)))
        }
        return out
    }

    /// One number for an animal of a kind.
    static func id(_ animal: AnimalInSight) -> Int { animal.kind.rawValue << 40 | animal.key }

    /// The animals a share `t` (0...1) of the way from one tick's to the next: the later tick's,
    /// each that was also shown a tick before on its way from there (where it is and the way it
    /// faces, by the shorter turn; a dog's trot by the shorter way round and its weight between;
    /// a pigeon pecking as the later tick has it), and one that was not, or that was put
    /// somewhere else, as the later tick has it.
    public static func between(_ a: [AnimalInSight], _ b: [AnimalInSight], _ t: Double) -> [AnimalInSight] {
        guard t < 1, !a.isEmpty, !b.isEmpty else { return b }
        var before: [Int: AnimalInSight] = [:]
        before.reserveCapacity(a.count)
        for animal in a { before[id(animal)] = animal }
        let share = max(t, 0)
        return b.map { animal in
            guard let was = before[id(animal)] else { return animal }
            let gone = animal.position - was.position
            guard gone.x * gone.x + gone.z * gone.z < jumpM * jumpM else { return animal }
            var mixed = animal
            mixed.position = was.position + gone * share
            let turn = animal.heading - was.heading
            mixed.heading = was.heading + atan2(sin(turn), cos(turn)) * share
            if animal.kind == .dog {
                var step = animal.pose - was.pose
                step -= step.rounded()
                let phase = was.pose + step * share
                mixed.pose = phase - floor(phase)
                mixed.weight = was.weight + (animal.weight - was.weight) * share
            }
            return mixed
        }
    }
}

/// The shapes the app shows the animals in. The game's view draws each kind with one instanced
/// mesh whose shader mixes the shape's keys by each instance's weights; RealityKit on visionOS has
/// no such shader, so the app makes a mesh for each of a few poses and shows the nearest: a dog's
/// standing shape, and its trot at `phases` steps round, half and fully eased in; a pigeon's
/// standing shape and its peck.
public enum AnimalFrames {
    /// Steps round the trot the app makes a dog's shape at (the view's 8 keys and the points halfway between).
    public static let phases = 16
    /// How far the trot is eased in at each of the app's levels of it.
    public static let levels: [Double] = [0.5, 1]
    /// How many shapes a dog has: standing, and every step at every level.
    public static let dogFrames = 1 + levels.count * phases

    /// The trot's key weights the game's view gives a dog at its phase and weight (view.js render:
    /// `const sample=gait.phase*8, key=Math.floor(sample), mix=sample-key; weights.fill(0);
    /// weights[key]=gait.weight*(1-mix); weights[(key+1)%8]=gait.weight*mix;`).
    public static func dogWeights(phase: Double, weight: Double, keys: Int = 8) -> [Double] {
        var weights = [Double](repeating: 0, count: max(keys, 0))
        guard keys > 1, phase.isFinite, weight.isFinite else { return weights }
        let sample = phase * Double(keys), floored = floor(sample), mix = sample - floored
        let key = ((Int(floored) % keys) + keys) % keys
        weights[key] = weight * (1 - mix)
        weights[(key + 1) % keys] = weight * mix
        return weights
    }

    /// The shape shown for a dog at its phase and weight: 0, standing, while its trot is eased in
    /// less than a quarter; else 1 + level * phases + step, the nearest step round the trot at the
    /// nearer level.
    public static func dogFrame(phase: Double, weight: Double) -> Int {
        guard phase.isFinite, weight.isFinite, weight >= 0.25 else { return 0 }
        let level = weight < 0.75 ? 0 : 1
        let step = ((Int((phase * Double(phases)).rounded()) % phases) + phases) % phases
        return 1 + level * phases + step
    }

    /// The phase and weight a dog's shape shows (`frame` as dogFrame gives it; 0 standing).
    public static func dogPose(frame: Int) -> (phase: Double, weight: Double) {
        guard frame > 0, frame < dogFrames else { return (0, 0) }
        return (Double((frame - 1) % phases) / Double(phases), levels[(frame - 1) / phases])
    }

    /// The shape shown for a pigeon: 0 standing, 1 pecking (the view's peck weight is 0 or 1).
    public static func pigeonFrame(pose: Double) -> Int { pose >= 0.5 ? 1 : 0 }

    /// The key weights of a pigeon's shape (its one key, the peck).
    public static func pigeonWeights(frame: Int) -> [Double] { [frame == 1 ? 1 : 0] }
}

/// One of the animals' shapes in the scene's animals.fcm (visionos/tools/export-scene.mjs
/// exportAnimals, from the shapes the game's view merges with its own flatten): its standing shape
/// and each of its keys at full weight, part by part (a dog: its coat, then the rest), with the
/// same corners, normals, palette places and triangles. Any pose is the standing shape plus each
/// key's offset at its weight, as three morphs it in the game's shader.
public struct AnimalShape {
    public struct Part {
        /// The part's material in the file.
        public var material: Int
        public var base: [SIMD3<Float>]
        /// Each key's corners at full weight.
        public var keys: [[SIMD3<Float>]]
        public var normals: [SIMD3<Float>]
        public var uvs: [SIMD2<Float>]
        public var indices: [UInt32]
    }
    public enum ShapeError: Error, Equatable {
        case missing(String)
        case mismatched(String)
    }

    public let name: String
    public let parts: [Part]
    public var keyCount: Int { parts.first?.keys.count ?? 0 }
    public var triangles: Int { parts.reduce(0) { $0 + $1.indices.count / 3 } }

    /// The shape of `file` whose standing node is named `stand` and whose keys are the nodes `keys`.
    public init(file: FCMeshFile, stand: String, keys: [String]) throws {
        let node = { (name: String) throws -> FCMeshFile.Node in
            guard let found = file.header.nodes.first(where: { $0.name == name }) else { throw ShapeError.missing(name) }
            return found
        }
        let standing = try node(stand)
        let keyed = try keys.map(node)
        var parts: [Part] = []
        for (i, part) in standing.parts.enumerated() {
            let base = file.positions(part)
            var keyCorners: [[SIMD3<Float>]] = []
            for key in keyed {
                guard i < key.parts.count, key.parts[i].vertexCount == part.vertexCount else { throw ShapeError.mismatched(key.name) }
                keyCorners.append(file.positions(key.parts[i]))
            }
            parts.append(Part(material: part.material, base: base, keys: keyCorners, normals: file.normals(part),
                              uvs: file.uvs(part) ?? [SIMD2<Float>](repeating: .zero, count: part.vertexCount), indices: file.indices(part)))
        }
        name = stand
        self.parts = parts
    }

    /// How many corners the shape has, its parts' one after another.
    public var vertexCount: Int { parts.reduce(0) { $0 + $1.base.count } }

    /// Where part `part`'s corners begin among the shape's (its parts' one after another).
    public func firstVertex(of part: Int) -> Int {
        var at = 0
        for k in 0..<min(max(part, 0), parts.count) { at += parts[k].base.count }
        return at
    }

    /// The box every pose of part `part` lies in: its standing corners' and every key's at full
    /// weight (a dog's trot moves the standing shape toward two keys by weights that add up to
    /// its ease, never more than one); nil for a part it does not have.
    public func bounds(part: Int) -> (min: SIMD3<Float>, max: SIMD3<Float>)? {
        guard part >= 0, part < parts.count, !parts[part].base.isEmpty else { return nil }
        let p = parts[part]
        var low = p.base[0]
        var high = p.base[0]
        for corner in p.base {
            low = simd_min(low, corner)
            high = simd_max(high, corner)
        }
        for key in p.keys {
            for corner in key {
                low = simd_min(low, corner)
                high = simd_max(high, corner)
            }
        }
        return (low, high)
    }

    /// The shape at the keys' `weights` written into `out`: each part's corners one after another
    /// (part k's from firstVertex(of: k)), mixed as positions(part:weights:) mixes them, with their
    /// standing normals (the game's shader moves the corners only: the view keeps no key's normals).
    /// This is the pose the game's shader draws at any weights, where the app's few made poses
    /// (AnimalFrames) are only the nearest of them. Returns the corners written; none when `out`
    /// has fewer than vertexCount.
    public func write(weights: [Double], into out: UnsafeMutableBufferPointer<ParkVertex>) -> Int {
        let n = vertexCount
        guard n > 0, out.count >= n else { return 0 }
        var at = 0
        for p in parts {
            // (the keys that weigh anything: a dog's trot has two at most)
            var keys: [Int] = []
            var shares: [Float] = []
            for (k, key) in p.keys.enumerated() where k < weights.count && weights[k] != 0 && weights[k].isFinite && key.count == p.base.count {
                keys.append(k)
                shares.append(Float(weights[k]))
            }
            for v in 0..<p.base.count {
                let standing = p.base[v]
                var corner = standing
                for j in 0..<keys.count {
                    let offset: SIMD3<Float> = p.keys[keys[j]][v] - standing
                    corner += offset * shares[j]
                }
                out[at + v] = ParkVertex(position: corner, normal: p.normals[v])
            }
            at += p.base.count
        }
        return n
    }

    /// Where each corner of the part at `part` is at the keys' `weights` (one a key; a key left
    /// out weighs nothing): the standing corner plus each key's offset from it at its weight.
    public func positions(part: Int, weights: [Double]) -> [SIMD3<Float>] {
        guard part >= 0, part < parts.count else { return [] }
        let p = parts[part]
        var out = p.base
        for (k, key) in p.keys.enumerated() where k < weights.count && weights[k] != 0 && weights[k].isFinite {
            let w = Float(weights[k])
            for v in out.indices { out[v] += (key[v] - p.base[v]) * w }
        }
        return out
    }
}
