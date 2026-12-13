import sys
sys.path.insert(0,'scripts/season')
from botany import *
for key,name,en,tags,params in [
 ('noble','客厅宽冠贵族冷杉','Wide noble fir','客厅 树裙 宽体',(2.24,1.53,20,15,'wide')),
 ('pencil','卧室铅笔形云杉','Pencil spruce','卧室 窄角 瘦高',(1.82,.745,22,12,'pencil')),
 ('alpine','层枝高山冷杉','Layered alpine fir','北欧 卧室 林地',(1.81,1.19,15,11,'alpine')),
 ('flatback','靠墙半面松','Flatback pine','卧室 门厅 靠墙',(1.88,1.27,19,18,'wall')),
 ('urn','门廊高脚盆松','Porch urn pine','前门 门口 门廊 盆栽',(1.24,.677,13,13,'pot')),
 ('basket','矮胖藤篮冷杉','Basket fir','窗台 儿童房 麻篮',(1.08,.915,12,12,'basket')),
 ('snow','覆霜垂枝白松','Flocked white pine','客厅 飘雪 白色',(2.11,1.31,18,14,'snow')),
 ('estate','前院巨型云杉','Estate spruce','户外 前院 挑空 门厅',(3.66,2.15,24,17,'estate'))]:
    @design('fir-'+key,name,en,'christmas','圣诞树 常青树 '+tags,angle=.22,tilt=.155)
    def tree():conifer(*params)

@design('fir-ivy','常春藤塔树','Ivy cone topiary','christmas','圣诞树 常青藤 门廊 盆栽 前门 花架')
def ivy_cone():
    pot(.186,.28,E)
    for a in angles(8):rod(T,(.172*cos(a),.172*sin(a),.26),(0,0,1.24),.006,.003)
    for j in range(10):
        path=[]
        for i in range(115):
            t=i/114;a=j*tau/10+t*tau*3.1
            q=V((cos(a)*.199*(1-t)**.88,sin(a)*.199*(1-t)**.88,.285+t*.951))
            path.append(q)
            ivy(q,(.05*cos(a+.74*(-1)**i),.05*sin(a+.74*(-1)**i),rand(-.055,.065)),choice([F,M,VV,OL]),.039)
        pipe(B,path,.003,5)
@design('fir-sisal','壁炉台剑麻小树','Sisal bottlebrush tree','christmas','桌面 圣诞树 壁炉 卧室',tilt=.22)
def sisal():
    spin(A,(0,0,0),[(.044,0),(.044,.006),(.038,.01),(.019,.014),(.012,.026),(.014,.04),(.026,.044),(.026,.05)])
    cyl(B,(0,0,.16),.002,.275)
    for i in range(2900):
        t=i/2900;a=2.4*i
        r=(.073*(1-t)**.93)*rand(.72,1.05)
        p=(0,0,.057+t*.246)
        rod(choice([M,VV,F]),p,(r*cos(a),r*sin(a),p[2]+rand(-.006,.006)),.0014,.0004,4)
@design('fir-vine','藤编镂空锥树','Woven grapevine cone','christmas','圣诞树 桌面 门廊 藤条')
def wicker():
    ring(T,(0,0,.01),.187,.009)
    for a in angles(12):rod(B,(.185*cos(a),.185*sin(a),0),(0,0,.77),.004)
    for j in range(16):
        path=[]
        for i in range(280):
            t=i/280;a=t*tau*(5+j%3)*(-1)**j+j*2.4
            r=.19*(1-t)**.94+.005*sin(6*a+j)
            path.append((r*cos(a),r*sin(a),.013+t*.744+.015*sin(4*a+j)))
        pipe(choice([T,O,B]),path,.0045,6)
    bow((0,-.032,.69),.145,L)
@design('fir-oak','北欧旋转木片树','Swivel oak tree','christmas','木质 圣诞树 书房 玄关')
def wood():
    cyl(B,(0,0,.022),.135,.044)
    cyl(A,(0,0,.377),.012,.69)
    for i in range(30):
        box(O if i%4 else T,(0,0,.086+i*.021),(.435*(1-i/30)**.92,.029,.018),.003,(0,0,.215*i))
        cyl(A,(0,0,.096+i*.021),.015,.004)
    ball(G,(0,0,.745),.034)
if not args:save_source('圣诞树.blend')
