# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: CC0-1.0
"""Outlines of a static TTF as SVG path data (glyf quadratics), with GPOS ignored: pairs are spaced by hand."""
import struct
class Font:
    def __init__(s,p):
        d=s.d=open(p,'rb').read(); n=struct.unpack('>H',d[4:6])[0]; s.t={}
        for i in range(n):
            tag,_,o,l=struct.unpack('>4sIII',d[12+16*i:28+16*i]); s.t[tag.decode()]=o
        h=s.t['head']; s.upm=struct.unpack('>H',d[h+18:h+20])[0]; long=struct.unpack('>h',d[h+50:h+52])[0]
        ng=struct.unpack('>H',d[s.t['maxp']+4:s.t['maxp']+6])[0]; l=s.t['loca']
        s.loca=struct.unpack(f'>{ng+1}I',d[l:l+4*(ng+1)]) if long else [2*x for x in struct.unpack(f'>{ng+1}H',d[l:l+2*(ng+1)])]
        s.nh=struct.unpack('>H',d[s.t['hhea']+34:s.t['hhea']+36])[0]
        c=s.t['cmap']; s.cm={}
        for i in range(struct.unpack('>H',d[c+2:c+4])[0]):
            o=c+struct.unpack('>I',d[c+8+8*i:c+12+8*i])[0]
            if struct.unpack('>H',d[o:o+2])[0]==4:
                sc=struct.unpack('>H',d[o+6:o+8])[0]//2; r=lambda k,f='H':struct.unpack(f'>{sc}{f}',d[k:k+2*sc])
                end=r(o+14); st=r(o+16+2*sc); de=r(o+16+4*sc,'h'); ro=r(o+16+6*sc)
                for j in range(sc):
                    for ch in range(st[j],min(end[j],0xfffe)+1):
                        if ro[j]==0:g=(ch+de[j])&0xffff
                        else:
                            q=o+16+6*sc+2*j+ro[j]+2*(ch-st[j]); g=struct.unpack('>H',d[q:q+2])[0]
                            if g:g=(g+de[j])&0xffff
                        s.cm[ch]=g
    def adv(s,ch):
        g=min(s.cm[ord(ch)],s.nh-1); o=s.t['hmtx']+4*g; return struct.unpack('>H',s.d[o:o+2])[0]
    def contours(s,g):
        d=s.d; o=s.t['glyf']+s.loca[g]
        if s.loca[g]==s.loca[g+1]: return []
        nc=struct.unpack('>h',d[o:o+2])[0]; p=o+10
        if nc<0:
            out=[]
            while 1:
                f,gi=struct.unpack('>HH',d[p:p+4]); p+=4
                if f&1: x,y=struct.unpack('>hh',d[p:p+4]); p+=4
                else: x,y=struct.unpack('>bb',d[p:p+2]); p+=2
                a=b_=c_=0; a=e=1.0
                g214=lambda q:struct.unpack('>h',d[q:q+2])[0]/16384
                if f&8: a=e=g214(p); p+=2
                elif f&0x40: a=g214(p);e=g214(p+2);p+=4
                elif f&0x80: a,b_,c_,e=(g214(p+2*k) for k in range(4));p+=8
                out+=[[(a*X+c_*Y+x,b_*X+e*Y+y,on) for X,Y,on in c] for c in s.contours(gi)]
                if not f&0x20: return out
        ends=struct.unpack(f'>{nc}H',d[p:p+2*nc]); p+=2*nc; il=struct.unpack('>H',d[p:p+2])[0]; p+=2+il
        n=ends[-1]+1; fl=[]
        while len(fl)<n:
            f=d[p];p+=1; fl.append(f)
            if f&8: fl+=[f]*d[p]; p+=1
        def co(sh,sm):
            nonlocal p; v=0;r=[]
            for f in fl:
                if f&sh: v+=d[p] if f&sm else -d[p]; p+=1
                elif not f&sm: v+=struct.unpack('>h',d[p:p+2])[0]; p+=2
                r.append(v)
            return r
        xs=co(2,16); ys=co(4,32); out=[];a=0
        for e in ends: out.append([(xs[i],ys[i],fl[i]&1) for i in range(a,e+1)]); a=e+1
        return out
    def path(s,ch,x0,y0,k):
        r=lambda x,y:f'{x0+x*k:.2f} {y0-y*k:.2f}'; o=''
        for c in s.contours(s.cm[ord(ch)]):
            pts=[]
            for i,a in enumerate(c):
                b=c[(i+1)%len(c)]; pts.append(a)
                if not a[2] and not b[2]: pts.append(((a[0]+b[0])/2,(a[1]+b[1])/2,1))
            i=next(i for i,q in enumerate(pts) if q[2]); pts=pts[i:]+pts[:i]+[pts[i]]
            o+='M'+r(*pts[0][:2]); j=1
            while j<len(pts):
                if pts[j][2]: o+='L'+r(*pts[j][:2]); j+=1
                else: o+='Q'+r(*pts[j][:2])+' '+r(*pts[j+1][:2]); j+=2
            o+='Z'
        return o
