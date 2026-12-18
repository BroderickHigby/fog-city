"""Build Fog City's four-seat electric convertible. Blender frame: +Y forward, +Z up."""
import math
import os
import sys
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import generate_cab as cab
import bpy
from mathutils import Matrix, Vector

fc = cab.fc
PI = math.pi
FRONT, REAR = 2.34, -2.36
COWL, DECK = 1.20, -1.43
ARCH = .401
AXLE = cab.AXLE
# Longitudinal stations: half width, belt and centre skin heights.
STATIONS = [
    (REAR,.814,.980,1.005),(-2.24,.891,1.034,1.055),(-2.00,.930,1.098,1.082),
    (-1.65,.953,1.129,1.105),(-1.35,.950,1.124,1.097),(-.86,.912,1.064,1.049),
    (-.32,.910,1.013,1.020),(.38,.920,.985,.995),(.91,.935,.990,1.000),
    (1.22,.951,.983,.988),(1.55,.946,.973,.954),(1.85,.923,.924,.898),
    (2.10,.884,.875,.851),(2.25,.842,.829,.822),(FRONT,.787,.799,.807)]
# Outside skin sections, from the sill up to the rolled shoulder.
SECTION = [(.88,0),(.947,.026),(.987,.096),(1.005,.173),(.999,.225),
           (.989,.405),(1.007,.706),(1,.825),(.993,.927),(.970,.981),(.931,1)]
DOORS = {'F':(.997,-.34), 'R':(-.34,-1.195)}
HINGE_X = cab.HINGE[0]
REAR_SEAT_Y, REAR_SEAT_Z = -.674, .388
CUSHION_TILT, BACK_TILT = .094, .195

@lru_cache(maxsize=None)
def profile(y):
    return cab.smooth_table(STATIONS,y)

def low(y):
    d=min(abs(y-AXLE),abs(y+AXLE))
    # Lower ends of the wheel opening blend down to the sill.
    if d<ARCH: return .344+math.sqrt(max(0,ARCH*ARCH-d*d))
    inset=max(0,min(1,(-y-1.95)/.34))
    return .211+.133*max(0,1-(d-ARCH)/.055)**2 - .088*inset

def wrap(y,x,z):
    nose=max(0,(y-1.71)/(FRONT-1.71))**2
    rear=max(0,(-y-1.74)/(-REAR-1.74))**2
    return y-nose*(.34*(abs(x)/.89)**2.7+.082*max(0,1-z/.64)**2)+rear*(.29*(abs(x)/.89)**2.8+.081*max(0,1-z/.70)**2)

def side(y,i,s):
    w,top,_=profile(y); f,t=SECTION[i]
    bottom=low(y)
    z=bottom+(top-bottom)*t
    x=s*w*f
    return x,wrap(y,x,z),z

def side_x(y,z):
    points=[side(y,i,1) for i in range(len(SECTION))]
    for a,b in zip(points,points[1:]):
        if z<=b[2]:
            return a[0]+(b[0]-a[0])*max(0,min(1,(z-a[2])/max(.00001,b[2]-a[2])))
    return points[-1][0]

def deck(y,u):
    w,edge,centre=profile(y)
    x=u*w*SECTION[-1][0]
    bonnet=max(0,min(1,(y-COWL+.03)/.19,(FRONT-y)/.25))
    z=centre+(edge-centre)*abs(u)**2+.043*bonnet*math.exp(-((abs(u)-.70)/.16)**2)
    return x,wrap(y,x,z),z

def surface(mb, points, mat, normal, smooth=True):
    mb.poly_n(points,mat,normal,smooth=smooth)

def make_materials():
    m=cab.materials()
    def set_color(key,color):
        bsdf=m[key].node_tree.nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value=(*fc.hex_rgb(color),1)
    set_color('paint','#ffbe27');set_color('upholstery','#292a2c');set_color('interior','#20242a')
    set_color('glass','#7796a2')
    m['glass'].node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value=.18
    m['satin']=fc.material('satin nickel','#a8aeb4',.28,.86)
    m['insert']=fc.material('seat insert','#3f4245',.82)
    m['stitch']=fc.material('seat seam','#686a68',.78)
    m['lens']=fc.material('sensor optical glass','#122732',.11,.52)
    m['blue']=fc.material('sensor blue stripe','#339aec',.25,.32)
    m['icon']=fc.material('bay teal screenprint','#14666b',.4,.12)
    m['vermilion']=fc.material('bridge vermilion screenprint','#c45632',.4,.12)
    m['lettering']=fc.material('Fog City door lettering',image=str(HERE/'fog-city-lettering.png'),alpha_clip=.4,rough=.35)
    bpy.data.images['fog-city-lettering.png'].pack()
    m['ruby']=fc.material('smoked garnet lens','#451922',.15,.28)
    m['flute']=fc.material('ruby optical flute','#84313a',.22,.49)
    m['lip']=fc.material('lens perimeter gasket','#271e24',.42,.10)
    m['stop']=fc.material('light_stop_cells','#9d171e',.17,.14,emission='#ca1523')
    m['centre']=fc.material('light_stop_centre','#6e1820',.22,.17,emission='#c92027')
    return m

