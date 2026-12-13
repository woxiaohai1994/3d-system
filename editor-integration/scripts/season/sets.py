"""Author the editable sets and render their catalogue previews from the same plan."""
import sys
sys.path.insert(0,'scripts/season')
import studio
from studio import *
dims={r['key']:r['facts']['dimensions'] for r in json.loads((root/'apps/editor/lib/model-assets/season.json').read_text())}
output=root/'apps/editor/lib/backlot/season-sets.json'
sets=[]
def start(key,name,section,info,eye,target):
    global plan
    plan=dict(key='set-'+key,name=name,section=section,info=info,eye=eye,target=target,walls=[],floors=[],roofs=[],items=[])
    sets.append(plan)
def put(key,x,z,y=0,a=0,s=1,parent=None):
    plan['items'].append(dict(key=key,x=x,z=z,y=y,angle=a,scale=s,parent=parent))
    return len(plan['items'])-1
def on(host,key,x,z,s=1,a=0):
    rec=plan['items'][host]
    put(key,x,z,dims[rec['key']][1],a,s,host)
def deck(x,z,w,d,finish='wood-woodplank19'):
    plan['floors'].append(dict(x=x,z=z,w=w,d=d,finish=finish))
def wall(a,b,openings,paint='preset-softwhite',height=3.1):
    holes=[]
    for offset,width,kind in openings:
        h={'door':2.36,'garage':2.54,'window':2.01,'clerestory':.62}[kind]
        holes.append(dict(at=offset,w=width,kind=kind,h=h,y=1.467 if kind=='window' else 2.29 if kind=='clerestory' else h/2))
    plan['walls'].append(dict(start=a,end=b,paint=paint,h=height,holes=holes))
def house(key,name,w,d,h,style,pitch,paint,entrance,front,wing=None):
    start(key,name,'现代住宅','住宅 美式 前院 门廊 后院 户外',(w*.83,6.9,w*1.31),(0,1.5,-d*.33))
    l=-w/2;r=w/2
    deck(0,-d/2,w,d,'wood-floorplank1')
    wall([l,0],[r,0],[(entrance-l,1.16,'door')]+[(x-l,b,'window') for x,b in front],paint,h)
    wall([r,-d],[l,-d],[(w*.19,1.82,'window'),(w*.51,1.42,'door'),(w*.79,1.67,'window')],paint,h)
    wall([l,-d],[l,0],[(d*.24,1.4,'window'),(d*.71,1.76,'window')],paint,h)
    wall([r,0],[r,-d],[(d*.27,1.52,'window'),(d*.75,1.87,'window')],paint,h)
    plan['roofs'].append(dict(x=0,z=-d/2,w=w,d=d,h=h,style=style,pitch=pitch))
    wall([l,-d*.49],[r,-d*.49],[(w*.35,1.23,'door'),(w*.68,1.08,'door')],'preset-cream',h)
    wall([0,-d],[0,-d*.49],[],'preset-cream',h)
    if wing:
        width,depth,projection,roof=wing
        x=r+width/2;z=projection-depth/2
        deck(x,z,width,depth,'concrete-polished')
        wall([r,projection],[r+width,projection],[(width/2,width-.83,'garage')],'wood-woodplank19',2.85)
        wall([r+width,projection],[r+width,projection-depth],[(depth/2,2.15,'clerestory')],'preset-charcoal',2.85)
        wall([r+width,projection-depth],[r,projection-depth],[],'preset-charcoal',2.85)
        wall([r,0],[r,projection],[],'preset-charcoal',2.85)
        # Replace the window into the garage with an access door.
        plan['walls'][3]['holes']=[]
        plan['walls'][3]['holes'].append(dict(at=1.9,w=1.01,kind='door',h=2.26,y=1.13))
        plan['roofs'].append(dict(x=x,z=z,w=width,d=depth,h=2.85,style=roof,pitch=12 if roof!='flat' else 0))
        deck(x,projection+2.19,width-.26,4.35,'concrete-plate')
        plan['eye']=[w*1.04,7.2,w*1.64];plan['target']=[width/2,1.48,-1.28]
    deck(entrance,.989,3.35,1.96)
    for i in range(6):put('modern-step',entrance,2.29+.586*i,s=1.15)
    put('modern-awning',entrance,.74,2.43,s=.96)
    put('border-olive',entrance-1.12,.88,.022,s=.81)
    put('modern-hearth',l+1.58,-d*.49+.36,.016)
    put('modern-couch',l+1.68,-1.38,.016,pi,.92)
    put('modern-side',l+1.58,-2.47,.016)
    put('modern-console',r-1.43,-d*.49+.36,.016)
    put('border-holly',l-.68,-1.05)
    for i in range(7):
        x=l+.54+(w-1.08)*i/6
        if abs(x-entrance)>1.89:
            put('border-boxwood' if i%2 else 'border-fountain',x,.76,s=.86)
            put('border-fescue',x+.21,1.35,s=1.19)
    for i in range(4):put('modern-screen',-2.85+1.9*i,-d-4.98)
    deck(0,-d-1.84,5.45,3.64)
    put('modern-chair',-1.02,-d-1.41,.02,2.67)
    put('modern-chair',1.02,-d-1.41,.02,-2.67)
    put('modern-fire',0,-d-2.42,.016)
