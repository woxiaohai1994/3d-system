import sys
sys.path.insert(0,'scripts/season')
from motifs import *
love='valentine'
lucky='patrick'
july='independence'
def clover(p,d,k,leaves=3):
    with group(p,s=d):
        for a in angles(leaves):
            with group(r=(0,a,0)):heart(k,(0,0,.21),.464,.064)
        pipe(k,[(0,0,0),(-.035,0,-.23),(-.1,0,-.425),(-.197,0,-.55)],.025)
def base(r=.126):
    cyl(S,(0,0,.021),r,.042)
    ring(A,(0,0,.036),r,.003)
def string(n,l,depth):
    pts=[(l*(i/(n*8)-.5),0,-depth*sin(pi*i/(n*8))) for i in range(n*8+1)]
    pipe(L,pts,.0048)
    for end in (pts[0],pts[-1]):loop(end,.014)
    for i,q in enumerate(pts):
        if i%2==0 and i%8!=4:ball(O,q,.013,n=10)
    return pts[4::8]
def yard_post(h):
    rod(I,(0,0,0),(0,0,h),.009)
    rod(I,(.085,0,0),(.085,0,.15),.007)
    rod(I,(0,0,.15),(.085,0,.15),.007)
@design('love-loop','交叠双心雕塑','Interlocking heart sculpture',love,'桌面 客厅 玄关 爱心')
def duo():
    base()
    for s,k in [(1,A),(-1,D)]:
        with group((s*.067,s*.018,.169),(0,s*.31,0)):
            pipe(k,[(.114*sin(a)**3,0,.0071*(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a)+2)) for a in angles(64)],.012,12,True)
@design('love-vase','心形双口花器','Double bud heart vase',love,'花瓶 花艺 玫瑰 桌面')
def vase():
    heart(P,(0,0,.123),.268,.113)
    cyl(D,(0,0,.014),.076,.028)
    for s in [-1,1]:
        x=.073*s
        ring(A,(x,0,.249),.018,.003)
        rod(M,(x,0,.235),(x*1.32,0,.383+.04*s),.004)
        blade(M,(x,0,.284),(.08*s,0,.033),.023,.02)
        flower((x*1.32,0,.383+.04*s),R if s>0 else C,.062,'rose',(.97,.36*s,0))
@design('love-box','心形巧克力盒','Heart bonbon tray',love,'礼物 桌面 甜品',tilt=.83)
def chocolates():
    with group(r=(-pi/2,0,0)):
        heart(D,(0,0,0),.283,.047)
        heart(G,(0,-.024,0),.272,.003)
        for j,cols in enumerate([1,3,5,6,5]):
            for i in range(cols):
                x=(i-(cols-1)/2)*.04;z=j*.039-.089
                spin(K,(x,-.024,z),[(.016,0),(.018,.013)],24,(-pi/2,0,0),12,.078)
                ball([CO,DR,C][(i+j)%3],(x,-.038,z),(.015,.012,.015))
                ball(P,(x,-.05,z),.0034)
@design('love-garland','羊毛毡心形挂链','Felt heart bunting',love,'挂饰 栅栏 藤条 壁炉 墙饰',wall,angle=.18)
def love_string():
    for i,p in enumerate(string(9,1.66,.19)):
        x,y,z=p
        rod(A,p,(x,0,z-.065),.003)
        heart([R,P,C][i%3],(x,0,z-.093),.127,.031)
@design('love-floral','玫瑰拱形桌屏','Rose bud arch',love,'桌面 摆件 花艺')
def arch():
    box(S,(0,0,.017),(.48,.112,.034),.012)
    pts=[(-.193,0,.03)]+[(.193*cos(a),0,.19+.193*sin(a)) for a in [pi-j*pi/52 for j in range(53)]]+[(.193,0,.03)]
    pipe(A,pts,.007)
    for j in range(26):
        p=pts[1+j]
        flower(p,choice([P,C,H,D]),rand(.029,.046),'rose',(1.23,rand(-.46,.46),0))
    rod(G,(0,0,.383),(0,0,.245),.002)
    heart(R,(0,0,.204),.122,.022)