def body_and_doors(root,m,cabin):
    body=fc.MeshBuilder()
    doors={}
    for axle,(front,back) in DOORS.items():
        for s in (-1,1):
            panel=fc.MeshBuilder();pivot=(s*HINGE_X,front,cab.SILL_Z)
            panel.push(Matrix.Translation(-Vector(pivot)))
            doors[axle,s]=(panel,pivot)
    def owner(y,s):
        for axle,(front,back) in DOORS.items():
            if back<y<front: return doors[axle,s][0]
        return body
    knots={FRONT,REAR,COWL,DECK, *(r[0] for r in STATIONS)}
    for front,back in DOORS.values():knots.update([front,back])
    for i in range(94):knots.add(REAR+(FRONT-REAR)*i/93)
    for axle in (-AXLE,AXLE):
        knots.update(axle+ARCH*math.cos(i*PI/36) for i in range(37))
        knots.update([axle+ARCH+.055,axle-ARCH-.055])
    ys=cab.dedupe(knots,eps=.00001)
    for s in (-1,1):
        for a,b in zip(ys,ys[1:]):
            mid=(a+b)*.5; panel=owner(mid,s)
            for i in range(len(SECTION)-1):
                mat=m['graphite'] if i<2 else m['trim'] if i==2 else m['paint']
                surface(panel,[side(a,i,s),side(b,i,s),side(b,i+1,s),side(a,i+1,s)],mat,(s,0,.05))
            # Rolled belt, door card and the open tub. The side stays open when the door swings.
            p,q=side(a,-1,s),side(b,-1,s)
            ia,ib=(s*.786,p[1],p[2]-.017),(s*.786,q[1],q[2]-.017)
            if DECK<mid<COWL:
                surface(panel,[p,q,ib,ia],m['interior'],(0,0,1))
                surface(panel,[ia,ib,(ib[0],ib[1],low(b)+.02),(ia[0],ia[1],low(a)+.02)],m['interior'],(-s,0,0))
            # The bay-teal coachline follows the rocker and the opening doors.
            if -1.91<mid<1.00:
                strip=[]
                for y,t in [(a,0),(b,0),(b,.005),(a,.005)]:
                    x,fy,z=side(y,4,s);strip.append((x+s*.002,fy,z+t))
                surface(panel,strip,m['icon'],(s,0,0))
            # Wheel-well return from the cut outer skin toward the tire.
            p,q=side(a,0,s),side(b,0,s)
            surface(body,[p,q,(s*.67,q[1],q[2]),(s*.67,p[1],p[2])],m['under'],(0,0,-1))
            if not DECK<mid<COWL:
                for i in range(10):
                    u,v=s*i/10,s*(i+1)/10
                    surface(body,[deck(a,u),deck(a,v),deck(b,v),deck(b,u)],m['paint'],(0,0,1))
        for axle,(front,back) in DOORS.items():
            panel,pivot=doors[axle,s]
            for y,normal in ((front,1),(back,-1)):
                # Shadow gap follows the rolled shoulder, same cut on the jamb and door card.
                outer=[side(y,i,s) for i in range(len(SECTION))]
                cab.surface_line(panel,[(p[0]+s*.001,p[1],p[2]) for p in outer],m['trim'],.0032)
                for p,q in zip(outer,outer[1:]):
                    surface(panel,[p,q,(s*.786,q[1],q[2]),(s*.786,p[1],p[2])],m['graphite'],(0,normal,0))
            y=back+.19; z=profile(y)[1]-.122
            cab.rbox(panel,(s*(side_x(y,z)+.003),y,z),(.016,.158,.037),.011,m['graphite'],3)
            cab.rbox(panel,(s*(side_x(y,z)+.012),y+.003,z+.002),(.015,.145,.028),.009,m['paint'],3)
            cab.rbox(panel,(s*.766,(front+back)/2,.657),(.066,(front-back)*.60,.060),.022,m['upholstery'],3)
            cab.rbox(panel,(s*.752,front-.12,.745),(.020,.083,.031),.009,m['satin'],2)
            if axle=='F':
                # Project the print onto the stamped door in strips. Reader's right
                # points in opposite directions on the two sides of the vehicle.
                def print_point(u,v):
                    y=.325+s*(u-.5)*1.15
                    z=.407+v*.459
                    return (s*(side_x(y,z)+.0035),y,z)
                for i in range(12):
                    for j in range(6):
                        uv=[(i/12,j/6),((i+1)/12,j/6),((i+1)/12,(j+1)/6),(i/12,(j+1)/6)]
                        panel.poly_n([print_point(*q) for q in uv],m['lettering'],(s,0,0),smooth=True,uv=uv)
            # Teal skyline and a vermilion suspension span on the rear door.
            if axle=='R':
                skyline=[(back+.08,0),(back+.10,.048),(back+.17,.048),(back+.17,.091),
                         (back+.21,.091),(back+.23,.221),(back+.25,.092),(back+.30,.081),
                         (back+.32,.055),(back+.37,.055),(back+.37,.118),(back+.42,.118),
                         (back+.42,.071),(back+.52,.071),(back+.54,.049),(back+.62,.049),(back+.63,0)]
                def citypoint(y,rise):
                    z=max(.442,low(y)+.12)+rise
                    return (s*(side_x(y,z)+.0023),y,z)
                for (ya,ha),(yb,hb) in zip(skyline,skyline[1:]):
                    if yb>ya and max(ha,hb)>0:
                        surface(panel,[citypoint(ya,0),citypoint(yb,0),citypoint(yb,hb+.0002),citypoint(ya,ha+.0002)],m['icon'],(s,0,0))
                def bridge_point(t,z):
                    y=-1.14+.71*t
                    return (s*(side_x(y,z)+.005),y,z)
                def bridge_line(stations,r):
                    cab.polyline(panel,[bridge_point(t,z) for t,z in stations],r,m['vermilion'],6)
                bridge_line([(0,.625),(.5,.598),(1,.582)],.007)
                for t,z in [(.21,.772),(.77,.739)]:
                    bridge_line([(t,z-.175),(t,z)],.010)
                cable=[(0,.653),(.21,.772)]
                for k in range(1,17):
                    span=k/16
                    t=.21+.56*span
                    z=.772-.033*span-.31*span*(1-span)
                    cable.append((t,z))
                    if k%3==0:bridge_line([(t,.625-.043*t),(t,z)],.003)
                bridge_line(cable+[(1,.623)],.005)
            code=axle+('R' if s>0 else 'L')
            door=cab.V.weld(panel).build('door_'+code,parent=root,location=pivot,sharp_angle=54)
            door['door']=code;door['hingeAxis']=[0,1,0];door['openAngle']=s*math.radians(68)
            if code=='RR':
                door['boardPoint']=[1.33,0,1.08];door['seatPoint']=cabin['rearRight']['hip']
        # Finish the exposed sill and rear wheel housing when passengers open the door.
        cab.rbox(body,(s*.800,-.666,.282),(.140,.782,.045),.019,m['graphite'],3)
        cab.rbox(body,(s*.812,-.657,.309),(.095,.649,.011),.004,m['satin'],2)
        for axle in (-AXLE,AXLE):
            for k in range(36):
                a,b=PI*k/36,PI*(k+1)/36
                def inner(t,x):
                    return (s*x,axle+ARCH*math.cos(t),.344+ARCH*math.sin(t))
                surface(body,[inner(a,.64),inner(a,.911),inner(b,.911),inner(b,.64)],m['under'],(0,0,-1))
                surface(body,[inner(a,.64),inner(b,.64),(s*.64,axle,.345)],m['under'],(s,0,0))
            lip=[]
            for k in range(49):
                t=PI*k/48;y=axle+ARCH*math.cos(t);z=.344+ARCH*math.sin(t)
                lip.append((s*(profile(y)[0]*.985),y,z+.005))
            cab.polyline(body,lip,.014,m['trim'],6)
    body.box(-.786,DECK,.203,.786,COWL,.268,m['under'])
    body.box(-.779,DECK,.268,.779,COWL,.271,m['interior'])
    for y,n in [(COWL,-1),(DECK,1)]:
        for i in range(24):
            a,b=deck(y,(i-12)/12),deck(y,(i-11)/12)
            surface(body,[a,b,(b[0],y,.267),(a[0],y,.267)],m['interior'],(0,n,0))
    for y,sgn in [(FRONT,1),(REAR,-1)]:
        def section(u,i):
            x,_,z=side(y,i,1)
            if i==len(SECTION)-1:return deck(y,u)
            z+=(deck(y,u)[2]-side(y,-1,1)[2])*SECTION[i][1]**3
            return u*x,wrap(y,u*x,z),z
        for i in range(len(SECTION)-1):
            for j in range(36):
                u,v=(j-18)/18,(j-17)/18
                surface(body,[section(u,i),section(v,i),section(v,i+1),section(u,i+1)],m['paint'],(0,sgn,0))
    return body

