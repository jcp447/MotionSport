"""Offline compiler for CMU/cgspeed BVH. Run from repo root with NumPy and SciPy."""
import base64,json,sys
from pathlib import Path
from urllib.request import urlretrieve
import numpy as np
from scipy.spatial.transform import Rotation as R
from scipy.ndimage import gaussian_filter1d
from functools import lru_cache

cache=Path(sys.argv[1])
cache.mkdir(exist_ok=True)
revision='09a07f54f3bbb58797325f009282d0b2048a2871'
@lru_cache(None)
def read(id):
 path=cache/(id+'.bvh')
 if not path.exists():
  urlretrieve(f'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/{revision}/data/0{id[:2]}/{path.name}',path)
 s=path.read_text().split('MOTION')
 assert '.0083333' in s[1][:100]
 v=np.loadtxt(s[1].strip().splitlines()[2:])[1:]
 p={};q={};stack=[];k=3
 for line in s[0].strip().splitlines():
  a=line.split()
  if not a:continue
  if a[0] in ['ROOT','JOINT','End']:stack.append(a[-1])
  if a[0]=='}': stack.pop()
  if a[0]=='OFFSET' and stack[-1]!='Site':
   j=stack[-1]
   r=R.from_euler('ZYX',v[:,k:k+3],degrees=True);k+=3
   if len(stack)==1:p[j]=v[:,:3];q[j]=r
   else:
    h=stack[-2];p[j]=p[h]+q[h].apply(list(map(float,a[1:])));q[j]=q[h]*r
 return p,q

def unit(v):
 return v/np.linalg.norm(v,axis=1)[:,None]

# Eight-count edits: take, in/out seconds, camera heading, optional accent time
# at count 4. Retain the entire 3D trajectory, not just poses on the beat.
cuts={
 'tide':('94_06',.7,6.6,180,3.55),
 'wave':('94_10',1.8,7.45,180,4.2),
 'flow':('94_01',8,13.7,180,10.6),
 'sway':('55_02',2,8,0),
 'spin':('05_02',3.65,8.35,0,5.7),
 'side':('94_13',2,7.45,-90),
 'salsa':('60_01',2.2,7,60),
 'fan':('94_03',14.3,19.5,180),
 'bend':('94_04',7.4,12.7,180),
 'step':('93_03',.05,3.64,-90),
 'kick':('93_08',.2,4.3,-90),
 'sync':('93_04',.1,4.16,-90),
 'twist':('93_06',0,3.31,80),
 'lock':('94_07',3,7.7,180),
 'pop':('94_10',7,11.8,180),
 'snap':('94_02',15,19.6,180),
 'flare':('94_01',18,22.9,180),
 'jump':('05_13',1,4.14,-130),
 'orbit':('94_05',1.4,6,180,3.6),
 'rush':('94_05',11.7,15.8,180),
 'drive':('94_04',17.2,21.6,180),
 'lift':('94_05',33.1,37.4,180),
 'shine':('94_03',17,21.8,180),
 'cross':('94_02',6,10.3,180),
 'strike':('94_10',18.7,23.2,180),
 'reel':('61_04',1.6,5.14,-90),
}
def compile_clip(id,a,b,yaw,mid=None):
 p,q=read(id)
 rotate=R.from_euler('y',-yaw,degrees=True)
 # 16 samples/count, a half-count overlap for crossfades.
 ix=np.rint(np.interp(np.arange(137)/16,[0,4,8.5],[a,mid or (a+b)/2,b])*120).astype(int)
 assert ix.max()<len(p['Hips']),id
 def point(name):return rotate.apply(p[name][ix])
 def axis(name):return point('Left'+name)-point('Right'+name)
 def center(name):return (point('Left'+name)+point('Right'+name))/2
 hip=center('UpLeg')
 scale=.855/np.linalg.norm(point('LeftUpLeg')[0]-point('LeftLeg')[0])*.48
 x=hip[:,0]*scale
 x-=np.mean(x)
 floor=np.minimum(point('LeftFoot')[:,1],point('RightFoot')[:,1])*scale
 air=np.clip(floor-np.percentile(floor,12)-.045,0,.26)
 data=[np.stack([np.tanh(x*2.7),air*3,0*x],axis=1)]
 dirs=[center('Arm')-hip,axis('Arm'),axis('UpLeg'),rotate.apply(q['Head'][ix].apply([0,0,1])),rotate.apply(q['Head'][ix].apply([0,1,0]))]
 for h in ('Left','Right'):
  for chain in (['Arm','ForeArm','Hand','HandIndex1'],['UpLeg','Leg','Foot','ToeBase']):
   dirs.extend(point(h+t)-point(h+s) for s,t in zip(chain,chain[1:]))
 data.extend(unit(gaussian_filter1d(v,.8,axis=0)) for v in dirs)
 return base64.b64encode(np.rint(np.stack(data,axis=1)*126).astype('int8').tobytes()).decode()

Path('src/dance/tracks.json').write_text(json.dumps({k:compile_clip(*v) for k,v in cuts.items()},indent=1)+'\n')
