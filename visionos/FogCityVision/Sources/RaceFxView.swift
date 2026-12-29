import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The race's own effects as the web game draws them (waterfront/race/fx.js and its views), from the
/// drive core's readings (RaceFx, one a tick of a race): the tyre smoke of every drifting car (one
/// LowLevelMesh of the quads RaceSmoke writes as tyre-smoke-view.js does, back to front from the
/// eye, lit by the sky with the game's rounded normals), the rubber a drift lays (a ring of
/// SKID.count flat bands, RaceRubber, fading out over a minute), the sparks off the player's car
/// (fx.js's streaks, RaceSparks) and the boost's flames at the player's and Dax's rear bumpers (the
/// game's cones, halos and the light on the road, placed and sized as fx.js does, RaceFlames).
///
/// What the app draws differently: RealityKit takes no alpha a vertex, so each quad's alpha picks a
/// step of a picture of alphas (RaceSmoke.levelTexels, RaceRubber.levelTexels); the game's additive
/// glows (sparks, flames, halos, the light on the road) are blended as see-through colours instead;
/// the flame's shader (knots running back along it) is baked into 16 steps of its run; the smoke's
/// lamp light at night and the low sun shining through it are not carried, nor the bands' pull
/// toward the camera (they lie where they were laid, SKID.lift over the road). This only draws.
@MainActor
final class RaceFxView {
    let root = Entity()
    private let look: SceneManifest.RaceFxShapes
    private let smoke: RaceSmoke
    private var rubber: RaceRubber

    struct LitVertex {
        var position: SIMD3<Float>
        var normal: SIMD3<Float>
        var uv: SIMD2<Float>
    }

    struct FlatVertex {
        var position: SIMD3<Float>
        var uv: SIMD2<Float>
    }

    // The smoke: one mesh of quads, the player's own and the rest merged back to front.
    private let smokeMesh: LowLevelMesh
    private let smokeCapacity: Int
    private var smokeModel: ModelEntity?
    private let smokeMaterial: PhysicallyBasedMaterial
    private let light: (Entity) -> Void

    // The rubber: a ring of bands, each written once when laid and its fade every half second.
    private let rubberMesh: LowLevelMesh
    private var rubberModel: ModelEntity?
    private let rubberMaterial: UnlitMaterial
    private var rubberFaded = -Double.infinity
    private var rubberBounds: (low: SIMD3<Float>, high: SIMD3<Float>)?

    // The sparks: one mesh of streaks, those of one step of their life a part.
    private static let sparkSteps = 4
    private let sparkMesh: LowLevelMesh
    private var sparkModel: ModelEntity?
    private let sparkMaterials: [UnlitMaterial]

    // The flames: a group a car (the player's, Dax's), its cones, halos and the light on the road.
    private struct FlameGroup {
        let entity: Entity
        var cones: [(entity: ModelEntity, core: Int)]
        var halos: [ModelEntity]
        var lights: [ModelEntity]
        /// The cones' materials: [core][step of the run].
        let coneMaterials: [[UnlitMaterial]]
        var step = -1
    }
    private static let flameSteps = 16
    private var flames: [FlameGroup] = []
    /// The parts drawn (AppModel.raceFxParts): smoke, rubber, sparks, flames. The flames' cones,
    /// halos and lights are made only when the flames are among them.
    let shownParts: Set<String>

