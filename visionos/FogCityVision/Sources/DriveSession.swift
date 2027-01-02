import Foundation
import RealityKit
import UIKit
import simd
#if canImport(MediaAccessibility)
import MediaAccessibility
#endif
import FogCityDriveKit

/// One drive: loads the slice's scene and, each displayed frame, asks the kit's DriveRunner for the
/// frame to draw (the game's driving code at its fixed 60 Hz on a thread of its own, with the
/// player's controls, pause, finish, recoveries, the cockpit rig, comfort and Bay FM's guide cues;
/// DriveLoop is that drive) and applies what it says: the world placed
/// around the seated player (the world turns about the vertical and slides; the horizon stays
/// level), the cab and its wheels, the props and lamp posts the car knocks over, the bins and
/// benches it sends sliding, the cars parked at the kerbs (ParkedCars), the street's moving traffic
/// (TrafficCars), the overlays and the sound.
/// In the opening race it also draws the other cars, the NOS bottles and the gate at the line.
@MainActor
final class DriveSession {
    let model: AppModel
    /// The immersive space's own frame (ARKit's world origin, on the floor where the space opened).
    let root = Entity()
    /// The game's coordinates (metres, +x east, +y up, +z south), placed by the rig every frame.
    let world = Entity()
    let skyAnchor = Entity()
    private let chassis = Entity()
    private let body = Entity()
    private var bay: Entity?
    /// The bay as the game's water shader draws it (BayWaterView, bay.fcm): in place of `bay` when the scene has it.
    private var bayWater: BayWaterView?
    /// The land round the bay past the city (FarLandView), placed for the eye each frame.
    private var farLand: FarLandView?
    /// The far city past the course's tiles (FarLandView over far-city.fcm), and the city's squares
    /// drawn now, under which it is not.
    private var farCity: FarLandView?
    private var drawnSquares: Set<String> = []
    /// The landmarks seen from past the land's knee, placed for the eye as the land is (FarModelView).
    private var farModels: [FarModelView] = []
    private var steeringWheel: (entity: Entity, rest: Transform, radPerSteer: Float)?
    /// The cab's door the rider's boarding swings (the game's crossover: the rear right one), and how.
    private var cabDoor: (entity: Entity, rest: Transform, door: SceneManifest.Cab.Door)?
    private var wheels: [(entity: Entity, rest: Transform, radius: Float, steer: Bool, spin: Float)] = []
    private var props: [String: Entity] = [:]
    /// What is going over now: a prop (PropFall) or, `lamp`, one of the street's lamp posts (LampFall).
    private var falls: [(entity: Entity, axis: SIMD3<Float>, t: Float, rest: simd_quatf, lamp: Bool)] = []
    /// The game's own trees, signal poles and signs are part of the scenery's chunks: under a
    /// chunk, one mesh holds the parts its props are in. The pack (kept open: its file is mapped,
    /// not read in) says which of that mesh's triangles are whose, so the ones the taxi knocks
    /// are lifted out of it as models of their own, which fall.
    private var sceneryFile: FCMeshFile?
    private var holders: [Int: Entity] = [:]
    private var held = SceneryProps()
    /// The meshes the holders had before anything was lifted out of them, and the props lifted.
    private var holderRest: [Int: MeshResource] = [:]
    private var lifted: [Entity] = []
    /// The bins, benches and racks the cab sent sliding, lifted out of the scenery the same way:
    /// each is placed where the game's knock says it is, tick by tick, until it lies still.
    private var loose: [String: Entity] = [:]
    /// The cars parked at the kerbs, drawn as the drive's events say.
    private var parked: ParkedCars?
    /// The neighbourhood's kerb cars are part of the scenery's chunks, like the props: a mesh of
    /// their own under each chunk, and another for those the opening race keeps off its street,
    /// which is not drawn for the race. One the cab shoves is lifted out of its mesh, like a bin,
    /// and lies where the drive's events say.
    private var kerb: KerbView?
    private var courseKerb: [Entity] = []
    /// The buildings' relief under the chunks (SceneryManifest.relief), each drawn while the cab is
    /// near its chunk, as the game details only the buildings near its camera.
    private var relief: [Entity] = []
    private var reliefNear: SceneryCulling?
    /// The kerb cars nearest the cab are drawn whole, as the game draws them: while the drive says
    /// a car is whole its triangles are out of its mesh and the game's own model of it stands
    /// there (KerbWholeCars). `kerbIDs`: the cars' names in the drive's order, by which a
    /// "kerbWhole" event counts them.
    private var kerbWhole: KerbWholeCars?
    private var kerbWholeView = KerbWholeView(count: 0)
    private var kerbIDs: [String] = []
    /// The kerb cars a booked fare's held kerb leaves out of their streets now (the drive's
    /// "kerbOut" events): their triangles are out of their meshes until the drive puts them back.
    private var kerbClear = KerbClearView(count: 0)
    private var kerbPlace: [String: Int] = [:]
    /// The street's moving traffic, drawn where the drive has each car in sight.
    private var traffic: TrafficCars?
    /// The soft flares round cars' lit lamps (the game's taxi-lighting/glow.js): the profile's
    /// picture and the looks the traffic's and the race's cabs share; nil with -lampGlow NO.
    private var lampFlares: LampFlareLooks?
    /// The people on the pavements, drawn where the drive has each one in sight.
    private var people: PeopleFigures?
    /// The people nearest the cab as the game's skinned crowd bodies (view.js's near tier).
    private var nearPeople: NearPeople?
    /// The promenade's dogs and pigeons, drawn where the drive has them (with the people).
    private var animals: AnimalFigures?
    /// The Bay's boats and the catamaran at the Ferry Building's float, where the drive has them.
    private var boats: BayBoats?
    /// The game's electric air taxis over the city, where the drive has them.
    private var airTaxis: AirTaxiFleet?
    /// The groups of people doing things together in the parks (ParkLifeView), or nil with -parkLife NO.
    private var parkLife: ParkLifeView?
    /// Their props (ParkPropsView), or nil with -parkProps NO.
    private var parkProps: ParkPropsView?
    /// Marina Green's kites, their tails, lines and stakes (ParkPropsView), or nil with -kites NO.
    private var kites: ParkPropsView?
    /// The kind of the kites' pieces that is a line's cord, drawn a pixel wide at least.
    private var kiteLine: Int?
    /// The Marina trail's kite fliers' kites (ParkPropsView over trail-kites.fcm), or nil with
    /// -trailKites NO or no trail; and the kind their lines' pieces name.
    private var trailKites: ParkPropsView?
    private var trailKiteLine: Int?
    /// The Marina trail's riders on the game's bikes (TrailBikesView), or nil with -trailRiders NO.
    private var trailBikes: TrailBikesView?
    /// The grass blades near the cab on the coastal meadows and Pier 39's beds (GrassBladesView), or nil with -grassBlades NO.
    private var grassBlades: GrassBladesView?
    /// The coastal lawns' thatch darker among those blades (ThatchShadeView), or nil with -thatchShade NO.
    private var thatchShade: ThatchShadeView?
    private var publicArt: PublicArtPieces?
    /// The opening race's fans along the kerbs (made at the first race), and the cast the drive was handed.
    private var raceFans: RaceFans?
    private var fansRecord: FansRecord?
    /// The work zone's cones by the start: the game's cone model, and one of it for each cone the
    /// drive has told, placed as its "cone" events say (ConePose).
    private var coneModel: Entity?
    private var cones: [Int: Entity] = [:]
    /// The Marina run club's truck, boards, towel and bottles (RunClubView), or nil in a scene without them.
    private var runClub: RunClubView?
    private var spill: SpillView?
    /// The getaway's light bars, spike strips, bills, sparks and smoke.
    private var getawayThings: GetawayThingsView?
    /// The end of a race's confetti over the bonnet (finish/index.js confetti), nil until the cockpit is attached.
    private var finishConfetti: FinishConfettiView?
    /// The cover of a change of place (playground/hop.js) round the seat, and its card over the bonnet.
    private var hopCover: HopCoverView?
    private var hopCard: Entity?
    /// A taxi shift's stop and chevrons (the game's markers.js shapes; the drive says where).
    private var fareMarks: FareMarks?
    /// The playground's markers (playground/view.js): the things to do along the drive.
    private var playgroundMarkers: PlaygroundMarkers?
    /// The tyres' marks on the road (the game's tire-trails.js, run by the drive core).
    private var tyreMarks: TyreMarksView?
    private var tyreSoil: TyreSoilView?
    /// A race's own smoke, rubber, sparks and boost flames (the game's race/fx.js, run by the drive core), made at the first race.
    private var raceFx: RaceFxView?
    /// The fare's rider seated beside the driver while aboard (the game's occupants).
    private var cabRider: CabRider?
    /// The bodies the game seats, each loaded once: the fare's rider in the cab and the F line's riders in its cars.
    private var riderBodies: RiderBodies?
    /// The F line's two streetcars in the median (the game's model; the drive says where).
    private var streetcars: Streetcars?
    /// The F line's two streetcars on the Fisherman's Wharf loop (the same model; the drive says where).
    private var wharfStreetcars: WharfStreetcars?
    /// The Powell–Hyde cable cars (the game's line and cars; the drive says where), or nil with -cableCars NO.
    private var cableCars: CableCarsView?
    /// Their bell, clatter and hum (the game's cable-car/audio.js, heard from the eye).
    private var cableAudio: CableCarAudio?
    /// The cab's model, which the game hides while the cab is in the bay and flashes once it is put
    /// back ashore (the frame's cabHidden), the rider in it with it.
    private var cabModel: Entity?
    /// The splash where the cab went into the bay (the game's water-crash-view.js shapes; the drive says where and when).
    private var waterSplash: WaterSplashView?
    private var vignetteEntity: Entity?
    private var fadeEntity: Entity?
    private var pauseCard: Entity?
    private var loadingCard: Entity?
    private var skyLight: Entity?

    /// One of the race's other cars: the game's fleet model in its driver's paint, placed in the world
    /// as the cab is; for a rival the game draws tiered, its close-up, middle and far models, the one
    /// for its distance from the camera shown (race/field-game.js createTieredView). Every model's
    /// wheels turn, so a change of model shows no jump in a wheel.
    private struct RivalCar {
        let chassis: Entity
        let body: Entity
        var wheels: [(entity: Entity, rest: Transform, radius: Float, steer: Bool, spin: Float)]
        /// The car's model at each tier it has its own (0 near, 1 middle, 2 far), and the one shown.
        var models: [Int: Entity]
        var tier: Int
        /// The driver's name over the car, turned to the eye (race/field-game.js nameTag); in the world, not the car, as the game's sprite.
        let tag: Entity?
        /// The body at the wheel, in the sprung body; seated by distance for the field's civilians (`byDistance`), always for the taxi's own driver.
        let driver: Entity?
        let driverByDistance: Bool
        var seated: Bool
        /// A cab's lenses that light (scene.json `lamps`: Moss's taxi, Dax's car), each a part of
        /// its model with the part's dark material and the glow it shows now (TrafficLamps.shown);
        /// none for the field's street cars, whose views light no lamp.
        var lenses: [RivalLens] = []
        let led: Bool
        /// The soft flares round a cab's lamps (scene.json `lamps.flares`, the game's own glow points),
        /// under its sprung body, with each one's record; none for the field's street cars.
        var flares: LampFlareSet?
        let flareLamps: [LampGlow.CabFlare]
    }
    private struct RivalLens {
        let lens: SceneManifest.Race.Rival.Lamps.Lens
        let node: ModelEntity
        let dark: PhysicallyBasedMaterial
        let colour: UIColor
        var shown: Double
    }
    /// The rivals' name tags as loaded, one quad a driver (scene.json race.tags).
    private var tagQuads: Entity?
    /// The cars loaded so far, by the rival's id, and the ids racing now in the order of the core's poses.
    private var rivalCars: [String: RivalCar] = [:]
    /// The ghost of the player's best run on this device (made at the first race that has one to show).
    private var ghostCar: GhostCar?
    private var racing: [String] = []
    /// The NOS bottle for each type of cell, and the race's bottles over its cells with their far cue (RaceBottles).
    private var bottles: [String: Entity] = [:]
    private var raceBottles: RaceBottles?
    private var gate: Entity?
    /// The waypoints: the quads to copy, a bright and a dim copy over each arrow gate's place, and a
    /// board at each of the turns' places (its centre, and -1 when it is mirrored to point left).
    private var arrowQuads: [String: Entity] = [:]
    private var arrowGates: [(next: Entity, later: Entity)] = []
    private var arrowBoards: [(entity: Entity, at: SIMD3<Float>, side: Float)] = []
    private var arrowsShown: (next: Int, on: Bool)?

    private var runner: DriveRunner?
    private var manifest: SceneManifest?
    private var sceneDir: URL?
    private let input = GameInput()
    let head = HeadTracking()
    private var audio: DriveAudio?
    /// What the cab strikes, heard where it is struck (the web game's recorded kerb and crash clips).
    private var contact: ContactAudio?
    /// The taxi's horn, and its button as last read.
    private var horn: HornAudio?
    /// The game's garage and shop (core/progress-session.mjs): its card in front of the driver while it
    /// is open, the turntable's copy of the cab beside the card and its turn, the marker at the Pier 39
    /// entrance, the cab's paint, whether the garage was open after the last frame, and the rate the
    /// shop's horns are drawn at.
    private var garageCard: Entity?
    private var turntable: Entity?
    private var turntableSpin = Double.pi + 0.7
    private var turntableNew = false
    /// The horn's button was down as the garage closed (A pressed its last button): no horn until it is let go.
    private var hornBlocked = false
    private var garageMarker: GarageMarker?
    private var garageShow = 260.0
    private var garageAt = SIMD2<Double>(0, 0)
    private var cabPaint: CabPaint?
    private var garageOpen = false
    private var garageOpened = false
    private var hornRate = 22_050
    /// The walkers' shoes, heard from their feet (the game's footsteps.mjs, in the core).
    private var footsteps: FootstepAudio?
    /// The getaway's chase cues and the passenger's lines.
    private var getawayAudio: GetawayAudio?
    private var hornKey = HornKey()
    /// The street scenery taken from the web game (Resources/Scenery), by chunk: which to draw, and
    /// their meshes made as the cab comes near them and freed once it has gone (ChunkStream).
    private var sceneryStream: ChunkStream?
    /// The city by square (Scene city.fcm): its blocks, and the road layers over them, each drawn to
    /// its own distance and made as the cab comes near.
    private var cityStream: ChunkStream?
    private var roadStream: ChunkStream?
    /// The asphalt's saw-cut patches (Scene road-patches.fcm), by square, made and drawn near the cab only.
    private var patchStream: ChunkStream?
    private var streams: [ChunkStream?] { [sceneryStream, cityStream, roadStream, patchStream] }
    private var cityChunks: [Entity] { cityStream?.chunks ?? [] }
    /// The scenery's nodes made without some props' triangles (knocked out of them): made whole again on a new drive.
    private var madeWithout: Set<Int> = []
    /// The street trees near the eye, drawn as the game's foliage layer draws them (NearTreesView),
    /// and the scenery's trees nodes, whose far cards of those trees are left out in place (TreesNodes).
    private var nearTrees: NearTreesView?
    private var treesNodes: TreesNodes?
    /// Golden Gate Park's trees near the eye, at the levels the game's groves give them (GroveTreesView),
    /// bucketed on the drive's own clock (`groveClock`, seconds since the app began drawing).
    private var groveTrees: GroveTreesView?
    private var groveClock: Double = 0
    /// A new drive makes every model it wants from where the cab stands before its first frame is drawn.
    private var streamsPrimed = false
    /// The most triangles the streams make in one drawn frame (a chunk's whole model at the least).
    private static let streamBudget = 120_000
    /// The side streets' kerbs (Scene side-curbs.fcm), drawn chunk by chunk as the core's stream has them up.
    private var sideCurbs: SideCurbs?
    private var cullClock: Double = 1
    /// Unattended runs (the cloud simulator check) read a line every five seconds: progress and frame times.
    private var logClock: Double = 0
    private var frameTimes: [Double] = []
    private(set) var loaded = false

