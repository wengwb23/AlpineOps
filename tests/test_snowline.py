import base64
import copy
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

PROJECT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('snow_backend',PROJECT/'app/backend.py')
backend=importlib.util.module_from_spec(spec);spec.loader.exec_module(backend)
import snowline


def sample():return json.loads((PROJECT/'app/static/snowline_bundle.json').read_text(encoding='utf-8'))
def model(data=None):return dict(inputs=snowline.validate_bundle(data or sample()),now_min=0,max_age_min=60)
def tiny():
    return dict(road_network=dict(nodes=[dict(id='DEPOT',type='depot'),dict(id='B',type='customer')],edges=[dict(edge_id='E',from_node='DEPOT',to_node='B',distance_km=1,travel_time_min=1,bidirectional=False,risk=0)]),conditions=dict(edge_conditions=[dict(edge_id='E',odd_status='INSIDE',risk=0,updated_at_min=0)]),vehicle_profile=dict(vehicles=[dict(vehicle_id='V',start_node='DEPOT',capacity_kg=100,available_time_min=0,max_route_time_min=200,status='AVAILABLE')]),vehicle_status=dict(vehicles=[dict(vehicle_id='V',current_node='DEPOT',status='AVAILABLE')]),orders=[dict(order_id='O',pickup_node='DEPOT',destination_node='B',weight_kg=50,ready_time_min=10,due_time_min=20,service_time_min=5,priority=1)])


