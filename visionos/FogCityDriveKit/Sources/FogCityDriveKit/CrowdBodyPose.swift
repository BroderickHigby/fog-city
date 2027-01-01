import Foundation
import simd

/// A figure crowd's person (the race's fans, first) in one of the game's skinned crowd bodies,
/// posed as park-life/near-bodies.js createNearBodies poses them (pose(b, e, j), which draw()
/// calls) from rig.mjs solvePose's joints: the body's bones as made, the anchor at the person's
/// place turned by -heading and scaled to their height (bodyDims's H over the body's own), the
/// pelvis moved to the solved hip centre (the biped root `Bip01` moved), the pelvis, the chest
/// (split over two spine bones), the neck and head turned to the solved frames, the jaw opened by
/// the mouth, each limb bone aimed along its solved limb (the sides swapped for a body whose left
/// arm stands to the right), the shoes turned with the step or aimed at the toes, then stood on the
/// ground: the lower foot at the lower solved ankle and the shoes lifted as HumanFeet lifts them
/// (update(false), no floor), and last the hand that holds a cup closed round it (grip). Where a cup
/// and a phone go on the posed body: held and palm. tools/near-pose.mjs nearFigure, figureGrip,
/// figureHeld and figurePalm line for line; the drift guard
/// holds the game's lines and FigureBodiesTests and ParkBodiesTests hold this to the game's own module
/// through fixtures.
public enum CrowdBodyPose {
    /// near-bodies.js `BONES` (less `Bip01_`).
    public static let boneNames = ["Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head", "MJaw"]
        + ["L", "R"].flatMap { s in ["Clavicle", "UpperArm", "Forearm", "Hand", "Thigh", "Calf", "Foot", "Toe0"].map { "\(s)_\($0)" } }
    /// near-bodies.js `LIMBS`: a body short of one is never drawn (load(): 'failed'; the person stays the figure).
    public static let limbs = ["Pelvis", "L_UpperArm", "R_UpperArm", "L_Forearm", "R_Forearm", "L_Hand", "R_Hand",
                               "L_Thigh", "R_Thigh", "L_Calf", "R_Calf", "L_Foot", "R_Foot"]
    /// near-bodies.js's hand that holds a cup (tools/near-pose.mjs FIGURE_GRIP): `FINGERS`, `CURL` (each
    /// finger's joints and how far each turns in a step), `GRIP_TURN`, `GRIP_LEAN`, `CUP_R`, `CUP_OUT`, the
    /// steps of a finger's close, the cup's middle along the fingers and the palm 8 cm on from the wrist.
    public enum CupGrip {
        public static let fingers = [1, 2, 3, 4]
        public static let curl: [(name: String, turn: Double)] = [("", 0.45), ("1", 0.9), ("2", 0.6)]
        public static let turn = 1.7, lean = 0.6, cupR = 0.038, cupOut = 0.058, along = 0.012, palm = 0.08
        public static let parts = [0.25, 0.15, 0.15, 0.15, 0.15, 0.15]
    }
    /// The finger bones makeBody takes besides BONES (`for (const s of ['L', 'R']) for (const f of FINGERS) for (const [n] of CURL)`).
    public static let fingerNames = ["L", "R"].flatMap { s in CupGrip.fingers.flatMap { f in CupGrip.curl.map { "\(s)_Finger\(f)\($0.name)" } } }

    /// What makeBody works out from a body as made (its bones as the idle clip's first pose leaves
    /// them), its anchor unturned and unscaled: its bones by name, whether the left arm stands to
    /// the right (`flip`: `left > 0`), and each side's sole, the foot's turn in the anchor's frame
    /// with the bind toe-out taken off (shoe contact).
    public struct Actor {
        public var bones: [String: Int]
        public var flip: Bool
        public var soles: [String: SIMD4<Double>]
    }

    /// A solved person: where they stand (`position`, the view's wx, wy, wz) and face, bodyDims's
    /// `H`, the body's own `height`, solvePose's joints and mouth, and pose's switches.
    public struct Figure {
        public var position: SIMD3<Double>
        public var heading: Double
        public var H: Double
        public var height: Double
        public var joints: FanJoints
        public var mouth: Double
        public var upright: Bool
        public var ground: Bool
        public var pointL: Bool
        public var pointR: Bool
        /// The figure's hand that holds a cup ("wrL" or "wrR"; near-bodies.js `e.m.holds`), or nil.
        public var holds: String?

