import CoreGraphics
import Foundation
import Metal
import RealityKit
import simd
import UIKit
import FogCityDriveKit

/// Pieces the drive places each tick, as the web game places them: the park groups' props
/// (waterfront/park-life/props.js, placed by index.js: blankets, baskets, plates, cups and
/// sandwiches at the picnics, frisbees, hoops and balls in the games, drums, a guitar and a mic
/// stand with the band, bikes, strollers, an easel with its "TAM $4T" chart, a kite and its
/// string, headphones at the silent disco), Marina Green's kites (marina-boulevard/index.js
/// createKites: the kites, their tails, their lines and the stakes with their reels) and the
/// Marina trail's kite fliers' kites (marina-trail/view.js createKites). Where each is and its
/// tint are the drive core's (core/park-life.mjs, core/kites.mjs, core/trail-life.mjs); the shapes
/// and finishes are the game's (the scene's park-figures.fcm, kites.fcm, trail-kites.fcm). This
/// only draws.
///
/// The game draws each kind once for the whole park, an instance a prop. RealityKit on visionOS
/// has neither instanced drawing nor vertex colours, and the props come and go with the games (a
/// frisbee caught, a cup set down), so every piece of a frame is one low-level mesh of fixed room
/// (ParkPropMesh: each piece a copy of its kind's corners, moved as the game's shader moves them),
/// written again after each tick, with a palette picture of every kind's colours in each of its
/// tints. A material whose shapes carry colours is drawn over that picture in the file's finish
/// (its roughness and metal, both sides or one, lit or not, a share of its colour glowing as the
/// kites' cloth does); the others as the file makes them (the bubbles' film, the chart board's
/// picture, the strings and lines).
@MainActor
final class ParkPropsView {
    /// Room for the pieces of a frame: the busiest park frame along the drive, 62 props, takes about
    /// 24,000 corners; the kites about 1,800.
    static let vertexCapacity = 120_000
    static let indexCapacity = 360_000
    /// The mesh's place is the first prop's, kept to this grid (corners are written from it).
    static let originGrid: Double = 64

    let root = Entity()
    private let shapes: ParkPropShapes
    private let palette: ParkPropPalette
    private let low: LowLevelMesh
    private let entity: ModelEntity
    private var vertices: [ParkVertex]
    private var uvs: [SIMD2<Float>]
    private var indices: [UInt32]
    private var lastRead = -1

    /// How many pieces are drawn now.
    private(set) var props = 0
    /// A pixel's angle on the headset (about 3,660 pixels across each eye's 100 degrees, and a
    /// little finer at the middle): the width the game's lines take wherever they are.
    static let headsetPixel = 0.0005

