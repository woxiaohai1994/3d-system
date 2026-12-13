import sys
sys.path.insert(0,'scripts/season')
from botany import *
outside='庭院 前院 后院 露台 门廊 户外 现代'
room='家居 家具 日常 室内 客厅 现代'
def cushion(k,p,w,d,h,vertical=False):
    with group(p,(-1.39,0,0) if vertical else None):
        box(k,(0,0,0),(w,d,h),.062)
        for z in [-.29*h,.29*h]:
            path=[]
            for i in range(4):
                a=i*pi/2
                for j in range(6):
                    b=a+j*pi/10
                    path.append(((w/2-.066)*(1 if i in [0,3] else -1)+.061*cos(b),(d/2-.066)*(1 if i<2 else -1)+.061*sin(b),z))
            pipe(k,path,.006,6,True)
def steel(p,h=.82):
    box(I,(p[0],p[1],h/2),(.119,.119,h),.005)
    box(N,(*p,.036),(.17,.17,.072),.009)
    for j in [-1,1]:cyl(Q,(p[0]+j*.044,p[1]-.06,.11),.006,.006,front)
@design('modern-cabana','百叶顶铝合金凉亭','Louvered garden pavilion','pavilion',outside+' 凉亭 棚子',angle=.61,tilt=.29)
def pergola():
    for s in [-1,1]:
        for t in [-1,1]:steel((s*1.84,t*1.42),2.47)
        box(N,(s*1.84,0,2.55),(.123,2.97,.2))
        box(N,(0,1.42*s,2.55),(3.565,.127,.2))
        box(T,(0,1.42*s,2.471),(3.559,.134,.042))
    for i in range(25):
        box(I,(i*.141-1.69,0,2.58),(.162,2.72,.031),.008,(0,-.41,0))
        for s in [-1,1]:cyl(Q,(i*.141-1.69,s*1.36,2.58),.013,.026,front)
    for j in range(17):box(O,(-1.75+j*.079,1.42,1.235),(.044,.071,2.428),.006)
@design('modern-bower','弧顶木肋花廊','Arched timber arbor','pavilion',outside+' 花架 花园')
def bower():
    for y in [-.61,0,.61]:
        pts=[(-.98,y,0)]+[(.98*cos(a),y,1.69+.98*sin(a)) for a in [pi-i*pi/36 for i in range(37)]]+[(.98,y,0)]
        pipe(T,pts,.062,8)
    for a in [i*pi/18 for i in range(19)]:box(O,(.977*cos(a),0,1.69+.977*sin(a)),(.044,1.52,.064),.004,(0,-a,0))
    for s in [-1,1]:
        for j in range(7):box(I,(s*.98,0,.22+j*.205),(.04,1.28,.031))
@design('modern-screen','错层隐私格栅','Slatted privacy screen','fence',outside+' 栅栏 遮挡')
def screen():
    for s in [-1,1]:steel((s*.87,0),1.82)
    for i in range(18):
        box(T if i%4==1 else O,(0,.026*(-1)**i,.148+.093*i),(1.68,.059,.084),.007)
    box(I,(0,0,1.817),(1.87,.153,.04))
@design('modern-shade','三角张拉遮阳帆','Tensioned shade sail','pavilion',outside+' 遮阳')
def shade():
    pts=[V((-1.79,-1.25,2.31)),V((1.78,-1.23,2.71)),V((.73,1.86,2.51))]
    for p in pts:
        rod(I,(p.x,p.y,0),p,.043)
        cyl(I,(p.x,p.y,.032),.108,.064)
        ring(Q,p,.049,.013)
    for k in range(3):
        a,b=pts[k],pts[(k+1)%3];c=sum(pts,V((0,0,0)))/3
        curve=[a.lerp(b,t).lerp(c,.051+.124*sin(pi*t)) for t in [i/24 for i in range(25)]]
        pipe(L,curve,.012)
        rod(Q,a,curve[0],.009)
        geo(C,[c]+curve,[(0,i+1,i+2) for i in range(24)])
@design('modern-fire','浅盘混凝土火盆','Low concrete fire bowl','yard',outside+' 火塘 火盆')
def fire():
    spin(S,(0,0,0),[(.276,0),(.295,.062),(.36,.091),(.437,.152),(.493,.254),(.511,.322),(.51,.337),(.454,.337),(.448,.322),(.413,.231)],72)
    cyl(I,(0,0,.241),.423,.023)
    for i in range(216):
        a=i*2.4;r=.387*sqrt(i/216)
        ball(choice([K,N,I]),(r*cos(a),r*sin(a),.274+rand(-.015,.012)),(.039,.033,.026),(rand(0,1),0,a),8)
    ring(B,(0,0,.306),.182,.012)
