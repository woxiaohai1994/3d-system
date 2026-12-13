from botany import *
def heart(k,p,w,d):
    poly(k,p,[(w*.5*sin(a)**3,w*(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a)+2)/32) for a in angles(48)],d,min(d*.23,w*.014))
def star(k,p,w,d,n=5):
    poly(k,p,[(w*(.5 if i%2==0 else .227)*sin(a),w*(.5 if i%2==0 else .227)*cos(a)) for i,a in enumerate(angles(n*2))],d,d*.1)
def loop(p,r=.012,k=A):ring(k,p,r,r*.16,front,24)
def tassel(p,k,w):
    with group(p,s=w):
        cyl(A,(0,0,-.09),.089,.13)
        ball(k,(0,0,-.22),.118)
        ring(G,(0,0,-.307),.075,.02)
        spin(k,(0,0,0),[(.175,-1),(.158,-.802),(.084,-.32)],48,flute=16,rib=.095)
def hanger(z):
    spin(A,(0,0,z),[(.014,0),(.014,.007),(.01,.011),(.006,.013)],32,flute=16,rib=.06)
    loop((0,0,z+.021),.01)
def ornament(k,shape):
    if shape==1:
        spin(k,(0,0,0),[(.003,0),(.013,.016),(.025,.033),(.036,.054),(.038,.077),(.031,.092),(.012,.104),(.011,.12),(.019,.134),(.019,.141),(.008,.156)],60,flute=10,rib=.1)
        ring(G,(0,0,.118),.012,.002);ring(A,(0,0,.108),.012,.003)
        hanger(.154)
    elif shape==2:
        for i in range(6):
            with group(r=(0,i*pi/3,0)):
                rod(Q,(0,0,0),(0,0,.078),.0035,n=8)
                for s in (-1,1):
                    for h in (.026,.048):rod(G,(0,0,h),(.018*s,0,h+.018),.003)
                ball(WH,(0,0,.078),.007)
        ball(G,(0,0,0),.012)
        loop((0,0,.09),.009)
    else:
        spin(k,(0,0,0),[(.001,0),(.014,.082),(.016,.104),(.014,.122),(.009,.126)],8)
        for z in [.082,.098,.118]:ring(A,(0,0,z),.015,.0014,n=8)
        hanger(.126)
