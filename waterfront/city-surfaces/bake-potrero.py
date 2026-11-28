"""Fit the measured hillside streets on the same triangular lattice used for wheels and road meshes."""
import json
import math
from pathlib import Path

import numpy as np

here = Path(__file__).resolve().parent
tiles = here.parents[1] / 'public/tiles/sf'
roads = json.loads((tiles / 'roads.json').read_text())['edges']
short_bumps = json.loads((here / 'street-grades.json').read_text())
# 25th from Wisconsin to De Haro, Littlefield Terrace, and the adjoining approach.
blocks = {'c1415000', 'c1416000', 'c8414000', 'c4640103', 'c1417000', 'c1414002'}
fields = {}
def survey(x, z):
    key = f't{x // 500}_{z // 500}'
    if key not in fields:
        g = json.loads((tiles / (key + '.collider.json')).read_text())['ground']
        for i, cm in short_bumps.get(key, []):
            g['heights'][i] += cm / 100
        fields[key] = g
    g = fields[key]
    return g['heights'][(z-g['z0'])//10*g['nx'] + (x-g['x0'])//10]

def supports(x,z):
    gx,gz = 10*math.floor(x/10),10*math.floor(z/10)
    u,v = (x-gx)/10,(z-gz)/10
    if u+v <= 1:
        return {(gx,gz):1-u-v,(gx+10,gz):u,(gx,gz+10):v}
    return {(gx+10,gz+10):u+v-1,(gx,gz+10):1-u,(gx+10,gz):1-v}

def samples(edge):
    points=np.array(edge['points'])
    lengths=np.linalg.norm(np.diff(points,axis=0),axis=1)
    stations=np.r_[0,np.cumsum(lengths)]
    for s in np.arange(0,stations[-1],2):
        i=min(len(lengths)-1,int(np.searchsorted(stations[1:],s,side='right')))
        direction=(points[i+1]-points[i])/lengths[i]
        center=points[i]+direction*(s-stations[i])
        yield center,np.array([-direction[1],direction[0]]),min(s,stations[-1]-s)

# Fit cross-street differences directly. A centre height anchor keeps the hill's
# longitudinal profile; approach weights ease off where intersecting grades must meet.
eq=[]
for edge in roads:
    if edge['id'] not in blocks: continue
    for center,across,end_distance in samples(edge):
        mid=supports(*center)
        eq.append((mid,0,2.5))
        weight=min(1,end_distance/13)
        for offset in [-.48,-.24,.24,.48]:
            lateral=edge['widthM']*offset
            side=supports(*(center+across*lateral))
            delta=side.copy()
            for node,coeff in mid.items():delta[node]=delta.get(node,0)-coeff
            crossfall=sum(w*survey(*node) for node,w in delta.items())
            # Retain the measured direction of drainage up to a two-percent slope.
            target=np.clip(crossfall,-abs(lateral)*.02,abs(lateral)*.02)
            eq.append((delta,(target-crossfall)*weight,1.8))
nodes=sorted({node for row,_,_ in eq for node,w in row.items() if w>0 or w<0})
index={node:i for i,node in enumerate(nodes)}
for node in nodes:eq.append(({node:1},0,.21))
A=np.zeros((len(eq),len(nodes)));b=np.zeros(len(eq))
for n,(row,target,w) in enumerate(eq):
    for node,coef in row.items():
        if coef:A[n,index[node]]=coef*w
    b[n]=target*w
fit=np.linalg.lstsq(A,b,rcond=None)[0]
result=[[x,z,round(100*(survey(x,z)+h))] for (x,z),h in zip(nodes,fit) if abs(h)>.008]
(here/'potrero-heights.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
print(len(result),'road lattice samples fitted')
