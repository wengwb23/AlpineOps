"""Attach user coordinates via explicit simulated access links; split OSM edges."""
import copy,math
from map_data import distance
from dynamic_dispatch import ConfigError,field_number

def attach_points(region,points):
    if points is None:return region
    if not isinstance(points,list) or len(points)>60:raise ConfigError('custom_points','最多保留 60 个自定义位置')
    region=copy.deepcopy(region);ids={n['id'] for n in region['nodes']};projection=region['projection'];west,south,east,north=region['region']['bounds']
    def project(lon,lat):
        return [projection['offset_x']+(math.radians(lon)-projection['mercator_left'])*projection['scale'],projection['offset_y']+(projection['mercator_top']-math.log(math.tan(math.pi/4+math.radians(lat)/2)))*projection['scale']]
    def unproject(x,y):
        return [math.degrees(projection['mercator_left']+(x-projection['offset_x'])/projection['scale']),math.degrees(2*math.atan(math.exp(projection['mercator_top']-(y-projection['offset_y'])/projection['scale']))-math.pi/2)]
    for i,p in enumerate(points):
        if not isinstance(p,dict):raise ConfigError('custom_points','自定义位置格式错误')
        id=p.get('id')
        if not isinstance(id,str) or not id.startswith('USER-') or not id[5:].isdigit() or len(id)>30 or id in ids:raise ConfigError('custom_points','自定义位置编号无效或重复')
        lon=field_number(p.get('lon'),'custom_points','经度',west,east);lat=field_number(p.get('lat'),'custom_points','纬度',south,north)
        name=p.get('name') or '自定义位置 '+str(i+1)
        if not isinstance(name,str) or len(name)>70:raise ConfigError('custom_points','位置名称最多 70 字')
        x,y=project(lon,lat);best=None
        for j,e in enumerate(region['edges']):
            if e.get('simulated_access'):continue
            geom=e['display_geometry']
            for k,(a,b) in enumerate(zip(geom,geom[1:])):
                dx,dy=b[0]-a[0],b[1]-a[1];length=dx*dx+dy*dy
                t=max(0,min(1,((x-a[0])*dx+(y-a[1])*dy)/length)) if length else 0
                q=[a[0]+t*dx,a[1]+t*dy];d=(x-q[0])**2+(y-q[1])**2
                if best is None or d<best[0]:best=(d,j,k,t,q)
        if best is None:raise ConfigError('custom_points','没有可接入道路')
        _,j,k,t,q=best;e=region['edges'][j];coords=e['coordinates'];geom=e['display_geometry'];qc=unproject(*q)
        if k==0 and t<1e-9:anchor=e['from_node'];qc=coords[0];q=geom[0]
        elif k==len(geom)-2 and t>1-1e-9:anchor=e['to_node'];qc=coords[-1];q=geom[-1]
        else:
            anchor='ACCESS-'+id;region['nodes'].append(dict(id=anchor,name='模拟接驳入口',type='junction',lon=qc[0],lat=qc[1],display_x=q[0],display_y=q[1]))
            pieces=[]
            for suffix,a,b,cs,gs in [('a',e['from_node'],anchor,coords[:k+1]+[qc],geom[:k+1]+[q]),('b',anchor,e['to_node'],[qc]+coords[k+1:],[q]+geom[k+1:])]:
                part=copy.deepcopy(e);part.update(edge_id=e['edge_id']+'-'+id+suffix,from_node=a,to_node=b,coordinates=cs,display_geometry=gs,distance_km=max(.000001,sum(distance(a,b) for a,b in zip(cs,cs[1:]))));pieces.append(part)
            region['edges'][j:j+1]=pieces
        km=distance([lon,lat],qc)
        region['nodes'].append(dict(id=id,name=name,type='junction',lon=lon,lat=lat,display_x=x,display_y=y,custom=True,access_distance_km=km))
        region['edges'].append(dict(edge_id='LINK-'+id,from_node=id,to_node=anchor,bidirectional=True,distance_km=max(km,.000001),coordinates=[[lon,lat],qc],display_geometry=[[x,y],q],name='模拟接驳（非真实道路）',simulated_access=True,osm_way_id=None,osm_tags={}))
        ids.add(id)
    return region
