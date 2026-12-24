import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The garage's marker at the Pier 39 entrance, as the web game's progress/index.js draws it: a
/// ring on the ground in the garage's blue, pulsing (`.45 + .2 * sin(now / 300)`), a faint disc
/// inside it, and the "Garage" tag over it, a sprite that faces the eye, painted as index.js paints
/// its canvas. Where it stands and its sizes are the drive core's (garageInfo, index.js
/// GARAGE_MARKER); whether it shows is the core's too (shown within 260 m). This only draws: the cab
/// standing in the ring opens the garage in the game's code.
@MainActor
final class GarageMarker {
    let root = Entity()
    private let ring: ModelEntity
    private let info: GarageInfo.Marker

    init(info all: GarageInfo) throws {
        let m = all.marker
        info = m
        root.name = "garage-marker"
        root.position = SIMD3(Float(m.x), Float(all.y + m.lift), Float(m.z))
        let colour = GarageMarker.colour(m.ring.colour)
        // (three's RingGeometry and CircleGeometry turned flat: the ring seen from both sides, MeshBasicMaterial)
        var ringMaterial = UnlitMaterial(color: colour)
        ringMaterial.blending = .transparent(opacity: .init(floatLiteral: 1))
        ringMaterial.faceCulling = .none
        ringMaterial.writesDepth = false
        ring = ModelEntity(mesh: try GarageMarker.ring(inner: Float(m.ring.inner), outer: Float(m.r), segments: m.ring.segments), materials: [ringMaterial])
        ring.name = "garage-ring"
        ring.components.set(OpacityComponent(opacity: Float(m.ring.opacity)))
        var discMaterial = UnlitMaterial(color: colour)
        discMaterial.blending = .transparent(opacity: .init(floatLiteral: 1))
        discMaterial.writesDepth = false
        let disc = ModelEntity(mesh: try GarageMarker.disc(radius: Float(m.ring.inner), segments: m.ring.segments), materials: [discMaterial])
        disc.name = "garage-disc"
        disc.components.set(OpacityComponent(opacity: Float(m.disc.opacity)))
        root.addChild(disc)
        root.addChild(ring)
        // (the tag: index.js's 256 x 96 canvas, a sprite 3.2 m by 1.2 m, 3.2 m up)
        if let picture = GarageMarker.tagPicture(text: m.tag.text, accent: m.ring.colour) {
            var tagMaterial = UnlitMaterial()
            tagMaterial.color = .init(tint: .white, texture: .init(try TextureResource(image: picture, options: .init(semantic: .color))))
            tagMaterial.blending = .transparent(opacity: .init(floatLiteral: 1))
            let tag = ModelEntity(mesh: .generatePlane(width: Float(m.tag.width), height: Float(m.tag.height)), materials: [tagMaterial])
            tag.name = "garage-tag"
            tag.position = SIMD3(0, Float(m.tag.up), 0)
            tag.components.set(BillboardComponent())
            root.addChild(tag)
        }
        root.isEnabled = false
    }

    /// A drawn frame: shown as the core says (within `show` m), the ring's pulse at `ms` on the app's clock.
    func update(ms: Double, shown: Bool) {
        if root.isEnabled != shown { root.isEnabled = shown }
        guard shown else { return }
        ring.components.set(OpacityComponent(opacity: Float(min(1, max(0, info.ringOpacity(atMs: ms))))))
    }

    /// "#rrggbb" as a colour.
    static func colour(_ hex: String) -> UIColor {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        let v = Int(digits, radix: 16) ?? 0
        let r = CGFloat((v >> 16) & 255) / 255
        let g = CGFloat((v >> 8) & 255) / 255
        let b = CGFloat(v & 255) / 255
        return UIColor(red: r, green: g, blue: b, alpha: 1)
    }

    /// A flat ring in the ground's plane (y up), its triangles facing up.
    static func ring(inner: Float, outer: Float, segments: Int) throws -> MeshResource {
        var positions: [SIMD3<Float>] = []
        var normals: [SIMD3<Float>] = []
        var indices: [UInt32] = []
        let n = max(3, segments)
        for i in 0...n {
            let a = Float(i) / Float(n) * 2 * Float.pi
            let c = cos(a)
            let s = sin(a)
            positions.append(SIMD3(c * inner, 0, s * inner))
            positions.append(SIMD3(c * outer, 0, s * outer))
            normals.append(SIMD3(0, 1, 0))
            normals.append(SIMD3(0, 1, 0))
        }
        for i in 0..<n {
            let k = UInt32(i * 2)
            indices.append(contentsOf: [k, k + 2, k + 1, k + 1, k + 2, k + 3])
        }
        var d = MeshDescriptor(name: "garage-ring")
        d.positions = MeshBuffers.Positions(positions)
        d.normals = MeshBuffers.Normals(normals)
        d.primitives = .triangles(indices)
        return try MeshResource.generate(from: [d])
    }

    /// A flat disc in the ground's plane, facing up.
    static func disc(radius: Float, segments: Int) throws -> MeshResource {
        var positions: [SIMD3<Float>] = [SIMD3(0, 0, 0)]
        var normals: [SIMD3<Float>] = [SIMD3(0, 1, 0)]
        var indices: [UInt32] = []
        let n = max(3, segments)
        for i in 0...n {
            let a = Float(i) / Float(n) * 2 * Float.pi
            positions.append(SIMD3(cos(a) * radius, 0, sin(a) * radius))
            normals.append(SIMD3(0, 1, 0))
        }
        for i in 1...n {
            indices.append(contentsOf: [0, UInt32(i + 1), UInt32(i)])
        }
        var d = MeshDescriptor(name: "garage-disc")
        d.positions = MeshBuffers.Positions(positions)
        d.normals = MeshBuffers.Normals(normals)
        d.primitives = .triangles(indices)
        return try MeshResource.generate(from: [d])
    }

    /// index.js's tag canvas: a rounded dark plate (rgba(10,20,30,.82), 18 px corners), the accent
    /// stripe under the word, the word in bold 38 px, light, centred; 256 x 96 px drawn at twice that.
    static func tagPicture(text: String, accent: String) -> CGImage? {
        let scale: CGFloat = 2
        let size = CGSize(width: 256, height: 96)
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = false
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            let g = context.cgContext
            UIColor(red: 10 / 255, green: 20 / 255, blue: 30 / 255, alpha: 0.82).setFill()
            UIBezierPath(roundedRect: CGRect(x: 4, y: 4, width: 248, height: 88), cornerRadius: 18).fill()
            GarageMarker.colour(accent).setFill()
            g.fill(CGRect(x: 24, y: 74, width: 208, height: 4))
            let style = NSMutableParagraphStyle()
            style.alignment = .center
            let attributes: [NSAttributedString.Key: Any] = [
                .font: UIFont.systemFont(ofSize: 38, weight: .bold),
                .foregroundColor: UIColor(red: 0xea / 255.0, green: 0xf7 / 255.0, blue: 1, alpha: 1),
                .paragraphStyle: style,
            ]
            let line = NSAttributedString(string: text, attributes: attributes)
            let height = line.size().height
            line.draw(in: CGRect(x: 0, y: 40 - height / 2, width: 256, height: height))
        }
        return image.cgImage
    }
}