        public init(position: SIMD3<Double>, heading: Double, H: Double, height: Double, joints: FanJoints, mouth: Double,
                    upright: Bool, ground: Bool, pointL: Bool, pointR: Bool, holds: String? = nil) {
            self.position = position
            self.heading = heading
            self.H = H
            self.height = height
            self.joints = joints
            self.mouth = mouth
            self.upright = upright
            self.ground = ground
            self.pointL = pointL
            self.pointR = pointR
            self.holds = holds
        }
    }

    /// The pose: each bone in its parent's frame (`locals`), the anchor's matrix without its scale
    /// (`root`: translate, then turn by -heading), the top bone's matrix in it with the scale, the
    /// lift and the body's place in its stance folded in (`top`), each bone's place in the world
    /// (`world`) and the lift in metres (what draw() returns, which raises the card it holds).
    public struct Posed {
        public var locals: [BonePose]
        public var root: simd_double4x4
        public var top: simd_double4x4
        public var world: [simd_double4x4]
        public var lift: Double
    }

    static func matrix(_ c: [Double]) -> simd_double4x4 {
        simd_double4x4(columns: (SIMD4(c[0], c[1], c[2], c[3]), SIMD4(c[4], c[5], c[6], c[7]), SIMD4(c[8], c[9], c[10], c[11]), SIMD4(c[12], c[13], c[14], c[15])))
    }
    static func compose(_ t: SIMD3<Double>, _ r: SIMD4<Double>, _ s: SIMD3<Double>) -> simd_double4x4 {
        BonePose(position: t, turn: r, scale: s).matrix
    }
    static func content(_ body: NearClipFile.Body, _ dy: Double) -> simd_double4x4 {
        let c = body.content
        return compose(SIMD3(c.t[0], c.t[1] + dy, c.t[2]), SIMD4(c.r[0], c.r[1], c.r[2], c.r[3]), SIMD3(c.s[0], c.s[1], c.s[2]))
    }
    static func at(_ m: simd_double4x4) -> SIMD3<Double> { SIMD3(m.columns.3.x, m.columns.3.y, m.columns.3.z) }
    /// three.js Matrix4.decompose's scale (getWorldScale).
    static func worldScale(_ m: simd_double4x4) -> SIMD3<Double> {
        let c0 = SIMD3(m.columns.0.x, m.columns.0.y, m.columns.0.z), c1 = SIMD3(m.columns.1.x, m.columns.1.y, m.columns.1.z)
        let c2 = SIMD3(m.columns.2.x, m.columns.2.y, m.columns.2.z)
        var sx = simd_length(c0)
        if simd_dot(c0, simd_cross(c1, c2)) < 0 { sx = -sx }
        return SIMD3(sx, simd_length(c1), simd_length(c2))
    }
    /// near-bodies.js rotQ: solvePose's row-by-row turn as a quaternion (Matrix4.set, then setFromRotationMatrix).
    static func rowTurn(_ R: [Double]) -> SIMD4<Double> {
        TumblePose.fromRotation(SIMD3(R[0], R[3], R[6]), SIMD3(R[1], R[4], R[7]), SIMD3(R[2], R[5], R[8]))
    }
    /// Each bone's place in the body's frame: the top bone under `chain`, each other under its parent.
    static func places(_ body: NearClipFile.Body, chain: simd_double4x4, locals: [BonePose]) -> [simd_double4x4] {
        var out: [simd_double4x4] = []
        out.reserveCapacity(locals.count)
        for (j, local) in locals.enumerated() {
            let parent = body.parents[j]
            out.append((parent < 0 ? chain : out[parent]) * local.matrix)
        }
        return out
    }

    /// makeBody's measures of a body whose bones are `names` (its skeleton's order) as made
    /// (`creation`); nil for a body short of a limb bone. `shoeContact`: the soles are made.
    public static func actor(body: NearClipFile.Body, names: [String], creation: [BonePose], shoeContact: Bool = true) -> Actor? {
        var byName: [String: Int] = [:]
        for (j, name) in names.enumerated() where byName[name] == nil { byName[name] = j }
        var bones: [String: Int] = [:]
        for n in boneNames + fingerNames { if let j = byName["Bip01_" + n] { bones[n] = j } }
        guard limbs.allSatisfy({ bones[$0] != nil }) else { return nil }
        let made = content(body, 0)
        let world = places(body, chain: matrix(body.chain), locals: creation).map { made * $0 }
        let left = bones["L_UpperArm"].map { world[$0].columns.3.x } ?? -1
        var soles: [String: SIMD4<Double>] = [:]
        if shoeContact {
            for side in ["L", "R"] {
                guard let foot = bones[side + "_Foot"], let toe = bones[side + "_Toe0"] else { continue }
                let v1 = at(world[toe]) - at(world[foot])
                let yaw = atan2(v1.x, -v1.z)
                soles[side] = TumblePose.multiply(TumblePose.fromAxisAngle(SIMD3(0, 1, 0), yaw), TumblePose.worldTurn(world[foot]))
            }
        }
        return Actor(bones: bones, flip: left > 0, soles: soles)
    }

