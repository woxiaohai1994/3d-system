"""Blender 5.2. Run from editor-integration; units are metres, front is -Y."""
import bpy,bmesh,sys,json,random,math,os
from math import pi,sin,cos,sqrt,tau
from mathutils import Vector as V, Euler, Matrix, geometry
from pathlib import Path
from functools import lru_cache
from contextlib import contextmanager
from random import uniform as rand,choice
root=Path.cwd()
out=root/'apps/editor/public/backlot/season'
cache=root.parent/'outputs/season'
out.mkdir(parents=True,exist_ok=True)
cache.mkdir(parents=True,exist_ok=True)
args=sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.cycles.samples=6
sc.cycles.max_bounces=3
sc.cycles.use_denoising=True
sc.render.threads_mode='FIXED'
sc.render.threads=4
sc.render.resolution_percentage=100
sc.render.resolution_x=sc.render.resolution_y=320
sc.render.image_settings.file_format='WEBP'
sc.render.image_settings.quality=92
sc.render.image_settings.color_mode='RGBA'
sc.render.film_transparent=True
sc.view_settings.view_transform='AgX'
sc.view_settings.look='AgX - Medium High Contrast'
sc.world=bpy.data.worlds.new('Softbox')
sc.world.color=(.62,.66,.72)
def obj(n,d):
    o=bpy.data.objects.new(n,d)
    sc.collection.objects.link(o)
    return o
cam=sc.camera=obj('Studio',bpy.data.cameras.new('Ortho'))
cam.data.type='ORTHO'
lamps=[]
for loc,powr,sz,col in [((-2,-3,4),530,3,(1,.91,.78)),((2,2,3),430,2,(1,.97,.91)),((3,-2,1),125,2,(.79,.88,1))]:
    lamp=obj('Softbox',bpy.data.lights.new('Softbox','AREA'))
    lamp.data.color=col
    lamp.rotation_euler=(-V(loc)).to_track_quat('-Z','Y').to_euler()
    lamps.append((lamp,V(loc),powr,sz))
