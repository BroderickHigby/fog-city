import Foundation
import simd

/// Runs a drive for the display, the game on a thread of its own.
///
/// An app's JavaScriptCore has no JIT on the headset, and a race tick is the game's whole race for
/// every car: milliseconds of work, sometimes a whole frame's worth. Run inside the frame that
/// draws it (`threaded: false`, DriveLoop.update), a slow tick holds the picture still, and in a
/// headset that is the whole street stopping for a moment around the player.
///
/// Threaded, the game's thread makes the drive's JavaScript context and runs it, one tick every
/// sixtieth of a second on its own clock, each tick stamped with the moment its state is for. The
/// display's thread keeps the last ticks and draws a little behind the newest one, at the pose
/// between the two ticks around that moment (DrivePose.between: the mix the web game itself draws
/// with), so a tick that takes long to work out is not seen as long as it arrives within that
/// margin. The margin follows how long after their time ticks have come lately: what they cost
/// and how late the thread woke for them (`lagRange`). The rig, the vignette and the fade
/// (DrivePresenter) stay on the display's thread, at the display's rate.
///
/// Which thread touches what: the loop and its JavaScript context belong to the game's thread
/// (`sync` asks it something between two ticks); everything public here is for the display's
/// thread; the two meet only under `lock`.
public final class DriveRunner: @unchecked Sendable {
    /// The game's thread at work, read by `takeStats()` for the app's log lines and the tests.
    public struct Stats: Equatable {
        /// Ticks run since the last reading, and what one cost to work out (milliseconds).
        public var ticks = 0
        public var tickMedian = 0.0
        public var tickP95 = 0.0
        public var tickWorst = 0.0
        /// Frames drawn since the last reading, and how many of them had no newer tick to draw
        /// toward while the game was running (the picture held still for that frame).
        public var frames = 0
        public var starved = 0
        /// How far behind the newest tick's moment the display draws now (milliseconds).
        public var lag = 0.0
        /// The longest a tick came after the moment it was planned to start (milliseconds): what it
        /// cost and how late the game's thread woke for it, together. The margin follows this.
        public var late = 0.0
        /// Times the game waited because no frame was being drawn (`stallAfter`), and times its
        /// thread came so late that it dropped the time instead of chasing it (`dropAfter`).
        public var stalls = 0
        public var drops = 0
    }

    /// The display draws this far behind the newest tick's moment (seconds): 1.25 times the longest
    /// any of the last five seconds' ticks came after its planned start, and 2 ms, kept within this range.
    public static let lagRange: ClosedRange<Double> = 0.004...(2.0 / 60)
    /// No frame asked for this long (the app is out of sight, the display's thread is stuck): the
    /// game waits, so it never runs on unseen for longer than this.
    public static let stallAfter: Double = 0.1
    /// The game's thread this many ticks late drops the time instead of chasing it.
    public static let dropAfter: Double = 3

    public let threaded: Bool

    // The display's view of the drive, as of the newest tick.
    /// The race on now, or nil in a free drive.
    public private(set) var race: RaceInfo?
    /// How the race ended, from the line until the next start.
    public private(set) var result: RaceResult?
    /// A stake race's result card, from the line until the next start (DriveLoop.card).
    public private(set) var card: RaceCard?
    /// Stake races left after Go, and what they cost, until the next start (DriveLoop.forfeit).
    public private(set) var forfeitLost: Int = 0
    public private(set) var forfeitCents: Double = 0
    /// The taxi shift on now (DriveCore.shift: its numbers and the stop's mark style), or nil.
    public private(set) var shift: ShiftInfo?
    /// How the taxi shift ended, from its end until the next start (DriveLoop.shiftSummary).
    public private(set) var shiftSummary: FareHUD.Summary?
    /// What the device keeps between races and shifts (DriveLoop.kept).
    public private(set) var kept: [String: String] = [:]
    public private(set) var plan: DrivePlan = .cruise
    /// Seconds the drive has run (DriveLoop.time).
    public private(set) var time: Double = 0
    /// The race's other cars at the newest tick (to place them when a race is set up).
    public private(set) var rivals: [DrivePose] = []

