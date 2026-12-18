"""Recent weighted hurdle forecast of observable task-release batches.

Zero-record windows require declared coverage dates. Within-bin conditioning
uses only the elapsed prefix of today's observations; templates remain historic.
"""
import math
from collections import Counter,defaultdict
from random import Random
from demand_forecast import DemandForecast

class RecentBatchForecast(DemandForecast):
 def __init__(self,nodes,records,horizon=15,source='历史接单任务',*,window=14,observed_days=None):
  super().__init__(nodes,records,horizon,source)
  self.window=window;self.current=defaultdict(list);self.templates=defaultdict(list)
  key=lambda d:(0,int(d)) if d.isdigit() else (1,d)
  dates=sorted(set(observed_days if observed_days is not None else [r['day'] for r in records]),key=key)
  if observed_days is not None and any(r['day'] not in dates for r in records):raise ValueError('历史记录日期不在声明的覆盖日期中')
  self.coverage_declared=observed_days is not None;selected=dates[-window:];self.days=len(dates)
  grouped=defaultdict(list)
  for r in records:
   if r['day'] in selected:grouped[r['day'],int(r['minute']//15)].append((r['minute']%15,r['destination_node']))
  for b in range(96):
   for age,day in enumerate(reversed(selected)):
    weight=2**(-age/max(1,window/2));self.templates[b].append((weight,sorted(grouped[day,b])))
 def observe(self,node,minute):
  super().observe(node,minute);self.current[int(minute//15)].append((minute%15,node))
 def distribution(self,b,left,right):
  elapsed=max(0,min(15,self.clock-b*15));seen=sum(offset<=elapsed for offset,_ in self.current[b]);out=[]
  for weight,events in self.templates[b]:
   old_prefix=sum(offset<=elapsed if seen else offset<elapsed for offset,_ in events)
   if seen==0 and old_prefix:continue
   if seen:weight*=math.exp(-abs(old_prefix-seen)/max(1,math.sqrt(seen)))
   suffix=[(offset,node) for offset,node in events if left<=offset<right and not(seen and offset==elapsed)]
   out.append((weight,suffix))
  # Empty compatible templates mean all historically observed batches would
  # already have arrived. No fabricated positive prior is inserted.
  return out or [(1.,[])]
 def predict(self,minute):
  self.advance(minute);end=minute+self.horizon;expected=variance=0.;no_event=1.;mass=Counter();details=[]
  for b in range(int(minute//15),int(end//15)+1):
   left=max(minute,b*15)-b*15;right=min(end,(b+1)*15)-b*15
   if right<=left:continue
   choices=self.distribution(b,left,right);total=sum(w for w,_ in choices);positive=sum(w for w,e in choices if e)/total
   mean=sum(w*len(e) for w,e in choices)/total;var=sum(w*(len(e)-mean)**2 for w,e in choices)/total
   expected+=mean;variance+=var;no_event*=1-positive
   local=Counter()
   for w,events in choices:
    for _,node in events:local[self.node_zone[node]]+=w/total
   smoothing=1/(sum(w*len(e) for w,e in choices)+1)
   for k in self.zones:mass[k]+=local[k]*(1-smoothing)+mean*smoothing*self.prior[k]
   details.append(dict(bucket=b,event_probability=positive,mean_if_positive=mean/positive if positive else 0.))
  zones=[]
  for k,z in self.zones.items():zones.append({a:z[a] for a in ('id','x','y','width','height')}|dict(probability=mass[k]/expected if expected else self.prior[k],expected_orders=mass[k],node_ids=z['nodes']))
  return dict(at_min=minute,horizon_min=self.horizon,expected_orders=round(expected,4),count_variance=round(variance,4),event_probability=1-no_event,history_records=self.training_count,history_days=self.days,observed_orders=self.seen,source=self.source,model_version='recent-batch-v1',target=getattr(self,'target_label','骑手可用接单任务记录；不等同客户下单'),coverage_declared=self.coverage_declared,recent_dates=min(self.window,self.days),window=self.window,components=details,zones=sorted(zones,key=lambda z:-z['probability']))
 def sample_scenarios(self,minute,count=4,seed=271828,max_orders=8):
  if minute!=self.clock:raise ValueError('请先推进预测时钟')
  rng=Random(seed+int(round(minute*1000)));end=minute+self.horizon;out=[]
  for _ in range(count):
   orders=[]
   for b in range(int(minute//15),int(end//15)+1):
    left=max(minute,b*15)-b*15;right=min(end,(b+1)*15)-b*15
    if right<=left:continue
    choices=self.distribution(b,left,right);positive=[(w,e) for w,e in choices if e];p=sum(w for w,_ in positive)/sum(w for w,_ in choices)
    if positive and rng.random()<p:
     events=rng.choices([e for _,e in positive],weights=[w for w,_ in positive],k=1)[0]
     smoothing=1/(sum(w*len(e) for w,e in choices)+1)
     for offset,node in events:
      if rng.random()<smoothing:node=rng.choice(list(self.node_zone))
      orders.append(dict(at_min=b*15+offset,node_id=node,zone_id=self.node_zone[node]))
   orders.sort(key=lambda o:(o['at_min'],o['node_id']));total=len(orders);out.append(dict(orders=orders[:max_orders],total_orders=total,omitted_orders=max(0,total-max_orders)))
  return out