@design('love-pick','庭院爱心路标','Stacked hearts yard pick',love,'前院 插牌 草坪 路边')
def love_pick():
    yard_post(.88)
    for j,k in enumerate([D,H,P]):
        x=.066*(-1)**j
        with group((x,-.024,.47+j*.194),(0,x*3,0)):
            heart(k,(0,0,0),.253,.031)
            heart(G,(0,-.017,0),.177,.007)
            heart(k,(0,-.021,0),.159,.005)
@design('love-pillow','波浪边心形靠垫','Piped velvet heart cushion',love,'沙发 床 卧室')
def cushion():
    rows=[]
    for j in range(1,22):
        u=pi*j/22
        rows.append([(.245*sin(a)**3*sin(u),-.105*cos(u),.015*(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a)+2)*sin(u)) for a in angles(72)])
    rings(D,rows)
    pipe(P,rows[10],.006,8,True)
@design('lucky-pick','三叶草迎宾地插','Shamrock yard stake',lucky,'前院 草地 门廊 插牌 幸运草')
def pick():
    yard_post(.79)
    clover((0,-.026,.75),.62,X)
    clover((0,-.05,.75),.49,G)
    clover((0,-.075,.75),.43,F)
@design('lucky-harp','金弦凯尔特竖琴','Gold string harp',lucky,'爱尔兰 摆件 壁炉 音乐')
def harp():
    base()
    pipe(X,[(-.139,0,.043),(-.126,0,.212),(-.098,0,.298),(-.035,0,.254),(.032,0,.236),(.1,0,.264),(.133,0,.312),(.035,0,.059),(-.139,0,.043)],.019)
    for i in range(9):
        x=-.093+i*.022
        rod(G,(x,0,.055),(x,0,.234+6.8*(x-.018)**2),.0019)
    clover((-.08,-.026,.063),.066,G)
@design('lucky-arc','绿色渐层彩虹桌饰','Layered green rainbow',lucky,'桌面 彩虹 摆件')
def rainbow():
    for i,k in enumerate([F,X,MI,G,C]):
        r=.185-i*.029
        pipe(k,[(r*cos(a),0,r*sin(a)) for a in [j*pi/48 for j in range(49)]],.0148,16)
    for s in [-1,1]:
        cyl(L,(.131*s,0,.009),.073,.018)
        clover((.132*s,-.041,.054),.122,X if s==1 else G,4)