    public var calibration: RigCalibration {
        get { presenter.calibration }
        set { presenter.calibration = newValue }
    }
    public var recentered: Bool { presenter.recentered }

    /// One tick of the game's thread, as the display's thread gets it.
    private struct Tick {
        var step: DriveLoop.Step
        /// The moment this tick's state is for, on the runner's clock.
        var due: Double
        /// Not to be drawn as a move from the tick before: a restart, a put-back, or time dropped.
        var cut: Bool
        /// Seconds the tick took to work out.
        var cost: Double
        /// Seconds from the moment it was planned to start until it was worked out.
        var late: Double
        var race: RaceInfo?
        var result: RaceResult?
        var card: RaceCard?
        var forfeitLost: Int
        var forfeitCents: Double
        var shift: ShiftInfo?
        var shiftSummary: FareHUD.Summary?
        var kept: [String: String]
        var plan: DrivePlan
        var time: Double
        /// The driver's eye in the cab (the rig's, from the loop).
        var eye: SIMD3<Double>
    }

    private final class Box<T> { var value: T? }

    private let clock: @Sendable () -> Double
    private var presenter = DrivePresenter(eye: SIMD3<Double>(0, 0, 0))
    /// The game's thread's own once it runs; the caller's when not threaded.
    private var loop: DriveLoop?

    // Shared by the two threads, under `lock`.
    private let lock = NSLock()
    private var alive = true
    /// The display has asked for its first frame (the game does not run ahead of it).
    private var begun = false
    private var inputs = DriveLoop.Inputs()
    private var pending: [DriveCommand] = []
    private var lastFrameAt: Double = 0
    private var ready: [Tick] = []
    private var jobs: [(DriveLoop) -> Void] = []
    private var failure: Error?
    private var stalls = 0
    private var drops = 0
    private let finished = DispatchSemaphore(value: 0)
    private var joined = false

    // The display's thread only.
    private var buffer: [Tick] = []
    private var lag: Double = 1.0 / 60
    private var recent: [Double] = []
    private var costs: [Double] = []
    private var lateWorst = 0.0
    private var frames = 0
    private var starved = 0

    /// `make` builds the drive: on the game's thread when threaded (the JavaScript context then
    /// belongs to that thread, and JavaScriptCore's own housekeeping with it), else here.
    public init(threaded: Bool, clock: @escaping @Sendable () -> Double = { ProcessInfo.processInfo.systemUptime },
                make: @escaping @Sendable () throws -> DriveLoop) throws {
        self.threaded = threaded
        self.clock = clock
        lastFrameAt = clock()
        if threaded {
            let started = DispatchSemaphore(value: 0)
            let thread = Thread { [self] in
                run(make: make, started: started)
                finished.signal()
            }
            thread.name = "Fog City drive"
            thread.qualityOfService = .userInteractive
            // (the game's code recurses on this stack, and the main thread's is the size it was written for)
            thread.stackSize = 8 << 20
            thread.start()
            started.wait()
            lock.lock()
            let failed = failure
            let standing = ready
            ready.removeAll()
            lock.unlock()
            if let failed {
                finished.wait()
                joined = true
                throw failed
            }
            buffer = standing
        } else {
            let loop = try make()
            self.loop = loop
            buffer = [snapshot(loop, loop.standing(), due: clock(), cut: true, cost: 0)]
        }
        presenter = DrivePresenter(eye: buffer[0].eye)
        adopt(buffer[0])
    }

    deinit { stop() }

    /// End the game's thread (the drive is over). Frames asked for after it show the drive as it stood.
    public func stop() {
        guard threaded else { return }
        lock.lock()
        alive = false
        lock.unlock()
        if !joined {
            finished.wait()
            joined = true
        }
    }

