"""Snowline L1/L2/L3 integration, adapted from the user's synthetic prototype.

Only data files are read from ZIPs. No uploaded Python code is imported or run.
All coordinates below are screen layout positions, never geographic coordinates.
"""
from __future__ import annotations

import base64
import copy
import csv
import datetime as dt
import heapq
import io
import json
import math
from pathlib import PurePosixPath
import random
import zipfile


class SnowlineError(ValueError):
    pass


def num(value, label, low=0, high=1_000_000):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise SnowlineError(label + '必须是范围内的有限数值')
    return float(value)


def ident(value, label):
    if not isinstance(value, str) or not value.strip() or len(value) > 100:
        raise SnowlineError(label + '必须是 1–100 字符文本')
    return value.strip()


def rows(value, label, maximum):
    if not isinstance(value, list) or len(value) > maximum or any(not isinstance(x, dict) for x in value):
        raise SnowlineError(f'{label}必须为对象数组，最多 {maximum} 项')
    return value


def unique(items, key, label):
    for x in items: x[key] = ident(x.get(key), label)
    ids = [x[key] for x in items]
    if len(ids) != len(set(ids)): raise SnowlineError(label + '重复')
    return set(ids)


def read_archive(encoded):
    if not isinstance(encoded, str) or len(encoded) > 7_000_000: raise SnowlineError('ZIP 文件不能超过 5 MB')
    try:
        raw = base64.b64decode(encoded.split(',', 1)[-1], validate=True)
        if len(raw) > 5*1024*1024: raise SnowlineError('ZIP 文件不能超过 5 MB')
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            if len(archive.infolist()) > 300: raise SnowlineError('ZIP 文件条目过多')
            names = archive.namelist()
            if len(names) != len(set(names)): raise SnowlineError('ZIP 存在重复文件名')
            for name in names:
                p = PurePosixPath(name)
                if p.is_absolute() or '..' in p.parts or '\\' in name or ':' in name:
                    raise SnowlineError('ZIP 含不安全路径')
            data = {}
            for field, filename in [('road_network','road_network.json'),('conditions','conditions.json'),('vehicle_profile','vehicle_profile.json'),('vehicle_status','vehicle_status.json'),('orders','orders.csv')]:
                candidates = [n for n in names if n.endswith('/data/'+filename) or n == 'data/'+filename]
                if len(candidates) != 1: raise SnowlineError('ZIP 需要唯一的 data/'+filename)
                info = archive.getinfo(candidates[0])
                if info.file_size > 1_000_000: raise SnowlineError('数据文件过大：'+filename)
                text = archive.read(info).decode('utf-8-sig')
                data[field] = list(csv.DictReader(io.StringIO(text))) if field == 'orders' else json.loads(text)
            for order in data['orders']:
                for key in ('weight_kg','ready_time_min','due_time_min','service_time_min','priority'):
                    order[key] = float(order[key])
            return validate_bundle(data)
    except (zipfile.BadZipFile, UnicodeError, json.JSONDecodeError, KeyError, TypeError, OverflowError, ValueError) as exc:
        if isinstance(exc, SnowlineError): raise
        raise SnowlineError('Snowline 数据包无法读取：'+str(exc)[:160]) from exc


