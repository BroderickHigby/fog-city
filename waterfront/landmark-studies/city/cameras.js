const el = id => document.getElementById(id);
const anchor = (href,textContent) => Object.assign(document.createElement('a'),{href,textContent});

export function cameraStudies(root) {
  let playable = new Map();
  let catalog = [], current = null, frames = [], version = 0;
  const selector = el('capture'), photo = el('camera-photo'), overlay = el('reprojection');

  function draw() {
    const frame = frames[Number(el('frame').value)];
    if (!frame || !photo.clientWidth) return;
    const dpr = Math.min(devicePixelRatio,2);
    const width = photo.clientWidth, height = photo.clientHeight;
    overlay.width = Math.round(width*dpr); overlay.height = Math.round(height*dpr);
    const ctx = overlay.getContext('2d');
    ctx.setTransform(dpr,0,0,dpr,0,0);
    if (!el('marks').checked) return;
    for (const [x,y,u,v] of frame.measurements) {
      ctx.strokeStyle='#1d241e'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(x*width,y*height);ctx.lineTo(u*width,v*height);ctx.stroke();
      ctx.fillStyle='#ffbd41';ctx.beginPath();ctx.arc(x*width,y*height,3,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#003e40';ctx.fillRect(u*width-1.75,v*height-1.75,3.5,3.5);
      ctx.fillStyle='#88ffff';ctx.fillRect(u*width-1,v*height-1,2,2);
    }
  }

  function frameChanged() {
    const frame = frames[Number(el('frame').value)];
    if (!frame) return;
    photo.src = new URL('registered-photos/'+frame.photoId+'.webp',root);
    photo.alt = frame.title;
    el('camera-credit').replaceChildren(anchor(frame.source,frame.title),' · '+frame.author+' · ',
      frame.licenseUrl ? anchor(frame.licenseUrl,frame.license) : frame.license);
    if (playable.has(frame.photoId)) {
      el('camera-credit').append(' · ',anchor('../../?photo='+frame.photoId+'&weather=clear',
        'Drive nearby · '+playable.get(frame.photoId)+' m'));
    }
    if (frame.independent) {
      el('fit').textContent=frame.measurements.length+' held-out matches shown · '+
        current.holdout.medianErrorPixels.toFixed(2)+' px median error across '+current.holdout.inliers+
        ' pose inliers at '+frame.pixels.join(' × ')+' px. The reconstruction excluded this camera.';
    } else {
      el('fit').textContent=frame.measurements.length
        ? frame.measurements.length.toLocaleString()+' training observations · '+
          frame.meanErrorPixels.toFixed(2)+' px mean reprojection error at '+frame.pixels.join(' × ')+' px'
        : 'COLMAP estimated this camera pose. No triangulated points survived filtering in this photograph.';
    }
    draw();
  }

  async function choose(id) {
    const token = ++version;
    current = catalog.find(s=>s.id===id) ?? null;
    selector.value = current?.id ?? '';
    const url = new URL(location.href);
    if (current) url.searchParams.set('study',current.id); else url.searchParams.delete('study');
    history.replaceState(null,'',url);
    frames=[];el('frames').hidden=true;el('camera-status').textContent='';
    if (!current) return;
    el('camera-status').textContent='Loading registered photographs…';
    const base = new URL(current.url+'/',root);
    try {
      const response = await fetch(new URL('observations.json',base));
      if (!response.ok) throw Error('Camera study unavailable');
      const result = await response.json();
      if (version!==token) return;
      frames=result.frames;
      if (!frames.length) throw Error('There are no measurable views in this set');
      const options = frames.map((f,i)=>new Option((i+1)+' · '+f.title,i));
      el('frame').replaceChildren(...options);
      const cloud=anchor(new URL('sparse.ply',base),'Download sparse point cloud');
      el('camera-status').replaceChildren(current.registered+' camera positions · '+
        current.points.toLocaleString()+' triangulated points · ',cloud);
      if (Number.isFinite(result.medianTriangulationDegrees)) {
        el('camera-status').append(' · '+result.medianTriangulationDegrees.toFixed(2)+'° median triangulation angle');
      }
      if (current.holdout) {
        const test=current.holdout;
        const frame=frames.find(f=>f.photoId===test.photoId);
        const outcome=test.status==='localized' ? 'localized with '+test.inliers+' inliers'
          : test.status==='insufficient-independent-views' ? 'too few independent photographs remain after related views were excluded'
          : test.status==='disconnected-training-set' ? 'remaining photos could not reconstruct a connected scene'
          : 'could not be localized from the remaining cameras';
        el('camera-status').append(document.createElement('br'),'Withheld photograph · ',
          frame ? anchor(frame.source,frame.title) : String(test.photoId),' · '+outcome);
        if (test.nearDuplicatesExcluded || test.relatedViewsExcluded) {
          el('camera-status').append(' · '+((test.nearDuplicatesExcluded ?? 0)+(test.relatedViewsExcluded ?? 0))+
            ' related or near-duplicate views excluded');
        }
        if (frame && test.measurements?.length) {
          const index=frames.length;
          frames.push({...frame, independent:true, measurements:test.measurements});
          el('frame').add(new Option('Withheld view · '+frame.title, index));
          const show=document.createElement('button');
          show.type='button';show.textContent='Show held-out matches';
          show.onclick=()=>{el('frame').value=String(index);frameChanged();};
          el('camera-status').append(' · ',show);
        }
        if(Number.isFinite(test.medianErrorPixels) && Number.isFinite(test.p90ErrorPixels)){
          el('camera-status').append(' · '+test.medianErrorPixels.toFixed(2)+' px median and '+
            test.p90ErrorPixels.toFixed(2)+' px 90th-percentile error on held-out pose inliers');
        }
      }
      el('frames').hidden=false;
      frameChanged();
    } catch (error) {
      if (version===token) el('camera-status').textContent=error.message;
    }
  }

  selector.onchange = ()=>choose(selector.value);
  el('frame').onchange=frameChanged;el('marks').onchange=draw;photo.onload=draw;
  new ResizeObserver(draw).observe(photo);

  return (studies, district, initialId, streets)=>{
    playable=streets;
    catalog=studies.filter(s=>!district||s.districts.includes(district.id));
    selector.replaceChildren(new Option('Choose a camera study',''),...catalog.map(s=>
      new Option(s.name+' · '+s.registered+' views · '+s.points.toLocaleString()+' points',s.id)));
    el('camera-studies').hidden = !catalog.length;
    choose(initialId ?? '');
  };
}
