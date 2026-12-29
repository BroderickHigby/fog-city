import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The race's NOS bottles as waterfront/race/pickups-view.js draws them, moved as RaceCellView moves
/// them (its update(): the game's bottle over each cell floating and turning, shooting up and
/// shrinking away when taken, popping back when it returns), and seen from far as the game's far cue
/// (glowGeometry, glowMaterial): over each cell that is there a soft beam, its foot brightest, that
/// fades in from `near` to `far` metres from the eye, a narrow core laid over the sky inside it, and
/// a ring on the road, tilted to its slope, that pulses slowly. The gold cell's cue is larger.
///
/// What the app draws differently: the game adds the beam's and the ring's light to what is behind
/// (their colours pass 1); RealityKit blends no added light, so each is a see-through colour (the
/// light over its brightest channel, the picture's alpha times that channel, held to 1), as the
/// race's flames are. The beam turns to the eye (the game's turns to the camera's plane, which a
/// head turn would swing) and fades by its foot's distance (the game's by each corner's).
@MainActor
final class RaceBottles {
    let root = Entity()
    private var motion: RaceCellView
    private let glow: SceneManifest.Race.Cell.Glow?

    private struct Cell {
        var bottle: Entity
        var beam: Entity?
        var ring: Entity?
        var foot: SIMD3<Double>
        var fade: Float = -1
        var pulse: Float = -1
        var lit = true
    }
    private var cells: [Cell] = []

    /// `bottles`: the game's bottle for each type of cell (cloned over each cell). `glowShown`: draw the far cue.
    /// `rings`: where the far cue's rings stand for a course of the list (its own; nil: the opening's, the glow's own).
    init(look: SceneManifest.Race.Cell, cells info: [RaceInfo.Cell], bottles: [String: Entity], dir: URL, glowShown: Bool,
         rings courseRings: [SceneManifest.Race.Cell.Glow.Ring]? = nil, light: (Entity) -> Void) {
        var glow = glowShown ? look.glow : nil
        var parts: (beam: MeshResource, core: MeshResource, ring: MeshResource)?
        var looks: [String: (light: UnlitMaterial, core: UnlitMaterial)] = [:]
        if let g = glow {
            do {
                parts = try Self.glowParts(dir.appendingPathComponent(g.file))
                let alpha = [UInt8](try Data(contentsOf: dir.appendingPathComponent(g.picture.file)))
                guard alpha.count == g.picture.width * g.picture.height else { throw CocoaError(.coderInvalidValue) }
                let plain = try Self.opacity(alpha, width: g.picture.width, height: g.picture.height)
                for kind in look.types {
                    let see = g.seeThrough(kind)
                    var lit = UnlitMaterial(color: Self.colour(linear: see.colour))
                    let added = try Self.opacity(SceneManifest.Race.Cell.Glow.scaled(alpha, gain: see.gain), width: g.picture.width, height: g.picture.height)
                    lit.blending = .transparent(opacity: .init(scale: 1, texture: .init(added)))
                    lit.faceCulling = .none
                    lit.writesDepth = false // (pickups-view.js glowMaterial: no depth written)
                    var core = UnlitMaterial(color: Self.colour(linear: g.coreColour(kind)))
                    core.blending = .transparent(opacity: .init(scale: Float(g.coreAlpha), texture: .init(plain)))
                    core.faceCulling = .none
                    core.writesDepth = false
                    looks[kind] = (lit, core)
                }
            } catch {
                print("[FogCityVision] the NOS cells' far cue could not be made (\(g.file)): \(error)")
                glow = nil
                parts = nil
            }
        }
        motion = RaceCellView(look: look, cells: info)
        self.glow = glow
        root.name = "race-bottles"
        root.isEnabled = false
        let ringList: [SceneManifest.Race.Cell.Glow.Ring] = courseRings ?? glow?.rings ?? []
        var rings: [Int: SceneManifest.Race.Cell.Glow.Ring] = [:]
        for ring in ringList where rings[ring.id] == nil { rings[ring.id] = ring }
        for cell in info {
            let bottle = bottles[cell.kind]?.clone(recursive: true) ?? Entity()
            bottle.name = "nos:\(cell.id)"
            bottle.position = SIMD3(Float(cell.x), Float(cell.y + look.hover), Float(cell.z))
            light(bottle)
            root.addChild(bottle)
            var made = Cell(bottle: bottle, beam: nil, ring: nil, foot: SIMD3(cell.x, cell.y, cell.z))
            if let parts, let ring = rings[cell.id], ring.position.count >= 3, ring.turn.count >= 4,
               let kind = looks[cell.kind] ?? looks.values.first {
                let foot = SIMD3<Float>(Float(ring.position[0]), Float(ring.position[1]), Float(ring.position[2]))
                made.foot = SIMD3(ring.position[0], ring.position[1], ring.position[2])
                // (the beam stands upright at the ring's middle and turns to the eye; its core a little nearer the eye, so drawn over it)
                let beam = Entity()
                beam.name = "nos-beam:\(cell.id)"
                beam.position = foot
                beam.scale = SIMD3(repeating: Float(ring.scale))
                beam.addChild(ModelEntity(mesh: parts.beam, materials: [kind.light]))
                let core = ModelEntity(mesh: parts.core, materials: [kind.core])
                core.position = SIMD3(0, 0, 0.02)
                beam.addChild(core)
                root.addChild(beam)
                let disc = ModelEntity(mesh: parts.ring, materials: [kind.light])
                disc.name = "nos-ring:\(cell.id)"
                disc.transform = Transform(scale: SIMD3(repeating: Float(ring.scale)),
                                           rotation: simd_quatf(ix: Float(ring.turn[0]), iy: Float(ring.turn[1]), iz: Float(ring.turn[2]), r: Float(ring.turn[3])),
                                           translation: foot)
                root.addChild(disc)
                made.beam = beam
                made.ring = disc
            }
            cells.append(made)
        }
    }

