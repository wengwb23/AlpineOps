import numpy as np, json
from scipy.sparse.csgraph import shortest_path
from scipy.spatial import Delaunay
from pathlib import Path
rng=np.random.default_rng(3921)
N=216;M=2160;T=43.
# An irregular triangulated road network, two mountain passes across the river
x,y=np.meshgrid(np.linspace(-.94,.94,40),np.linspace(-.52,.52,24))
p=np.stack([x.ravel(),y.ravel()],1)+rng.uniform(-.017,.017,(x.size,2))
p[:,1]+=.032*np.sin(p[:,0]*8+p[:,1]*6)
p[:,0]+=.028*np.cos(p[:,1]*10+p[:,0]*7)
p[:,0]+=.037*np.sign(p[:,0])+.06*np.sin(9*p[:,1])
bank=p[:,0]>.06*np.sin(9*p[:,1])
W=np.zeros((len(p),len(p)))
for tri in Delaunay(p).simplices:
 for i,j in zip(tri,np.roll(tri,1)):
    if bank[i]!=bank[j] or np.linalg.norm(p[i]-p[j])>.087:continue
    W[i,j]=W[j,i]=np.linalg.norm(p[i]-p[j])*rng.uniform(13,18)
def nearest(x,y):return int(np.argmin(np.sum((p-[x,y])**2,axis=1)))
bridges=[]
for y in [-.33,0,.31]:
 a,b=[nearest(.06*np.sin(9*y)+s*.072,y) for s in [-1,1]]
 assert bank[a]!=bank[b]
 W[a,b]=W[b,a]=np.linalg.norm(p[a]-p[b])*15;bridges.append([a,b])
dep=[nearest(a,b) for a in [-.79,-.48,-.21,.21,.48,.79] for b in [-.39,-.13,.13,.39]]
D,P=shortest_path(W,return_predecessors=True);assert np.isfinite(D).all()
start=np.repeat(dep,9)
ready=np.r_[np.zeros(1440),np.sort(rng.uniform(3,38,720))]
dest=rng.integers(len(p),size=M)
for i in range(1440,M):
 if rng.random()<.64:
    dest[i]=nearest(*(([-.34,.12] if ready[i]<19 else [.23,-.11])+rng.normal(0,.18,2)))
pick=np.array([rng.choice(np.array(dep)[np.argsort(D[k,dep])[:(3 if rng.random()<.8 else 13)]]) for k in dest])
def route(a,b):
 r=[int(b)]
 while b!=a:b=P[a,b];r.append(int(b))
 return r[::-1]
def leg(r,b):
 t,a=r[-1]
 for j in route(a,b)[1:]:
    t+=W[a,j];r.append([t,j]);a=j
def dispatch(ids,paths):
 avail=np.array([s[-1][0]for s in paths],float);loc=np.array([s[-1][1]for s in paths])
 result=[]
 for i in ids:
    a,b=pick[i],dest[i]
    k=int(np.argmin(np.maximum(avail,ready[i])+1.25*D[loc,a]))
    r=paths[k];t=max(ready[i],avail[k]);r.append([t,int(loc[k])])
    leg(r,a);r.append([r[-1][0]+.55,int(a)]);leg(r,b);r.append([r[-1][0]+1.1,int(b)])
    avail[k]=r[-1][0];loc[k]=b
    result.append([int(i),k,t,avail[k]])
 return result
r=[[[0,int(a)]] for a in start];jobs=dispatch(range(M),r)
def impacted(r,ab):
 return [k for k,s in enumerate(r) if any(x>=T and {i,j}==set(ab)for (x,i),(y,j) in zip(s,s[1:]))]
ab=max(bridges,key=lambda b:len(impacted(r,b)))
hit=impacted(r,ab);a,b=ab;W[a,b]=W[b,a]=0
D,P=shortest_path(W,return_predecessors=True);assert np.isfinite(D).all()
post=[];locked=[];todo=[]
for k,s in enumerate(r):
 j=next((i for i,(t,x) in enumerate(s) if t>=T),len(s)-1)
 q=s[:j+1];post.append(q)
 for i,v,t,end in jobs:
    if k!=v:continue
    if t>=T:todo.append(i);continue
    if end>T:
        # Preserve current job; complete its remaining pickup and drop-off.
        atpick=next(ii for ii in range(1,len(s)) if s[ii][1]==pick[i] and s[ii-1][1]==pick[i] and t<s[ii][0]<end and abs(s[ii][0]-s[ii-1][0]-.55)<.001)
        if j<atpick:leg(q,int(pick[i]));q.append([q[-1][0]+.55,int(pick[i])])
        if s[j][0]<end:leg(q,int(dest[i]));q.append([q[-1][0]+1.1,int(dest[i])])
        end=q[-1][0]
    locked.append([i,k,t,end])
new=locked+dispatch(sorted(todo),post);new.sort()
assert [x[0]for x in new]==list(range(M)) and not impacted(post,ab)
assert all(j[-1]<=s[-1][0]+1e-6 for j in new for s in [post[j[1]]])
assert all(np.all(np.diff(np.array(s)[:,0])>=0)for s in post)
change=sum(j[1]!=k[1] for j,k in zip(jobs,new))
print(ab,p[ab],len(hit),len(todo),change,max(j[-1]for j in new))
Path('mass.json').write_text(json.dumps(dict(nodes=p.tolist(),edges=np.transpose(np.nonzero(np.triu(W))).tolist()+[ab],dep=dep,ready=ready.tolist(),dest=dest.tolist(),pick=pick.tolist(),before=r,after=post,base=jobs,result=new,closed=ab,hit=hit,change=change,T=T)))