    init(look: SceneManifest.RaceFxShapes, dir: URL, atmosphere: SceneManifest.Atmosphere, parts: Set<String> = ["smoke", "rubber", "sparks", "flames"],
         light: @escaping (Entity) -> Void) throws {
        self.look = look
        self.light = light
        shownParts = parts
        var smoke = RaceSmoke(look: look.smoke)
        // (tyre-smoke-view.js: the player's own smoke is lifted under a low sun)
        let dim = smoke.dimness(elevation: atmosphere.sun.elevation * .pi / 180, intensity: atmosphere.sun.intensity)
        smoke.ownGain = 1 + (look.smoke.dimLift.alpha - 1) * dim
        self.smoke = smoke
        rubber = RaceRubber(look: look.skid)
        root.name = "race-fx"
        root.isEnabled = false

        // The smoke's mesh, its index fixed (each quad's corners 0, 1, 2 and 2, 1, 3, as the game's).
        let capacity = look.smoke.caps.player + look.smoke.caps.dax + look.smoke.caps.other * 8
        smokeCapacity = capacity
        smokeMesh = try Self.quadMesh(capacity: capacity, lit: true, corners: RaceSmoke.corners)
        let shapes = [UInt8](try Data(contentsOf: dir.appendingPathComponent(look.smoke.shapes.file)))
        let levels = RaceSmoke.levelTexels(shapes: shapes, width: look.smoke.shapes.width, height: look.smoke.shapes.height)
        let side = look.smoke.shapes.width * RaceSmoke.levelGrid
        var material = PhysicallyBasedMaterial()
        material.baseColor = .init(tint: Self.colour(linear: Self.linear(look.smoke.smoke)))
        material.roughness = .init(floatLiteral: 1)
        material.metallic = .init(floatLiteral: 0)
        material.blending = .transparent(opacity: .init(scale: 1, texture: .init(try Self.texture(levels, width: side, height: levels.count / side))))
        material.faceCulling = .none // (the game's DoubleSide)
        material.writesDepth = false // (as the game's: one puff never hides the puffs behind it)
        // (its shaded side is never dark: the sky's light scattered through it, tyre-smoke-view.js `sky`)
        let sky = Self.linear(atmosphere.hemi.sky) * Float(atmosphere.hemi.intensity * look.smoke.scatter)
        material.emissiveColor = .init(color: Self.colour(linear: sky))
        material.emissiveIntensity = 1
        smokeMaterial = material

        // The rubber's ring (each band's corners as the view's flat plane: 0, 1, 2 and 2, 1, 3).
        rubberMesh = try Self.quadMesh(capacity: max(look.skid.count, 1), lit: false, corners: [0, 1, 2, 2, 1, 3])
        let mark = [UInt8](try Data(contentsOf: dir.appendingPathComponent(look.skid.mark.file)))
        let band = RaceRubber.bandAlpha(mark, width: look.skid.mark.width)
        var rubberLook = UnlitMaterial(color: Self.colour(linear: Self.linear(look.skid.colour)))
        rubberLook.blending = .transparent(opacity: .init(scale: 1, texture: .init(try Self.texture(RaceRubber.levelTexels(band: band), width: band.count, height: RaceRubber.alphaLevels))))
        rubberLook.faceCulling = .none
        rubberMaterial = rubberLook

        // The sparks: unit quads through each streak's matrix, a colour a step of their life.
        sparkMesh = try Self.quadMesh(capacity: max(look.sparks.count, 1), lit: false, corners: [0, 1, 2, 2, 1, 3])
        let spark = Self.linear(look.sparks.colour)
        sparkMaterials = (0..<Self.sparkSteps).map { step in
            let life = (Float(step) + 0.5) / Float(Self.sparkSteps)
            var m = UnlitMaterial(color: Self.colour(linear: spark * SIMD3(1, 0.55 + 0.4 * life, 0.2 + 0.5 * life)))
            m.faceCulling = .none
            m.writesDepth = false // (fx.js's sparks write no depth)
            return m
        }

        if shownParts.contains("flames") { try makeFlames(dir: dir) }
    }

