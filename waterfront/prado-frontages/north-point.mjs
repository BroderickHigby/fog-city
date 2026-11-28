// SF Assessor-Recorder historical photographs for block 0436E, lots 008–017.
// WavyPanels, Mapillary, August 4, 2021 (CC BY-SA 4.0). The portion spanning lots 015–017
// supplies present-day window divisions, balconies and finishes. See REFERENCES.md.
export const northPoint = [
  ['0005418','1700','oriel','#ddccb8',3,{side:81,bays:3,escapes:true}],
  ['0045653','1724–1726','paired','#e7ddc8',2,{tiled:true}],
  ['0036448','1732–1734','gable','#d9d6ca',2,{}],
  ['0036511','1738','paired','#ddd1bc',2,{tiled:true}],
  ['0036277','1742–1746','oriel','#dbcabc',2,{bays:1}],
  ['0039753','1750','shutters','#e7e1d4',2,{}],
  ['0050477','1756–1758','north-point-shutters','#e0ddd2',2,{trim:'#e8e5da'}],
  ['0035526','1762–1764','north-point-gable','#867868',2,{trim:'#c5b9a2'}],
  ['0020259','1770','north-point-balconies','#d6d0bd',2,{trim:'#d2cabe'}],
].map(([key,address,type,wall,floors,options])=>({
  id:'201006.'+key,address:address+' North Point',type,wall,trim:'#ede6d8',floors,angle:171,...options,
}));