def validate_bundle(body):
    if not isinstance(body, dict): raise SnowlineError('Snowline 输入必须是对象')
    data = copy.deepcopy(body)
    try: json.dumps(data, allow_nan=False)
    except (TypeError, ValueError) as exc: raise SnowlineError('数据中不能包含 NaN、Infinity 或非 JSON 对象') from exc
    try:
        network = data['road_network']; nodes = rows(network['nodes'], '节点', 1500)
        edges = rows(network['edges'], '路段', 3000)
        profiles = rows(data['vehicle_profile']['vehicles'], '车辆', 12)
        statuses = rows(data['vehicle_status']['vehicles'], '车辆状态', 12)
        orders = rows(data['orders'], '订单', 40)
        conditions = rows(data['conditions'].get('edge_conditions', []), '路况', 6000)
    except (KeyError, TypeError, AttributeError) as exc:
        raise SnowlineError('缺少标准的路网、路况、车辆配置/状态或订单文件') from exc
    if not nodes: raise SnowlineError('至少需要一个节点')
    node_ids = unique(nodes, 'id', '节点编号'); edge_ids = unique(edges, 'edge_id', '路段编号')
    vehicle_ids = unique(profiles, 'vehicle_id', '车辆编号'); unique(orders, 'order_id', '订单编号')
    unique(statuses, 'vehicle_id', '车辆状态编号')
    depots = {n['id'] for n in nodes if n.get('type') == 'depot'}
    if not depots: raise SnowlineError('至少需要一个 depot 配送站')
    for edge in edges:
        for key in ('from_node','to_node'): edge[key]=ident(edge.get(key),key)
        if edge.get('from_node') not in node_ids or edge.get('to_node') not in node_ids: raise SnowlineError('路段引用不存在的节点')
        for field in ('distance_km','travel_time_min'): num(edge.get(field), field, .00001)
        if not isinstance(edge.get('bidirectional', False), bool): raise SnowlineError('bidirectional 必须是布尔值')
    for vehicle in profiles:
        vehicle['start_node']=ident(vehicle.get('start_node'),'start_node')
        if vehicle.get('start_node') not in depots: raise SnowlineError('车辆 start_node 必须为配送站')
        for field in ('capacity_kg','max_route_time_min'): num(vehicle.get(field), field, .00001)
        num(vehicle.get('available_time_min', 0), 'available_time_min')
        if vehicle.get('status','AVAILABLE') not in ('AVAILABLE','UNAVAILABLE'): raise SnowlineError('车辆配置状态无效')
    for vehicle in statuses:
        vehicle['current_node']=ident(vehicle.get('current_node'),'current_node')
        if vehicle['vehicle_id'] not in vehicle_ids or vehicle.get('current_node') not in depots:
            raise SnowlineError('本版仅接收停在配送站的车辆状态；无法推断在途货物状态')
        if vehicle.get('status') not in ('AVAILABLE','BUSY','FAILED','UNAVAILABLE'): raise SnowlineError('车辆动态状态无效')
    for order in orders:
        for key in ('pickup_node','destination_node'): order[key]=ident(order.get(key),key)
        if order.get('pickup_node') not in depots or order.get('destination_node') not in node_ids: raise SnowlineError('订单引用不存在的取送节点')
        for field in ('weight_kg','ready_time_min','due_time_min','service_time_min','priority'): num(order.get(field), field)
        if order['due_time_min'] < order['ready_time_min']: raise SnowlineError('订单完成截止时间早于就绪时间')
    for c in conditions:
        c['edge_id']=ident(c.get('edge_id'),'路况路段编号')
        if c.get('edge_id') not in edge_ids: raise SnowlineError('路况引用未知路段')
    return {key:data[key] for key in ('road_network','conditions','vehicle_profile','vehicle_status','orders')}


def evaluate(model):
    data=model['inputs']; now=model['now_min']; maximum=model.get('max_age_min',60)
    grouped={}
    for item in data['conditions'].get('edge_conditions',[]): grouped.setdefault(item['edge_id'],[]).append(item)
    feasible=[]; blocked=[]
    for edge in data['road_network']['edges']:
        entries=grouped.get(edge['edge_id'],[]); status='UNKNOWN';reason='缺少路况';risk=None
        if len(entries)>1: reason='路况记录重复或冲突'
        elif entries:
            c=entries[0];status=c.get('odd_status');reason=str(c.get('reason') or '未提供原因')[:500]
            try:
                risk=num(c.get('risk',edge.get('risk')), 'risk',0,1)
                age=now-num(c.get('updated_at_min'),'updated_at_min')
                if age<0 or age>maximum: status='UNKNOWN';reason='路况过期或时间异常'
                if status not in ('INSIDE','OUTSIDE','UNKNOWN'):status='UNKNOWN';reason='ODD 状态无效'
            except SnowlineError:status='UNKNOWN';reason='风险或路况时刻缺失/无效'
        item={**edge,'status':status,'reason':reason,'risk':risk}
        (feasible if status=='INSIDE' else blocked).append(item)
    graph=dict(schema_version='1.0',data_status='SIMULATED_NOT_REAL_ROAD_DATA',nodes=data['road_network']['nodes'],edges=feasible,blocked_edges=blocked,
               summary=dict(total_edges=len(feasible)+len(blocked),feasible_edges=len(feasible),blocked_edges=len(blocked)))
    model['feasible_graph']=graph
    return graph


