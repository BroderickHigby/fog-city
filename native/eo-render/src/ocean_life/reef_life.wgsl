// (`--reef-life`, `--bay-bed-life`) Rock families and the life on them
// (ocean_life/reef_life.rs), appended to the habitat module: the same view,
// light and reef scans, the same lighting and far fade as habitat.wgsl.
struct LifeOut {
    @builtin(position) clip:vec4f,
    @location(0) world:vec3f,                       // relative to the eye
    @location(1) normal:vec3f,
    @location(2) color:vec4f,
    @location(3) local:vec3f,                       // metres in the form's frame
    @location(4) @interpolate(flat) mesh:u32,
    @location(5) @interpolate(flat) traits:vec4f,   // palette, region, flags, barren share
    @location(6) height:f32,                        // metres over the form's base
};
fn quat_rotate(q:vec4f,v:vec3f)->vec3f { let t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }
fn rl_sways(m:u32)->bool { return m==RL_METRIDIUM || m==RL_CORALLINE || m==RL_RED_TUFT || m==RL_PTERYGOPHORA || m==RL_LAMINARIA; }
fn rl_rock(m:u32)->bool { return m<RL_COBBLE+3u; }
// Small life's fade by distance from the eye (m): (start, end). Past the end
// the vertex shader drops the instance before it is rasterised, so a clump of
// centimetre polyps or a far urchin never costs sub-pixel triangles.
fn rl_fade(m:u32)->vec2f {
    if m==RL_URCHIN_PURPLE || m==RL_URCHIN_RED { return vec2f(2.5,2.5); }   // its coarse level beyond (vs_life)
    if m==RL_CORYNACTIS || m==RL_MUSSELS || m==RL_BARNACLES { return vec2f(2.5,3.5); }
    if m==RL_SHELL_CLAM || m==RL_SHELL_MUSSEL { return vec2f(3.,4.5); }
    if m==RL_CORALLINE || m==RL_RED_TUFT { return vec2f(3.5,5.); }
    return vec2f(4.5,6.);
}

@vertex fn vs_life(@location(0) pos:vec3f,@location(1) normal:vec3f,@location(2) color:vec4f,
                   @location(3) at:vec4f,@location(4) rot:vec4f,@location(5) size:vec4f,@location(6) traits:vec4f)->LifeOut {
    let mesh=u32(traits.x+.5);
    let t=view.eye_time.w;
    let local=pos*size.xyz;
    var world=quat_rotate(rot,local)+at.xyz;
    if rl_sways(mesh) {
        // Algae and the anemone's crown move with the surge (the habitat's
        // swell and its short surge), more toward their free ends (vertex
        // alpha: the share of the way out from the attachment).
        let w=color.a*color.a;
        let p=at.xz;
        let dir=vec3f(cos(SWELL_DIR),0.,sin(SWELL_DIR));
        let wave=sin(t*SWELL_OMEGA-.029*dot(p,dir.xz)+.3*size.w);
        let surge=sin(t*1.16+.34*p.x+.19*p.y+size.w)+.32*sin(t*1.83-.15*p.x+.22*p.y);
        let reach=abs(size.y)*select(.16,.04,mesh==RL_METRIDIUM);
        world+=(dir*(.6*wave+.25*surge)+vec3f(-dir.z,0.,dir.x)*.2*sin(t*.96+size.w))*w*reach;
        world.y-=.05*w*reach*abs(wave);
    }
    var out:LifeOut;
    out.clip=view.vp*vec4f(world,1.);
    if (u32(traits.w+.5)&1u)!=0u {
        let d=distance(at.xyz,view.eye_time.xyz);
        let fade=rl_fade(mesh);
        let coarse=mesh==RL_URCHIN_PURPLE+RL_URCHIN_COARSE || mesh==RL_URCHIN_RED+RL_URCHIN_COARSE;
        let fine=mesh==RL_URCHIN_PURPLE || mesh==RL_URCHIN_RED;
        // The fine urchin hands over to its coarse level at 2.5 m (one or the
        // other, never both); everything small leaves at its fade's end.
        if (coarse && d<2.5) || (fine && d>=2.5) || d>fade.y+.3 { out.clip=vec4f(2.,2.,2.,1.); }
    }
    out.world=world-view.eye_time.xyz;
    out.normal=quat_rotate(rot,normal/size.xyz);
    out.color=color;
    // A per-instance offset so two stones of one family never share a pattern.
    out.local=local+select(vec3f(0.),vec3f(fract(at.x*.137+at.z*.071)*50.),rl_rock(mesh));
    out.mesh=mesh;
    out.traits=vec4f(traits.y,traits.z,traits.w,at.w);
    out.height=local.y;
    return out;
}

