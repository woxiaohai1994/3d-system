import sys
sys.path.insert(0,'scripts/season')
from botany import *
edge='户外 庭院 前院 后院 路边 路缘 花境 花坛 植物 花园'
def tuft(count,r,h,k,mode):
    for i in range(count):
        a=i*2.4;rr=rand(.01,r)
        with group((rr*.34*cos(a),rr*.34*sin(a),0),(0,0,a)):
            blade(choice(k),(0,0,0),(rr*.84,0,h*(1-.83*(rr/r)**1.7)*rand(.72,1.1)),rand(.004,.0095),rr*.37,.4,rand(-.92,.92),(.64,1,.91,.79,.57,.27,.01))
    for i in range(44):
        a=i*2.4;rr=rand(.02,r)
        with group((rr*.21*cos(a),rr*.21*sin(a),0),(0,rand(.03,.33),a)):
            l=rand(.68,1.13)*h
            rod(OL,(0,0,0),(0,0,l),.0025,.001,5)
            if mode==1:
                for j in range(22):
                    t=j/22
                    ball(choice([L,C,Y]),(.05*t*t,0,l+.226*t),(.025*sin(pi*t)+.004,.017*sin(pi*t)+.003,.028),(0,.3,0),6)
            if mode==2:
                for j in range(12):
                    q=(rand(-.073,.073),rand(-.04,.04),l+rand(.01,.147))
                    rod(L,(0,0,l-.023),q,.00085,n=4)
                    ball(choice([H,LA,D]),q,(.005,.004,.024),n=6)
            if mode==3:
                for j in range(11):
                    q=(rand(-.05,.05),rand(-.04,.04),l+rand(.035,.18))
                    rod(O,(0,0,l-.05),q,.0012,n=4)
                    ball(L,q,(.004,.005,.019),n=6)
for key,name,en,num,r,h,k,m in [
 ('fountain','奶油穗狼尾草','Fountain grass',314,.54,.75,[VV,M,OL],1),
 ('pink','粉黛乱子草','Pink muhly grass',410,.47,.65,[VV,OL],2),
 ('switch','高秆柳枝稷','Upright switchgrass',340,.32,1.18,[M,OL,L],3),
 ('fescue','蓝羊茅草丘','Blue fescue',348,.175,.21,[SK,VV,M],0)]:
    @design('border-'+key,name,en,'grass',edge+' 观赏草 草丛')
    def grass():tuft(num,r,h,k,m)
def hosta(r,n,k):
    for i in range(n):
        a=2.4*i;scale=rand(.74,1.14)
        with group(r=(0,0,a),s=scale):
            length=r*(.5+.5*i/n)
            v=(length,0,r*(.91-.72*i/n))
            blade(k,(0,0,0),v,.24*r,.168*r,.39,0,(.03,.19,.8,1,.93,.71,.32,.01))
            pipe(VV,[(v[0]*t,0,v[2]*t+.675*r*t*(1-t)) for t in [j/10 for j in range(11)]],.002)
@design('border-hosta','阔叶玉簪','Shade hosta','greenery',edge+' 叶片 耐阴')
def plant():hosta(.45,45,M)
@design('border-agave','蓝灰龙舌兰','Blue agave','greenery',edge+' 多肉 旱生')
def agave():
    for i in range(63):
        with group(r=(0,0,i*2.4)):
            blade(choice([M,VV,SK]),(0,0,.014),(.09+.43*i/63,0,.71-.64*i/63),.064,.082,-.51,0,(.51,.8,1,.79,.58,.36,.01))
def bloom_patch(num,h,extent,k,kind):
    for j in range(num):
        a=2.4*j;r=extent*sqrt(j/num)
        p=V((r*cos(a),r*sin(a),h*rand(.76,1.13)-r*.36))
        bottom=V((p.x*.44,p.y*.44,0))
        rod(M,bottom,p,.0038,.002,7)
        for i in range(8):
            theta=i*2.4+a
            blade(choice([M,OL,F]),bottom.lerp(p,.092+i*.092),(.096*cos(theta),.096*sin(theta),rand(-.027,.061)),.025,.032)
        if kind=='spike':
            for i in range(14):
                t=i/14
                ball(k,(p.x+.012*cos(i*2.4),p.y+.012*sin(i*2.4),p.z+t*.137),(.012,.012,.019),n=7)
        else:flower(p,k,rand(.042,.065),kind,(.41,.3,a))
for key,name,en,n,h,r,k,kind in [
 ('echinacea','粉紫松果菊','Purple coneflower',24,.64,.31,P,'cone'),
 ('mums','门廊金秋菊','Golden garden mums',46,.375,.265,Y,'mum'),
 ('lupine','紫色羽扇豆','Purple lupine',31,.47,.264,LA,'spike'),
 ('cosmos','白色波斯菊','White cosmos',26,.61,.385,C,'daisy')]:
    @design('border-'+key,name,en,'blossoms',edge+' 鲜花 花丛')
    def perennial():bloom_patch(n,h,r,k,kind)
