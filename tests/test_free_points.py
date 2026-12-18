import unittest,copy
from test_snowline import backend
from geo_scenarios import load_region,create_bundle
from free_points import attach_points
from dynamic_dispatch import ConfigError
from snowline import calculate_plan

class FreePointsTest(unittest.TestCase):
    def test_interior_split_and_delivery(self):
        region=load_region('kanas');original=copy.deepcopy(region)
        edge=max(region['edges'],key=lambda e:e['distance_km'])
        a,b=edge['coordinates'][0:2]
        points=[dict(id='USER-1',name='新仓库',lon=(a[0]+b[0])/2+.00002,lat=(a[1]+b[1])/2),dict(id='USER-2',name='新收货点',lon=(a[0]+b[0])/2,lat=(a[1]+b[1])/2+.00002)]
        out=attach_points(region,points)
        self.assertEqual(region,original)
        self.assertTrue(all(any(n['id']==p['id'] and n['lon']==p['lon'] and n['lat']==p['lat'] for n in out['nodes']) for p in points))
        self.assertEqual(sum(bool(e.get('simulated_access')) for e in out['edges']),2)
        for e in out['edges']:
            if e.get('osm_way_id')==edge['osm_way_id']:self.assertEqual(e['bidirectional'],edge['bidirectional'])
        data,_=create_bundle(dict(region_id='kanas',custom_points=points,depot_nodes=['USER-1'],tasks=[dict(node_id='USER-2',task_type='meal')],vehicle_count=1))
        p=calculate_plan(dict(inputs=data,now_min=0,max_age_min=600))
        self.assertEqual(p['status'],'SUCCESS')
        self.assertTrue(any(id.startswith('LINK-') for id in p['vehicles'][0]['road_ids']))
    def test_outside_map_is_rejected(self):
        with self.assertRaises(ConfigError):attach_points(load_region('lhasa'),[dict(id='USER-1',lon=0,lat=0)])

    def test_long_access_is_allowed(self):
        region=dict(region=dict(bounds=[0,0,1,1]),projection=dict(offset_x=0,offset_y=0,mercator_left=0,mercator_top=0,scale=1),nodes=[dict(id='A'),dict(id='B')],edges=[dict(edge_id='road',from_node='A',to_node='B',bidirectional=False,coordinates=[[0,0],[1,0]],display_geometry=[[0,0],[.017453292519943295,0]])])
        out=attach_points(region,[dict(id='USER-16',name='自定义位置 16',lon=.5,lat=.023)])
        node=next(n for n in out['nodes'] if n['id']=='USER-16')
        self.assertGreater(node['access_distance_km'],2.5)
        link=next(e for e in out['edges'] if e['edge_id']=='LINK-USER-16')
        self.assertAlmostEqual(link['distance_km'],node['access_distance_km'])
        self.assertTrue(link['simulated_access'])

if __name__=='__main__':unittest.main()
