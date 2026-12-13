from studio import *
def blade(k,p,v,width,arc=.0,fold=.24,twist=0,shape=(.05,.8,1,.62,.015)):
    # Midrib, folded margins and arched tip
    v=V(v);p=V(p)
    side=V((-v.y,v.x,0)).normalized()
    if not side.length:side=V((1,0,0))
    normal=v.normalized().cross(side)
    side=side*cos(twist)+normal*sin(twist)
    vs=[];fs=[]
    for i,w in enumerate(shape):
        u=i/(len(shape)-1);q=p+u*v+V((0,0,4*u*(1-u)*arc))
        vs.extend([q-side*width*w,q+normal*width*w*fold,q+side*width*w])
        if i:
            a=3*i
            fs.extend([(a-3,a,a+1,a-2),(a-2,a+1,a+2,a-1)])
    geo(k,vs,fs,True)
def pot(r,h,k=S,style='rib'):
    with group(s=(r,r,h)):
        if style=='urn':
            prof=[(.62,0),(.67,.03),(.67,.09),(.5,.12),(.34,.24),(.35,.29),(.55,.34),(.78,.46),(.9,.65),(.9,.83),(1,.91),(.99,.99),(.84,1),(.79,.85)]
            spin(k,(0,0,0),prof,96,flute=24,rib=.025)
            for z,rad in [(.1,.64),(.31,.45),(.87,.96)]:ring(A,(0,0,z),rad,.025)
        elif style=='woven':
            spin(T,(0,0,0),[(.77,0),(.98,.9),(.95,1)])
            for i in range(15):
                z=.045+i*.065
                pipe(L if i%4 else O,[((.8+.2*z+.028*cos(22*a+i*pi))*cos(a),(.8+.2*z+.028*cos(22*a+i*pi))*sin(a),z) for a in angles(132)],.037,5,True)
            for a in angles(44):rod(O,(.78*cos(a),.78*sin(a),.01),(.99*cos(a),.99*sin(a),1),.029,n=5)
            ring(L,(0,0,1),1,.04)
        else:
            spin(k,(0,0,0),[(.64,0),(.69,.04),(.98,.88),(1,.96),(.98,1),(.89,.99),(.87,.85)],96,flute=32,rib=.026)
            ring(k,(0,0,.94),.995,.045)
        cyl(K,(0,0,.9),.86,.04)
def ivy(p,v,k,w):
    with group(p,align((0,0,0),v),(w,w,V(v).length)):
        pts=[(0,0,0),(-.65,.04,-.08),(-.53,0,.24),(-1,.01,.47),(-.38,0,.5),(0,0,1),(.38,0,.5),(1,0,.47),(.53,0,.24),(.65,.04,-.08),(0,-.23,.35)]
        geo(k,pts,[(10,(j+1)%10,j) for j in range(10)],True)
def cone(p,h):
    with group(p,s=h):
        for j in range(8):
            rad=.24*sin(pi*(j+1)/10)**.75
            for a in angles(8):
                with group((0,0,j*.102), (0,0,a+j*.38)):
                    ball(choice([T,B,CO]),(rad,0,.1),(.105,.1,.18),(0,.64,0),8)
def bow(p,w,k=R):
    with group(p,s=w):
        for side in (-1,1):
            pts=[(side*x,-.07*sin(t*pi),z) for t in [i/24 for i in range(25)] for x,z in [(.47*sin(pi*t)**.84,.15*sin(2*pi*t)+.08*sin(pi*t))]]
            pipe(k,pts,.06)
            poly(k,(0,.02,0),[(side*x,z) for x,z in [(0,0),(.18,.02),(.37,-.53),(.28,-.48),(.21,-.59)]],.048,.01)
        box(k,(0,-.05,0),(.19,.24,.24),.06)
        box(G,(0,-.176,0),(.034,.012,.18),.004)
def pine_tip(p,v,diam,k,rows=8):
    # Billowed needle fans staggered above and below the woody shoot
    with group(p,align((0,0,0),v),V(v).length):
        for j in range(rows):
            z=j/rows*.85
            a=j*2.4
            x,y=cos(a)*diam,sin(a)*diam
            pts=[(0,0,z-.04),(x-y*.58,y+x*.58,z+.16),(x*1.25,y*1.25,z+.28),(x+y*.58,y-x*.58,z+.16),(0,0,z+.32)]
            geo(k,pts,[(0,1,2),(0,2,3),(1,4,2),(2,4,3)])
