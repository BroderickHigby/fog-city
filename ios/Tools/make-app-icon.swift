// Build the iPhone and iPad app icon from the game's loading-screen logo: one opaque 1024 px square
// (iOS rounds the corners itself, and the App Store takes no icon with transparency).
// From the repository root:
//   xcrun swift ios/Tools/make-app-icon.swift src/ui/loading/logo.svg \
//     ios/FogCityGame/Assets.xcassets/AppIcon.appiconset/icon-1024.png
import AppKit
import Foundation
import ImageIO

guard CommandLine.arguments.count == 3, let logo = NSImage(contentsOfFile: CommandLine.arguments[1]) else {
    fatalError("Usage: make-app-icon.swift LOGO.svg OUTPUT.png")
}
let side = 1024
guard let space = CGColorSpace(name: CGColorSpace.sRGB),
      let canvas = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                             space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
    fatalError("Could not make the drawing surface")
}
NSGraphicsContext.saveGraphicsState()
let context = NSGraphicsContext(cgContext: canvas, flipped: false)
context.imageInterpolation = .high
NSGraphicsContext.current = context
// The same night gradient as the Mac icon (macos/make-icon.swift), to every edge.
NSGradient(colors: [NSColor(srgbRed: 0.12, green: 0.15, blue: 0.22, alpha: 1),
                    NSColor(srgbRed: 0.035, green: 0.05, blue: 0.10, alpha: 1)])!
    .draw(in: NSRect(x: 0, y: 0, width: side, height: side), angle: -90)
// The logo is 700 x 640. Keep it inside the area that the rounded corners never cut.
logo.draw(in: NSRect(x: 132, y: 164, width: 760, height: 695), from: .zero, operation: .sourceOver, fraction: 1)
NSGraphicsContext.restoreGraphicsState()
let output = URL(fileURLWithPath: CommandLine.arguments[2])
guard let image = canvas.makeImage(),
      let file = CGImageDestinationCreateWithURL(output as CFURL, "public.png" as CFString, 1, nil) else {
    fatalError("Could not make the icon file")
}
CGImageDestinationAddImage(file, image, nil)
guard CGImageDestinationFinalize(file) else { fatalError("Could not write " + output.path) }