fn rl_bump(n:vec3f,h:f32,w:vec3f)->vec3f {
    let px=dpdx(w); let py=dpdy(w);
    let tx=cross(py,n); let ty=cross(n,px); let det=dot(px,tx);
    return normalize(n-sign(det)*(dpdx(h)*tx+dpdy(h)*ty)/max(abs(det),1e-8));
}
fn rl_hash3(c:vec3f)->vec3f { return vec3f(grain(c),grain(c+vec3f(17.,3.,5.)),grain(c+vec3f(7.,29.,11.))); }
// A packed layer of round bodies of `cell` metres (polyps, barnacles):
// x the body (1 at its centre, 0 between), y its rim, z the cell's hash.
fn rl_cells(p:vec3f,cell:f32,fill:f32)->vec3f {
    // The lattice turned off the rock's axes, with wide jitter: packed, not in rows.
    let turn=mat3x3f(vec3f(.788,.497,-.363),vec3f(-.401,.862,.310),vec3f(.467,-.098,.879));
    let q=turn*p/cell; let c=floor(q); let j=.12+.76*rl_hash3(c);
    let r=length(q-c-j)/(fill*(.75+.25*grain(c+vec3f(3.,1.,9.))));
    return vec3f(1.-smoothstep(.55,1.,r),smoothstep(.55,.8,r)*(1.-smoothstep(.85,1.,r)),grain(c));
}
// The id (0..1) of the patch around p on a lattice of `cell` metres warped by
// noise, so neighbouring clones meet along wandering edges, not squares.
fn rl_patch_id(p:vec3f,cell:f32,salt:f32)->f32 {
    let w=vec3f(stone_noise(p*.9+salt),stone_noise(p*.9+salt+13.),stone_noise(p*.9+salt+29.))-.5;
    return grain(floor(p/cell+2.2*w)+salt);
}
// Desaturate by `k` toward the luminance: the reef's pigments stay matte.
fn rl_matte(c:vec3f,k:f32)->vec3f { return mix(c,vec3f(dot(c,vec3f(.2126,.7152,.0722))),k); }

// Strawberry anemone clone colours: pink, red, orange, lilac, pale pink
// (Corynactis californica; Morris, Abbott and Haderlie 1980). Linear.
fn rl_clone(h:f32)->vec3f {
    if h<.3 { return vec3f(.50,.12,.20); }
    if h<.5 { return vec3f(.42,.06,.06); }
    if h<.68 { return vec3f(.50,.18,.07); }
    if h<.85 { return vec3f(.30,.15,.34); }
    return vec3f(.55,.33,.38);
}
fn rl_sponge_colour(h:f32)->vec3f {
    if h<.4 { return vec3f(.40,.30,.08); }   // yellow
    if h<.7 { return vec3f(.42,.17,.06); }   // orange
    if h<.85 { return vec3f(.30,.05,.04); }  // red (Acarnus)
    return vec3f(.46,.42,.32);               // cream
}

