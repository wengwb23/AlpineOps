import json,math,sys,time,copy,statistics as stats
from pathlib import Path
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'app' if (ROOT/'app').is_dir() else ROOT.parent/'app'))
from geo_scenarios import create_bundle,load_region
from dynamic_dispatch import calculate_dynamic,settings
D=load_region('kanas')
ids=[n['id'] for n in D['nodes']]
xyz=[(n['display_x'],n['display_y']) for n in D['nodes']]
base_ids=[69,98,33,83,80,67,29,2,40,1,82,46,10,70,44,6,88,68,27,26,43,24,94,31]
depots=[19,92,42]
def config(seed,dep=depots,points=base_ids,fleet=9,light=10,deadline=75,gaps=(2,5),arrival='clustered'):
    dynamic=dict(enabled=True,count=8,min_gap=gaps[0],max_gap=gaps[1],seed=seed,light_capacity_kg=light,arrival_profile=arrival,demand_profile='uniform',forecast=dict(enabled=True,model='bayesian',adp_enabled=True,adp_variant='deadline'))
    tasks=[dict(node_id=ids[p],task_type='supply',weight_kg=[15,8,8,8,15,8,12,8,15,8,8,5][i%12]) for i,p in enumerate(points)]
    return dict(region_id='kanas',depot_nodes=[ids[i] for i in dep],tasks=tasks,vehicle_count=fleet,speed_kmh=15,capacity_kg=30,deadline_min=deadline,dynamic=dynamic)
def run(cfg,method='adp'):
    model=dict(inputs=create_bundle(cfg)[0],now_min=0)
    sc=settings(cfg['dynamic'],len(cfg['tasks']))
    p=calculate_dynamic(model,sc,method)
    return p,model['inputs']['orders']
def stats1(p):
    stat=p['evaluation']
    return tuple(stat[k] for k in ['delivered','mean_dynamic_response_min','mean_delivery_min','total_distance_km'])+(round(max(r['route_time_min'] for r in p['vehicles']),2),)
def describe(cfg,verbose=False):
    start=time.perf_counter()
    a,orders=run(cfg,'adp')
    b,_=run(cfg,'append')
    print('elapsed %.3fs'%(time.perf_counter()-start),'adp',stats1(a),'base',stats1(b))
    ev=a['dynamic_events']
    print('t',[e['at_min'] for e in ev], 'dest',[ids.index(e['node_id']) for e in ev], 'assigned',[e['vehicle_id'] for e in ev],'reassigned',[len(e['reassigned']) for e in ev])
    if verbose:
        print('pickup',[ids.index(x['pickup_node']) for x in orders])
        for plan in [a,b]:
            for v in plan['vehicles']:
                print(v['vehicle_id'], ' '.join('%s(%s)@%.1f'%(s['order_id'],ids.index(s['node_id']),s['arrival_min']) for s in v['stops']))
        print('num changes',[e['decision'].get('feasible_insertions') for e in ev])
if __name__=='__main__':
    for i in range(3):describe(config(i),i==0)
