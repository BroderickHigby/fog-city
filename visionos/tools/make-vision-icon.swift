// The Apple Vision Pro app icon, drawn from the game's loading-screen logo (src/ui/loading/logo.svg)
// as the iPhone and Mac icons are (ios/Tools/make-app-icon.swift and macos/make-icon.swift on the
// Apple builds' branch). visionOS draws an icon as a circle of up to three layers, a little apart
// in depth, so the logo is split in two: the sun (the middle layer) over the same night gradient
// as theirs (the back layer, opaque), and the words and the number in front (the front layer).
// Each layer is a 1024 px square; the logo keeps its own 700 x 640 size in the middle, where the
// circle the system cuts leaves all of it (its widest part, the banner's corners, comes to 437 px
// from the centre of 512).
// The app's build runs it before it compiles the asset catalog (visionos/tools/draw-vision-icon.sh,
// project.yml's third pre-build script), on the Mac that builds it (the logo's fonts are the Mac's:
// Futura first). By hand, from the repository root: visionos/tools/draw-vision-icon.sh --force
// It writes the stack whole: its Contents.json files and back.png, middle.png and front.png.
import AppKit
import Foundation
import ImageIO

let arguments = CommandLine.arguments
guard arguments.count == 3 else { fatalError("Usage: make-vision-icon.swift LOGO.svg AppIcon.solidimagestack") }
let svg: String
do { svg = try String(contentsOfFile: arguments[1], encoding: .utf8) } catch { fatalError("Could not read \(arguments[1]): \(error)") }
let stack = URL(fileURLWithPath: arguments[2])
let side = 1024
let logoRect = NSRect(x: (side - 700) / 2, y: (side - 640) / 2, width: 700, height: 640)

/// `text` without the piece from `start` to the first `end` after it (`start` must be there once).
func cut(_ text: String, from start: String, to end: String) -> String {
    guard let a = text.range(of: start), text.range(of: start, range: a.upperBound..<text.endIndex) == nil,
          let b = text.range(of: end, range: a.upperBound..<text.endIndex) else {
        fatalError("The logo no longer has \(start) once, as this tool splits it (src/ui/loading/logo.svg)")
    }
    var out = text
    out.removeSubrange(a.lowerBound..<b.upperBound)
    return out
}
// the sun alone: the group of the words and the number runs to the end of the file
let sunOnly = cut(svg, from: "<g font-family=", to: "\n  </g>\n</svg>") + "\n</svg>\n"
// the words and the number alone: the sun's group holds no group of its own
let wordsOnly = cut(svg, from: "<g clip-path=\"url(#sunClip)\"", to: "</g>")

/// The logo's SVG text as an image (AppKit reads SVG from a file, as the iPhone icon's tool does).
func image(of text: String, named name: String) -> NSImage {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("fog-city-vision-icon-\(name).svg")
    do { try text.write(to: file, atomically: true, encoding: .utf8) } catch { fatalError("Could not write \(file.path): \(error)") }
    guard let image = NSImage(contentsOf: file) else { fatalError("AppKit could not read the logo's \(name) as SVG") }
    return image
}

guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { fatalError("No sRGB colour space") }
/// One 1024 px layer: opaque (the back) or with its alpha (the others).
func layer(opaque: Bool, _ draw: () -> Void) -> CGImage {
    let alpha = opaque ? CGImageAlphaInfo.noneSkipLast : CGImageAlphaInfo.premultipliedLast
    guard let canvas = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                                 space: space, bitmapInfo: alpha.rawValue) else {
        fatalError("Could not make the drawing surface")
    }
    NSGraphicsContext.saveGraphicsState()
    let context = NSGraphicsContext(cgContext: canvas, flipped: false)
    context.imageInterpolation = .high
    NSGraphicsContext.current = context
    draw()
    NSGraphicsContext.restoreGraphicsState()
    guard let image = canvas.makeImage() else { fatalError("Could not make a layer") }
    return image
}

func write(_ json: String, to url: URL) {
    do {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try (json + "\n").write(to: url, atomically: true, encoding: .utf8)
    } catch { fatalError("Could not write \(url.path): \(error)") }
}

func write(_ image: CGImage, to url: URL) {
    do { try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true) } catch {
        fatalError("Could not make \(url.deletingLastPathComponent().path): \(error)")
    }
    guard let file = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil) else {
        fatalError("Could not make \(url.path)")
    }
    CGImageDestinationAddImage(file, image, nil)
    guard CGImageDestinationFinalize(file) else { fatalError("Could not write \(url.path)") }
}

let sun = image(of: sunOnly, named: "sun"), words = image(of: wordsOnly, named: "words")
let layers: [(name: String, file: String, image: CGImage)] = [
    ("Front", "front.png", layer(opaque: false) {
        words.draw(in: logoRect, from: .zero, operation: .sourceOver, fraction: 1)
    }),
    ("Middle", "middle.png", layer(opaque: false) {
        sun.draw(in: logoRect, from: .zero, operation: .sourceOver, fraction: 1)
    }),
    // The same night gradient as the Mac and iPhone icons, to every edge.
    ("Back", "back.png", layer(opaque: true) {
        NSGradient(colors: [NSColor(srgbRed: 0.12, green: 0.15, blue: 0.22, alpha: 1),
                            NSColor(srgbRed: 0.035, green: 0.05, blue: 0.10, alpha: 1)])!
            .draw(in: NSRect(x: 0, y: 0, width: side, height: side), angle: -90)
    }),
]

let info = "\"info\" : {\n    \"author\" : \"xcode\",\n    \"version\" : 1\n  }"
write("{\n  \(info),\n  \"layers\" : [\n" + layers.map { "    {\n      \"filename\" : \"\($0.name).solidimagestacklayer\"\n    }" }.joined(separator: ",\n") + "\n  ]\n}",
      to: stack.appendingPathComponent("Contents.json"))
for l in layers {
    let folder = stack.appendingPathComponent("\(l.name).solidimagestacklayer")
    write("{\n  \(info)\n}", to: folder.appendingPathComponent("Contents.json"))
    let set = folder.appendingPathComponent("Content.imageset")
    write("{\n  \"images\" : [\n    {\n      \"filename\" : \"\(l.file)\",\n      \"idiom\" : \"vision\",\n      \"scale\" : \"2x\"\n    }\n  ],\n  \(info)\n}",
          to: set.appendingPathComponent("Contents.json"))
    write(l.image, to: set.appendingPathComponent(l.file))
}
print("wrote \(stack.path): \(layers.map(\.file).joined(separator: ", "))")
