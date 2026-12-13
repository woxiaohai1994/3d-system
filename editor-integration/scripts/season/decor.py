import sys
sys.path.insert(0,'scripts/season')
from motifs import *
treeTags='树饰 圣诞树 挂件 圣诞节'
@design('noel-finial','螺纹尖塔吊坠','Fluted drop finial','christmas',treeTags,hang)
def finial():ornament(D,1)
@design('noel-ice','棱镜冰锥挂件','Prism icicle','christmas',treeTags,hang)
def ice():ornament(WH,0)
@design('noel-straw','麦秆编织星','Wheat straw star','christmas',treeTags,hang)
def straw():
    for a in angles(8):
        with group(r=(0,a,0)):
            pipe(O,[(0,0,0),(.017,0,.044),(0,0,.094),(-.017,0,.044),(0,0,0)],.003)
            for x in (-.004,0,.004):rod(L,(x,-.003,.02),(x,-.003,.083),.0015)
            rod(R,(-.009,-.005,.061),(.009,-.005,.061),.002)
    ring(D,(0,0,0),.021,.005,front)
    ball(A,(0,0,0),.012)
    loop((0,0,.102))
@design('noel-spruce','松果缎带挂件','Ribbon pinecone','christmas',treeTags,hang)
def cone_hang():
    with group((0,0,.12),(pi,0,0)):cone((0,0,0),.132)
    bow((0,-.017,.124),.098,R);loop((0,0,.138))
@design('noel-cookie','糖霜姜饼人','Iced gingerbread man','christmas',treeTags,hang)
def cookie():
    ball(T,(0,0,.128),(.034,.012,.034),n=28)
    poly(T,(0,0,0),[(-.02,.104),(-.065,.11),(-.079,.096),(-.075,.082),(-.031,.068),(-.049,.022),(-.044,.005),(-.024,.005),(0,.045),(.024,.005),(.044,.005),(.049,.022),(.031,.068),(.075,.082),(.079,.096),(.065,.11),(.02,.104)],.02,.004)
    for s in (-1,1):
        ball(K,(s*.012,-.011,.135),.0032)
        rod(C,(s*.024,-.011,.012),(s*.044,-.011,.022),.0023)
        rod(W,(s*.053,-.011,.081),(s*.062,-.011,.103),.0026)
    pipe(W,[(.012*cos(a),-.012,.124-.008*sin(a)) for a in [i*pi/9 for i in range(10)]],.0018)
    bow((0,-.013,.103),.034,M)
    for z in (.06,.078):ball(R,(0,-.011,z),.005)
    loop((0,0,.17))
@design('noel-ribbon','丝绒双尾蝴蝶结','Velvet bow','christmas','树饰 栅栏 门廊 壁炉 圣诞树',wall)
def ribbon():bow((0,0,0),.39,DR)
@design('noel-hook','金鹿角挂袜座','Brass antler stocking holder','christmas','壁炉 袜钩 摆件')
def hook():
    box(I,(0,0,.014),(.16,.128,.028),.009)
    box(A,(0,0,.029),(.155,.121,.006),.003)
    pipe(A,[(0,-.03,.02),(0,-.077,.02),(0,-.077,-.035),(0,-.087,-.045),(0,-.098,-.03)],.007)
    for s in (-1,1):
        pts=[(s*x,0,z) for x,z in [(0,.034),(.014,.091),(.054,.118),(.078,.151),(.085,.18)]]
        pipe(A,pts,.007)
        for j in range(1,4):rod(A,pts[j],V(pts[j])+V((-.009*s,-.006,.046)),.006,.001)
@design('noel-collar','百褶金属树裙','Pleated brass tree collar','christmas','圣诞树 底座 树下')
def collar():
    with group():
        rows=[[(r*(1+.022*cos(a*44))*cos(a),r*(1+.022*cos(a*44))*sin(a),z) for a in angles(176)] for r,z in [(.377,0),(.38,.018),(.286,.231),(.28,.24)]]
        rings(A,rows,cap=False)
        for r,z in [(.38,.012),(.285,.231)]:ring(G,(0,0,z),r,.011,n=72)
@design('noel-swag','双垂松果门楣藤','Twin pinecone swag','christmas','藤条 栅栏 围栏 壁炉 圣诞节 门廊',wall,angle=.23)
def swag():
    strand([(1.97*(i/124-.5),0,-.24*abs(sin(i*pi/62))) for i in range(125)])
    for x in [-.97,0,.97]:bow((x,-.077,0),.245,DR)
@design('noel-wreath','半月黄铜尤加利环','Half moon eucalyptus hoop','christmas','门环 花环 玄关 门廊 壁炉',wall)
def wreath():
    ring(A,(0,0,0),.28,.008,front)
    strand([(.28*cos(a),0,.28*sin(a)) for a in [pi*.79+i*.062 for i in range(67)]],VV,'eucalyptus',.102)
    for x in (-.11,0,.11):flower((x,-.07,-.264),C,.067,'rose',front)
    loop((0,0,.292),.019)
@design('noel-cedar','窗下垂挂雪松枝','Cedar cascade','christmas','户外 栅栏 信箱 植物 门廊',wall)
def cascade():
    for j in range(15):
        with group(r=(0,rand(-.52,.52),rand(-.4,.4))):
            pine_branch((0,0,0),0,.02,0,F,M)
            for i in range(10):
                pine_tip((0,-j*.004,-i*.048),(.067*(-1)**i,-.036,-.155),.21,choice([M,F]),11)
    bow((0,-.12,0),.31,D)
    for s in [-1,1]:cone((s*.047,-.12,-.175),.145)
save_source('冬季挂饰.blend')