    /// The flames: the game's cones (their run along them: v, 0 at the nozzle) and the light on the road.
    private func makeFlames(dir: URL) throws {
        let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(look.file))
        var meshes: [String: MeshResource] = [:]
        for node in file.header.nodes {
            guard let part = node.parts.first else { continue }
            var descriptor = MeshDescriptor(name: node.name)
            descriptor.positions = MeshBuffers.Positions(file.positions(part))
            descriptor.normals = MeshBuffers.Normals(file.normals(part))
            let uvs = file.uvs(part) ?? Array(repeating: SIMD2<Float>(0, 0), count: part.vertexCount)
            // (a cone reads its colour at its place along it only: its u is the step of the run, from the picture's one column)
            let cone = look.flames.parts.contains { $0.node == node.name && $0.kind == "cone" }
            descriptor.textureCoordinates = MeshBuffers.TextureCoordinates(cone ? uvs.map { SIMD2(0.5, $0.y) } : uvs)
            descriptor.primitives = .triangles(file.indices(part))
            meshes[node.name] = try MeshResource.generate(from: [descriptor])
        }
        let glow = try Self.texture(RaceFlames.glowTexels(), width: 64, height: 64)
        let halo = MeshResource.generatePlane(width: 1, height: 1)
        for (name, hex) in [("player", look.flames.player), ("dax", look.flames.dax)] {
            let colour = Self.linear(hex)
            let group = Entity()
            group.name = "race-fx-flame-\(name)"
            group.isEnabled = false
            let coneMaterials = try (0...1).map { core in
                try (0..<Self.flameSteps).map { step in try Self.flameMaterial(colour: colour, core: Double(core), phase: 2 * .pi * Double(step) / Double(Self.flameSteps)) }
            }
            var built = FlameGroup(entity: group, cones: [], halos: [], lights: [], coneMaterials: coneMaterials)
            for part in look.flames.parts {
                let position = part.position.count >= 3 ? SIMD3<Float>(Float(part.position[0]), Float(part.position[1]), Float(part.position[2])) : .zero
                switch part.kind {
                case "cone":
                    guard let node = part.node, let mesh = meshes[node] else { continue }
                    let core = Int(part.core ?? 0)
                    let entity = ModelEntity(mesh: mesh, materials: [coneMaterials[min(max(core, 0), 1)][0]])
                    entity.position = position
                    group.addChild(entity)
                    built.cones.append((entity, core))
                case "halo":
                    var m = UnlitMaterial(color: Self.colour(linear: colour))
                    m.blending = .transparent(opacity: .init(scale: Float(part.opacity ?? 0.7), texture: .init(glow)))
                    m.faceCulling = .none
                    m.writesDepth = false
                    let entity = ModelEntity(mesh: halo, materials: [m])
                    entity.position = position
                    entity.components.set(BillboardComponent())
                    group.addChild(entity)
                    built.halos.append(entity)
                default:
                    guard let node = part.node, let mesh = meshes[node] else { continue }
                    var m = UnlitMaterial(color: Self.colour(linear: colour))
                    m.blending = .transparent(opacity: .init(scale: 1, texture: .init(glow)))
                    m.faceCulling = .none
                    m.writesDepth = false
                    let entity = ModelEntity(mesh: mesh, materials: [m])
                    entity.position = position
                    group.addChild(entity)
                    built.lights.append(entity)
                }
            }
            root.addChild(group)
            flames.append(built)
        }
    }

    /// A new race, or a free drive: nothing drawn, the ring emptied.
    func reset() {
        rubber = RaceRubber(look: look.skid)
        rubberBounds = nil
        rubberFaded = -.infinity
        smokeModel?.isEnabled = false
        rubberModel?.isEnabled = false
        sparkModel?.isEnabled = false
        for group in flames { group.entity.isEnabled = false }
        root.isEnabled = false
    }

    /// The frame's readings of the core (DriveLoop.Output.raceFx): every reading's rubber is laid,
    /// the last one's smoke, sparks and flames drawn. `eye`: the head in the game's metres; `car`:
    /// the player's car (x, z, heading).
    func update(_ readings: [RaceFx], eye: SIMD3<Double>, car: (x: Double, z: Double, heading: Double)) {
        guard let last = readings.last else { return }
        root.isEnabled = true
        if shownParts.contains("rubber") { layRubber(readings, now: last.now) }
        if shownParts.contains("smoke") { drawSmoke(last, eye: eye, car: car) }
        if shownParts.contains("sparks") { drawSparks(last, eye: eye) }
        if shownParts.contains("flames") { placeFlames(last) }
    }

    // MARK: the smoke

    private func drawSmoke(_ fx: RaceFx, eye: SIMD3<Double>, car: (x: Double, z: Double, heading: Double)) {
        let draws = smoke.draws(fx, eye: eye, car: car)
        // (the two draws merged, back to front: a near quad over a far one)
        let flat = { (q: RaceSmoke.Quad) -> Float in
            let c = (q.corners[0] + q.corners[3]) / 2, e = SIMD2<Float>(Float(eye.x), Float(eye.z))
            return simd_length_squared(SIMD2(c.x, c.z) - e)
        }
        var quads: [(far: Float, quad: RaceSmoke.Quad)] = []
        quads.reserveCapacity(draws.own.count + draws.rest.count)
        for q in draws.own where RaceSmoke.level(alpha: q.alpha) > 0 { quads.append((flat(q), q)) }
        for q in draws.rest where RaceSmoke.level(alpha: q.alpha) > 0 { quads.append((flat(q), q)) }
        quads.sort { $0.far > $1.far }
        // (each draw is held to its cap, so together they fit; were they ever more, the farthest go)
        if quads.count > smokeCapacity { quads.removeFirst(quads.count - smokeCapacity) }
        guard !quads.isEmpty else {
            smokeModel?.isEnabled = false
            return
        }
        var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
        smokeMesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: LitVertex.self)
            for (n, item) in quads.enumerated() {
                let level = RaceSmoke.level(alpha: item.quad.alpha)
                for k in 0..<4 {
                    let p = item.quad.corners[k]
                    vertices[n * 4 + k] = LitVertex(position: p, normal: item.quad.normals[k], uv: RaceSmoke.atlasUV(item.quad.uvs[k], level: level))
                    low = simd_min(low, p)
                    high = simd_max(high, p)
                }
            }
        }
        smokeMesh.parts.replaceAll([LowLevelMesh.Part(indexOffset: 0, indexCount: quads.count * 6, topology: .triangle, materialIndex: 0, bounds: BoundingBox(min: low, max: high))])
        if smokeModel == nil, let resource = try? MeshResource(from: smokeMesh) {
            let entity = ModelEntity(mesh: resource, materials: [smokeMaterial])
            entity.name = "race-fx-smoke"
            light(entity)
            root.addChild(entity)
            smokeModel = entity
            say("race smoke drawn first: \(quads.count) quads, from \(low) to \(high)")
        }
        smokeModel?.isEnabled = true
    }

    // MARK: the rubber

    private func layRubber(_ readings: [RaceFx], now: Double) {
        let count = max(look.skid.count, 1)
        var fresh: [Int] = []
        var emptied = false
        for fx in readings {
            if fx.cleared {
                emptied = true
                fresh.removeAll()
            }
            let before = fx.cleared ? 0 : rubber.laid
            rubber.apply(fx)
            for n in 0..<fx.marks.count { fresh.append((before + n) % count) }
        }
        if emptied { rubberBounds = nil }
        // (the ring fills from its first slot: the slots below `used` are the bands laid)
        let used = min(rubber.laid, count)
        guard used > 0 else {
            rubberModel?.isEnabled = false
            return
        }
        // (each new band once; every band's fade every half second of the effects' clock)
        let fade = emptied || now < rubberFaded || now - rubberFaded >= 0.5
        guard fade || !fresh.isEmpty else { return }
        if fade { rubberFaded = now }
        var bounds = rubberBounds
        rubberMesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: FlatVertex.self)
            let write = { (slot: Int) in
                guard let band = self.rubber.ring[slot] else {
                    for k in 0..<4 { vertices[slot * 4 + k] = FlatVertex(position: .zero, uv: .zero) }
                    return
                }
                let v = RaceRubber.v(alpha: self.rubber.alpha(band, now: now))
                for k in 0..<4 {
                    let p = SIMD3<Float>(band.corners[k])
                    vertices[slot * 4 + k] = FlatVertex(position: p, uv: SIMD2(RaceRubber.cornerU[k], v))
                    bounds = (low: simd_min(bounds?.low ?? p, p), high: simd_max(bounds?.high ?? p, p))
                }
            }
            if fade { for slot in 0..<used { write(slot) } } else { for slot in fresh { write(slot) } }
        }
        rubberBounds = bounds
        guard let box = bounds else {
            rubberModel?.isEnabled = false
            return
        }
        rubberMesh.parts.replaceAll([LowLevelMesh.Part(indexOffset: 0, indexCount: used * 6, topology: .triangle, materialIndex: 0, bounds: BoundingBox(min: box.low, max: box.high))])
        if rubberModel == nil, let resource = try? MeshResource(from: rubberMesh) {
            let entity = ModelEntity(mesh: resource, materials: [rubberMaterial])
            entity.name = "race-fx-rubber"
            root.addChild(entity)
            rubberModel = entity
            say("race rubber drawn first: \(used) bands, from \(box.low) to \(box.high)")
        }
        rubberModel?.isEnabled = true
    }

    // MARK: the sparks

    private func drawSparks(_ fx: RaceFx, eye: SIMD3<Double>) {
        guard !fx.sparks.isEmpty else {
            sparkModel?.isEnabled = false
            return
        }
        // (each spark's streak through its matrix: the game's unit quad, x across, y along its flight)
        var groups = Array(repeating: [simd_double4x4](), count: Self.sparkSteps)
        for k in fx.sparks.prefix(max(look.sparks.count, 1)) {
            let life = 1 - k.age / k.life
            groups[min(Self.sparkSteps - 1, max(0, Int(life * Double(Self.sparkSteps))))].append(RaceSparks.matrix(RaceSparks.streak(k, eye: eye)))
        }
        let corners: [SIMD4<Double>] = [SIMD4(-0.5, -0.5, 0, 1), SIMD4(0.5, -0.5, 0, 1), SIMD4(-0.5, 0.5, 0, 1), SIMD4(0.5, 0.5, 0, 1)]
        var parts: [LowLevelMesh.Part] = []
        sparkMesh.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            let vertices = raw.bindMemory(to: FlatVertex.self)
            var n = 0
            for (step, group) in groups.enumerated() where !group.isEmpty {
                let start = n
                var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
                for m in group {
                    for (k, corner) in corners.enumerated() {
                        let v = m * corner, p = SIMD3<Float>(Float(v.x), Float(v.y), Float(v.z))
                        vertices[n * 4 + k] = FlatVertex(position: p, uv: .zero)
                        low = simd_min(low, p)
                        high = simd_max(high, p)
                    }
                    n += 1
                }
                parts.append(LowLevelMesh.Part(indexOffset: start * 6 * MemoryLayout<UInt32>.size, indexCount: (n - start) * 6, topology: .triangle, materialIndex: step,
                                               bounds: BoundingBox(min: low, max: high)))
            }
        }
        sparkMesh.parts.replaceAll(parts)
        if sparkModel == nil, let resource = try? MeshResource(from: sparkMesh) {
            let entity = ModelEntity(mesh: resource, materials: sparkMaterials)
            entity.name = "race-fx-sparks"
            root.addChild(entity)
            sparkModel = entity
            say("race sparks drawn first: \(fx.sparks.count) sparks in \(parts.count) steps")
        }
        sparkModel?.isEnabled = true
    }

    // MARK: the flames

    private func placeFlames(_ fx: RaceFx) {
        // (fx.js: the knots run back along the flame with its uTime, the effects' clock, times 38)
        let run = (fx.now * 38).truncatingRemainder(dividingBy: 2 * .pi)
        let step = Int(run / (2 * .pi) * Double(Self.flameSteps)) % Self.flameSteps
        for (i, flame) in [fx.player, fx.dax].enumerated() where i < flames.count {
            let group = flames[i]
            guard let flame else {
                if group.entity.isEnabled { group.entity.isEnabled = false }
                continue
            }
            group.entity.isEnabled = true
            group.entity.position = SIMD3<Float>(Float(flame.position.x), Float(flame.position.y), Float(flame.position.z))
            group.entity.orientation = simd_quatf(angle: Float(RaceFlames.yaw(flame)), axis: [0, 1, 0])
            let coneScale = RaceFlames.coneScale(flame)
            let stretch = SIMD3<Float>(Float(coneScale.x), Float(coneScale.y), Float(coneScale.z))
            let halo = Float(RaceFlames.haloScale(flame))
            for cone in group.cones {
                cone.entity.scale = stretch
                if step != group.step { cone.entity.model?.materials = [group.coneMaterials[min(max(cone.core, 0), 1)][max(step, 0)]] }
            }
            for h in group.halos { h.scale = SIMD3(repeating: halo) }
            for l in group.lights { l.components.set(OpacityComponent(opacity: Float(RaceFlames.lightOpacity(flame)))) }
            flames[i].step = step
        }
    }

    // MARK: making

    /// A mesh of `capacity` quads, four vertices each, its index fixed (`corners` for each quad).
    private static func quadMesh(capacity: Int, lit: Bool, corners: [UInt32]) throws -> LowLevelMesh {
        var descriptor = LowLevelMesh.Descriptor()
        if lit {
            descriptor.vertexAttributes = [
                LowLevelMesh.Attribute(semantic: .position, format: .float3, offset: MemoryLayout<LitVertex>.offset(of: \.position) ?? 0),
                LowLevelMesh.Attribute(semantic: .normal, format: .float3, offset: MemoryLayout<LitVertex>.offset(of: \.normal) ?? 16),
                LowLevelMesh.Attribute(semantic: .uv0, format: .float2, offset: MemoryLayout<LitVertex>.offset(of: \.uv) ?? 32),
            ]
            descriptor.vertexLayouts = [LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<LitVertex>.stride)]
        } else {
            descriptor.vertexAttributes = [
                LowLevelMesh.Attribute(semantic: .position, format: .float3, offset: MemoryLayout<FlatVertex>.offset(of: \.position) ?? 0),
                LowLevelMesh.Attribute(semantic: .uv0, format: .float2, offset: MemoryLayout<FlatVertex>.offset(of: \.uv) ?? 16),
            ]
            descriptor.vertexLayouts = [LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<FlatVertex>.stride)]
        }
        descriptor.vertexCapacity = capacity * 4
        descriptor.indexCapacity = capacity * 6
        descriptor.indexType = .uint32
        let mesh = try LowLevelMesh(descriptor: descriptor)
        mesh.withUnsafeMutableIndices { raw in
            let indices = raw.bindMemory(to: UInt32.self)
            for q in 0..<capacity {
                for (j, c) in corners.enumerated() { indices[q * 6 + j] = UInt32(q * 4) + c }
            }
        }
        return mesh
    }

    /// One byte a texel as a picture whose every channel carries it (an opacity picture, read raw).
    private static func texture(_ texels: [UInt8], width: Int, height: Int) throws -> TextureResource {
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        for (i, value) in texels.prefix(width * height).enumerated() { for c in 0..<4 { bytes[i * 4 + c] = value } }
        return try picture(bytes, width: width, height: height, colour: false)
    }

    /// RGBA bytes as a picture: a colour (sRGB, its fourth byte unused: an opacity is a picture of
    /// its own) or numbers read raw (all four bytes). (On cabb64c and b7be1a0 the simulator's
    /// renderer stopped soon after these pictures were made at a race's start, the colours then
    /// sRGB with a straight alpha, which no other picture of the app's is; the scene's colour
    /// pictures, which have always drawn there, skip their fourth byte as these now do.)
    private static func picture(_ bytes: [UInt8], width: Int, height: Int, colour: Bool) throws -> TextureResource {
        let space = colour ? (CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()) : CGColorSpaceCreateDeviceRGB()
        let alpha: CGImageAlphaInfo = colour ? .noneSkipLast : .last
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                  space: space, bitmapInfo: CGBitmapInfo(rawValue: alpha.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else {
            throw CocoaError(.coderInvalidValue)
        }
        let semantic: TextureResource.Semantic = colour ? .color : .raw
        return try TextureResource(image: image, options: .init(semantic: semantic))
    }

    /// A cone's look at one step of its run: fx.js flameMaterial's colour along it (RaceFlames.shade),
    /// added light drawn as a see-through colour (its brightest channel the opacity, the colour over it).
    private static func flameMaterial(colour: SIMD3<Float>, core: Double, phase: Double) throws -> UnlitMaterial {
        let rows = 128, width = 2
        var colours = [UInt8](repeating: 0, count: width * rows * 4), opacity = [UInt8](repeating: 0, count: width * rows)
        let c = SIMD3<Double>(Double(colour.x), Double(colour.y), Double(colour.z))
        for row in 0..<rows {
            // (the picture's bottom row is the nozzle: v from the bottom, as the cone's)
            let t = 1 - (Double(row) + 0.5) / Double(rows)
            let added = RaceFlames.shade(t: t, phase: phase, core: core, colour: c)
            let alpha = min(1, max(added.x, added.y, added.z))
            let shown = alpha > 0 ? added / alpha : .zero
            for x in 0..<width {
                let i = row * width + x
                colours[i * 4] = UInt8((srgbEncoded(Float(shown.x)) * 255).rounded())
                colours[i * 4 + 1] = UInt8((srgbEncoded(Float(shown.y)) * 255).rounded())
                colours[i * 4 + 2] = UInt8((srgbEncoded(Float(shown.z)) * 255).rounded())
                colours[i * 4 + 3] = 255
                opacity[i] = UInt8((alpha * 255).rounded())
            }
        }
        var material = UnlitMaterial()
        material.color = .init(tint: .white, texture: .init(try picture(colours, width: width, height: rows, colour: true)))
        material.blending = .transparent(opacity: .init(scale: 1, texture: .init(try texture(opacity, width: width, height: rows))))
        material.faceCulling = .none
        material.writesDepth = false // (fx.js's flames write no depth: the inner cone shows through the outer)
        return material
    }

    /// A colour as three.js's Color(hex) holds it: linear.
    private static func linear(_ hex: String) -> SIMD3<Float> {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        let value = Int(digits, radix: 16) ?? 0
        let one = { (byte: Int) -> Float in
            let s = Float(byte) / 255
            return s <= 0.04045 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4)
        }
        return SIMD3(one((value >> 16) & 255), one((value >> 8) & 255), one(value & 255))
    }

    /// A linear colour as a UIColor (which is sRGB).
    private static func colour(linear c: SIMD3<Float>) -> UIColor {
        UIColor(red: CGFloat(srgbEncoded(c.x)), green: CGFloat(srgbEncoded(c.y)), blue: CGFloat(srgbEncoded(c.z)), alpha: 1)
    }
}
