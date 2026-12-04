import stationId from './station-id.mp3?url';
import dashboard from './dashboard.mp3?url';
import fogLine from './fog-line.mp3?url';
import requestLine from './request-line.mp3?url';
import nightOwl from './night-owl.mp3?url';
import signal from './signal.mp3?url';
import parking from './parking.mp3?url';
import backup from './backup.mp3?url';
import burrito from './burrito.mp3?url';
import text from './text.mp3?url';
import coffee from './coffee.mp3?url';
import chorus from './chorus.mp3?url';
import meter from './meter.mp3?url';
import blinker from './blinker.mp3?url';
import breakfast from './breakfast.mp3?url';
import cashmere from './cashmere.mp3?url';
import mug from './mug.mp3?url';
import aux from './aux.mp3?url';
import benchWarmup from './bench-warmup.mp3?url';
import bridgePaint from './bridge-paint.mp3?url';
import grade from './grade.mp3?url';
import wharfSeal from './wharf-seal.mp3?url';
import launchIntention from './launch-intention.mp3?url';
import coralee from './coralee.mp3?url';
import gotFramed from './got-framed.mp3?url';
import promenadeRibbon from './promenade-ribbon.mp3?url';
import cupidsSpan from './cupids-span.mp3?url';
import attemptedMurder from './attempted-murder.mp3?url';
import tiresToTotems from './tires-to-totems.mp3?url';
import theJax from './the-jax.mp3?url';
import smile from './smile.mp3?url';
import kind from './kind.mp3?url';
import marineLayer from './marine-layer.mp3?url';
import naga from './naga.mp3?url';
import rockSpinner from './rock-spinner.mp3?url';
import seedOfSelf from './seed-of-self.mp3?url';
import axisMundi from './axis-mundi.mp3?url';
import octavius from './octavius.mp3?url';
import whispersOfWaste from './whispers-of-waste.mp3?url';
import unsafeToSwim from './unsafe-to-swim.mp3?url';
import desertShark from './desert-shark.mp3?url';
import pulsePortal from './pulse-portal.mp3?url';
import echoes from './echoes.mp3?url';
import corpus from './corpus.mp3?url';
import hopePeace from './hope-peace.mp3?url';
import atabeysTreasure from './atabeys-treasure.mp3?url';
import measureOfAir from './measure-of-air.mp3?url';
import louis from './louis.mp3?url';
import runawayMachine from './runaway-machine.mp3?url';
import bloom from './bloom.mp3?url';
import individuality from './individuality.mp3?url';
import lips from './lips.mp3?url';
import newclearNeural from './newclear-neural.mp3?url';

import yCombinator from './y-combinator.mp3?url';
import rhSanFrancisco from './rh-san-francisco.mp3?url';
import corgiCafe from './corgi-cafe.mp3?url';
import capitalOneCafe from './capital-one-cafe.mp3?url';

