import copy,hashlib,tempfile,unittest
from pathlib import Path
from test_snowline import backend
import snowline
from geo_scenarios import load_region,defaults,create_bundle

class RealGeographyTest(unittest.TestCase):
    def test_sources_and_real_geometry_are_traceable(self):
        root=Path(__file__).resolve().parents[1]
        for rid in ('kanas','lhasa'):
            d=load_region(rid);nodes={n['id']:n for n in d['nodes']}
            self.assertEqual(hashlib.sha256((root/d['source']['raw_file']).read_bytes()).hexdigest(),d['source']['sha256'])
            self.assertEqual(d['source']['license'],'ODbL 1.0')
            self.assertEqual(len({e['edge_id'] for e in d['edges']}),len(d['edges']))
            for e in d['edges']:
                a,b=nodes[e['from_node']],nodes[e['to_node']]
                self.assertEqual(e['coordinates'][0],[a['lon'],a['lat']])
                self.assertEqual(e['coordinates'][-1],[b['lon'],b['lat']])
                self.assertGreater(e['distance_km'],0)
        self.assertTrue(any(not e['bidirectional'] for e in load_region('lhasa')['edges']))

    def test_both_real_regions_produce_feasible_plans(self):
        for rid in ('kanas','lhasa'):
            with self.subTest(region=rid):
                data,d=create_bundle(dict(region_id=rid,**defaults(load_region(rid))))
                p=snowline.calculate_plan(dict(inputs=data,now_min=0,max_age_min=600))
                self.assertEqual(p['status'],'SUCCESS')
                self.assertEqual(sum(len(r['orders']) for r in p['vehicles']),18)
                self.assertEqual(p['constraint_check']['forbidden_edges_used'],0)
                self.assertEqual(len(data['road_network']['nodes']),len(d['nodes']))

    def test_task_types_and_user_parameters_are_applied(self):
        config=dict(region_id='kanas',**defaults(load_region('kanas')))
        config['tasks']=config['tasks'][:3]
        for task,kind in zip(config['tasks'],('supply','meal','emergency')):task['task_type']=kind
        config.update(speed_kmh=10,capacity_kg=80,vehicle_count=3,deadline_min=180)
        data,_=create_bundle(config)
        self.assertEqual([o['weight_kg'] for o in data['orders']],[25,8,5])
        self.assertEqual([o['priority'] for o in data['orders']],[1,1,3])
        self.assertTrue(all(v['capacity_kg']==80 for v in data['vehicle_profile']['vehicles']))
        e=data['road_network']['edges'][0]
        self.assertAlmostEqual(e['travel_time_min'],e['distance_km']*6,places=5)

    def test_invalid_nodes_ranges_duplicates_and_area_are_rejected(self):
        base=dict(region_id='kanas',**defaults(load_region('kanas')))
        mutations=[lambda b:b.update(region_id='../secret'),lambda b:b.update(vehicle_count=True),lambda b:b.update(vehicle_count=2.5),lambda b:b.update(tasks=[]),lambda b:b['tasks'].append(copy.deepcopy(b['tasks'][0])),lambda b:b['tasks'][0].update(node_id='invented'),lambda b:b['tasks'][0].update(node_id=b['depot_nodes'][0]),lambda b:b['tasks'][0].update(task_type='invented'),lambda b:b['tasks'][0].update(weight_kg=float('nan')),lambda b:b.update(area=dict(x1=0,y1=0,x2=1,y2=1)),lambda b:b.update(speed_kmh=0)]
        for mutate in mutations:
            body=copy.deepcopy(base);mutate(body)
            with self.assertRaises(ValueError):create_bundle(body)

    def test_store_preserves_coordinates_curves_and_old_workspaces(self):
        with tempfile.TemporaryDirectory() as directory:
            store=backend.Store(directory);old=store.get()['map']['id']
            try:
                state=store.action('/api/geo/simulate',dict(region_id='kanas',iterations=0,seed=99,**defaults(load_region('kanas'))))['state']
                self.assertEqual(state['snowline']['plan']['seed'],99)
                self.assertEqual(state['snowline']['plan']['completed_iterations'],0)
                self.assertNotEqual(old,state['map']['id'])
                self.assertTrue(state['map']['georeferenced'])
                self.assertTrue(all(n['lat'] is not None for n in state['nodes']))
                original={e['edge_id']:e for e in load_region('kanas')['edges']}
                self.assertTrue(any(len(r['geometry'])>2 for r in state['roads']))
                for r in state['roads']:self.assertEqual(r['geometry'],original[r['id']]['display_geometry'])
                self.assertTrue(all(r['coordinates'] for r in state['roads']))
                self.assertEqual(state['snowline']['inputs']['road_network']['simulation_assumptions']['elevation'],'NOT_AVAILABLE')
            finally:store.db.close()

if __name__=='__main__':unittest.main()