house('shore','滨水平顶庭院宅',12,8.7,3.48,'flat',0,'preset-softwhite',-2.16,[(-4.57,2.03),(.34,2.31),(3.91,3.42)])
put('modern-batten',1.835,.17,.04,s=1.03)
put('modern-cabana',3.56,1.94)
put('modern-daybed',3.49,1.97)
put('border-agave',1.036,1.91)
house('ridge','林缘双坡木住宅',9.52,8.4,3.24,'gable',29,'wood-woodplank19',.14,[(-3.01,2.22),(2.968,2.27)],(4.35,6.3,1.68,'flat'))
put('modern-batten',-1.422,.178,.021,s=.73)
put('border-hedge',-3.25,1.32)
put('border-azalea',-4.228,1.491,s=.728)
put('modern-cabana',0,-10.28)
house('mesa','沙丘斜檐露台宅',10.7,8.7,3.03,'shed',10,'preset-cream',2.64,[(-3.44,2.82),(-.487,1.964),(4.33,1.21)])
deck(-2.387,1.836,5.36,3.65)
put('modern-shade',-2.26,1.97,.011)
put('modern-chair',-3.61,1.64,.011,.7)
put('modern-chair',-1.46,1.91,.011,-.61)
put('modern-fire',-2.47,2.521,.011)
put('haven-namaqualand_boulder_03',-4.41,3.46,s=.75)
put('border-agave',-3.49,3.49)
house('grove','林湾四坡花园宅',11.7,9.3,3.17,'hip',19,'preset-sage',-1.47,[(-4.06,2.406),(1.147,2.32),(4.126,2.147)],(5.812,7.335,.99,'hip'))
put('modern-bower',-1.47,4.875)
put('border-vine',-1.94,5.618,1.32,s=.63)
put('modern-screen',3.37,2.27)
put('border-planter',3.37,2.52,.944)
put('border-lupine',4.14,2.91)
def feature(key,name,desc,span=4,section='节日陈设'):
    start(key,name,section,desc,(.52*span,.63*span,1.53*span),(0,span*.277,0))
feature('tree','缎红金饰圣诞树','圣诞节 客厅 挂件',2.58)
plan.update(eye=[1.35,1.87,5.39],target=[0,1.137,0])
host=put('fir-noble',0,0)
for j,(y,r,n) in enumerate([(.30,.694,15),(.59,.609,13),(.91,.501,11),(1.21,.406,9),(1.48,.307,7),(1.75,.196,5),(1.942,.126,4)]):
    for i in range(n):
        a=tau*i/n+j*1.33
        part=['noel-finial','noel-straw','noel-spruce','noel-ice','noel-cookie'][(i+2*j)%5]
        put(part,r*sin(a),r*cos(a),y+.026*sin(i*7),a,.91,host)