export const HOST_CLIPS = Object.freeze({
  'y-combinator': { kind: 'place', url: yCombinator, seconds: 5.29, label: "Slipway Accelerator" },
  'rh-san-francisco': { kind: 'place', url: rhSanFrancisco, seconds: 5.02, label: "Halyard House" },
  'corgi-cafe': { kind: 'place', url: corgiCafe, seconds: 4.82, label: "Lapdog Cafe" },
  'capital-one-cafe': { kind: 'place', url: capitalOneCafe, seconds: 6.34, label: "Fogbank Café" },

  'station-id': { kind: 'station', url: stationId, seconds: 3.91, label: "Studio microphone" },
  'dashboard': { kind: 'station', url: dashboard, seconds: 5.89, label: "The back seat" },
  'fog-line': { kind: 'station', url: fogLine, seconds: 4.64, label: "The weather desk" },
  'request-line': { kind: 'station', url: requestLine, seconds: 5.67, label: "Requests" },
  'night-owl': { kind: 'station', url: nightOwl, seconds: 6.50, label: "The day shift" },
  'signal': { kind: 'station', url: signal, seconds: 4.66, label: "Studio door" },
  'parking': { kind: 'station', url: parking, seconds: 6.06, label: "Parallel parking" },
  'backup': { kind: 'station', url: backup, seconds: 4.96, label: "Parking spotter" },
  'burrito': { kind: 'station', url: burrito, seconds: 4.60, label: "Precious cargo" },
  'text': { kind: 'station', url: text, seconds: 6.30, label: "The listener line" },
  'coffee': { kind: 'station', url: coffee, seconds: 4.34, label: "Cup holder" },
  'chorus': { kind: 'station', url: chorus, seconds: 5.25, label: "Passenger request" },
  'meter': { kind: 'station', url: meter, seconds: 5.32, label: "A fare to remember" },
  'blinker': { kind: 'station', url: blinker, seconds: 4.69, label: "Friendly traffic" },
  'breakfast': { kind: 'station', url: breakfast, seconds: 5.15, label: "Ferry breakfast" },
  'cashmere': { kind: 'station', url: cashmere, seconds: 4.00, label: "Marina fashion" },
  'mug': { kind: 'station', url: mug, seconds: 4.97, label: "The communal kitchen" },
  'aux': { kind: 'station', url: aux, seconds: 5.25, label: "Guest DJ" },
  'bench-warmup': { kind: 'art', url: benchWarmup, seconds: 5.74, label: "Fogline Run Club" },
  'bridge-paint': { kind: 'art', url: bridgePaint, seconds: 5.73, label: "The Golden Gate" },
  'grade': { kind: 'art', url: grade, seconds: 5.10, label: "The hill start" },
  'wharf-seal': { kind: 'art', url: wharfSeal, seconds: 6.08, label: "Wharf listener" },
  'launch-intention': { kind: 'art', url: launchIntention, seconds: 9.01, label: "Launch Intention · Marina Green" },
  'coralee': { kind: 'art', url: coralee, seconds: 6.77, label: "Coralee · Pier Half" },
  'got-framed': { kind: 'art', url: gotFramed, seconds: 6.55, label: "Got Framed · Pier Seven" },
  'promenade-ribbon': { kind: 'art', url: promenadeRibbon, seconds: 6.31, label: "Promenade Ribbon · Embarcadero" },
  'cupids-span': { kind: 'art', url: cupidsSpan, seconds: 6.92, label: "Cupid’s Span · Rincon Park" },
  'attempted-murder': { kind: 'art', url: attemptedMurder, seconds: 7.52, label: "An Attempted Murder" },
  'tires-to-totems': { kind: 'art', url: tiresToTotems, seconds: 8.31, label: "Le Retour des Soleils + From Tires To Totems" },
  'the-jax': { kind: 'art', url: theJax, seconds: 6.41, label: "Where's the Ball? The Jax" },
  'smile': { kind: 'art', url: smile, seconds: 6.12, label: "SMiLE" },
  'kind': { kind: 'art', url: kind, seconds: 5.85, label: "KiND" },
  'marine-layer': { kind: 'art', url: marineLayer, seconds: 7.86, label: "Marine Layer" },
  'naga': { kind: 'art', url: naga, seconds: 7.67, label: "Naga" },
  'rock-spinner': { kind: 'art', url: rockSpinner, seconds: 6.13, label: "Rock Spinner" },
  'seed-of-self': { kind: 'art', url: seedOfSelf, seconds: 8.50, label: "Seed of Self" },
  'axis-mundi': { kind: 'art', url: axisMundi, seconds: 7.29, label: "AXIS MUNDI" },
  'octavius': { kind: 'art', url: octavius, seconds: 7.93, label: "Octavius" },
  'whispers-of-waste': { kind: 'art', url: whispersOfWaste, seconds: 7.16, label: "Whispers of Waste" },
  'unsafe-to-swim': { kind: 'art', url: unsafeToSwim, seconds: 7.85, label: "Unsafe to Swim" },
  'desert-shark': { kind: 'art', url: desertShark, seconds: 6.79, label: "Desert Shark" },
  'pulse-portal': { kind: 'art', url: pulsePortal, seconds: 6.41, label: "Pulse Portal" },
  'echoes': { kind: 'art', url: echoes, seconds: 6.24, label: "Echoes – A Voice from Uncharted Waters" },
  'corpus': { kind: 'art', url: corpus, seconds: 7.80, label: "Corpus" },
  'hope-peace': { kind: 'art', url: hopePeace, seconds: 6.77, label: "Hope/Peace" },
  'atabeys-treasure': { kind: 'art', url: atabeysTreasure, seconds: 7.56, label: "Atabey's Treasure" },
  'measure-of-air': { kind: 'art', url: measureOfAir, seconds: 8.15, label: "The Measure of Air" },
  'louis': { kind: 'art', url: louis, seconds: 6.64, label: "Louis" },
  'runaway-machine': { kind: 'art', url: runawayMachine, seconds: 6.32, label: "Dr. Fisherian's Runaway Machine" },
  'bloom': { kind: 'art', url: bloom, seconds: 7.13, label: "Bloom" },
  'individuality': { kind: 'art', url: individuality, seconds: 7.11, label: "Individuality n. 1" },
  'lips': { kind: 'art', url: lips, seconds: 7.30, label: "Lips" },
  'newclear-neural': { kind: 'art', url: newclearNeural, seconds: 8.36, label: "NewClear Neural" },
});

export default HOST_CLIPS;