    /// `figure` in `body` (its bones as made: `creation`) as pose(b, e, j) poses it. `feet`: the
    /// body's shoes for one with shoe contact (NearPoser's), else nil; `clearance`, `most`:
    /// HumanFeet's. `parent`: the crowd's frame (the identity for one in the world's).
    static func pose(body: NearClipFile.Body, actor: Actor, creation: [BonePose], figure: Figure, feet: NearPoser.Feet?,
                     clearance: Double, most: Double, parent: simd_double4x4 = matrix_identity_double4x4) -> Posed {
        let bones = actor.bones, j = figure.joints, s = figure.H / figure.height, count = body.skeleton.count
        var locals = creation
        var anchorY = figure.position.y, stanceY = 0.0, bodyY = 0.0
        // (the chain as the node Bip01 under its parent, so that the pelvis's move moves Bip01 as the page's `bones.root.position.add`)
        var chain = matrix(body.chain), chainParent = matrix_identity_double4x4
        var rootAt = SIMD3<Double>(repeating: 0)
        var rootTurn = SIMD4<Double>(0, 0, 0, 1), rootScale = SIMD3<Double>(repeating: 1)
        if let r = body.root {
            rootAt = SIMD3(r.t[0], r.t[1], r.t[2]); rootTurn = SIMD4(r.r[0], r.r[1], r.r[2], r.r[3]); rootScale = SIMD3(r.s[0], r.s[1], r.s[2])
            chainParent = chain * compose(rootAt, rootTurn, rootScale).inverse
        }
        let turnY = SIMD4<Double>(0, sin(-figure.heading / 2), 0, cos(-figure.heading / 2))
        var anchorWorld = matrix_identity_double4x4, anchorInverse = matrix_identity_double4x4, bodyWorld = matrix_identity_double4x4
        var placed: [simd_double4x4] = [], world = [simd_double4x4](repeating: matrix_identity_double4x4, count: count)
        func update() {
            anchorWorld = parent * compose(SIMD3(figure.position.x, anchorY, figure.position.z), turnY, SIMD3(repeating: s))
            anchorInverse = anchorWorld.inverse
            bodyWorld = anchorWorld * compose(SIMD3(0, stanceY, 0), SIMD4(0, 0, 0, 1), SIMD3(repeating: 1)) * content(body, bodyY)
            if body.root != nil { chain = chainParent * compose(rootAt, rootTurn, rootScale) }
            placed = places(body, chain: chain, locals: locals)
            for k in 0..<count { world[k] = bodyWorld * placed[k] }
        }
        func parentWorld(_ k: Int) -> simd_double4x4 {
            let p = body.parents[k]
            return p >= 0 ? world[p] : bodyWorld * chain
        }
        update()
        let aq = TumblePose.worldTurn(anchorWorld), aqi = TumblePose.conjugate(aq)
        // Rotate a bone by dq (a rotation in the anchor's frame), keeping its children attached.
        func rotateBone(_ k: Int?, _ dq: SIMD4<Double>) {
            guard let k else { return }
            let pq = TumblePose.worldTurn(parentWorld(k))
            let q2 = TumblePose.multiply(TumblePose.multiply(TumblePose.multiply(aq, dq), aqi), TumblePose.worldTurn(world[k]))
            locals[k].turn = TumblePose.multiply(TumblePose.conjugate(pq), q2)
            update()
        }
        // Turn `bone` so that `child` lies along direction dir (anchor frame).
        func aim(_ k: Int?, _ child: Int?, _ dir: SIMD3<Double>) {
            guard let k, let child else { return }
            let v1 = at(world[k]), v2 = TumblePose.unit(at(world[child]) - v1)
            let v3 = TumblePose.rotate(TumblePose.unit(dir), aq)
            let q = TumblePose.fromUnitVectors(v2, v3), pq = TumblePose.worldTurn(parentWorld(k))
            locals[k].turn = TumblePose.multiply(TumblePose.conjugate(pq), TumblePose.multiply(q, TumblePose.worldTurn(world[k])))
            update()
        }
        // pelvis to the solved hip centre
        let pel = bones["Pelvis"]
        if body.root != nil, let pel {
            let v1 = TumblePose.transform(at(world[pel]), anchorInverse)
            let delta = SIMD3(j.P.x / s, j.P.y / s, j.P.z / s) - v1
            var v3 = TumblePose.rotate(delta, aq) * s
            // (move the biped root by delta: anchor frame -> the root's parent's frame)
            let pm = bodyWorld * chainParent
            let ws = worldScale(pm)
            v3 = TumblePose.rotate(v3, TumblePose.conjugate(TumblePose.worldTurn(pm)))
            rootAt += v3 / ws
            update()
        }
        var qa = rowTurn(j.Rp)
        rotateBone(pel, qa)
        // chest relative to the pelvis, split over two spine bones
        let qb = rowTurn(j.Rc)
        var qc = TumblePose.multiply(qb, TumblePose.conjugate(qa))
        let identity = SIMD4<Double>(0, 0, 0, 1), half = GesturePose.slerp(identity, qc, 0.5)
        rotateBone(bones["Spine1"], half); rotateBone(bones["Spine2"], half)
        qa = rowTurn(j.Rh); qc = TumblePose.multiply(qa, TumblePose.conjugate(qb))
        rotateBone(bones["Neck"], GesturePose.slerp(identity, qc, 0.4)); rotateBone(bones["Head"], GesturePose.slerp(identity, qc, 0.6))
        if bones["MJaw"] != nil && figure.mouth > 0.01 { rotateBone(bones["MJaw"], TumblePose.fromAxisAngle(SIMD3(1, 0, 0), 0.22 * figure.mouth)) }
        let L = actor.flip ? "R" : "L", R = actor.flip ? "L" : "R"
        let sides: [(String, SIMD3<Double>, SIMD3<Double>, SIMD3<Double>, SIMD3<Double>, SIMD3<Double>, SIMD3<Double>, SIMD3<Double>)] = [
            (L, j.shL, j.elL, j.wrL, j.hipL, j.knL, j.anL, j.toL), (R, j.shR, j.elR, j.wrR, j.hipR, j.knR, j.anR, j.toR)]
        for (side, sh, el, wr, hip, kn, an, to) in sides {
            aim(bones[side + "_UpperArm"], bones[side + "_Forearm"], el - sh)
            aim(bones[side + "_Forearm"], bones[side + "_Hand"], wr - el)
            aim(bones[side + "_Thigh"], bones[side + "_Calf"], kn - hip)
            aim(bones[side + "_Calf"], bones[side + "_Foot"], an - kn)
            guard let foot = bones[side + "_Foot"] else { continue }
            if figure.upright, let sole = actor.soles[side], !(side == L ? figure.pointL : figure.pointR) {
                // Turn the whole shoe with the step, without importing shin roll.
                let yaw = atan2(to.x - an.x, an.z - to.z)
                let pq = TumblePose.conjugate(TumblePose.worldTurn(parentWorld(foot)))
                locals[foot].turn = TumblePose.multiply(TumblePose.multiply(TumblePose.multiply(pq, aq), TumblePose.fromAxisAngle(SIMD3(0, 1, 0), -yaw)), sole)
                update()
            } else if let toe = bones[side + "_Toe0"] {
                aim(foot, toe, to - an)
            }
        }
        // stand on the ground: put the lower foot where the solved lower ankle is
        if !figure.ground, body.root != nil, let lf = bones["L_Foot"], let rf = bones["R_Foot"] {
            let fl = TumblePose.transform(at(world[lf]), anchorInverse).y, fr = TumblePose.transform(at(world[rf]), anchorInverse).y
            let want = min(j.anL.y, j.anR.y) / s, have = min(fl, fr)
            if let feet {
                bodyY += want - have
                update()
                stanceY = stance(feet, bodyWorld: bodyWorld, anchorInverse: anchorInverse, places: placed, clearance: clearance, most: most)
                update()
            } else {
                anchorY += (want - have) * s
                update()
            }
        }
        // (`if (e.m.holds) grip(b, e.m.holds);`: turnBone turns a bone about a world axis, its children with it)
        if let joint = figure.holds {
            grip(actor, joint: joint, world: { world }) { k, axis, angle in
                let pq = TumblePose.worldTurn(parentWorld(k))
                locals[k].turn = TumblePose.multiply(TumblePose.conjugate(pq), TumblePose.multiply(TumblePose.fromAxisAngle(axis, angle), TumblePose.worldTurn(world[k])))
                update()
            }
        }
        let root = compose(SIMD3(figure.position.x, anchorY, figure.position.z), turnY, SIMD3(repeating: 1))
        let topBone = body.parents.firstIndex(of: -1) ?? 0
        // (the top bone in the root's frame: scale, stance, content, chain, then the bone's own)
        let top = compose(SIMD3(0, stanceY * s, 0), identity, SIMD3(repeating: s)) * content(body, bodyY) * placed[topBone]
        return Posed(locals: locals, root: root, top: top, world: world, lift: feet != nil ? stanceY * s : 0)
    }

