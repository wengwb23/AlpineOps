"""User-configured simulation on fixed, locally cached real OSM road geometry."""
import copy,json,math,heapq
from pathlib import Path
from snowline import num,validate_bundle
from dynamic_dispatch import ConfigError,field_number
from free_points import attach_points

DATA=Path(__file__).parent/'static/realmaps'
TASKS={'supply':dict(label='物资补给',weight_kg=25,service_time_min=5,priority=1),'meal':dict(label='餐饮配送',weight_kg=8,service_time_min=3,priority=1),'emergency':dict(label='应急物资',weight_kg=5,service_time_min=2,priority=3)}

def load_region(region_id):
    if region_id not in ('kanas','lhasa'):raise ValueError('请选择已下载的喀纳斯或拉萨区域')
    return json.loads((DATA/f'{region_id}.json').read_text(encoding='utf-8'))

def defaults(region):
    nodes=region['nodes'];center=min(nodes,key=lambda n:(n['display_x']-500)**2+(n['display_y']-350)**2)
    selected=[];remaining=[n for n in nodes if n['id']!=center['id']]
    for _ in range(min(18,len(remaining))):
        seed=selected or [center]
        chosen=max(remaining,key=lambda n:min((n['display_x']-s['display_x'])**2+(n['display_y']-s['display_y'])**2 for s in seed))
        remaining.remove(chosen);selected.append(chosen)
    return dict(depot_nodes=[center['id']],tasks=[dict(node_id=n['id'],task_type='supply') for n in selected],vehicle_count=6,speed_kmh=15,capacity_kg=150,deadline_min=360)

