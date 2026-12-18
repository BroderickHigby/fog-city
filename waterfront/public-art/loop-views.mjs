import { LOOP_WORKS } from './loop-catalog.mjs';
import { makeRoute } from '../route.mjs';

// Survey viewpoints pair each work with a nearby DataSF driving street.
// The park entrances keep taxis off JFK Promenade and Sunset Dunes.
const views = [
  ["attempted-murder", "c9767000", 145, [-4728, 75.69, 2583.22], [-4730.66, 74.81, 2576.1], 48],
  ["tires-to-totems", "c7826201", 35, [-5564.46, 78.57, 2733.01], [-5565.76, 77.55, 2718.71], 53],
  ["the-jax", "c9008000", 0, [-5743.46, 76.71, 2672.96], [-5733.49, 75.9, 2662.86], 48],
  ["smile", "c394000", 88, [-6306.23, 74.83, 2554.8], [-6306.93, 74.15, 2546.2], 48],
  ["kind", "c12011000", 0, [-6406.29, 75.53, 2548.05], [-6407.09, 74.88, 2539.85], 47],
  ["marine-layer", "c9006000", 346, [-8423.27, 58.8, 3073.4], [-8428.39, 57.23, 3067.5], 48],
  ["naga", "c10272201", 181, [-7402.0,83.6,2696.0], [-7417.9,81.1,2670.0], 55],
  ["rock-spinner", "c8229000", 97, [-10165.09, 10.43, 4322.54], [-10171.87, 9.84, 4324.27], 48],
  ["seed-of-self", "c12953000", 15, [-5229.22, 80.68, 2662.54], [-5229.06, 79.8, 2654.73], 48],
  ["axis-mundi", "c6823000", 15, [-3619.18, 80.13, 2138.42], [-3623, 78.87, 2128.28], 48],
  ["octavius", "c13501000", 79, [-9911.73, 10.77, 6590.62], [-9921.67, 9.93, 6590.52], 48],
  ["whispers-of-waste", "c7255000", 20, [1593.48, 8.01, 6998.6], [1597.69, 6.82, 6989.2], 48],
  ["launch-intention", "c8702201", 89, [-3576.1, 6.45, -1127.7], [-3586.53, 5.48, -1132.9], 48],
  ["unsafe-to-swim", "c8387201", 63, [-10251.22, 10.12, 3467.54], [-10252.9, 9.42, 3460.75], 48],
  ["desert-shark", "c12466000", 32, [-1944.1, 5.5, -1436.7], [-1934.51, 4.7, -1444.92], 43],
  ["pulse-portal", "c12556202", 360, [-665, 6.26, -899.48], [-659.43, 5.31, -905.46], 48],
  ["got-framed", "c12554201", 259, [-272.8, 4.95, -353.45], [-266.15, 4.86, -358.04], 50],
  ["coralee", "c12553201", 354, [-92.8, 4.73, -98.4], [-85.71, 4.05, -103.46], 47],
  ["echoes", "c12553201", 67, [96.4, 7.8, 119.4], [110.98, 7.1, 103.22], 52],
  ["corpus", "c12552201", 156, [152.44, 5.92, 215.35], [158.61, 4.72, 207], 48],
  ["hope-peace", "c12549201", 37, [540.16, 5.3, 902.47], [549.06, 3.58, 900.04], 48],
  ["atabeys-treasure", "c12547201", 191, [512.37, 5.89, 1343.78], [520.77, 5.28, 1341.73], 47],
  ["measure-of-air", "c12532002", 53, [638.88, 4.12, 2642.66], [636.78, 3.8, 2634.96], 44],
  ["louis", "c12532004", 187, [700.6, 6.51, 2922.27], [708.13, 5.61, 2920.21], 48],
  ["runaway-machine", "c7167000", 130, [549.82, 6.48, 3731.35], [548.07, 6.23, 3724.15], 44],
  ["bloom", "c3692101", 692, [1503.57, 7.61, 6146.09], [1512.26, 6.6, 6146.77], 48],
  ["individuality", "c7172000", 69, [596.59, 9.22, 4514.88], [603.32, 8.46, 4512.96], 48],
  ["lips", "c2951000", 3, [519.1,6.0,1754.4], [526.50,5.05,1751.22], 44],
  ["newclear-neural", "c15166000", 148, [643.76, 6.02, 5424.43], [643.39, 5.89, 5414.33], 45],
];

export const LOOP_VIEWS = Object.fromEntries(views.map(([id, streetEdge, station, eye, target, fov]) => {
  const {title, artist, site} = LOOP_WORKS.find(w=>w.id===id);
  return [id,{name:title,place:artist+' · '+site,start:id,streetEdge,station,eye,target,fov,streamFromEye:true}];
}));

export function artStreetStart(roads,sight) {
  if (!sight?.streetEdge) return null;
  const edge=roads.edges.find(e=>e.id===sight.streetEdge);
  if (!edge) return null;
  const points = sight.reverseStreet && !edge.oneway ? [...edge.points].reverse() : edge.points;
  const route=makeRoute({edges:[{...edge,points,width:edge.widthM}],districts:[{s:0,name:edge.name}]});
  const margin=Math.min(7,route.length/3);
  return {name:edge.name,route,s:Math.max(margin,Math.min(sight.station,route.length-margin))};
}
