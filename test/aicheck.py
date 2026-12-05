# Lector independiente de fast_lane.ai (según FastLaneParser.FromFileV7 de AssettoServer) + gráfico.
import struct, sys, zipfile, numpy as np
src=sys.argv[1]; z=zipfile.ZipFile(src)
name=[n for n in z.namelist() if n.endswith('ai/fast_lane.ai')][0]; d=z.read(name); p=0
def rd(f):
    global p; v=struct.unpack_from('<'+f,d,p); p+=struct.calcsize('<'+f); return v
ver,n,lap,samp=rd('4i'); assert ver==7
pts=np.array([rd('3f')+rd('f')+(rd('i')[0],) for _ in range(n)])
extra,=rd('i'); assert extra==n
ex=np.array([rd('18f') for _ in range(n)]); assert p==len(d), (p,len(d))
assert (pts[:,4]==np.arange(n)).all()
speed=ex[:,0]*3.6
print(f'OK fast_lane.ai v7: {n} puntos, {pts[-1,3]:.0f} m; velocidad {speed.min():.0f}-{speed.max():.0f} km/h; radio mín {ex[:,4].min():.0f} m;',
      f'lados L {ex[:,5].min():.1f}-{ex[:,5].max():.1f} R {ex[:,6].min():.1f}-{ex[:,6].max():.1f}; frenando {np.mean(ex[:,2]>0)*100:.0f}% de la vuelta')
if len(sys.argv)>2:
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    from matplotlib.collections import PolyCollection
    M=np.load('/tmp/meshes.npy',allow_pickle=True)
    fig,ax=plt.subplots(1,2,figsize=(16,8),gridspec_kw={'width_ratios':[1.3,1]})
    for nm,v,f,mat in M:
        if nm.startswith('1ROAD') or nm.startswith('1KERB'):
            ax[0].add_collection(PolyCollection(v[:,[0,2]][f],facecolor='#bbb' if nm.startswith('1ROAD') else '#e66',edgecolor='none'))
    sc=ax[0].scatter(pts[:,0],pts[:,2],c=speed,cmap='turbo',s=4); fig.colorbar(sc,ax=ax[0],label='km/h')
    ax[0].plot(pts[0,0],pts[0,2],'k*',ms=14); ax[0].set_aspect('equal'); ax[0].invert_yaxis(); ax[0].set_title('línea de IA (color = velocidad), ★ = largada')
    ax[1].plot(pts[:,3],speed); ax[1].set_xlabel('m'); ax[1].set_ylabel('km/h'); ax[1].set_title('velocidad a lo largo de la vuelta'); ax[1].grid(alpha=.3)
    plt.tight_layout(); plt.savefig(sys.argv[2],dpi=60)
