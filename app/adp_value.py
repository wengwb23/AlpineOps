"""Post-decision linear VFA, fitted to baseline-policy rollout costs offline.

One-step policy improvement, not a claim to solve the Bellman equation exactly.
Features and value use only the current known state and demand posterior.
"""
import json,math
from pathlib import Path
FEATURES=['bias','demand','mean_busy','min_busy','max_busy','busy_square','queued','known_wait','expected_response','demand_busy','late_pressure']
def features(prefixes,tails,t,forecast,vehicles,path,depots,known,limit,*,capacity_aware=False, deadline_aware=False):
 queues=[a+b for a,b in zip(prefixes,tails)];n=max(1,len(queues));busy=[max(0,q[-1]['finish']-t) if q else 0 for q in queues]
 demand=min(8.,forecast['expected_orders'] if forecast else 0.)
 coverage=0.
 profile=(forecast or {}).get("task_attribute_profile",{}).get("representative",{})
 weight=profile.get("weight_kg",0) if capacity_aware else 0
 for zone in (forecast or {}).get('zones',[]):
  targets=zone['node_ids'];travel=[]
  for target in targets:
   options=[]
   for v,q,b in zip(vehicles,queues,busy):
    if weight>v['capacity_kg']:continue
    loc=q[-1]['destination'] if q else v['start_node']
    for depot in depots:
     a,c=path(loc,depot),path(depot,target)
     if a is None or c is None:
      continue
     drive=a[1]+c[1]
     if deadline_aware:
      service=profile.get('service_time_min',0.)
      slack=profile.get('deadline_min',limit)
      horizon=max(1.,forecast['horizon_min'])
      # For uniform release u in [0,H], completion is
      # max(u,busy)+drive+service. Integrate the deadline miss probability.
      duration=drive+service
      miss=1. if duration>slack else min(1.,max(0.,(b+duration-slack)/horizon))
      options.append((1.-miss)*drive+miss*limit)
     else:
      options.append(b+drive)
   travel.append(min(options) if options else limit)
  coverage+=zone['expected_orders']*sum(travel)/max(1,len(travel))
 wait=sum(j['arrival']-known[j['id']]['ready_time_min'] for q in queues for j in q)
 pressure=sum(max(0,60-(known[j['id']]['due_time_min']-j['finish']))/60 for q in queues for j in q)
 mean=sum(busy)/n/60
 return [1.,demand,sum(busy)/n/60,min(busy)/60,max(busy)/60,sum((b/60)**2 for b in busy)/n,sum(map(len,queues))/n/8,wait/600,coverage/60,demand*mean,pressure/n]
def solve(a,b):
 a=[list(row)+[v] for row,v in zip(a,b)];n=len(b)
 for i in range(n):
  pivot=max(range(i,n),key=lambda k:abs(a[k][i]));a[i],a[pivot]=a[pivot],a[i]
  d=a[i][i]
  if abs(d)<1e-12:raise ValueError('ADP训练矩阵不可解')
  a[i]=[v/d for v in a[i]]
  for j in range(n):
   if j!=i:
    d=a[j][i];a[j]=[v-d*w for v,w in zip(a[j],a[i])]
 return [row[-1] for row in a]
def fit(samples,metadata,*,ridge=1.):
 n=len(samples);p=len(FEATURES)
 if n<30:raise ValueError('ADP至少需要30个训练状态')
 mean=[sum(s['x'][i] for s in samples)/n for i in range(p)];scale=[max(1e-6,math.sqrt(sum((s['x'][i]-mean[i])**2 for s in samples)/n)) for i in range(p)];mean[0]=0.;scale[0]=1.
 xs=[[(v-m)/d for v,m,d in zip(s['x'],mean,scale)] for s in samples];ys=[s['target'] for s in samples]
 a=[[sum(x[i]*x[j] for x in xs)/n+(ridge if i==j and i else 0.) for j in range(p)] for i in range(p)];b=[sum(x[i]*y for x,y in zip(xs,ys))/n for i in range(p)]
 weights=solve(a,b)
 return dict(version='adp-rollout-v1',features=FEATURES,mean=mean,scale=scale,weights=weights,samples=n,metadata=metadata)
def validate(model):
 if not isinstance(model,dict) or model.get('version')!='adp-rollout-v1' or model.get('features')!=FEATURES:raise ValueError('ADP模型版本或特征不匹配')
 if not isinstance(model.get('samples'),int) or model['samples']<30:raise ValueError('ADP模型缺少有效训练状态数量')
 for key in ['mean','scale','weights']:
  if len(model.get(key,[]))!=len(FEATURES) or not all(isinstance(v,(int,float)) and math.isfinite(v) for v in model[key]):raise ValueError('ADP模型数值无效')
 if any(v<=0 for v in model['scale']):raise ValueError('ADP标准化尺度无效')
 return model
def predict(model,x):
 return sum(w*(v-m)/d for w,v,m,d in zip(model['weights'],x,model['mean'],model['scale']))
def load_default():return validate(json.loads((Path(__file__).parent/'models/adp_value.json').read_text(encoding='utf-8')))


def load_deadline_model():
 return validate(json.loads((Path(__file__).parent/'models/adp_deadline.json').read_text(encoding='utf8')))
