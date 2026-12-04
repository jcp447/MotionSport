"""Generate MotionSport's original offline cover art. Run with blender -b -P art/generate.py."""
import bpy, math, random, os
from mathutils import Vector
from math import sin, cos, pi
from pathlib import Path
random.seed(77)
OUT = Path(__file__).resolve().parents[1] / 'public' / 'art'
OUT.mkdir(exist_ok=True,parents=True)

def mat(hexcol, rough=.42, metal=0):
    m=bpy.data.materials.new(hexcol)
    m.diffuse_color=tuple(((int(hexcol[i:i+2],16)/255+.055)/1.055)**2.4 for i in [0,2,4])+(1,)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=m.diffuse_color
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    return m

def finish(obj,c,par=None,smooth=True):
    obj.data.materials.append(c if not isinstance(c,str) else mat(c))
    if par: obj.parent=par
    if smooth and hasattr(obj.data,'polygons'):
        for p in obj.data.polygons:p.use_smooth=True
    return obj

def group(pos=(0,0,0),rot=(0,0,0)):
    o=bpy.data.objects.new('Equipment assembly',None);bpy.context.collection.objects.link(o)
    o.location=pos;o.rotation_euler=tuple(math.radians(v) for v in rot);return o

def orb(p,r,c,par=None,scale=(1,1,1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=32,radius=r,location=p)
    o=bpy.context.object;o.scale=scale;return finish(o,c,par)

def box(p,d,c,par=None,bev=.025):
    bpy.ops.mesh.primitive_cube_add(size=1,location=p)
    o=bpy.context.object;o.dimensions=d;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bev:
        b=o.modifiers.new('Rounded edges','BEVEL');b.width=bev;b.segments=3
        o.modifiers.new('Normals','WEIGHTED_NORMAL')
    return finish(o,c,par,False)

def line(points,r,c,par=None,loop=False):
    cu=bpy.data.curves.new('Form','CURVE');cu.dimensions='3D';cu.resolution_u=1;cu.bevel_depth=r;cu.bevel_resolution=3
    sp=cu.splines.new('POLY');sp.points.add(len(points)-1)
    for n,p in enumerate(points):sp.points[n].co=(*p,1)
    sp.use_cyclic_u=loop
    o=bpy.data.objects.new('Detail',cu);bpy.context.collection.objects.link(o);return finish(o,c,par)

def lathe(profile,c,par=None):
    verts=[];faces=[];N=64
    for z,r in profile:
        verts += [(r*cos(a*2*pi/N),r*sin(a*2*pi/N),z) for a in range(N)]
    for j in range(len(profile)-1):
        for i in range(N):
            a=N*j+i;b=N*j+(i+1)%N;faces.append((a,b,b+N,a+N))
    mesh=bpy.data.meshes.new('Profile');mesh.from_pydata(verts,[],faces);mesh.update()
    o=bpy.data.objects.new('Form',mesh);bpy.context.collection.objects.link(o);return finish(o,c,par)

def racket(p,rot,frame='c8ff41',bad=False):
    g=group(p,rot);w=.75 if bad else 1.03;h=.94 if bad else 1.32
    line([(w*cos(i*pi/80),0,h*sin(i*pi/80)+1.4) for i in range(160)],.052 if bad else .095,frame,g,True)
    if not bad:
        for i in range(3):
            start=.52+i*.15
            line([(w*cos(t),-.01,h*sin(t)+1.4) for t in [start+j*.025 for j in range(4)]],.099,'12383c',g)
    for i in range(-8,9):
        x=i*w/9;hh=h*math.sqrt(1-(x/w)**2)
        line([(x,0,1.4-hh),(x,0,1.4+hh)],.012,'f2f6d8',g)
    for i in range(-9,10):
        z=i*h/10;ww=w*math.sqrt(1-(z/h)**2)
        line([(-ww,-.013,1.4+z),(ww,-.013,1.4+z)],.012,'f2f6d8',g)
    for s in [-1,1]:line([(s*w*.49,0,1.4-h*.87),(s*.08,0,-.55),(0,0,-.75)],.044 if bad else .086,frame,g)
    line([(0,0,-.48),(0,0,-1.47)],.115 if not bad else .085,'123a38',g)
    for i in range(12):line([(.11*cos(t),.11*sin(t),-1.42+i*.076+.06*t/(2*pi)) for t in [j*pi/14 for j in range(29)]],.012,'52736c',g)
    return g

def tennisball(p,r,rot=(0,0,0)):
    g=group(p,rot);orb((0,0,0),r,'d5fa3d',g)
    for s in [-1,1]:
        pts=[]
        for i in range(140):
            t=2*pi*i/140;phi=s*(.75+.39*cos(2*t))
            pts.append((r*cos(phi)*cos(t),r*cos(phi)*sin(t),r*sin(phi)))
        line(pts,r*.036,'fff9d6',g,True)

def pin(p,rot=(0,0,0)):
    g=group(p,rot)
    prof=[(0,.14),(.035,.22),(.19,.28),(.42,.31),(.59,.29),(.77,.22),(.99,.135),(1.15,.106),(1.33,.115),(1.47,.173),(1.60,.195),(1.71,.161),(1.8,.075),(1.82,.001)]
    lathe(prof,'fff6dd',g)
    for z,r in [(1.13,.113),(1.25,.114)]:lathe([(z,r),(z+.067,r)],'ea453b',g)

def gloves(p,rot,c):
    g=group(p,rot)
    orb((0,0,.7),.76,c,g,(.83,.77,1.09));orb((-.46,-.20,.31),.35,c,g,(.65,.85,1.35))
    box((0,.03,-.05),(.91,.83,.5),'48232f',g,.12);box((0,-.40,-.04),(.43,.025,.18),'fff2ce',g,.03)
    line([(-.40,-.38,.14),(-.24,-.47,.34),(.10,-.54,.46),(.37,-.40,.53)],.016,'a13335',g)

def studio(key,bg):
    sc=bpy.context.scene
    bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
    sc.world.use_nodes=True;sc.world.node_tree.nodes['Background'].inputs[0].default_value=(.82,.9,1,1);sc.world.node_tree.nodes['Background'].inputs[1].default_value=.48
    box((0,0,-.11),(200,200,.2),bg,bev=0)
    for pos,power,size in [((-3,-4,9),920,4.2),((4,4,6),650,3)]:
        bpy.ops.object.light_add(type='AREA',location=pos);o=bpy.context.object;o.data.energy=power;o.data.shape='DISK';o.data.size=size
        o.rotation_euler=(Vector((0,0,.5))-o.location).to_track_quat('-Z','Y').to_euler()
    return sc

def camera(target,scale,dim):
    sc=bpy.context.scene;bpy.ops.object.camera_add(location=Vector(target)+Vector((4,-9,5.8)))
    cam=bpy.context.object;cam.rotation_euler=(Vector(target)-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=scale;sc.camera=cam
    sc.render.resolution_x,sc.render.resolution_y=dim;sc.render.resolution_percentage=100
    sc.render.engine='CYCLES';sc.cycles.samples=20;sc.cycles.use_denoising=False
    sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast'
    sc.render.image_settings.file_format='WEBP';sc.render.image_settings.quality=89

def courtline(x,y,l,w,col,angle=0):
    o=box((x,y,.0),(l,w,.015),col,bev=0);o.rotation_euler[2]=angle

def build(k):
    colors={'hero':'277c69','tennis':'a3c6a9','bowling':'a495dd','golf':'7fc69e','boxing':'f49a81','baseball':'deb974','pingpong':'77bfc6','badminton':'adc6dc','volleyball':'e9bc83'}
    sc=studio(k,colors[k]);target=(0,0,1);scale=5.1
    if k=='hero':
        # The right-hand still life leaves room for the cover title on small screens.
        courtline(0,1,35,.095,'d6efd9',.04);courtline(1,-2,32,.08,'d6efd9',pi/2+.04)
        courtline(3.9,0,36,.12,'d6efd9',pi/2+.04)
        racket((2.3,.3,1.53),(-17,42,10),'bdff35')
        tennisball((1.13,-1.24,.39),.39,(54,20,20));tennisball((4.1,.10,.53),.53,(28,85,-20))
        tennisball((3.4,1.7,2.95),.27,(50,10,5))
        target=(.80,-.1,1.44);scale=9.1
    elif k=='tennis':
        courtline(0,1,20,.065,'edf1c8',.15);courtline(1,0,15,.07,'edf1c8',pi/2+.15)
        racket((-.28,.10,1.26),(-54,53,4),'225b48')
        tennisball((1.38,-.58,.38),.38,(43,30,7));tennisball((1.55,.55,.31),.31,(20,70,0))
    elif k=='bowling':
        for p,rot in [((-.3,.2,0),(0,0,0)),((.45,.8,0),(-8,13,0)),((-.85,1.05,0),(0,-13,0)),((1,.78,.1),(0,53,-20))]:pin(p,rot)
        pp=(-.65,-.84,.72);orb(pp,.72,'4e347e')
        for x,y,z in [(0,-.55,.45),(.18,-.43,.54),(-.11,-.36,.62)]:orb((pp[0]+x,pp[1]+y,pp[2]+z),.071,'221831',scale=(1,.72,1))
        target=(0,0,.83)
    elif k=='golf':
        # Square-faced iron, grooved striking surface and a large dimpled ball.
        g=group((-.45,.2,.3),(0,19,-16))
        box((-.32,0,.04),(1.04,.44,.49),'a3b8b2',g,.14)
        for i in range(4):line([(-.72,-.222,-.08+i*.073),(.04,-.222,-.08+i*.073)],.012,'536e63',g)
        line([(.1,0,.1),(.1,0,2.8)],.049,'c6d3c7',g);line([(.1,0,2.25),(.1,0,3.05)],.075,'244b39',g)
        orb((.68,-.58,.48),.48,'fff9dc')
        for i in range(64):
            z=1-(2*i+1)/64;t=i*pi*(3-math.sqrt(5));rr=math.sqrt(1-z*z)
            pt=Vector((rr*cos(t),rr*sin(t),z));p=Vector((.68,-.58,.48))+pt*.477
            o=orb(p,.043,'dbddc8',scale=(1,1,.20));o.rotation_euler=pt.to_track_quat('Z','Y').to_euler()
        target=(0,0,1.0)
    elif k=='boxing':
        gloves((-.78,-.2,.65),(-20,-28,-18),'b52f37');gloves((.71,.15,.7),(-24,30,17),'de5146')
        target=(0,0,1.02)
    elif k=='baseball':
        g=group((-.24,.10,1.12),(15,55,0))
        lathe([(-1.7,.06),(-1.68,.14),(-1.59,.145),(-1.53,.084),(-.43,.10),(.63,.20),(1.51,.23),(1.64,.21),(1.69,.13)],'a76031',g)
        for i in range(11):lathe([(-1.51+i*.07,.094),(-1.48+i*.07,.094)],'412c25',g)
        pp=(.83,-.68,.47);g=group(pp,(30,19,-20));orb((0,0,0),.47,'fff6df',g)
        for s in [-1,1]:
            pts=[]
            for i in range(96):
                t=i*2*pi/96;f=s*(.76+.4*cos(2*t));pts.append((.471*cos(f)*cos(t),.471*cos(f)*sin(t),.471*sin(f)))
            line(pts,.017,'c1483d',g,True)
        target=(0,0,.97)
    elif k=='pingpong':
        for x,y,z,rot,face in [(-.47,.08,1.13,(-38,53,0),'ba4139'),(.65,.48,.52,(-72,-61,18),'263e46')]:
            g=group((x,y,z),rot);orb((0,0,.27),.78,'d5ac74',g,(.88,.18,1))
            orb((0,-.074,.27),.77,face,g,(.88,.11,1));box((0,0,-.70),(.26,.20,.87),'93704a',g,.065)
        orb((.54,-.84,.22),.22,'fff7db');target=(0,0,.80)
    elif k=='badminton':
        racket((-.24,.38,1.15),(-60,66,2),'365c86',True)
        g=group((.68,-.65,.31),(-12,23,-12));orb((0,0,0),.22,'f1dfb1',g)
        for i in range(12):
            t=i*pi/6
            line([(.15*cos(t),.15*sin(t),.06),(.48*cos(t+.13),.48*sin(t+.13),.76)],.026,'fff8df',g)
            o=orb((.37*cos(t),.37*sin(t),.57),.23,'fffbe9',g,(.39,.14,1.13));o.rotation_euler=(.3*sin(t),.3*cos(t),t)
        target=(0,0,.91)
    elif k=='volleyball':
        p=(0,0,.96);g=group(p,(21,23,-12));orb((0,0,0),.96,'fff2bf',g)
        for i in range(6):
            col=['df972d','315779','fff1ca'][i%3]
            for j in range(15):
                a=(i+j/15)*pi/3
                pts=[]
                for l in range(65):
                    b=-pi/2+.015+(pi-.03)*l/64;t=a+.72*sin(b*1.35)
                    pts.append((.96*cos(b)*cos(t),.96*cos(b)*sin(t),.96*sin(b)))
                line(pts,.040,col,g)
        courtline(0,1.3,25,.07,'fff1c8',.14);target=(0,0,.97)
    hero=k=='hero';camera(target,scale,(1330,600) if hero else (624,340))
    sc.render.filepath=str(OUT/(k+'.webp'));bpy.ops.render.render(write_still=True)

for k in ['hero','tennis','bowling','golf','boxing','baseball','pingpong','badminton','volleyball']:build(k)