def calculate_plan(model, iterations=700, seed=7):
    iterations=int(num(iterations,'迭代次数',0,1500));seed=int(num(seed,'随机种子',0,2**31-1))
    graph=evaluate(model);data=model['inputs'];now=model['now_min'];adj={};cache={}
    for e in graph['edges']:
        a,b=e['from_node'],e['to_node'];adj.setdefault(a,[]).append((b,e))
        if e.get('bidirectional'): adj.setdefault(b,[]).append((a,e))
    def path(a,b):
        if (a,b) in cache:return cache[a,b]
        heap=[(0,a,0,0,[a],[])];best={a:0};answer=None
        while heap:
            cost,node,tm,distance,nodes,ids=heapq.heappop(heap)
            if cost>best.get(node,math.inf)+1e-9:continue
            if node==b:answer=(cost,tm,distance,nodes,ids);break
            for nxt,e in adj.get(node,[]):
                nc=cost+e['distance_km']*(1+.7*e['risk'])
                if nc<best.get(nxt,math.inf)-1e-9:
                    best[nxt]=nc;heapq.heappush(heap,(nc,nxt,tm+e['travel_time_min'],distance+e['distance_km'],nodes+[nxt],ids+[e['edge_id']]))
        cache[a,b]=answer;return answer
    status={v['vehicle_id']:v for v in data['vehicle_status']['vehicles']}
    vehicles=[{**v,**status[v['vehicle_id']]} for v in data['vehicle_profile']['vehicles']
              if v.get('status','AVAILABLE')=='AVAILABLE' and status.get(v['vehicle_id'],{}).get('status')=='AVAILABLE' and status[v['vehicle_id']]['current_node']==v['start_node']]
    orders={o['order_id']:o for o in data['orders']}
    route_cache={}
    def route(ids,v):
        key=(v['vehicle_id'],tuple(ids))
        if key in route_cache:return route_cache[key]
        node=v['current_node'];started=max(now,v.get('available_time_min',0));tm=started;distance=cost=load=0.;viol=[];nodes=[node];roads=[];stops=[];legs=[]
        for oid in ids:
            o=orders[oid]
            if o['pickup_node']!=v['start_node']:viol.append('PICKUP');continue
            leg=path(node,o['destination_node'])
            if leg is None:viol.append('UNREACHABLE');continue
            c,t,d,p,r=leg
            legs.append(dict(order_id=oid,departure_min=tm,arrival_min=tm+t,path_nodes=p,road_ids=r))
            cost+=c;distance+=d;tm+=t;nodes.extend(p[1:]);roads.extend(r)
            arrival=tm;service=max(tm,o['ready_time_min']);tm=service+o['service_time_min'];load+=o['weight_kg'];node=o['destination_node']
            if tm>o['due_time_min']+1e-9:viol.append('TIME_WINDOW')
            stops.append(dict(order_id=oid,node_id=node,arrival_min=round(arrival,3),service_start_min=round(service,3),finish_min=round(tm,3),due_min=o['due_time_min'],late=tm>o['due_time_min']+1e-9))
        if load>v['capacity_kg']+1e-9:viol.append('CAPACITY')
        if tm-started>v['max_route_time_min']+1e-9:viol.append('ROUTE_TIME')
        result=dict(vehicle_id=v['vehicle_id'],orders=list(ids),stops=stops,path_nodes=nodes,road_ids=roads,legs=legs,distance_km=round(distance,4),risk_weighted_cost=round(cost,4),load_kg=load,route_time_min=round(tm-started,3),constraint_violations=sorted(set(viol)))
        route_cache[key]=result
        return result
    def assess(routes):
        rr=[route(ids,v) for ids,v in zip(routes,vehicles)];flat=[oid for ids in routes for oid in ids]
        missing=sorted(set(orders)-set(flat));viol=sum(len(r['constraint_violations']) for r in rr);dup=len(flat)-len(set(flat))
        cost=sum(r['risk_weighted_cost'] for r in rr);distance=sum(r['distance_km'] for r in rr);used=sum(bool(r['orders']) for r in rr)
        return dict(routes=rr,missing=missing,viol=viol,duplicates=dup,cost=cost,distance=distance,used=used,score=cost+.7*used+1000*len(missing)+10000*viol+10000*dup)
    def construct(risk):
        routes=[[] for _ in vehicles]
        for o in sorted(orders.values(),key=lambda o:(-o['priority'],-o['weight_kg'],o['due_time_min'])):
            choices=[]
            for i in range(len(vehicles)):
                if vehicles[i]['start_node']!=o['pickup_node']:continue
                for pos in range(len(routes[i])+1):
                    c=[list(x) for x in routes];c[i].insert(pos,o['order_id']);ev=assess(c)
                    choices.append(((ev['score'] if risk else ev['distance']+1000*len(ev['missing'])+10000*ev['viol']),c))
            if choices:routes=min(choices,key=lambda x:x[0])[1]
        return routes
    baseline=assess(construct(False));current=construct(True);best=assess(current)
    if baseline['score']<best['score']:current=[r['orders'][:] for r in baseline['routes']];best=baseline
    br=[r[:] for r in current];ce=best;rng=random.Random(seed)
    trace=[]
    def record(iteration, candidate, accepted):
        trace.append(dict(iteration=iteration,score=round(best['score'],6),candidate_score=round(candidate['score'],6),accepted=accepted,
                          feasible=not best['viol'] and not best['missing'] and not best['duplicates'],
                          distance_km=round(best['distance'],4),risk_cost=round(best['cost'],4),vehicles=copy.deepcopy(best['routes'])))
    record(0,best,True)
    completed=0
    for i in range(iterations):
        c=[r[:] for r in current];nonempty=[j for j,r in enumerate(c) if r]
        if not nonempty:break
        if len(c)<2 or rng.random()<.75:
            source=rng.choice(nonempty);oid=c[source].pop(rng.randrange(len(c[source])));target=rng.choice([j for j,v in enumerate(vehicles) if v['start_node']==orders[oid]['pickup_node']]);c[target].insert(rng.randrange(len(c[target])+1),oid)
        else:
            a,b=rng.sample(range(len(c)),2)
            if not c[a] or not c[b]:continue
            if vehicles[a]['start_node']!=vehicles[b]['start_node']:continue
            ai,bi=rng.randrange(len(c[a])),rng.randrange(len(c[b]));c[a][ai],c[b][bi]=c[b][bi],c[a][ai]
        ev=assess(c);temperature=max(.03,10*(1-i/max(iterations,1)))
        accepted=ev['score']<ce['score'] or rng.random()<math.exp(min(0,(ce['score']-ev['score'])/temperature))
        if accepted:current,ce=c,ev
        improved=ev['score']<best['score']
        if improved:br,best=[r[:] for r in c],ev
        completed=i+1
        if improved or (i+1)%10==0:record(i+1,ev,accepted)
    if trace[-1]['iteration']!=completed:record(completed,ce,True)
    # Audit actual edge IDs and direction, independently of the candidate score.
    allowed={e['edge_id']:e for e in graph['edges']};forbidden=0
    for r in best['routes']:
        for a,b,rid in zip(r['path_nodes'],r['path_nodes'][1:],r['road_ids']):
            e=allowed.get(rid)
            if not e or not ((a,b)==(e['from_node'],e['to_node']) or e.get('bidirectional') and (b,a)==(e['from_node'],e['to_node'])):forbidden+=1
    checks={key:sum(code in r['constraint_violations'] for r in best['routes']) for key,code in [('capacity_violations','CAPACITY'),('time_window_violations','TIME_WINDOW'),('route_time_violations','ROUTE_TIME')]}
    checks.update(forbidden_edges_used=forbidden,duplicate_orders=best['duplicates'])
    valid=not best['missing'] and not best['viol'] and not best['duplicates'] and not forbidden
    unsafe={o for r in best['routes'] if r['constraint_violations'] for o in r['orders']}
    unassigned=sorted(set(best['missing'])|unsafe)
    def metrics(ev):return dict(total_distance_km=round(ev['distance'],3),risk_weighted_cost=round(ev['cost'],3),vehicles_used=ev['used'],constraint_violations=ev['viol'],feasible=not ev['viol'] and not ev['missing'] and not ev['duplicates'])
    plan=dict(schema_version='1.0',status='SUCCESS' if valid else 'NO_FEASIBLE_ROUTE',algorithm='Dijkstra + greedy insertion + simulated annealing',seed=seed,iterations=iterations,now_min=now,
              objective=metrics(best),baseline=metrics(baseline),vehicles=best['routes'],unassigned_orders=unassigned,constraint_check=checks,
              optimization_trace=trace,baseline_vehicles=baseline['routes'],completed_iterations=completed,
              fallback_request=None if valid else dict(status='FALLBACK_REQUESTED',reason='存在未分配、不可达或约束冲突，请人工处理'),data_status='SIMULATED_NOT_REAL_ROAD_DATA')
    model['plan']=plan;return plan


