import AppKit

/// What stands over the loading picture while a newer game comes in: a line of words, a bar, and after some seconds a button for
/// the game that is here already. Place, size and colors are those of the page's own loading bar (#load-dock in
/// waterfront/style.css), so nothing jumps when the page takes over.
@MainActor
final class UpdateBar: NSView {
    private let shade = Shade()
    private let ground = NSView()
    private let fill = NSView()
    private let line = NSTextField(labelWithString: "Getting the newest version")
    private let button = NSButton(title: "Play Now", target: nil, action: nil)
    private let play: () -> Void

    /// How much of the newer game is here, 0 to 1.
    var share = 0.0 {
        didSet {
            guard share != oldValue else { return }
            ground.setAccessibilityValue(NSNumber(value: share))
            place()
        }
    }

    var offersPlay = false { didSet { button.isHidden = !offersPlay } }

    init(over view: NSView, play: @escaping () -> Void) {
        self.play = play
        super.init(frame: view.bounds)
        autoresizingMask = [.width, .height]
        let cream = NSColor(srgbRed: 1, green: 0.973, blue: 0.898, alpha: 1)
        paint(ground, NSColor(white: 1, alpha: 0.28))
        paint(fill, NSColor(srgbRed: 0.969, green: 0.780, blue: 0.455, alpha: 1))
        ground.setAccessibilityElement(true)
        ground.setAccessibilityRole(.progressIndicator)
        ground.setAccessibilityLabel(line.stringValue)
        line.font = .systemFont(ofSize: 13, weight: .medium)
        line.textColor = cream
        button.isBordered = false
        button.wantsLayer = true
        button.layer?.backgroundColor = NSColor(srgbRed: 0.09, green: 0.137, blue: 0.149, alpha: 0.85).cgColor
        button.layer?.borderColor = NSColor(white: 1, alpha: 0.5).cgColor
        button.layer?.borderWidth = 1
        button.layer?.cornerRadius = 18
        button.attributedTitle = NSAttributedString(string: button.title, attributes: [
            .font: NSFont.systemFont(ofSize: 14, weight: .semibold), .foregroundColor: cream])
        button.target = self
        button.action = #selector(pressed)
        button.isHidden = true
        ground.addSubview(fill)
        for part in [shade, ground, line, button] { addSubview(part) }
        place()
        view.addSubview(self)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("UpdateBar has no storyboard") }

    private func paint(_ part: NSView, _ color: NSColor) {
        part.wantsLayer = true
        part.layer?.backgroundColor = color.cgColor
        part.layer?.cornerRadius = 2
    }

    @objc private func pressed() { play() }

    override func resizeSubviews(withOldSize oldSize: NSSize) { place() }

    private func place() {
        let width = min(300, bounds.width * 0.44), bottom = min(max(18, bounds.height * 0.06), 56)
        shade.frame = NSRect(x: 0, y: 0, width: bounds.width, height: bounds.height * 0.24)
        ground.frame = NSRect(x: (bounds.width - width) / 2, y: bottom, width: width, height: 4)
        fill.frame = NSRect(x: 0, y: 0, width: width * min(1, max(0, share)), height: 4)
        line.sizeToFit()
        line.setFrameOrigin(NSPoint(x: (bounds.width - line.frame.width) / 2, y: bottom + 14))
        button.frame = NSRect(x: (bounds.width - 124) / 2, y: line.frame.maxY + 14, width: 124, height: 36)
    }

    /// The dark foot of the picture, so that the words can be read on any of them.
    private final class Shade: NSView {
        override func draw(_ dirtyRect: NSRect) {
            let dark = NSColor(srgbRed: 0.016, green: 0.063, blue: 0.094, alpha: 0.6)
            NSGradient(starting: dark, ending: dark.withAlphaComponent(0))?.draw(in: bounds, angle: 90)
        }
    }
}