    /// Ask the drive something between two ticks and wait for the answer (for setting up: it holds
    /// the caller until the game's thread is free, up to a tick).
    public func sync<T>(_ body: @escaping @Sendable (DriveLoop) -> T) -> T? {
        guard threaded else { return loop.map(body) }
        let box = Box<T>()
        let done = DispatchSemaphore(value: 0)
        lock.lock()
        let running = alive
        if running { jobs.append { loop in box.value = body(loop); done.signal() } }
        lock.unlock()
        guard running else { return nil }
        done.wait()
        return box.value
    }

    // MARK: the game's thread

    private func snapshot(_ loop: DriveLoop, _ step: DriveLoop.Step, due: Double, cut: Bool, cost: Double, late: Double = 0) -> Tick {
        Tick(step: step, due: due, cut: cut || step.restarted || step.events.contains { $0.type == "recover" }, cost: cost, late: late,
             race: loop.core.race, result: loop.result, card: loop.card, forfeitLost: loop.forfeit?.lost ?? 0, forfeitCents: loop.forfeit?.cents ?? 0, shift: loop.core.shift, shiftSummary: loop.shiftSummary, kept: loop.kept, plan: loop.plan, time: loop.time, eye: loop.presenter.rig.eye)
    }

    private func run(make: () throws -> DriveLoop, started: DispatchSemaphore) {
        let loop: DriveLoop
        do {
            loop = try make()
        } catch {
            lock.lock()
            failure = error
            lock.unlock()
            started.signal()
            return
        }
        self.loop = loop
        let dt = loop.core.info.dt
        var planned = clock()
        lock.lock()
        ready.append(snapshot(loop, loop.standing(), due: planned, cut: true, cost: 0))
        lock.unlock()
        started.signal()
        var idleSince: Double?
        var cutNext = false
        while true {
            lock.lock()
            let alive = self.alive
            let begun = self.begun
            let seen = lastFrameAt
            let asked = jobs
            jobs.removeAll()
            lock.unlock()
            // (this thread drains no pool of its own: each piece of the game's work drains what it made, DriveCore.invoke)
            for job in asked { autoreleasepool { job(loop) } }
            guard alive else { return }
            guard begun else {
                Thread.sleep(forTimeInterval: dt / 2)
                planned = clock()
                cutNext = true
                continue
            }
            let now = clock()
            if now - seen > DriveRunner.stallAfter {
                // No frame is being drawn: the game waits where it is.
                if idleSince == nil {
                    idleSince = seen
                    lock.lock()
                    stalls += 1
                    lock.unlock()
                }
                Thread.sleep(forTimeInterval: dt / 2)
                continue
            }
            if idleSince == nil, now < planned {
                wait(min(planned - now, dt))
                continue
            }
            var cut = cutNext, away = false, dropped = false
            cutNext = false
            if let since = idleSince {
                // The frames are back: from now, and a race counts in again if they were gone for long.
                away = now - since > DriveLoop.awayAfter
                idleSince = nil
                planned = now
                cut = true
            } else if now - planned > DriveRunner.dropAfter * dt {
                planned = now
                cut = true
                dropped = true
            }
            lock.lock()
            let inputs = self.inputs
            let commands = pending
            pending.removeAll()
            if dropped { drops += 1 }
            lock.unlock()
            let step = autoreleasepool { loop.advance(dt: dt, inputs: inputs, commands: commands, pace: .tick(away: away)) }
            let ended = clock()
            let tick = snapshot(loop, step, due: planned + dt, cut: cut, cost: ended - now, late: ended - planned)
            lock.lock()
            ready.append(tick)
            lock.unlock()
            planned += dt
        }
    }

    /// Wait on the game's thread with its run loop running: JavaScriptCore schedules its garbage
    /// collection on the run loop of the thread that made the context, which is this one, so the
    /// collecting falls between two ticks. (A run loop with nothing scheduled returns at once.)
    private func wait(_ seconds: Double) {
        let until = clock() + seconds
        if CFRunLoopRunInMode(CFRunLoopMode.defaultMode, seconds, false) != .timedOut {
            let left = until - clock()
            if left > 0 { Thread.sleep(forTimeInterval: left) }
        }
    }

    // MARK: the display's thread