def apply_event(model, body):
    event=body.get('event');data=model['inputs'];now=model['now_min']
    if event=='advance':
        model['now_min']+=num(body.get('minutes',10),'推进分钟',0,240)
    elif event=='condition':
        rid=body.get('edge_id');status=body.get('odd_status')
        if rid not in {r['edge_id'] for r in data['road_network']['edges']} or status not in ('INSIDE','OUTSIDE','UNKNOWN'):raise SnowlineError('请选择有效路段和 ODD 状态')
        reason=ident(body.get('reason'),'更新依据')
        data['conditions']['edge_conditions']=[c for c in data['conditions']['edge_conditions'] if c['edge_id']!=rid]
        risk=num(body.get('risk',.1),'risk',0,1)
        data['conditions']['edge_conditions'].append(dict(edge_id=rid,odd_status=status,reason=reason,risk=risk,updated_at_min=now))
        model.setdefault('observations',[]).append(dict(edge_id=rid,odd_status=status,reason=reason,risk=risk,observed_at_min=now,source='L3_SIMULATED'))
    elif event in ('vehicle_failure','vehicle_recovery'):
        vehicle=next((v for v in data['vehicle_status']['vehicles'] if v['vehicle_id']==body.get('vehicle_id')),None)
        if not vehicle:raise SnowlineError('车辆不存在')
        vehicle.update(status='FAILED' if event=='vehicle_failure' else 'AVAILABLE',request='REASSIGN_ORDERS' if event=='vehicle_failure' else None)
    elif event=='new_order':
        candidate=copy.deepcopy(data);candidate['orders'].append(body.get('order'))
        model['inputs']=validate_bundle(candidate)
    else:raise SnowlineError('未知 L3 模拟事件')
    model.setdefault('events',[]).append(dict(event=event,at_min=model['now_min'],edge_id=body.get('edge_id'),vehicle_id=body.get('vehicle_id'),order_id=(body.get('order') or {}).get('order_id')))
    model['events']=model['events'][-100:]
    model['plan']=None;model['observations']=model.get('observations',[])[-100:];evaluate(model)


