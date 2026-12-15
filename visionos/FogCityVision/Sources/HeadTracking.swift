import ARKit
import QuartzCore
import simd

/// The headset's pose in the immersive space (ARKit world tracking), for recentering the cockpit
/// on the player's head. Where world tracking is not available (the simulator) there is no pose
/// and the cockpit uses a seated default.
@MainActor
final class HeadTracking {
    private let session = ARKitSession()
    private let world = WorldTrackingProvider()
    private(set) var running = false

    func start() async {
        guard WorldTrackingProvider.isSupported, !running else { return }
        do {
            try await session.run([world])
            running = true
        } catch {
            running = false
        }
    }

    func stop() {
        session.stop()
        running = false
    }

    /// The head's transform now, if tracked.
    func head() -> simd_float4x4? {
        guard running, world.state == .running,
              let anchor = world.queryDeviceAnchor(atTimestamp: CACurrentMediaTime()), anchor.isTracked else { return nil }
        return anchor.originFromAnchorTransform
    }
}