    private func adopt(_ tick: Tick) {
        race = tick.race
        result = tick.result
        card = tick.card
        forfeitLost = tick.forfeitLost
        forfeitCents = tick.forfeitCents
        shift = tick.shift
        shiftSummary = tick.shiftSummary
        kept = tick.kept
        plan = tick.plan
        time = tick.time
        rivals = tick.step.rivals
    }

    /// One drawn frame of `rawDt` seconds: hands the game the controls and what the player asked
    /// for, and returns what to draw now.
    public func frame(dt rawDt: Double, inputs: DriveLoop.Inputs, commands: [DriveCommand] = []) -> DriveLoop.Output {
        let dt = min(max(rawDt, 0), 0.1)
        let recenter = commands.contains(.recenter)
        frames += 1
        guard threaded else {
            guard let loop else { return presenter.present(buffer[0].step, dt: dt, inputs: inputs, recenter: recenter) }
            let began = clock()
            let step = loop.advance(dt: rawDt, inputs: inputs, commands: commands)
            let ended = clock()
            for _ in 0..<step.ticks { costs.append((ended - began) / Double(step.ticks)) }
            buffer[0] = snapshot(loop, step, due: ended, cut: false, cost: 0)
            adopt(buffer[0])
            return presenter.present(step, dt: dt, inputs: inputs, recenter: recenter)
        }
        let now = clock()
        lock.lock()
        self.inputs = inputs
        for command in commands where command != .recenter { pending.append(command) }
        lastFrameAt = now
        begun = true
        let fresh = ready
        ready.removeAll(keepingCapacity: true)
        lock.unlock()

        // What the new ticks say once: their events and lines, a restart, a change of phase.
        var events: [DriveEvent] = [], spoken: [String] = [], marks: [[Double]] = [], raceFx: [RaceFx] = []
        var soil: [Double]?
        var loopCues = LoopCues()
        var ticks = 0, restarted = false, phaseChanged = false, askedRecover = false
        var radio: BayFm.Frame?, hud: DriveHUD?
        var mapSheet: StreetMapSheet?
        for tick in fresh {
            events += tick.step.events
            if let sheet = tick.step.mapSheet { mapSheet = sheet }
            spoken += tick.step.spoken
            marks += tick.step.marks
            if let read = tick.step.soil { soil = read }
            raceFx += tick.step.raceFx
            loopCues.append(tick.step.loopCues)
            ticks += tick.step.ticks
            restarted = restarted || tick.step.restarted
            phaseChanged = phaseChanged || tick.step.phaseChanged
            askedRecover = askedRecover || tick.step.askedRecover
            if let more = tick.step.radio { radio = radio.map { $0.followed(by: more) } ?? more }
            if let fresher = tick.step.hud { hud = fresher }
            if tick.step.ticks > 0 {
                costs.append(tick.cost)
                recent.append(tick.late)
                lateWorst = max(lateWorst, tick.late)
            }
        }
        buffer += fresh
        if recent.count > 300 { recent.removeFirst(recent.count - 300) }
        let newest = buffer[buffer.count - 1]
        adopt(newest)

        // The margin: toward what the latest-come recent tick needs (a tick planned for one moment
        // and worked out `late` after it is there to draw toward when the display is that far
        // behind), widening quickly (a short slowing of the picture) and narrowing slowly.
        let want = min(max((recent.max() ?? 0) * 1.25 + 0.002, DriveRunner.lagRange.lowerBound), DriveRunner.lagRange.upperBound)
        lag += min(max(want - lag, -0.01 * dt), 0.25 * dt)
        let at = now - lag

        // The last tick whose moment has come, and the pose on the way to the one after it.
        var first = 0
        while first + 1 < buffer.count, buffer[first + 1].due <= at { first += 1 }
        if first > 0 { buffer.removeFirst(first) }
        let a = buffer[0]
        var shown = a.step
        if buffer.count > 1 {
            let b = buffer[1]
            if !b.cut, at > a.due, b.due > a.due {
                let t = (at - a.due) / (b.due - a.due)
                shown = b.step
                shown.pose = DrivePose.between(a.step.pose, b.step.pose, t)
                if a.step.rivals.count == b.step.rivals.count {
                    shown.rivals = zip(a.step.rivals, b.step.rivals).map { DrivePose.between($0, $1, t, mix: .rival) }
                }
                shown.traffic = TrafficPoses.between(a.step.traffic, b.step.traffic, t)
                shown.people = PeoplePoses.between(a.step.people, b.step.people, t)
                shown.animals = AnimalPoses.between(a.step.animals, b.step.animals, t)
                shown.near = NearPoses.between(a.step.near, b.step.near, t)
                shown.boarding = BoardingPose.between(a.step.boarding, b.step.boarding, t)
                shown.boats = BoatPoses.between(a.step.boats, b.step.boats, t)
                shown.airTaxis = AirTaxiPoses.between(a.step.airTaxis, b.step.airTaxis, t)
                shown.streetcars = StreetcarPose.between(a.step.streetcars, b.step.streetcars, t)
                shown.cableCars = CableCarPose.between(a.step.cableCars, b.step.cableCars, t)
                shown.wharfCars = WharfStreetcarPose.between(a.step.wharfCars, b.step.wharfCars, t)
                shown.getaway = GetawayThings.between(a.step.getaway, b.step.getaway, t)
                shown.map = StreetMapView.between(a.step.map, b.step.map, t)
                shown.ghost = GhostPose.between(a.step.ghost, b.step.ghost, t)
            }
        } else if a.step.ticks > 0, at > a.due + 0.0005 {
            starved += 1
        }
        let step = DriveLoop.Step(pose: shown.pose, frame: shown.frame, ticks: ticks, events: events, phase: newest.step.phase,
                                  phaseChanged: phaseChanged, restarted: restarted, radio: radio, hud: hud, rivals: shown.rivals,
                                  hold: newest.step.hold, spoken: spoken, askedRecover: askedRecover, traffic: shown.traffic, people: shown.people, animals: shown.animals, boats: shown.boats, airTaxis: shown.airTaxis, publicArt: shown.publicArt,
                                  fareMark: shown.fareMark, rivalLamps: shown.rivalLamps, streetcars: shown.streetcars, streetcarRiders: shown.streetcarRiders, ghost: shown.ghost,
                                  fans: shown.fans, fansRead: shown.fansRead, fanBodies: shown.fanBodies, near: shown.near, boarding: shown.boarding, marks: marks, soil: soil, raceFx: raceFx,
                                  parkLife: shown.parkLife, parkPoses: shown.parkPoses, crowdBodies: shown.crowdBodies, crowdHidden: shown.crowdHidden, parkRead: shown.parkRead, parkProps: shown.parkProps, parkBodyProps: shown.parkBodyProps, parkBodyFigures: shown.parkBodyFigures, kites: shown.kites, trailBikes: shown.trailBikes, trailKites: shown.trailKites,
                                cableCars: shown.cableCars, cableCrew: shown.cableCrew, map: shown.map, mapSheet: mapSheet, carVoice: newest.step.carVoice, nosVoice: newest.step.nosVoice, wharfCars: shown.wharfCars, getaway: shown.getaway, loopCues: loopCues)
        return presenter.present(step, dt: dt, inputs: inputs, recenter: recenter)
    }

    /// The game's thread at work since the last reading.
    public func takeStats() -> Stats {
        var stats = Stats()
        let sorted = costs.sorted()
        stats.ticks = sorted.count
        if !sorted.isEmpty {
            stats.tickMedian = sorted[sorted.count / 2] * 1000
            stats.tickP95 = sorted[min(sorted.count - 1, sorted.count * 95 / 100)] * 1000
            stats.tickWorst = sorted[sorted.count - 1] * 1000
        }
        stats.frames = frames
        stats.starved = starved
        stats.lag = threaded ? lag * 1000 : 0
        stats.late = lateWorst * 1000
        lock.lock()
        stats.stalls = stalls
        stats.drops = drops
        stalls = 0
        drops = 0
        lock.unlock()
        costs.removeAll(keepingCapacity: true)
        lateWorst = 0
        frames = 0
        starved = 0
        return stats
    }
}
