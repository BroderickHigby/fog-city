import Foundation
import RealityKit
import CoreGraphics
import ImageIO
import UIKit
import simd
import FogCityDriveKit

/// The parts of the drive drawn from data rather than mesh files: the game's clear-weather sky
/// (baked from its sky shader), the bay, the sun, street props and the comfort overlays.
@MainActor
enum SceneAssembly {
    static func cgImage(_ url: URL) -> CGImage? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(source, 0, nil)
    }

    /// A sphere seen from inside, mapped the way ios/Tools/marina-sky.mjs bakes the sky: u = 0.5 +
    /// compass azimuth / 2pi, v = 0.5 + elevation / pi (directions in the game's frame).
    static func skyDome(image: CGImage, radius: Float = 9_000) throws -> ModelEntity {
        let columns = 64, rows = 32
        var positions: [SIMD3<Float>] = [], normals: [SIMD3<Float>] = [], uvs: [SIMD2<Float>] = [], indices: [UInt32] = []
        for r in 0...rows {
            let v = Float(r) / Float(rows)
            let elevation = (v - 0.5) * .pi
            for c in 0...columns {
                let u = Float(c) / Float(columns)
                let azimuth = (u - 0.5) * 2 * .pi
                let d = SIMD3<Float>(sin(azimuth) * cos(elevation), sin(elevation), -cos(azimuth) * cos(elevation))
                positions.append(d * radius)
                normals.append(-d)
                uvs.append(SIMD2(u, v))
            }
        }
        let stride = UInt32(columns + 1)
        for r in 0..<UInt32(rows) {
            for c in 0..<UInt32(columns) {
                let a = r * stride + c, b = a + 1, d = a + stride, e = d + 1
                // wound to face the centre
                indices += [a, b, e, a, e, d]
            }
        }
        var mesh = MeshDescriptor(name: "sky")
        mesh.positions = MeshBuffers.Positions(positions)
        mesh.normals = MeshBuffers.Normals(normals)
        mesh.textureCoordinates = MeshBuffers.TextureCoordinates(uvs)
        mesh.primitives = .triangles(indices)
        let texture = try TextureResource(image: image, options: .init(semantic: .color))
        var material = UnlitMaterial()
        material.color = .init(tint: .white, texture: .init(texture))
        material.faceCulling = .none
        let sky = ModelEntity(mesh: try MeshResource.generate(from: [mesh]), materials: [material])
        sky.name = "sky"
        return sky
    }

    /// The bay beyond the city tiles at the water line (y = 0), in the preset's deep-water colour: a
    /// square `radius` each way, or with `round` a disc of that radius, as the game's water is
    /// (waterfront/art/water.js: a circle of 128 sides that atmosphere.js update sizes to 0.985 of the
    /// far plane round the eye), which the land round the bay stands on.
    static func water(colour hex: String, radius: Float = 7_000, round: Bool = false) -> ModelEntity {
        let c = linearRGB(hex: hex)
        var material = PhysicallyBasedMaterial()
        material.baseColor = .init(tint: UIColor(red: CGFloat(srgbEncoded(c.x)), green: CGFloat(srgbEncoded(c.y)), blue: CGFloat(srgbEncoded(c.z)), alpha: 1))
        material.roughness = .init(floatLiteral: 0.08)
        material.metallic = .init(floatLiteral: 0)
        let shape = round ? (try? disc(radius: radius)) : nil
        let bay = ModelEntity(mesh: shape ?? MeshResource.generatePlane(width: radius * 2, depth: radius * 2), materials: [material])
        bay.name = "bay"
        return bay
    }

    /// A flat disc facing up, `sides` round (three's CircleGeometry laid flat).
    static func disc(radius: Float, sides: Int = 128) throws -> MeshResource {
        var positions: [SIMD3<Float>] = [.zero], normals: [SIMD3<Float>] = [SIMD3(0, 1, 0)], indices: [UInt32] = []
        for i in 0...sides {
            let a = Float(i) / Float(sides) * 2 * .pi
            positions.append(SIMD3(cos(a) * radius, 0, sin(a) * radius))
            normals.append(SIMD3(0, 1, 0))
        }
        // (wound to face up: counterclockwise seen from above)
        for i in 0..<UInt32(sides) { indices += [0, i + 2, i + 1] }
        var d = MeshDescriptor(name: "bay")
        d.positions = MeshBuffers.Positions(positions)
        d.normals = MeshBuffers.Normals(normals)
        d.primitives = .triangles(indices)
        return try MeshResource.generate(from: [d])
    }

    /// The afternoon sun of the clear preset, casting shadows as far ahead as the game's look casts
    /// them (scene.json `atmosphere.sunShadow`, 80 m at its High and Medium levels; `reach` overrides).
    /// RealityKit's automatic projection fits the map to the camera's frustum within that distance, as
    /// the game's shadow-fit.js fits its own.
    static func sun(manifest: SceneManifest, reach: Double? = nil) -> DirectionalLight {
        let sun = DirectionalLight()
        sun.name = "sun"
        let c = linearRGB(hex: manifest.atmosphere.sun.color)
        sun.light.color = UIColor(red: CGFloat(srgbEncoded(c.x)), green: CGFloat(srgbEncoded(c.y)), blue: CGFloat(srgbEncoded(c.z)), alpha: 1)
        sun.light.intensity = Float(manifest.atmosphere.sun.intensity) * 1_100
        sun.shadow = DirectionalLightComponent.Shadow(maximumDistance: Float(reach ?? manifest.atmosphere.sunShadowReach), depthBias: 1.5)
        let toward = manifest.sunDirection
        sun.look(at: .zero, from: toward * 500, relativeTo: nil)
        return sun
    }

    /// Street props as the core knows them (trees, signals, signs), one shared mesh per kind, on the game's ground.
    static func props(_ props: [SceneManifest.Prop]) throws -> (root: Entity, byID: [String: Entity]) {
        let root = Entity()
        root.name = "props"
        func pbr(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, rough: Float = 0.85, metal: Float = 0) -> PhysicallyBasedMaterial {
            var m = PhysicallyBasedMaterial()
            m.baseColor = .init(tint: UIColor(red: r, green: g, blue: b, alpha: 1))
            m.roughness = .init(floatLiteral: rough)
            m.metallic = .init(floatLiteral: metal)
            return m
        }
        let bark = pbr(0.33, 0.25, 0.18), leaves = pbr(0.24, 0.40, 0.20, rough: 0.9)
        let metal = pbr(0.25, 0.27, 0.28, rough: 0.45, metal: 0.6), signal = pbr(0.12, 0.13, 0.12, rough: 0.6)
        let signRed = pbr(0.70, 0.08, 0.07, rough: 0.5)
        // unit-height tree: trunk to 0.4, canopy around 0.68
        let trunk = MeshResource.generateBox(width: 0.05, height: 0.42, depth: 0.05, cornerRadius: 0.02)
        let canopy = MeshResource.generateSphere(radius: 0.26)
        let pole = MeshResource.generateBox(width: 0.12, height: 3.6, depth: 0.12, cornerRadius: 0.05)
        let head = MeshResource.generateBox(width: 0.34, height: 0.95, depth: 0.28, cornerRadius: 0.05)
        let signPole = MeshResource.generateBox(width: 0.07, height: 2.3, depth: 0.07, cornerRadius: 0.03)
        let plate = MeshResource.generateBox(width: 0.62, height: 0.62, depth: 0.03, cornerRadius: 0.12)
        var byID: [String: Entity] = [:]
        for p in props {
            let e = Entity()
            e.name = p.id
            e.position = SIMD3(Float(p.x), Float(p.y), Float(p.z))
            switch p.kind {
            case "tree":
                let h = Float(p.height ?? 6)
                let t = ModelEntity(mesh: trunk, materials: [bark]); t.position.y = 0.21
                let c = ModelEntity(mesh: canopy, materials: [leaves]); c.position.y = 0.68; c.scale = SIMD3(1.15, 0.95, 1.15)
                let tree = Entity(); tree.scale = SIMD3(repeating: h); tree.addChild(t); tree.addChild(c)
                e.addChild(tree)
            case "signal":
                let a = ModelEntity(mesh: pole, materials: [metal]); a.position.y = 1.8
                let b = ModelEntity(mesh: head, materials: [signal]); b.position.y = 3.2
                e.addChild(a); e.addChild(b)
            default:
                let a = ModelEntity(mesh: signPole, materials: [metal]); a.position.y = 1.15
                let b = ModelEntity(mesh: plate, materials: [signRed]); b.position.y = 2.2
                e.addChild(a); e.addChild(b)
            }
            root.addChild(e)
            byID[p.id] = e
        }
        return (root, byID)
    }

    /// A ring in front of the eyes that darkens the edges of the view (alpha rises from 35 to 80 degrees off centre).
    static func vignette() throws -> ModelEntity {
        let segments = 48, depth: Float = 0.25
        let inner = depth * tan(35 * .pi / 180), outer = depth * tan(80 * .pi / 180)
        var positions: [SIMD3<Float>] = [], uvs: [SIMD2<Float>] = [], normals: [SIMD3<Float>] = [], indices: [UInt32] = []
        for i in 0...segments {
            let a = Float(i) / Float(segments) * 2 * .pi
            for (k, r) in [inner, outer].enumerated() {
                positions.append(SIMD3(cos(a) * r, sin(a) * r, -depth))
                normals.append(SIMD3(0, 0, 1))
                uvs.append(SIMD2(Float(k), 0.5))
            }
        }
        for i in 0..<UInt32(segments) {
            let a = i * 2, b = a + 1, c = a + 2, d = a + 3
            indices += [a, b, c, b, d, c]
        }
        var mesh = MeshDescriptor(name: "vignette")
        mesh.positions = MeshBuffers.Positions(positions)
        mesh.normals = MeshBuffers.Normals(normals)
        mesh.textureCoordinates = MeshBuffers.TextureCoordinates(uvs)
        mesh.primitives = .triangles(indices)
        // a gradient across u: clear inside, dark outside (every channel carries the alpha)
        let width = 64
        var bytes = [UInt8](repeating: 0, count: width * 4)
        for x in 0..<width {
            let t = Float(x) / Float(width - 1)
            let s = UInt8(max(0, min(255, (t * t * (3 - 2 * t)) * 255)))
            bytes[x * 4] = s; bytes[x * 4 + 1] = s; bytes[x * 4 + 2] = s; bytes[x * 4 + 3] = s
        }
        let provider = CGDataProvider(data: Data(bytes) as CFData)!
        let image = CGImage(width: width, height: 1, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                            provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)!
        let ramp = try TextureResource(image: image, options: .init(semantic: .raw))
        var material = UnlitMaterial(color: .black)
        material.blending = .transparent(opacity: .init(scale: 1, texture: .init(ramp)))
        material.faceCulling = .none
        let ring = ModelEntity(mesh: try MeshResource.generate(from: [mesh]), materials: [material])
        ring.name = "vignette"
        ring.components.set(OpacityComponent(opacity: 0))
        return ring
    }

    /// Black all round the head, for the moment the car is put back (never a jump cut in view).
    static func fade() -> ModelEntity {
        var material = UnlitMaterial(color: .black)
        material.blending = .transparent(opacity: .init(floatLiteral: 1))
        material.faceCulling = .none // seen from inside
        let sphere = ModelEntity(mesh: .generateSphere(radius: 0.35), materials: [material])
        sphere.name = "fade"
        sphere.components.set(OpacityComponent(opacity: 0))
        return sphere
    }
}
