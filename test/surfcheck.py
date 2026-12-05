import numpy as np, sys
M=np.load('/tmp/meshes.npy',allow_pickle=True)
res=0.5
allp=np.concatenate([m[1][:,:3] for m in M if not m[0].startswith('1WALL') and not m[0].startswith('OBJ_')])
x0,z0=allp[:,0].min(),allp[:,2].min(); x1,z1=allp[:,0].max(),allp[:,2].max()
W=int((x1-x0)/res)+2; H=int((z1-z0)/res)+2
top=np.full((H,W),-1e9); roadh=np.full((H,W),-1e9); grassh=np.full((H,W),-1e9); kind=np.zeros((H,W),np.int8); cnt=np.zeros((H,W),np.int16)
K={'1ROAD':1,'1KERB':2,'1GRASS':3,'1GRAVEL':3,'1DIRT':3,'1PITLANE':4,'1APRON':4}
for nm,v,f,mat in M:
    if nm.startswith('1WALL') or nm=='START_LINE' or nm.startswith('OBJ_'): continue
    k=[val for key,val in K.items() if nm.startswith(key)][0]
    P=v[:,[0,1,2]]
    for a,b,c in f:
        A,B,C=P[a],P[b],P[c]
        xs=np.array([A[0],B[0],C[0]]); zs=np.array([A[2],B[2],C[2]])
        i0=int(np.ceil((xs.min()-x0)/res)); i1=int(np.floor((xs.max()-x0)/res))
        j0=int(np.ceil((zs.min()-z0)/res)); j1=int(np.floor((zs.max()-z0)/res))
        if i1<i0 or j1<j0: continue
        gi,gj=np.meshgrid(np.arange(i0,i1+1),np.arange(j0,j1+1))
        px=x0+gi*res; pz=z0+gj*res
        d=(B[2]-C[2])*(A[0]-C[0])+(C[0]-B[0])*(A[2]-C[2])
        if abs(d)<1e-9: continue
        l1=((B[2]-C[2])*(px-C[0])+(C[0]-B[0])*(pz-C[2]))/d
        l2=((C[2]-A[2])*(px-C[0])+(A[0]-C[0])*(pz-C[2]))/d
        l3=1-l1-l2
        ins=(l1>=-1e-6)&(l2>=-1e-6)&(l3>=-1e-6)
        if not ins.any(): continue
        h=l1*A[1]+l2*B[1]+l3*C[1]
        gi,gj,h=gi[ins],gj[ins],h[ins]
        cnt[gj,gi]+=1
        tgt=roadh if k in (1,2) else grassh
        np.maximum.at(tgt,(gj,gi),h)
        upd=h>top[gj,gi]
        top[gj[upd],gi[upd]]=h[upd]; kind[gj[upd],gi[upd]]=k
cover=top>-1e8
# interior del rectángulo (excluir 2 m del borde)
m=int(2/res)
inner=np.zeros_like(cover); inner[m:-m,m:-m]=True
holes=inner&~cover
print('celdas',inner.sum(),'agujeros',holes.sum())
# terreno por encima del asfalto: celdas con >1 superficie y top=grass donde hay road

d2a=np.abs(top[:,2:]-2*top[:,1:-1]+top[:,:-2]); d2b=np.abs(top[2:,:]-2*top[1:-1,:]+top[:-2,:])
okA=cover[:,2:]&cover[:,1:-1]&cover[:,:-2]; okB=cover[2:,:]&cover[1:-1,:]&cover[:-2,:]
sa=(d2a>0.06)&okA; sb=(d2b>0.06)&okB
print('discontinuidades (2a diferencia >6cm):',sa.sum()+sb.sum())
both=(roadh>-1e8)&(grassh>-1e8)
above=both&(grassh>roadh+0.01)
print('celdas con pasto por encima del asfalto/piano:',above.sum(),'de',both.sum(),'compartidas')
print('celdas asfalto',(kind==1).sum(),'piano',(kind==2).sum())
for j,i in list(zip(*np.nonzero(sa)))[:6]: print('  disc x=%.1f z=%.1f val=%.2f kind=%d'%(x0+(i+1)*res,z0+j*res,d2a[j,i],kind[j,i+1]))
for j,i in list(zip(*np.nonzero(above)))[:6]: print('  above x=%.1f z=%.1f g=%.2f r=%.2f'%(x0+i*res,z0+j*res,grassh[j,i],roadh[j,i]))
# transición pista<->pasto: diferencia de altura entre celdas vecinas de distinto tipo
tr=[]
for ax in (0,1):
    a=kind; t=top
    if ax==1: k1,k2,h1,h2=a[:,1:],a[:,:-1],t[:,1:],t[:,:-1]
    else: k1,k2,h1,h2=a[1:,:],a[:-1,:],t[1:,:],t[:-1,:]
    msk=((k1==3)&((k2==1)|(k2==2)))|((k2==3)&((k1==1)|(k1==2)))
    tr.append(np.abs(h1-h2)[msk])
tr=np.concatenate(tr)
print('transiciones pista/pasto: n=%d  p50=%.3f p99=%.3f max=%.3f m (incluye pendiente en 0.5 m)'%(len(tr),np.median(tr),np.percentile(tr,99),tr.max()))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.colors import LightSource
ls=LightSource(315,45); t2=np.where(cover,top,np.nan)
rgb=np.zeros((H,W,3)); rgb[...]=[0.3,0.55,0.25]; rgb[kind==1]=[0.3,0.3,0.32]; rgb[kind==2]=[0.85,0.2,0.2]; rgb[kind==4]=[0.45,0.45,0.5]
sh=ls.hillshade(np.nan_to_num(t2,nan=0),vert_exag=3,dx=res,dy=res)
img=rgb*(0.5+0.6*sh[...,None]); img=np.clip(img,0,1)
fig,ax=plt.subplots(1,2,figsize=(16,8))
ax[0].imshow(img,origin='upper'); ax[0].set_title('vista superior (Z sur abajo)')
sub=img[int((200-z0)/res):int((340-z0)/res), int((-20-x0)/res):int((160-x0)/res)]
ax[1].imshow(sub,origin='upper'); ax[1].set_title('zoom horquilla')
plt.tight_layout(); plt.savefig('/tmp/top.png',dpi=70); np.save('/tmp/grid.npy',np.array([x0,z0,res]))