    /// One drawn frame: the race's phase and which cells are there (the core's frame), the time the
    /// view moves on (0 while the drive is held) and the eye in the game's frame.
    func update(frame: DriveFrame, dt: Double, eye: SIMD3<Double>) {
        // (race/index.js shows the cells from the grid until the result: here the count, the race and the line's banner)
        let phase = frame.racePhase
        let visible = phase == .countdown || phase == .racing || phase == .banner
        guard let poses = motion.update(dt: dt, visible: visible, ready: { frame.cellReady($0) }) else {
            if root.isEnabled { root.isEnabled = false }
            return
        }
        if !root.isEnabled { root.isEnabled = true }
        for i in cells.indices {
            let pose = i < poses.count ? poses[i] : nil
            let bottle = cells[i].bottle
            if bottle.isEnabled != (pose != nil) { bottle.isEnabled = pose != nil }
            if let pose {
                bottle.transform = Transform(scale: SIMD3(repeating: Float(pose.scale)),
                                             rotation: simd_quatf(angle: Float(pose.spin), axis: SIMD3(0, 1, 0)),
                                             translation: SIMD3(Float(pose.position.x), Float(pose.position.y), Float(pose.position.z)))
            }
            guard let glow, let beam = cells[i].beam, let ring = cells[i].ring else { continue }
            let lit = frame.cellReady(i)
            if lit != cells[i].lit {
                cells[i].lit = lit
                ring.isEnabled = lit
                if !lit { beam.isEnabled = false }
            }
            guard lit else { continue }
            let foot = cells[i].foot
            let fade = Float(glow.beamFade(distance: simd_distance(eye, foot)))
            let shows = fade > 0.002
            if beam.isEnabled != shows { beam.isEnabled = shows }
            if shows {
                beam.orientation = simd_quatf(angle: Float(RaceCellView.facing(from: foot, to: eye)), axis: SIMD3(0, 1, 0))
                if abs(fade - cells[i].fade) > 0.004 {
                    cells[i].fade = fade
                    beam.components.set(OpacityComponent(opacity: fade))
                }
            }
            let pulse = Float(glow.ringGlow(seconds: motion.seconds, x: foot.x, z: foot.z))
            if abs(pulse - cells[i].pulse) > 0.004 {
                cells[i].pulse = pulse
                ring.components.set(OpacityComponent(opacity: pulse))
            }
        }
    }

    /// The beam, its core and the ring as the game builds them (race-cell-glow.fcm nodes "beam", "core", "ring").
    private static func glowParts(_ url: URL) throws -> (beam: MeshResource, core: MeshResource, ring: MeshResource) {
        let file = try FCMeshFile(contentsOf: url)
        var meshes: [String: MeshResource] = [:]
        for node in file.header.nodes {
            guard let part = node.parts.first else { continue }
            var descriptor = MeshDescriptor(name: node.name)
            descriptor.positions = MeshBuffers.Positions(file.positions(part))
            descriptor.normals = MeshBuffers.Normals(file.normals(part))
            descriptor.textureCoordinates = MeshBuffers.TextureCoordinates(file.uvs(part) ?? Array(repeating: SIMD2<Float>(0, 0), count: part.vertexCount))
            descriptor.primitives = .triangles(file.indices(part))
            meshes[node.name] = try MeshResource.generate(from: [descriptor])
        }
        guard let beam = meshes["beam"], let core = meshes["core"], let ring = meshes["ring"] else { throw CocoaError(.coderInvalidValue) }
        return (beam, core, ring)
    }

    /// One byte of alpha a texel (top row first) as an opacity picture read raw, every channel carrying it.
    private static func opacity(_ texels: [UInt8], width: Int, height: Int) throws -> TextureResource {
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        for (i, value) in texels.prefix(width * height).enumerated() { for c in 0..<4 { bytes[i * 4 + c] = value } }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else {
            throw CocoaError(.coderInvalidValue)
        }
        return try TextureResource(image: image, options: .init(semantic: .raw))
    }

    /// A linear colour (held to 0...1) as a UIColor (which is sRGB).
    private static func colour(linear c: SIMD3<Double>) -> UIColor {
        func encoded(_ v: Double) -> CGFloat {
            let x = min(1, max(0, v))
            return CGFloat(x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1 / 2.4) - 0.055)
        }
        return UIColor(red: encoded(c.x), green: encoded(c.y), blue: encoded(c.z), alpha: 1)
    }
}
