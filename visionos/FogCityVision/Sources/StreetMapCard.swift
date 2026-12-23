import SwiftUI
import FogCityDriveKit

/// The dashboard's street map as the drive's last frame left it: what the game's instruments.js
/// drawMap draws for the cab (the drive core's view) and the sheets of streets its street-map.js
/// painted, two at most as it keeps two. A sheet's paint comes once from the drive; it is painted
/// into a picture off the main thread (StreetMapPicture.painted) and drawn from then on.
@MainActor
@Observable
final class StreetMapState {
    private(set) var view: StreetMapView? = nil
    private(set) var pictures: [StreetMapPicture] = []
    @ObservationIgnored private var painting: Set<String> = []
    /// How finely the sheets are painted: twice the game's canvas, as the panel is drawn at twice its points.
    @ObservationIgnored var scale: CGFloat = 2

    nonisolated init() {}

    func show(_ next: StreetMapView?) {
        if next != view { view = next }
    }

    func paint(_ sheet: StreetMapSheet) {
        guard !painting.contains(sheet.id), !pictures.contains(where: { $0.id == sheet.id }) else { return }
        painting.insert(sheet.id)
        let fine = scale
        Task.detached(priority: .userInitiated) { [weak self] in
            let picture = StreetMapPicture.painted(sheet, scale: fine)
            await self?.add(picture, for: sheet.id)
        }
    }

    private func add(_ picture: StreetMapPicture?, for id: String) {
        painting.remove(id)
        guard let picture else { return }
        pictures.removeAll { $0.id == picture.id }
        pictures.append(picture)
        if pictures.count > 2 { pictures.removeFirst(pictures.count - 2) }
    }

    /// The sheet the view draws, or the last painted until it comes (street-map.js draws the sheet
    /// it has until the next is done).
    var shown: StreetMapPicture? {
        guard let view else { return pictures.last }
        return pictures.last(where: { $0.id == view.sheet.id }) ?? pictures.last
    }

    func clear() {
        view = nil
        pictures = []
        painting = []
    }
}

/// The game's nav card map (waterfront/index.html `<canvas id="map" width="384" height="248">`,
/// style.css #navcard: 190 x 96 px on the desktop, the canvas stretched to fill it, 5 px corners
/// and a 1 px light edge): the streets heading up, the route's line, the stop's ring and the cab.
struct StreetMapCard: View {
    let state: StreetMapState
    /// The card's width in points; its height is the game's 190 : 96.
    var width: CGFloat = 380

    var body: some View {
        let height = (width / StreetMapPainter.dashShownAspect).rounded()
        // (read here, so the card is drawn again when either changes)
        let view = state.view
        let picture = state.shown
        Canvas { context, size in
            if let view {
                context.withCGContext { cg in
                    cg.scaleBy(x: size.width / StreetMapPainter.dashWidth, y: size.height / StreetMapPainter.dashHeight)
                    StreetMapPainter.drawDash(view, picture: picture, into: cg)
                }
            } else {
                context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Color(hex: "#203134")))
            }
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color(hex: "#f3e8c4").opacity(65.0 / 255.0), lineWidth: 2))
        .accessibilityElement()
        .accessibilityLabel("Street map and route")
    }
}
