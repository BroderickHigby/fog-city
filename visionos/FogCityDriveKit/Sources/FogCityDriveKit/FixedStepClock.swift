import Foundation

/// The game's fixed-step loop (main.js: DT = 1/60 with the remainder carried) for a display that runs at
/// its own rate (90 or 96 Hz on Vision Pro). advance() says how many ticks to run this frame and how far
/// the frame sits between the last two ticks, for drawing.
public struct FixedStepClock {
    public let dt: Double
    /// The most ticks one frame may run: a long stall drops time instead of spiralling.
    public var maxSteps: Int
    public private(set) var accumulator: Double = 0
    public private(set) var ticks: Int = 0

    public init(dt: Double = 1.0 / 60.0, maxSteps: Int = 6) {
        self.dt = dt
        self.maxSteps = maxSteps
    }

    public mutating func advance(by frameTime: Double) -> (steps: Int, alpha: Double) {
        let t = frameTime.isFinite ? min(max(frameTime, 0), 0.25) : 0
        accumulator += t
        var steps = Int((accumulator / dt).rounded(.down))
        if steps > maxSteps {
            steps = maxSteps
            accumulator = dt * Double(steps) + min(accumulator - dt * Double(steps), dt * 0.999)
        }
        accumulator -= dt * Double(steps)
        ticks += steps
        return (steps, min(max(accumulator / dt, 0), 1))
    }

    public mutating func reset() {
        accumulator = 0
        ticks = 0
    }
}