put('noel-ribbon',0,.064,2.045,s=1.119,parent=host)
feature('mantel','冬青松枝圣诞壁炉','圣诞节 壁炉 客厅',3.59)
wall([-1.981,-.36],[1.981,-.36],[],'preset-sage',2.584)
base=put('modern-hearth',0,0)
for x in [-.785,.785]:on(base,'fir-sisal',x,0,1.267)
put('noel-swag',0,.291,.886,s=.885,parent=base)
put('noel-wreath',0,-.143,1.529,s=1.176)
put('fir-basket',1.59,.236)
put('fir-oak',-1.462,.186,s=1.28)
feature('ghost','万圣节黑月门廊','万圣节 玄关 户外',4.73)
put('modern-bower',0,0)
put('boo-web',-.42,.701,1.437,s=.851)
put('boo-hats',.432,.33,1.926,s=1.106)
put('boo-cat',1.28,.74)
put('boo-ghost',-.943,.82,s=2.21)
put('boo-black',-1.379,.693)
put('boo-spider',.536,1.039,s=.735)
feature('autumn','丰收节壁炉台','感恩节 秋季 南瓜',3.512)
wall([-1.81,-.39],[1.81,-.39],[],'preset-cream',2.44)
base=put('modern-fluted',0,0)
for x,key in [(-.632,'harvest-wheat'),(-.323,'harvest-squash'),(.552,'harvest-turkey')]:on(base,key,x,0)
put('harvest-leaves',0,.311,.824,s=.782,parent=base)
put('harvest-stack',1.275,.146)
put('harvest-bloom',-1.256,.134)
put('harvest-wreath',0,-.185,1.3,s=.923)
feature('valentine','玫瑰情人节玄关','情人节 心形 花饰',2.28)
base=put('modern-console',0,0)
for x,key in [(-.545,'love-vase'),(.024,'love-floral'),(.576,'love-box')]:on(base,key,x,0)
put('love-garland',0,.269,.481,s=.867,parent=base)
feature('shamrock','幸运草节日小景','圣帕特里克节 桌面',2.38)
base=put('modern-console',0,0)
for x,key in [(-.556,'lucky-pot'),(0,'lucky-arc'),(.531,'lucky-harp')]:on(base,key,x,0)
put('lucky-chain',0,.232,.463,s=.734,parent=base)
feature('july','独立日迎宾围栏','独立日 栅栏 前院',4.65)
for s in [-1,1]:
    screen=put('modern-screen',.955*s,0)
    put('july-chain',0,.133,1.226,s=.919,parent=screen)
    put('july-pinwheel',1.59*s,.49)
    put('border-mums',1.164*s,.502)
put('july-hoop',0,.176,.744)
put('july-drum',0,.697)
feature('border','四季路缘花境','前院 路边 花草 灌木 石头',4.22,'现代庭院')
for x,key in [(-1.344,'border-azalea'),(-.34,'border-fountain'),(.551,'border-boxwood'),(1.381,'border-switch')]:put(key,x,-.387)
for i,key in enumerate(['border-fescue','border-lupine','border-hosta','border-echinacea','border-pink','border-cosmos']):put(key,i*.604-1.561,.261,s=.789)
for i,key in enumerate(['haven-rock_09','haven-rock_moss_set_01','haven-rock_07','haven-namaqualand_stones_01','haven-stone_01']):
    put(key,-1.42+i*.69,.667+.136*sin(i*4),-.036,i*.37,s=(.327+.112*sin(i))/max(dims[key]))
feature('terrace','百叶凉亭会客区','后院 露台 火盆',5.96,'现代庭院')
deck(0,0,5.4,4.84)
put('modern-cabana',0,0,.015)
for s in [-1,1]:put('modern-chair',1.117*s,.323,.017,-s*1.07)
put('modern-fire',0,.535,.017)
put('modern-swing',0,-.82,.454)
put('border-hooks',1.266,-.708,1.573)
put('border-olive',-2.24,-.85,.015)
feature('reading','奶油弧形会客区','现代 日常 室内 客厅',4.92,'室内陈设')
deck(0,0,5.052,3.61,'wood-floorplank1')
put('modern-couch',-.314,-.573,.014)
put('modern-stool',1.294,.513,.014)
put('border-olive',-1.975,-.611,.014)
table=put('modern-side',-.162,.793,.014,s=1)
on(table,'modern-vessel',0,0,.75)
output.write_text(json.dumps(sets,ensure_ascii=False,indent=2)+'\n')