def face(y,x,z,d):
    return x,wrap(y,x,z)+(d if y>0 else -d),z

def fascia(body,m):
    # Each trim strip follows the curved bumper, even across the middle of the grille.
    def strip(y,stations,material,d):
        for (xa,la,ha),(xb,lb,hb) in zip(stations,stations[1:]):
            count=max(1,math.ceil(abs(xb-xa)/.026))
            for j in range(count):
                corners=[]
                for t,top in [(j/count,False),((j+1)/count,False),((j+1)/count,True),(j/count,True)]:
                    x=xa+(xb-xa)*t;z=ha+(hb-ha)*t if top else la+(lb-la)*t
                    corners.append(face(y,x,z,d))
                surface(body,corners,material,(0,1 if y>0 else -1,0))
    def symmetrical(y,half,mat,d):
        whole=[(-x,l,h) for x,l,h in reversed(half[1:])]+half
        strip(y,whole,mat,d)
    grille=[(0,.407,.735),(.28,.414,.734),(.394,.438,.731),(.446,.481,.718),(.466,.548,.696),(.461,.653,.674)]
    symmetrical(FRONT,grille,m['trim'],.008)
    border=[face(FRONT,x,t,.014) for x,_,t in grille]+[face(FRONT,x,b,.014) for x,b,_ in reversed(grille)]
    for s in (-1,1):cab.polyline(body,[(s*x,y,z) for x,y,z in border],.008,m['satin'],6)
    for row in range(8):
        z=.435+row*.037
        for col in range(-10,11):
            x=(col+(row%2)*.5)*.044
            if abs(x)>.396+.042*math.sin((z-.435)/.28*PI):continue
            points=[face(FRONT,x+dx,z+dz,.016) for dx,dz in [(-.022,0),(-.011,.012),(.011,.012),(.022,0),(.011,-.012)]]
            cab.polyline(body,points,.0022,m['graphite'],4)
    symmetrical(FRONT,[(0,.252,.350),(.48,.257,.349),(.67,.272,.368),(.75,.303,.352),(.79,.31,.32)],m['trim'],.012)
    # Shadowed lower valance folds under the tail, above the wheel contact plane.
    symmetrical(REAR,[(0,.132,.262),(.48,.134,.269),(.68,.155,.288),(.765,.184,.288),(.79,.216,.255)],m['graphite'],.008)
    symmetrical(REAR,[(0,.242,.403),(.45,.248,.407),(.68,.278,.449),(.776,.312,.431),(.81,.365,.391)],m['trim'],.010)
    for s in (-1,1):
        def mirror(points):return [(s*x,l,h) for x,l,h in points]
        strip(FRONT,mirror([(.605,.375,.415),(.63,.371,.546),(.68,.385,.626),(.728,.425,.625),(.746,.480,.609)]),m['graphite'],.013)
        for k in range(4):
            z=.407+.043*k
            strip(FRONT,mirror([(.645+.006*k,z,z+.008),(.711+.003*k,z+.024,z+.031)]),m['graphite'],.026)
        # The lamp bends onto the wing at the same shoulder height as its front optic.
        def wing(t,q):
            y=FRONT-.49*t
            z=profile(y)[1]-.044+.026*q*(1-t)
            x=side_x(y,z)+.007
            return (s*x,wrap(y,x,z),z)
        for k in range(20):
            a,b=k/20,(k+1)/20
            surface(body,[wing(a,0),wing(a,1),wing(b,1),wing(b,0)],m['lens'],(s,0,0))
        cab.polyline(body,[wing(k/22,.83) for k in range(22)],.004,m['head'],6)
        # Black optical housing, slim upper eyebrow, two inset projectors and amber indicator.
        lamps=[(.462,.688,.713),(.523,.688,.746),(.64,.704,.772),(.742,.733,.780),(.787,.749,.771)]
        strip(FRONT,mirror(lamps),m['lens'],.018)
        strip(FRONT,mirror([(x,h-.011,h-.003) for x,l,h in lamps]),m['head'],.026)
        for x,z in [(.557,.716),(.653,.739)]:
            a,b=face(FRONT,s*x,z,.021),face(FRONT,s*x,z,.031)
            body.cyl_between(a,b,.018,14,m['satin'])
            body.cyl_between(b,face(FRONT,s*x,z,.034),.012,14,m['lens'])
        strip(FRONT,mirror([(.747,.743,.750),(.785,.756,.763)]),m['amber'],.027)
        # Two lens castings across the liftgate seam. The light pipe follows
        # the stepped lower edge; its upper optical chambers brighten on brake.
        inner=[(.282,.935,.943),(.302,.916,.944),(.353,.884,.945),(.384,.879,.946),
               (.434,.879,.946),(.466,.858,.947),(.497,.851,.948),(.547,.852,.950),
               (.578,.868,.951),(.631,.869,.952)]
        outer=[(.642,.870,.952),(.680,.872,.953),(.714,.889,.954),(.774,.896,.955),(.802,.902,.954)]
        for lens in (inner,outer):
            strip(REAR,mirror(lens),m['lip'],.016)
            strip(REAR,mirror([(x,l+.001,h-.003) for x,l,h in lens]),m['ruby'],.020)
            strip(REAR,mirror([(x,l+(h-l)*.16,l+(h-l)*.34) for x,l,h in lens]),m['tail'],.030)
            strip(REAR,mirror([(x,l+(h-l)*.04,l+(h-l)*.09) for x,l,h in lens]),m['flute'],.025)
            for i in range(1,len(lens)):
                xa,la,ha=lens[i-1];xb,lb,hb=lens[i]
                for j in range(max(1,round((xb-xa)/.018))):
                    n=max(1,round((xb-xa)/.018))
                    t=(j+.12)/n;u=(j+.79)/n
                    cells=[]
                    for v in (t,u):
                        x=xa+(xb-xa)*v;lo=la+(lb-la)*v;hi=ha+(hb-ha)*v
                        cells.append((x,lo+.45*(hi-lo),lo+.70*(hi-lo)))
                    strip(REAR,mirror(cells),m['stop'],.025)
        strip(REAR,mirror([(.377,.905,.909),(.444,.906,.911)]),m['reverse'],.032)
        # Continue onto the quarter panel. Start at the physical corner of the
        # rear face and taper both the optic and gasket forward along the wing.
        def corner(t,h):
            y=REAR+.39*t
            lo=.902+.048*t
            z=lo+h*(.052*(1-t)+.004*t)
            x=side_x(y,z)+.005
            return (s*x,wrap(y,x,z)-.018*(1-t),z)
        for k in range(20):
            u=k/20;v=(k+1)/20
            surface(body,[corner(u,0),corner(v,0),corner(v,1),corner(u,1)],m['ruby'],(s,-.4,0))
        cab.polyline(body,[corner(k/20,.25) for k in range(21)],.0035,m['tail'],6)
        strip(REAR,mirror([(.62,.298,.316),(.739,.322,.341)]),m['red_dark'],.026)
    strip(REAR,[(-.18,.983,.991),(.18,.983,.991)],m['centre'],.011)
    cab.plate(body,face(REAR,0,.638,.041),-1,(m['plate'],m['ink'],m['amber'],m['satin']))
    for s in (-1,1):
        hood=[deck(COWL+(FRONT-COWL-.14)*i/30,s*(.83-.20*i/30)) for i in range(31)]
        cab.surface_line(body,[(x,y,z+.002) for x,y,z in hood],m['graphite'],.0022)
        lid=[deck(DECK+(REAR-DECK+.10)*i/23,s*.81) for i in range(24)]
        cab.surface_line(body,[(x,y,z+.002) for x,y,z in lid],m['graphite'],.0025)
    # Recessed tailgate handle, loading lip and the edges of the tailgate stamping.
    symmetrical(REAR,[(0,.558,.741),(.162,.558,.741),(.224,.594,.736),(.256,.672,.715)],m['graphite'],.013)
    strip(REAR,[(-.099,.774,.785),(.099,.774,.785)],m['satin'],.021)
    for s in (-1,1):
        a=[(.627,.977),(.636,.950),(.638,.862),(.651,.821),(.716,.637),(.656,.498),(.533,.467),(.31,.461),(0,.461)]
        cab.polyline(body,[face(REAR,s*x,z,.006) for x,z in a],.003,m['graphite'],5)
    symmetrical(REAR,[(0,.274,.293),(.49,.273,.296),(.670,.297,.309),(.75,.326,.332)],m['satin'],.026)
    camera=face(FRONT,0,.568,.066)
    cab.rbox(body,camera,(.131,.115,.184),.035,m['graphite'],4)
    cab.rbox(body,(0,camera[1]+.060,.576),(.086,.018,.062),.010,m['lens'],3)