@design('modern-chair','编绳柚木休闲椅','Cord lounge chair','patio',outside+' 单椅')
def chair():
    for s in [-1,1]:
        for t in [-1,1]:rod(T,(s*.356,t*.374,0),(s*.349,t*.31,.616),(.051,.051))
        box(O,(s*.354,0,.63),(.081,.767,.045),.019)
        box(T,(s*.354,0,.317),(.049,.732,.074))
        for i in range(22):rod(L,(s*.35,i*.028-.294,.35),(s*.35,i*.028-.294,.61),.007)
    for i in range(8):box(T,(0,i*.082-.289,.32),(.704,.072,.047))
    cushion(C,(0,-.048,.412),.662,.67,.154)
    cushion(C,(0,.294,.603),.662,.491,.143,True)
@design('modern-daybed','双人浮台躺床','Floating teak daybed','patio',outside+' 泳池 躺椅')
def bed():
    box(I,(0,0,.086),(1.42,1.56,.172),.021)
    for i in range(25):box(T,(0,-.973+.081*i,.204),(1.874,.077,.068),.006)
    for s in [-1,1]:
        cushion(C,(s*.369,0,.347),.731,1.92,.215)
        cushion(VV,(s*.369,.759,.503),.66,.322,.139)
        box(N,(s*.776,.326,.263),(.019,.58,.05))
@design('modern-swing','门廊双人吊椅','Porch swing bench','patio',outside+' 秋千 悬挂',hang)
def swing():
    for i in range(8):box(T,(0,-.295+i*.083,.044),(1.661,.074,.06))
    for i in range(5):box(O,(0,.303+i*.022,.114+i*.101),(1.62,.058,.088),.006,(-.19,0,0))
    for s in [-1,1]:
        for y in [-.245,.245]:
            rope=(s*.777,y,.05)
            rod(L,rope,(s*.777,0,1.936),.012)
            cyl(A,rope,.026,.087)
        ring(I,(s*.777,0,1.966),.036,.008,front)
    cushion(C,(0,-.017,.143),1.486,.56,.132)
    for s in [-1,1]:cushion(VV,(s*.486,.181,.367),.437,.43,.152,True)
@design('modern-side','沙漏形陶瓷边几','Ceramic hourglass side table','patio',outside+' 边桌',surface=True)
def side():
    spin(E,(0,0,0),[(.183,0),(.193,.023),(.181,.078),(.114,.201),(.107,.257),(.13,.316),(.231,.438),(.236,.451)],96,flute=32,rib=.029)
    cyl(C,(0,0,.467),.246,.036)
@design('modern-step','圆角踏步石','Rounded stepping pad','paths',outside+' 石头 庭院小径')
def step():
    box(S,(0,0,.041),(.707,.441,.082),.035)
    for x in [-.246,-.216,-.186]:box(L,(x,0,.082),(.008,.371,.003),.001)
@design('modern-hearth','悬浮木台线性壁炉','Oak ledge linear fireplace','fireplaces',room+' 圣诞壁炉 壁炉架',surface=True)
def hearth():
    box(S,(0,.104,.617),(1.98,.211,1.234),.024)
    for x in [-.891,.891]:box(C,(x,-.066,.62),(.193,.168,1.221),.011)
    for z,h in [(.127,.254),(.982,.5)]:box(C,(0,-.062,z),(1.603,.167,h),.006)
    box(I,(0,-.029,.491),(1.612,.074,.507))
    for i in range(50):
        ball(choice([N,K,I]),(-.765+.031*i,-.089,.292),(.041,.046,rand(.024,.046)),n=9)
    for s in [-1,1]:
        box(I,(0,-.102,.492+.245*s),(1.62,.093,.034))
        box(I,(s*.789,-.115,.486),(.034,.09,.482))
    box(T,(0,-.019,1.274),(2.121,.474,.104),.012)
    box(B,(0,-.018,1.21),(1.993,.372,.036),.009)
@design('modern-fluted','竖纹石材拱形壁炉','Fluted arch mantel','fireplaces',room+' 圣诞壁炉',surface=True)
def arch_fire():
    box(I,(0,.096,.543),(1.518,.144,1.086),.017)
    pts=[(.45*cos(a),.373+.45*sin(a)) for a in [j*pi/44 for j in range(45)]]
    poly(C,(0,-.066,0),[(-.78,0),(-.78,1.134),(.78,1.134),(.78,0),(.45,0)]+pts+[(-.45,0)],.301,.008)
    for s in [-1,1]:
        for i in range(7):cyl(L,(s*(.503+.041*i),-.214,.559),.019,1.114)
    box(S,(0,0,.039),(1.762,.544,.078),.012)
    box(C,(0,0,1.154),(1.718,.493,.061),.012)
    for z in [.116,.192]:
        for y in [-.054,-.14]:cyl(T,(0,y,z),.043,.64,(0,pi/2,0))