    /// near-bodies.js sideOf: the body's side of the figure's hand (`(joint === 'wrL') !== b.flip ? 'L' : 'R'`).
    static func side(_ actor: Actor, _ joint: String) -> String { (joint == "wrL") != actor.flip ? "L" : "R" }
    /// near-bodies.js hasHand: the hand, the forearm and every joint of the four fingers.
    static func hasHand(_ actor: Actor, _ side: String) -> Bool {
        CupGrip.fingers.allSatisfy { f in CupGrip.curl.allSatisfy { actor.bones["\(side)_Finger\(f)\($0.name)"] != nil } }
            && actor.bones[side + "_Hand"] != nil && actor.bones[side + "_Forearm"] != nil
    }
    /// near-bodies.js handFrame: the knuckles' middle, along the fingers, across from the little finger to the index finger, and out of the palm.
    struct HandFrame {
        var knuckles: SIMD3<Double>
        var along: SIMD3<Double>
        var across: SIMD3<Double>
        var palmward: SIMD3<Double>
    }
    static func handFrame(_ actor: Actor, _ world: [simd_double4x4], _ side: String, right: Bool) -> HandFrame? {
        guard let hand = actor.bones[side + "_Hand"], let first = actor.bones[side + "_Finger1"], let fourth = actor.bones[side + "_Finger4"] else { return nil }
        let gh = at(world[hand]), g1 = at(world[first]), g4 = at(world[fourth])
        let gk = SIMD3((g1.x + g4.x) * 0.5, (g1.y + g4.y) * 0.5, (g1.z + g4.z) * 0.5)
        let along = TumblePose.unit(gk - gh)
        var across = g1 - g4
        let d = across.x * along.x + across.y * along.y + across.z * along.z
        across = TumblePose.unit(SIMD3(across.x - along.x * d, across.y - along.y * d, across.z - along.z * d))
        let cross = SIMD3(across.y * along.z - across.z * along.y, across.z * along.x - across.x * along.z, across.x * along.y - across.y * along.x)
        return HandFrame(knuckles: gk, along: along, across: across, palmward: right ? cross : -cross)
    }
    /// near-bodies.js cupPlace: the cup's middle and which way is up for it (leaning GRIP_LEAN at most from the world's up).
    static func cupPlace(_ h: HandFrame) -> (at: SIMD3<Double>, up: SIMD3<Double>) {
        let lean = acos(max(-1, min(1, h.across.y)))
        var up = h.across
        if lean > CupGrip.lean {
            let t = 1 - CupGrip.lean / lean
            up = TumblePose.unit(SIMD3(up.x + (0 - up.x) * t, up.y + (1 - up.y) * t, up.z + (0 - up.z) * t))
        }
        let k = h.knuckles, p = h.palmward, a = h.along
        return (SIMD3(k.x + p.x * CupGrip.cupOut + a.x * CupGrip.along, k.y + p.y * CupGrip.cupOut + a.y * CupGrip.along, k.z + p.z * CupGrip.cupOut + a.z * CupGrip.along), up)
    }
    static func length(_ v: SIMD3<Double>) -> Double { (v.x * v.x + v.y * v.y + v.z * v.z).squareRoot() }
    static func dot(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> Double { a.x * b.x + a.y * b.y + a.z * b.z }
    static func cross(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> SIMD3<Double> {
        SIMD3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
    }
    /// near-bodies.js grip, line for line: the hand on the figure's `joint` side closes round something upright,
    /// thumb side up (the forearm and hand turned about the fingers, half each, GRIP_TURN at most), each finger
    /// closing in steps until its tip is within CUP_R (and 6 mm) of the cup's middle line. `world()` gives each
    /// bone's world matrix as it is now, `turnBone(k, axis, angle)` turns a bone about a world axis.
    static func grip(_ actor: Actor, joint: String, world: () -> [simd_double4x4], turnBone: (Int, SIMD3<Double>, Double) -> Void) {
        let s = side(actor, joint), right = joint == "wrR"
        guard hasHand(actor, s), let forearm = actor.bones[s + "_Forearm"], let hand = actor.bones[s + "_Hand"],
              var frame = handFrame(actor, world(), s, right: right) else { return }
        let along = frame.along
        var wanted = SIMD3(-along.x * along.y, 1 - along.y * along.y, -along.z * along.y)
        if length(wanted) > 0.25 {
            wanted = TumblePose.unit(wanted)
            let turn = max(-CupGrip.turn, min(CupGrip.turn, atan2(dot(cross(frame.across, wanted), along), dot(frame.across, wanted))))
            turnBone(forearm, along, turn * 0.5) // half in the forearm, as an arm does
            turnBone(hand, along, turn * 0.5)
            guard let again = handFrame(actor, world(), s, right: right) else { return }
            frame = again
        }
        let cup = cupPlace(frame)
        let v3 = TumblePose.unit(cross(frame.along, frame.palmward))
        // each finger closes as far as the cup lets it
        for f in CupGrip.fingers {
            var joints: [Int] = []
            for c in CupGrip.curl { if let k = actor.bones["\(s)_Finger\(f)\(c.name)"] { joints.append(k) } }
            guard joints.count == CupGrip.curl.count else { continue }
            let tip = joints[2]
            for part in CupGrip.parts {
                for (i, c) in CupGrip.curl.enumerated() { turnBone(joints[i], v3, c.turn * part) }
                var v1 = at(world()[tip]) - cup.at
                let d = dot(v1, cup.up)
                v1 = SIMD3(v1.x - cup.up.x * d, v1.y - cup.up.y * d, v1.z - cup.up.z * d)
                if length(v1) < CupGrip.cupR + 0.006 { break }
            }
        }
    }
    /// Where near-bodies.js puts a cup in the hand that holds one (held(member, joint, at, upward)), from each
    /// bone's world matrix: its middle and which way is up for it; nil for a body without that hand.
    public static func held(_ actor: Actor, world: [simd_double4x4], joint: String) -> (at: SIMD3<Double>, up: SIMD3<Double>)? {
        let s = side(actor, joint)
        guard hasHand(actor, s), let frame = handFrame(actor, world, s, right: joint == "wrR") else { return nil }
        return cupPlace(frame)
    }
    /// near-bodies.js palm(member, joint): the hand moved 8 cm on from the forearm; nil for a body without them.
    public static func palm(_ actor: Actor, world: [simd_double4x4], joint: String) -> SIMD3<Double>? {
        let s = side(actor, joint)
        guard let hand = actor.bones[s + "_Hand"], let elbow = actor.bones[s + "_Forearm"] else { return nil }
        let v1 = at(world[hand]), v2 = TumblePose.unit(at(world[elbow]) - v1)
        return SIMD3(v1.x - v2.x * CupGrip.palm, v1.y - v2.y * CupGrip.palm, v1.z - v2.z * CupGrip.palm)
    }
    /// HumanFeet update(false) with no floor, for a body whose content is at `bodyWorld` under its
    /// anchor (the stance at rest): the lowest shoe vertex in the anchor's frame, and the stance raised
    /// to keep it `clearance` over the anchor's plane, at most `most` (0 when it is high enough).
    static func stance(_ feet: NearPoser.Feet, bodyWorld: simd_double4x4, anchorInverse: simd_double4x4, places: [simd_double4x4],
                       clearance: Double, most: Double) -> Double {
        guard !feet.positions.isEmpty else { return 0 }
        let inContent = anchorInverse * bodyWorld
        let skinning = zip(places, feet.inverseBinds).map { inContent * ($0 * $1) }
        var low = Double.infinity
        for v in feet.positions.indices {
            let p = feet.positions[v], js = feet.joints[v], ws = feet.weights[v]
            var vy = 0.0
            for k in 0..<4 where ws[k] != 0 {
                let m = skinning[Int(js[k])]
                vy += (m.columns.0.y * p.x + m.columns.1.y * p.y + m.columns.2.y * p.z + m.columns.3.y) * ws[k]
            }
            low = min(low, vy)
        }
        return low.isFinite && low < clearance ? min(most, clearance - low) : 0
    }
}
