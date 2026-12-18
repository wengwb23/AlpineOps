from scenario import *
cfg=config(28)
snaps=[];scores={}
def capture(frame,event,arg):
    if frame.f_code.co_name!='replan':return None
    if event=='return':
        loc=frame.f_locals
        queues=[[{key:o[key] for key in ['id','start','pickup','arrival','finish','destination']} | {k:dict(path_nodes=o[k][3],road_ids=o[k][4]) for k in ['a','b']} for o in q] for q in loc['jobs']]
        snaps.append(dict(t=loc['t'],queues=queues))
    if event=='line' and frame.f_lineno==418:
        loc=frame.f_locals
        seq=loc.get('choices',[])
        if seq:
            k=str(loc['t'])+'_'+loc['oid']
            scores[k]=[dict(car=i+1,slot=pos,now=cost-future,future=future,total=cost) for cost,_,i,pos,_,_,future,_ in seq]
    return capture
def build():
    snaps.clear();scores.clear()
    sys.settrace(capture)
    try:p,o=run(cfg)
    finally:sys.settrace(None)
    b,ob=run(cfg,'append')
    assert o==ob and p['dynamic_initial_routes']==b['dynamic_initial_routes']
    c=dict(config=cfg,orders=o,adp=p,append=b,queue_history=snaps,scores=scores)
    assert len(snaps)==9 and len(scores)>0
    for j in range(9):
        for k in range(9):
            pv=(p['dynamic_initial_routes'] if j==0 else p['dynamic_events'][j-1]['routes'])[k]
            assert pv['road_ids']==[rid for job in snaps[j]['queues'][k] for part in 'ab' for rid in job[part]['road_ids']]
    return c
def detail(c):
    p=c['adp'];b=c['append']
    for j in range(8):
        e=p['dynamic_events'][j]
        cid=e['order_id']
        q=c['scores'][str(e['at_min'])+'_'+cid]
        print(cid,e['at_min'],c['orders'][24+j]['weight_kg'],'kg',e['vehicle_id'],len(q),'choices',len({a['car'] for a in q}),'immediate',min(q,key=lambda a:a['now']),'chosen',min(q,key=lambda a:a['total']),'forecast',e['forecast']['expected_orders'], 'change',[r for r in e['reassigned'] if r['order_id'][0]=='D'])
    for j,s in enumerate(c['queue_history']):print('minute',s['t'],' | '.join(' '.join(o['id'].lstrip('G0') if o['id'][0]=='G' else o['id'] for o in v) for v in s['queues']))
    for pl in [p,b]:
        print(pl['strategy'])
        for t in (16,20,25,30,35,40,45,50,60,75,87):
            stops=[s for v in pl['vehicles'] for s in v['stops'] if s['finish_min']<=t]
            print(t,len(stops),[s['order_id'] for s in stops if s['order_id'][0]=='D'])
        for v in pl['vehicles']:
            print(v['vehicle_id'],' '.join('%s:%d→%d'%(s['order_id'],s['departure_min'],s['arrival_min']) for s in v['legs']))
if __name__=='__main__':
    result=build()
    dest=ROOT/'case.json'
    if dest.exists() and '--save' not in sys.argv:
        before=json.loads(dest.read_text(encoding='utf-8'))
        for k in ('adp','append'):assert before[k]['vehicles']==result[k]['vehicles']
        print('All journeys verified.')
    else:dest.write_text(json.dumps(result,ensure_ascii=False),encoding='utf8')
    detail(result)

