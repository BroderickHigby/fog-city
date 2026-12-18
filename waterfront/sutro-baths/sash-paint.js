import { painted } from './craft.js';

function wash(c,x,y,u,v,...colors) {
  const g=c.createLinearGradient(x,y,u,v);
  colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s));
  return g;
}
function rect(c,paint,x,y,w,h) {
  c.fillStyle=paint;
  c.fillRect(x,y,w,h);
}

// One high-resolution punched wood mask. Alpha shows where the room behind
// the glass is visible. Mipmaps preserve the fine bars in a distant view.
export function casing(low) {
  const scale=low?1:2;
  return painted(256*scale,512*scale,c=>{
    c.scale(scale,scale);
    for(let y=0;y<512;y+=15) {
      rect(c,wash(c,0,y,0,y+15,'#ad9a80','#ddcdb3','#efe4cc','#e2d2b9'),0,y,256,15);
      rect(c,'#f8efdb',0,y+13,256,1);
    }
    rect(c,wash(c,0,0,0,88,'#301f15ee','#4f3521a8','#4c352000'),0,0,256,88);
    rect(c,wash(c,0,0,256,0,'#36241a62','#39201000','#39201000','#281c1655'),0,0,256,512);
    const arch=(r,paint)=>{
      c.beginPath();c.arc(128,151,r,Math.PI,2*Math.PI);
      c.lineTo(128+r,426);c.lineTo(128-r,426);c.closePath();
      c.fillStyle=paint;c.fill();
    };
    // Drip mould, outer bead, quirk, jamb and bevel above the fanlight.
    for(const [radius,color] of [
      [108,'#a48c72'],[105,'#fff7e5'],[102,'#d9c4a3'],[99,'#9b8163'],[97,'#ffefd2'],
      [94,'#ede1c8'],[89,'#c9b79d'],[87,'#fff3da'],[85,'#856c53'],[82,'#594d3f'],
      [79,'#b8aa92'],[76,'#e7d8be'],[73,'#4d443a']
    ]) arch(radius,color);
    c.globalCompositeOperation='destination-out';
    arch(71,'#fff');
    c.globalCompositeOperation='source-over';
    c.save();c.clip();
    for(let i=1;i<8;i++) {
      const a=i*Math.PI/8;
      c.beginPath();c.moveTo(128,151);c.lineTo(128+72*Math.cos(a),151-72*Math.sin(a));
      c.lineWidth=4;c.strokeStyle='#705e4a';c.stroke();
      c.lineWidth=2.5;c.strokeStyle='#eee0c5';c.stroke();
    }
    c.beginPath();c.arc(128,151,13,Math.PI,2*Math.PI);
    c.fillStyle='#cdb593';c.fill();
    rect(c,wash(c,124,0,132,0,'#40342c','#fcf2da','#ddd0b8','#725f46'),124,151,8,276);
    for(const y of [147,278]) {
      rect(c,wash(c,0,y,0,y+9,'#71634d','#fff7e1','#dfd0b6','#514433'),54,y,148,9);
      rect(c,wash(c,0,y+9,0,y+17,'#251b17ac','#251b1700'),54,y+9,148,8);
    }
    for(const side of [-1,1]){
      c.save();c.translate(128,0);c.scale(side,1);
      rect(c,wash(c,57,0,71,0,'#17151400','#17151499'),57,151,14,274);
      c.restore();
    }
    rect(c,'#403027',119,283,18,6);
    rect(c,'#cca064',120,284,14,2);
    c.restore();
    for(const side of [22,210]){
      for(const [y,h,color] of [[145,4,'#998064'],[149,4,'#fff7ea'],[153,2,'#98876e'],[155,4,'#e2d1b2']])
        rect(c,color,side,y,24,h);
    }
    rect(c,wash(c,0,433,0,461,'#68503a','#cbba9e','#e7d8c1'),17,433,222,28);
    rect(c,wash(c,0,418,0,433,'#fff9ec','#d5c2a9','#ead8b8','#8a7357'),14,418,228,15);
    for(const [d,paint] of [[0,'#988166'],[2,'#fff7e5'],[5,'#eadabe'],[9,'#9b876e'],[12,'#d7c6ae']])
      rect(c,paint,25+d,455+d,206-2*d,40-2*d);
  });
}