def glazing(body,m,root):
    def screen(u,t):
        return (u*(.815-.108*t), COWL-.661*t-.099*u*u,
                .995+.465*t+.047*(1-u*u)*t+.005*(1-u*u))
    for i in range(24):
        u,v=i/12-1,(i+1)/12-1
        for j in range(6):
            a,b=j/6,(j+1)/6
            surface(body,[screen(u,a),screen(v,a),screen(v,b),screen(u,b)],m['glass'],(0,1,1))
    for t,r in [(0,.023),(1,.029)]:
        cab.polyline(body,[screen(i/18,t) for i in range(-18,19)],r,m['trim'],10)
    for s in (-1,1):
        edge=[screen(s,i/16) for i in range(17)]
        cab.polyline(body,edge,.040,m['paint'],12)
        cab.polyline(body,[(x*.978,y+.003,z) for x,y,z in edge],.018,m['trim'],8)
        cab.rbox(body,(s*.42,1.124,1.017),(.53,.022,.013),.004,m['trim'],rot=(0,0,s*.13))
        # Mirror and fender optical pod occupy distinct positions.
        body.cyl_between((s*.835,.945,.966),(s*.956,.898,1.043),.026,10,m['trim'])
        cab.rbox(body,(s*.984,.862,1.061),(.173,.179,.113),.043,m['paint'],5)
        cab.rbox(body,(s*.984,.773,1.062),(.142,.007,.069),.003,m['lens'])
        pod=fc.MeshBuilder();x=s*.941;y=1.205
        cab.rbox(pod,(x,y,1.013),(.13,.222,.119),.044,m['graphite'],5)
        cab.rbox(pod,(x,y,1.067),(.152,.224,.104),.042,m['paint'],6)
        cab.rbox(pod,(x+s*.071,y+.031,1.047),(.020,.104,.088),.009,m['lens'],3)
        cab.rbox(pod,(x,y+.11,1.042),(.100,.021,.079),.010,m['lens'],3)
        pod.cyl_between((x,y+.119,1.042),(x,y+.124,1.042),.020,16,m['graphite'])
        cab.V.weld(pod).build('lidar_right' if s>0 else 'lidar_left',parent=root,sharp_angle=54)
    # The scanner is an optical band in the header, supported at both ends by
    # the existing windshield frame. Its peak is only 22 mm above the glass.
    pod=fc.MeshBuilder();x,y,z=screen(0,1)
    for i in range(24):
        u=-.58+1.16*i/24
        v=-.58+1.16*(i+1)/24
        def shell(u):
            xx,yy,zz=screen(u,1)
            taper=1-(abs(u)/.58)**3
            return [(xx,yy-.033,zz+.012),(xx,yy+.014,zz+.015+.007*taper),
                    (xx,yy+.052,zz+.002),(xx,yy+.048,zz-.030*taper),
                    (xx,yy-.023,zz-.020)]
        left,right=shell(u),shell(v)
        for j,mat in enumerate(('trim','graphite','lens','trim','trim')):
            n=(j+1)%len(left)
            pod.poly([left[j],right[j],right[n],left[n]],m[mat],smooth=True)
    for u in [-.25,.25]:
        xx,yy,zz=screen(u,1)
        cab.rbox(pod,(xx,yy+.051,zz-.012),(.045,.006,.014),.003,m['lens'],3)
    lidar=cab.V.weld(pod).build('lidar_windshield',parent=root,sharp_angle=50)
    lidar['mount']='front windshield header'
    lidar['mountPoint']=cab.gl((x,y,z))
    body.cyl_between((0,y,1.47),(0,y-.034,1.401),.011,9,m['trim'])
    cab.rbox(body,(0,y-.052,1.392),(.213,.040,.067),.017,m['graphite'],4)

