import sys
sys.path.insert(0,'scripts/season')
from motifs import *
def pumpkin(p,d,k,tall=.76,stem=A):
    with group(p,s=(d,d,d*tall)):
        spin(k,(0,0,0),[(.23,0),(.32,.018),(.39,.065),(.456,.162),(.493,.32),(.5,.51),(.478,.71),(.427,.86),(.36,.946),(.28,.986),(.19,.98),(.108,.938),(.045,.89)],120,flute=12,rib=.048)
        pipe(stem,[(0,0,.88),(.02,0,1),(.045,.01,1.09),(.08,.015,1.15)],.041)
        pipe(stem,[(.046+.07*cos(a),.035+.028*i/24,.998+.068*sin(a)) for i,a in enumerate([i*.32 for i in range(24)])],.008)
def bat(p,w,k=N):
    with group(p,s=w):
        for s in (-1,1):
            poly(k,(0,0,0),[(s*x,z) for x,z in [(0,.06),(.21,.178),(.5,.19),(.42,.118),(.365,-.008),(.31,.006),(.25,-.012),(.198,-.11),(.134,-.066),(.075,-.085),(0,-.207)]],.023,.004,(0,0,.29*s))
            poly(k,(0,-.015,.05),[(s*.05,0),(s*.044,.096),(0,.028)],.021)
        ball(k,(0,0,0),(.052,.04,.143))
def leaf(p,size,k,rot=(0,0,0)):
    with group(p,rot,size):
        pts=[(0,1),(.135,.7),(.3,.79),(.25,.47),(.54,.58),(.49,.41),(.7,.36),(.42,.16),(.49,.012),(.068,.069),(.024,-.23)]
        poly(k,(0,0,0),pts+[(-x,z) for x,z in pts[:0:-1]],.028,.005)
        for x,z in [(0,.87),(.53,.37),(-.53,.37)]:rod(G,(0,-.018,0),(x,-.018,z),.014,.004,6)
def acorn(p,d):
    with group(p,s=d):
        spin(T,(0,0,0),[(.024,0),(.13,.06),(.29,.17),(.386,.38),(.39,.77),(.24,.82)])
        spin(A,(0,0,0),[(.414,.662),(.45,.695),(.43,.8),(.27,.94),(.025,.99)],64,flute=21,rib=.039)
        rod(B,(0,0,.94),(.066,0,1.1),.049)
def wheat(p,l,a):
    with group(p,(0,a*.37,a),l):
        rod(O,(0,0,0),(0,0,.856),.009,.004,6)
        for j in range(10):
            s=(-1)**j
            ball(Y,(.015*s,0,.768+j*.02),(.018,.017,.038),(0,s*.45,0),8)
            rod(L,(.018*s,0,.77+j*.02),(.049*s,0,.838+j*.02),.002,.0007,4)
def dish(k,d):
    spin(k,(0,0,0),[(d*.28,0),(d*.29,.008),(d*.43,.016),(d*.5,.035),(d*.49,.04),(d*.42,.025),(d*.26,.017)])
    ring(A,(0,0,.037),d*.494,.002)
fall='thanksgiving'
spooky='halloween'
@design('harvest-squash','奶油釉棱纹南瓜','Fluted ceramic squash',fall,'秋季 桌面 壁炉 餐桌')
def squash():pumpkin((0,0,0),.246,C,.68)
@design('harvest-bloom','秋菊南瓜花器','Harvest mum planter',fall,'前门 花艺 前院 门廊')
def planter():
    pumpkin((0,0,0),.415,E,.81,M)
    for i in range(62):
        t=i/62;a=i*2.4
        p=(.21*cos(a)*sqrt(t),.21*sin(a)*sqrt(t),.36+.16*(1-t))
        rod(M,(0,0,.29),p,.004,n=5)
        flower(p,choice([J,Y,R,OR]),rand(.043,.059),'mum',(0,t*1.3,a))
@design('harvest-wheat','麦穗束桌饰','Sculpted wheat sheaf',fall,'餐桌 摆件 秋收 壁炉')
def sheaf():
    for a in angles(35):
        with group((.036*cos(a),.036*sin(a),0),(0,.16,a)):wheat((0,0,0),rand(.35,.46),rand(-.33,.33))
    for z in [.07,.076,.082,.088,.094,.1]:ring(L,(0,0,z),.058,.004)
    bow((0,-.064,.093),.104,D)
