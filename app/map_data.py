"""Validated local road graphs, normalized to a WGS84 map extent."""
from __future__ import annotations
import copy
import math


class MapError(ValueError):
    pass


def finite(value, label, low=None, high=None):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise MapError(label + "必须是有限数值")
    if low is not None and value < low or high is not None and value > high:
        raise MapError(label + "超出允许范围")
    return float(value)


def label(value, name, default=None):
    if value is None: value = default
    if not isinstance(value, str) or not value.strip() or len(value) > 120:
        raise MapError(name + "必须为 1–120 字符文本")
    return value.strip()


def bounds(value):
    if not isinstance(value, dict): raise MapError("地图必须提供 bounds 经纬度范围")
    b = {k: finite(value.get(k), k, -180 if k in ('west','east') else -90, 180 if k in ('west','east') else 90) for k in ('west','south','east','north')}
    if b['east'] <= b['west'] or b['north'] <= b['south']:
        raise MapError("地图范围必须满足 west < east、south < north；暂不支持跨日界线")
    return b


def coordinate(value, name='坐标'):
    if not isinstance(value, (list, tuple)) or len(value) < 2: raise MapError(name + "必须为 [经度,纬度]")
    return [finite(value[0], name+'经度', -180, 180), finite(value[1], name+'纬度', -90, 90)]


def project(lon, lat, extent):
    return [round((lon-extent['west'])/(extent['east']-extent['west'])*1000, 5), round((extent['north']-lat)/(extent['north']-extent['south'])*700, 5)]


