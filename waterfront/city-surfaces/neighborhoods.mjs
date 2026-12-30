// Interior turf at Levi's Plaza, traced inside the visible path edges of the USDA
// NAIP city mosaic. The smaller bed south of the meandering path is separate.
const plazaBeds=[
  [-722,-858,-713,-855,-706,-852,-702,-848,-695,-841,-687,-837,-682,-832,-679,-825,-678,-820,-679,-814,-678,-809,-675,-804,-673,-799,-672,-793,-672,-788,-674,-784,-677,-783,-682,-783,-688,-782,-694,-780,-697,-777,-700,-772,-700,-768,-703,-766,-711,-765,-714,-780,-716,-804,-720,-831],
  [-697,-765,-697,-769,-694,-774,-690,-777,-684,-778,-678,-779,-674,-781,-673,-779,-672,-775,-670,-771,-669,-768,-677,-768,-688,-766],
  [-665,-757,-664,-762,-661,-764,-655,-764,-640,-767,-625,-769,-622,-769,-623,-767,-631,-765,-649,-761],
  [-676,-823,-673,-822,-665,-816,-657,-809,-647,-799,-638,-789,-630,-778,-631,-773,-640,-771,-650,-769,-660,-768,-665,-769,-667,-773,-668,-778,-669,-784,-668,-790,-669,-800,-672,-804,-675,-810,-675,-817],
];
// (the same rows each time: the table is put together again when the whole city is in, and its lawns are not read twice)
const plazaLawns=plazaBeds.map((ring,i)=>({id:'levis-plaza-turf-'+i,kind:'lawn',rings:[ring]}));
export function addPlazaLawns(source){
  return {...source,grass:[...source.grass,...plazaLawns]};
}
// The downtown Market Street sidewalk is herringbone brick. Van Ness uses
// larger concrete panels along the rebuilt boulevard, from Market to Lombard.
export function sidewalkFinish(street,x,z){
  if(street==='Market St' && x > -2300 && x < -90) return -1;
  if(street==='Van Ness Ave' && z > -670 && z < 2350) return -2;
  return 0;
}