def pine_branch(p,a,length,drop,k1,k2):
    with group(p,(0,0,a),length):
        rod(K,(0,0,0),(.93,0,-drop),.018,.006,6)
        for i in range(9):
            u=.12+i*.094
            side=(-1)**i
            pine_tip((u,0,-u*drop),(.19,side*(1-u)*.32,.094+rand(-.05,.05)),.237,choice([k1,k1,k2]),7)
        pine_tip((.81,0,-.81*drop),(.25,0,.084),.21,k2,8)
def conifer(h,w,layers,count,style):
    base=.135*h
    if style=='estate':
        base=.61
        spin(I,(0,0,0),[(.56,0),(.58,.04),(.58,.085),(.53,.1),(.47,.39),(.48,.44),(.47,.48),(.4,.48)],12)
        for a in angles(12):
            with group(r=(0,0,a)):
                rod(A,(.53,0,.095),(.472,0,.425),.009)
                ball(A,(.54,0,.09),.018)
        for z,rad in [(.067,.58),(.445,.48)]:ring(A,(0,0,z),rad,.012,n=12)
    elif style=='pot':
        pot(.22,.39,I,'urn');base=.48
    elif style=='basket':
        pot(.23,.28,L,'woven');base=.32
    elif style=='alpine':
        base=.16*h
        cyl(O,(0,0,.035),w*.24,.07)
        ring(B,(0,0,.05),w*.233,.005)
    else:
        for i in range(4):
            with group(r=(0,0,i*pi/2)):
                rod(I,(0,0,.105),(.26*w,0,.016),(.024,.032))
                cyl(I,(.26*w,0,.01),.024,.02)
        cyl(I,(0,0,.09),.041,.16)
    rod(B,(0,0,.07),(0,0,h*.988),.018*h,.004)
    snow=style=='snow'
    power={'alpine':.78,'wide':.807,'snow':.8,'basket':.78,'wall':.81,'pencil':.63,'estate':.79,'pot':.8}[style]
    for j in range(layers):
        u=j/layers
        z=base+(h-base)*u
        radius=w*.49*(1-u)**power*(1 if j else .9)
        if style=='estate':
            radius*=1 if j%3==0 else .84
            z+=.045*(j%3)
        for i in range(max(4,int(count*(1-.52*u)))):
            a=i*tau/max(4,int(count*(1-.52*u)))+j*2.4+rand(-.08,.08)
            if style=='wall' and sin(a)>-.17:continue
            drop=rand(.025,.16) if style!='alpine' else rand(.12,.29)
            if style=='snow':drop=rand(.135,.24)
            if style=='estate':drop=.24 if j%3==0 else .055
            pine_branch((0,0,z+rand(-.018,.018)),a,radius*rand(.909,1.06),drop,*((WH,W) if snow else (F,M)))
        # Infill only behind the outline. Keep the original spacing of the outer boughs.
        for a in angles(max(5,int(count*.76))):
            a+=j*1.84
            if style=='wall' and sin(a)>-.16:continue
            reach=radius*rand(.61,.79)
            pine_tip((0,0,z+.316*(h-base)/layers),(reach*cos(a),reach*sin(a),.014),.165,WH if snow else F,15)
    pine_tip((0,0,h*.911),(0,0,h*.086),.14,W if snow else M,17)
def flower(p,k,size=1,kind='daisy',tilt=(0,0,0)):
    with group(p,tilt,size):
        layers=3 if kind in ('rose','mum') else 1
        for j in range(layers):
            for a in angles(9 if layers>1 else 13):
                with group(r=(0,0,a+j*.28)):
                    l=1-.23*j
                    blade(k,(.07,0,0),(l,0,{'rose':.6,'mum':.3,'cone':-.46}.get(kind,.04)+j*.18),.41*l if layers>1 else .21,.16 if kind!='rose' else -.18,.45)
        ball(B if kind=='cone' else Y,(0,0,.08),(.34,.34,.34 if kind=='cone' else .18),n=10)
        if layers==1:
            for a in angles(11):ball(OR if kind=='cone' else J,(.27*cos(a),.27*sin(a),.16),.06,n=6)
def strand(path,k=F,kind='winter',width=.08):
    pipe(k,path,.012)
    for i,q in enumerate(path):
        for side in (-1,1):
            v=V((rand(-.06,.06),rand(-.07,.015),side*width*rand(.55,1.2)))
            if kind=='winter':pine_tip(q,v,.28,choice([F,M]),12)
            elif kind=='ivy':ivy(q,v,choice([k,M,OL]),width*.5)
            else:blade(choice([k,VV,OL]),q,v,width*.28,.014)
        if kind=='winter' and i%6==1:
            for j in range(3):ball(R,V(q)+V((.014*j,-.045,rand(-.034,.034))),.016,n=10)
        if kind=='winter' and i%16==0:cone(V(q)+V((0,-.05,-.052)),.093)
