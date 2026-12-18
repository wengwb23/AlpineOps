"""Offline rolling-horizon pickup/delivery simulation; never moves committed jobs."""
import copy
from heapq import heappop, heappush
from random import Random
from snowline import evaluate
from demand_forecast import ARRIVAL_PROFILES,AdaptiveDemandForecast,DemandForecast,demo_history,sample_arrival_gap,sample_destination
from recent_forecast import RecentBatchForecast
from task_attributes import FIELDS as ATTRIBUTE_FIELDS,build_profile,enrich_scenarios,public_profile
from adp_value import features as adp_features,predict as adp_predict,validate as validate_adp,load_default as load_adp,load_deadline_model


class ConfigError(ValueError):
    def __init__(self, field, message):
        super().__init__(message)
        self.errors = [dict(field=field, message=message)]


def field_number(value, field, label, lo, hi, integer=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not lo <= value <= hi or (integer and int(value) != value):
        raise ConfigError(field, f'{label}：请输入 {lo}–{hi} 的{"整数" if integer else "数值"}')
    return int(value) if integer else value


def settings(raw, count):
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise ConfigError('dynamic', '动态需求配置格式错误')
    if raw.get('enabled', False) is False:
        return None
    if raw.get('enabled') is not True:
        raise ConfigError('dynamic', '请选择是否开启动态需求')
    n = field_number(raw.get('count', 4), 'dynamic.count', '新增需求数', 1, min(8, max(1, 40-count)), True)
    if count+n > 40:
        raise ConfigError('dynamic.count', '初始任务与新增需求合计最多 40 单，请减少初始任务数')
    low = field_number(raw.get('min_gap', 4), 'dynamic.min_gap', '最短到达间隔（分钟）', 1, 30, True)
    high = field_number(raw.get('max_gap', 12), 'dynamic.max_gap', '最长到达间隔（分钟）', low, 60, True)
    seed = field_number(raw.get('seed', 7), 'dynamic.seed', '动态随机种子', 0, 2147483647, True)
    arrival = raw.get('arrival_profile', 'uniform')
    if arrival not in ARRIVAL_PROFILES:
        raise ConfigError('dynamic.arrival_profile', '请选择有效的到达间隔分布')
    arrival_weights = []
    if arrival == 'custom':
        rows = raw.get('arrival_weights')
        field = 'dynamic.arrival_weights'
        if not isinstance(rows, list) or not 1 <= len(rows) <= 60:
            raise ConfigError(field, '自定义分布需要 1–60 行，每行填写间隔分钟和权重')
        seen = set()
        for i, row in enumerate(rows, 1):
            if not isinstance(row, (list, tuple)) or len(row) != 2:
                raise ConfigError(field, f'第 {i} 行应包含间隔分钟和权重')
            gap = field_number(row[0], field, f'第 {i} 行间隔（分钟）', low, high, True)
            weight = field_number(row[1], field, f'第 {i} 行权重', .000001, 1000000)
            if gap in seen:
                raise ConfigError(field, f'第 {i} 行的间隔 {gap} 分钟重复')
            seen.add(gap)
            arrival_weights.append([gap, weight])
    profile=raw.get('demand_profile','uniform')
    if profile not in ('uniform','hotspots'):raise ConfigError('dynamic.demand_profile','请选择均匀随机或时段热点需求')
    f=raw.get('forecast') or {}
    if not isinstance(f,dict) or not isinstance(f.get('enabled',False),bool):raise ConfigError('dynamic.forecast','预测配置格式错误')
    forecasting=dict(enabled=f.get('enabled',False),horizon=field_number(f.get('horizon',15),'dynamic.forecast.horizon','预测窗口（分钟）',1,60,True),history_source=f.get('history_source','demo'))
    if forecasting['history_source'] not in ('demo','upload','previous'):raise ConfigError('dynamic.forecast.history_source','请选择内置历史、运行积累或导入历史')
    records=f.get('history',[]) if forecasting['history_source']=='upload' else []
    if not isinstance(records,list) or len(records)>5000:raise ConfigError('dynamic.forecast.history','历史订单最多 5000 条')
    clean=[]
    for i,r in enumerate(records):
        if not isinstance(r,dict) or not isinstance(r.get('destination_node'),str) or not isinstance(r.get('day'),str) or not 1<=len(r['day'])<=70:raise ConfigError('dynamic.forecast.history',f'历史第 {i+1} 条需要 day、minute、destination_node')
        minute=field_number(r.get('minute'),'dynamic.forecast.history',f'历史第 {i+1} 条时刻',0,1439.999)
        clean.append(dict(day=r['day'],minute=minute,destination_node=r['destination_node']))
        for key,(lo,hi) in ATTRIBUTE_FIELDS.items():
            if key in r:clean[-1][key]=field_number(r[key],'dynamic.forecast.history',f'历史第{i+1}条{key}',lo,hi)
        for key in ['pickup_node','task_type']:
            if key in r:
                if not isinstance(r[key],str) or not 1<=len(r[key])<=70:raise ConfigError('dynamic.forecast.history',f'历史第{i+1}条{key}须为有效名称')
                clean[-1][key]=r[key]
    if forecasting['enabled'] and forecasting['history_source']=='upload' and not clean:raise ConfigError('dynamic.forecast.history','请先导入历史订单 JSON 文件')
    forecasting['scenarios']=field_number(f.get('scenarios',4),'dynamic.forecast.scenarios','未来情景数量',2,16,True)
    forecasting['prior_orders']=field_number(f.get('prior_orders',1),'dynamic.forecast.prior_orders','先验订单数',.01,20)
    forecasting['prior_minutes']=field_number(f.get('prior_minutes',15),'dynamic.forecast.prior_minutes','先验观测分钟',1,1440)
    forecasting['spatial_strength']=field_number(f.get('spatial_strength',1),'dynamic.forecast.spatial_strength','位置先验强度',.01,50)
    forecasting['history']=clean
    forecasting['model']=f.get('model','bayesian')
    if forecasting['model'] not in ('bayesian','recent'):raise ConfigError('dynamic.forecast.model','请选择原贝叶斯或近期批次预测模型')
    forecasting['adaptive_intensity'] = f.get('adaptive_intensity', False)
    if not isinstance(forecasting['adaptive_intensity'], bool):
        raise ConfigError('dynamic.forecast.adaptive_intensity', '请选择是否使用强度修正')
    if forecasting['adaptive_intensity'] and forecasting['model'] != 'bayesian':
        raise ConfigError('dynamic.forecast.adaptive_intensity', '强度修正适用于贝叶斯模型')
    forecasting['attribute_mode']=f.get('attribute_mode','observed' if forecasting['model']=='recent' else 'legacy')
    if forecasting['attribute_mode'] not in ('observed','legacy'):raise ConfigError('dynamic.forecast.attribute_mode','请选择按已知任务对齐或保留旧固定属性')
    override=f.get('future_profile',{})
    if not isinstance(override,dict) or any(k not in ATTRIBUTE_FIELDS and k not in ('pickup_node','task_type') for k in override):raise ConfigError('dynamic.forecast.future_profile','未来属性只支持重量、服务时间、时限、取货站和任务类型')
    forecasting['future_profile']={}
    for key,value in override.items():
        if key in ATTRIBUTE_FIELDS:forecasting['future_profile'][key]=field_number(value,'dynamic.forecast.future_profile',key,*ATTRIBUTE_FIELDS[key])
        elif not isinstance(value,str) or not 1<=len(value)<=70:raise ConfigError('dynamic.forecast.future_profile',key+'须为有效名称')
        else:forecasting['future_profile'][key]=value
    forecasting['recent_window']=field_number(f.get('recent_window',14),'dynamic.forecast.recent_window','近期记录日期数',7,28,True)
    coverage=f.get('observed_days')
    if coverage is not None and (not isinstance(coverage,list) or len(coverage)>1000 or any(not isinstance(d,str) or not d.strip() for d in coverage) or any(r['day'] not in coverage for r in clean)):raise ConfigError('dynamic.forecast.observed_days','覆盖日期须包含全部历史记录日期')
    forecasting['observed_days']=coverage
    forecasting['time_semantics']=f.get('time_semantics','task_accept' if forecasting['history_source']=='upload' else 'synthetic')
    if forecasting['time_semantics'] not in ('task_accept','request_created','synthetic'):raise ConfigError('dynamic.forecast.time_semantics','请选择接单任务、客户提出需求或模拟事件时间')
    if not isinstance(f.get('adp_enabled',False),bool):raise ConfigError('dynamic.forecast.adp_enabled','请选择是否启用ADP')
    forecasting['adp_enabled']=f.get('adp_enabled',False)
    variant = f.get('adp_variant', 'legacy')
    if variant not in ('legacy', 'deadline'):
        raise ConfigError('dynamic.forecast.adp_variant', '请选择原版或载重与时限感知 ADP')
    forecasting['adp_variant'] = variant
    if forecasting['adp_enabled'] and variant == 'deadline':
        if forecasting['future_profile']:
            raise ConfigError('dynamic.forecast.future_profile', '载重与时限感知 ADP 使用历史或已知任务属性')
        # Match the frozen training configuration for both ADP and online rollout.
        forecasting.update(attribute_mode='observed', scenarios=16, prior_orders=.1, horizon=15)
    if forecasting['adp_enabled'] and forecasting['adaptive_intensity']:
        raise ConfigError('dynamic.forecast.adp_enabled', '自适应强度需要使用配套训练的 ADP')
    if forecasting['adp_enabled'] and not forecasting['enabled']:raise ConfigError('dynamic.forecast.enabled','请先开启需求学习，再启用ADP对照')
    if forecasting['adp_enabled'] and forecasting['model']!='bayesian':raise ConfigError('dynamic.forecast.adp_enabled','旧ADP模型对应原贝叶斯预测；使用近期预测时请关闭旧ADP对照')
    if forecasting['adp_enabled'] and variant == 'legacy' and (forecasting['attribute_mode']!='legacy' or forecasting['future_profile']):raise ConfigError('dynamic.forecast.adp_enabled','旧ADP按固定8 kg、3分钟属性训练；更改属性后请关闭旧ADP对照')
    if forecasting['adp_enabled'] and forecasting['horizon']!=15:raise ConfigError('dynamic.forecast.horizon','当前ADP模型使用15分钟窗口，请调整为15分钟或关闭ADP')
    hold = field_number(raw.get('dispatch_hold_min', 0), 'dynamic.dispatch_hold_min',
                        '暂缓发车上限（分钟）', 0, 10, True)
    return dict(enabled=True, dispatch_hold_min=hold, count=n, min_gap=low, max_gap=high, seed=seed,demand_profile=profile,arrival_profile=arrival,arrival_weights=arrival_weights,forecast=forecasting)


def calculate_dynamic(model, config, strategy='dynamic', *, replay_orders=None, replay_start_min=0,adp_model=None,adp_observer=None,experiment_observer=None):
    value_model=None
    forecast_config = config.get('forecast', {})
    if strategy == 'adp' and adp_model is None and forecast_config.get('adp_variant') == 'deadline':
        try:
            adp_model = load_deadline_model()
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise ConfigError('dynamic.forecast.adp_variant', '载重与时限感知 ADP 模型不可用') from exc
    domain_models = {
        'recent-observed-capacity-v1': 'recent',
        'bayesian-observed-deadline-v1': 'bayesian',
    }
    metadata = adp_model.get('metadata') if isinstance(adp_model, dict) else None
    experimental_model = domain_models.get(metadata.get('domain')) if isinstance(metadata, dict) else None
    experimental = experimental_model is not None
    if strategy == 'adp':
        default_mode = 'observed' if forecast_config.get('model') == 'recent' else 'legacy'
        model_name = forecast_config.get('model', 'bayesian')
        mode = forecast_config.get('attribute_mode', default_mode)
        required = (experimental_model, 'observed') if experimental else ('bayesian', 'legacy')
        if (model_name, mode) != required or forecast_config.get('future_profile'):
            raise ConfigError('dynamic.forecast.adp_enabled', 'ADP 模型须与训练时使用的预测方法和订单属性匹配')
        if not forecast_config.get('enabled'):
            raise ConfigError('dynamic.forecast.enabled', 'ADP需要开启历史需求学习')
        if forecast_config.get('horizon', 15) != 15:
            raise ConfigError('dynamic.forecast.horizon', '当前ADP模型使用15分钟窗口')
        adaptive = forecast_config.get('adaptive_intensity', False)
        if adaptive != bool(experimental and metadata.get('adaptive_intensity')):
            raise ConfigError('dynamic.forecast.adp_enabled', 'ADP 与强度修正配置不匹配')
        if experimental_model == 'bayesian' and forecast_config.get('scenarios', 4) != metadata.get('scenarios'):
            raise ConfigError('dynamic.forecast.scenarios', '实验 ADP 须使用训练时的情景数量')
        try:
            value_model = validate_adp(adp_model) if adp_model is not None else load_adp()
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise ConfigError('dynamic.forecast.adp_enabled', 'ADP模型不可用，请重新训练或关闭ADP') from exc
    reference=copy.deepcopy(model) if strategy=='dynamic' else None
    graph=evaluate(model);data=model['inputs'];net=data['road_network']
    adj={}
    for e in graph['edges']:
        adj.setdefault(e['from_node'], []).append((e['to_node'],e))
        if e['bidirectional']:adj.setdefault(e['to_node'], []).append((e['from_node'],e))
    trees={};paths={}

    def path(a,b):
        if (a,b) in paths:return paths[a,b]
        if a not in trees:
            best={a:0.};prev={};heap=[(0.,a)]
            while heap:
                d,u=heappop(heap)
                if d>best[u]:continue
                for v,e in adj.get(u,[]):
                    nd=d+e['distance_km']*(1+.7*e['risk'])
                    if nd<best.get(v,float('inf')):
                        best[v]=nd;prev[v]=(u,e);heappush(heap,(nd,v))
            trees[a]=(best,prev)
        best,prev=trees[a]
        if b not in best:return None
        nodes=[b];edges=[];cur=b
        while cur!=a:
            cur,e=prev[cur];nodes.append(cur);edges.append(e)
        result=(best[b],sum(e['travel_time_min'] for e in edges),sum(e['distance_km'] for e in edges),nodes[::-1],[e['edge_id'] for e in edges[::-1]])
        paths[a,b]=result
        return result

    vehicles=data['vehicle_profile']['vehicles'];depots=sorted({v['start_node'] for v in vehicles})
    area=net.get('selection_area')
    candidates=[n['id'] for n in net['nodes'] if n['id'] not in depots and (not area or area['x1']<=n['display_x']<=area['x2'] and area['y1']<=n['display_y']<=area['y2'])]
    if not candidates:raise ConfigError('dynamic.count','选区没有可生成动态需求的道路节点')
    forecast_ids=set(net.get('forecast_candidate_ids',candidates));forecast_map=net.get('forecast_node_map',{})
    candidate_nodes=[n for n in net['nodes'] if n['id'] in forecast_ids]
    forecast_config=config.get('forecast',{});forecaster=None;forecast=None;history=[];prediction_tests=[]
    if forecast_config.get('enabled'):
        history=forecast_config.get('history') or demo_history(candidate_nodes,config)
        if not forecast_config.get('history') and forecast_config.get('attribute_mode','observed' if forecast_config.get('model')=='recent' else 'legacy')=='observed':
            attribute_rng=Random(49979687)
            for record in history:record.update(weight_kg=attribute_rng.choice([5,8,12]),service_time_min=3,deadline_min=net['simulation_assumptions']['deadline_min'])
        for i,r in enumerate(history):
            if r['destination_node'] not in forecast_ids:raise ConfigError('dynamic.forecast.history',f'历史第 {i+1} 条位置不在当前收货区域：{r["destination_node"]}')
        source=forecast_config.get('source_label') or ('导入历史订单' if forecast_config.get('history_source')=='upload' else '独立生成的 30 天模拟历史')
        if forecast_config.get('model')=='recent':forecaster=RecentBatchForecast(candidate_nodes,history,forecast_config.get('horizon',15),source,window=forecast_config.get('recent_window',14),observed_days=forecast_config.get('observed_days'))
        else:
            bayesian_class = AdaptiveDemandForecast if forecast_config.get('adaptive_intensity') else DemandForecast
            forecaster=bayesian_class(candidate_nodes,history,forecast_config.get('horizon',15),source,forecast_config.get('prior_orders',1),forecast_config.get('prior_minutes',15),forecast_config.get('spatial_strength',1))
        forecaster.target_label={'task_accept':'骑手可用接单任务记录，不等同客户下单','request_created':'客户提出需求的事件记录','synthetic':'模拟新增任务事件'}[forecast_config.get('time_semantics','task_accept' if replay_orders is not None else 'synthetic')]
        if isinstance(forecaster, AdaptiveDemandForecast):
            forecaster.observation_start = replay_start_min
        forecast=forecaster.predict(replay_start_min)
        if replay_orders is not None:
            for o in data['orders']:forecaster.observe(forecast_map.get(o['destination_node'],o['destination_node']),replay_start_min)
            forecast=forecaster.predict(replay_start_min)
    forecast_initial=copy.deepcopy(forecast)
    scenarios=forecaster.sample_scenarios(replay_start_min,forecast_config.get('scenarios',4)) if forecaster else []
    if forecast is not None:forecast['scenarios']=copy.deepcopy(scenarios);forecast_initial=copy.deepcopy(forecast)
    rng=Random(config['seed']);releases=[];now=0
    limit=net['simulation_assumptions']['deadline_min']
    if replay_orders is not None:
        if not isinstance(replay_orders,list) or len(replay_orders)+len(data['orders'])>40:raise ConfigError('replay_orders','历史回放每批最多 40 单')
        releases=copy.deepcopy(replay_orders);ids={o['order_id'] for o in data['orders']};nodes={n['id'] for n in net['nodes']}
        for o in releases:
            if o.get('order_id') in ids or o.get('pickup_node') not in depots or o.get('destination_node') not in nodes:raise ConfigError('replay_orders','历史订单编号重复或位置无效')
            ids.add(o['order_id'])
            for key in ('ready_time_min','due_time_min','weight_kg','service_time_min','priority'):field_number(o.get(key),'replay_orders',key,0,1000000)
            if o['ready_time_min']<replay_start_min or o['due_time_min']<o['ready_time_min']:raise ConfigError('replay_orders','历史订单时间无效')
            o['dynamic']=True
        releases.sort(key=lambda o:(o['ready_time_min'],o['order_id']))
    else:
        for i in range(config['count']):
            now+=sample_arrival_gap(rng,config);destination=sample_destination(rng,candidate_nodes,now,config.get('demand_profile','uniform'))
            reachable=[d for d in depots if path(d,destination) is not None]
            depot=min(reachable,key=lambda d:path(d,destination)[0]) if reachable else depots[0]
            releases.append(dict(order_id=f'D{i+1:03}',pickup_node=depot,destination_node=destination,weight_kg=rng.choice([5,8,12]),ready_time_min=now,due_time_min=now+limit,service_time_min=3,priority=rng.choice([1,2,3]),task_type='supply',task_label='动态补给',dynamic=True))
    known={o['order_id']:o for o in data['orders']};jobs=[[] for _ in vehicles]
    attribute_profile=None
    mode=forecast_config.get('attribute_mode','observed' if forecast_config.get('model')=='recent' else 'legacy')
    for r in history+[forecast_config.get('future_profile',{})]:
        if r.get('pickup_node') is not None and r['pickup_node'] not in depots:raise ConfigError('dynamic.forecast.history','历史或未来属性的取货站不在当前配送站中')

    hold_minutes = config.get('dispatch_hold_min', 0)

    def schedule(v,prefix,ids,t,hypothesis=None,*,allow_hold=True):
        out=[];loc=prefix[-1]['destination'] if prefix else v['start_node'];clock=max(t,prefix[-1]['finish'] if prefix else 0)
        for oid in ids:
            o=hypothesis[oid] if hypothesis and oid in hypothesis else known[oid]
            if o['weight_kg']>v['capacity_kg']:return None
            a,b=path(loc,o['pickup_node']),path(o['pickup_node'],o['destination_node'])
            if a is None or b is None:return None
            start=max(clock,o['ready_time_min'])
            duration = a[1] + b[1] + o['service_time_min']
            flexible = hold_minutes and allow_hold and not (hypothesis and oid in hypothesis) and any(
                o['weight_kg'] <= other['capacity_kg'] < v['capacity_kg']
                and path(other['start_node'],o['pickup_node']) is not None for other in vehicles
            )
            if flexible:
                release_limit = o['ready_time_min'] + hold_minutes
                deadline_limit = o['due_time_min'] - duration - 1.
                start = max(start, min(release_limit, deadline_limit))
            pickup=start+a[1];arrival=pickup+b[1];finish=arrival+o['service_time_min']
            if finish>o['due_time_min']+1e-8 or finish-start>v['max_route_time_min']+1e-8:
                if hold_minutes and allow_hold:
                    return schedule(v,prefix,ids,t,hypothesis,allow_hold=False)
                return None
            out.append(dict(id=oid,start=start,pickup=pickup,arrival=arrival,finish=finish,destination=o['destination_node'],a=a,b=b))
            loc=o['destination_node'];clock=finish
        return out

    decisions={}
    def value_features(prefixes,tails,t):return adp_features(prefixes,tails,t,forecast,vehicles,path,depots,known,limit)
    def experiment_features(prefixes, tails, t):
        return adp_features(prefixes, tails, t, forecast, vehicles, path, depots, known, limit, capacity_aware=True,
                            deadline_aware=forecast_config.get('model')=='bayesian')

    def value_estimate(prefixes, tails, t):
        if experimental and not any(scenario['total_orders'] for scenario in scenarios):
            # If every sampled future is empty, exact rollout costs are zero.
            return 0.
        extract = experiment_features if experimental else value_features
        return adp_predict(value_model, extract(prefixes, tails, t))
    def future_delay(prefixes,tails,t):
        if not scenarios:return 0.
        scores=[]
        for scenario in scenarios:
            queues=[list(a+b) for a,b in zip(prefixes,tails)];hypotheses={}
            base=sum(j['arrival']-known[j['id']]['ready_time_min'] for seq in queues for j in seq)
            penalty=scenario['omitted_orders']*limit
            for index,order in enumerate(scenario['orders']):
                request=order['at_min'];target=order['node_id'];oid='__forecast__'+str(index)
                attrs=order.get('task_attributes',dict(weight_kg=8,service_time_min=3,deadline_min=limit,pickup_node=None))
                possible=[attrs['pickup_node']] if attrs.get('pickup_node') else depots
                dep=[(path(d,target),d) for d in possible];dep=[(p,d) for p,d in dep if p is not None]
                if not dep:penalty+=limit;continue
                _,depot=min(dep,key=lambda item:item[0][0])
                hypotheses[oid]=dict(pickup_node=depot,destination_node=target,weight_kg=attrs['weight_kg'],ready_time_min=request,due_time_min=request+attrs['deadline_min'],service_time_min=attrs['service_time_min'])
                def ready(id):return hypotheses[id]['ready_time_min'] if id in hypotheses else known[id]['ready_time_min']
                choices=[]
                for i,v in enumerate(vehicles):
                    locked=[j for j in queues[i] if j['start']<request];remaining=[j for j in queues[i] if j['start']>=request];ids=[j['id'] for j in remaining]
                    old=sum(j['arrival']-ready(j['id']) for j in remaining)
                    for pos in range(len(ids)+1):
                        future=schedule(v,locked,ids[:pos]+[oid]+ids[pos:],request,hypotheses)
                        if future is not None:choices.append((sum(j['arrival']-ready(j['id']) for j in future)-old,i,pos,locked+future))
                if choices:
                    _,i,_,seq=min(choices,key=lambda item:item[:3]);queues[i]=seq
                else:penalty+=limit
            total=sum(j['arrival']-(hypotheses[j['id']]['ready_time_min'] if j['id'] in hypotheses else known[j['id']]['ready_time_min']) for seq in queues for j in seq)
            scores.append(total-base+penalty)
        return sum(scores)/len(scores)

    def relocation_candidates(prefixes, tails, oid, t, budget=240):
        """Try inserting a blocked order after relocating one unstarted task."""
        queue_ids = [[job['id'] for job in tail] for tail in tails]
        attempts = 0
        for source, ids in enumerate(queue_ids):
            if known[oid]['weight_kg'] > vehicles[source]['capacity_kg']:
                continue
            for index, moved in enumerate(ids):
                remaining = ids[:index] + ids[index + 1:]
                for position in range(len(remaining) + 1):
                    if attempts >= budget:
                        return
                    attempts += 1
                    inserted = remaining[:position] + [oid] + remaining[position:]
                    source_tail = schedule(vehicles[source], prefixes[source], inserted, t)
                    if source_tail is None:
                        continue
                    for destination, dest_ids in enumerate(queue_ids):
                        if known[moved]['weight_kg'] > vehicles[destination]['capacity_kg']:
                            continue
                        base = inserted if destination == source else dest_ids
                        for slot in range(len(base) + 1):
                            if attempts >= budget:
                                return
                            attempts += 1
                            relocated = schedule(
                                vehicles[destination], prefixes[destination],
                                base[:slot] + [moved] + base[slot:], t,
                            )
                            if relocated is not None:
                                candidate = list(tails)
                                candidate[source] = source_tail
                                candidate[destination] = relocated
                                yield source, candidate, moved, destination

    def tail_cost(tails, by_wait):
        if by_wait:
            return sum(j['arrival'] - known[j['id']]['ready_time_min'] for seq in tails for j in seq)
        return sum(j['a'][0] + j['b'][0] for seq in tails for j in seq)

    def replan(t):
        nonlocal jobs,scenarios,attribute_profile
        attribute_profile=build_profile(known,history,limit,mode,forecast_config.get('future_profile'))
        if scenarios:scenarios=enrich_scenarios(scenarios,attribute_profile,t,271828)
        if forecast is not None:
            forecast['scenarios']=copy.deepcopy(scenarios)
            forecast['task_attribute_profile']=public_profile(attribute_profile)
        if strategy=='append' and t>replay_start_min:
            assigned={j['id'] for seq in jobs for j in seq}
            for oid in sorted(set(known)-assigned,key=lambda oid:(known[oid]['ready_time_min'],oid)):
                choices=[]
                for i,v in enumerate(vehicles):
                    tail=schedule(v,jobs[i],[oid],t)
                    if tail is not None:choices.append((tail[0]['a'][0]+tail[0]['b'][0],tail[0]['finish'],i,tail))
                if choices:
                    _,_,i,tail=min(choices,key=lambda item:item[:3]);jobs[i].extend(tail)
            return {j['id']:v['vehicle_id'] for v,seq in zip(vehicles,jobs) for j in seq}
        decisions.clear()
        prefixes=[[j for j in seq if j['start']<t] for seq in jobs]
        fixed={j['id'] for seq in prefixes for j in seq};tails=[[] for _ in vehicles]
        ordered=sorted(set(known)-fixed,key=lambda oid:(-known[oid]['priority'],known[oid]['due_time_min'],oid))
        # The selected candidate becomes the exact baseline for the next insertion.
        # Reset on every event: both the scenarios and the locked prefix can change.
        baseline_future = None
        multiplier = (forecast or {}).get('intensity_multiplier', 1.)
        use_exact = (
            strategy == 'adp' and experimental and metadata.get('adaptive_intensity')
            and metadata.get('fallback_on_shift') is True
            and not 2/3 <= multiplier <= 1.5
        )
        for oid in ordered:
            choices=[]
            evaluate_future = future_delay if strategy == 'predictive' or use_exact else value_estimate
            use_future = strategy in ('predictive', 'adp') and t > replay_start_min
            if use_future and baseline_future is None:
                baseline_future = evaluate_future(prefixes, tails, t)
            for i,v in enumerate(vehicles):
                ids=[j['id'] for j in tails[i]];old=sum(j['a'][0]+j['b'][0] for j in tails[i])
                for pos in range(len(ids)+1):
                    tail=schedule(v,prefixes[i],ids[:pos]+[oid]+ids[pos:],t)
                    if tail is not None:
                        cost=sum(j['a'][0]+j['b'][0] for j in tail)-old
                        score=cost
                        future_change=0.
                        if strategy in ('predictive','response','adp') and t>replay_start_min:
                            if use_future:
                                test_tails = list(tails)
                                test_tails[i] = tail
                                candidate_future = evaluate_future(prefixes, test_tails, t)
                                future_change = candidate_future - baseline_future
                            old_wait=sum(j['arrival']-known[j['id']]['ready_time_min'] for j in tails[i]);score=sum(j['arrival']-known[j['id']]['ready_time_min'] for j in tail)-old_wait+future_change
                        if adp_observer is not None and forecaster and t>replay_start_min and oid==ordered[-1] and i==0 and pos in {0,len(ids)//2,len(ids)}:
                            test_tails=list(tails);test_tails[i]=tail
                            adp_observer(dict(x=value_features(prefixes,test_tails,t),target=future_delay(prefixes,test_tails,t),at_min=t))
                        if experiment_observer is not None and forecaster and t > replay_start_min:
                            test_tails = list(tails)
                            test_tails[i] = tail
                            experiment_observer(dict(
                                x=experiment_features(prefixes, test_tails, t),
                                target=future_delay(prefixes, test_tails, t),
                                at_min=t, order_id=oid, vehicle_id=v['vehicle_id'],
                            ))
                        choices.append((score,tail[-1]['finish'],i,pos,tail,cost,future_change,candidate_future if use_future else None))
            if choices:
                score,_,i,pos,tail,cost,future_change,baseline_future=min(choices,key=lambda item:item[:4]);tails[i]=tail
                decisions[oid]=dict(feasible_insertions=len(choices),feasible_vehicles=len({c[2] for c in choices}),extra_risk_cost=round(cost,4),insertion_position=pos+1,reason='满足载重、道路可达及任务完成时限；在当前已排任务上选择新增风险加权成本最小的可行插入位置，同成本优先较早完成。')
                if strategy=='response':decisions[oid]['reason']='在可行位置中选择已知订单总送达等待增量最小的位置。'
                if strategy=='predictive':decisions[oid].update(forecast_delay_change_min=round(future_change,4),lookahead_score_min=round(score,4),reason='在可行插入中，同时评估已知订单总送达等待时间和预测窗口内后续插单等待成本的变化；已出发任务保持不变。')
                if strategy=='adp' and use_exact:
                    decisions[oid].update(
                        forecast_delay_change_min=round(future_change,4),
                        lookahead_score_min=round(score,4),
                        reason='近期来单强度偏离历史，本轮使用在线情景试算。',
                    )
                elif strategy=='adp':decisions[oid].update(estimated_future_change_min=round(future_change,4),lookahead_score_min=round(score,4),value_model=value_model['version'],reason='以当前等待增量加上离线学习的后续成本变化选择可行位置；已出发任务保持不变。')
            elif t > replay_start_min:
                # Rank feasible repairs by the immediate objective, then apply
                # expensive lookahead to at most four finalists.
                by_wait = strategy in ('response', 'predictive', 'adp')
                current_cost = tail_cost(tails, by_wait)
                shortlist = sorted(
                    relocation_candidates(prefixes, tails, oid, t),
                    key=lambda repair: tail_cost(repair[1], by_wait),
                )[:4]
                best = None
                for source, candidate, moved, destination in shortlist:
                    future = evaluate_future(prefixes, candidate, t) if use_future else None
                    score = tail_cost(candidate, by_wait) - current_cost
                    if use_future:
                        score += future - baseline_future
                    if best is None or score < best[0]:
                        best = score, source, candidate, moved, destination, future
                if best is not None:
                    score, source, tails, moved, destination, baseline_future = best
                    decisions[oid] = dict(
                        relocation=True, moved_order_id=moved,
                        moved_to_vehicle_id=vehicles[destination]['vehicle_id'],
                        insertion_position=next(i for i, job in enumerate(tails[source], 1) if job['id'] == oid),
                        reason=f"直接插单没有可行位置。调整未出发订单 {moved} 后安排了本单。",
                    )
        jobs=[a+b for a,b in zip(prefixes,tails)]
        return {j['id']:v['vehicle_id'] for v,seq in zip(vehicles,jobs) for j in seq}

    def route_view():
        result=[]
        for v,seq in zip(vehicles,jobs):
            nodes=[v['start_node']];roads=[]
            for j in seq:
                for part in (j['a'],j['b']):nodes.extend(part[3][1:]);roads.extend(part[4])
            result.append(dict(vehicle_id=v['vehicle_id'],path_nodes=nodes,road_ids=roads))
        return result

    assignment=replan(replay_start_min);initial_routes=route_view();events=[]
    if forecast is not None:forecast_initial=copy.deepcopy(forecast)
    for o in releases:
        prediction=None
        if forecaster:
            prediction=forecaster.score_location(forecast,forecast_map.get(o['destination_node'],o['destination_node']));prediction.update(origin_min=forecast['at_min'],at_min=o['ready_time_min'],expected_orders=forecast['expected_orders'],horizon_min=forecast['horizon_min'],scored=o['ready_time_min']<=forecast['at_min']+forecast['horizon_min']);prediction_tests.append(prediction)
            forecaster.observe(forecast_map.get(o['destination_node'],o['destination_node']),o['ready_time_min']);forecast=forecaster.predict(o['ready_time_min'])
            scenarios=forecaster.sample_scenarios(o['ready_time_min'],forecast_config.get('scenarios',4));forecast['scenarios']=copy.deepcopy(scenarios)
        t=o['ready_time_min'];previous=assignment;locked=sorted(j['id'] for seq in jobs for j in seq if j['start']<t);known[o['order_id']]=o;assignment=replan(t)
        decision=decisions.get(o['order_id']) if strategy in ('dynamic','predictive','adp','response') and assignment.get(o['order_id']) else None
        events.append(dict(at_min=t,order_id=o['order_id'],node_id=o['destination_node'],vehicle_id=assignment.get(o['order_id']),locked_orders=locked,reassigned=[dict(order_id=k,before=previous.get(k),after=assignment.get(k)) for k in sorted(set(previous)|set(assignment)) if k!=o['order_id'] and previous.get(k)!=assignment.get(k)],pending=sorted(set(known)-set(assignment)),routes=route_view(),decision=decision,reason=decision['reason'] if decision else ('保留原队列，将新任务追加至可行车辆队尾。' if assignment.get(o['order_id']) else '当前找不到同时满足载重、道路可达和完成时限的安排，保留为待处理。')))
        if forecaster:events[-1].update(forecast=copy.deepcopy(forecast),prediction_test=prediction)
    routes=[]
    for v,seq in zip(vehicles,jobs):
        legs=[];stops=[];nodes=[v['start_node']];roads=[];cost=distance=load=0.
        for j in seq:
            o=known[j['id']]
            for oid,dep,arr,part in [('pickup:'+j['id'],j['start'],j['pickup'],j['a']),(j['id'],j['pickup'],j['arrival'],j['b'])]:
                c,_,d,ns,es=part;cost+=c;distance+=d;nodes.extend(ns[1:]);roads.extend(es)
                if es or oid==j['id']:legs.append(dict(order_id=oid,departure_min=dep,arrival_min=arr,path_nodes=ns,road_ids=es))
            load=max(load,o['weight_kg'])
            stops.append(dict(order_id=j['id'],node_id=j['destination'],arrival_min=j['arrival'],service_start_min=j['arrival'],finish_min=j['finish'],due_min=o['due_time_min'],late=False))
        routes.append(dict(vehicle_id=v['vehicle_id'],orders=[j['id'] for j in seq],stops=stops,path_nodes=nodes,road_ids=roads,legs=legs,distance_km=round(distance,4),risk_weighted_cost=round(cost,4),load_kg=load,route_time_min=round(seq[-1]['finish'],3) if seq else 0,constraint_violations=[]))
    pending=sorted(set(known)-set(assignment))
    metric=dict(total_distance_km=round(sum(r['distance_km'] for r in routes),3),risk_weighted_cost=round(sum(r['risk_weighted_cost'] for r in routes),3),vehicles_used=sum(bool(r['orders']) for r in routes),constraint_violations=0,feasible=not pending)
    p=dict(schema_version='1.0',status='SUCCESS',algorithm='DVRP rolling horizon · depot pickup + feasible insertion',seed=config['seed'],iterations=0,completed_iterations=0,now_min=0,objective=metric,baseline=dict(metric),vehicles=routes,unassigned_orders=pending,constraint_check=dict(capacity_violations=0,time_window_violations=0,route_time_violations=0,forbidden_edges_used=0,duplicate_orders=0),optimization_trace=[],baseline_vehicles=[],fallback_request=None,data_status='REAL_OSM_GEOMETRY_SIMULATED_OPERATIONS',dynamic_events=events,dynamic_config=config)
    p['dynamic_initial_routes']=initial_routes
    p['strategy']=strategy
    if strategy=='predictive':p['algorithm']='DVRP historical demand forecast + stochastic insertion lookahead'
    elif strategy=='adp':
        p['algorithm']='DVRP ADP · offline rollout post-decision linear value approximation'
        p['adp']=dict(version=value_model['version'],variant='deadline' if experimental_model=='bayesian' else 'recent' if experimental else 'legacy',training_samples=value_model['samples'],metadata=value_model.get('metadata',{}),objective='当前已知订单总等待增量 + 学习得到的后续成本估计增量；单位为分钟。')
    elif strategy=='response':p['algorithm']='DVRP arrival-wait insertion without forecast (ablation)'
    elif strategy=='append':p['algorithm']='DVRP fixed queues + feasible append'
    if forecaster:
        for test in prediction_tests:test['actual_orders']=sum(test['origin_min']<o['ready_time_min']<=test['origin_min']+test['horizon_min'] for o in releases)
        scored=[test for test in prediction_tests if test['scored']]
        p['forecast']=dict(initial=forecast_initial,history=history,model='Gamma–Poisson 数量预测 + Dirichlet 区域预测；订单和无订单观测时间均在线更新',training_records=len(history),training_days=forecaster.days,source=forecaster.source,tests=prediction_tests,evaluation=dict(scored_orders=len(scored),top_zone_hit_rate=round(100*sum(t['top_zone_hit'] for t in scored)/len(scored),2) if scored else None,mean_log_loss=round(sum(t['log_loss'] for t in scored)/len(scored),4) if scored else None,uniform_log_loss=round(sum(t['uniform_log_loss'] for t in scored)/len(scored),4) if scored else None,count_mae=round(sum(abs(t['actual_orders']-t['expected_orders']) for t in prediction_tests)/len(prediction_tests),4)),objective='当前总送达等待增量 + 后验情景平均未来等待成本增量，均以分钟计、权重均为 1。情景联合抽样数量、时刻和位置，每情景最多试插前 8 笔；遗漏或无法安排的假设订单每笔计配送时限分钟，并公开遗漏数量。代表载重 8 kg、服务 3 分钟。未来假设订单只在评分副本中试插，不进入真实路线。')
    if forecaster:
        p['forecast']['target']=forecaster.target_label
        p['forecast']['task_attribute_profile']=public_profile(attribute_profile)
        profile=attribute_profile['representative']
        p['forecast']['objective']=p['forecast']['objective'].replace('代表载重 8 kg、服务 3 分钟。',f"未来属性来源：{attribute_profile['source']}；代表重量{profile['weight_kg']:g} kg、服务{profile['service_time_min']:g}分钟、释放后时限{profile['deadline_min']:g}分钟。")
    if forecaster and forecast_config.get('adaptive_intensity'):
        p['forecast']['model'] += '；用上一个完整时段的来单偏差修正当前强度'
    if forecaster and forecast_config.get('model')=='recent':
        p['forecast']['model']='近期加权批次预测：先估计出现概率，再估计有记录时的数量；保留历史批次的时刻与位置关联'
        p['forecast']['target']=forecaster.target_label
        p['forecast']['coverage']='按声明覆盖日期估计零记录窗口' if forecaster.coverage_declared else '按历史有记录日期估计；未声明其他日期的覆盖情况'
    stops=[s for r in routes for s in r['stops']]
    by_stop={s['order_id']:s for s in stops}
    waits=[by_stop[oid]['arrival_min']-o['ready_time_min'] for oid,o in known.items() if oid in by_stop]
    responses=[next(j['start'] for seq in jobs for j in seq if j['id']==o['order_id'])-o['ready_time_min'] for o in releases if o['order_id'] in by_stop]
    p['evaluation']=dict(total_orders=len(known),delivered=len(stops),pending=len(pending),on_time_rate=round(100*sum(s['finish_min']<=s['due_min']+1e-8 for s in stops)/len(known),2),total_distance_km=metric['total_distance_km'],mean_delivery_min=round(sum(waits)/len(waits),2) if waits else None,mean_dynamic_response_min=round(sum(responses)/len(responses),2) if responses else None)
    if reference is not None:
        baseline=calculate_dynamic(copy.deepcopy(reference),config,'append',replay_orders=replay_orders,replay_start_min=replay_start_min)
        p['comparison']=dict(baseline_plan=baseline,baseline=baseline['evaluation'],optimized=p['evaluation'],method='相同初始任务、车辆、地图、随机种子及新增订单序列；两方案使用相同初始排程、单单取货与约束。基准保留队列并选择可行队尾追加；动态方案重排未出发任务。按时率以全部订单为分母；等待为已分配送达时间减到达时间；动态响应为已分配新订单出发取货时间减到达时间。未分配订单不计入两项均值，另列待处理数。启发式算法不保证动态方案更优。')
        if forecaster:
            predictive=calculate_dynamic(copy.deepcopy(reference),config,'predictive',replay_orders=replay_orders,replay_start_min=replay_start_min)
            response=calculate_dynamic(copy.deepcopy(reference),config,'response',replay_orders=replay_orders,replay_start_min=replay_start_min)
            p['comparison'].update(predictive_plan=predictive,predictive=predictive['evaluation'],response_plan=response,response=response['evaluation'])
            if forecast_config.get('adp_enabled'):
                adp=calculate_dynamic(copy.deepcopy(reference),config,'adp',replay_orders=replay_orders,replay_start_min=replay_start_min,adp_model=adp_model)
                p['comparison'].update(adp_plan=adp,adp=adp['evaluation'])
            p['comparison']['method']='三方案共享相同初始任务、车辆和新增订单序列。固定队列与动态重排沿用原规则；预测方案另外使用独立历史和已到达订单，共享相同初始排程，订单到达后启用预测辅助插入。'+p['forecast']['objective']
    data['orders'].extend(releases);model['plan']=p
    return p
