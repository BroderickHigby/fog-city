// Two fixed batches: alpha for fire/smoke and additive for light. Each streak
// is a short camera-facing ribbon between two points on one straight path.
import * as T from 'three';

const vertex = /* glsl */`
attribute vec3 center;
attribute vec3 span;
attribute vec4 style; // width, opacity, shape, turbulence phase
varying vec2 pos;
varying vec3 fx;
void main() {
  vec4 p = modelViewMatrix * vec4(center, 1.);
  vec2 v = position.xy;
  pos = v;
  fx = style.yzw;
  if (style.z == 1.) {
    // A metre-long dash seen from behind can project to a single pixel.
    // Span a short section of the visible path, preserving perspective and depth.
    vec3 d = mat3(modelViewMatrix) * span;
    vec2 axis = d.xy - p.xy * d.z / min(-.01,p.z);
    axis = dot(axis,axis) > .000001 ? normalize(axis) : vec2(1.,0.);
    float s = .16 + .68*style.w + .16*v.x;
    float nearZ = max(.01,-p.z), farZ = max(.01,-p.z-d.z);
    float t = s*nearZ / mix(farZ,nearZ,s);
    p.xyz += d*t;
    float width = clamp(-p.z*.016, .042, .17);
    p.xy += (vec2(-axis.y,axis.x)*v.y + axis*v.x*.22)*width*style.x;
  } else if (style.z == 2. || style.z == -1.) {
    p += modelViewMatrix * vec4(v.x*style.x,0.,v.y*style.x,0.);
  } else {
    p.xy += v*vec2(style.x,span.y);
  }
  gl_Position = projectionMatrix*p;
}`;

const light = /* glsl */`
varying vec2 pos;
varying vec3 fx;
void main() {
  vec2 p=abs(pos);
  float d=dot(p,p);
  float a=max(0.,1.-d);
  vec3 c;
  float cover=0.;
  if (fx.y==1.) {
    float u=p.y/(1.05-.45*p.x);
    float edge=1.-smoothstep(.60,1.,p.x);
    cover=.68*edge*exp(-4.*u*u);
    c = (vec3(.0,.25,1.)*exp(-4.*u*u)+vec3(1.2)*exp(-62.*u*u))*edge;
  } else if (fx.y==2.) {
    c = mix(vec3(.03,.39,1.),vec3(1.,.31,.045),fx.z)*a*a;
  } else {
    c = mix(vec3(.02,.32,1.),vec3(1.,.33,.017),fx.z)*a*a*a+vec3(.9,1.,1.)*exp(-42.*d);
  }
  gl_FragColor=vec4(c*fx.x,cover);
}`;

const combustion = /* glsl */`
uniform sampler2D field;
varying vec2 pos;
varying vec3 fx;
void main() {
  vec2 uv=pos*.27+vec2(fx.z*.067,-fx.z*.15);
  vec2 curl=texture2D(field,uv).rg-.5;
  vec2 q=uv+.059*curl;
  float n=texture2D(field,q).r*.54+texture2D(field,q*2.6).g*.30+texture2D(field,q*7.3).r*.16;
  float r=length(pos+curl*.18);
  float coverage=1.-smoothstep(.32,.97,r+.7*(.49-n));
  if (fx.y == -1.) {
    gl_FragColor = vec4(vec3(.096,.068,.044),coverage*fx.x);
    return;
  }
  float heat=clamp(fx.y+(n-.5)*1.75-r*.64,0.,1.);
  vec3 soot=mix(vec3(.048,.044,.053),vec3(.32,.29,.264),n);
  vec3 red=mix(soot,vec3(.86,.149,.008),smoothstep(.04,.4,heat));
  vec3 orange=mix(red,vec3(1.,.59,.066),smoothstep(.35,.71,heat));
  vec3 c=mix(orange,vec3(1.,.995,.82),smoothstep(.67,1.,heat));
  gl_FragColor=vec4(c,coverage*fx.x);
}`;

// Smooth, tileable noise shared by every puff. No browser canvas or asset load.
function noiseField() {
  const n=128, data=new Uint8Array(n*n*2);
  let seed=73;
  const values=Array.from({length:32*32*2},()=>((seed=Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const at=(x,y,i)=>values[((y&31)*32+(x&31))*2+i];
  const mix=(a,b,t)=>a+(b-a)*t*t*(3-2*t);
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) for(let i=0;i<2;i++){
    const u=x>>2,v=y>>2,f=(x&3)/4;
    data[(y*n+x)*2+i]=255*mix(mix(at(u,v,i),at(u+1,v,i),f),mix(at(u,v+1,i),at(u+1,v+1,i),f),(y&3)/4);
  }
  const field=new T.DataTexture(data,n,n,T.RGFormat);
  field.wrapS=field.wrapT=T.RepeatWrapping;
  field.minFilter=field.magFilter=T.LinearFilter;
  field.needsUpdate=true;
  return field;
}

function batch(group, name, size, fragmentShader, field) {
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3));
  g.setIndex([0,1,2,0,2,3]);
  const attr=(key,n)=>{
    const a=new T.InstancedBufferAttribute(new Float32Array(size*n),n);
    g.setAttribute(key,a.setUsage(T.DynamicDrawUsage));
    return a;
  };
  const center=attr('center',3), span=attr('span',3), style=attr('style',4);
  const mat=new T.ShaderMaterial({vertexShader:vertex,fragmentShader,transparent:true,depthWrite:false,
    side:T.DoubleSide,// Add light over the street, but let the blue shell mask some of
    // the background so the streak survives against a white building.
    blending:field?T.NormalBlending:T.CustomBlending,
    blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,toneMapped:false,
    uniforms:field ? {field:{value:field}} : {}});
  mat.forceSinglePass=true;
  const mesh=new T.Mesh(g,mat);
  mesh.name='uprising:'+name; mesh.frustumCulled=false; mesh.visible=false;
  mesh.renderOrder=field?5:6; group.add(mesh);
  let n=0;
  return {
    add(x,y,z,r,h,alpha,shape,phase=0,dx=0,dz=0) {
      if(n>=size || alpha<=.001)return;
      center.setXYZ(n,x,y,z); span.setXYZ(n,dx,h,dz);
      style.setXYZW(n++,r,alpha,shape,phase);
    },
    finish() {
      g.instanceCount=n; mesh.visible=n>0;
      if(n) center.needsUpdate=span.needsUpdate=style.needsUpdate=true;
      n=0;
    },
  };
}