struct RockCover { alb:vec3f, n:vec3f, ao:f32 };
// The reef's cover by facing, shelter and depth on one rock fragment.
fn rl_rock_cover(i:LifeOut,world:vec3f,n0:vec3f,footprint:f32)->RockCover {
    let region=u32(i.traits.y+.5);
    let barren=i.traits.w;
    let p=i.local;
    let ao=i.color.a;
    // The bare stone: its pigment, with the coastal rock scan's grain and normals where bound.
    var m=ReefSurface(i.color.rgb,n0,1.,1.);
    m=reef_material(14u,world,i.local,dpdx(i.world),dpdy(i.world),m,1.);
    let scan=clamp(dot(m.colour,vec3f(.3,.5,.2))*3.2,.55,1.5);
    var bare=select(i.color.rgb,i.color.rgb*scan,REEF_MATERIALS)*1.15;
    var n=m.n;
    let fine=exp(-180.*footprint);   // centimetre detail fades out before it can shimmer
    let mid=exp(-45.*footprint);
    let up=n0.y;
    let top=smoothstep(.3,.75,up);
    let under=smoothstep(-.1,-.55,up);
    let wall=max(1.-top-under,0.);
    let depth=SEA_Y-world.y;
    let foot=1.-smoothstep(.03,.2,i.height);         // the sand-scoured foot
    let n1=stone_noise(p*1.9);
    let n2=stone_noise(p*3.7+17.);
    let n3=stone_noise(p*1.6+41.);
    let sand=vec3f(.25,.21,.14);
    var alb=bare;
    var h=0.;
    if region==2u {
        // The Bay: barnacles and mussels near the surface, silt over the upper
        // faces, sparse orange sponge, sea lettuce film in the shallows.
        let silt=smoothstep(.1,.6,up)*(.55+.45*n1);
        let cells=rl_cells(p,.016,.62);
        let barnacle=(1.-.85*silt)*smoothstep(.3,.5,n2+.25*(1.-smoothstep(1.,6.,depth)));
        // Acorn barnacles: pale plates, a dark opening; their average colour far off.
        let plates=mix(vec3f(.30,.28,.24),mix(vec3f(.44,.42,.37),vec3f(.10,.09,.08),smoothstep(.8,1.,cells.x)),smoothstep(0.,.3,cells.x));
        let shell=mix(vec3f(.33,.31,.27),plates,fine)*(1.-.3*cells.y*fine);
        let mussel=smoothstep(.52,.66,n1)*(1.-smoothstep(2.5,4.,depth))*(1.-silt*.5);
        let mus=vec3f(.03,.034,.045)*(.7+.6*stone_noise(p*vec3f(40.,90.,40.))*mid);
        alb=mix(alb,shell,barnacle*select(.8,.5,fine<.2));
        alb=mix(alb,mus,mussel);
        let film=smoothstep(.4,.8,up)*(1.-smoothstep(.8,2.5,depth))*smoothstep(.4,.6,n3);
        alb=mix(alb,vec3f(.07,.12,.03),film*.7);
        alb=mix(alb,vec3f(.14,.115,.085)*(.8+.4*n2),silt);
        h=.004*cells.x*barnacle*(1.-silt)+.006*mussel*stone_noise(p*60.);
    } else {
        // Pacific rock at 5-15 m: crustose coralline over most faces, red algal
        // turf and foliose reds on lit tops (thinned in urchin barrens), the
        // strawberry anemone carpets and sponges on walls and under ledges.
        let scoured=f32(region==1u);
        // The shares first; each layer's detail only where it shows.
        let turf_w=smoothstep(.40,.56,n1+.16-.55*barren-.25*wall-.5*under)*(1.-foot*.7)*(top+.55*wall);
        let fol_w=smoothstep(.62,.78,n2)*(1.-barren)*top;
        let carpet_w=smoothstep(.5,.62,n3+.12*(1.-ao))*(wall+under)*smoothstep(2.5,4.,depth)*(1.-scoured);
        let sponge_w=smoothstep(.68,.78,n2+.15*under)*(wall*.6+under)*(1.-scoured);
        let crust_w=smoothstep(.25,.55,stone_noise(p*2.6+9.)+.25*barren)*(1.-scoured*.7);
        // A diatom and detritus film where nothing else grows.
        alb=mix(bare,vec3f(.10,.085,.045),.55);
        if crust_w>.01 {
            // Crustose coralline: pink-lilac, matte, pale growing margins and knobs.
            var margin=0.; var knob=0.;
            if mid>.02 { margin=(1.-smoothstep(0.,.08,abs(fract(stone_noise(p*7.+3.)*3.)-.5)))*mid; }
            if fine>.02 { knob=stone_noise(p*48.)*fine; }
            var crust=mix(vec3f(.30,.15,.18),vec3f(.40,.24,.27),margin*.7)*(.86+.22*n2);
            if mid>.02 { crust*=1.+.22*mid*(stone_noise(p*11.+7.)-.5); }
            crust=mix(crust,vec3f(.30,.21,.23),barren*.2)*(1.-.18*barren);   // grazed crust, a little paler
            alb=mix(alb,crust,crust_w);
            h+=.0035*knob*crust_w*(1.-turf_w);
        }
        if turf_w>.01 {
            // Red algal turf: dark, fuzzy.
            var fuzz=.5;
            if fine>.02 { fuzz=mix(.5,stone_noise(p*vec3f(120.,90.,120.)),fine); }
            var mottle=.5;
            if mid>.02 { mottle=mix(.5,stone_noise(p*9.+23.),mid); }
            alb=mix(alb,vec3f(.085,.034,.026)*(.6+.8*fuzz)*(.7+.6*mottle)*(.85+.3*n3),turf_w);
            h+=.0045*(fuzz-.5)*2.*fine*turf_w;
        }
        if fol_w>.01 {
            // Foliose reds: darker, smoother, wine-coloured.
            alb=mix(alb,vec3f(.12,.028,.038)*(.8+.4*stone_noise(p*13.)),fol_w);
        }
        if carpet_w>.01 {
            // Corynactis: packed polyps 1-2.5 cm across, one clone's colour,
            // white-tipped tentacles (cells here; the clumps add relief).
            let clone=rl_clone(rl_patch_id(p,.55,41.));
            var polyp=clone*.82;
            if fine>.02 {
                let poly=rl_cells(p,.017,.6);
                polyp=mix(polyp,mix(clone*.45,mix(clone,vec3f(.50,.44,.44),.35*poly.y),poly.x),fine);
                h+=.004*poly.x*fine*carpet_w;
            }
            alb=mix(alb,polyp,carpet_w);
        }
        if sponge_w>.01 {
            // Encrusting sponges: porous, with dark oscula.
            var sp=rl_sponge_colour(rl_patch_id(p,.3,17.));
            if mid>.02 {
                let osc=rl_cells(p,.035,.22);
                var pores=.5;
                if fine>.02 { pores=mix(.5,stone_noise(p*140.),fine); }
                sp*=(.85+.25*pores)*(1.-.75*osc.x*mid);
                h+=.003*(pores-.5)*2.*fine*sponge_w;
            }
            alb=mix(alb,sp,sponge_w);
        }
        // Sand on flat tops and round the foot.
        let flat_top=smoothstep(.86,.97,up);
        var dust=0.;
        if flat_top>.01 { dust=flat_top*smoothstep(.62,.8,stone_noise(p*4.3+5.)); }
        alb=mix(alb,sand*(.8+.4*n2),max(dust*.5,foot*.45)*(1.-.4*scoured));
        if scoured>.5 {
            // Ocean Beach's surf-scoured stone: dark, with an olive film of sand-tolerant algae.
            alb=mix(alb*.7,vec3f(.06,.06,.03),.35*smoothstep(.4,.7,n2)*top);
        }
    }
    n=rl_bump(n,h,i.world);
    return RockCover(rl_matte(alb,.2),n,mix(1.,ao,.75));
}