    init(model: AppModel) {
        self.model = model
        root.name = "space"
        world.name = "game-world"
        root.addChild(skyAnchor)
        root.addChild(world)
        chassis.name = "chassis"
        body.name = "body"
        chassis.addChild(body)
        world.addChild(chassis)
    }

    func load() async {
        model.phase = .loading
        model.status = "Loading the waterfront…"
        do {
            guard let resources = Bundle.main.resourceURL,
                  let coreURL = Bundle.main.url(forResource: "DriveCore", withExtension: "js"),
                  let sliceURL = Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json") else {
                throw DriveCoreError.missing("the app's drive resources")
            }
            let dir = resources.appendingPathComponent("Scene/embarcadero")
            sceneDir = dir
            let manifest = try SceneManifest.load(dir.appendingPathComponent("scene.json"))
            self.manifest = manifest
            model.ghostLine = manifest.race?.ghost?.line
            let slice = try SliceData.load(sliceURL)
            await Task.yield()
            var cityOptions = FCMeshBuilder.Options()
            cityOptions.fileMips = model.paintFarFade
            let builder = FCMeshBuilder(options: cityOptions)
            let cityFile = try FCMeshFile(contentsOf: dir.appendingPathComponent(manifest.city.file))
            // (the squares' meshes are made as the cab comes near them, where the city is drawn by square)
            let blockReach = model.cityDrawM ?? manifest.city.drawM, roadReach = manifest.city.detailM
            let (city, cityParts) = try builder.entity(for: cityFile, name: "city", deferring: Self.underChunk(cityFile) { name in
                guard manifest.city.chunkM != nil, let square = manifest.city.chunk(name) else { return false }
                return square.detail ? roadReach != nil : blockReach != nil
            })
            cityParts.onBuild = { [weak self] entity in self?.lightOne(entity) }
            world.addChild(city)
            if let size = manifest.city.chunkM {
                let squares = city.children.compactMap { e in manifest.city.chunk(e.name).map { (e, $0) } }
                let blocks = squares.filter { !$0.1.detail }, roads = squares.filter { $0.1.detail }
                if let reach = blockReach {
                    cityStream = ChunkStream(chunks: blocks.map { $0.0 }, culling: SceneryCulling(centres: blocks.map { $0.1.centre }, chunkM: size, radius: reach), parts: cityParts)
                }
                if let reach = roadReach {
                    roadStream = ChunkStream(chunks: roads.map { $0.0 }, culling: SceneryCulling(centres: roads.map { $0.1.centre }, chunkM: size, radius: reach), parts: cityParts)
                }
            }
            // The side streets' kerbs, drawn where the game's stream of them is up round the cab
            // (optional: a scene exported before them has none, and the tyres feel the core's alone)
            if let entry = manifest.sideCurbs {
                do {
                    let kerbs = try SideCurbs(file: FCMeshFile(contentsOf: dir.appendingPathComponent(entry.file)), builder: builder)
                    world.addChild(kerbs.root)
                    sideCurbs = kerbs
                } catch {
                    say("no side-street kerbs: \(error)")
                }
            }
            // The asphalt's saw-cut patches the game's road shader darkens in near the eye (optional: a
            // scene exported before them has none); their squares made as the cab comes near them
            if model.roadPatches, let entry = manifest.roadPatches {
                do {
                    let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(entry.file))
                    let (entity, parts) = try builder.entity(for: file, name: "road patches", deferring: Self.underChunk(file) { entry.chunkCentre($0) != nil })
                    parts.onBuild = { [weak self] made in self?.lightOne(made) }
                    world.addChild(entity)
                    let squares = entity.children.compactMap { e in entry.chunkCentre(e.name).map { (e, $0) } }
                    patchStream = ChunkStream(chunks: squares.map(\.0), culling: SceneryCulling(centres: squares.map(\.1), chunkM: entry.chunkM, radius: entry.drawM), parts: parts)
                } catch {
                    say("no road patches: \(error)")
                }
            }
            await Task.yield()
            // Trees, palms, signals, lamps, furniture and facades as the web game draws them (optional:
            // capture-scenery.mjs writes it; without it the drive still runs, plainer)
            let sceneryDir = resources.appendingPathComponent("Scenery/embarcadero")
            // The game's own trees, signal poles and signs: the pack says which it draws (their
            // stand-ins are left out) and which triangles of which chunk each one is.
            var drawnProps: Set<String> = []
            // The street's furnishings (lamp posts, bollards, bins, benches, racks) are the pack's too:
            // its record goes to the game's code whole, which then stops the cab at them or knocks them.
            var furnishings: String?
            var furnished = 0
            if let scenery = try? SceneryManifest.load(sceneryDir.appendingPathComponent("scenery.json")),
               FileManager.default.fileExists(atPath: sceneryDir.appendingPathComponent(scenery.file).path) {
                let file = try FCMeshFile(contentsOf: sceneryDir.appendingPathComponent(scenery.file))
                // (every chunk's meshes are made as the cab comes near it: ChunkStream)
                let (entity, parts) = try builder.entity(for: file, name: "scenery", deferring: Self.underChunk(file) { scenery.chunkCentre($0) != nil })
                parts.onBuild = { [weak self] made in self?.lightOne(made) }
                // The street trees near the eye at the game's near and close-up levels (optional: a pack
                // captured since Dec 18 2026 has them; -nearTrees NO leaves every tree its far cards)
                if model.nearTrees, let record = scenery.nearTrees {
                    let url = sceneryDir.appendingPathComponent(record.file)
                    if FileManager.default.fileExists(atPath: url.path) {
                        do {
                            let view = try NearTreesView(record: record, file: FCMeshFile(contentsOf: url), builder: builder, heroes: model.heroTrees)
                            view.onBuild = { [weak self] made in self?.lightOne(made) }
                            world.addChild(view.root)
                            let trees = TreesNodes(file: file, materials: parts.materials)
                            parts.custom = { [weak trees] index, entity, without in try trees?.make(index, entity: entity, without: without) }
                            nearTrees = view
                            treesNodes = trees
                            say("near trees: \(view.summary); \(trees.nodes.count) nodes hold their far cards\(model.heroTrees ? "" : " (-heroTrees NO: the nearest at the near level too)")")
                            // (and Golden Gate Park's, from the same pack: a pack captured since Dec 23 2026
                            // has them; -groveTrees NO leaves them their far cards)
                            if model.groveTrees, let groves = record.groves {
                                let near = GroveTreesView(record: record, groves: groves, file: view.file, materials: view.materials, heroes: model.heroTrees)
                                near.onBuild = { [weak self] made in self?.lightOne(made) }
                                world.addChild(near.root)
                                groveTrees = near
                                say("near groves: \(near.summary)")
                            }
                        } catch {
                            say("no near trees: \(error)")
                        }
                    } else {
                        say("no near trees: \(record.file) is not in the app")
                    }
                }
                if !model.farTrees, let far = scenery.farTreeChunks {
                    let leave = Set(far)
                    for chunk in Array(entity.children) where leave.contains(chunk.name) { chunk.removeFromParent() }
                }
                world.addChild(entity)
                let chunks = entity.children.compactMap { e in scenery.chunkCentre(e.name).map { (e, $0) } }
                let stream = ChunkStream(chunks: chunks.map(\.0), culling: SceneryCulling(centres: chunks.map(\.1), chunkM: scenery.capture.chunkM, radius: model.sceneryDrawM ?? scenery.drawM), parts: parts)
                // (a node made while props are out of it is made without them; its kept whole mesh goes when it is dropped)
                stream.without = { [weak self] node in
                    guard let self else { return [:] }
                    // (a trees node is made without the trees drawn near too, and its triangles come and go in place)
                    if self.treesNodes?.nodes.contains(node) == true { return self.treesWithout(node) }
                    let gone = self.held.gone(from: node)
                    if gone.isEmpty { self.madeWithout.remove(node) } else { self.madeWithout.insert(node) }
                    return gone
                }
                stream.onDrop = { [weak self] node in
                    self?.holderRest[node] = nil
                    self?.treesNodes?.forget(node)
                }
                sceneryStream = stream
                drawnProps = scenery.drawnProps
                var byName: [String: Entity] = [:]
                for (chunk, _) in chunks {
                    byName[chunk.name] = chunk
                    for child in chunk.children { byName[child.name] = child }
                }
                for (i, node) in file.header.nodes.enumerated() where !node.held.isEmpty {
                    if let holder = byName[node.name] { holders[i] = holder }
                }
                courseKerb = byName.filter { $0.key.hasSuffix(SceneryManifest.courseKerbSuffix) }.map(\.value)
                // (the relief stays out until the first look round the cab, showRelief)
                if let near = scenery.relief?.nearM {
                    var found: [Entity] = []
                    var centres: [SIMD2<Double>] = []
                    for (chunk, centre) in chunks {
                        for child in chunk.children where child.name.hasSuffix(SceneryManifest.reliefSuffix) {
                            child.isEnabled = false
                            found.append(child)
                            centres.append(centre)
                        }
                    }
                    relief = found
                    reliefNear = SceneryCulling(centres: centres, chunkM: scenery.capture.chunkM, radius: near)
                }
                sceneryFile = file
                held = SceneryProps(nodes: file.header.nodes)
                // (the record goes to the game's code whole: its furnishings and its kerb cars)
                furnished = scenery.furnishings?.count ?? 0
                if furnished > 0 || (scenery.kerbCars?.cars.count ?? 0) > 0 {
                    furnishings = try? String(contentsOf: sceneryDir.appendingPathComponent("scenery.json"), encoding: .utf8)
                }
                await Task.yield()
            } else {
                say("no scenery pack in the app: drawing the drive without the street scenery")
            }
            // (with the land round the bay, a landmark the course sees from well past the land's knee is
            // placed for the eye as the land is, so that the hills and the far city behind it stand behind it)
            let landFit = model.farLand ? manifest.farLand.map { FarLandFit(skyRadius: model.skyRadius ?? 9_000, fit: $0.fit) } : nil
            let startEye = manifest.farLand?.stations.first.map { SIMD3<Float>(Float($0[0]), Float($0[1]), Float($0[2])) } ?? .zero
            for landmark in manifest.landmarks {
                if let fit = landFit, let far = landmark.reachM?.far, fit.placesModel(reaching: Float(far)) {
                    do {
                        let view = try FarModelView(file: FCMeshFile(contentsOf: dir.appendingPathComponent(landmark.file)), matrix: matrix(landmark.matrix),
                                                    name: "landmark:\(landmark.id)", fit: fit, farthest: Float(far), builder: builder, eye: startEye)
                        world.addChild(view.root)
                        farModels.append(view)
                        say("\(landmark.id) placed for the eye past the knee: \(view.summary)")
                        await Task.yield()
                        continue
                    } catch {
                        say("\(landmark.id) drawn where it stands: \(error)")
                    }
                }
                let entity = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(landmark.file)), name: landmark.id)
                let place = Entity()
                place.name = "landmark:\(landmark.id)"
                place.transform = Transform(matrix: matrix(landmark.matrix))
                place.addChild(entity)
                world.addChild(place)
                await Task.yield()
            }
            let cabFile = try FCMeshFile(contentsOf: dir.appendingPathComponent(manifest.cab.file))
            let cab = try builder.entity(for: cabFile, name: "cab")
            body.addChild(cab)
            cabModel = cab
            // (the paint the garage gives the taxi, laid over the cab's own as apply-loadout.js lays it)
            cabPaint = CabPaint(file: cabFile, cab: cab)
            cab.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
            if let wheel = cab.findEntity(named: "steering_wheel"), let spec = manifest.cab.steeringWheel {
                steeringWheel = (wheel, wheel.transform, Float(spec.radPerSteer))
            }
            for w in manifest.cab.wheels {
                if let e = cab.findEntity(named: w.node) { wheels.append((e, e.transform, Float(w.radius), w.steer, 0)) }
            }
            if let door = manifest.cab.door, let e = cab.findEntity(named: door.node) { cabDoor = (e, e.transform, door) }
            // the fare's rider in the curbside seat while aboard, posed by the game's own code in the cab's frame
            if let rider = manifest.rider {
                let files = RiderBodies(scene: rider, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                riderBodies = files
                let seated = CabRider(scene: rider, files: files, lookAbout: model.riderLooks, boards: model.boarding && manifest.boarding != nil)
                body.addChild(seated.root)
                cabRider = seated
            }
            // (a stand-in only where the pack does not draw the game's own: beyond the capture's reach, or with no pack)
            let built = try SceneAssembly.props(manifest.props.filter { !drawnProps.contains($0.id) })
            props = built.byID
            world.addChild(built.root)
            // The land round the bay past the city, as the game draws it (optional: a scene exported
            // before it has none; -farLand NO leaves the bay open to the sky)
            if model.farLand, let entry = manifest.farLand {
                do {
                    let start = entry.stations.first.map { SIMD3<Float>(Float($0[0]), Float($0[1]), Float($0[2])) } ?? .zero
                    let land = try FarLandView(file: FCMeshFile(contentsOf: dir.appendingPathComponent(entry.file)), entry: entry,
                                               skyRadius: model.skyRadius ?? 9_000, builder: builder, eye: start)
                    world.addChild(land.root)
                    farLand = land
                    say("far land: \(land.summary)")
                } catch {
                    say("no far land: \(error)")
                }
                await Task.yield()
            }
            // The far city past the course's tiles, as the game's far skyline draws it (optional: a scene
            // exported before it has none; -farCity NO leaves the course's tiles alone on the bay)
            if model.farCity, let entry = manifest.farCity {
                do {
                    let start = entry.stations.first.map { SIMD3<Float>(Float($0[0]), Float($0[1]), Float($0[2])) } ?? .zero
                    let city = try FarLandView(file: FCMeshFile(contentsOf: dir.appendingPathComponent(entry.file)), entry: entry,
                                               skyRadius: model.skyRadius ?? 9_000, builder: builder, eye: start, name: "far-city")
                    world.addChild(city.root)
                    farCity = city
                    drawnSquares = Set(cityChunks.filter(\.isEnabled).map(\.name))
                    say("far city: \(city.summary)")
                } catch {
                    say("no far city: \(error)")
                }
                await Task.yield()
            }
            // The bay as the game's water shader draws it (bay.fcm, BayWaterView: its body by the shore,
            // its own waves, its far mirror capped), out to the land's water line; a scene exported
            // before it, or -bayWater NO, keeps the one-colour disc
            if model.bayWater, let entry = manifest.bay {
                do {
                    let water = try BayWaterView(file: FCMeshFile(contentsOf: dir.appendingPathComponent(entry.file)), entry: entry, builder: builder,
                                                 discRadius: farLand?.fit.waterRadius ?? 7_000)
                    world.addChild(water.root)
                    bayWater = water
                    say("bay: \(water.summary)")
                } catch {
                    say("no bay water: \(error)")
                }
            }
            if bayWater == nil {
                // (with the land, the bay is the game's disc out to the land's water line)
                let bay: ModelEntity
                if let land = farLand {
                    bay = SceneAssembly.water(colour: manifest.atmosphere.water.deep, radius: land.fit.waterRadius, round: true)
                } else {
                    bay = SceneAssembly.water(colour: manifest.atmosphere.water.deep)
                }
                bay.position.y = -0.05
                world.addChild(bay)
                self.bay = bay
            }
            world.addChild(SceneAssembly.sun(manifest: manifest, reach: model.sunShadowM))
            // (the game's own sky in the look's day, capture-sky.mjs: the app carries it by its file's name)
            let skyName = (manifest.atmosphere.sky.image as NSString).lastPathComponent as NSString
            let skyURL = Bundle.main.url(forResource: skyName.deletingPathExtension, withExtension: skyName.pathExtension)
            let skyImage = skyURL.flatMap { SceneAssembly.cgImage($0) }
            // (the world lit by the game's own light beside the sun, sky-light.mjs: its hemisphere
            // light and its street reflection map; the bay reflects the drawn sky, as the game's water
            // reflects its own)
            var lightImage: CGImage? = nil
            var lightScale: Double = 1
            if let light = manifest.atmosphere.light {
                lightScale = light.scale
                let lightName = (light.image as NSString).lastPathComponent as NSString
                if let lightURL = Bundle.main.url(forResource: lightName.deletingPathExtension, withExtension: lightName.pathExtension) {
                    lightImage = SceneAssembly.cgImage(lightURL)
                }
            }
            if let skyImage {
                skyAnchor.addChild(try SceneAssembly.skyDome(image: skyImage, radius: model.skyRadius ?? 9_000))
                // (the light picture holds the game's light times its scale, so the bay's sky, at the
                // sky's own level in the game, is that much lower: log2 of the scale off the exponent;
                // the game's water reflects its sky in its scene's light with the far mirror capped:
                // the bay's own sky picture, which holds that light times its own scale)
                var bayOffset: Float = Float(log2(lightScale))
                var baySky: CGImage = skyImage
                if bayWater != nil, let entry = manifest.bay {
                    let name = (entry.sky.image as NSString).lastPathComponent as NSString
                    if let url = Bundle.main.url(forResource: name.deletingPathExtension, withExtension: name.pathExtension), let image = SceneAssembly.cgImage(url) {
                        baySky = image
                        bayOffset -= Float(log2(entry.sky.scale))
                    } else {
                        say("no bay sky picture in the app (\(entry.sky.image)): the bay reflects the drawn sky")
                    }
                }
                await applyImageBasedLight(lightImage ?? skyImage, bayImage: lightImage == nil ? nil : baySky, bayExponentOffset: bayOffset)
            }
            // (the first simulator screenshots, 16 Dec, show a black sky: say which part is missing)
            let skyNote = skyURL == nil ? "no image in the app" : skyImage.map { "a dome of \($0.width) x \($0.height) pixels, \(Int(model.skyRadius ?? 9_000)) m round" } ?? "its image does not read"
            say("sky: \(skyNote), its light \(skyLight == nil ? "not made" : lightImage == nil ? "made from the sky picture" : "made from the game's light picture, the bay reflecting the sky")")
            let headAnchor = AnchorEntity(.head)
            let ring = try SceneAssembly.vignette()
            let fade = SceneAssembly.fade()
            headAnchor.addChild(ring)
            headAnchor.addChild(fade)
            root.addChild(headAnchor)
            vignetteEntity = ring
            fadeEntity = fade
            // The game's code runs on a thread of its own, which makes its JavaScript context there
            // (-simThread NO: inside the frame that draws it, as a check against that thread).
            let eye = manifest.eye, plan = model.nextPlan(), kept = model.raceKept, autodrive = model.autodrive
            let ghost = GhostShelf.choice(on: model.ghostOn, kept: kept)
            let street = furnishings
            // (the game's moving traffic runs unless the scene has no cars for it, or -traffic NO asks for a quiet street)
            let withTraffic = model.traffic && manifest.traffic != nil
            // The people on the pavements: the game's promenade crowd as it stood when the game
            // loaded (embarcadero.people.json: export-people.mjs), which the game's own code then
            // walks. They are handed to the drive only when the scene has their figures, so that
            // the cab never gives way to someone who is not drawn (-people NO: empty pavements).
            var crowd: String?
            var figureFile: FigureFile?
            if model.people, let scene = manifest.people {
                if let url = Bundle.main.url(forResource: "embarcadero.people", withExtension: "json"),
                   let text = try? String(contentsOf: url, encoding: .utf8) {
                    do {
                        figureFile = try FigureFile(contentsOf: dir.appendingPathComponent(scene.file))
                        crowd = text
                    } catch {
                        say("could not read the people's figures \(scene.file): \(error); the pavements stay empty")
                    }
                } else {
                    say("the app has no record of the people (embarcadero.people.json); the pavements stay empty")
                }
            }
            // (the body shapes the figure file has at every level of detail)
            let levels = figureFile?.header.lods.map { Set($0.shapes.map(\.id)) } ?? []
            let drawable = levels.dropFirst().reduce(levels.first ?? []) { $0.intersection($1) }
            // (beside a race only when asked, -racePeople YES: AppModel.racePeople says why)
            let walkers = crowd, racePeople = model.racePeople
            // The opening race's fans: the game's cast along the course's kerbs (embarcadero.fans.json:
            // export-fans.mjs), whom the game's own code picks and poses. Handed over only when the
            // scene has their shapes (-fans NO: empty kerbs; AppModel.fansFull says which view).
            var fansText: String?
            if model.fans, manifest.race?.fans != nil {
                if let url = Bundle.main.url(forResource: "embarcadero.fans", withExtension: "json"),
                   let data = try? Data(contentsOf: url), let record = FansRecord.decode(data) {
                    fansText = String(decoding: data, as: UTF8.self)
                    fansRecord = record
                } else {
                    say("the app has no record of the race's fans (embarcadero.fans.json) that it can read; the kerbs stay empty")
                }
            }
            let cheers = fansText, fansLight = !model.fansFull
            // The people nearest the cab as the game draws those nearest its camera: its skinned
            // crowd bodies (the scene's nearBodies), each body's mesh made before the drive. The
            // drive core is told of them only when every body could be made, so that nobody it
            // takes from the figures goes undrawn (-nearPeople NO: everyone is a figure).
            var nearRecord: String?
            var nearScene: SceneManifest.NearBodies?
            if model.nearPeople, crowd != nil, let scene = manifest.nearBodies {
                let near = NearPeople(scene: scene, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                var i = 0
                while near.preload(i) { i += 1; await Task.yield() }
                if near.made == scene.bodies.count, let text = try? String(contentsOf: dir.appendingPathComponent(scene.core), encoding: .utf8) {
                    world.addChild(near.root)
                    nearPeople = near
                    nearRecord = text
                    nearScene = scene
                } else {
                    say("the near bodies could not all be made (\(near.made) of \(scene.bodies.count)); everyone is drawn as a figure")
                }
            }
            // The fare's rider getting into and out of the cab as the game draws it (the scene's
            // boarding record: the game's own waterfront/boarding in the core, on the body it seats);
            // -boarding NO leaves the rider unseen between the kerb and the seat, as before it.
            var boardingRecord: String?
            if model.boarding, crowd != nil, cabRider != nil, let scene = manifest.boarding {
                boardingRecord = try? String(contentsOf: dir.appendingPathComponent(scene.file), encoding: .utf8)
                if boardingRecord == nil { say("could not read the boarding \(scene.file); the fare's rider shows only seated") }
            }
            // The Marina trail's riders: the drive core rides them from the scene's record once the
            // bikes and their riders' bodies could all be made (-trailRiders NO: an empty trail).
            var trailRecord: String?
            if model.trailRiders, let scene = manifest.trailLife {
                do {
                    let made = try TrailBikesView(scene: scene, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    trailRecord = try String(contentsOf: dir.appendingPathComponent(scene.core), encoding: .utf8)
                    world.addChild(made.root)
                    trailBikes = made
                    say("the Marina trail's \(scene.riders) riders on the game's bikes (a pool of \(scene.pool))")
                } catch {
                    say("could not make the trail's bikes \(scene.bikes): \(error); the trail is left empty")
                }
            }
            // The dashboard's street map: the game's street-map.js paints its sheets in the drive core
            // from the record tools/export-map.mjs takes of the game's streets, shore, parks and
            // buildings round the drive (-streetMap NO: no map on the dashboard).
            var mapRecord: String?
            model.streetMap.clear()
            if model.streetMapOn {
                if let url = Bundle.main.url(forResource: "embarcadero.map", withExtension: "json") {
                    mapRecord = try? String(contentsOf: url, encoding: .utf8)
                }
                if mapRecord == nil { say("could not read the street map's record embarcadero.map.json; the dashboard shows no map") }
            }
            let nearText = nearRecord, nearBodies = nearScene, nearDir = dir, boardingText = boardingRecord, trailText = trailRecord, mapText = mapRecord
            let runner = try DriveRunner(threaded: model.simThread) {
                // (with what the device remembers from the start: the career and the flow read their records as they are made; and a new
                // seed for the big tipper's dice each launch, as the page's Math.random differs each visit)
                let core = try DriveCore(bundleURL: coreURL, sliceURL: sliceURL, traffic: withTraffic, kept: kept, dice: UInt32.random(in: .min ... .max))
                // (before the drive is set up: furnishing the street starts the drive again)
                if let street { core.furnish(scenery: street) }
                // (and so does handing the people over; everyone must have a figure in the scene's file, or nobody walks)
                if let walkers {
                    let took = (try? core.populate(people: walkers, inRace: racePeople)) ?? 0
                    let shapes = core.figures()?.shapes ?? []
                    if took > 0, shapes.isEmpty || !drawable.isSuperset(of: shapes) { _ = try? core.populate(people: "") }
                }
                // (the fans touch nothing: handing them over changes no drive)
                if let cheers { _ = core.cheer(fans: cheers, light: fansLight) }
                let loop = DriveLoop(core: core, slice: slice, eye: eye, plan: plan, kept: kept, ghost: ghost)
                // (the near bodies: the game's own choice of clips in the core, posed on this thread)
                if let nearText, let nearBodies, core.people > 0 {
                    do {
                        let poser = try NearPoser.load(nearBodies, dir: nearDir)
                        if core.nearPeople(record: nearText) > 0 { loop.nearPoser = poser }
                    } catch {
                        say("could not read the near bodies' clips \(nearBodies.file): \(error); everyone is drawn as a figure")
                    }
                }
                // (the fare's rider getting in and out: posed by the core on a shift's ticks, drawn by CabRider)
                if let boardingText, core.people > 0 { core.boarding(record: boardingText) }
                // (the trail's riders: ridden by the core from here on, drawn by TrailBikesView)
                if let trailText { core.trailLife(record: trailText) }
                // (the street map: names measured in the system's type, a sheet painted 2 ms a call
                // on the runner's clock as the game paints one 2 ms a frame)
                if let mapText {
                    let measurer = StreetMapMeasurer()
                    core.useFonts(measure: { font, text in measurer.width(font: font, text: text) },
                                  now: { ProcessInfo.processInfo.systemUptime * 1000 })
                    if core.streetMap(record: mapText) == 0 { say("the street map's record gave no streets; the dashboard shows no map") }
                }
                // (Bay FM's host: the lines the scene has, as long as the game's audio decodes them)
                core.bayFmClips(manifest.audio.guideSeconds ?? [:])
                loop.autodrive = autodrive
                return loop
            }
            self.runner = runner
            setUpRace()
            await Task.yield()
            // The scenery's and the city's meshes round the cab where the drive starts.
            if let start = runner.sync({ $0.core.frame }) { primeStreams(x: start[.x], z: start[.z]) }
            await Task.yield()
            // The kerb-parked cars: the drive lists them, the scene has each family's model. The
            // drive's first tick says which are in view.
            if var scene = manifest.parked, let listed = runner.sync({ $0.core.parked() }), let info = listed {
                if info.cars.count == scene.cars {
                    // (-nearCars NO: the middle model within 25 m too)
                    if !model.nearCars { for family in Array(scene.models.keys) { scene.models[family]?.near = nil } }
                    let cars = ParkedCars(info: info, scene: scene, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(cars.root)
                    parked = cars
                } else {
                    say("the scene draws \(scene.cars) parked cars and the drive parks \(info.cars.count): export the scene again")
                }
                await Task.yield()
            }
            // The neighbourhood's kerb cars: the pack draws them, the drive (given the pack's record)
            // lists them as it has them. The drive's first tick says whether the race's course is clear.
            if let listed = runner.sync({ $0.core.kerbCars() }), let info = listed {
                kerb = KerbView(info)
                kerbIDs = info.cars.map(\.id)
                kerbClear = KerbClearView(count: info.cars.count)
                // The nearest of them are drawn whole, from the models the scene names for the
                // kit's bodies (the parked fleet's own files, shared where it has them loaded).
                if model.kerbWhole, let scene = manifest.kerb {
                    let cars = KerbWholeCars(info: info, scene: scene, dir: dir, shared: parked) { [weak self] entity in self?.lightFromSky(entity) }
                    if let cars, cars.files > 0 {
                        world.addChild(cars.root)
                        kerbWhole = cars
                        kerbWholeView = KerbWholeView(count: info.cars.count)
                        kerbPlace = Dictionary(info.cars.enumerated().map { ($0.element.id, $0.offset) }, uniquingKeysWith: { first, _ in first })
                    }
                    await Task.yield()
                }
            }
            // The street's moving traffic: the drive lists its cars, the scene has each family's
            // models. Every frame says which are in sight and where.
            // (-lampGlow NO: no flare round the lamps, the lenses alone glowing)
            if model.lampGlow, let glow = manifest.traffic?.glow {
                do {
                    lampFlares = try LampFlareLooks(glow: glow, dir: dir)
                } catch {
                    say("the lamps' flares could not be made (\(glow.picture.file)): \(error)")
                }
            }
            if var scene = manifest.traffic, let listed = runner.sync({ $0.core.traffic() }), let info = listed {
                if info.cars.count == scene.cars {
                    // (-nearCars NO: the middle model within 25 m too)
                    if !model.nearCars { for family in Array(scene.models.keys) { scene.models[family]?.near = nil } }
                    let cars = TrafficCars(info: info, scene: scene, dir: dir, flares: lampFlares) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(cars.root)
                    traffic = cars
                } else {
                    say("the scene has \(scene.cars) traffic cars and the drive runs \(info.cars.count): export the scene again")
                }
                await Task.yield()
            }
            // The people on the pavements: the drive lists everyone's look, the scene has the
            // figure's frames. Every frame says who is in sight, where, and what each plays.
            if let scene = manifest.people, let file = figureFile {
                if let listed = runner.sync({ $0.core.figures() }), let info = listed {
                    let figures = PeopleFigures(info: info, file: file, scene: scene, blend: model.blendFigures) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(figures.root)
                    people = figures
                    let beside = racePeople ? "beside a race too" : "the pavements are empty beside a race (-racePeople YES walks them there too)"
                    say("\(info.count) people on the pavements in \(info.shapes.count) body shapes and \(info.palette.count) sets of colours; \(beside)")
                    // (and the promenade's animals: the dogs its dog walkers lead and the plaza's pigeons)
                    if model.animals, let shapes = manifest.animals {
                        do {
                            let made = try AnimalFigures(scene: shapes, dir: dir, builder: builder, blend: model.blendFigures) { [weak self] entity in self?.lightFromSky(entity) }
                            world.addChild(made.root)
                            animals = made
                            say("the promenade's dogs and pigeons drawn in the game's shapes (\(shapes.dog.triangles) and \(shapes.pigeon.triangles) triangles)")
                        } catch {
                            say("could not load the animals \(shapes.file): \(error)")
                        }
                    }
                } else {
                    say("the drive did not take the people's record, or the scene's figure file lacks one of their body shapes: export the people and the scene again; the pavements stay empty")
                }
                await Task.yield()
            }
            // The Bay's boats: the game's own shapes; the drive says where each floats.
            if model.boats, let scene = manifest.boats {
                do {
                    let made = try BayBoats(scene: scene, dir: dir, builder: builder) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    boats = made
                    say("the bay's boats drawn in the game's shapes (\(scene.meshes.values.reduce(0) { $0 + $1.triangles }) triangles in \(scene.meshes.count) shapes)")
                } catch {
                    say("could not load the boats \(scene.file): \(error)")
                }
            }
            // The air taxis: the game's own shapes; the drive says where each flies and which it shows.
            if model.airTaxis, let scene = manifest.airTaxis {
                do {
                    let made = try AirTaxiFleet(scene: scene, dir: dir, builder: builder) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    airTaxis = made
                    say("the air taxis drawn in the game's shapes (\(scene.meshes.count) shapes, \(scene.propCentres.count) propeller discs each)")
                } catch {
                    say("could not load the air taxis \(scene.file): \(error)")
                }
            }
            // The groups in the parks: the game's own figure shapes; the drive says who is where, doing what.
            if model.parkLife, let scene = manifest.parkLife {
                do {
                    let made = try ParkLifeView(scene: scene, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    parkLife = made
                    say("the parks' groups drawn in the game's figure shapes (\(scene.shapes.count) shapes, \(scene.nodes.values.reduce(0) { $0 + $1.triangles }) triangles in all)")
                } catch {
                    say("could not load the park figures \(scene.file): \(error)")
                }
                if model.parkProps, let pieces = scene.props {
                    do {
                        let made = try ParkPropsView(file: scene.file, pieces: pieces, dir: dir, label: "park props") { [weak self] entity in self?.lightFromSky(entity) }
                        world.addChild(made.root)
                        parkProps = made
                        say("the groups' props drawn in the game's shapes (\(pieces.kinds.count) kinds)")
                    } catch {
                        say("could not load the park props \(scene.file): \(error)")
                    }
                }
            }
            // Marina Green's kites: the game's own kite shapes and stakes; the drive says where each flies.
            if model.kites, let scene = manifest.kites {
                do {
                    let made = try ParkPropsView(file: scene.file, pieces: scene.pieces, dir: dir, label: "kites") { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    kites = made
                    kiteLine = scene.pieces.kinds.firstIndex(of: "line")
                    say("Marina Green's kites drawn in the game's shapes (\(scene.pieces.kinds.count) kinds of piece)")
                } catch {
                    say("could not load the kites \(scene.file): \(error)")
                }
            }
            // The trail's two kite fliers' kites: the game's own kite shapes; the drive says where each swings.
            if model.trailKites, trailBikes != nil, let scene = manifest.trailLife?.kites {
                do {
                    let made = try ParkPropsView(file: scene.file, pieces: scene.pieces, dir: dir, label: "trail kites") { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    trailKites = made
                    trailKiteLine = scene.pieces.kinds.firstIndex(of: "line")
                    say("the Marina trail's kite fliers' kites drawn in the game's shapes")
                } catch {
                    say("could not load the trail's kites \(scene.file): \(error)")
                }
            }
            // The grass blades near the cab: the game's own tufts near the streets, kept as its blade field keeps them.
            if model.grassBlades, let scene = manifest.grass {
                do {
                    let made = try GrassBladesView(scene: scene, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    grassBlades = made
                    say("grass blades: \(made.summary)")
                } catch {
                    say("could not load the grass tufts \(scene.tufts.file): \(error)")
                }
            }
            // The coastal lawns' thatch darker near the cab, among the blades, as the game's coastal shader darkens it:
            // a layer over the lawn, drawn after the city's squares that carry the lawns (one sort group).
            if model.thatchShade, let scene = manifest.thatch {
                do {
                    let made = try ThatchShadeView(scene: scene, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    let lawns = cityFile.header.nodes.filter { node in
                        node.parts.contains { $0.material >= 0 && $0.material < cityFile.header.materials.count && cityFile.header.materials[$0.material].name.hasPrefix("coastal-") }
                    }.map(\.name)
                    let squares = city.children.filter { lawns.contains($0.name) }
                    made.drawAfter(lawns: Array(squares))
                    world.addChild(made.root)
                    thatchShade = made
                    say("thatch among the blades: \(made.summary); drawn after \(squares.count) of the city's squares")
                } catch {
                    say("could not load the thatch layer \(scene.file): \(error)")
                }
            }
            // The public art beside the course: the game's own shapes in their places; the drive says which model of each shows.
            if model.publicArt, let scene = manifest.publicArt {
                do {
                    let made = try PublicArtPieces(scene: scene, dir: dir, builder: builder) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    publicArt = made
                    say("the public art drawn in the game's shapes (\(scene.items.count) pieces, \(scene.meshes.values.reduce(0) { $0 + $1.triangles }) triangles in \(scene.meshes.count) shapes)")
                } catch {
                    say("could not load the public art \(scene.file): \(error)")
                }
            }
            // The work zone's cones: the game's cone model; the drive's events say where each one is.
            if let scene = manifest.cones {
                do {
                    let tree = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "cone")
                    tree.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
                    coneModel = tree
                } catch {
                    say("could not load the cone model \(scene.file): \(error)")
                }
            }
            // The trash a struck litter bin spills: the game's own shapes; the drive's "spill" events say where each piece lies.
            if let scene = manifest.spill {
                do {
                    let made = try SpillView(scene: scene, dir: dir, builder: builder) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(made.root)
                    spill = made
                } catch {
                    say("could not load the bin's spill \(scene.file): \(error)")
                }
            }
            // The getaway's boxes and clouds (street-events/actors): the hunters' light bars, their strips, the bills, the sparks, the smoke.
            let things = GetawayThingsView { [weak self] entity in self?.lightFromSky(entity) }
            world.addChild(things.root)
            getawayThings = things
            // The Marina run club's truck, boards, towel and bottles: the game's own shapes; the drive's knocks say where they lie.
            if let scene = manifest.runClub {
                do {
                    let club = try RunClubView(scene: scene, dir: dir, builder: builder) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(club.root)
                    runClub = club
                } catch {
                    say("could not load the run club's things \(scene.file): \(error)")
                }
            }
            // The splash where the cab goes into the bay: the game's own shapes; the drive says where and when.
            if let scene = manifest.waterSplash {
                do {
                    let splash = try WaterSplashView(scene: scene, dir: dir, builder: builder)
                    world.addChild(splash.root)
                    waterSplash = splash
                } catch {
                    say("could not load the splash \(scene.file): \(error)")
                }
            }
            // The tyres' marks on the road: the game's own view of them runs in the drive, which says what changed.
            if model.tyreMarks, let listed = runner.sync({ $0.core.tyreMarksInfo() }), let info = listed {
                do {
                    let marks = try TyreMarksView(info: info)
                    world.addChild(marks.root)
                    tyreMarks = marks
                } catch {
                    say("could not make the tyre marks: \(error)")
                }
            }
            // The turf, grass and earth the tyres lift from soft ground: the game's own soil view runs in the drive, which reads it after each tick that moves it.
            if model.tyreSoil, let listed = runner.sync({ $0.core.tyreSoilInfo() }), let info = listed {
                do {
                    let soil = try TyreSoilView(info: info) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(soil.root)
                    tyreSoil = soil
                } catch {
                    say("could not make the tyre soil: \(error)")
                }
            }
            // A taxi shift's stop and chevrons: the game's own marker shapes; the drive's marks say where.
            if let scene = manifest.fare {
                do {
                    let marks = try FareMarks(scene: scene, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(marks.root)
                    fareMarks = marks
                } catch {
                    say("could not load the fare marks \(scene.file): \(error)")
                }
            }
            // The bump meter's faces and sign, as the game draws them (bumps/faces.mjs).
            if let drawings = runner.sync({ $0.core.bumpDrawings() }) { model.bumpDrawings = drawings }
            // The playground's markers: the game's own beams, rings and badges; the drive says where each stands and how it shows.
            if let scene = manifest.playground, let listed = runner.sync({ $0.core.playgroundInfo() }), let info = listed {
                do {
                    let markers = try PlaygroundMarkers(scene: scene, info: info, dir: dir)
                    world.addChild(markers.root)
                    playgroundMarkers = markers
                    model.playgroundColours = Dictionary(info.markers.map { ($0.kind, $0.colour) }, uniquingKeysWith: { a, _ in a })
                    say("\(markers.count) things to do from the game's playground (\(info.markers.map(\.name).joined(separator: ", ")))")
                } catch {
                    say("could not load the playground's markers \(scene.file): \(error)")
                }
                // The cover of "Start now" from the list after a race (hop.js): the start's poster, hop.js's colours
                if let look = manifest.hop {
                    model.hopLook = look
                    model.hopPoster = UIImage(contentsOfFile: dir.appendingPathComponent(look.poster).path)
                    hopCover = HopCoverView(body: body, eye: SIMD3<Float>(manifest.eye), look: look, card: hopCard)
                    let poster = model.hopPoster.map { String(Int($0.size.width)) + " x " + String(Int($0.size.height)) } ?? "does not read"
                    say("the cover of a change of place: the game's poster \(poster), \(look.fade) s fade")
                }
            }
            // The garage's marker at the Pier 39 entrance, as progress/index.js draws it; the drive says where.
            if let listed = runner.sync({ $0.core.garageInfo() }), let info = listed {
                do {
                    let marker = try GarageMarker(info: info)
                    world.addChild(marker.root)
                    garageMarker = marker
                    garageShow = info.marker.show
                    garageAt = SIMD2(info.marker.x, info.marker.z)
                    hornRate = info.hornRate
                    say("the garage's marker at \(info.words.place), \(Int(info.marker.r)) m ring")
                } catch {
                    say("could not make the garage's marker: \(error)")
                }
            }
            // The F line's streetcars: the game's PCC car; the drive runs the line and says where each car is.
            if let scene = manifest.streetcars, let listed = runner.sync({ $0.core.streetcars() }), let info = listed {
                do {
                    let cars = try Streetcars(scene: scene, info: info, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    // (and its riders inside, in the bodies the game seats: the cab's rider's files)
                    if let files = riderBodies, let nodes = manifest.rider?.streetcar?.nodes, info.riders != nil {
                        cars.seatRiders(from: files, nodes: nodes)
                    }
                    world.addChild(cars.root)
                    streetcars = cars
                    say("\(info.cars.count) streetcars on the F line (\(info.legs.map(\.destination).joined(separator: " and ")))")
                } catch {
                    say("could not load the streetcar \(scene.file): \(error)")
                }
                await Task.yield()
            }
            // The Fisherman's Wharf loop's streetcars (since Dec 30): the same PCC car, its own glass and sign; the drive runs the loop.
            if let scene = manifest.streetcars, let wharf = scene.wharf, let listed = runner.sync({ $0.core.wharfStreetcars() }), let info = listed {
                do {
                    let cars = try WharfStreetcars(scene: scene, wharf: wharf, info: info, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(cars.root)
                    wharfStreetcars = cars
                    say("\(info.cars.count) streetcars on the Fisherman's Wharf loop (\(info.stops.map(\.name).joined(separator: ", ")))")
                } catch {
                    say("could not load the Wharf loop's streetcar \(scene.file): \(error)")
                }
                await Task.yield()
            }
            // The Powell–Hyde cable cars: the game's track, turntables, cars and people; the drive runs the line.
            if model.cableCars, let scene = manifest.cableCars, let listed = runner.sync({ $0.core.cableCars() }), let info = listed {
                do {
                    let line = try CableCarsView(scene: scene, info: info, dir: dir) { [weak self] entity in self?.lightFromSky(entity) }
                    world.addChild(line.root)
                    cableCars = line
                    let triangles = scene.triangles["track"] ?? 0
                    if let sounds = manifest.audio.cable {
                        cableAudio = CableCarAudio(spec: sounds, info: info, world: world, dir: dir, gainDb: model.contactGainDb)
                    }
                    say("\(info.cars.count) cable cars on the Powell–Hyde line between \(info.tables.map(\.name).joined(separator: " and ")) (track \(triangles) triangles, \(cableAudio?.loaded ?? 0) sounds)")
                } catch {
                    say("could not load the cable cars \(scene.file): \(error)")
                }
                await Task.yield()
            }
            // Bay FM's songs at their trims, starting on a random one and never the one the last visit
            // started on (radio.js firstSong; the device keeps that title under the game's own key)
            var tracks: [DriveAudio.Song] = []
            for track in manifest.audio.radio {
                tracks.append(DriveAudio.Song(url: dir.appendingPathComponent(track.file), level: track.level ?? 1))
            }
            let titles: [String] = manifest.audio.radio.map(\.title)
            let lastFirst: String? = UserDefaults.standard.string(forKey: AppModel.Keys.firstSong)
            let pick = Double.random(in: 0..<1)
            let first: Int = runner.sync { loop in loop.core.firstSong(titles: titles, last: lastFirst, random: pick) } ?? 0
            if titles.indices.contains(first) { UserDefaults.standard.set(titles[first], forKey: AppModel.Keys.firstSong) }
            // the car's own loops from the sound bank, as the game's car-sound.mjs plays them
            let bank: [String: String] = manifest.audio.bank ?? [:]
            let carLoops: [URL?] = CarVoice.clips.map { (id: String) -> URL? in bank[id].map { dir.appendingPathComponent($0) } }
            // the NOS's own sounds, rendered by the game's nos-sound.mjs (bang, surge, click, purge, the jet)
            let nosFiles: [String: String] = manifest.audio.nos ?? [:]
            let nosSounds: [URL?] = NosVoice.sounds.map { (id: String) -> URL? in nosFiles[id].map { dir.appendingPathComponent($0) } }
            // the end of a race's cheer, rendered by the game's own cue player (finish/look.mjs)
            var finishCues: [String: URL] = [:]
            for (id, file) in manifest.audio.finish ?? [:] where id != "source" { finishCues[id] = dir.appendingPathComponent(file) }
            // the loops' cues (the flow chain's ticks, lifts, losses and banks), rendered by the game's own cue player
            var loopCues: [String: URL] = [:]
            for (clip, file) in manifest.audio.loop ?? [:] where clip != "source" { loopCues[clip] = dir.appendingPathComponent(file) }
            let sound = DriveAudio(chord: runner.sync { $0.core.humChord } ?? [], tracks: tracks, first: first, carLoops: carLoops, nosSounds: nosSounds, finishCues: finishCues, loopCues: loopCues)
            // the race's start chimes: the count's three notes and Go, rendered by the game's own code
            let rate = sound.sampleRate
            let chimes = runner.sync { loop in (0...3).map { loop.core.chime(count: $0, rate: rate) } } ?? []
            for (n, samples) in chimes.enumerated() { sound.setChime(n, samples: samples) }
            sound.start()
            sound.setMusic(model.bayFmOn)
            audio = sound
            if let files = manifest.audio.contact {
                contact = ContactAudio(world: world, chassis: chassis, dir: dir, files: files, grind: manifest.audio.grind, gainDb: model.contactGainDb)
            }
            // the horn, heard from the cab's nose
            if let spec = manifest.audio.horn {
                horn = HornAudio(spec: spec, cab: cab, dir: dir, gainDb: model.contactGainDb)
            }
            // the people's footsteps, heard from their feet
            if let spec = manifest.audio.footsteps {
                footsteps = FootstepAudio(spec: spec, world: world, dir: dir, gainDb: model.contactGainDb)
            }
            // the getaway's chase (the hunters' horns, tyres and bumps) and the stranger's lines from the seat beside the driver
            if manifest.audio.chase != nil || manifest.audio.voices != nil {
                getawayAudio = GetawayAudio(audio: manifest.audio, chassis: chassis, dir: dir, gainDb: model.contactGainDb)
            }
            // the rear door's unlatch and shut, heard from the door
            if let d = cabDoor, let sounds = d.door.sounds, let at = d.door.soundAt, at.count == 3 {
                contact?.fitDoor(d.entity, at: SIMD3(Float(at[0]), Float(at[1]), Float(at[2])), dir: dir, files: sounds)
            }
            if runner.plan.isRace { model.assist.moving = true }
            loaded = true
            model.phase = .driving
            model.status = ""
            loadingCard?.isEnabled = false
            say("loaded \(builder.stats.meshes) meshes, \(builder.stats.triangles) triangles, \(builder.stats.textures) textures, \(manifest.props.count) props (\(drawnProps.count) drawn as the game's own, \(built.byID.count) stand-ins), \(furnished) street furnishings, \(held.count) things able to fall or slide, \(parked?.count ?? 0) parked cars from \(parked?.files ?? 0) models, \(kerb?.count ?? 0) kerb cars in the scenery (\(courseKerb.count) meshes of them on the race's course; the nearest \(kerbWhole?.most ?? 0) whole from \(kerbWhole?.files ?? 0) models), \(traffic?.count ?? 0) traffic cars from \(traffic?.files ?? 0) models, \(sideCurbs?.count ?? 0) chunks of side-street kerbs, \(contact?.loaded ?? 0) contact sounds, \(footsteps?.loaded ?? 0) footstep sounds; the game's code runs \(runner.threaded ? "on its own thread" : "inside the frame")")
        } catch {
            model.status = "Could not load the drive: \(error)"
            say("load failed: \(error)")
        }
    }

    private func applyImageBasedLight(_ image: CGImage, bayImage: CGImage? = nil, bayExponentOffset: Float = 0) async {
        guard let environment = try? await EnvironmentResource(equirectangular: image) else { return }
        let light = Entity()
        light.name = "sky-light"
        light.components.set(ImageBasedLightComponent(source: .single(environment), intensityExponent: 0.4))
        skyAnchor.addChild(light)
        skyLight = light
        for receiver in [world, body] { lightFromSky(receiver) }
        // (the bay alone reflects the drawn sky, at the sky's own level against the world's light)
        var receivers: [Entity] = []
        if let bayWater {
            for part in bayWater.models { receivers.append(part) }
        } else if let bay {
            receivers.append(bay)
        }
        guard let bayImage, !receivers.isEmpty, let bayEnvironment = try? await EnvironmentResource(equirectangular: bayImage) else { return }
        let bayLight = Entity()
        bayLight.name = "bay-light"
        let bayExponent: Float = 0.4 + bayExponentOffset
        bayLight.components.set(ImageBasedLightComponent(source: .single(bayEnvironment), intensityExponent: bayExponent))
        skyAnchor.addChild(bayLight)
        for receiver in receivers { receiver.components.set(ImageBasedLightReceiverComponent(imageBasedLight: bayLight)) }
    }

    /// Light an entity and its models from the sky (things added after the scene loaded: the race's cars and bottles).
    private func lightFromSky(_ entity: Entity) {
        guard let light = skyLight else { return }
        entity.components.set(ImageBasedLightReceiverComponent(imageBasedLight: light))
        entity.forEachModel { $0.components.set(ImageBasedLightReceiverComponent(imageBasedLight: light)) }
        // (and the streams' models, which are entities given a model rather than model entities)
        entity.forEachModelled { $0.components.set(ImageBasedLightReceiverComponent(imageBasedLight: light)) }
    }

    // MARK: the race's cars, bottles and gate

    /// A rival's car, loaded when first needed (scene.json race.rivals: export-scene.mjs).
    private func rivalCar(_ id: String) -> RivalCar? {
        if let car = rivalCars[id] { return car }
        guard let dir = sceneDir, let entry = manifest?.race?.rivals.first(where: { $0.id == id }),
              let file = try? FCMeshFile(contentsOf: dir.appendingPathComponent(entry.file)),
              let model = try? FCMeshBuilder().entity(for: file, name: "rival:\(id)") else {
            say("no car for the rival \(id)")
            return nil
        }
        let chassis = Entity(), body = Entity()
        chassis.name = "rival-chassis:\(id)"
        chassis.addChild(body)
        chassis.isEnabled = false
        var models: [Int: Entity] = [1: model]
        // (the close-up and far models of a rival the game draws tiered; a file that does not load leaves the middle one in its place)
        for (tier, other) in [(0, entry.near), (2, entry.far)] {
            guard let other else { continue }
            if let f = try? FCMeshFile(contentsOf: dir.appendingPathComponent(other.file)),
               let m = try? FCMeshBuilder().entity(for: f, name: "rival:\(id):\(tier)") {
                models[tier] = m
            } else {
                say("could not load the rival \(id)'s \(other.file)")
            }
        }
        // (the body at the wheel, the game's seated shape in the sprung body's frame; it casts no shadow of its own: it sits in the car's)
        var driver: Entity?
        if let seat = entry.driver {
            if let f = try? FCMeshFile(contentsOf: dir.appendingPathComponent(seat.file)),
               let e = try? FCMeshBuilder().entity(for: f, name: "rival-driver:\(id)") {
                e.isEnabled = !seat.byDistance
                body.addChild(e)
                driver = e
            } else {
                say("could not load the rival \(id)'s driver \(seat.file)")
            }
        }
        var wheels: [(entity: Entity, rest: Transform, radius: Float, steer: Bool, spin: Float)] = []
        for (tier, m) in models.sorted(by: { $0.key < $1.key }) {
            body.addChild(m)
            m.isEnabled = tier == 1
            m.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
            for w in entry.drawn(at: tier).wheels {
                if let e = m.findEntity(named: w.node) { wheels.append((e, e.transform, Float(w.radius), w.steer, 0)) }
            }
        }
        lightFromSky(chassis)
        world.addChild(chassis)
        // (the name tag: unlit, so no light from the sky; turned to the eye wherever it stands)
        if tagQuads == nil, let view = manifest?.race?.tags, let f = try? FCMeshFile(contentsOf: dir.appendingPathComponent(view.file)) {
            tagQuads = try? FCMeshBuilder().entity(for: f, name: "race-tags")
        }
        var tag: Entity?
        if let quad = tagQuads?.findEntity(named: SceneManifest.Race.Tags.node(id)) {
            let e = quad.clone(recursive: true)
            e.name = "tag:\(id)"
            e.components.set(BillboardComponent())
            e.isEnabled = false
            world.addChild(e)
            tag = e
        }
        // (a cab's lamps: each lens a part of its one model, dark as the file has it)
        var lenses: [RivalLens] = []
        if let lamps = entry.lamps, let model = models[1] {
            for lens in lamps.lenses {
                guard let node = model.findEntity(named: lens.node) as? ModelEntity, let materials = node.model?.materials,
                      lens.part >= 0, lens.part < materials.count, let dark = materials[lens.part] as? PhysicallyBasedMaterial else {
                    say("the rival \(id)'s lens \(lens.node) is not in its model")
                    continue
                }
                let c = ParkedPaint.tint(lens.colour)
                lenses.append(RivalLens(lens: lens, node: node, dark: dark, colour: UIColor(red: CGFloat(c.x), green: CGFloat(c.y), blue: CGFloat(c.z), alpha: 1), shown: 0))
            }
        }
        // (and its lamps' flares, where the game's lighting put them in the sprung body's frame)
        var flares: LampFlareSet?
        let flareLamps = entry.lamps?.flares ?? []
        if let looks = lampFlares, !flareLamps.isEmpty {
            flares = LampFlareSet(flareLamps.map { (at: $0.point, normal: $0.facing, light: $0.light, size: $0.size, name: "\($0.lamp)-flare") },
                                  on: body, looks: looks)
        }
        let car = RivalCar(chassis: chassis, body: body, wheels: wheels, models: models, tier: 1, tag: tag,
                           driver: driver, driverByDistance: entry.driver?.byDistance ?? false, seated: false,
                           lenses: lenses, led: entry.lamps?.led ?? false, flares: flares, flareLamps: flareLamps)
        rivalCars[id] = car
        return car
    }

    /// Hide the race's own parts: its rivals, the bottles over its cells, the gate, the arrows, the
    /// ghost and the effects, and its fans unless they cheer on.
    private func hideRace(fans: Bool = true) {
        for car in rivalCars.values { car.chassis.isEnabled = false; car.tag?.isEnabled = false }
        raceBottles?.root.removeFromParent()
        raceBottles = nil
        racing = []
        gate?.isEnabled = false
        for g in arrowGates { g.next.removeFromParent(); g.later.removeFromParent() }
        arrowGates.removeAll()
        for b in arrowBoards { b.entity.removeFromParent() }
        arrowBoards.removeAll()
        arrowsShown = nil
        ghostCar?.hide()
        if fans { raceFans?.hide() }
        raceFx?.reset()
    }

    /// Show what the core's race needs (its rivals, a bottle over each cell, the gate) and hide the rest; a free drive shows none.
    private func setUpRace() {
        hideRace()
        guard let runner, let race = runner.race, let dir = sceneDir else { return }
        // (a pick from the course list: the scene's gate and rings for that course)
        var otherCourse: SceneManifest.Race.Course?
        for c in manifest?.race?.courses ?? [] where c.course == race.course { otherCourse = c }
        racing = race.rivals.map(\.id)
        if raceFx == nil, model.raceFx, let view = manifest?.raceFx, let atmosphere = manifest?.atmosphere {
            do {
                let fx = try RaceFxView(look: view, dir: dir, atmosphere: atmosphere, parts: model.raceFxParts) { [weak self] entity in self?.lightFromSky(entity) }
                world.addChild(fx.root)
                raceFx = fx
            } catch {
                say("could not make the race's smoke and flames (\(view.file)): \(error)")
            }
        }
        if ghostCar == nil, let view = manifest?.race?.ghost {
            ghostCar = GhostCar(view: view, dir: dir, world: world) { [weak self] entity in self?.lightFromSky(entity) }
        }
        if raceFans == nil, let record = fansRecord, let view = manifest?.race?.fans {
            if let fans = RaceFans(record: record, scene: view, dir: dir, light: { [weak self] entity in self?.lightFromSky(entity) }) {
                world.addChild(fans.root)
                raceFans = fans
            } else {
                say("could not read the fans' shapes (\(view.file)); the kerbs stay empty")
                fansRecord = nil
            }
        }
        let poses = runner.rivals
        for (i, id) in racing.enumerated() {
            guard let car = rivalCar(id) else { continue }
            car.chassis.isEnabled = true
            if i < poses.count { place(id, poses[i], dt: 0) }
        }
        if let view = manifest?.race?.cell {
            if bottles.isEmpty, let file = try? FCMeshFile(contentsOf: dir.appendingPathComponent(view.file)),
               let model = try? FCMeshBuilder().entity(for: file, name: "nos-bottles") {
                for type in view.types { if let e = model.findEntity(named: type) { bottles[type] = e } }
            }
            // (a course of the list: its own rings; the opening: the glow's own)
            let made = RaceBottles(look: view, cells: race.cells, bottles: bottles, dir: dir, glowShown: model.cellGlow,
                                   rings: otherCourse?.rings) { [weak self] entity in self?.lightFromSky(entity) }
            world.addChild(made.root)
            raceBottles = made
        }
        // (race/index.js: each course its own gate at its line; the opening's is the scene's own)
        let gateView = otherCourse?.gate ?? manifest?.race?.gate
        if let view = gateView, gate?.name != "finish-gate:\(view.file)" {
            gate?.removeFromParent()
            gate = nil
            if let file = try? FCMeshFile(contentsOf: dir.appendingPathComponent(view.file)),
               let model = try? FCMeshBuilder().entity(for: file, name: "finish-gate") {
                model.name = "finish-gate:\(view.file)"
                lightFromSky(model)
                world.addChild(model)
                gate = model
            }
        }
        gate?.isEnabled = true
        if let view = manifest?.race?.arrows, let arrows = race.arrows {
            if arrowQuads.isEmpty, let file = try? FCMeshFile(contentsOf: dir.appendingPathComponent(view.file)),
               let model = try? FCMeshBuilder().entity(for: file, name: "race-arrows") {
                for name in ["gate-next", "gate-later", "board"] { if let e = model.findEntity(named: name) { arrowQuads[name] = e } }
            }
            for place in arrows.gates { arrowGates.append((next: stand("gate-next", at: place), later: stand("gate-later", at: place))) }
            for place in arrows.boards {
                let side: Float = (place.side ?? 1) < 0 ? -1 : 1
                arrowBoards.append((entity: stand("board", at: place), at: SIMD3<Float>(Float(place.x), Float(place.y), Float(place.z)), side: side))
            }
        }
    }

    /// A copy of one of the waypoints' quads, floating at its place. The quad's face looks along +z:
    /// it is turned to look along the place's heading, as the web game turns its own (waypoints-view.js).
    private func stand(_ quad: String, at place: RaceInfo.Arrows.Place) -> Entity {
        let entity = arrowQuads[quad]?.clone(recursive: true) ?? Entity()
        entity.name = "arrow:\(quad):\(Int(place.s))"
        entity.position = SIMD3(Float(place.x), Float(place.y), Float(place.z))
        entity.orientation = simd_quatf(angle: Float(Double.pi - place.heading), axis: SIMD3(0, 1, 0))
        entity.isEnabled = false
        lightFromSky(entity)
        world.addChild(entity)
        return entity
    }

    /// The arrows from the count to the line: the next gate bright, the ones after it dim, the passed
    /// ones gone; a turn's boards, mirrored to point left, shrinking away from an eye that comes near.
    private func showArrows(frame: DriveFrame, eye: SIMD3<Double>) {
        guard !arrowGates.isEmpty || !arrowBoards.isEmpty else { return }
        let on = frame.arrowsOn, next = frame.nextArrow
        if arrowsShown?.on != on || arrowsShown?.next != next {
            arrowsShown = (next: next, on: on)
            for (i, gate) in arrowGates.enumerated() {
                gate.next.isEnabled = on && i == next
                gate.later.isEnabled = on && next >= 0 && i > next
            }
            if !on { for board in arrowBoards { board.entity.isEnabled = false } }
        }
        guard on, let rules = runner?.race?.arrows else { return }
        let at = SIMD3<Float>(Float(eye.x), Float(eye.y), Float(eye.z))
        for board in arrowBoards {
            let k = Float(rules.boardScale(distance: Double(simd_distance(board.at, at))))
            let shown = k >= 0.02
            if board.entity.isEnabled != shown { board.entity.isEnabled = shown }
            if shown { board.entity.scale = SIMD3(board.side * k, k, k) }
        }
    }

    /// `eye`: the camera in the game's frame, which picks the model a tiered rival is drawn in and
    /// hides one too far off to draw (race/field-game.js: by the distance on the ground); nil keeps both.
    private func place(_ id: String, _ pose: DrivePose, dt: Double, eye: SIMD3<Double>? = nil, lamps: RivalLamp? = nil) {
        guard var car = rivalCars[id] else { return }
        if let eye, let view = manifest?.race?.rivalView {
            let d = hypot(pose[.x] - eye.x, pose[.z] - eye.z)
            let shown = view.shows(distance: d)
            if car.body.isEnabled != shown { car.body.isEnabled = shown }
            let want = view.tier(distance: d), tier = car.models[want] != nil ? want : 1
            if tier != car.tier, let next = car.models[tier] {
                car.models[car.tier]?.isEnabled = false
                next.isEnabled = true
                car.tier = tier
            }
            if let driver = car.driver, car.driverByDistance {
                car.seated = view.seated(distance: d, was: car.seated)
                if driver.isEnabled != car.seated { driver.isEnabled = car.seated }
            }
            if let tag = car.tag, let tags = manifest?.race?.tags {
                let on = tags.shows(distance: d)
                if tag.isEnabled != on { tag.isEnabled = on }
                if on { tag.position = SIMD3(Float(pose[.x]), Float(pose[.y] + tags.lift), Float(pose[.z])) }
            }
        }
        car.chassis.transform = Transform(matrix: pose.chassisMatrix)
        car.body.transform = Transform(matrix: pose.bodyMatrix)
        let steer = Float(pose[.steer])
        for i in car.wheels.indices {
            car.wheels[i].spin += Float(pose[.speed] * dt) / max(car.wheels[i].radius, 0.1)
            var t = car.wheels[i].rest
            let yaw = simd_quatf(angle: car.wheels[i].steer ? -steer * 0.45 : 0, axis: SIMD3(0, 1, 0))
            t.rotation = yaw * car.wheels[i].rest.rotation * simd_quatf(angle: -car.wheels[i].spin, axis: SIMD3(1, 0, 0))
            car.wheels[i].entity.transform = t
        }
        // (vehicle.js update: lighting.update, each lens glowing by its lamp; a lens is given a new
        // material only once its glow has moved a step, as the traffic's lenses are)
        if let lamps {
            for i in car.lenses.indices {
                let lens = car.lenses[i], full = lens.lens.full
                let glow = TrafficLamps.shown(lens.shown, now: lamps.glow(lens.lens, led: car.led), full: full)
                guard glow != lens.shown, var component = lens.node.model, lens.lens.part < component.materials.count else { continue }
                if glow > 0 {
                    var lit = lens.dark
                    lit.emissiveColor = .init(color: lens.colour)
                    lit.emissiveIntensity = Float(glow)
                    component.materials[lens.lens.part] = lit
                } else {
                    component.materials[lens.lens.part] = lens.dark
                }
                lens.node.model = component
                car.lenses[i].shown = glow
            }
            // (taxi-lighting/index.js apply(): each flare's level by its lamps, the stop lamps' as the
            // lenses take it, an LED bank's at once; glow.js lights it by how it faces the eye)
            if var flares = car.flares, let eye, let looks = lampFlares {
                let brake = car.led ? lamps.stopNow : lamps.stop
                let levels = car.flareLamps.map { $0.level(brake: brake, reverse: lamps.reverse) }
                flares.update(matrix: pose.chassisMatrix * pose.bodyMatrix, eye: eye, looks: looks) { $0 < levels.count ? levels[$0] : 0 }
                car.flares = flares
            }
        }
        rivalCars[id] = car
    }

    func attach(controlPanel: Entity?, hud: Entity?, pause: Entity?, loading: Entity?, race: Entity? = nil, garage: Entity? = nil, hop: Entity? = nil) {
        if let garage {
            root.addChild(garage)
            garage.isEnabled = false
            garageCard = garage
        }
        let eye = manifest.map { SIMD3<Float>($0.eye) } ?? SIMD3<Float>(-0.37, 1.155, 0.855)
        func face(_ e: Entity, at p: SIMD3<Float>) {
            e.position = p
            let dir = simd_normalize(eye - p)
            e.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: dir)
        }
        if let controlPanel {
            body.addChild(controlPanel)
            face(controlPanel, at: SIMD3(0.42, 0.93, -0.2))
        }
        if let hud {
            body.addChild(hud)
            face(hud, at: SIMD3(-0.22, 1.07, -0.42))
        }
        // the end of a race's confetti: a sheet over the bonnet, nearer than the place's card
        finishConfetti = FinishConfettiView(parent: body, eye: eye)
        if let race {
            // the count and the line's banner: over the bonnet, two metres ahead of the driver's eyes
            body.addChild(race)
            face(race, at: SIMD3(eye.x, eye.y + 0.28, eye.z - 2))
            race.scale = SIMD3(repeating: 2)
        }
        if let hop {
            // the cover of a change of place's poster: where the race's banner stands, a little nearer, inside the dark round the seat
            body.addChild(hop)
            face(hop, at: SIMD3(eye.x, eye.y + 0.08, eye.z - 1.9))
            hop.scale = SIMD3(repeating: 2)
            hop.isEnabled = false
            hopCard = hop
        }
        if let pause {
            root.addChild(pause)
            pause.isEnabled = false
            pauseCard = pause
        }
        if let loading {
            root.addChild(loading)
            loading.position = SIMD3(0, 1.2, -1.2)
            loading.isEnabled = !loaded
            loadingCard = loading
        }
    }

    func stop() {
        runner?.stop()
        model.streetMap.clear()
        audio?.stop()
        contact?.stop()
        horn?.stop()
        cableAudio?.stop()
        hornKey = HornKey()
        head.stop()
        loaded = false
    }

    // MARK: the frame

    func update(dt rawDt: Double) {
        guard loaded, let runner, let manifest else { return }
        let dt = min(max(rawDt, 0), 0.1)
        let pad = input.pad()
        model.controllerConnected = pad != nil
        var inputs = DriveLoop.Inputs()
        inputs.mode = model.controlMode
        inputs.pad = pad
        inputs.touch = model.touch
        inputs.assist = model.assist
        inputs.keys = input.keys()
        inputs.reduceMotion = model.reduceMotion
        inputs.comfort = model.comfort
        inputs.head = head.head()
        // (the loops' cues are spent unheard until the cab's sound has started, as the game's are before its context runs)
        inputs.sound = audio?.started ?? false
        inputs.radio = audio?.radio(voice: model.bayFmVoice, voices: model.voices, music: model.bayFmOn, host: model.bayFmHost) ?? {
            var radio = BayFm.Radio()
            radio.voice = model.bayFmVoice
            radio.voices = model.voices
            radio.music = model.bayFmOn
            radio.host = model.bayFmHost
            return radio
        }()
        var asked = model.takeCommands()
        // (while the garage is open the game reads its keys and pad, and none of its own: garage-view.js
        // "B would get out of the taxi, A would honk"; the drive's buttons are still read so that a
        // button held as it closes is not taken as a press)
        let driveButtons = input.pressed(pad: pad)
        if garageOpen {
            for key in input.garageKeys(pad: pad, opened: garageOpened) { asked.append(.garageKey(key)) }
            garageOpened = false
        } else {
            asked += driveButtons
        }
        // the horn sounds while held, and a press turns the nearest people to look (main.js `horn`, `hornHeld`)
        let hornDown = HornKey.isDown(pad: pad, touch: model.touch, key: input.hornKey())
        if garageOpen { hornBlocked = true } else if !hornDown { hornBlocked = false }
        let honking = !garageOpen && !hornBlocked && model.phase == .driving && hornDown
        switch hornKey.update(honking) {
        case .press?:
            horn?.press()
            asked.append(.horn)
        case .release?:
            horn?.release()
        case nil:
            break
        }
        let out = runner.frame(dt: rawDt, inputs: inputs, commands: asked)
        let garageNow = out.frame[.garage] > 0.5
        if garageNow != garageOpen {
            garageOpen = garageNow
            garageOpened = garageNow
            if garageNow { horn?.release() }
            showGarageCard(garageNow)
        }

        if out.restarted {
            // (the drive may start somewhere the streams have not made: they make it before it is drawn)
            streamsPrimed = false
            cullClock = 1
            for (_, e) in props { e.orientation = simd_quatf(angle: 0, axis: [0, 1, 0]) }
            falls.removeAll()
            standScenery()
            setUpRace()
            waterSplash?.reset()
            // a race rolls at Go by itself in assisted driving; the sightseeing drive waits for the player
            model.assist.moving = model.autodrive || runner.plan.isRace
        }
        topple(out.events.filter { $0.type == "topple" })
        knock(out.events.filter { $0.type == "knock" })
        runClub?.take(out.events)
        spill?.take(out.events)
        getawayAudio?.take(out.events)
        parked?.apply(out.events)
        sideCurbs?.apply(out.events)
        shoveKerb(out.events)
        placeCones(out.events)
        for event in out.events {
            switch event.type {
            case "count": audio?.playChime(event.n ?? 1)
            case "go": audio?.playChime(0)
            case "finish-show":
                // (finish/index.js show: the crowd's cue in the car, and the confetti unless Reduce Motion)
                audio?.playFinish(event.score ?? "")
                if let show = FinishShow(event) { finishConfetti?.begin(show) }
            case "sound": contact?.play(event, carY: out.frame[.y])
            case "door": contact?.door(event)
            case "footstep": footsteps?.play(event)
            case "cable": cableAudio?.play(event, eye: out.rig.eyeInGame)
            case "rumble": if model.rumble, let pulse = RumblePulse(event) { input.rumble(pulse) }
            case "water": waterSplash?.begin(event)
            case "store": model.raceKept = runner.kept
            case "garage": garageEvent(event)
            default: break
            }
        }
        // VoiceOver hears the race: the count, the turn ahead, the way back to the course, the result.
        if !out.spoken.isEmpty, UIAccessibility.isVoiceOverRunning {
            for line in out.spoken { UIAccessibility.post(notification: .announcement, argument: line) }
        }
        let keys = out.frame.racePhase == .countdown || out.frame.racePhase == .racing || out.frame.racePhase == .banner
        if model.racing != keys { model.racing = keys }
        if model.raceResult != runner.result { model.raceResult = runner.result }
        if model.raceCard != runner.card { model.raceCard = runner.card }
        // (a pick from the course list: its id, so the pause card can race it again)
        var course: String?
        if case let .course(id, _, _) = runner.plan { course = id }
        if model.raceCourse != course { model.raceCourse = course }
        // (the pause card's course list, for the cab where it stands: race/field-game.js createCourseMenu open)
        if model.coursesAsked {
            model.coursesAsked = false
            model.courseList = runner.sync({ $0.core.courseList() })
        }
        if model.shiftSummary != runner.shiftSummary { model.shiftSummary = runner.shiftSummary }
        if out.phaseChanged {
            switch out.phase {
            case .driving: model.phase = .driving
            case .paused: model.phase = .paused; model.touch = TouchState()
            case .finished: model.phase = .finished; model.assist.moving = false
            }
            showPauseCard(out.phase != .driving)
            // (the garage's card stands aside while the pause card is up)
            if garageOpen { garageCard?.isEnabled = out.phase == .driving }
        }
        // (held by the race's own pause, the 3, 2, 1 before it runs again, nothing moves or sounds)
        let running = out.phase == .driving && !out.hold.holdsSim

        world.transform = Transform(matrix: out.rig.world)
        chassis.transform = Transform(matrix: out.rig.chassis)
        body.transform = Transform(matrix: out.rig.body)
        let e = out.rig.eyeInGame
        // the sky turns with the world but never comes closer
        skyAnchor.transform = Transform(matrix: out.rig.world * translationMatrix(SIMD3(Float(e.x), Float(e.y), Float(e.z))))
        if let bayWater {
            // (the far body round the eye, the waves drifting with the wind; with Reduce Motion they stand)
            bayWater.update(eye: e, dt: dt, still: model.reduceMotion)
        } else {
            bay?.position = SIMD3(Float(e.x), -0.05, Float(e.z))
        }
        farLand?.update(eye: e)
        for view in farModels { view.update(eye: e) }
        // (the street trees near the eye, picked again each 12 m it goes, as the game's foliage layer picks them)
        if let changed = nearTrees?.update(x: e.x, z: e.z), !changed.isEmpty { refreshTrees(changed) }
        // (and Golden Gate Park's, bucketed again each 8 m the eye goes or each second, as the groves bucket them)
        groveClock += dt
        if let changed = groveTrees?.update(eye: e, seconds: groveClock), !changed.isEmpty { refreshTrees(changed) }
        // (with no culling of the city's squares, every square is drawn: no piece under one is)
        farCity?.update(eye: e, drawnSquares: cityStream == nil ? nil : drawnSquares)
        poseCab(out.pose, dt: running ? dt : 0)
        cullClock += dt
        if cullClock > 0.25 {
            cullClock = 0
            let x = out.frame[.x], z = out.frame[.z]
            if streamsPrimed {
                for stream in streams { stream?.update(x: x, z: z) }
            } else {
                primeStreams(x: x, z: z)
            }
            showRelief(x: x, z: z)
            drawnSquares = Set(cityChunks.filter(\.isEnabled).map(\.name))
        }
        // (the models the streams have lined up, the nearest first, a frame's share at a time)
        var budget = Self.streamBudget
        for stream in streams where budget > 0 {
            if let stream { budget -= stream.build(triangles: budget) }
        }
        animateFalls(dt: dt)
        // (the race ended at its paid line and the drive went on into the park ride: race/index.js
        // 'end' hides the field, the gate and the standings; the fans by the line cheer on, drawFans)
        if !racing.isEmpty, runner.race == nil { hideRace(fans: false) }
        for (i, pose) in out.rivals.enumerated() where i < racing.count {
            place(racing[i], pose, dt: running ? dt : 0, eye: e, lamps: i < out.rivalLamps.count ? out.rivalLamps[i] : nil)
        }
        ghostCar?.update(out.ghost, label: out.hud?.race?.ghostLabel, eye: e)
        // (the nearest fans in the game's skinned crowd bodies, drawn with the near people: only where those are drawn)
        raceFans?.update(out.fans, read: out.fansRead, bodies: nearPeople != nil ? out.fanBodies : [])
        // (the getaway's hunters are lent traffic cars, painted black while lent: missions/chase/index.js)
        traffic?.repaint(out.getaway.paints)
        traffic?.update(out.traffic, dt: running ? dt : 0, eye: e)
        getawayThings?.update(out.getaway)
        people?.update(out.people, dt: running ? dt : 0)
        // (the places' crowds' nearest in bodies, near-crowd.js's, unless -crowdBodies NO)
        let crowdBodies = model.crowdBodies ? out.crowdBodies : []
        nearPeople?.update(out.fanBodies.isEmpty && crowdBodies.isEmpty ? out.near : out.near + out.fanBodies + crowdBodies)
        tyreMarks?.update(out.marks)
        tyreSoil?.update(out.soil)
        raceFx?.update(out.raceFx, eye: e, car: (out.frame[.x], out.frame[.z], out.frame[.heading]))
        animals?.update(out.animals, viewer: e)
        boats?.update(out.boats)
        // (each boat's wake on the water, the game's BAY_WAVES; none where the boats are not drawn)
        bayWater?.updateWakes(boats == nil ? [] : out.boats)
        airTaxis?.update(out.airTaxis)
        publicArt?.update(out.publicArt)
        // (near-crowd.js draws no figure for one drawn in a body)
        let hidden = model.crowdBodies && nearPeople != nil ? out.crowdHidden : [:]
        parkLife?.update(out.parkLife, poses: hidden.isEmpty ? out.parkPoses : (out.parkLife?.hiding(hidden, in: out.parkPoses) ?? out.parkPoses), read: out.parkRead)
        // (what the park's people in bodies hold, on the bodies where they are drawn, else as their figures hold it)
        let held = model.crowdBodies && nearPeople != nil ? out.parkBodyProps : out.parkBodyFigures
        parkProps?.update(held.isEmpty ? out.parkProps : out.parkProps + held, part: out.parkLife?.prop, read: out.parkRead)
        kites?.update(out.kites, part: manifest.kites?.pieces.part, read: out.parkRead,
                      cords: kiteLine.map { ParkPropMesh.Cords(kind: $0, eye: e, pixel: ParkPropsView.headsetPixel) })
        trailBikes?.update(out.trailBikes)
        trailKites?.update(out.trailKites, part: manifest.trailLife?.kites?.pieces.part, read: out.parkRead,
                           cords: trailKiteLine.map { ParkPropMesh.Cords(kind: $0, eye: e, pixel: ParkPropsView.headsetPixel) })
        // (main.js frame: groundCover.update(sceneryViewer, camera.position.y), the car its focus)
        grassBlades?.update(x: out.frame[.x], z: out.frame[.z], heading: out.frame[.heading], groundY: out.frame[.y], eye: e)
        // (coastal-shader.mjs amongBlades about the blade field's focus, the car)
        thatchShade?.update(x: out.frame[.x], z: out.frame[.z], groundY: out.frame[.y])
        fareMarks?.update(out.fareMark, style: runner.shift?.mark, eye: e)
        playgroundMarkers?.update(dt: dt, eye: e, shown: (out.hud ?? model.hud).playground?.view)
        if let hopCover {
            let now = hopCover.update((out.hud ?? model.hud).playground?.hop, dt: running ? dt : 0, reduceMotion: model.reduceMotion)
            if now != model.hopCover { model.hopCover = now }
        }
        // (the garage's marker within its 260 m, as the core shows it; the taxi's paint and horn; the turntable)
        let garageD = simd_distance(SIMD2(out.frame[.x], out.frame[.z]), garageAt)
        garageMarker?.update(ms: runner.time * 1000, shown: garageD < garageShow)
        if let loadout = (out.hud ?? model.hud).loadout { applyLoadout(loadout) }
        if let table = turntable, garageOpen {
            if !model.reduceMotion { turntableSpin += dt * 0.22 }
            table.orientation = simd_quatf(angle: Float(turntableSpin), axis: [0, 1, 0])
        }
        streetcars?.update(out.streetcars, viewer: e)
        streetcars?.riders(out.streetcarRiders, poses: out.streetcars, viewer: e)
        wharfStreetcars?.update(out.wharfCars, viewer: e)
        // (a waiting line's simple figures stay out while its real people, a park group, stand there:
        // only while the park's groups are drawn at all)
        let standing: Set<Int> = parkLife == nil ? [] : Set((out.parkLife?.groups ?? []).map { $0.id })
        cableCars?.update(out.cableCars, crew: out.cableCrew, viewer: e, standing: standing)
        cableAudio?.update(dt: dt, eye: e)
        cabRider?.update(out.frame, dt: running ? dt : 0, boarding: out.boarding)
        showCab(out.frame)
        waterSplash?.update(out.frame)
        swingDoor(out.frame[.door])
        raceBottles?.update(frame: out.frame, dt: running ? dt : 0, eye: e)
        showArrows(frame: out.frame, eye: e)
        vignetteEntity?.components.set(OpacityComponent(opacity: Float(out.vignette)))
        fadeEntity?.components.set(OpacityComponent(opacity: Float(out.fade)))
        fadeEntity?.isEnabled = out.fade > 0.001
        if let audio {
            audio.update(frame: out.frame)
            audio.update(voice: out.carVoice, nos: out.nosVoice)
            // (the loops' cues, each on its own time: loop-sounds/index.js plays the flow chain's on the game's bus)
            for cue in out.loopCues.cues { audio.playLoop(cue) }
            audio.setPaused(!running)
            audio.setMusic(model.bayFmOn)
            // Bay FM's host: what the game's radio host asked of the audio (a line started or stopped,
            // the music dipped under it and back, the voice faded), played as its Web Audio would
            if let dir = sceneDir {
                // (the radio's clock stands only while the drive is paused, as DriveLoop runs the host's)
                audio.playRadio(out.radio, running: out.phase != .paused, dt: dt) { clip in
                    manifest.audio.guide[clip.host]?[clip.id].map { dir.appendingPathComponent($0) }
                }
            }
        }
        contact?.update(frame: out.frame, running: running, dt: dt)
        // A bank's pulse, or a new rank's two beats, on the controller (loop-sounds/pad.js: `actuator.playEffect('dual-rumble', ...)` after its `at`,
        // only while the player drives with it, which the core has already asked), under the rumble setting
        if model.rumble {
            for pulse in out.loopCues.pulses {
                if pulse.at > 0.001 {
                    let rumble = pulse.pulse, wait = UInt64(pulse.at * 1_000_000_000), pad = input
                    Task { @MainActor in
                        try? await Task.sleep(nanoseconds: wait)
                        pad.rumble(rumble)
                    }
                } else {
                    input.rumble(pulse.pulse)
                }
            }
        }
        finishConfetti?.update(dt: dt, running: running, still: model.reduceMotion)
        if let hud = out.hud, hud != model.hud { model.hud = hud }
        // (the dashboard's map: a sheet the drive painted is painted into a picture off this thread)
        if let sheet = out.mapSheet { model.streetMap.paint(sheet) }
        if out.map != nil { model.streetMap.show(out.map) }

        frameTimes.append(rawDt)
        logClock += dt
        if logClock >= 5 {
            logClock = 0
            let times = frameTimes.sorted()
            frameTimes.removeAll(keepingCapacity: true)
            let ms = { (q: Double) in String(format: "%.1f", times[min(times.count - 1, Int(Double(times.count) * q))] * 1000) }
            let f = out.frame
            let race = f.inRace ? ", race \(f.racePhase) place \(f.place) of \(f.fieldSize) at \(String(format: "%.1f", f[.raceClock])) s, \(raceFans?.shown ?? 0) fans drawn (\(raceFans?.skinned ?? 0) more in bodies) holding \(raceFans?.held ?? 0) cards"
                : runner.plan.isShift ? ", shift: fare \(f.farePhase), rider \(f.riderState.name), \(f.shiftRides) rides paid, \(FareHUD.dollars(f.shiftCents)) in the wallet" : ""
            // (what the game's ticks cost, and on its own thread how often the display had no newer tick to draw
            // toward, how late ticks came, and how often the game waited for frames or dropped time)
            let work = runner.takeStats()
            let one = { (v: Double) in String(format: "%.1f", v) }
            let ticks = "; \(work.ticks) ticks, median \(one(work.tickMedian)) ms, p95 \(one(work.tickP95)) ms, worst \(one(work.tickWorst)) ms"
                + (runner.threaded ? ", \(work.starved) of \(work.frames) frames held, drawn \(one(work.lag)) ms behind, a tick up to \(one(work.late)) ms after its time, \(work.stalls) waits for the display, \(work.drops) drops" : ", inside the frame")
            let seconds = times.reduce(0, +)
            if seconds > 0 {
                model.frameRate = "\(Int((Double(times.count) / seconds).rounded())) frames a second, 95% within \(ms(0.95)) ms; game tick \(one(work.tickMedian)) ms"
            }
            let clipsPlayed = contact?.played.values.reduce(0, +) ?? 0
            // (one line, made in parts so each part is type-checked on its own)
            var line = "t \(String(format: "%.0f", runner.time)) s, \(model.phase), route \(String(format: "%.0f", f.routeS)) m, \(String(format: "%.1f", f.speed)) m/s, recoveries \(Int(f[.recoveries])), \(clipsPlayed) contact clips, \(footsteps?.played ?? 0) footsteps"
            line += ", \(parked?.shown ?? 0) parked cars in view, \(kerbWhole?.shown ?? 0) kerb cars whole, \(sideCurbs?.shown ?? 0) chunks of side-street kerbs up, \(traffic?.shown ?? 0) traffic cars in sight, \(people?.summary ?? "no people")"
            line += ", \(animals?.shown ?? 0) dogs and pigeons (\(animals?.meshes ?? 0) poses made, \(animals?.exact ?? 0) dogs at their own pose, \(animals?.written ?? 0) written), \(boats?.shown ?? 0) boats, \(airTaxis?.shown ?? 0) air taxis, \(publicArt?.shown ?? 0) pieces of public art, \(parkLife?.groups ?? 0) groups in the parks (\(parkLife?.parts ?? 0) parts, \(parkProps?.props ?? 0) props), \(kites?.props ?? 0) kite pieces, \(trailBikes?.count ?? 0) trail bikes, \(trailKites?.props ?? 0) trail kite pieces, \(tyreSoil?.drawn ?? 0) bits of soil"
            line += ", \(grassBlades?.stats.tufts ?? 0) grass tufts (most \(grassBlades?.stats.most ?? 0)), \(thatchShade?.stats.triangles ?? 0) thatch triangles (most \(thatchShade?.stats.most ?? 0)), \(groveTrees?.stats.trees ?? 0) park trees near (\(groveTrees?.stats.triangles ?? 0) triangles, most \(groveTrees?.stats.most ?? 0), \(groveTrees?.waiting ?? 0) waiting, \(groveTrees?.stats.written ?? 0) written in \(groveTrees?.stats.buckets ?? 0) buckets, mesh made \(groveTrees?.stats.made ?? 0) times)\(race); \(times.count) frames, dt median \(ms(0.5)) ms, p95 \(ms(0.95)) ms, worst \(ms(1)) ms\(ticks)"
            say(line)
        }
    }

    /// The garage's card in front of the driver while it is open (as the pause card is placed, a
    /// little nearer), and the turntable's copy of the cab beside it (garage-view.js's turntable:
    /// turning 0.22 rad a second, still under Reduce Motion).
    private func showGarageCard(_ show: Bool) {
        guard let card = garageCard else { return }
        card.isEnabled = show
        guard show else { return }
        place(card, distance: 1.0, drop: 0.1)
        // (the card's own size, without the turntable beside it)
        turntable?.removeFromParent()
        let bounds = card.visualBounds(relativeTo: card)
        if turntable == nil, let cab = cabModel {
            let copy = cab.clone(recursive: true)
            copy.name = "garage-turntable"
            copy.forEachModel { $0.components.remove(GroundingShadowComponent.self) }
            let stand = Entity()
            stand.name = "garage-stand"
            stand.addChild(copy)
            copy.scale = SIMD3(repeating: 0.09)
            copy.position = .zero
            turntable = stand
            turntableNew = true
        }
        if let stand = turntable {
            card.addChild(stand)
            // (to the card's right, its foot at the card's lower third)
            let right = bounds.isEmpty ? 0.6 : bounds.max.x
            let low = bounds.isEmpty ? -0.15 : bounds.min.y + (bounds.max.y - bounds.min.y) * 0.3
            stand.position = SIMD3(right + 0.3, low, 0.1)
        }
    }

    /// An entity of the root's in front of the head, `distance` m ahead and `drop` m down, facing the eyes.
    private func place(_ card: Entity, distance: Float, drop: Float) {
        guard let c = runner?.calibration else { return }
        let ahead = SIMD3<Float>(-sin(c.yaw), 0, -cos(c.yaw))
        var position = c.head + ahead * distance
        if let h = head.head() {
            let forward = -SIMD3<Float>(h.columns.2.x, 0, h.columns.2.z)
            let flat = simd_length(forward) > 1e-3 ? simd_normalize(forward) : ahead
            position = SIMD3(h.columns.3.x, h.columns.3.y, h.columns.3.z) + flat * distance
            card.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: -flat)
        } else {
            card.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: -ahead)
        }
        position.y -= drop
        card.position = position
    }

    /// The game's garage told something (core/progress-session.mjs events): a horn's Play once, or the
    /// closed shop's Take fares and Race (shop-view.js: a shift, a race from the grid).
    private func garageEvent(_ event: DriveEvent) {
        switch event.what {
        case "horn":
            guard let id = event.id else { return }
            loadHorn(id)
            horn?.preview(id)
        case "fares":
            // (on a shift the fares already come, as the game's hail does once pressed: the garage only goes)
            if model.choice == .shift, model.phase == .driving { return }
            model.choice = .shift
            model.send(.start(model.nextPlan()))
        case "race":
            model.choice = .race
            model.send(.start(model.nextPlan()))
        default:
            break
        }
    }

    /// A shop horn's samples from the drive (horns.mjs, in the game's code) made a sound once.
    private func loadHorn(_ id: String) {
        guard let horn, !horn.has(id), let runner else { return }
        let samples = runner.sync { $0.core.hornSamples(id) } ?? []
        // (a tune plays once, a sustained horn loops: the tile's word for it, else the taxi's own horn's)
        var loop = true
        if let tile = model.hud.garage?.items.first(where: { $0.id == id }), let own = tile.loop {
            loop = own
        } else if let loadout = model.hud.loadout, loadout.horn == id {
            loop = loadout.hornLoop
        }
        horn.load(id: id, samples: samples, rate: hornRate, loop: loop)
    }

    /// The taxi as the garage has it (apply-loadout.js createLoadout apply): its paint and its horn.
    private func applyLoadout(_ loadout: GarageLoadout) {
        let roots = [cabModel, turntable].compactMap { $0 }
        // (a turntable made since the last paint takes the paint too, even one still being painted)
        cabPaint?.apply(loadout.paint, to: roots, force: turntableNew)
        turntableNew = false
        if let horn, horn.chosen != loadout.horn {
            if loadout.horn != "stock", !horn.has(loadout.horn), let runner {
                let samples = runner.sync { $0.core.hornSamples(loadout.horn) } ?? []
                horn.load(id: loadout.horn, samples: samples, rate: hornRate, loop: loadout.hornLoop)
            }
            horn.choose(loadout.horn)
        }
    }

    private func showPauseCard(_ show: Bool) {
        guard let card = pauseCard else { return }
        card.isEnabled = show
        guard show else { return }
        // in front of the player, at head height, facing them
        guard let c = runner?.calibration else { return }
        let ahead = SIMD3<Float>(-sin(c.yaw), 0, -cos(c.yaw))
        var position = c.head + ahead * 1.1
        if let h = head.head() {
            let forward = -SIMD3<Float>(h.columns.2.x, 0, h.columns.2.z)
            let flat = simd_length(forward) > 1e-3 ? simd_normalize(forward) : ahead
            position = SIMD3(h.columns.3.x, h.columns.3.y, h.columns.3.z) + flat * 1.1
            card.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: -flat)
        } else {
            card.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: -ahead)
        }
        position.y -= 0.12
        card.position = position
    }

    /// The props the car knocked this frame: each falls away from the car, turning about the
    /// horizontal axis across the push. A stand-in is a thing of its own already; the game's own
    /// are lifted out of the scenery first, those of one mesh together.
    private func topple(_ events: [DriveEvent]) {
        guard !events.isEmpty else { return }
        var own: [Int: [String]] = [:]
        for event in events {
            guard let id = event.id, props[id] == nil, let place = held.standing(id) else { continue }
            if own[place.node]?.contains(id) != true { own[place.node, default: []].append(id) }
        }
        var models: [String: Entity] = [:]
        for (node, ids) in own { models.merge(lift(ids, from: node)) { first, _ in first } }
        for event in events {
            guard let id = event.id, let e = props[id] ?? models[id] else { continue }
            let n = SIMD3<Float>(Float(event.nx ?? 1), 0, Float(event.nz ?? 0))
            let dir = simd_length(n) > 1e-3 ? simd_normalize(n) : SIMD3(1, 0, 0)
            falls.append((e, simd_normalize(simd_cross(SIMD3(0, 1, 0), dir)), 0, e.orientation, event.kind == "lamp"))
            models[id] = nil
        }
    }

    /// The bins, benches and racks the cab sent sliding: each one leaves the scenery's mesh the
    /// first time the game moves it, and is then placed as the game draws it (waterfront/
    /// knockables/pose.js): its base where the knock says, turned by the body's turn past the one
    /// its model already stands at. The last word of a frame on a thing counts.
    private func knock(_ events: [DriveEvent]) {
        guard !events.isEmpty else { return }
        var own: [Int: [String]] = [:]
        for event in events {
            guard let id = event.id, loose[id] == nil, let place = held.standing(id) else { continue }
            if own[place.node]?.contains(id) != true { own[place.node, default: []].append(id) }
        }
        for (node, ids) in own { loose.merge(lift(ids, from: node)) { first, _ in first } }
        var last: [String: DriveEvent] = [:]
        for event in events { if let id = event.id { last[id] = event } }
        for (id, event) in last {
            guard let e = loose[id], let x = event.x, let y = event.y, let z = event.z else { continue }
            e.position = SIMD3(Float(x), Float(y), Float(z))
            if let q = event.q { e.orientation = simd_normalize(simd_quatf(ix: Float(q[0]), iy: Float(q[1]), iz: Float(q[2]), r: Float(q[3]))) }
        }
    }

    /// The work zone's cones: each stands or lies where the drive last said (a new drive and the
    /// race's grid say all three; a struck one is told every tick until it lies still). A cone's
    /// model is made the first time the drive tells it.
    private func placeCones(_ events: [DriveEvent]) {
        guard let model = coneModel else { return }
        for (index, pose) in ConePose.latest(events) {
            let entity: Entity
            if let made = cones[index] {
                entity = made
            } else {
                entity = model.clone(recursive: true)
                entity.name = "cone:\(index)"
                lightFromSky(entity)
                world.addChild(entity)
                cones[index] = entity
            }
            entity.transform = Transform(matrix: pose.matrix)
        }
    }

    /// The neighbourhood's kerb cars. For the opening race the game clears those on its course, so
    /// their meshes are not drawn from the grid until a new drive. One the cab shoves leaves its
    /// mesh the first time the game moves it and is then carried as the game moves the car: turned
    /// about the car's own place and set where the car now lies (DrivePose.carried). The last
    /// word of a frame on a car counts.
    /// The nearest of them are drawn whole (swapWhole), and a whole car the cab shoves is moved as
    /// its model.
    private func shoveKerb(_ events: [DriveEvent]) {
        guard var view = kerb else { return }
        let changes = view.apply(events)
        kerb = view
        if let stands = changes.course {
            for e in courseKerb where e.isEnabled != stands { e.isEnabled = stands }
        }
        let swaps = kerbWholeView.apply(events)
        swapWhole(swaps, view)
        let cleared = kerbClear.apply(events)
        if !cleared.isEmpty { clearKerb(cleared) }
        if changes.stood, let whole = kerbWhole {
            // (a new drive: a whole car that was shoved is at its kerb again)
            for i in kerbWholeView.shown where i < kerbIDs.count {
                if let pose = view.pose(of: kerbIDs[i]) { whole.place(i, at: pose) }
            }
        }
        guard !changes.moved.isEmpty else { return }
        var own: [Int: [String]] = [:]
        for id in changes.moved where wholeKerb(id) == nil {
            guard loose[id] == nil, let place = held.standing(id) else { continue }
            own[place.node, default: []].append(id)
        }
        for (node, ids) in own { loose.merge(lift(ids, from: node)) { first, _ in first } }
        for id in changes.moved {
            if let i = wholeKerb(id) {
                if let now = view.shoved[id] { kerbWhole?.place(i, at: now) }
                continue
            }
            guard let e = loose[id], let home = view.homes[id], let now = view.shoved[id], let place = held.places[id] else { continue }
            let lies = now.carried(from: home, foot: place.held.footPoint)
            e.orientation = lies.turn
            e.position = lies.foot
        }
    }

    /// The kerb cars a booked fare's held kerb leaves out of their streets, and those back
    /// (KerbClearView): the game plans no car into a held stop out of sight, and the drive says
    /// which go and which come back, each far beyond where a kerb car is seen. A car's triangles
    /// leave its scenery mesh or rejoin it; one carried loose after a shove is hidden or shown.
    private func clearKerb(_ changes: KerbClearView.Changes) {
        var touched: Set<Int> = []
        for i in changes.out where i < kerbIDs.count {
            let id = kerbIDs[i]
            if let e = loose[id] { e.isEnabled = false; continue }
            // (a car drawn whole is never left out: the drive picks those from the cars that stand)
            if wholeKerb(id) != nil { continue }
            guard let place = held.standing(id) else { continue }
            let went = held.knock(id)
            if went { touched.insert(place.node) }
        }
        for i in changes.back where i < kerbIDs.count {
            let id = kerbIDs[i]
            if let e = loose[id] { e.isEnabled = true; continue }
            if wholeKerb(id) != nil { continue }
            guard let place = held.places[id] else { continue }
            let stood = held.stand(id)
            if stood { touched.insert(place.node) }
        }
        for node in touched.sorted() { redraw(node) }
    }

    /// The kerb car `id`'s place in the drive's list, where it is drawn whole now.
    private func wholeKerb(_ id: String) -> Int? {
        guard let whole = kerbWhole, let i = kerbPlace[id], whole.isShown(i) else { return nil }
        return i
    }

    /// The kerb cars the drive draws whole from now on, and those it no longer does
    /// (KerbWholeView). A car shown whole leaves its mesh of the scenery, as a shoved one does,
    /// and the game's own model of it stands where the car lies. A car hidden stands in its mesh
    /// again; one that was shoved from its kerb while whole is carried on as the scenery's own
    /// triangles instead. Each mesh that changed is built once.
    private func swapWhole(_ changes: KerbWholeView.Changes, _ view: KerbView) {
        guard let whole = kerbWhole, !changes.isEmpty else { return }
        var touched: Set<Int> = []
        var carried: [String] = []
        for i in changes.hide where i < kerbIDs.count && whole.isShown(i) {
            let id = kerbIDs[i]
            whole.hide(i)
            if view.shoved[id] != nil {
                carried.append(id)
            } else if let place = held.places[id], held.stand(id) {
                touched.insert(place.node)
            }
        }
        for i in changes.show where i < kerbIDs.count && whole.canDraw(i) {
            let id = kerbIDs[i]
            guard let pose = view.pose(of: id) else { continue }
            if let box = loose[id] {
                // (shoved earlier and carried as the scenery's triangles: those go, and stay out of the mesh)
                box.removeFromParent()
                lifted.removeAll { $0 === box }
                loose[id] = nil
            } else if let place = held.standing(id) {
                held.knock(id)
                touched.insert(place.node)
            }
            whole.show(i, at: pose)
        }
        for node in touched.sorted() { redraw(node) }
        for id in carried { carry(id, view) }
    }

    /// The mesh of the scenery's node `node`, built again for what is out of it now (the mesh it
    /// was loaded with when nothing is). False, with a line said, when it cannot be built.
    @discardableResult
    private func redraw(_ node: Int) -> Bool {
        if let trees = treesNodes, trees.nodes.contains(node) {
            trees.refresh(node, without: treesWithout(node))
            return true
        }
        guard let file = sceneryFile, let holder = holders[node], var model = holder.components[ModelComponent.self] else { return false }
        let gone = held.gone(from: node)
        if gone.isEmpty {
            // (a node made without props that stand again is made whole)
            if holderRest[node] == nil, madeWithout.contains(node) { sceneryStream?.remake(node); return true }
            guard let rest = holderRest[node] else { return true }
            model.mesh = rest
            holder.components.set(model)
            holderRest[node] = nil
            return true
        }
        do {
            let rest = try FCMeshBuilder.mesh(for: file.header.nodes[node], in: file, without: gone)
            if holderRest[node] == nil { holderRest[node] = model.mesh }
            model.mesh = rest
            holder.components.set(model)
            return true
        } catch {
            say("could not build \(file.header.nodes[node].name) again: \(error)")
            return false
        }
    }

    /// A shoved kerb car that is whole no longer: its own triangles of the scenery, which are out
    /// of their mesh already, as a model carried to where the car lies.
    private func carry(_ id: String, _ view: KerbView) {
        guard loose[id] == nil, let file = sceneryFile, let place = held.places[id], let holder = holders[place.node],
              let model = holder.components[ModelComponent.self], let home = view.homes[id], let now = view.shoved[id] else { return }
        do {
            guard let prop = try FCMeshBuilder.entity(for: file.pieces(of: place.held, in: file.header.nodes[place.node]), materials: model.materials, name: "prop:\(id)") else { return }
            let lies = now.carried(from: home, foot: place.held.footPoint)
            prop.orientation = lies.turn
            prop.position = lies.foot
            holder.addChild(prop)
            lifted.append(prop)
            loose[id] = prop
        } catch {
            say("could not lift \(id) out of \(file.header.nodes[place.node].name): \(error)")
        }
    }

    /// The game's own props `ids`, drawn inside the mesh of the scenery's node `node`: their
    /// triangles leave that mesh (built once more without them) and stand at each one's foot as a
    /// model of its own, on the mesh's materials. Empty when the mesh cannot be built.
    private func lift(_ ids: [String], from node: Int) -> [String: Entity] {
        if let trees = treesNodes, trees.nodes.contains(node) { return liftTrees(ids, from: node) }
        guard let file = sceneryFile, let holder = holders[node], var model = holder.components[ModelComponent.self] else { return [:] }
        let source = file.header.nodes[node]
        do {
            var models: [String: Entity] = [:]
            for id in ids {
                guard let place = held.standing(id), place.node == node,
                      let prop = try FCMeshBuilder.entity(for: file.pieces(of: place.held, in: source), materials: model.materials, name: "prop:\(id)") else { continue }
                prop.position = place.held.footPoint
                models[id] = prop
            }
            guard !models.isEmpty else { return [:] }
            let rest = try FCMeshBuilder.mesh(for: source, in: file, without: held.gone(from: node, with: Array(models.keys)))
            if holderRest[node] == nil { holderRest[node] = model.mesh }
            model.mesh = rest
            holder.components.set(model)
            for (id, prop) in models {
                held.knock(id)
                holder.addChild(prop)
                lifted.append(prop)
            }
            return models
        } catch {
            say("could not lift \(ids.joined(separator: ", ")) out of \(source.name): \(error)")
            return [:]
        }
    }

    /// The stretches of trees node `node` left out: those of the trees knocked out of it, and of the
    /// trees drawn near now (NearTreesView, GroveTreesView), whose far cards it does not draw.
    private func treesWithout(_ node: Int) -> [Int: [[Int]]] {
        TreeRows.without(node, held: held, near: (nearTrees?.drawn ?? []).union(groveTrees?.drawn ?? []))
    }

    /// The trees nodes that hold the trees `ids`, their triangles again for what is out of them now.
    private func refreshTrees(_ ids: Set<String>) {
        guard let trees = treesNodes else { return }
        var nodes: Set<Int> = []
        for id in ids { if let node = held.places[id]?.node, trees.nodes.contains(node) { nodes.insert(node) } }
        for node in nodes.sorted() where trees.isMade(node) { trees.refresh(node, without: treesWithout(node)) }
    }

    /// The street trees `ids` knocked over out of trees node `node`: each falls in the model the eye
    /// sees it in now, as the game draws a knocked tree at its level (its far cards when it has no
    /// near model), and its triangles leave the node in place.
    private func liftTrees(_ ids: [String], from node: Int) -> [String: Entity] {
        guard let file = sceneryFile, let holder = holders[node] else { return [:] }
        let source = file.header.nodes[node]
        var models: [String: Entity] = [:]
        var changed: Set<String> = []
        for id in ids {
            guard let place = held.standing(id), place.node == node else { continue }
            var prop = nearTrees?.model(of: id, foot: place.held.footPoint)
            if prop == nil, let materials = holder.components[ModelComponent.self]?.materials {
                do {
                    prop = try FCMeshBuilder.entity(for: file.pieces(of: place.held, in: source), materials: materials, name: "prop:\(id)")
                } catch {
                    say("could not lift \(id) out of \(source.name): \(error)")
                }
            }
            guard let prop else { continue }
            prop.position = place.held.footPoint
            held.knock(id)
            changed.insert(id)
            if let near = nearTrees { changed.formUnion(near.knock(id)) }
            holder.addChild(prop)
            lifted.append(prop)
            models[id] = prop
        }
        if !changed.isEmpty { refreshTrees(changed) }
        return models
    }

    /// Every prop knocked out of the scenery stands in it again (a new drive).
    private func standScenery() {
        runClub?.standAll()
        spill?.clear()
        getawayThings?.clear()
        finishConfetti?.clear()
        for e in lifted { e.removeFromParent() }
        lifted.removeAll()
        loose.removeAll()
        // (and no kerb car is whole: the drive says its choice again as it begins)
        kerbWhole?.hideAll()
        kerbWholeView.clear()
        // (and none is left out: the drive says again what its clearways leave out)
        kerbClear.clear()
        for (node, mesh) in holderRest {
            guard let holder = holders[node], var model = holder.components[ModelComponent.self] else { continue }
            model.mesh = mesh
            holder.components.set(model)
        }
        holderRest.removeAll()
        held.standAll()
        // (the street trees stand again: picked afresh at the next frame, their far cards back in their nodes but for those near)
        nearTrees?.standAll()
        groveTrees?.again()
        if let trees = treesNodes { for node in trees.madeNodes { trees.refresh(node, without: treesWithout(node)) } }
        // (and those made without some props are made whole again)
        for node in madeWithout { sceneryStream?.remake(node) }
        madeWithout.removeAll()
    }

    /// The nodes of a file under its chunks (the top nodes `isChunk` names): those a ChunkStream makes and drops.
    private static func underChunk(_ file: FCMeshFile, isChunk: (String) -> Bool) -> (Int) -> Bool {
        let nodes = file.header.nodes
        var top = Array(repeating: -1, count: nodes.count)
        for i in nodes.indices {
            var at = i, steps = 0
            while nodes[at].parent >= 0, nodes[at].parent < nodes.count, steps < nodes.count { at = nodes[at].parent; steps += 1 }
            top[i] = at
        }
        let chunks = Set(nodes.indices.filter { nodes[$0].parent < 0 && isChunk(nodes[$0].name) })
        return { i in chunks.contains(top[i]) }
    }

    /// The buildings' relief of the chunks near the cab, the rest left out: the game details the
    /// nearest 36 buildings within 140 m of its camera (building-character.ts), and a chunk within
    /// the relief's nearM of the cab holds every facade that near (SceneryManifest.relief).
    private func showRelief(x: Double, z: Double) {
        guard let near = reliefNear else { return }
        let shown = near.visible(x: x, z: z)
        for i in relief.indices where i < shown.count {
            let on = shown[i]
            if relief[i].isEnabled != on { relief[i].isEnabled = on }
        }
    }

    /// Every stream's chunks shown and made round (x, z) at once (a drive's start).
    private func primeStreams(x: Double, z: Double) {
        let started = Date()
        for stream in streams { stream?.buildAll(x: x, z: z) }
        streamsPrimed = true
        let made = streams.compactMap { $0?.made }
        say("made the scenery and the city round the cab: \(made.reduce(0) { $0 + $1.nodes }) models, \(made.reduce(0) { $0 + $1.triangles }) triangles in \(String(format: "%.2f", Date().timeIntervalSince(started))) s")
    }

    /// A model made after the scene loaded, lit from the sky as the rest are.
    private func lightOne(_ entity: Entity) {
        guard let light = skyLight else { return }
        entity.components.set(ImageBasedLightReceiverComponent(imageBasedLight: light))
    }

    private func animateFalls(dt: Double) {
        guard !falls.isEmpty else { return }
        for i in falls.indices where falls[i].t < 1 {
            // (the game's own falls: a prop's is PropFall, from src/render/street-detail.ts; a lamp
            // post's is LampFall, from waterfront/falling-lamps.js)
            let lamp = falls[i].lamp
            falls[i].t = min(1, falls[i].t + Float(dt / (lamp ? LampFall.seconds : PropFall.seconds)))
            let angle = lamp ? LampFall.angle(Double(falls[i].t)) : PropFall.angle(Double(falls[i].t))
            falls[i].entity.orientation = simd_quatf(angle: Float(angle), axis: falls[i].axis) * falls[i].rest
        }
    }

    /// The rider's door at the frame's fraction (0 shut ... 1 open), as the game's vehicle.js turns it.
    private func swingDoor(_ fraction: Double) {
        guard let d = cabDoor else { return }
        var t = d.rest
        t.rotation = d.rest.rotation * d.door.turn(at: fraction.isFinite ? fraction : 0)
        d.entity.transform = t
    }

    /// The cab drawn or not as the game draws it (main.js `cab.setVisible(crash.visible)`): gone in
    /// the burst when it goes into the bay, and flashing three times once it is put back ashore,
    /// unless the device asks for flashing lights to be dimmed (Dim Flashing Lights): then it is
    /// simply there again.
    private func showCab(_ frame: DriveFrame) {
        var hidden = frame.cabHidden
        if hidden, frame.waterPhase == .ashore, Self.dimFlashingLights { hidden = false }
        if let cabModel, cabModel.isEnabled == hidden {
            cabModel.isEnabled = !hidden
            cabRider?.root.isEnabled = !hidden
        }
    }

    /// The device's Dim Flashing Lights setting.
    private static var dimFlashingLights: Bool {
        #if canImport(MediaAccessibility)
        MADimFlashingLightsEnabled()
        #else
        false
        #endif
    }

    private func poseCab(_ pose: DrivePose, dt: Double) {
        let steer = Float(pose[.steer])
        if let s = steeringWheel {
            var t = s.rest
            t.rotation = s.rest.rotation * simd_quatf(angle: s.radPerSteer * steer, axis: SIMD3(0, 0, 1))
            s.entity.transform = t
        }
        let maxTurn = Float(manifest?.cab.steeringWheel?.maxTurnRad ?? 0.45)
        for i in wheels.indices {
            wheels[i].spin += Float(pose[.speed] * dt) / max(wheels[i].radius, 0.1)
            var t = wheels[i].rest
            let yaw = wheels[i].steer ? simd_quatf(angle: -steer * maxTurn, axis: SIMD3(0, 1, 0)) : simd_quatf(angle: 0, axis: SIMD3(0, 1, 0))
            t.rotation = yaw * wheels[i].rest.rotation * simd_quatf(angle: -wheels[i].spin, axis: SIMD3(1, 0, 0))
            wheels[i].entity.transform = t
        }
    }
}

func translationMatrix(_ p: SIMD3<Float>) -> simd_float4x4 {
    var m = matrix_identity_float4x4
    m.columns.3 = SIMD4(p, 1)
    return m
}

extension Entity {
    /// Every model entity at or under this one.
    func forEachModel(_ body: (ModelEntity) -> Void) {
        if let model = self as? ModelEntity { body(model) }
        for child in children { child.forEachModel(body) }
    }
    /// Every entity at or under this one that has a model but is not a model entity (a stream's made models).
    func forEachModelled(_ body: (Entity) -> Void) {
        if !(self is ModelEntity), components.has(ModelComponent.self) { body(self) }
        for child in children { child.forEachModelled(body) }
    }
}

/// One line to stderr (unbuffered, so `simctl launch --stderr` sees it at once) and the unified log.
func say(_ line: String) {
    FileHandle.standardError.write(Data("FogCityVision: \(line)\n".utf8))
}
