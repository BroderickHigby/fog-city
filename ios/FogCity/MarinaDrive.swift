import Foundation
import simd

struct MarinaRoute: Decodable {
  let name: String
  let centerline: [[Float]]
  let width: Float
  let bridge: [Float]

  var start: Float { centerline[0][0] + 25 }
  var end: Float { centerline[centerline.count - 1][0] - 25 }

  func location(_ x: Float) -> (z: Float, y: Float, tangent: Float) {
    let i = centerline.dropFirst().firstIndex { $0[0] >= x } ?? centerline.count - 1
    let a = centerline[i - 1]
    let b = centerline[i]
    let dx = max(0.001, b[0] - a[0])
    let f = min(1, max(0, (x - a[0]) / dx))
    return (a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, (b[1] - a[1]) / dx)
  }
}

struct MarinaDrive {
  let route: MarinaRoute
  var x: Float = 0, z: Float = 0, heading: Float = 0, speed: Float = 0
  var steering: Float = 0, throttle: Float = 0
  var rides = 0
  var passenger = false
  private var dwell: Float = 0

  init(_ route: MarinaRoute) {
    self.route = route
    resetCar()
  }
  mutating func resetCar() {
    x = min(route.end - 30, max(route.start + 45, 110))
    let road = route.location(x)
    z = road.z - 3.1
    heading = atan2(-1, road.tangent)
    steering = 0
    throttle = 0
    speed = 0
    dwell = 0
  }
  var targetX: Float { passenger ? route.start + 65 : 70 }
  var targetZ: Float { route.location(targetX).z - 4.7 }
  var distance: Float { hypotf(targetX - x, targetZ - z) }
  var mph: Int { Int((abs(speed) * 2.23694).rounded()) }
  var gear: String { speed < -0.12 ? "R" : speed > 0.12 ? "D" : "N" }

  mutating func step(_ dt: Float) {
    let pressed = throttle
    let againstTravel = (speed > 0.06 && pressed < 0) || (speed < -0.06 && pressed > 0)
    if againstTravel {
      let delta = (1.2 + 10.5 * abs(pressed)) * dt
      speed = abs(speed) <= delta ? 0 : speed - copysignf(delta, speed)
    } else if abs(pressed) > 0 {
      let direction: Float = pressed > 0 ? 1 : -1
      let cap: Float = (direction > 0 ? 22 : 8) * abs(pressed)
      let accel: Float = direction > 0 ? 6.7 : 5.1
      speed += direction * accel * abs(pressed) * min(1, max(0, (cap - abs(speed)) / 3)) * dt
    } else {
      speed = copysignf(max(0, abs(speed) - (0.95 + 0.014 * speed * speed) * dt), speed)
    }
    let angle = steering * 0.57 / (1 + abs(speed) * 0.035)
    heading += speed / 2.85 * tanf(angle) * dt
    x += sinf(heading) * speed * dt
    z -= cosf(heading) * speed * dt
    let margin = route.width / 2 - 1.02
    let center = route.location(x).z
    if x < route.start || x > route.end || abs(z - center) > margin {
      x = min(route.end, max(route.start, x))
      z = center + min(margin, max(-margin, z - center))
      speed *= expf(-8 * dt)
    }
    if distance < 8 && abs(speed) < 0.7 {
      dwell += dt
      if dwell >= 0.7 {
        if passenger { rides += 1 }
        passenger.toggle()
        dwell = 0
      }
    } else {
      dwell = 0
    }
  }
}
