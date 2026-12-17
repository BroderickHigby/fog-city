import Foundation
import simd

/// The race's NOS bottles as waterfront/race/pickups-view.js moves them, a drawn frame at a time
/// (its update(dt, visible, ready) and collected(id)): each bottle floats and turns over its cell; a
/// taken one shoots up, spins and shrinks away in `fly` seconds; one that comes back pops to a little
/// over its size and settles. The numbers are scene.json's (export-scene.mjs CELL_VIEW, held to the
/// game's lines by the drift guard); RaceCellsTests replays the game's own view (reference-race-cells.json).
///
/// The game's race tells the view `collected` the tick a cell is taken, the only way a ready cell
/// stops being ready; here a cell seen ready at the last frame shown and not ready now was taken.
public struct RaceCellView {
    /// Where a bottle stands: its origin, its turn about the vertical (rad) and its size.
    public struct Pose: Equatable {
        public var position: SIMD3<Double>
        public var spin: Double
        public var scale: Double

        public init(position: SIMD3<Double>, spin: Double, scale: Double) {
            self.position = position
            self.spin = spin
            self.scale = scale
        }
    }

    public let look: SceneManifest.Race.Cell
    public let cells: [RaceInfo.Cell]
    /// The view's clock (s): it runs only in frames that show the race.
    public private(set) var seconds = 0.0
    private var gone: [Int: Double] = [:]
    private var back: [Int: Double] = [:]
    private var there: [Bool?]

    public init(look: SceneManifest.Race.Cell, cells: [RaceInfo.Cell]) {
        self.look = look
        self.cells = cells
        there = Array(repeating: nil, count: cells.count)
    }

    /// One drawn frame: `ready(i)` whether the cell at index i of `cells` is there. Each cell's bottle
    /// (nil where the game hides it), or nil for the whole frame when the race is not shown.
    public mutating func update(dt: Double, visible: Bool, ready: (Int) -> Bool) -> [Pose?]? {
        guard visible else { return nil }
        seconds += dt
        var out = [Pose?](repeating: nil, count: cells.count)
        for (i, cell) in cells.enumerated() {
            let isThere = ready(i)
            if there[i] == true && !isThere { gone[cell.id] = 0 }
            there[i] = isThere
            let rate = look.spin[cell.kind] ?? look.spin["boost"] ?? 0
            let spin = seconds * rate + Double(cell.id) * look.spinPhase
            let base = SIMD3(cell.x, cell.y + look.hover, cell.z)
            if !isThere {
                let t = gone[cell.id].map { $0 + dt } ?? look.fly
                gone[cell.id] = t
                back[cell.id] = nil
                // (the bottle shoots up, spins fast and shrinks away)
                if t < look.fly {
                    let f = t / look.fly
                    out[i] = Pose(position: SIMD3(base.x, base.y + f * look.flyLift, base.z), spin: spin + f * look.flySpin,
                                  scale: (1 + look.flySwell * f) * (1 - f * f))
                }
                continue
            }
            var scale = 1.0
            if gone[cell.id] != nil { gone[cell.id] = nil; back[cell.id] = 0 }
            if let was = back[cell.id] {
                let t = was + dt
                if t >= look.pop { back[cell.id] = nil } else { back[cell.id] = t }
                let f = min(1, t / look.pop)
                scale = f < look.popTurn ? f / look.popTurn * look.popPeak : look.popPeak - (look.popPeak - 1) * (f - look.popTurn) / (1 - look.popTurn)
            }
            // (it floats: a slow bob)
            out[i] = Pose(position: SIMD3(base.x, base.y + sin(seconds * look.bobRate + Double(cell.id)) * look.bob, base.z), spin: spin, scale: scale)
        }
        return out
    }

    /// The turn about the vertical that faces a quad's +z from `from` to `eye` (the game's beam turns
    /// to the camera in its vertex shader; on a headset it turns to the eye, which a head turn does not move).
    public static func facing(from: SIMD3<Double>, to eye: SIMD3<Double>) -> Double {
        atan2(eye.x - from.x, eye.z - from.z)
    }
}

public extension SceneManifest.Race.Cell.Glow {
    /// The beam at `distance` m from the eye: none within `near`, whole past `far` (GLSL smoothstep).
    func beamFade(distance: Double) -> Double {
        let t = min(1, max(0, (distance - near) / (far - near)))
        return t * t * (3 - 2 * t)
    }

    /// The ring's glow at the view's clock `seconds`, for a ring standing at x, z.
    func ringGlow(seconds: Double, x: Double, z: Double) -> Double {
        (pulseBase + pulseSwing * sin(seconds * pulse + x * pulseX + z * pulseZ)) * ringGain
    }

    /// A type's light (linear, its channels may pass 1).
    func light(_ kind: String) -> SIMD3<Double> {
        let c = colour[kind] ?? colour["boost"] ?? [1, 1, 1]
        return c.count >= 3 ? SIMD3(c[0], c[1], c[2]) : SIMD3(1, 1, 1)
    }

    /// The colour the beam's core lays over the sky for a type (linear).
    func coreColour(_ kind: String) -> SIMD3<Double> {
        (light(kind) * coreShade + SIMD3(repeating: coreLift)).clamped(lowerBound: SIMD3(repeating: 0), upperBound: SIMD3(repeating: 1))
    }

    /// The light a type adds, drawn as a see-through colour where nothing adds light: the colour
    /// over its brightest channel, and that channel, by which the picture's alpha is scaled (to at most 1).
    func seeThrough(_ kind: String) -> (colour: SIMD3<Double>, gain: Double) {
        let c = light(kind), top = max(c.x, c.y, c.z)
        return top > 0 ? (c / top, top) : (SIMD3(repeating: 0), 0)
    }

    /// A picture of alphas (one byte a texel) scaled by `gain` and held to 1.
    static func scaled(_ alpha: [UInt8], gain: Double) -> [UInt8] {
        alpha.map { UInt8(min(255, (Double($0) * gain).rounded())) }
    }
}
