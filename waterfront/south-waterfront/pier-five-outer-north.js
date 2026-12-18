import { northWingSurfaces } from './pier-five-north.js';

// The first west-facing bay from the north corner. Both Broadway openings
// have stone below the sill. The board dividing the two sash tiers lines up
// in the neighboring window; the curtains behind them stop at different rails.
export const PIER_FIVE_OUTER_NORTH = Object.freeze({
  lower:[[3.62,5.92],[8.03,10.20]],
  upper:[[3.18,4.36],[5.35,6.49],[7.56,8.66],[9.62,10.68]],
  sill:1.03,head:4.36,upperSill:6.18,upperHead:7.87,
  windowGlass:-.235,upperGlass:-.315,sillNose:.105,jamb:.042,
});

const linen=[.76,.654,.465], honey=[.615,.496,.324], timber=[.180,.142,.09];
const edge=[.24,.211,.151];

export function addPierFiveOuterNorthBay(options) {
  const {from,to,builder}=options,bay=PIER_FIVE_OUTER_NORTH;
  const {wall,recess,shade,light,pane,slats,solid,horizontal,vertical}=northWingSurfaces(options,bay);
  function wallRow(openings,sill,head) {
    let previous=from;
    for(const [l,r] of openings){wall(previous,l,sill,head);previous=r;}
    wall(previous,to,sill,head);
  }
  wall(from,to,-.24,bay.sill);
  wallRow(bay.lower,bay.sill,bay.head);
  wall(from,to,bay.head,bay.upperSill);
  wallRow(bay.upper,bay.upperSill,bay.upperHead);
  wall(from,to,bay.upperHead,10.15);

  for(const [i,[l,r]] of bay.lower.entries()) {
    const d=bay.windowGlass,rail=3.245,beadL=l+.042,beadR=r-.042,lo=bay.sill,hi=bay.head;
    recess(l,r,lo,hi,d,false,true);
    // The east side of each window seat receives daylight from Broadway.
    // A cream transom blind sits farther in than the sash and stays visible
    // above the lowered shade. The open side gives a dark reverse sightline.
    const headStart=l+(r-l)*(i===0?.13:.29), headDepth=i===0?-.69:-.75;
    shade(headStart,r+.36,rail+.10,hi-.06,headDepth,i===0?linen:honey,
      i===0?[.54,.61,.97,.82]:null);
    const curtainL=l+(r-l)*(i===0?.18:.59),curtainR=r+.36;
    const hem=i===0?lo+.085:lo+.18,back=i===0?-.73:-.67;
    shade(curtainL,curtainR,hem,rail,back,i===0?linen:honey,i===0?[.47,.53,.91,.73]:null);
    // A slender wooden pocket contains the upper and lower blind rollers.
    for(const [y,start,depth] of [[rail,curtainL,back],[hi-.055,headStart,headDepth]]){
      solid(start,curtainR,y-.04,y,depth+.023,timber);
      horizontal(builder,start,curtainR,y,depth+.023,depth-.046,edge);
    }
    // The southern room has a dark portion between its raised blind and the
    // sill, clearly visible from the north corner. Its deep lining closes the
    // oblique view behind the curtain edge.
    if(i===1){
      const post=l+(r-l)*.47;
      solid(post,post+.035,lo+.11,rail-.02,-1.14,timber);
      vertical(builder,post+.035,lo+.11,rail-.02,-1.14,-1.19,edge);
    }
    light(l-.38,r+.38,lo,hi,-1.426,i===0?[.13,.23,.48,.45]:[.06,.11,.33,.21],[1,.78,.49]);
    pane(beadL,beadR,lo,hi-.038,d,[.117,.138,.122],.19);
    slats(beadL,beadR,lo,hi-.038,d+.046,4,[
      [lo,.064],[1.52,.043],[1.96,.045],[2.40,.047],[2.84,.045],[rail,.103],
      [3.79,.052],[4.01,.043],[hi-.073,.073],
    ]);
  }

  const upperHems=[6.39,6.74,7.02,6.58];
  for(const [i,[l,r]] of bay.upper.entries()) {
    const d=bay.upperGlass,lo=bay.upperSill,hi=bay.upperHead;
    recess(l,r,lo,hi,d,false,true);
    // Narrow sashes set behind a square head catch the bright south reveal.
    // Full-height plaster separates every opening from the one beside it.
    const hem=upperHems[i], curtainL=l+(r-l)*[.16,.33,.48,.36][i];
    shade(curtainL,r+.36,hem,hi-.055,-.67,i===0?linen:[.538,.501,.394],
      i===1?[.43,.39,.85,.71]:null);
    if(i===2)light(l-.38,r+.38,lo,hi,-1.426,[.17,.23,.62,.43],[1,.80,.55]);
    pane(l+.042,r-.042,lo,hi-.038,d,[.118,.141,.126],.24);
    slats(l+.042,r-.042,lo,hi-.038,d+.043,2,[
      [lo,.055],[6.56,.042],[6.96,.080],[7.36,.043],[hi-.073,.073],
    ]);
  }
}