def sync_state(state):
    model=state['snowline'];data=model['inputs'];graph=evaluate(model)
    layout={n['id']:(100+(i%4)*250,100+(i//4)*230) for i,n in enumerate(data['road_network']['nodes'])}
    # Fit any supported graph to a fixed screen rectangle without inventing GPS.
    columns=max(1,math.ceil(math.sqrt(len(layout))));width=max(1,columns-1);height=max(1,math.ceil(len(layout)/columns)-1)
    layout={n['id']:(100+(i%columns)*800/width,90+(i//columns)*500/height) for i,n in enumerate(data['road_network']['nodes'])}
    for n in data['road_network']['nodes']:
        if all(isinstance(n.get(k),(int,float)) and math.isfinite(n[k]) for k in ('display_x','display_y')):
            layout[n['id']]=(max(20,min(980,n['display_x'])),max(20,min(680,n['display_y'])))
    state['nodes']=[dict(id=n['id'],name=n.get('name',n['id']),type='delivery' if n.get('type')=='customer' else n.get('type','junction'),x=layout[n['id']][0],y=layout[n['id']][1],lon=None,lat=None) for n in data['road_network']['nodes']]
    state['roads']=[dict(id=e['edge_id'],name=e['edge_id'],**{'from':e['from_node'],'to':e['to_node']},length_km=e['distance_km'],travel_time_min=e['travel_time_min'],directed=not e.get('bidirectional',False),geometry=[list(layout[e['from_node']]),list(layout[e['to_node']])],coordinates=[],status={'INSIDE':'passable','OUTSIDE':'blocked','UNKNOWN':'unknown'}[e['status']],operational_status={'INSIDE':'passable','OUTSIDE':'blocked','UNKNOWN':'unknown'}[e['status']],reason=e['reason'],operational_reason=e['reason'],weather={},risk=e['risk'],odd_status=e['status']) for e in graph['edges']+graph['blocked_edges']]
    for road in state['roads']:
        edge=next(e for e in data['road_network']['edges'] if e['edge_id']==road['id'])
        geom=edge.get('display_geometry')
        if isinstance(geom,list) and 2<=len(geom)<=5000 and all(isinstance(p,list) and len(p)==2 and all(isinstance(v,(int,float)) and math.isfinite(v) for v in p) for p in geom):road['geometry']=geom
        if data['road_network'].get('real_geography'):
            road['simulated_access']=edge.get('simulated_access',False)
            road['coordinates']=edge.get('coordinates',[]);road['name']=edge.get('name',road['id']);road['osm_way_id']=edge.get('osm_way_id')
    if data['road_network'].get('real_geography'):
        geographic={n['id']:n for n in data['road_network']['nodes']}
        for node in state['nodes']:node.update(lon=geographic[node['id']]['lon'],lat=geographic[node['id']]['lat'])
    profiles={v['vehicle_id']:v for v in data['vehicle_profile']['vehicles']};statuses={v['vehicle_id']:v for v in data['vehicle_status']['vehicles']}
    state['vehicles']=[]
    for vid,p in profiles.items():
        dynamic=statuses.get(vid,{});node=dynamic.get('current_node',p['start_node']);available=dynamic.get('status')=='AVAILABLE' and p.get('status','AVAILABLE')=='AVAILABLE'
        state['vehicles'].append(dict(id=vid,name='雪线模拟车 '+vid,node_id=node,road_id=None,x=layout[node][0],y=layout[node][1],lon=None,lat=None,status='idle' if available else 'hold',online=dynamic.get('status') not in ('FAILED','UNAVAILABLE',None),battery=0,battery_known=False,capacity_kg=p['capacity_kg'],capability_known=True,load_kg=0,speed_kmh=0,route=[],order_ids=[],source='Snowline 模拟状态'))
    base=dt.datetime.fromisoformat(model['base_clock']);state['meta']['clock']=(base+dt.timedelta(minutes=model['now_min'])).isoformat()
    plan=model.get('plan');assigned={oid:r['vehicle_id'] for r in (plan or {}).get('vehicles',[]) if not r['constraint_violations'] for oid in r['orders']} if plan and plan['status']=='SUCCESS' else {}
    state['orders']=[dict(id=o['order_id'],node_id=o['destination_node'],destination=next(n.get('name',n['id']) for n in data['road_network']['nodes'] if n['id']==o['destination_node']),weight_kg=o['weight_kg'],status='pending',vehicle_id=assigned.get(o['order_id']),priority='high' if o['priority']>=2 else 'normal',window_start=(base+dt.timedelta(minutes=o['ready_time_min'])).isoformat(),window_end=(base+dt.timedelta(minutes=o['due_time_min'])).isoformat()) for o in data['orders']]
    state['plans']=[]
    if plan:
        state['plans']=[dict(id='SNOWLINE-L2',status='ready' if plan['status']=='SUCCESS' else 'infeasible',routes=[dict(vehicle_id=r['vehicle_id'],nodes=r['path_nodes'],road_ids=r['road_ids'],status='ready' if plan['status']=='SUCCESS' else 'hold',reason=', '.join(r['constraint_violations']),distance_km=r['distance_km'],eta_minutes=r['route_time_min'],order_ids=r['orders']) for r in plan['vehicles']])]
    return state