def interior(body,m,root):
    cab.rbox(body,(0,1.007,.882),(1.56,.407,.194),.075,m['interior'],5)
    cab.rbox(body,(0,.805,.894),(1.43,.029,.038),.012,m['graphite'],3)
    cab.rbox(body,(-.37,.813,.969),(.371,.16,.101),.035,m['graphite'],4)
    body.cyl_between(cab.SW_C,cab.SW_COLUMN_END,.027,12,m['trim'])
    cab.rbox(body,(0,.141,.430),(.194,.841,.194),.058,m['interior'],4)
    cab.rbox(body,(0,-.078,.527),(.175,.324,.066),.024,m['upholstery'],4)
    cab.rbox(body,(.053,.797,.917),(.27,.036,.130),.014,m['trim'],4)
    cab.rbox(body,(.053,.774,.917),(.24,.010,.10),.004,m['lens'],3)
    for axle in ('F','R'):
        for sign in (-1,1):
            front=axle=='F'
            x=(.37 if front else .43)*sign
            by=.102 if front else REAR_SEAT_Y
            z=.504 if front else REAR_SEAT_Z
            back=by-.249
            mseat=fc.MeshBuilder()
            cab.rbox(mseat,(x,by,z-.053),(.475,.474,.127),.052,m['upholstery'],5,rot=(CUSHION_TILT,0,0))
            cab.rbox(mseat,(x,by+.016,z+.007),(.315,.352,.038),.016,m['insert'],4,rot=(CUSHION_TILT,0,0))
            for s in (-1,1):
                cab.rbox(mseat,(x+s*.207,by,z+.001),(.085,.431,.107),.034,m['upholstery'],5,rot=(.083,0,0))
            tilt=BACK_TILT;cz=1.008 if front else .690
            cab.rbox(mseat,(x,back,cz),(.460,.121,.574),.051,m['upholstery'],5,rot=(tilt,0,0))
            cab.rbox(mseat,(x,back+.063,cz),(.320,.026,.447),.012,m['insert'],4,rot=(tilt,0,0))
            for s in (-1,1):
                cab.rbox(mseat,(x+s*.195,back+.041,cz-.020),(.082,.110,.451),.038,m['upholstery'],5,rot=(tilt,0,s*.022))
                pts=[(x+s*.156,back+.079-t*math.sin(tilt),cz+t*math.cos(tilt)) for t in [-.202,-.10,0,.10,.20]]
                cab.polyline(mseat,pts,.0021,m['stitch'],5)
            for i in range(5):
                tt=(i-2)*.069
                cab.polyline(mseat,[(x-.152,back+.078-tt*.19,cz+tt),(x,back+.080-tt*.19,cz+tt-.011),(x+.152,back+.078-tt*.19,cz+tt)],.0024,m['upholstery'],4)
            head=1.329 if front else 1.133
            for dx in (-.057,.057):
                mseat.cyl_between((x+dx,back-.041,head-.15),(x+dx,back-.061,head-.02),.008,10,m['satin'])
            cab.rbox(mseat,(x,back-.084,head if front else head+.040),(.255,.126,.195),.050,m['upholstery'],6,rot=(.13,0,0))
            cab.V.weld(mseat).build('seat_'+axle+('R' if sign>0 else 'L'),parent=root,sharp_angle=52)
    cab.rbox(body,(0,-1.240,.884),(1.42,.215,.310),.083,m['interior'],5)
    cab.rbox(body,(0,-1.325,1.004),(1.35,.210,.068),.028,m['upholstery'],4)

