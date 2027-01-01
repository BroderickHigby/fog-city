import Foundation
import simd

/// What one of the park's people in a body holds or wears, as the core hands it over (core/park-life.mjs
/// PARK_BODY_PROP, drive-core.mjs parkBodyPropsPacked): how it is placed on the body (BODY_PROP: `kind`),
/// the near people's id of whom it is on (park-bodies.mjs parkBodyId, CrowdSkinned.id), the figure's
/// hand (`side`: 0 wrL, 1 wrR), the prop's type and tint (as ParkLifeInfo.prop's rows), its basis columns
/// and place as the figure would hold it (`figure`, 12 numbers) and the figure's hand in the world (`at`),
/// which a palm's prop moves from.
public struct ParkBodyProp: Equatable {
    public var kind: Int
    public var id: Int
    public var side: Int
    public var type: Int
    public var tint: Int
    public var figure: [Double]
    public var at: SIMD3<Double>

    /// A prop's numbers in a packed list (PARK_BODY_PROP).
    public static let width = 20
    /// BODY_PROP: lifted with the body, at the body's palm, in its closed hand.
    public static let lifted = 0, palm = 1, held = 2

    /// The figure's hand it is in (near-bodies.js's joint names).
    public var joint: String { side == 0 ? "wrL" : "wrR" }

    /// The props of a packed list (DriveCore.parkBodyProps; an unfinished last row is left out).
    public static func props(packed v: [Double]) -> [ParkBodyProp] {
        var out: [ParkBodyProp] = []
        var at = 0
        while at + width <= v.count {
            let kind: Int = Int(v[at]), id: Int = Int(v[at + 1]), side: Int = Int(v[at + 2])
            let type: Int = Int(v[at + 3]), tint: Int = Int(v[at + 4])
            let figure: [Double] = Array(v[(at + 5)..<(at + 17)])
            let hand: SIMD3<Double> = SIMD3(v[at + 17], v[at + 18], v[at + 19])
            out.append(ParkBodyProp(kind: kind, id: id, side: side, type: type, tint: tint, figure: figure, at: hand))
            at += width
        }
        return out
    }
}

/// Places what the park's people in bodies hold and wear on their posed bodies, as the web game's
/// park-life/index.js attachProp and jointWorld do for one drawn in a body (`rec.near`): a prop on the
/// head, the feet or the hips lifted with the body (`e.wy += near.draw(e, j)`, drawn before the props), a
/// prop in a hand at the body's palm (near.palm: the figure's hand moved to it), a cup, a cone (5 cm up) or
/// a bottle in the closed hand, upright as cupPlace leans it (near.held: `tmpM.compose(tmpP,
/// tmpQ.setFromUnitVectors(UP, tmpUp), tmpS)`). tools/near-pose.mjs placeBodyProp is the same in
/// JavaScript; ParkBodiesTests holds this to the game's own module through a fixture.
public enum ParkBodyProps {
    /// The props as ParkLifeInfo.prop rows (the type, the tint, the basis columns and the place), each on its
    /// person's posed body (`bodies`, by near people's id); one whose person has no body here (a printed look,
    /// a body the scene lacks) as the figure holds it. `cone`: the cone's type (ParkLifeInfo.props).
    public static func rows(_ props: [ParkBodyProp], on bodies: [Int: PosedBody], cone: Int?) -> [Double] {
        var out: [Double] = []
        out.reserveCapacity(props.count * 14)
        for p in props {
            out.append(Double(p.type))
            out.append(Double(p.tint))
            out += placed(p, on: bodies[p.id], cone: cone)
        }
        return out
    }

    /// The rows as the figures hold them (ParkLifeInfo.prop rows): for the app drawing no bodies.
    public static func figures(_ props: [ParkBodyProp]) -> [Double] {
        rows(props, on: [:], cone: nil)
    }

    /// A prop's 12 numbers (basis columns, then place) on `body`, or as the figure holds it without one.
    public static func placed(_ p: ParkBodyProp, on body: PosedBody?, cone: Int?) -> [Double] {
        guard let body else { return p.figure }
        var m = p.figure
        switch p.kind {
        case ParkBodyProp.held:
            // (`if (rec.near && HELD_UPRIGHT.has(p.type) && near.held(m, p.attach.joint, tmpP, tmpUp))`, else at the palm)
            if let cup = CrowdBodyPose.held(body.actor, world: body.world, joint: p.joint) {
                var at = cup.at
                if let cone, p.type == cone { at = SIMD3(at.x + cup.up.x * 0.05, at.y + cup.up.y * 0.05, at.z + cup.up.z * 0.05) }
                let turn = TumblePose.fromUnitVectors(SIMD3(0, 1, 0), cup.up)
                return twelve(BonePose(position: at, turn: turn, scale: SIMD3(repeating: 1)).matrix)
            }
            return atPalm(p, body)
        case ParkBodyProp.palm:
            return atPalm(p, body)
        default:
            // (lifted: the body's lift, which index.js adds to e.wy before it places the props)
            m[10] += body.pose.lift
            return m
        }
    }

    /// jointWorld's `const palm = rec.near ? near.palm(m, name) : null; if (palm) return palm;`: the figure's hand moved to the body's palm.
    static func atPalm(_ p: ParkBodyProp, _ body: PosedBody) -> [Double] {
        var m = p.figure
        guard let palm = CrowdBodyPose.palm(body.actor, world: body.world, joint: p.joint) else { return m }
        m[9] = m[9] - p.at.x + palm.x
        m[10] = m[10] - p.at.y + palm.y
        m[11] = m[11] - p.at.z + palm.z
        return m
    }

    /// A matrix's numbers as a prop row holds them: its basis columns X, Y, Z and its place.
    static func twelve(_ m: simd_double4x4) -> [Double] {
        [m.columns.0.x, m.columns.0.y, m.columns.0.z, m.columns.1.x, m.columns.1.y, m.columns.1.z,
         m.columns.2.x, m.columns.2.y, m.columns.2.z, m.columns.3.x, m.columns.3.y, m.columns.3.z]
    }
}