function parlor(c,i) {
  const lit=i<8, x=85+(i*61)%94, y=i%3===0?330:202+(i*13)%62;
  rect(c,wash(c,0,40,0,439,...(lit?['#231812','#9e643a','#ba804d','#42271c']
    :['#15212e','#3c4853','#1f2831','#0c1019'])),0,0,256,512);
  // Back wall, dark wainscot and framed prints.
  for(const h of [121,130,332,339,406]) {
    rect(c,'#150f0ba1',0,h,256,5);rect(c,'#fff0c758',0,h,256,1);
  }
  for(let j=0;j<5;j++) rect(c,'#24150f83',j*56,344,51,55);
  const frame= i%2 ? 42 : 139;
  rect(c,'#231917aa',frame,179,71,86);
  rect(c,'#cfa46396',frame+4,183,63,76);
  rect(c,wash(c,0,186,0,256,'#292728','#a69d83','#49585d','#211815'),frame+7,186,57,70);
  c.beginPath();c.moveTo(frame+7,238);c.lineTo(frame+26,212);c.lineTo(frame+47,235);
  c.lineTo(frame+63,226);c.lineTo(frame+63,246);c.lineTo(frame+7,246);
  c.fillStyle='#1f1a179d';c.fill();
  if(lit){
    // Pendants and shaded table lamps at different heights.
    const glow=c.createRadialGradient(x,y,5,x,y,105);
    glow.addColorStop(0,'#fff6ca');glow.addColorStop(.3,'#ffba65ba');glow.addColorStop(1,'#ffa54300');
    rect(c,glow,0,0,256,512);
    rect(c,'#513525',x-1,y===330?y:0,2,y);
    c.fillStyle='#fff1bb';c.beginPath();c.ellipse(x,y,12,14,0,0,Math.PI*2);c.fill();
    if(i%2===0) {
      c.beginPath();c.moveTo(x-12,y-16);c.lineTo(x+12,y-16);c.lineTo(x+24,y+9);c.lineTo(x-24,y+9);
      c.fillStyle=wash(c,x-22,0,x+22,0,'#c77a39','#fff2c6','#d69744');c.fill();
      rect(c,'#996425',x-24,y+8,48,2);
    }
    if(y===330) {
      rect(c,'#241816',x-42,386,84,8);rect(c,'#6e4a27',x-17,381,34,5);
      for(const j of [-35,31]) rect(c,'#2a1817',x+j,394,4,70);
    }
  }
  // The pleats fan out below the tie. Light from the room grazes each fold.
  const palette=!lit?['#101821','#43444b','#747174','#252128']:i%2
    ?['#45271a','#91562c','#cd9755','#5c301b']:['#301a19','#77392a','#bb754c','#4d201c'];
  for(const s of [-1,1]){
    c.save();c.translate(128,0);c.scale(s,1);
    const edge=i%4===1?0:18+(i*17+s*8+31)%43, bend=i%4===1?0:36;
    for(let j=edge;j<128;j+=10+4*Math.sin(j*.37)) {
      const spread=bend*(1-j/128);
      c.beginPath();
      c.moveTo(j,121);c.quadraticCurveTo(j+spread,256,j+spread,316);
      c.lineTo(j+spread*.3,481);c.lineTo(131,481);c.lineTo(131,121);
      c.fillStyle=wash(c,j,122,j+13,122-spread*.055,...palette);c.fill();
    }
    if(bend) rect(c,'#ab793d',edge+bend*(1-edge/128),312,110,6);
    else rect(c,wash(c,0,0,94,0,'#24181055','#512e1642','#090302c8'),0,122,128,360);
    c.restore();
  }
  if(i%3===2){
    const bottom=155+(i*31)%149;
    const shade=lit?['#67402e','#d7b37be6','#bd8d50']:['#171c23','#676961db','#4b4643'];
    rect(c,wash(c,0,110,0,bottom,...shade),0,110,256,bottom-110);
    rect(c,'#211b17',0,bottom,256,4);
  }
  rect(c,wash(c,0,0,0,512,'#060807aa','#0e0a0800','#100c0a00','#000000bd'),0,0,256,512);
}

export function rooms(low) {
  const w=low?128:256;
  return painted(w*4,w*8,c=>{
    c.scale(w/256,w/256);
    for(let i=0;i<16;i++){
      c.save();c.translate(256*(i%4),512*Math.floor(i/4));
      c.beginPath();c.rect(0,0,256,512);c.clip();
      parlor(c,i);
      c.restore();
    }
  });
}