def aero_wheel(name,side,y,m,root):
    mesh=fc.MeshBuilder()
    mesh.push(Matrix.Rotation(side*PI/2,4,'Y'))
    mesh.lathe([(.247,-.100),(.290,-.113),(.327,-.105),(.338,-.091),(.34,-.075),(.34,.075),
                (.336,.095),(.320,.107),(.290,.115),(.258,.114),(.247,.104)],56,m['rubber'])
    # A machined rim lip and two-tone swept alloy blades, with the caliper under the leading edge.
    mesh.lathe([(.248,-.103),(.248,.105),(.244,.114),(.237,.115),(.233,.104),(.232,-.091)],60,m['satin'])
    mesh.lathe([(.233,-.092),(.233,.089)],48,m['graphite'])
    mesh.lathe([(.052,.013),(.177,.013),(.188,.021),(.185,.033),(.052,.033)],48,m['graphite'])
    for k in range(5):
        mesh.push(Matrix.Rotation(2*PI*k/5,4,'Z'))
        dark=[(-.051,.047),(-.021,.056),(.082,.193),(.066,.230),(.011,.230),(-.044,.138)]
        silver=[(-.019,.065),(-.002,.065),(.081,.190),(.061,.228),(.049,.226),(.056,.198)]
        for outline,height,depth,mat in [(dark,.062,.038,m['graphite']),(silver,.098,.005,m['satin'])]:
            cab.slab(mesh,outline,Vector((0,0,height)),Vector((1,0,0)),Vector((0,1,0)),Vector((0,0,1)),depth,mat)
        mesh.pop()
    mesh.lathe([(.060,.070),(.070,.092),(.063,.106),(.035,.112),(0,.112)],36,m['graphite'])
    mesh.lathe([(.028,.112),(.026,.117),(0,.117)],28,m['satin'])
    for k in range(5):
        a=2*PI*k/5;x=.049*math.cos(a);b=.049*math.sin(a)
        mesh.cyl_between((x,b,.100),(x,b,.111),.006,6,m['satin'])
    mesh.pop()
    wheel=mesh.build('wheel_'+name,parent=root,location=(side*cab.TRACK,y,cab.WR),sharp_angle=45)
    wheel['wheel']=name;wheel['radius']=cab.WR;wheel['steer']=name.startswith('F');wheel['spinAxis']=[1,0,0]