// The attached life's pigments (linear), by mesh and the instance's pick.
fn rl_life_albedo(i:LifeOut,footprint:f32)->vec3f {
    let h=i.traits.x;
    let a=i.color.a;
    let p=i.local;
    let fine=exp(-180.*footprint);
    switch i.mesh {
        case RL_URCHIN_PURPLE, RL_URCHIN_PURPLE+RL_URCHIN_COARSE: { return i.color.rgb*mix(vec3f(.85,1.,.9),vec3f(1.1,.9,1.1),h); }
        case RL_URCHIN_RED, RL_URCHIN_RED+RL_URCHIN_COARSE: { return i.color.rgb*(.8+.4*h); }
        case RL_BAT_STAR: {
            // Patiria miniata: red, orange, purple, yellow or mottled.
            var c=vec3f(.46,.09,.05);
            if h>.3 { c=vec3f(.50,.20,.05); }
            if h>.55 { c=vec3f(.22,.07,.19); }
            if h>.75 { c=vec3f(.36,.24,.08); }
            if h>.88 { c=mix(vec3f(.42,.12,.05),vec3f(.25,.07,.16),step(.5,stone_noise(p*60.))); }
            return c*(.8+.35*mix(.5,stone_noise(p*300.),fine));
        }
        case RL_OCHRE_STAR: {
            // Pisaster ochraceus: purple or orange, a net of pale spines.
            let c=select(vec3f(.20,.05,.17),vec3f(.48,.17,.04),h>.62);
            let spines=rl_cells(p,.009,.4);
            return mix(c,vec3f(.55,.50,.45),spines.x*.6*fine);
        }
        case RL_METRIDIUM: {
            var c=vec3f(.44,.42,.39);
            if h>.55 { c=vec3f(.60,.38,.18); }
            if h>.85 { c=vec3f(.42,.32,.25); }
            // The crown's fine tentacles: a soft, brighter fringe.
            let fringe=stone_noise(vec3f(atan2(p.z,p.x)*40.,length(p.xz)*80.,0.));
            return c*mix(.8,1.05+.15*mix(.5,fringe,fine),a);
        }
        case RL_CORYNACTIS: {
            let c=rl_clone(h);
            return mix(c*.45,mix(c,vec3f(.50,.44,.44),.4*a),smoothstep(.2,.6,a));
        }
        case RL_SPONGE: {
            let osc=rl_cells(p,.03,.22);
            return rl_sponge_colour(h)*(.85+.25*stone_noise(p*140.)*fine)*(1.-.75*osc.x);
        }
        case RL_CORALLINE: { return mix(vec3f(.30,.15,.20),vec3f(.52,.40,.44),a*a); }
        case RL_RED_TUFT: {
            let c=select(vec3f(.12,.025,.03),vec3f(.10,.03,.075),h>.5);
            return c*(.75+.5*a);
        }
        case RL_PTERYGOPHORA, RL_LAMINARIA: {
            // Stipes dark brown and woody; blades olive-brown, paler toward the tips.
            if i.color.b<.6 { return vec3f(.05,.032,.016)*(.8+.4*stone_noise(p*30.)); }
            return mix(vec3f(.12,.085,.026),vec3f(.17,.13,.045),a)*(.85+.3*h);
        }
        case RL_MUSSELS: { return vec3f(.028,.03,.042)*(.8+.6*stone_noise(p*70.)); }
        case RL_BARNACLES: { return mix(vec3f(.44,.42,.37),vec3f(.10,.09,.08),smoothstep(.75,1.,a)); }
        case RL_SHELL_CLAM: { return vec3f(.52,.49,.43)*(.8+.3*h); }
        case RL_SHELL_MUSSEL: { return mix(vec3f(.035,.04,.055),vec3f(.30,.30,.32),step(.7,h)); }
        default: { return i.color.rgb; }
    }
}