@design('harvest-acorn','橡果餐巾扣','Acorn napkin ring',fall,'桌面 餐具 秋收')
def napkin():
    ring(A,(0,0,.03),.028,.004,(0,pi/2,0))
    for i in range(7):
        a=i*2.4
        cyl(L,(0,.011*cos(a),.03+.011*sin(a)),.009,.21+.026*sin(a),(0,pi/2,0),16)
    with group((0,0,.064),(0,1,0)):acorn((0,0,0),.042)
    leaf((-.005,0,.067),.045,E,(-pi/2,-.8,0))
@design('harvest-leaves','枫叶橡果藤','Maple acorn garland',fall,'秋季 花环 围栏 栅栏 藤条 壁炉',wall,angle=.17)
def maple():
    path=[(1.95*(i/44-.5),0,-.22*sin(pi*i/44)) for i in range(45)]
    pipe(B,path,.007)
    for i,p in enumerate(path):
        leaf(p,rand(.09,.14),choice([E,D,Y,J]),(rand(-.46,.49),(-1)**i*1.3+.3*i,.2))
        if i%4==0:acorn(V(p)+V((0,-.04,-.089)),.09)
@design('harvest-turkey','扇尾火鸡雕塑','Pleated turkey sculpture',fall,'摆件 桌面 餐桌 火鸡')
def bird():
    for i in range(13):
        a=(i-6)*.205
        with group((0,.042,.069),(0,a,0)):
            ball([T,A,E][i%3],(0,0,.122),(.039,.013,.114))
            rod(G,(0,-.014,.052),(0,-.014,.215),.002)
    ball(C,(0,-.009,.084),(.117,.081,.087),n=32)
    ball(C,(0,-.061,.173),(.046,.038,.109))
    ball(C,(0,-.073,.248),.045)
    for s in (-1,1):ball(K,(.024*s,-.108,.259),.005)
    rod(A,(0,-.103,.249),(0,-.141,.226),.019,.002,14)
    ball(D,(.013,-.111,.211),(.012,.01,.026))
@design('harvest-pie','南瓜派与奶油花','Pumpkin cream pie',fall,'感恩节 甜点 餐桌 食物',tilt=.65)
def pie():
    dish(W,.34)
    spin(O,(0,0,.016),[(.102,0),(.129,.036),(.13,.04)],96,flute=24,rib=.019)
    cyl(OR,(0,0,.055),.119,.008)
    for a in angles(30):ball(O,(.126*cos(a),.126*sin(a),.06),(.013,.018,.009),(0,.32,a))
    for a in angles(9):
        spin(C,(.09*cos(a),.09*sin(a),.058),[(.018,0),(.019,.008),(.012,.019),(.001,.029)],24,flute=6,rib=.18)
@design('harvest-wreath','麦穗半环门饰','Wheat crescent wreath',fall,'花环 玄关 前门 秋季',wall)
def wheat_ring():
    ring(A,(0,0,0),.296,.009,front)
    for i in range(46):
        a=pi*.52+i*.073
        with group((.296*cos(a),0,.296*sin(a)),(0,-a,0)):wheat((0,0,0),rand(.214,.28),rand(-.9,.3))
    bow((-.13,-.055,-.27),.19,E)
@design('harvest-stack','门廊丰收葫芦塔','Stacked porch gourds',fall,'落地 前门 户外 前院 门廊')
def gourds():
    pot(.205,.313,I)
    for z,d,k,h in [(.28,.48,E,.61),(.57,.36,C,.86),(.865,.27,OL,1.04)]:pumpkin((0,0,z),d,k,h,T)
@design('boo-bats','折翼蝙蝠墙群','Folded flight bats',spooky,'门廊 前门 墙饰 栅栏',wall,angle=.19)
def bats():
    for x,z,w,a in [(-.48,-.2,.31,.13),(-.23,.02,.405,-.2),(.12,.22,.32,-.44),(.406,.448,.22,-.61),(.18,-.053,.18,-.4)]:
        with group((x,0,z),(0,a,0)):bat((0,0,0),w)
def crawler(p,w):
    with group(p,s=w):
        ball(N,(0,0,.04),(.16,.121,.206))
        ball(I,(0,0,-.15),.102)
        for s in (-1,1):
            ball(A,(.04*s,-.1,-.163),.018)
            for i in range(4):
                a=(i-1.5)*.68
                pipe(N,[(s*.09,0,0),(s*.35*cos(a),-.06,.33*sin(a)),(s*.57*cos(a),.07,.53*sin(a))],.019)