palette=dict(zip('雪瓷 奶油 亚麻 沙岩 浅橡木 柚木 胡桃木 树皮 墨黑 铁灰 香槟金 黄铜 古铜 银 朱红 酒红 珊瑚 粉釉 陶土 琥珀 蜂蜜 柠黄 松针 冷杉 鼠尾草 橄榄 翡翠 薄荷 夜蓝 湖蓝 天蓝 白霜 梅紫 薰衣草 南瓜橙 深红 可可 暖白'.split(),
'fcfaf5 f6e9ce d4bc9d ae9984 d19e62 995931 5b3224 40281f 161621 363e45 f5d094 d69b43 a25a38 b6c3c8 bc202e 7f1636 f46663 f2a4b9 bf6043 ed862e e7aa4c ffdb60 164436 296347 90a97a 637042 128256 62ba86 1c3461 32699e 81b3c4 dbebf9 532a54 9e7da5 e56017 930f22 713c23 fcf1da'.split()))
W,C,L,S,O,T,B,K,N,I,G,A,U,Q,R,D,H,P,E,J,Y,Z,F,M,VV,OL,X,MI,BL,BU,SK,WH,PU,LA,OR,DR,CO,WW=palette
def rgb(h): return [((int(h[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4)]+[1.]
@lru_cache(None)
def material(k):
    col=rgb(palette[k])
    mat=bpy.data.materials.new('slot_'+k)
    mat.use_nodes=True
    mat.diffuse_color=col
    p=mat.node_tree.nodes.get('Principled BSDF').inputs
    p['Base Color'].default_value=col
    p['Metallic'].default_value=.78 if k in (A,G,U,Q) else .35 if k==I else 0
    p['Roughness'].default_value=.29 if k in (A,G,U,Q,W,P) else .59 if k in (M,F,L,S) else .43
    return mat
def xyz(v): return (v,v,v) if isinstance(v,(int,float)) else v
def transform(p=(0,0,0),r=None,s=1):
    return Matrix.LocRotScale(V(p),r if isinstance(r,Matrix) else Euler(r or (0,0,0)),V(xyz(s)))
world=Matrix.Identity(4)
@contextmanager
def group(p=(0,0,0),r=None,s=1):
    global world
    old=world
    world=world@transform(p,r,s)
    try: yield
    finally: world=old
def geo(k,v,fs,smooth=False,mat=None):
    vs,faces,sm=parts.setdefault(k,([],[],[]))
    a=len(vs)
    m=world if mat is None else world@mat
    vs.extend(m@V(p) for p in v)
    faces.extend(tuple(a+i for i in f) for f in fs)
    sm.extend([smooth]*len(fs))
@lru_cache(1000)
def cube(size,b):
    bm=bmesh.new()
    bmesh.ops.create_cube(bm,size=1)
    bmesh.ops.scale(bm,vec=V(size),verts=bm.verts[:])
    if b: bmesh.ops.bevel(bm,geom=bm.edges[:],offset=min(b,min(size)*.45),segments=3,affect='EDGES')
    bm.verts.index_update()
    ret=([v.co.copy() for v in bm.verts],[tuple(v.index for v in f.verts) for f in bm.faces])
    bm.free()
    return ret
def box(k,p,size,b=.005,r=None):
    geo(k,*cube(tuple(xyz(size)),b),False,transform(p,r))
@lru_cache(18)
def sphere(n):
    bm=bmesh.new()
    bmesh.ops.create_uvsphere(bm,u_segments=n,v_segments=max(4,n//2),radius=1)
    bm.verts.index_update()
    ret=([v.co.copy() for v in bm.verts],[tuple(v.index for v in f.verts) for f in bm.faces])
    bm.free()
    return ret
def ball(k,p,size,r=None,n=16): geo(k,*sphere(n),True,transform(p,r,size))
def rings(k,rows,closed=False,cap=True,smooth=True):
    n=len(rows[0]); t=len(rows)
    fs=[]
    for i in range(t if closed else t-1):
        for j in range(n):
            a=i*n;b=(i+1)%t*n;u=(j+1)%n
            fs.append((a+j,a+u,b+u,b+j))
    if cap and not closed: fs.extend([tuple(reversed(range(n))),tuple(range(n*(t-1),n*t))])
    geo(k,[p for row in rows for p in row],fs,smooth)
def spin(k,p,prof,n=36,r=None,flute=0,rib=0):
    with group(p,r):
        def pt(i,rad,z):
            a=tau*i/n;rad*=1+rib*cos(a*flute)
            return (rad*cos(a),rad*sin(a),z)
        rings(k,[[pt(i,rad,z) for i in range(n)] for rad,z in prof])
def cyl(k,p,rad,h,r=None,n=28,top=None):
    t=top if top is not None else rad
    b=min(rad,t,h)*.075
    spin(k,p,[(rad-b,-h/2),(rad,-h/2+b),(t,h/2-b),(t-b,h/2)],n,r)
def ring(k,p,rad,wire,r=None,n=36):
    with group(p,r):
        rings(k,[[( (rad+wire*cos(j*tau/8))*cos(a),(rad+wire*cos(j*tau/8))*sin(a),wire*sin(j*tau/8)) for j in range(8)] for a in angles(n)],True)
def angles(n): return [i*tau/n for i in range(n)]
def align(a,b):return (V(b)-V(a)).to_track_quat('Z','Y').to_matrix()
def rod(k,a,b,d,t=None,n=10):
    a,b=V(a),V(b)
    if (a-b).length<1e-6:return
    with group((a+b)/2,align(a,b)):
        if isinstance(d,tuple):box(k,(0,0,0),(*d,(a-b).length),min(d)*.075)
        else:spin(k,(0,0,0),[(d,-(a-b).length/2),(t or d,(a-b).length/2)],n)
def pipe(k,points,d,n=8,closed=False):
    pts=list(map(V,points));x=V((0,1,0));rows=[]
    for i,p in enumerate(pts):
        v=(pts[(i+1)%len(pts) if closed else min(i+1,len(pts)-1)]-pts[i-1 if i or closed else 0]).normalized()
        if abs(x.dot(v))>.99:x=v.orthogonal()
        y=v.cross(x).normalized();x=y.cross(v).normalized()
        rows.append([p+d*(x*cos(a)+y*sin(a)) for a in angles(n)])
    rings(k,rows,closed)
def poly(k,p,points,d,b=0,r=None):
    # Front-facing contour in the x/z plane
    pts=[V((x,0,z)) for x,z in points]
    bm=bmesh.new()
    vs=[bm.verts.new(v) for v in pts]
    face=bm.faces.new(vs)
    ret=bmesh.ops.extrude_face_region(bm,geom=[face])
    bmesh.ops.translate(bm,verts=[v for v in ret['geom'] if isinstance(v,bmesh.types.BMVert)],vec=(0,d,0))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:])
    if b:bmesh.ops.bevel(bm,geom=bm.edges[:],offset=b,segments=2,clamp_overlap=True,affect='EDGES')
    bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>4])
    bm.verts.index_update()
    with group(p,r):geo(k,[v.co-V((0,d/2,0)) for v in bm.verts],[tuple(v.index for v in f.verts) for f in bm.faces])
    bm.free()
def preview(objs,path,angle=.47,tilt=.32):
    bpy.context.view_layer.update()
    rot=Euler((pi/2-tilt,0,angle))
    mat=rot.to_matrix()
    pts=[mat.transposed()@(o.matrix_world@v.co) for o in objs for v in o.data.vertices]
    low=V(map(min,zip(*pts)));high=V(map(max,zip(*pts)))
    c=mat@((high+low)/2);span=max((high-low)[:2])*1.12
    cam.rotation_euler=rot
    cam.location=c+mat@V((0,0,span*3))
    cam.data.ortho_scale=span
    cam.data.clip_start=.001
    for l,loc,pw,sz in lamps:
        l.location=c+loc*span;l.data.energy=pw*span**2;l.data.size=sz*span
    sc.render.filepath=str(path)
    bpy.ops.render.render(write_still=True)
def publish(objs,key,name,en,cat,tags,mount='floor',surface=False,angle=.47,tilt=.32,origin=None):
    bpy.context.view_layer.update()
    co=[o.matrix_world@v.co for o in objs for v in o.data.vertices]
    lo=V(map(min,zip(*co)));hi=V(map(max,zip(*co)))
    center=(hi+lo)/2;center.z=lo.z
    for o in objs:
        o.data.transform(Matrix.Translation(-center)@o.matrix_world)
        o.matrix_world=Matrix.Identity(4)
        o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    bpy.ops.export_scene.gltf(filepath=str(out/(key+'.glb')),use_selection=True,export_format='GLB',export_yup=True,export_animations=False,export_cameras=False,export_lights=False,export_extras=False,export_image_format='AUTO')
    preview(objs,out/(key+'.webp'),angle,tilt)
    for o in objs:o.select_set(False);o.hide_render=True
    record=dict(key=key,name=name,englishName=en,category='oak-'+cat,tags=tags.split(),mounting=mount,surface=surface,origin=origin)
    (cache/(key+'.meta.json')).write_text(json.dumps(record,ensure_ascii=False))
    print('SAVED',key,name,list(round(x,3) for x in hi-lo),flush=True)
def design(key,name,en,cat,tags,mount='floor',surface=False,angle=.47,tilt=.32):
    def run(fn):
        global parts
        if args and not any(q==key or q==cat for q in args):return fn
        random.seed(key)
        parts={}
        fn()
        objs=[]
        for k,(vs,fs,sm) in parts.items():
            data=bpy.data.meshes.new(name+' · '+k)
            data.from_pydata(vs,[],fs)
            data.materials.append(material(k))
            data.polygons.foreach_set('use_smooth',sm)
            uv=data.uv_layers.new()
            for f in data.polygons:
                axis=max(range(3),key=lambda a:abs(f.normal[a]))
                for j in f.loop_indices:
                    v=vs[data.loops[j].vertex_index]
                    uv.data[j].uv=(v[(axis+1)%3],v[(axis+2)%3])
            data.update()
            objs.append(obj(name+' · '+k,data))
        publish(objs,key,name,en,cat,tags,mount,surface,angle,tilt)
        return fn
    return run
wall='wall-side'
hang='ceiling'
front=(pi/2,0,0)
def save_source(filename):
    for o in sc.objects:
        if o.type=='MESH':
            o.hide_render=False

    groups={}
    for o in sc.objects:
        if o.type!='MESH': continue
        title=o.name.split(' · ')[0]
        if title not in groups:
            col=bpy.data.collections.new(title)
            sc.collection.children.link(col)
            groups[title]=col
        groups[title].objects.link(o)
        sc.collection.objects.unlink(o)
        i=list(groups).index(title)
        o.location=(i%8*5,i//8*5,0)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(cache/filename),compress=True)
