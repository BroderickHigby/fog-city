import UIKit

/// Separate controls keep UIKit touch ownership independent when either thumb lifts.
final class Thumbstick: UIControl {
  enum Axis { case steering, drive }
  let axis: Axis
  var onChange: ((Float) -> Void)?
  private(set) var amount: CGFloat = 0
  private var finger: UITouch?
  private var origin = CGPoint.zero
  private var travel: CGFloat { min(bounds.width, bounds.height) * 0.32 }
  init(_ axis: Axis) {
    self.axis = axis
    super.init(frame: .zero)
    isOpaque = false
    isMultipleTouchEnabled = true
    isAccessibilityElement = true
    accessibilityTraits = [.adjustable]
    accessibilityLabel = axis == .steering ? "Steering" : "Accelerator and brake"
    accessibilityIdentifier = axis == .steering ? "steer-stick" : "drive-stick"
    accessibilityHint =
      axis == .steering
      ? "Slide left or right to steer."
      : "Slide up to accelerate. Slide down to brake, then reverse."
    update(0)
  }
  required init?(coder: NSCoder) { fatalError() }
  private func update(_ value: CGFloat) {
    amount = min(1, max(-1, value))
    let p = Int(abs(amount) * 100)
    accessibilityValue =
      p == 0
      ? "Centered"
      : "\(p)% "
        + (axis == .steering
          ? (amount < 0 ? "left" : "right") : (amount < 0 ? "brake or reverse" : "gas"))
    onChange?(Float(amount))
    setNeedsDisplay()
  }
  func reset() {
    finger = nil
    update(0)
  }
  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard finger == nil, let t = touches.first else { return }
    finger = t
    origin = t.location(in: self)
    update(0)
  }
  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard let t = finger, touches.contains(t) else { return }
    let p = t.location(in: self)
    let delta = axis == .steering ? p.x - origin.x : origin.y - p.y
    let dead: CGFloat = 3
    update(copysign(max(0, abs(delta) - dead) / (travel - dead), delta))
  }
  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
    if let f = finger, touches.contains(f) { reset() }
  }
  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
    if let f = finger, touches.contains(f) { reset() }
  }
  override func accessibilityIncrement() { update(amount + 0.25) }
  override func accessibilityDecrement() { update(amount - 0.25) }
  override func draw(_ rect: CGRect) {
    let c = UIGraphicsGetCurrentContext()!
    let w = bounds.width
    let mid = CGPoint(x: w / 2, y: bounds.height / 2)
    let r = min(w, bounds.height) / 2 - 2
    c.setFillColor(UIColor(red: 0.035, green: 0.08, blue: 0.11, alpha: 0.87).cgColor)
    c.fillEllipse(in: CGRect(x: mid.x - r, y: mid.y - r, width: r * 2, height: r * 2))
    c.setLineWidth(1)
    c.setStrokeColor(UIColor(white: 1, alpha: 0.45).cgColor)
    c.strokeEllipse(in: CGRect(x: mid.x - r, y: mid.y - r, width: r * 2, height: r * 2))
    let horizontal = axis == .steering
    let a = CGPoint(x: mid.x - (horizontal ? travel : 0), y: mid.y - (horizontal ? 0 : travel))
    let b = CGPoint(x: mid.x + (horizontal ? travel : 0), y: mid.y + (horizontal ? 0 : travel))
    c.setStrokeColor(UIColor(white: 1, alpha: 0.32).cgColor)
    c.setLineWidth(3)
    c.setLineCap(.round)
    c.move(to: a)
    c.addLine(to: b)
    c.strokePath()
    let gold = UIColor(red: 0.99, green: 0.79, blue: 0.39, alpha: 1)
    let dot = CGPoint(
      x: mid.x + (horizontal ? amount * travel : 0), y: mid.y - (horizontal ? 0 : amount * travel))
    c.setFillColor(gold.cgColor)
    c.fillEllipse(in: CGRect(x: dot.x - 10, y: dot.y - 10, width: 20, height: 20))
    let labels =
      horizontal
      ? [(mid.x - travel, mid.y - 19, "‹"), (mid.x + travel, mid.y - 19, "›")]
      : [(mid.x - 21, mid.y - travel - 3, "+"), (mid.x - 21, mid.y + travel - 3, "−")]
    for (x, y, text) in labels {
      (text as NSString).draw(
        at: CGPoint(x: x - 3, y: y - 2),
        withAttributes: [.font: UIFont.boldSystemFont(ofSize: 13), .foregroundColor: gold])
    }
  }
}