    /// `pieces`: the scene's kinds of piece, in `file` (the park's props in park-figures.fcm, the kites in kites.fcm).
    init(file name: String, pieces listed: SceneManifest.ParkLife.Props, dir: URL, label: String, light: (Entity) -> Void) throws {
        let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(name))
        shapes = try ParkPropShapes(file: file, scene: listed)
        palette = ParkPropPalette(shapes: shapes)
        vertices = [ParkVertex](repeating: ParkVertex(position: .zero, normal: SIMD3(0, 1, 0)), count: Self.vertexCapacity)
        uvs = [SIMD2<Float>](repeating: .zero, count: Self.vertexCapacity)
        indices = [UInt32](repeating: 0, count: Self.indexCapacity)
        var descriptor = LowLevelMesh.Descriptor()
        descriptor.vertexAttributes = [
            LowLevelMesh.Attribute(semantic: .position, format: .float3, layoutIndex: 0, offset: MemoryLayout<ParkVertex>.offset(of: \.position) ?? 0),
            LowLevelMesh.Attribute(semantic: .normal, format: .float3, layoutIndex: 0, offset: MemoryLayout<ParkVertex>.offset(of: \.normal) ?? 16),
            LowLevelMesh.Attribute(semantic: .uv0, format: .float2, layoutIndex: 1, offset: 0),
        ]
        descriptor.vertexLayouts = [
            LowLevelMesh.Layout(bufferIndex: 0, bufferStride: MemoryLayout<ParkVertex>.stride),
            LowLevelMesh.Layout(bufferIndex: 1, bufferStride: MemoryLayout<SIMD2<Float>>.stride),
        ]
        descriptor.vertexCapacity = Self.vertexCapacity
        descriptor.indexCapacity = Self.indexCapacity
        descriptor.indexType = .uint32
        low = try LowLevelMesh(descriptor: descriptor)
        low.withUnsafeMutableBytes(bufferIndex: 0) { raw in raw.initializeMemory(as: UInt8.self, repeating: 0) }
        low.parts.replaceAll([])
        let builder = FCMeshBuilder()
        let made = try builder.materials(for: file)
        let first = listed.firstMaterial
        guard made.count >= first + shapes.materials, let picture = Self.palettePicture(palette) else {
            throw ParkPropShapes.ShapeError.missing("materials")
        }
        // (a coloured material over the palette in the file's finish; the others as the file makes them. The closure reads
        // a copy: a stored property read inside it would capture self before `entity` is set, which Xcode 26 refuses)
        let coloured = shapes.coloured, finishes = file.header.materials
        let materials: [RealityKit.Material] = (0..<shapes.materials).map { m in
            coloured[m] ? Self.paletteLook(picture, finish: finishes[first + m]) : made[first + m]
        }
        entity = ModelEntity(mesh: try MeshResource(from: low), materials: materials)
        entity.name = label
        root.name = label
        root.addChild(entity)
        light(entity)
    }

    /// Draws the props as the last tick placed them (`read` moves on with each reading).
    /// `cords`: pieces drawn at least a pixel wide from the eye (the kites' lines), as the game's lines are.
    func update(_ poses: [Double], part: Int?, read: Int, cords: ParkPropMesh.Cords? = nil) {
        guard read != lastRead else { return }
        lastRead = read
        guard let part, part >= 14, poses.count >= part else {
            if props > 0 { low.parts.replaceAll([]); props = 0 }
            return
        }
        let origin = SIMD3(poses[11], poses[12], poses[13]).rounded(grid: Self.originGrid)
        let shapes = self.shapes, palette = self.palette
        let drawn = poses.withUnsafeBufferPointer { p in
            vertices.withUnsafeMutableBufferPointer { v in
                uvs.withUnsafeMutableBufferPointer { u in
                    indices.withUnsafeMutableBufferPointer { i in
                        ParkPropMesh.pose(p, propSize: part, origin: origin, shapes: shapes, palette: palette, vertices: v, uvs: u, indices: i, cords: cords)
                    }
                }
            }
        }
        props = drawn.props
        guard drawn.vertices > 0, let bounds = drawn.bounds else { low.parts.replaceAll([]); return }
        low.withUnsafeMutableBytes(bufferIndex: 0) { raw in
            vertices.withUnsafeBytes { raw.copyMemory(from: UnsafeRawBufferPointer(rebasing: $0[0..<(drawn.vertices * MemoryLayout<ParkVertex>.stride)])) }
        }
        low.withUnsafeMutableBytes(bufferIndex: 1) { raw in
            uvs.withUnsafeBytes { raw.copyMemory(from: UnsafeRawBufferPointer(rebasing: $0[0..<(drawn.vertices * MemoryLayout<SIMD2<Float>>.stride)])) }
        }
        let total = drawn.indices.reduce(0, +)
        low.withUnsafeMutableIndices { raw in
            indices.withUnsafeBytes { raw.copyMemory(from: UnsafeRawBufferPointer(rebasing: $0[0..<(total * MemoryLayout<UInt32>.stride)])) }
        }
        let box = BoundingBox(min: bounds.low, max: bounds.high)
        var parts: [LowLevelMesh.Part] = [], at = 0
        for (finish, count) in drawn.indices.enumerated() {
            if count > 0 {
                parts.append(LowLevelMesh.Part(indexOffset: at * MemoryLayout<UInt32>.stride, indexCount: count, topology: .triangle,
                                               materialIndex: finish, bounds: box))
            }
            at += count
        }
        low.parts.replaceAll(parts)
        entity.position = SIMD3(Float(origin.x), Float(origin.y), Float(origin.z))
    }

    /// The palette picture: read unfiltered (a texel a colour), sRGB with its fourth byte skipped (the pieces are solid).
    private static func palettePicture(_ palette: ParkPropPalette) -> PhysicallyBasedMaterial.Texture? {
        let side = palette.side
        var bytes = [UInt8](repeating: 0, count: side * side * 4)
        for (i, texel) in palette.palette.enumerated() {
            bytes[i * 4] = texel.x
            bytes[i * 4 + 1] = texel.y
            bytes[i * 4 + 2] = texel.z
            bytes[i * 4 + 3] = 255
        }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: side, height: side, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: side * 4,
                                  space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: provider, decode: nil,
                                  shouldInterpolate: false, intent: .defaultIntent),
              let resource = try? TextureResource(image: image, options: .init(semantic: .color)) else { return nil }
        let sampler = MTLSamplerDescriptor()
        sampler.sAddressMode = .clampToEdge
        sampler.tAddressMode = .clampToEdge
        sampler.minFilter = .nearest
        sampler.magFilter = .nearest
        sampler.mipFilter = .notMipmapped
        sampler.maxAnisotropy = 1
        var texture = PhysicallyBasedMaterial.Texture(resource)
        texture.sampler = MaterialParameters.Texture.Sampler(sampler)
        return texture
    }

    /// The palette in a file material's finish: unlit (the headphones' glow, as it is) or lit with
    /// its roughness and metal, both sides where the game draws both, and the share of its own
    /// colour that glows through (the kites' cloth: the game's shader adds its colour x kiteGlow).
    private static func paletteLook(_ texture: PhysicallyBasedMaterial.Texture, finish: FCMeshFile.Material) -> RealityKit.Material {
        if finish.unlit == true {
            var glow = UnlitMaterial()
            glow.color = .init(tint: UIColor.white, texture: texture)
            if finish.doubleSided == true { glow.faceCulling = .none }
            return glow
        }
        var pbr = PhysicallyBasedMaterial()
        pbr.baseColor = .init(tint: UIColor.white, texture: texture)
        pbr.roughness = .init(floatLiteral: finish.roughness ?? 0.7)
        pbr.metallic = .init(floatLiteral: finish.metallic ?? 0)
        if finish.doubleSided == true { pbr.faceCulling = .none }
        let share = finish.emissive?.max() ?? 0
        if share > 0 {
            pbr.emissiveColor = .init(color: UIColor.white, texture: texture)
            pbr.emissiveIntensity = share
        }
        return pbr
    }
}

private extension SIMD3 where Scalar == Double {
    /// Each coordinate to the nearest multiple of `grid`.
    func rounded(grid: Double) -> SIMD3<Double> {
        SIMD3((x / grid).rounded() * grid, (y / grid).rounded() * grid, (z / grid).rounded() * grid)
    }
}
