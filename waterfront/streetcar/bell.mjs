// When an F line car rings its bell: as its doors begin to shut, on the way in to a platform, and
// when it brakes for something on its rails. Pure: compares two states of the service.

/** Metres before the platform where the car rings on its way in, and the seconds between two rings for an obstacle. */
export const BELL=Object.freeze({approach:45,again:5});

/**
 * The bells of one tick: [{ id, why: 'depart' | 'arrive' | 'rails' }].
 * lastRails: {id: tick of its last ring for an obstacle}, kept by the caller and changed here.
 */
export function bellsOf(alignment,before,after,lastRails={}){
  const out=[];
  after.cars.forEach((car,i)=>{
    const old=before.cars[i];
    if(!old||old.id!==car.id)return;
    if(car.phase==='close'&&old.phase!=='close')out.push({id:car.id,why:'depart'});
    if(car.mode!=='run'||car.leg!==old.leg)return;
    const at=alignment.legs[car.leg].s1-BELL.approach;
    if(old.s<at&&car.s>=at)out.push({id:car.id,why:'arrive'});
    else if(car.hold==='vehicle'&&car.v>.5&&after.tick-(lastRails[car.id]??-Infinity)>=BELL.again*60){
      lastRails[car.id]=after.tick;
      out.push({id:car.id,why:'rails'});
    }
  });
  return out;
}
