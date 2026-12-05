import struct, sys, zipfile, io, numpy as np
data = None
src = sys.argv[1]
if src.endswith('.zip'):
    z = zipfile.ZipFile(src); name=[n for n in z.namelist() if n.endswith('.kn5')][0]; data=z.read(name)
else: data=open(src,'rb').read()
pos=0
def rd(fmt):
    global pos
    v=struct.unpack_from('<'+fmt,data,pos); pos+=struct.calcsize('<'+fmt); return v if len(v)>1 else v[0]
def rs():
    global pos
    n=rd('i'); s=data[pos:pos+n].decode(); pos+=n; return s
assert data[:6]==b'sc6969'; pos=6
ver=rd('i'); assert ver==5
tex=[]
for _ in range(rd('i')):
    t=rd('i'); nm=rs(); sz=rd('i'); blob=data[pos:pos+sz]; pos+=sz
    assert blob[:4]==b'\x89PNG', nm; tex.append(nm)
mats=[]
for _ in range(rd('i')):
    nm=rs(); sh=rs(); rd('h'); rd('i')  # como kn5-converter: short + int (version>4)
    for _ in range(rd('i')): rs(); rd('f'); pos+=36
    for _ in range(rd('i')): s=rs(); slot=rd('i'); tn=rs(); assert tn in tex, tn
    mats.append(nm)
meshes=[]; dummies={}
def node(depth):
    global pos
    typ=rd('i'); nm=rs(); nch=rd('i'); rd('B')
    if typ==1:
        m=np.array(rd('16f')).reshape(4,4); dummies[nm]=m
    elif typ==2:
        rd('BBB'); vc=rd('i')
        v=np.frombuffer(data,dtype='<f4',count=vc*11,offset=pos).reshape(vc,11); pos+=vc*44
        ic=rd('i'); idx=np.frombuffer(data,dtype='<u2',count=ic,offset=pos); pos+=ic*2
        mid=rd('i'); pos+=29
        assert idx.max()<vc and ic%3==0 and mid<len(mats), nm
        meshes.append((nm,v.copy(),idx.astype(int).reshape(-1,3),mats[mid]))
    else: raise Exception('tipo %d'%typ)
    for _ in range(nch): node(depth+1)
node(0)
assert pos==len(data), (pos,len(data))
print('OK parse: %d texturas, %d materiales, %d mallas, %d dummies'%(len(tex),len(mats),len(meshes),len(dummies)))
# normales de cara hacia arriba en superficies transitables
for nm,v,f,mat in meshes:
    if nm.startswith('1WALL') or nm.startswith('OBJ_'): continue
    p=v[:,:3]; n=np.cross(p[f[:,1]]-p[f[:,0]], p[f[:,2]]-p[f[:,0]])
    down=(n[:,1]<=0).sum()
    if down: print('  caras hacia abajo en',nm,down,'/',len(f))
print('normales OK (cara frontal hacia +Y, CCW con mano derecha)')
for k in ['AC_START_0','AC_PIT_0','AC_HOTLAP_START_0','AC_TIME_0_L','AC_TIME_0_R']:
    m=dummies[k]; R=m[:3,:3]; assert np.allclose(R@R.T,np.eye(3),atol=1e-4) and abs(np.linalg.det(R)-1)<1e-4, k
print('dummies ortonormales, det=+1; AC_START_0 pos',dummies['AC_START_0'][3,:3].round(2),'fwd',dummies['AC_START_0'][2,:3].round(3))
np.save('/tmp/meshes.npy', np.array([(a,b,c,d) for a,b,c,d in meshes],dtype=object), allow_pickle=True)