def shrub(width,h,k,count,style):
    # Place foliage on an elliptic shell and keep woody stems inside.
    for j in range(count):
        a=j*2.4;t=rand(-.74,1)
        r=width*.5*sqrt(1-t*t)*rand(.85,1.06)
        if style=='hedge':r=width*.5/max(abs(cos(a)),abs(sin(a)))*rand(.84,.96);t=rand(-.92,.95)
        end=V((r*cos(a),r*sin(a),h*(.51+.475*t)))
        start=V((end.x*.39,end.y*.39,h*.245))
        rod(B,start,end,.004,.0015,5)
        if j%7==0:rod(K,(start.x*.12,start.y*.12,0),start,.013,.006,6)
        for q in range(11):
            b=q*2.4
            p=end.lerp(start,q*.032)
            blade(choice(k),p,(.065*cos(b),.065*sin(b),rand(-.036,.069)),.024,.011,.29,rand(-.8,.8))
        if style=='berry' and j%4==0:
            for q in range(4):ball(R,end+V((rand(-.028,.028),rand(-.028,.028),.015)),.012,n=7)
        if style=='azalea' and j%3==0:
            flower(end+V((.029*cos(a),.029*sin(a),.04)),choice([P,H,D]),.054,'daisy',(0,1.1,a))
    if style=='hedge':
        for x in range(-9,10):
            for y in range(-9,10):
                blade(M,(x*.031,y*.031,h*.89),(.067*cos(x*y),.067*sin(x*y),.06),.037,.019)
@design('border-boxwood','修剪黄杨球','Boxwood sphere','bushes',edge+' 灌木 基础绿化')
def boxwood():shrub(.87,.798,[F,M,OL],490,'round')
@design('border-holly','红果冬青灌丛','Winterberry holly','bushes',edge+' 灌木 冬青 圣诞节')
def berry():shrub(1.19,1.47,[F,M],495,'berry')
@design('border-azalea','珊瑚花杜鹃','Coral azalea mound','bushes',edge+' 灌木 杜鹃花')
def azalea():shrub(1.24,.64,[OL,M,F],410,'azalea')
@design('border-hedge','方剪女贞篱','Clipped privet hedge','bushes',edge+' 灌木 栅栏 绿篱')
def hedge():
    with group(s=(1.9,1,1)):shrub(.61,.73,[M,OL,VV],510,'hedge')
@design('border-olive','细叶橄榄盆树','Patio olive','plants',edge+' 盆栽 门廊 室内 露台')
def olive():
    pot(.242,.436,S)
    pipe(T,[(0,0,.33),(.034,0,.76),(-.016,.008,1.02),(.023,0,1.55)],.026)
    for i in range(47):
        a=i*2.4
        z=rand(.853,1.55)
        v=V((rand(.17,.47)*cos(a),rand(.17,.47)*sin(a),rand(.123,.45)))
        p=V((0,0,z));rod(B,p,p+v,.01,.003,6)
        for j in range(18):
            b=a+j*2.4
            q=p+v*(.45+.55*j/18)
            blade(choice([VV,OL,M]),q,(.106*cos(b),.106*sin(b),rand(-.06,.072)),.019,.011)
            if j==9:ball(K,q,(.012,.012,.021),n=8)
@design('border-vine','常春藤垂帘','Trailing ivy curtain','greenery',edge+' 栅栏 藤蔓 常青藤 门廊 爬藤',wall,angle=.24)
def vines():
    for i in range(13):
        l=rand(.42,1.42);x=i*.097
        path=[(x+.04*sin(t*7+i),-.035*sin(t*11),-l*t) for t in [j/27 for j in range(28)]]
        pipe(M,path,.0035,6)
        for j,q in enumerate(path):ivy(q,(.066*(-1)**j,-.055,-.068),choice([F,M,OL]),.051)
@design('border-garland','橄榄枝垂藤','Olive swag','greenery',edge+' 栅栏 围栏 藤条 露台 壁炉',wall,angle=.22)
def olive_swag():
    for d in [0,.036,.061]:
        strand([(2.25*(i/128-.5),d,-.24*sin(pi*i/128)-d) for i in range(129)],VV,'olive',.122)
@design('border-planter','栏杆长槽花箱','Railing trough planter','gardening',edge+' 花箱 门廊 栅栏 围栏 窗下',wall)
def trough():
    box(I,(0,0,.116),(1.09,.263,.232),.026)
    for i in range(19):box(T,(-.523+i*.058,-.13,.109),(.051,.024,.201),.005)
    for x in [-.415,.415]:box(N,(x,.133,.141),(.056,.039,.28))
    with group((0,0,.22),s=(1.36,.44,.56)):bloom_patch(51,.413,.392,C,'daisy')
@design('border-hooks','吊篮常绿蕨','Hanging fern basket','plants',edge+' 门廊 吊篮 蕨类',hang)
def fern():
    pot(.193,.194,W)
    for a in angles(3):rod(B,(.188*cos(a),.188*sin(a),.164),(0,0,.831),.003)
    ring(A,(0,0,.855),.029,.005,front)
    for i in range(41):
        with group((0,0,.175),(0,0,i*2.4)):
            z=rand(-.18,.301)
            for j in range(21):
                x=j*.021
                p=(x,0,z*j/20+.204*sin(j*pi/20))
                blade(choice([F,M,OL]),p,(.042,.089*(-1)**j,.044),.025,.019)
                if j:rod(OL,last,p,.003,n=5)
                last=p
save_source('花境与绿植.blend')
