import Foundation
import simd

/// A canvas tote hanging from a near body's hand, as the web game hangs one
/// (waterfront/promenade/market-bags.js createMarketBags `add`, which promenade/view.js calls for
/// each near body whose person carries one, after the head's glance: `if(w.tote)bags.add(w,
/// humans.rootOf(rigId))`; a jogger's runner body has none, and one in a tumble goes on before it).
/// The middle of the straps sits at the fingers of the hand on the person's side (an odd id: the
/// left), the bag turned with the body and canted 0.14 rad out from the swinging thigh, a little
/// bigger or smaller and one of five colours by the id. The drive core says who carries one
/// (core/near-bodies.mjs `totesPacked`, drive-core.mjs nearTotesPacked); NearPoser hangs it from
/// the hand it poses. visionos/tools/near-pose.mjs `nearTote` is the same in JavaScript, held to
/// the game's own bags on the game's own bodies by visionos/tests/near-totes.spec-node.mjs.
public struct NearTote: Equatable {
    /// The middle of the straps in the world: where the grip bone is.
    public var position: SIMD3<Double>
    /// The body's turn about up (PlayerBodies `root.rotation.y`: -yaw).
    public var turn: Double
    /// The cant out from the thigh about the bag's long seam (market-bags.js `Math.sign(across)*.14`).
    public var cant: Double
    /// market-bags.js `pose.scale.setScalar(.93+(w.id%5)*.025)`.
    public var scale: Double
    /// Which of `colours` (`COLORS[w.id%COLORS.length]`).
    public var colour: Int

    public init(position: SIMD3<Double>, turn: Double, cant: Double, scale: Double, colour: Int) {
        self.position = position
        self.turn = turn
        self.cant = cant
        self.scale = scale
        self.colour = colour
    }

    /// market-bags.js `COLORS`, sRGB hex: each tote's colour, by which the bag's own colours are multiplied.
    public static let colours = ["#d9b785", "#90a68f", "#e1c8a5", "#b59472", "#af9a87"]
    /// market-bags.js: `pose.rotation.set(0,root.rotation.y,Math.sign(across)*.14,'YXZ')`.
    public static let cantAngle = 0.14

    /// The bones a tote hangs from in a skeleton named `names` (its order): each hand's
    /// `Bip01_<side>_Finger21`, else its `Bip01_<side>_Finger2` (market-bags.js `getObjectByName`).
    public static func grips(names: [String]) -> (left: Int?, right: Int?) {
        func grip(_ side: String) -> Int? {
            names.firstIndex(of: "Bip01_\(side)_Finger21") ?? names.firstIndex(of: "Bip01_\(side)_Finger2")
        }
        return (grip("L"), grip("R"))
    }

    /// The tote of person `id` whose body stands with its root at `rootAt` turned by -`yaw` about
    /// up, the grip bones of its hands `grips`, its bone `bone` in the world `hand(bone)`; nil
    /// when the hand on their side has no grip bone (market-bags.js `if(!grip)return;`).
    public static func hung(id: Int, rootAt: SIMD3<Double>, yaw: Double, grips: (left: Int?, right: Int?), hand: (Int) -> SIMD3<Double>) -> NearTote? {
        let side = id % 2 != 0 ? grips.left : grips.right
        guard let grip = side else { return nil }
        let at = hand(grip)
        // (market-bags.js: `const yaw=-root.rotation.y,across=(hand.x-rootPos.x)*Math.cos(yaw)+(hand.z-rootPos.z)*Math.sin(yaw);`)
        let across = (at.x - rootAt.x) * cos(yaw) + (at.z - rootAt.z) * sin(yaw)
        let sign: Double = across > 0 ? 1 : across < 0 ? -1 : 0
        let k = ((id % colours.count) + colours.count) % colours.count
        return NearTote(position: at, turn: -yaw, cant: sign * cantAngle, scale: 0.93 + Double(k) * 0.025, colour: k)
    }

    /// The bag's matrix as Object3D.updateMatrix composes it: its place, the turn about up, then
    /// the cant (Euler 'YXZ' with no turn about x), and its size.
    public var matrix: simd_double4x4 {
        let cy = cos(turn), sy = sin(turn), cz = cos(cant), sz = sin(cant)
        let ry = simd_double4x4(columns: (SIMD4(cy, 0, -sy, 0), SIMD4(0, 1, 0, 0), SIMD4(sy, 0, cy, 0), SIMD4(0, 0, 0, 1)))
        let rz = simd_double4x4(columns: (SIMD4(cz, sz, 0, 0), SIMD4(-sz, cz, 0, 0), SIMD4(0, 0, 1, 0), SIMD4(0, 0, 0, 1)))
        var m = ry * rz
        m.columns.0 *= scale
        m.columns.1 *= scale
        m.columns.2 *= scale
        m.columns.3 = SIMD4(position.x, position.y, position.z, 1)
        return m
    }

    /// `matrix` in single precision, for RealityKit's transform.
    public var transform: simd_float4x4 {
        let m = matrix
        func single(_ c: SIMD4<Double>) -> SIMD4<Float> { SIMD4<Float>(Float(c.x), Float(c.y), Float(c.z), Float(c.w)) }
        return simd_float4x4(columns: (single(m.columns.0), single(m.columns.1), single(m.columns.2), single(m.columns.3)))
    }

    /// A share `t` of the way from `a` to `b` (the same person's tote a tick apart): its place
    /// straight, its turn by the shorter way, its cant straight (it flips as the hand crosses the hips).
    public static func between(_ a: NearTote, _ b: NearTote, _ t: Double) -> NearTote {
        var mixed = b
        mixed.position = a.position + (b.position - a.position) * t
        let turned = b.turn - a.turn
        mixed.turn = a.turn + atan2(sin(turned), cos(turned)) * t
        mixed.cant = a.cant + (b.cant - a.cant) * t
        return mixed
    }

    /// Who carries a tote, from a packed list (drive-core.mjs nearTotesPacked: their ids).
    public static func carriers(packed values: [Double]) -> Set<Int> {
        Set(values.filter { $0.isFinite }.map { Int($0.rounded()) })
    }

    /// `colours[k]` as three.js makes it: linear RGB (Color.set of an sRGB hex).
    public static func linear(_ k: Int) -> SIMD3<Double> {
        let hex = colours[((k % colours.count) + colours.count) % colours.count].dropFirst()
        let value = Int(hex, radix: 16) ?? 0
        func channel(_ shift: Int) -> Double {
            let c = Double((value >> shift) & 0xff) / 255
            return c < 0.04045 ? c * 0.0773993808 : pow(c * 0.9478672986 + 0.0521327014, 2.4)
        }
        return SIMD3(channel(16), channel(8), channel(0))
    }
}
