import SwiftUI
import UIKit
import RealityKit
import FogCityDriveKit

/// The cover of a change of place ("Start now" from the list after a race: waterfront/playground/hop.js over
/// hop.mjs). The game lays its start's poster over the whole screen, the place's name and a thin bar at its
/// foot, while the car is put at the challenge's line, and fades it out as the car goes. Here the cab stays,
/// the steady thing round the seated player while the world is swapped: round the seat the game's dark
/// ground (#pg-hop's background) stands in place of the street, and over the bonnet, where the race's
/// banner stands, the poster with the name and the bar; both go together as the game's picture does
/// (HopCover: `ease-in` over HOP.fade). Nothing is fixed to the head, and nothing moves the view.
@MainActor
final class HopCoverView {
    /// The dark round the seat: 3.6 m round the driver's eyes, so the whole cab stays inside it.
    static let radius: Float = 3.6
    let shell: ModelEntity
    let card: Entity?
    private(set) var cover: HopCover

    init(body: Entity, eye: SIMD3<Float>, look: SceneManifest.Hop, card: Entity?) {
        var material = UnlitMaterial(color: FinishConfettiView.colour(look.background))
        material.blending = .transparent(opacity: .init(floatLiteral: 1))
        material.faceCulling = .none // seen from inside
        shell = ModelEntity(mesh: .generateSphere(radius: Self.radius), materials: [material])
        shell.name = "hop-cover"
        shell.position = eye
        shell.components.set(OpacityComponent(opacity: 0))
        shell.isEnabled = false
        body.addChild(shell)
        self.card = card
        card?.components.set(OpacityComponent(opacity: 0))
        card?.isEnabled = false
        cover = HopCover(fade: look.fade, seconds: look.bar.seconds, travel: look.bar.travel)
    }

    /// One drawn frame: what the drive says of the change of place (nil when none), on the drive's clock.
    func update(_ hop: PlaygroundText.Hop?, dt: Double, reduceMotion: Bool) -> HopCover? {
        cover.update(hop, dt: dt, reduceMotion: reduceMotion)
        let shown = cover.on, opacity = Float(cover.opacity)
        shell.isEnabled = shown
        card?.isEnabled = shown
        if shown {
            shell.components.set(OpacityComponent(opacity: opacity))
            card?.components.set(OpacityComponent(opacity: opacity))
        }
        return shown ? cover : nil
    }
}

/// hop.js's #pg-hop on its card: the start's poster whole, the shade from `shade.from` of its height down,
/// the line of what ended (`small`) over the place's name (`b`, its weight), and the thin bar at its foot
/// with its stripe sliding to and fro. Sizes are for a card 960 pt wide shown at twice its size two
/// metres ahead (the game's are a screen's: 15 px text, a 46 px name, a 5 px bar).
struct HopCard: View {
    @Environment(AppModel.self) private var model
    static let width: CGFloat = 960

    var body: some View {
        if let look = model.hopLook, let cover = model.hopCover, let name = cover.name {
            let height = Self.width * CGFloat(look.size[1]) / CGFloat(max(1, look.size[0]))
            let shade = look.shade
            let barHeight = CGFloat(look.bar.height) * 1.6
            ZStack(alignment: .bottomLeading) {
                Color(hex: look.background)
                if let poster = model.hopPoster {
                    Image(uiImage: poster).resizable().aspectRatio(contentMode: .fill)
                }
                LinearGradient(colors: [.clear, Color(red: shade.colour[0] / 255, green: shade.colour[1] / 255, blue: shade.colour[2] / 255, opacity: shade.alpha)],
                               startPoint: .top, endPoint: .bottom)
                    .frame(height: height * CGFloat(1 - shade.from))
                VStack(alignment: .leading, spacing: 4) {
                    if let line = cover.line {
                        Text(line).font(.system(size: 17, weight: .semibold)).foregroundStyle(Color(hex: look.small))
                    }
                    Text(name).font(.system(size: 40, weight: Self.weight(look.weight))).foregroundStyle(Color(hex: look.text))
                        .lineLimit(2).multilineTextAlignment(.leading)
                }
                .padding(.leading, 28).padding(.bottom, 30 + barHeight)
                HopBar(look: look.bar, stripe: cover.stripe, width: Self.width, height: barHeight)
            }
            .frame(width: Self.width, height: height)
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .accessibilityElement(children: .combine)
            .accessibilityLabel([cover.line, name].compactMap { $0 }.joined(separator: ", "))
        } else {
            Color.clear.frame(width: Self.width, height: 1)
        }
    }

    /// CSS's 800 is SwiftUI's heavy; 700 bold; less semibold.
    static func weight(_ css: Int) -> Font.Weight { css >= 800 ? .heavy : css >= 700 ? .bold : .semibold }
}

/// hop.js's `#pg-hop i`: the track (white at `track`) and its stripe (`width` of it, `colour`), `stripe` of its own widths along.
struct HopBar: View {
    let look: SceneManifest.Hop.Bar
    let stripe: Double
    let width: CGFloat
    let height: CGFloat

    var body: some View {
        let part = width * CGFloat(look.width)
        ZStack(alignment: .leading) {
            Rectangle().fill(Color.white.opacity(look.track))
            Rectangle().fill(Color(hex: look.colour)).frame(width: part).offset(x: part * CGFloat(stripe))
        }
        .frame(width: width, height: height)
        .clipped()
    }
}
