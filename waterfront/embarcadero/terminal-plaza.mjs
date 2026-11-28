// The 2025 City of San Francisco ortho, north up. 1,000 px covers 230 m, starting
// at (-780,-1020) in Fog City. Outline only the public foreground of Pier 27.
const metre=.23, point=([u,v])=>[-780+u*metre,-1020+v*metre];
const ring=points=>points.map(point);
const fills=[];
function area(kind,points){
  const shape={kind,ring:ring(points)};
  fills.push(shape);
  return shape.ring;
}
// The promenade on the road side is warmer than the terminal promenade and access apron.
area('aggregate',[[45,-12],[195,-12],[194,86],[300,204],[407,342],[511,486],[574,553],[607,574],[697,706],[684,743],[689,790],[641,737],[573,639],[503,557],[431,461],[337,332],[242,213],[129,93]]);
area('concrete',[[194,86],[191,66],[239,7],[262,0],[674,0],[668,41],[565,45],[551,426],[556,501],[546,507],[518,512],[496,482],[454,399],[382,287],[294,183]]);
area('wharf',[[572,-1],[675,-1],[626,321],[607,543],[574,570],[561,578],[514,516],[546,505],[548,437],[572,187]]);
area('landing',[[496,443],[517,425],[551,421],[560,431],[552,511],[513,516],[500,491]]);
// Narrow landscaped slope on one side of the accessible diagonal path.
const planted=area('planting',[[189,94],[205,102],[249,146],[303,203],[352,263],[397,328],[443,392],[487,457],[510,491],[513,509],[498,489],[457,432],[410,364],[371,303],[323,239],[275,178],[227,131]]);
const northernBeds=area('planting',[[203,74],[237,31],[256,12],[278,13],[280,28],[330,32],[330,41],[286,38],[261,37],[213,82]]);
const southernBeds=area('planting',[[502,421],[511,329],[519,311],[521,319],[517,360],[529,361],[522,427],[505,441],[498,432]]);
export const terminalLawn=area('turf',[[205,79],[237,45],[258,31],[281,34],[299,41],[351,45],[416,51],[477,58],[516,65],[514,93],[539,97],[531,174],[523,240],[515,307],[508,355],[501,416],[493,423],[469,385],[433,329],[392,270],[350,216],[309,169],[266,131],[230,99]]);
export const terminalPlanting=[planted,northernBeds,southernBeds];
// Both paving bands are flush. A narrow glass divider runs down the white Promenade Ribbon.
export const ribbon=ring([[114,53],[193,119],[257,188],[323,264],[382,341],[437,417],[495,498],[548,570],[612,660],[681,749]]);
export const redCurbs=[ring([[560,433],[550,547],[566,568]]),ring([[617,436],[606,541],[576,563]])];
export const plazaAreas=fills;
export const plazaBounds=[-772,-1024,-618,-838];
