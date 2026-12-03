// Build the Dock icon from the game's own loading-screen logo.
import AppKit
import Foundation

let output = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
guard let logo = NSImage(contentsOfFile: CommandLine.arguments[1]) else { fatalError("Loading logo is missing") }
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0)!
        bitmap.size = NSSize(width: 1024, height: 1024)
        let context = NSGraphicsContext(bitmapImageRep: bitmap)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        context.imageInterpolation = .high
        let backdrop = NSBezierPath(roundedRect: NSRect(x: 66, y: 66, width: 892, height: 892),
                                    xRadius: 190, yRadius: 190)
        NSGradient(colors: [NSColor(srgbRed: 0.12, green: 0.15, blue: 0.22, alpha: 1),
                            NSColor(srgbRed: 0.035, green: 0.05, blue: 0.10, alpha: 1)])!.draw(in: backdrop, angle: -90)
        logo.draw(in: NSRect(x: 100, y: 142, width: 824, height: 754), from: .zero, operation: .sourceOver, fraction: 1)
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 2 ? "@2x" : ""
        let filename = "icon_\(size)x\(size)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to: output.appendingPathComponent(filename))
    }
}