@design('modern-console','胶囊形玄关台','Capsule console','tables',room+' 入口 玄关 台面',surface=True)
def console():
    for x in [-.47,.47]:
        spin(T,(x,0,0),[(.146,0),(.151,.021),(.151,.766)],96,flute=24,rib=.035)
        ring(A,(x,0,.031),.153,.006)
    with group(s=(1,.288,1)):cyl(C,(0,0,.796),.794,.07,n=80)
@design('modern-couch','弧背云朵沙发','Curved lounge sofa','sofas',room+' 沙发')
def sofa():
    with group(s=(1,.488,1)):
        cyl(B,(0,0,.096),.993,.192,n=64)
        spin(C,(0,0,.148),[(1.047,0),(1.176,.037),(1.22,.105),(1.22,.21),(1.19,.282),(1.078,.323)],72)
    pts=[(1.08*cos(a),.514*sin(a),.509+.132*sin(a)) for a in [i*pi/56 for i in range(57)]]
    pipe(C,pts,.203,20)
    for p in [pts[0],pts[-1]]:ball(C,p,.203,n=24)
    for s in [-1,1]:cushion(L,(.58*s,.251,.64),.41,.388,.143,True)
@design('modern-stool','圆柱软包脚凳','Boucle ottoman','seats',room+' 沙发 脚凳')
def ottoman():
    cyl(B,(0,0,.054),.279,.108)
    spin(L,(0,0,.065),[(.272,0),(.315,.045),(.33,.085),(.33,.28),(.309,.342),(.28,.364)],64)
    ring(C,(0,0,.368),.277,.005)
@design('modern-vessel','环形留白陶瓶','Loop ceramic vase','flowers',room+' 花器 摆件')
def vessel():
    ring(C,(0,0,.166),.116,.049,front,64)
    spin(C,(0,0,0),[(.083,0),(.084,.019),(.042,.05)])
    spin(C,(0,0,.312),[(.043,0),(.032,.066),(.039,.086),(.026,.084),(.026,.051)])
    ring(A,(0,0,.394),.036,.003)
@design('modern-tray','洞石长托盘','Travertine catchall','objects',room+' 玄关 收纳',surface=False,tilt=.61)
def tray():
    with group(s=(1,.48,1)):
        spin(S,(0,0,0),[(.16,0),(.193,.009),(.204,.032),(.197,.041),(.185,.039),(.176,.019),(.162,.014)],64)
@design('modern-shelf','悬挂式浮板','Suspended shelf','storage',room+' 搁板 墙饰',wall,.067)
def wall_shelf():
    box(T,(0,0,.029),(.984,.224,.058),.012)
    for s in [-1,1]:
        x=.389*s
        pipe(I,[(x,.116,.33),(x,-.121,.033),(x,-.12,0),(x,.109,0),(x,.116,.33)],.009)
        cyl(A,(x,.107,.322),.021,.027,front)
@design('modern-lines','浮雕几何壁画','Relief diptych','art',room+' 卧室 墙饰',wall)
def art():
    for s in [-1,1]:
        box(O,(s*.313,0,0),(.588,.042,.778))
        box(C,(s*.313,-.022,0),(.567,.012,.756))
        for i in range(11):
            r=.093+.014*i
            pts=[(s*.313+r*cos(a),-.035,.126*s+r*sin(a)*s) for a in [j*pi/32 for j in range(33)]]
            pipe(L if s>0 else E,[(s*.313+r,-.035,-.302*s)]+pts+[(s*.313-r,-.035,-.238*s)],.006)
@design('modern-awning','悬挑木格栅雨篷','Cantilever timber canopy','stairs',outside+' 入户 雨棚 门头',wall)
def canopy():
    box(I,(0,0,.122),(2.76,1.34,.116),.014)
    for j in range(28):box(O,(-1.31+.097*j,0,.04),(.077,1.263,.052))
    for s in [-1,1]:
        rod(I,(s*1.114,-.47,.166),(s*1.114,.634,.802),.019)
        box(I,(s*1.114,.64,.806),(.113,.056,.163))
@design('modern-batten','外墙竖条遮阳板','Timber facade fins','walls',outside+' 建筑 百叶 格栅',wall)
def panel():
    for z in [.134,1.41,2.701]:box(N,(0,.052,z),(1.19,.044,.056))
    for j in range(13):box(T,(j*.092-.552,0,1.42),(.051,.115,2.84),.004,(0,0,.269))
save_source('现代住宅与庭院单件.blend')
