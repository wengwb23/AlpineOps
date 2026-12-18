"""Deterministic synthetic mountain scenarios. Display coordinates are not GPS."""
import math
import random

CATALOG=[dict(id='valley',name='山谷日常配送',vehicles=6,orders=18,tag='入门演示',description='三站协同，沿湖岸与林区完成常规补给。'),
         dict(id='ridge',name='雪岭多站协同',vehicles=9,orders=27,tag='复杂地形',description='高海拔路段限速，山口封闭，车队择路绕行。'),
         dict(id='summit',name='全域高峰调度',vehicles=12,orders=36,tag='推荐演示',description='三站十二车，密集订单与多条禁行道路共同约束。')]

def elevation(x,y):
    peaks=[(780,125,2450,230),(930,330,1100,180),(485,110,1500,150),(400,440,620,180)]
    return 900+sum(h*math.exp(-((x-a)**2+(y-b)**2)/(s*s)) for a,b,h,s in peaks)+90*math.sin(x/80)*math.cos(y/90)

def bundle(scene='summit'):
    spec=next((s for s in CATALOG if s['id']==scene),None)
    if not spec:raise ValueError('未知演示场景')
    rng=random.Random(43);nodes=[];lookup={}
    for row in range(7):
        for col in range(7):
            if (col,row) in {(1,2),(1,3),(2,2)}:continue
            x=75+col*140+rng.uniform(-19,19);y=82+row*86+rng.uniform(-13,13)
            nid=f'N{row}{col}';lookup[col,row]=nid
            names=['林间补给点','湖畔营地','观景驿站','山地旅舍','巡护站','餐饮补给点','游客服务站']
            nodes.append(dict(id=nid,name=names[(row+col)%7]+f' {row+1}{col+1}',type='customer',display_x=round(x,2),display_y=round(y,2),elevation_m=round(elevation(x,y))))
    by={n['id']:n for n in nodes};edges=[]
    def connect(a,b,category='mountain'):
        pa,pb=by[a],by[b];dx=pb['display_x']-pa['display_x'];dy=pb['display_y']-pa['display_y'];length=math.hypot(dx,dy)
        slope=abs(pa['elevation_m']-pb['elevation_m'])/max(length,1);ridge=max(pa['elevation_m'],pb['elevation_m'])>2350
        bend=18 if ridge else 8;geometry=[]
        for k in range(9):
            t=k/8;wave=math.sin(t*math.pi*2)*bend*math.sin(math.pi*t)
            geometry.append([round(pa['display_x']+dx*t-dy/length*wave,2),round(pa['display_y']+dy*t+dx/length*wave,2)])
        km=round(length/65*(1+slope*.025),3);risk=round(min(.85,.06+slope*.035+(0.18 if ridge else 0)),3)
        edges.append(dict(edge_id=f'R{len(edges)+1:03}',from_node=a,to_node=b,distance_km=km,travel_time_min=round(km*(3.5 if ridge else 2.3),2),bidirectional=True,risk=risk,display_geometry=geometry,terrain='雪岭盘山' if ridge else category))
    for (c,r),a in lookup.items():
        for delta in [(1,0),(0,1)]:
            if (c+delta[0],r+delta[1]) in lookup:connect(a,lookup[c+delta[0],r+delta[1]])
    for a,b in [((0,1),(0,4)),((2,1),(3,3)),((2,4),(4,5)),((3,0),(5,1)),((4,3),(6,4)),((0,5),(2,6))]:connect(lookup[a],lookup[b],'山谷连接道')
    depots=[('WEST','西谷配送站',lookup[0,5],55,640),('SOUTH','南麓配送站',lookup[3,6],480,652),('EAST','东岭配送站',lookup[6,5],950,640)]
    profiles=[];statuses=[]
    for di,(nid,name,attach,x,y) in enumerate(depots):
        n=dict(id=nid,name=name,type='depot',display_x=x,display_y=y,elevation_m=round(elevation(x,y)));nodes.append(n);by[nid]=n;connect(nid,attach,'配送站接驳')
        for vi in range(spec['vehicles']//3):
            vid=f'{["W","S","E"][di]}-{vi+1:02}'
            profiles.append(dict(vehicle_id=vid,start_node=nid,capacity_kg=260,max_route_time_min=480,available_time_min=vi*1.5,status='AVAILABLE',team=name[:2]))
            statuses.append(dict(vehicle_id=vid,current_node=nid,status='AVAILABLE'))
    customers=[n for n in nodes if n['type']=='customer'];rng.shuffle(customers);orders=[]
    for i,n in enumerate(customers[:spec['orders']]):
        # Balance depot workloads, without pretending vehicles can pick up in another station.
        depot=depots[i%3][0]
        orders.append(dict(order_id=f'O{i+1:03}',pickup_node=depot,destination_node=n['id'],task_label='景区补给物资',weight_kg=60+(i*17)%31,ready_time_min=(i%4)*4,due_time_min=430+(i%3)*10,service_time_min=3+i%3,priority=1+(i%4==0)))
    blocked_count={'valley':0,'ridge':2,'summit':4}[scene]
    candidates=[e for e in edges if e['from_node'].startswith('N') and e['to_node'].startswith('N') and int(e['from_node'][1]) in (1,3,4) and int(e['from_node'][2]) in (3,4)]
    blocked={e['edge_id'] for e in candidates[::2][:blocked_count]}
    conditions=[dict(edge_id=e['edge_id'],odd_status='OUTSIDE' if e['edge_id'] in blocked else 'INSIDE',risk=e['risk'],updated_at_min=0,reason='模拟积雪封闭' if e['edge_id'] in blocked else '模拟巡检通过') for e in edges]
    return dict(road_network=dict(nodes=nodes,edges=edges,scenario=spec,synthetic=True),vehicle_profile=dict(vehicles=profiles),vehicle_status=dict(vehicles=statuses),orders=orders,conditions=dict(edge_conditions=conditions))
