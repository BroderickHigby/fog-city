"""Fit Lincoln Boulevard to the USGS 3DEP road profile on the game's terrain lattice.

Run with a float32 3DEP export covering (-122.4856,37.7869,-122.4518,37.8075)
in EPSG:4326. The 1690 by 1030 raster samples bare earth at roughly two metres.
"""
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d, map_coordinates, median_filter

here = Path(__file__).resolve().parent
tiles = here.parents[1] / 'public/tiles/sf'
roads = json.loads((tiles / 'roads.json').read_text())['edges']
edges = sorted((e for e in roads if e['name'] == 'Lincoln Blvd' and
                'c19435000' <= e['id'] <= 'c19461000'), key=lambda e: e['id'], reverse=True)
points = []
for edge in edges:
    assert not points or points[-1] == edge['points'][0], edge['id']
    points.extend(edge['points'][bool(points):])
points = np.array(points)
vectors = np.diff(points, axis=0)
lengths = np.linalg.norm(vectors, axis=1)
direction = vectors / lengths[:, None]
stations = np.r_[0, np.cumsum(lengths)]
sample_s = np.linspace(0, stations[-1], int(stations[-1] / 2) + 1)
center = np.column_stack([np.interp(sample_s, stations, axis) for axis in points.T])
index = np.searchsorted(stations[1:], sample_s, side='left').clip(0, len(lengths)-1)
normal = np.column_stack((-direction[index, 1], direction[index, 0]))
dem = np.array(Image.open(sys.argv[1]))
def elevation(x, z):
    lon, lat = -122.3937 + x / 88075.7734, 37.7955 - z / 110992.5853
    col = (lon + 122.4856) / .0338 * dem.shape[1] - .5
    row = (37.8075 - lat) / .0206 * dem.shape[0] - .5
    assert np.all((col >= 0) & (col < dem.shape[1]) & (row >= 0) & (row < dem.shape[0]))
    return map_coordinates(dem, [row, col], order=1)