@fragment fn fs_life(i:LifeOut,@builtin(front_facing) front:bool)->@location(0) vec4f {
    let eye=view.eye_time.xyz;
    let world=i.world+eye;
    let d=length(i.world);
    // The habitat window's far fade (habitat.wgsl); small life fades out
    // before the window's outer ring drops it (reef_life.rs `upload`).
    let flags=u32(i.traits.z+.5);
    let far_rock=(flags&RL_FAR_ROCK)!=0u;
    if far_rock {
        if d>KF_FAR_FADE.x && grain(floor(world*74.))<smoothstep(KF_FAR_FADE.x,KF_FAR_FADE.y,d) { discard; }
    } else if d>10. && grain(floor(world*74.))<smoothstep(10.,15.,d) { discard; }
    let small=(flags&1u)!=0u;
    let fade=rl_fade(i.mesh);
    if small && fade.y-fade.x>.2 && grain(floor(world*97.)+3.)<smoothstep(fade.x,fade.y,d) { discard; }
    let footprint=max(length(dpdx(i.world)),length(dpdy(i.world)));
    var n=normalize(i.normal+vec3f(0.,1e-6,0.));
    var alb:vec3f;
    var ao=1.;
    let rock=rl_rock(i.mesh);
    if rock {
        let c=rl_rock_cover(i,world,n,footprint);
        alb=c.alb; n=c.n; ao=c.ao;
    } else {
        if !front { n=-n; }
        alb=rl_matte(rl_life_albedo(i,footprint),.3)*.72;
    }
    let v=normalize(-i.world);
    var sun=light.dir.xyz;
    if CANOPY_LIGHT { sun=-refract(-sun,vec3f(0.,1.,0.),1./1.333); }
    let lambert=max(dot(n,sun),0.);
    var ambient=mix(light.ground.rgb,light.sky.rgb,clamp(.52+.46*n.y,0.,1.))+light.ambient.rgb;
    if CANOPY_LIGHT { ambient+=reef_sky(n)*light.ambient.w*light.environment.w; }
    var radiance=alb*(ambient*ao+light.key.rgb*lambert*mix(1.,ao,.5))/3.14159;
    if rl_sways(i.mesh) || i.mesh==RL_CORYNACTIS {
        // Thin algal blades and anemone tissue pass some light through.
        radiance+=alb*light.key.rgb*.10*max(-dot(n,sun),0.);
    }
    if i.mesh==RL_MUSSELS || i.mesh==RL_SHELL_MUSSEL {
        let hv=normalize(sun+v); radiance+=light.key.rgb*.05*pow(max(dot(n,hv),0.),40.);
    }
    return vec4f(max(radiance,vec3f(0.)),1.);
}