class SnowlineLogicTest(unittest.TestCase):
    def test_sample_is_feasible_and_each_edge_is_inside(self):
        m=model();p=snowline.calculate_plan(m)
        self.assertEqual(p['status'],'SUCCESS');self.assertFalse(p['unassigned_orders'])
        assigned=[o for r in p['vehicles'] for o in r['orders']]
        self.assertEqual(len(assigned),8);self.assertEqual(len(set(assigned)),8)
        allowed={e['edge_id'] for e in m['feasible_graph']['edges']}
        self.assertTrue(all(set(r['road_ids'])<=allowed for r in p['vehicles']))
        self.assertEqual(p['constraint_check']['forbidden_edges_used'],0)
        self.assertLessEqual(p['objective']['risk_weighted_cost'],p['baseline']['risk_weighted_cost'])

    def test_missing_expired_conflicting_and_invalid_risk_do_not_pass(self):
        for mutate in (lambda m:m['inputs']['conditions'].update(edge_conditions=[]),
                       lambda m:m.update(now_min=61),
                       lambda m:m['inputs']['conditions']['edge_conditions'].append(copy.deepcopy(m['inputs']['conditions']['edge_conditions'][0])),
                       lambda m:m['inputs']['conditions']['edge_conditions'][0].update(risk=1.1),
                       lambda m:m['inputs']['conditions']['edge_conditions'][0].pop('updated_at_min')):
            with self.subTest(mutate=mutate):
                m=model(tiny());mutate(m);g=snowline.evaluate(m)
                self.assertEqual(len(g['edges']),0);self.assertEqual(g['blocked_edges'][0]['status'],'UNKNOWN')

    def test_waiting_and_service_completion_time_window(self):
        m=model(tiny());p=snowline.calculate_plan(m,100)
        stop=p['vehicles'][0]['stops'][0]
        self.assertEqual((stop['arrival_min'],stop['service_start_min'],stop['finish_min']),(1,10,15))
        m['inputs']['orders'][0]['due_time_min']=14;p=snowline.calculate_plan(m,100)
        self.assertEqual(p['status'],'NO_FEASIBLE_ROUTE');self.assertEqual(p['constraint_check']['time_window_violations'],1)
        self.assertEqual(p['unassigned_orders'],['O'])

    def test_single_vehicle_capacity_and_route_time(self):
        m=model(tiny());m['inputs']['orders'][0]['weight_kg']=101;m['inputs']['vehicle_profile']['vehicles'][0]['max_route_time_min']=14
        p=snowline.calculate_plan(m,100)
        self.assertEqual(p['status'],'NO_FEASIBLE_ROUTE');self.assertEqual(p['constraint_check']['capacity_violations'],1);self.assertEqual(p['constraint_check']['route_time_violations'],1)

    def test_no_available_vehicle_and_no_orders(self):
        m=model(tiny());m['inputs']['vehicle_status']['vehicles'][0]['status']='FAILED'
        p=snowline.calculate_plan(m);self.assertEqual(p['status'],'NO_FEASIBLE_ROUTE');self.assertEqual(p['unassigned_orders'],['O'])
        m['inputs']['orders']=[];p=snowline.calculate_plan(m);self.assertEqual(p['status'],'SUCCESS')

    def test_risk_weighted_detour_and_one_way_reachability(self):
        data=tiny();data['road_network']['nodes'].append(dict(id='C',type='customer'))
        data['road_network']['edges'][0].update(distance_km=10)
        data['conditions']['edge_conditions'][0]['risk']=1
        for rid,a,b in [('D1','DEPOT','C'),('D2','C','B')]:
            data['road_network']['edges'].append(dict(edge_id=rid,from_node=a,to_node=b,distance_km=6,travel_time_min=1,bidirectional=False))
            data['conditions']['edge_conditions'].append(dict(edge_id=rid,odd_status='INSIDE',risk=0,updated_at_min=0))
        p=snowline.calculate_plan(model(data),0);self.assertEqual(p['vehicles'][0]['road_ids'],['D1','D2'])
        data['road_network']['edges']=[dict(edge_id='E',from_node='B',to_node='DEPOT',distance_km=1,travel_time_min=1,bidirectional=False)]
        data['conditions']['edge_conditions']=data['conditions']['edge_conditions'][:1]
        p=snowline.calculate_plan(model(data),0);self.assertEqual(p['status'],'NO_FEASIBLE_ROUTE')

    def test_input_validation_rejects_nan_duplicate_and_in_transit(self):
        for mutate in (lambda d:d['orders'].append(copy.deepcopy(d['orders'][0])),lambda d:d['orders'][0].update(weight_kg=float('nan')),lambda d:d['vehicle_status']['vehicles'][0].update(current_node='B')):
            d=tiny();mutate(d)
            with self.assertRaises(snowline.SnowlineError):snowline.validate_bundle(d)

    def test_safe_zip_only_reads_data_and_rejects_ambiguous_inputs(self):
        original=io.BytesIO()
        with zipfile.ZipFile(original,'w') as z:
            for filename in ('road_network.json','conditions.json','vehicle_profile.json','vehicle_status.json','orders.csv'):
                z.writestr('project/data/'+filename,(PROJECT/'samples/snowline'/filename).read_bytes())
            z.writestr('project/src/run.py','raise RuntimeError("uploaded code must never run")')
        loaded=snowline.read_archive(base64.b64encode(original.getvalue()).decode())
        self.assertEqual(len(loaded['orders']),8)
        raw=io.BytesIO()
        with zipfile.ZipFile(raw,'w') as z:z.writestr('../escape.py','raise Exception("never execute")')
        with self.assertRaises(snowline.SnowlineError):snowline.read_archive(base64.b64encode(raw.getvalue()).decode())
        raw=io.BytesIO()
        with zipfile.ZipFile(raw,'w') as z:
            z.writestr('x/data/road_network.json','{}');z.writestr('y/data/road_network.json','{}')
        with self.assertRaises(snowline.SnowlineError):snowline.read_archive(base64.b64encode(raw.getvalue()).decode())


