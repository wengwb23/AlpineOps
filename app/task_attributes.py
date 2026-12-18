"""Attributes for hypothetical tasks, using only supplied/known evidence."""
import copy,statistics
from random import Random
FIELDS={'weight_kg':(0,100000),'service_time_min':(0,1440),'deadline_min':(0,10080)}
def build_profile(known,history,limit,mode='observed',override=None):
 if mode=='legacy':
  pool=[dict(weight_kg=8.,service_time_min=3.,deadline_min=limit,pickup_node=None,task_type='supply')];source='旧试验固定属性'
 else:
  current=[dict(weight_kg=o['weight_kg'],service_time_min=o['service_time_min'],deadline_min=o['due_time_min']-o['ready_time_min'],pickup_node=o['pickup_node'],task_type=o.get('task_type','supply')) for o in known.values()]
  no_evidence=not current and not any(any(k in r for k in FIELDS) for r in history)
  if not current:current=[dict(weight_kg=8.,service_time_min=3.,deadline_min=limit,pickup_node=None,task_type='supply')]
  fallback={k:statistics.median(r[k] for r in current) for k in FIELDS}
  complete=[r for r in history if any(k in r for k in FIELDS)]
  if complete:
   pool=[dict(**{k:r.get(k,fallback[k]) for k in FIELDS},pickup_node=r.get('pickup_node'),task_type=r.get('task_type','supply')) for r in complete];source='导入历史属性；缺失字段由当前已知任务中位数补齐'
  else:pool=current;source='当前已知任务；未提供历史重量或服务属性'
  if no_evidence:source='尚无属性证据，暂用固定基线属性'
 if override:
  pool=[dict(r,**override) for r in pool];source+='；显式设定优先'
 return dict(source=source,mode=mode,pool=pool,known_orders=len(known),historical_attribute_records=sum(any(k in r for k in FIELDS) for r in history),representative={k:statistics.median(r[k] for r in pool) for k in FIELDS},ranges={k:[min(r[k] for r in pool),max(r[k] for r in pool)] for k in FIELDS})
def enrich_scenarios(scenarios,profile,minute,seed):
 rng=Random(seed+int(round(minute*1000))+32452843);out=copy.deepcopy(scenarios)
 for s in out:
  for order in s['orders']:order['task_attributes']=dict(rng.choice(profile['pool']))
 return out
def public_profile(p):return {k:v for k,v in p.items() if k!='pool'}