measured = np.median([elevation(*(center + d*normal).T) for d in (-2,0,2)], axis=0)
assert np.all((measured > 0) & (measured < 200))
# An elevated crossing can imprint its abutment on bare-earth data. Bridge the
# short outlier, then soften survey noise without ironing out the hills.
baseline = median_filter(measured, size=31, mode='nearest')
bad = np.abs(measured - baseline) > 1.25
profile = gaussian_filter1d(np.interp(sample_s, sample_s[~bad], measured[~bad]), 5, mode='nearest')
fields = {}
def raw(x, z):
    tile = f't{x // 500}_{z // 500}'
    if tile not in fields:
        fields[tile] = json.loads((tiles / (tile + '.collider.json')).read_text())['ground']
    g = fields[tile]
    return g['heights'][(z-g['z0'])//10*g['nx'] + (x-g['x0'])//10]
def ease(t):
    t = np.clip(t, 0, 1)
    return t*t*(3-2*t)
def project(x, z, vertices, tangent, spans, chain):
    delta = np.array([x,z])-vertices[:-1]
    along = np.clip(np.sum(delta*tangent,axis=1),0,spans)
    distance = np.linalg.norm(delta-along[:,None]*tangent,axis=1)
    i = np.argmin(distance)
    return chain[i]+along[i], distance[i]

def road_nodes(line):
    nodes = set()
    for x, z in line[::2]:
        cx, cz = int(np.floor(x/10))*10, int(np.floor(z/10))*10
        nodes.update((cx+i,cz+j) for i in range(-30,41,10) for j in range(-30,41,10))
    return nodes

# Meet the first part of each joining street on its own measured grade. Taper
# back along its direction of travel so turning off Lincoln does not create a lip.
branch = {}
approaches = []
joins = {edge[k] for edge in edges for k in ('a','b')}
for edge in roads:
    if edge['name']=='Lincoln Blvd' or edge.get('bridge') or edge.get('tunnel') or edge.get('gradeSeparated'):
        continue
    for end in ('a','b'):
        if edge[end] not in joins: continue
        line = np.array(edge['points'] if end=='a' else edge['points'][::-1])
        seg = np.diff(line,axis=0)
        spans = np.linalg.norm(seg,axis=1)
        if np.any(spans<.01): continue
        tangent = seg/spans[:,None]
        chain = np.r_[0,np.cumsum(spans)]
        finish = min(145,chain[-1])
        ss = np.linspace(0,finish,max(2,int(finish/2)+1))
        xy = np.column_stack([np.interp(ss,chain,axis) for axis in line.T])
        sid = np.searchsorted(chain[1:],ss,side='left').clip(0,len(spans)-1)
        norm = np.column_stack((-tangent[sid,1],tangent[sid,0]))
        try: center_h = np.median([elevation(*(xy+d*norm).T) for d in (-2,0,2)],axis=0)
        except AssertionError: continue  # outside the Lincoln survey
        if np.any(center_h<0): continue
        hh = gaussian_filter1d(median_filter(center_h,7,mode='nearest'),4,mode='nearest')
        main_s,_ = project(*xy[0],points,direction,lengths,stations)
        hh += (np.interp(main_s,sample_s,profile)-hh[0])*np.exp(-ss/18)
        approaches.append((xy,norm,ss,hh,min(1,finish/50)*ease(min(main_s,stations[-1]-main_s)/50)))
        for x,z in road_nodes(xy):
            s,d = project(x,z,line,tangent,spans,chain)
            weight = ease((24-d)/11)*ease((finish-s)/min(80,finish))
            weight *= ease(min(main_s,stations[-1]-main_s)/50)
            if weight>branch.get((x,z),(0,0))[0]:
                branch[x,z] = (weight,(np.interp(s,ss,hh)-raw(x,z))*weight)
nodes = road_nodes(center) | set(branch)
result = []
for x,z in sorted(nodes):
    s,d = project(x,z,points,direction,lengths,stations)
    weight = ease((32-d)/12) * ease(min(s,stations[-1]-s)/50)
    branch_w, branch_change = branch.get((x,z),(0,0))
    # Give the outgoing road its own slope as soon as it clears the intersection.
    weight *= 1-branch_w*ease((d-18)/11)
    change = weight*(np.interp(s,sample_s,profile)-raw(x,z)) + (1-weight)*branch_change
    cm = round(100*change)
    if cm: result.append([x,z,cm])
# Fit the triangles at junctions to points on both streets. At a skew junction a
# square lattice node can support the sidewalk on Lincoln and a wheel on the turn.
# A hard switch between the two target profiles would transfer the bump to the turn.
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import lsqr
ordered = [(x,z) for x,z,_ in result]
lookup = {node:i for i,node in enumerate(ordered)}
prior = {node:raw(*node)+cm/100 for node,(_,_,cm) in zip(ordered,result)}
rows,columns,values,rhs = [],[],[],[]
def triangle(x,z):
    gx,gz = 10*int(np.floor(x/10)),10*int(np.floor(z/10))
    u,v = (x-gx)/10,(z-gz)/10
    if u+v<=1:
        support=[(gx,gz,1-u-v),(gx+10,gz,u),(gx,gz+10,v)]
    else:
        support=[(gx+10,gz+10,u+v-1),(gx,gz+10,1-u),(gx+10,gz,1-v)]
    return support

def constrain(x,z,h,weight,blend=1):
    support=triangle(x,z)
    h=blend*h+(1-blend)*sum(k*raw(x,z) for x,z,k in support)
    residual=h-sum(k*(prior[x,z] if (x,z) in prior else raw(x,z)) for x,z,k in support)
    for x,z,k in support:
        if (x,z) in lookup:
            rows.append(len(rhs)); columns.append(lookup[x,z]);values.append(weight*k)
    rhs.append(weight*residual)
for xy,norm,ss,hh,blend in approaches:
    for i in range(0,len(ss),2):
        weight=blend*ease((ss[-1]-ss[i])/min(65,ss[-1]))
        if weight<.01:continue
        for d in (-4,0,4):
            constrain(*(xy[i]+d*norm[i]),hh[i],weight,weight)
for i in range(0,len(sample_s),2):
    weight=2.8*ease(min(sample_s[i],stations[-1]-sample_s[i])/50)
    for d in (-9,-4,0,4,9):
        constrain(*(center[i]+d*normal[i]),profile[i],weight,weight/2.8)
A=coo_matrix((values,(rows,columns)),shape=(len(rhs),len(ordered))).tocsr()
adjustment=lsqr(A,rhs,damp=.35,atol=1e-6,btol=1e-6)[0]
result=[[x,z,round(cm+100*float(np.clip(dh,-.85,.85)))] for (x,z,cm),dh in zip(result,adjustment)]
# Limit any new short ramp on a joining street, particularly the roads that
# climb beside Lincoln for a while before peeling away. Split the correction
# across the supporting vertices of both ends of each eight-metre wheel track.
heights = {(x,z):raw(x,z)+cm/100 for x,z,cm in result}
constraints = []
for xy,norm,ss,hh,blend in approaches:
    for d in (-2,0,2):
        track = xy+norm*d
        for i in range(len(track)-4):
            coeff = {}
            for sign,pos in ((-1,track[i]),(1,track[i+4])):
                for x,z,k in triangle(*pos):
                    coeff[x,z] = coeff.get((x,z),0)+sign*k
            original = sum(k*raw(*node) for node,k in coeff.items())
            limit = max(.14*(ss[i+4]-ss[i]),abs(original))+.04
            fixed = sum(k*raw(*node) for node,k in coeff.items() if node not in heights)
            free = [(node,k) for node,k in coeff.items() if node in heights and abs(k)>.001]
            norm2 = sum(k*k for _,k in free)
            if norm2 > .01: constraints.append((free,norm2,fixed,limit))
for sweep in range(28):
    excess = 0
    for free,norm2,fixed,limit in constraints:
        rise = fixed+sum(k*heights[n] for n,k in free)
        violation = rise-min(limit,max(-limit,rise))
        if abs(violation)<.003: continue
        excess = max(excess,abs(violation))
        for n,k in free: heights[n] -= k*violation/norm2
    if excess < .005:break
result = [[x,z,round(100*(h-raw(x,z)))] for (x,z),h in heights.items()]
(here/'lincoln-deltas.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
print(len(result), 'lattice deltas along', round(stations[-1]), 'm of Lincoln Blvd')
