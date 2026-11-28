export function panoLink(lat,lon,heading,pano) {
  const url=new URL('https://www.google.com/maps/@');
  url.search=new URLSearchParams({api:'1',map_action:'pano',viewpoint:lat.toFixed(6)+','+lon.toFixed(6),
    heading:heading.toFixed(1),pitch:'0',fov:'80'}).toString();
  if(pano)url.searchParams.set('pano',pano);
  return url.href;
}