def distance(a, b):
    lat1,lat2=math.radians(a[1]),math.radians(b[1]); dl=math.radians(b[0]-a[0]); dp=lat2-lat1
    h=math.sin(dp/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin(dl/2)**2
    return 6371.0088*2*math.atan2(math.sqrt(h),math.sqrt(max(0,1-h)))


def _reachable(starts, adjacency):
    """Return nodes reachable from one or more starts without recursion."""
    seen=set(starts);pending=list(seen)
    while pending:
        for nxt in adjacency[pending.pop()]-seen:
            seen.add(nxt);pending.append(nxt)
    return seen


def _geojson(data):
    if not isinstance(data,dict) or data.get('type')!='FeatureCollection' or not isinstance(data.get('features'),list):
        raise MapError('GeoJSON 必须为 WGS84 FeatureCollection，含 Point 和 LineString')
    crs=data.get('crs')
    if crs and '4326' not in str(crs) and 'CRS84' not in str(crs):
        raise MapError('GeoJSON 请先转换为 WGS84 / EPSG:4326')
    nodes=[]; roads=[]; ids={}; points={}
    def add_node(nid, c, name=None, typ='junction'):
        nid=label(nid,'节点编号')
        if nid in ids:
            old=ids[nid]
            if abs(old['lon']-c[0])>1e-6 or abs(old['lat']-c[1])>1e-6: raise MapError('同一节点编号坐标冲突：'+nid)
            return nid
        n=dict(id=nid,name=name or nid,lon=c[0],lat=c[1],type=typ)
        ids[nid]=n;nodes.append(n);points[(round(c[0],6),round(c[1],6))]=nid
        return nid
    for i,f in enumerate(data['features']):
        if not isinstance(f,dict): raise MapError('GeoJSON feature 必须为对象')
        g=f.get('geometry');p=f.get('properties')
        if g is None:g={}
        if p is None:p={}
        if not isinstance(g,dict): raise MapError('GeoJSON geometry 必须为对象')
        if not isinstance(p,dict): raise MapError('GeoJSON properties 必须为对象')
        if g.get('type')=='Point':
            c=coordinate(g.get('coordinates'));add_node(p.get('id',p.get('node_id',f.get('id',f'N{i+1}'))),c,p.get('name'),p.get('type','junction'))
        elif g.get('type')!='LineString': raise MapError('仅支持 Point 和 LineString；多部件道路请先拆分')
    for i,f in enumerate(data['features']):
        g=f.get('geometry') or {};p=f.get('properties') or {}
        if g.get('type')!='LineString':continue
        coords=g.get('coordinates')
        if not isinstance(coords,list) or len(coords)<2: raise MapError('LineString 至少需要两个坐标')
        coords=[coordinate(c) for c in coords]
        ends=[]
        for key,c in [('from',coords[0]),('to',coords[-1])]:
            known=points.get((round(c[0],6),round(c[1],6)))
            ends.append(add_node(p.get(key) or known or f'N{len(nodes)+1}',c))
        roads.append(dict(id=p.get('id',p.get('road_id',f.get('id',f'R{i+1}'))),name=p.get('name',f'道路 {i+1}'),**{'from':ends[0],'to':ends[1]},coordinates=coords,
                          status=p.get('status','unknown'),directed=p.get('directed',False),**({'length_km':p['length_km']} if 'length_km' in p else {})))
    return dict(nodes=nodes,roads=roads)


def prepare_network(body, extent=None, existing=None, allow_empty=False):
    fmt=body.get('format','network');data=body.get('data',body)
    if fmt=='geojson': data=_geojson(data)
    elif fmt!='network': raise MapError('地图格式必须为 network 或 geojson')
    if not isinstance(data,dict): raise MapError('地图数据必须为对象')
    raw_nodes=data.get('nodes');raw_roads=data.get('roads')
    if not isinstance(raw_nodes,list) or not isinstance(raw_roads,list): raise MapError('地图需要 nodes 和 roads 数组')
    if len(raw_nodes)>2000 or len(raw_roads)>5000: raise MapError('地图最多支持 2000 个节点与 5000 条道路')
    if not raw_nodes and not allow_empty: raise MapError('路网至少需要一个节点')
    ns=[]; node_by={};warnings=[]
    for i,n in enumerate(raw_nodes):
        if not isinstance(n,dict): raise MapError(f'节点第 {i+1} 行必须为对象')
        nid=label(n.get('id'),f'节点第 {i+1} 行 id')
        if nid in node_by: raise MapError('重复节点编号：'+nid)
        lon,lat=coordinate([n.get('lon'),n.get('lat')],f'节点 {nid}')
        typ=n.get('type','junction')
        if typ not in ('junction','depot','delivery','charging'): raise MapError('节点类型无效：'+nid)
        item=dict(id=nid,name=label(n.get('name'),'节点名称',nid),lon=lon,lat=lat,type=typ)
        ns.append(item);node_by[nid]=item
    if extent is None:
        extent=body.get('bounds',data.get('bounds'))
    if extent is None:
        if not ns: raise MapError('空路网需要地图范围')
        lons=[n['lon'] for n in ns];lats=[n['lat'] for n in ns]
        dx=max(max(lons)-min(lons),.001)*.07;dy=max(max(lats)-min(lats),.001)*.07
        extent=dict(west=max(-180,min(lons)-dx),east=min(180,max(lons)+dx),south=max(-90,min(lats)-dy),north=min(90,max(lats)+dy))
    extent=bounds(extent)
    for n in ns:
        if not (extent['west']<=n['lon']<=extent['east'] and extent['south']<=n['lat']<=extent['north']): raise MapError('节点位于地图范围外：'+n['id'])
        n['x'],n['y']=project(n['lon'],n['lat'],extent)
    rs=[];road_ids=set();point_count=0;old_by={r['id']:r for r in (existing or {}).get('roads',[])}
    for i,r in enumerate(raw_roads):
        if not isinstance(r,dict): raise MapError(f'道路第 {i+1} 行必须为对象')
        rid=label(r.get('id'),f'道路第 {i+1} 行 id')
        if rid in road_ids:raise MapError('重复道路编号：'+rid)
        road_ids.add(rid)
        a=label(r.get('from'),'道路起点');b=label(r.get('to'),'道路终点')
        if a not in node_by or b not in node_by:raise MapError('道路 '+rid+' 的起终点节点不存在')
        if a==b:raise MapError('道路 '+rid+' 起点与终点不能相同')
        ca=[node_by[a]['lon'],node_by[a]['lat']];cb=[node_by[b]['lon'],node_by[b]['lat']]
        coords=r.get('coordinates',[ca,cb])
        if not isinstance(coords,list) or len(coords)<2 or len(coords)>10000:raise MapError('道路 '+rid+' 坐标数必须为 2–10000')
        coords=[coordinate(c,'道路 '+rid) for c in coords];point_count+=len(coords)
        if point_count>100000:raise MapError('路网坐标总数超过 100000')
        if distance(coords[0],ca)>.02 or distance(coords[-1],cb)>.02:raise MapError('道路 '+rid+' 几何起终点与节点相差超过 20 米')
        for c in coords:
            if not (extent['west']<=c[0]<=extent['east'] and extent['south']<=c[1]<=extent['north']):raise MapError('道路 '+rid+' 位于地图范围外')
        computed=sum(distance(coords[j-1],coords[j]) for j in range(1,len(coords)))
        length=finite(r.get('length_km',computed),'道路长度',.000001,10000)
        if computed>0 and abs(length-computed)/computed>.5:
            warnings.append(f'道路 {rid} 填写长度 {length:.4f} km，按折线坐标约 {computed:.4f} km；请核对实测里程或补全弯曲折线，否则可能影响选路与 ETA')
        directed=r.get('directed',False)
        if not isinstance(directed,bool):raise MapError('道路 directed 必须为布尔值')
        old=old_by.get(rid,{})
        status=r.get('operational_status',r.get('status',old.get('operational_status','unknown')))
        if status not in ('unknown','passable','blocked'):raise MapError('道路状态无效：'+rid)
        reason=label(r.get('operational_reason',r.get('reason')),'道路原因','人工标注通行状态；尚需核验道路条件')
        item=dict(id=rid,**{'from':a,'to':b},name=label(r.get('name'),'道路名称',rid),length_km=round(length,6),slope=finite(r.get('slope',0),'道路坡度',-100,100),
                  directed=directed,status=status,operational_status=status,reason=reason,operational_reason=reason,coordinates=coords,geometry=[project(*c,extent) for c in coords],weather=copy.deepcopy(old.get('weather',{})))
        rs.append(item)
    if ns:
        undirected={n['id']:set() for n in ns}
        forward={n['id']:set() for n in ns}
        reverse={n['id']:set() for n in ns}
        for r in rs:
            a,b=r['from'],r['to']
            undirected[a].add(b);undirected[b].add(a)
            forward[a].add(b);reverse[b].add(a)
            if not r['directed']:
                forward[b].add(a);reverse[a].add(b)
        unseen=set(undirected);components=[]
        while unseen:
            group=_reachable([min(unseen)],undirected)
            components.append(group);unseen-=group
        if len(components)>1:
            examples='、'.join(sorted(min(group) for group in components[:4]))
            warnings.append(f'路网含 {len(components)} 个不连通分区（如节点 {examples}）；请连接跨区道路，或确认这些区域本就独立')
        if any(r['directed'] for r in rs):
            for group in components:
                start=min(group)
                outgoing=_reachable([start],forward)
                incoming=_reachable([start],reverse)
                if not group<=outgoing:
                    other=min(group-outgoing)
                    warnings.append(f'按单行方向，节点 {start} 无法到达 {other}；请核对道路方向或补充连接道路')
                    break
                if not group<=incoming:
                    other=min(group-incoming)
                    warnings.append(f'按单行方向，节点 {other} 无法返回 {start}；请核对道路方向或补充返程道路')
                    break
            depots={n['id'] for n in ns if n['type']=='depot'}
            deliveries={n['id'] for n in ns if n['type']=='delivery'}
            if depots and deliveries:
                outward=deliveries-_reachable(depots,forward)
                if outward:
                    examples='、'.join(sorted(outward)[:5])
                    warnings.append(f'按道路方向，从任一配送站都无法到达 {len(outward)} 个配送点（{examples}）；请核对单行方向或补充道路')
                returning=deliveries-_reachable(depots,reverse)
                if returning:
                    examples='、'.join(sorted(returning)[:5])
                    warnings.append(f'按道路方向，{len(returning)} 个配送点（{examples}）无法返回任一配送站；若车辆需要返程，请补充可通行道路')
    warnings.append('线条交叉不会自动建立连接；交叉口需拆分道路并共用节点')
    return dict(nodes=ns,roads=rs,bounds=extent,warnings=warnings,node_count=len(ns),road_count=len(rs),crs='EPSG:4326')
