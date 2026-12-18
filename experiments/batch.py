from scenario import *
import csv,os
from concurrent.futures import ProcessPoolExecutor
modes=['clustered','uniform','normal','exponential','custom']
def make(seed):
    cfg=config(seed,arrival=modes[seed//40])
    if cfg['dynamic']['arrival_profile']=='custom':cfg['dynamic']['arrival_weights']=[[2,5],[3,2],[5,3]]
    return cfg
def samples(p,cfg,orders):
    ods={x['order_id']:x for x in orders}
    route={s['order_id']:v['vehicle_id'] for v in p['vehicles'] for s in v['stops']}
    n=[v['orders'][0] if v['orders'] else '' for v in p['vehicles']]
    ev=p['dynamic_events']
    ds=[ids.index(e['node_id']) for e in ev]
    ny=[min(math.dist(xyz[j],xyz[x]) for x in ds[:i]+depots) for i,j in enumerate(ds)]
    fids=[route.get(e['order_id'],'?') for e in ev]
    # Use the physical start of each task including the trip to its pickup depot.
    waits=[min(l['departure_min'] for l in v['legs'] if l['order_id'].split(':')[-1]==s['order_id'])-ods[s['order_id']]['ready_time_min'] for v in p['vehicles'] for s in v['stops'] if s['order_id'][0]=='D']
    done=[s for v in p['vehicles'] for s in v['stops']]
    arrivals=[s['arrival_min']-ods[s['order_id']]['ready_time_min'] for s in done]
    return dict(served=len(done),first_wave=len(set(n)-{''}),new=len(waits),distance=p['evaluation']['total_distance_km'],response=stats.mean(waits),arrival=stats.mean(arrivals),finish=max(s['finish_min'] for s in done),switches=sum(len(e['reassigned']) for e in ev),cars=len(set(fids)),dest=len(set(ds)),minsep=round(min(ny),3),avgsep=round(stats.mean(min(x,125) for x in ny),3),sites=' '.join(map(str,ds)),by=' '.join(fids),from_dep=len(set(x['pickup_node'] for x in orders if x.get('dynamic'))),early=sum(s['finish_min']<=30 for s in done),new30=sum(s['finish_min']<=30 and s['order_id'][0]=='D' for s in done))
def compute(seed):
    cfg=make(seed);a,orders=run(cfg);b,ob=run(cfg,'append');r,orr=run(cfg,'response')
    assert orders==ob==orr and a['dynamic_initial_routes']==b['dynamic_initial_routes']==r['dynamic_initial_routes']
    row=dict(seed=seed,dist=modes[seed//40])
    for s,p in [('adp',a),('append',b),('response',r)]:
        for k,v in samples(p,cfg,orders).items():row[s+'_'+k]=v
    return row
if __name__=='__main__':
    start=time.monotonic()
    with ProcessPoolExecutor(max_workers=5) as pool,open(ROOT/'batch.csv','w',encoding='utf-8',newline='') as f:
        for i,row in enumerate(pool.map(compute,range(200))):
            if not i:
                writer=csv.DictWriter(f,fieldnames=list(row.keys()));writer.writeheader()
            writer.writerow(row);f.flush()
            if (i+1)%10==0:print(i+1,'%.1fs'%(time.monotonic()-start),flush=True)
