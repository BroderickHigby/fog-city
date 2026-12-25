// One original painted atlas supplies close-range wayfinding and the large baseball display.
import * as T from 'three';

const TILE = 512;
const COLS = 4;
const ROWS = 2;
const LABELS = ['tickets', 'gate', 'banner', 'portwalk', 'score', 'poster', 'club', 'awards'];

export function graphicFace(builder, key, corners, tint = [1, 1, 1]) {
  const id = LABELS.indexOf(key);
  const x = (id % COLS) / COLS, y = 1 - (Math.floor(id / COLS) + 1) / ROWS;
  const padX=2/(TILE*COLS), padY=2/(TILE*ROWS);
  builder.quad(...corners, tint, [[x+padX,y+padY],[x+1/COLS-padX,y+padY],[x+1/COLS-padX,y+1/ROWS-padY],[x+padX,y+1/ROWS-padY]]);
}

/** scale: the canvas's side as a part of the full 2048 x 1024 px (index.js: half on a phone). */
export function ballparkGraphics({ scale = 1 } = {}) {
  const w = COLS*TILE*scale, h = ROWS*TILE*scale;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w,h) : document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  g.scale(scale,scale);
  function rect(x,y,w,h,color){ g.fillStyle=color; g.fillRect(x,y,w,h); }
  function label(text,x,y,w,h,color='#f4e7d4',font='bold 72px Arial'){
    g.save(); g.font=font; g.fillStyle=color;
    g.translate(x,y);g.scale(w/g.measureText(text).width,h/72);
    g.fillText(text,0,0);g.restore();
  }
  function outline(points,fill){ g.fillStyle=fill; g.beginPath();g.moveTo(...points[0]);for(const p of points.slice(1))g.lineTo(...p);g.closePath();g.fill();}
  function pennant(x,y,w,h){
    rect(x,y,6,h*1.5,'#e7d8bb');
    outline([[x+6,y],[x+w,y+h*.38],[x+6,y+h*.76]],'#dc6636');
    outline([[x+6,y+h*.32],[x+w*.73,y+h*.40],[x+6,y+h*.51]],'#f4c382');
  }
  for(const [i,key] of LABELS.entries()){
    g.save();g.translate((i%COLS)*TILE,Math.floor(i/COLS)*TILE);
    rect(0,0,TILE,TILE,'#19302e');
    if(key==='score'){
      rect(0,0,512,324,'#172d37');
      for(let n=0;n<14;n++)outline([[0,n*24],[245,n*24],[335,(n+1)*24],[0,(n+1)*24]],n%2?'#234453':'#263f48');
      label('SAN FRANCISCO',24,68,248,42,'#dfab6a');
      label('GIANTS',22,165,275,100,'#f6642a');
      outline([[306,25],[493,25],[493,291],[348,291],[309,143]],'#965235');
      g.save();g.translate(409,0);g.scale(.49,1);g.translate(-409,0);
      const ball=g.createRadialGradient(405,112,10,413,154,80);ball.addColorStop(0,'#fffbda');ball.addColorStop(1,'#bf9c78');
      g.fillStyle=ball;g.beginPath();g.arc(409,150,68,0,Math.PI*2);g.fill();
      g.strokeStyle='#a24e40';g.lineWidth=3;
      for(const side of [-1,1]){g.beginPath();g.moveTo(409+side*40,96);g.bezierCurveTo(409+side*10,116,409+side*12,176,409+side*42,206);g.stroke();
       for(let t=0;t<10;t++){const y=107+9*t,xx=409+side*(20+.0029*(y-151)**2);g.beginPath();g.moveTo(xx-4,y-3);g.lineTo(xx+5,y+3);g.stroke();}}
      g.restore();
      label('TOP  7',23,262,108,54,'#ffbc68');
      rect(14,312,484,178,'#11201f');rect(14,310,484,6,'#c16e3d');
      for(const [j,row] of ['INNING    1   2   3   4   5   6   7     R   H   E','AWAY       0   0   1   0   0   0   0      1   4   0','GIANTS    0   2   0   1   0   0   -      3   6   0'].entries())label(row,25,345+j*53,458,40,j?'#fbefd3':'#da904e','bold 72px monospace');
    } else if(key==='awards'){
      rect(0,0,512,512,'#baa58b');rect(9,8,494,496,'#dbccae');
      g.fillStyle='#aa8255';g.beginPath();g.arc(256,153,89,0,Math.PI*2);g.fill();
      g.strokeStyle='#d1af77';g.lineWidth=12;g.stroke();
      label('SAN FRANCISCO',43,315,426,53,'#6c5240','bold 72px Georgia');
      label('GIANTS',100,372,312,53,'#845f44','bold 72px Georgia');
      for(let line=0;line<4;line++)rect(95+line*3,413+line*11,322-line*6,3,'#a58f75');
    } else if(key==='poster' || key==='banner'){
      rect(15,14,482,484,'#152827');rect(19,16,474,4,'#bd833f');
      pennant(87,70,330,150);
      label(key==='poster'?'SAN FRANCISCO':'ORACLE',45,330,422,73);
      label(key==='poster'?'GIANTS':'PARK',49,425,414,92,'#e99245');
      rect(45,463,422,5,'#c6a77a');
    } else {
      const text={tickets:'TICKETS',gate:"LEFTY O’DOUL GATE",portwalk:'PORTWALK',club:'McCOVEY COVE',clock:'ORACLE PARK'}[key];
      rect(0,0,512,512,key==='tickets'?'#66362e':'#223b38');
      rect(8,30,496,15,'#b79770');rect(8,467,496,15,'#b79770');
      label(text,27,374,458,330,'#f1e2c8',key==='tickets'?'bold 72px Georgia':'bold 72px Arial');
    }
    g.restore();
  }
  const texture = new T.CanvasTexture(canvas); texture.colorSpace=T.SRGBColorSpace; texture.anisotropy=8;return texture;
}