def create_bundle(body):
    region=attach_points(load_region(body.get('region_id')),body.get('custom_points'));by={n['id']:n for n in region['nodes']}
    depots=body.get('depot_nodes');tasks=body.get('tasks')
    if not isinstance(depots,list) or not 1<=len(depots)<=3 or any(not isinstance(d,str) or d not in by for d in depots) or len(set(depots))!=len(depots):raise ValueError('请选择 1–3 个不同的真实道路节点作为模拟配送站')
    if not isinstance(tasks,list) or not 1<=len(tasks)<=40 or any(not isinstance(t,dict) for t in tasks):raise ValueError('请设置 1–40 个配送任务')
    count=field_number(body.get('vehicle_count',6),'vehicle_count','车辆数',len(depots),12,True)
    speed=field_number(body.get('speed_kmh',15),'speed_kmh','模拟车速（km/h）',5,30)
    capacity=field_number(body.get('capacity_kg',150),'capacity_kg','单车载重（kg）',10,500)
    dynamic = body.get('dynamic')
    light_capacity = 0
    if isinstance(dynamic, dict) and dynamic.get('enabled') is True:
        light_capacity = field_number(dynamic.get('light_capacity_kg', 0),
                                      'dynamic.light_capacity_kg', '小车载重（kg，0 为关闭）', 0, capacity)
        if light_capacity and (count < 2 or light_capacity >= capacity):
            raise ConfigError('dynamic.light_capacity_kg', '混合车队至少需要两辆车，小车载重须低于常规载重')
    deadline=field_number(body.get('deadline_min',360),'deadline_min','配送时限（分钟）',15,600)
    area=body.get('area')
    if area is not None:
        if not isinstance(area,dict):raise ValueError('选区格式错误')
        area={k:num(area.get(k),'选区 '+k,0,1000 if k.startswith('x') else 700) for k in ('x1','y1','x2','y2')}
        if area['x1']>=area['x2'] or area['y1']>=area['y2']:raise ValueError('选区宽度和高度必须大于零')
    data_nodes=copy.deepcopy(region['nodes'])
    for node in data_nodes:
        node['type']='depot' if node['id'] in depots else 'junction'
        if node['id'] in depots and not node.get('custom'):node['name']='模拟配送站 '+str(depots.index(node['id'])+1)
    edges=[];adj={}
    for raw in region['edges']:
        e=copy.deepcopy(raw);e.update(travel_time_min=round(e['distance_km']/speed*60,6),risk=.1);edges.append(e)
        adj.setdefault(e['from_node'],[]).append((e['to_node'],e['distance_km']))
        if e['bidirectional']:adj.setdefault(e['to_node'],[]).append((e['from_node'],e['distance_km']))
    distances={}
    for depot in depots:
        heap=[(0,depot)];best={depot:0}
        while heap:
            distance,node=heapq.heappop(heap)
            if distance>best[node]:continue
            for nxt,length in adj.get(node,[]):
                nd=distance+length
                if nd<best.get(nxt,math.inf):best[nxt]=nd;heapq.heappush(heap,(nd,nxt))
        distances[depot]=best
    orders=[];seen=set()
    for i,task in enumerate(tasks):
        nid=task.get('node_id');kind=task.get('task_type','supply')
        if not isinstance(nid,str) or nid not in by or nid in depots or nid in seen:raise ValueError('任务点必须是可选道路节点，不能重复或与配送站重合')
        if not isinstance(kind,str) or kind not in TASKS:raise ValueError('任务类型必须是物资补给、餐饮配送或应急物资')
        node=by[nid]
        if area and not (area['x1']<=node['display_x']<=area['x2'] and area['y1']<=node['display_y']<=area['y2']):raise ValueError('任务点不在当前圈选范围内，请重新选择')
        seen.add(nid);spec=TASKS[kind];weight=field_number(task.get('weight_kg',spec['weight_kg']),f'tasks.{i}.weight_kg',f'第 {i+1} 单重量（kg）',.1,500)
        if weight>capacity:raise ConfigError(f'tasks.{i}.weight_kg',f'第 {i+1} 单重量 {weight:g} kg 超过单车载重 {capacity:g} kg，请降低任务重量或提高单车载重')
        depot=min(depots,key=lambda d:distances[d].get(nid,math.inf))
        if nid not in distances[depot]:raise ValueError('当前配送站无法沿实际道路到达任务点')
        orders.append(dict(order_id=f'G{i+1:03}',pickup_node=depot,destination_node=nid,weight_kg=weight,ready_time_min=0,due_time_min=deadline,service_time_min=spec['service_time_min'],priority=spec['priority'],task_type=kind,task_label=spec['label']))
    vehicles=[]
    for i in range(count):
        depot=depots[i%len(depots)];vehicles.append(dict(vehicle_id=f'G-{i+1:02}',start_node=depot,capacity_kg=light_capacity if light_capacity and i%2 else capacity,max_route_time_min=deadline,available_time_min=0,status='AVAILABLE'))
    assumptions=dict(speed_kmh=speed,risk_proxy=.1,capacity_kg=capacity,deadline_min=deadline,road_status='ASSUMED_PASSABLE_FOR_SIMULATION',vehicles_and_tasks='SIMULATED',elevation='NOT_AVAILABLE',area_limits_destinations_only=True)
    network=dict(nodes=data_nodes,edges=edges,real_geography=True,region_id=region['region']['id'],source=region['source'],background_url=region['background_url'],bounds=dict(zip(('west','south','east','north'),region['region']['bounds'])),selection_area=area,simulation_assumptions=assumptions,scenario=dict(id='geo-'+region['region']['id'],name=region['region']['name']+' · 自定义配送仿真'))
    data=dict(road_network=network,vehicle_profile=dict(vehicles=vehicles),vehicle_status=dict(vehicles=[dict(vehicle_id=v['vehicle_id'],current_node=v['start_node'],status='AVAILABLE') for v in vehicles]),orders=orders,conditions=dict(edge_conditions=[dict(edge_id=e['edge_id'],odd_status='INSIDE',risk=.1,updated_at_min=0,reason='仅为仿真假设通行；未获取实时道路、天气或无人车准入信息') for e in edges]))
    network['custom_points']=[dict(id=n['id'],name=n['name'],lon=n['lon'],lat=n['lat']) for n in data_nodes if n.get('custom')]
    return validate_bundle(data),region