export function createRayEffects(group) {
  const field=noiseField(), fire=batch(group,'combustion',260,combustion,field), lights=batch(group,'tracers',80,light);
  const burns=new Map(), blasts=[], rays=[], aflame=[];
  const delta=new T.Vector3(), p=new T.Vector3();
  const heat=(r,k,t,seed)=>{
    for(let i=0;i<9;i++){
      const a=seed+i*2.4, u=(t*1.55+i*.38)%1, size=.16+.14*(1-u);
      fire.add(r.x+Math.sin(a)*.21,r.y-(r.drop??0)+.41+i%4*.29+u*.58,r.z+Math.cos(a)*.21,
        size,size*(1.25+u),k*(1-u*u),1.07-.27*u,t*4+i);
    }
    lights.add(r.x,r.y+.035,r.z,1.18,0,.34*k,2,1);
  };
  function impact(r,ignite) {
    const first=!burns.has(r);
    if(ignite) {
      if(first && burns.size>=6) burns.delete(burns.keys().next().value);
      burns.set(r,{t:0});
    }
    return first && ignite;
  }
  function explode(r) {
    burns.delete(r);
    if(blasts.length>=6) blasts.shift();
    blasts.push({x:r.x,y:r.y,z:r.z,id:r.id,t:0});
  }
  /** size: 1 for a fast round, more for a heavy one. */
  function tracer(a,b,time,floor,size=1) {
    if(rays.length>=16)rays.shift();
    rays.push({a:a.clone(),b:b.clone(),t:0,time,floor,size});
  }
  /** A robot that burns, told each frame: k 0..1 how much of it. */
  function burn(r,k,t) { aflame.push([r,k,t]); }
  function frame(dt) {
    for(const [r,k,t] of aflame) heat(r,k,t,r.id);
    aflame.length=0;
    for(let j=rays.length-1;j>=0;j--){
      const ray=rays[j], {a,b,time,t,size}=ray;
      if(t>=time){rays.splice(j,1);continue;}
      delta.subVectors(b,a);
      const u=Math.min(1,(t+Math.min(.02,dt*.5))/time);
      p.copy(a).addScaledVector(delta,u);
      lights.add(a.x,a.y,a.z,size,delta.y,1.65,1,u,delta.x,delta.z);
      if(t<.048)lights.add(a.x,a.y,a.z,.28*Math.sqrt(size),.22*Math.sqrt(size),1.45*(1-t/.048),0);
      if(ray.floor!==null)lights.add(p.x,ray.floor+.045,p.z,1.18*Math.sqrt(size),0,.6,2);
      ray.t+=dt;
    }
    for(const [r,b] of burns){
      b.t+=dt;
      if(b.t>1.1||r.phase==='back'||r.phase==='home'||r.phase==='down') burns.delete(r);
      else heat(r,Math.min(1,(1.1-b.t)*3),b.t+r.hits*.158,r.id);
    }
    for(let j=blasts.length-1;j>=0;j--){
      const b=blasts[j],{x,y,z,t,id}=b;
      b.t+=dt;
      if(t>2.65){blasts.splice(j,1);continue;}
      // The scorched patch stays put as the smoke blows off it.
      fire.add(x,y+.027,z,1.58,0,.84*Math.min(1,2.65-t),-1,id);
      // Rolling dark plume, slowly drifting away from the impact.
      for(let i=0;i<10;i++){
        const u=t-i*.042, a=i*2.4+id;
        if(u<0)continue;
        const spread=.22+.52*Math.min(1,u*2),r=.32+.62*Math.min(1,u*2)+.24*u;
        fire.add(x+Math.cos(a)*spread+u*.31,y+.95+Math.sin(i*4)*.39+u*(1.1+.45*Math.cos(i)),z+Math.sin(a)*spread,
          r,r,.82*Math.min(1,(2.13-u)*.8),.04,17+i+u*1.3);
      }
      if(t<.85) {
        for(let i=0;i<11;i++){
          const u=t-(i%4)*.035;
          if(u<0)continue;
          const a=i*2.4+id, k=1-Math.exp(-u*9), r=.37+.63*k;
          fire.add(x+Math.cos(a)*.89*k,y+1.13+k*Math.sin(i*4)*.73+u*.65,z+Math.sin(a)*.89*k,
            r,r,Math.min(1,(.74-u)*3.8),1.32-1.67*u,2*i+u*3);
        }
        lights.add(x,y+1.18,z,2.1,2.1,1.85*Math.exp(-t*16),0,1);
        lights.add(x,y+.04,z,3.5,0,1.4*Math.exp(-t*5),2,1);
      }
    }
    fire.finish(); lights.finish();
  }
  return {
    tracer,impact,burn,explode,frame,
    active:()=>Boolean(rays.length||burns.size||blasts.length||aflame.length),
    info:()=>({tracers:rays.length,burning:burns.size,blasts:blasts.length,lastBlast:blasts.at(-1)?.id??null}),
    clear(){rays.length=blasts.length=aflame.length=0; burns.clear();},
    dispose(){field.dispose();},
  };
}