@design('boo-web','蛛网圆环','Spiderweb wall ring',spooky,'门廊 围栏 门饰 花环',wall)
def web():
    ring(I,(0,0,0),.43,.009,front)
    for a in angles(11):rod(N,(.042,0,.064),(.431*cos(a),0,.431*sin(a)),.004)
    for j in range(1,6):
        pipe(I,[(.042*(1-j/6)+.43*j/6*cos(a)*(1-.083*abs(sin(a*5.5))),0,.064*(1-j/6)+.43*j/6*sin(a)*(1-.083*abs(sin(a*5.5)))) for a in angles(110)],.0035,6,True)
    crawler((.12,-.035,-.17),.23)
@design('boo-spider','巨型草坪蜘蛛','Lawn spider',spooky,'草坪 大摆件 前院')
def yard_spider():
    with group((0,0,.255),(-pi/2,0,0)):crawler((0,0,0),1.46)
@design('boo-black','哑黑金柄南瓜','Black fluted pumpkin vase',spooky,'桌面 摆件 玄关 秋季')
def black():
    pumpkin((0,0,0),.235,N,1.24)
    for a in angles(6):
        with group((0,0,.27),(0,.69,a)):
            rod(N,(0,0,0),(0,0,.21),.004)
            for j in range(6):blade(N,(0,0,.038*j),(.062*(-1)**j,0,.063),.024,.016)
@design('boo-ghost','波浪瓷幽灵','Porcelain draped ghost',spooky,'玄关 摆件 桌面')
def ghost():
    rows=[]
    for z,r in [(0,.124),(.017,.12),(.05,.098),(.148,.078),(.194,.077),(.225,.071),(.251,.05),(.266,.029),(.269,.005)]:
        rows.append([(cos(a)*r*(1+.127*(1-z/.269)*cos(a*7)),sin(a)*r*(1+.127*(1-z/.269)*cos(a*7)),z+.009*(1-z/.269)*sin(a*7)) for a in angles(84)])
    rings(C,rows)
    for s in [-1,1]:ball(N,(.022*s,-.074,.197),(.009,.006,.018))
    ball(N,(0,-.08,.163),(.007,.006,.011))
@design('boo-cat','弯月黑猫剪影','Black cat in a crescent',spooky,'前院 草坪 门廊 地插')
def cat():
    poly(A,(0,0,.64),[(.37*cos(a),.37*sin(a)) for a in [1.13+4.05*i/48 for i in range(49)]]+[(.16+.304*cos(a),.344*sin(a)) for a in [4.66-3.06*i/48 for i in range(49)]],.024,.003)
    ball(N,(0,0,.52),(.13,.05,.217))
    ball(N,(0,0,.755),(.126,.052,.109))
    for s in (-1,1):
        poly(N,(0,0,.79),[(s*.12,0),(s*.12,.147),(s*.025,.052)],.05,.005)
        ball(Y,(s*.052,-.05,.757),(.025,.008,.013),(0,-.24*s,0))
        ball(K,(s*.052,-.059,.756),(.004,.003,.012))
        rod(I,(s*.046,0,0),(s*.046,0,.47),.009)
    pipe(N,[(.068,0,.395),(.211,0,.408),(.273,0,.522),(.271,0,.591),(.245,0,.627)],.021)
@design('boo-hats','悬空巫帽','Floating witch hat',spooky,'天花 门廊 树饰 悬挂',hang)
def hat():
    spin(N,(0,0,0),[(.239,0),(.245,.009),(.24,.016),(.127,.02),(.105,.109),(.06,.264),(.025,.34)],64)
    rod(N,(0,0,.29),(.091,0,.37),.045,.004,32)
    cyl(PU,(0,0,.064),.124,.064,top=.111)
    box(A,(0,-.122,.065),(.081,.01,.053))
    box(N,(0,-.128,.065),(.066,.005,.036))
    loop((.031,0,.359))
@design('boo-snake','盘蛇烛台','Serpentine candlestick',spooky,'壁炉 烛台 桌面')
def snake():
    cyl(N,(0,0,.012),.088,.024)
    cyl(A,(0,0,.146),.012,.264)
    cyl(A,(0,0,.268),.033,.043)
    cyl(I,(0,0,.38),.017,.206)
    pipe(A,[(.036*cos(a),.036*sin(a),.033+i*.00214) for i,a in enumerate([i*.182 for i in range(100)])],.012)
    ball(A,(.031,-.019,.246),(.018,.029,.017))
    rod(N,(0,0,.48),(0,0,.498),.002)
save_source('秋季装饰.blend')