class SnowlineStoreTest(unittest.TestCase):
    def setUp(self):
        scratch=PROJECT/'.test-work';scratch.mkdir(exist_ok=True)
        self.temp=tempfile.TemporaryDirectory(dir=scratch);self.store=backend.Store(self.temp.name)
    def tearDown(self):self.store.close();self.temp.cleanup()
    def action(self,path,**body):
        state=self.store.get();return self.store.action('/api/snowline/'+path,dict(expected_map_id=state['map']['id'],expected_version=state['meta']['version'],**body))
    def test_import_preview_preserves_original_and_export_restore(self):
        with self.assertRaises(snowline.SnowlineError):self.store.action('/api/snowline/preview',dict(archive=''))
        original=self.store.get();preview=self.store.action('/api/snowline/preview',{})['preview']
        self.assertEqual((preview['node_count'],preview['road_count'],preview['vehicle_count'],preview['order_count']),(9,17,3,8))
        self.assertEqual(self.store.get()['map']['id'],original['map']['id'])
        state=self.store.action('/api/snowline/import',dict(confirmed=True))['state']
        self.assertEqual(len(self.store.maps()['maps']),2);self.assertIsNone(state['map']['bounds']);self.assertTrue(all(n['lon'] is None for n in state['nodes']))
        p=self.action('plan')['plan'];self.assertEqual(p['status'],'SUCCESS')
        raw=self.store.backup();token=self.store.preview_restore(io.BytesIO(raw),len(raw))['preview']['token']
        self.store.apply_restore(token,True);self.assertEqual(self.store.get()['snowline']['plan']['status'],'SUCCESS')
        self.store.action('/api/maps/switch',dict(map_id=original['map']['id']));self.assertEqual(len(self.store.get()['orders']),8)

    def test_feedback_invalidates_plan_and_excludes_closed_edge(self):
        self.store.action('/api/snowline/import',dict(confirmed=True));p=self.action('plan')['plan']
        rid=next(r['road_ids'][0] for r in p['vehicles'] if r['road_ids'])
        s=self.action('event',event='condition',edge_id=rid,odd_status='OUTSIDE',risk=1,reason='模拟封闭')['state']
        self.assertIsNone(s['snowline']['plan']);self.assertEqual(s['plans'],[])
        p=self.action('plan')['plan'];self.assertTrue(all(rid not in r['road_ids'] for r in p['vehicles']))
        self.action('event',event='vehicle_failure',vehicle_id='V1');p=self.action('plan')['plan'];self.assertNotIn('V1',[r['vehicle_id'] for r in p['vehicles']])

    def test_events_atomic_and_generic_operations_blocked(self):
        self.store.action('/api/snowline/import',dict(confirmed=True));before=self.store.get()
        with self.assertRaises(snowline.SnowlineError):self.action('event',event='new_order',order=copy.deepcopy(before['snowline']['inputs']['orders'][0]))
        self.assertEqual(self.store.get()['meta']['version'],before['meta']['version'])
        with self.assertRaises(backend.ApiError):self.store.action('/api/plan',{})
        with self.assertRaises(backend.ApiError):self.store.action('/api/snowline/plan',dict(expected_map_id='wrong',expected_version=0))
        self.action('event',event='advance',minutes=61)
        self.assertEqual(self.store.get()['snowline']['feasible_graph']['summary']['feasible_edges'],0)

    def test_new_order_and_entire_fleet_failure(self):
        self.store.action('/api/snowline/import',dict(confirmed=True))
        order=dict(order_id='O009',pickup_node='DEPOT',destination_node='HOTEL_A',weight_kg=50,ready_time_min=0,due_time_min=180,service_time_min=4,priority=2)
        self.action('event',event='new_order',order=order)
        p=self.action('plan')['plan'];self.assertEqual(p['status'],'SUCCESS')
        self.assertIn('O009',[o for r in p['vehicles'] for o in r['orders']])
        for vid in ('V1','V2','V3'):self.action('event',event='vehicle_failure',vehicle_id=vid)
        p=self.action('plan')['plan'];self.assertEqual(p['status'],'NO_FEASIBLE_ROUTE');self.assertEqual(len(p['unassigned_orders']),9)


if __name__=='__main__':unittest.main()