@design('lucky-chain','三叶草流苏旗','Shamrock tassel banner',lucky,'壁炉 玄关 藤条 栅栏',wall,angle=.19)
def patrick_chain():
    for i,p in enumerate(string(11,1.98,.23)):
        if i%2:tassel(p,G,.192)
        else:clover(V(p)+V((0,0,-.073)),.167,[X,F,MI][(i//2)%3])
@design('lucky-shoe','金色幸运马蹄','Lucky horseshoe',lucky,'门饰 墙饰 玄关',wall)
def shoe():
    for r in [.152,.181]:
        pipe(A,[(r*cos(a),0,r*sin(a)) for a in [2.53+4.36*j/56 for j in range(57)]],.021)
    for a in [2.6+i*.69 for i in range(7)]:cyl(K,(.165*cos(a),-.021,.165*sin(a)),.009,.009,front)
    clover((0,-.038,-.119),.183,M,4)
@design('lucky-pot','白瓷酢浆草盆栽','Oxalis in ceramic',lucky,'三叶草 桌面 植物 盆栽')
def oxalis():
    pot(.108,.13,W)
    for i in range(56):
        a=i*2.4;l=rand(.015,.17)
        p=(l*cos(a),l*sin(a),.34-l*.67+rand(-.034,.036))
        rod(OL,(0,0,.111),p,.0015,n=6)
        with group(p,(l*3,0,a+pi*.5)):
            k=choice([M,X,F])
            for angle in angles(3):
                with group(r=(0,0,angle)):
                    for s in [-1,1]:
                        blade(k,(0,0,0),(.039,s*.008,.004),.011,.004,.17,0,(.02,.54,.89,1,.8,.04))
@design('lucky-bow','绿金礼帽挂饰','Emerald hat pendant',lucky,'悬挂 树饰 绿帽子',hang)
def lucky_hat():
    cyl(M,(0,0,.005),.099,.01)
    cyl(X,(0,0,.067),.061,.12,top=.074)
    cyl(N,(0,0,.031),.065,.032)
    box(A,(0,-.066,.031),(.043,.008,.032),.003)
    box(K,(0,-.071,.031),(.031,.003,.021),.001)
    clover((.049,-.056,.061),.053,G)
    loop((0,0,.138))
@design('july-pinwheel','星条风车地插','Patriotic pinwheel',july,'风车 户外 草坪 路边')
def pinwheel():
    yard_post(.86)
    for i,a in enumerate(angles(8)):
        with group((0,-.036,.856),(0,a,0)):
            rows=[]
            for j in range(12):
                t=j/11
                rows.append([(.083*t+.045*sin(t*pi),-.093*sin(t*pi),.275*t),(-.102*t,0,.253*t)])
            geo([R,W,BL,W][i%4],[p for row in rows for p in row],[(2*j,2*j+1,2*j+3,2*j+2) for j in range(11)],True)
    cyl(BL,(0,-.092,.856),.065,.079,front)
    star(W,(0,-.136,.856),.092,.012)
@design('july-mobile','星条风向袋','Patriotic windsock',july,'门廊 树饰 飘带 悬挂',hang)
def windsock():
    cyl(BL,(0,0,.528),.126,.236)
    for a in angles(10):
        with group((.124*sin(a),-.124*cos(a),.54),(0,0,a)):star(W,(0,0,0),.069,.007)
    for i,a in enumerate(angles(14)):
        with group(r=(0,0,a)):
            pipe([R,W][i%2],[(.024*sin(t*6),-.125-.02*sin(8*t+i),.416-.406*t) for t in [j/16 for j in range(17)]],.023,9)
    for a in angles(4):rod(L,(0,0,.88),(.127*cos(a),.127*sin(a),.644),.003)
    loop((0,0,.9),.022)
@design('july-chain','红白蓝星形挂链','Stars and beads garland',july,'壁炉 栅栏 门廊 围栏 挂饰',wall,angle=.16)
def stars():
    for i,p in enumerate(string(9,1.88,.215)):
        rod(G,p,V(p)+V((0,0,-.052)),.002)
        star([R,W,BL][i%3],V(p)+V((0,0,-.096)),.174,.027)
@design('july-center','同心星桌摆','Nested Americana stars',july,'桌面 摆件 餐桌')
def nested():
    box(O,(0,0,.018),(.376,.109,.036),.008)
    for i,k in enumerate([R,W,BL]):
        r=.212-.057*i
        pipe(k,[(sin(a)*r*(.46 if j%2 else 1),0,.207+cos(a)*r*(.46 if j%2 else 1)) for j,a in enumerate(angles(10))],.011,10,True)
    star(A,(0,0,.207),.045,.011)
    rod(G,(0,0,.034),(0,0,.218),.0035)
@design('july-drum','星条鼓形边几','Stars and stripes drum table',july,'户外 露台 桌几',surface=True)
def drum():
    cyl(W,(0,0,.236),.21,.43)
    cyl(BL,(0,0,.379),.215,.141)
    for i,a in enumerate(angles(16)):
        with group(r=(0,0,a)):
            star(W,(0,-.215,.381),.06,.006)
            box(R,(0,-.21,.17),(.04,.008,.271),.003)
    for z in [.025,.308,.45]:ring(A,(0,0,z),.214,.008)
    cyl(O,(0,0,.469),.238,.031)
@design('july-bow','门柱星条绶带','Star spangled post bow',july,'门廊 栅栏 门柱',wall)
def patriotic():
    bow((0,0,0),.529,R)
    bow((0,-.064,0),.388,C)
    bow((0,-.13,0),.249,BL)
    star(W,(0,-.18,0),.057,.012)
@design('july-hoop','放射星芒门环','Starburst door wreath',july,'花环 玄关 门饰',wall)
def hoop():
    ring(A,(0,0,0),.291,.006,front)
    for i,a in enumerate(angles(18)):
        with group(r=(0,a,0)):
            rod(A,(0,0,.23),(0,0,.367),.003)
            star([R,W,BL][i%3],(0,-.009,.345 if i%2 else .246),.142,.022)
    loop((0,0,.377),.02)
save_source('春夏节庆.blend')