def main():
    fc.reset();m=make_materials();root=fc.empty('cab')
    # Surface of the rear cushion insert and padded back, in the exported +Z rearward frame.
    def cushion_at(z):
        y=REAR_SEAT_Z+.007+.019/math.cos(CUSHION_TILT)+(-REAR_SEAT_Y-.016-z)*math.tan(CUSHION_TILT)
        return [y,z]
    def back_at(y):
        z=-REAR_SEAT_Y+.249-.063-.013/math.cos(BACK_TILT)+(y-.690)*math.tan(BACK_TILT)
        return [y,z]
    rider={'seatX':.43,'hip':[.43,cushion_at(.72)[0]+.075,.72],'sinkM':.022,
           'cushion':{'angleDeg':math.degrees(CUSHION_TILT),'bight':cushion_at(.81),'flatTo':cushion_at(.52)},
           'back':{'line':[back_at(.48),back_at(.89)]},'head':{'open':True},'floor':{'matTopY':.271}}
    cabin={'bodyStyle':'convertible','seatCount':4,'boardingDoor':'RR','rearRight':rider,
           'driver':{'seatX':-.37}}
    root['fcModel']='waterfront-electric-crossover';root['license']='MIT';root['wheelbaseM']=2*AXLE
    root['plateText']=cab.PLATE_TEXT;root['generator']='waterfront/assets/cab/generate_crossover.py'
    body=body_and_doors(root,m,cabin);fascia(body,m);glazing(body,m,root);interior(body,m,root)
    cab.V.weld(body).build('body',parent=root,sharp_angle=59)
    cab.build_steering_wheel(root,m)
    for name,y,s in [('FL',AXLE,-1),('FR',AXLE,1),('RL',-AXLE,-1),('RR',-AXLE,1)]:
        aero_wheel(name,s,y,m,root)
    out=Path(os.environ.get('CAB_OUT_DIR',HERE));out.mkdir(parents=True,exist_ok=True)
    # The GLB is the game asset. Preserve editable Blender objects and material slots for the handoff.
    root['cabin']=cabin
    if os.environ.get('CAB_BLEND'):
        bpy.context.preferences.filepaths.save_version=0
        bpy.ops.wm.save_as_mainfile(filepath=os.environ['CAB_BLEND'])
    path=fc.export_glb('cab-cross-open.glb',75_000,out_dir=str(out))
    cab.add_node_extras(path,'cab',{'cabin':cabin})
    cab.set_emissive_strength(path,{'light_reverse':0})
    print(path)

if __name__=='__main__':
    main()