def architecture(plan):
    studio.parts={}
    for f in plan['floors']:
        box(S if f['finish']=='concrete-plate' else O,(f['x'],-f['z'],-.038),(f['w'],f['d'],.097),.006)
    for line in plan['walls']:
        x,z=line['start'];u,v=line['end']
        length=math.hypot(u-x,v-z);h=line['h']
        k={'wood-woodplank19':T,'preset-charcoal':I,'preset-sage':VV}.get(line['paint'],VV if line['paint']=='preset-sage' else C)
        with group((x,-z,0),(0,0,math.atan2(z-v,u-x))):
            last=0
            for op in sorted(line['holes'],key=lambda o:o['at']):
                cx,w,cz,height=op['at'],op['w'],op['y'],op['h']
                left=cx-w/2
                if left>last:box(k,((last+left)/2,0,h/2),(left-last,.18,h),0)
                last=cx+w/2
                lo=cz-height/2;hi=cz+height/2
                if lo>.01:box(k,(cx,0,lo/2),(w,.18,lo),0)
                box(k,(cx,0,(h+hi)/2),(w,.18,h-hi),0)
                for s in [-1,1]:
                    box(N,(cx+w*s/2,0,cz),(.062,.225,height+.063))
                    box(N,(cx,0,cz+height*s/2),(w,.225,.063))
                if op['kind']=='garage':
                    for t in range(7):box(I,(cx,0,(t+.5)*height/7),(w,.098,height/7-.012))
                elif op['kind']=='door':
                    box(T,(cx,0,cz),(w,.094,height))
                    rod(A,(cx+w*.31,-.108,.82),(cx+w*.31,-.108,1.35),.018)
                else:
                    box(BL,(cx,0,cz),(w,.032,height))
                    panes=max(2,round(w/1.12))
                    for t in range(1,panes):box(N,(left+w*t/panes,0,cz),(.047,.15,height))
            if length>last:box(k,((length+last)/2,0,h/2),(length-last,.18,h),0)
    for roof in plan['roofs']:
        w,d=roof['w']+.67,roof['d']+.67
        a=math.radians(roof['pitch'])
        with group((roof['x'],-roof['z'],roof['h'])):
            box(C,(0,0,.068),(w-.38,d-.38,.143),0)
            if roof['style']=='hip':
                rise=d*.5*math.tan(a)
                half=max(.015,(w-d)/2)
                geo(I,[(-w/2,-d/2,.18),(w/2,-d/2,.18),(w/2,d/2,.18),(-w/2,d/2,.18),(-half,0,.18+rise),(half,0,.18+rise)],[(0,1,5,4),(1,2,5),(2,3,4,5),(3,0,4)])
                box(I,(0,0,.133),(w,d,.096))
            elif roof['style']=='gable':
                for s in [-1,1]:
                    box(I,(0,d*.25*s,.181+d*.25*math.tan(a)),(w,d*.5/cos(a),.113),.009,(-a*s,0,0))
                    poly(C,(s*(w*.5-.283),0,.14),[(-d*.5,0),(d*.5,0),(0,d*.5*math.tan(a))],.083,0,(0,0,pi/2))
            else:
                box(N,(0,0,.175+d*.5*math.tan(a)),(w,d/cos(a),.146),.012,(a,0,0))
                if a:
                    for s in [-1,1]:poly(C,(s*(w*.5-.31),0,.126),[(-d*.5,0),(d*.5,0),(d*.5,d*math.tan(a))],.14,0,(0,0,pi/2))
                    box(C,(0,d*.5-.31,.12+d*.5*math.tan(a)),(w-.61,.1,d*math.tan(a)))
    objs=[]
    for k,(vs,fs,sm) in studio.parts.items():
        data=bpy.data.meshes.new(k)
        data.from_pydata(vs,[],fs)
        data.materials.append(material(k))
        objs.append(obj(plan['name']+' · '+k,data))
    return objs
def compose(plan):
    objs=architecture(plan)
    transforms=[]
    imported={}
    for item in plan['items']:
        key=item['key']
        if key not in imported:
            before=set(sc.objects)
            bpy.ops.import_scene.gltf(filepath=str(out/(key+'.glb')))
            imported[key]=[(o.data,o.matrix_world.copy()) for o in set(sc.objects)-before if o.type=='MESH']
            for o in set(sc.objects)-before:bpy.data.objects.remove(o,do_unlink=True)
        pose=transform((item['x'],-item['z'],item['y']),(0,0,item['angle']),item['scale'])
        if item['parent'] is not None:pose=transforms[item['parent']]@pose
        transforms.append(pose)
        for mesh,mat in imported[key]:
            o=obj(key,mesh)
            o.matrix_world=pose@mat
            objs.append(o)
    return objs
sc.render.resolution_x=sc.render.resolution_y=416
sc.cycles.samples=5
for plan in sets:
    if args and plan['key'] not in args:continue
    objects=compose(plan)
    preview(objects,out/(plan['key']+'.webp'),.467 if plan['roofs'] else .284,.328 if plan['roofs'] else .256)
    if plan['roofs']:
        bpy.context.preferences.filepaths.save_version=0
        bpy.ops.wm.save_as_mainfile(filepath=str(cache/(plan['name']+'.blend')),compress=True)
    for o in objects:bpy.data.objects.remove(o,do_unlink=True)
    bpy.data.orphans_purge(do_recursive=True)
    material.cache_clear()
    print('SET',plan['name'],flush=True)
