import copy, tempfile, unittest
from test_snowline import backend
from geo_scenarios import create_bundle, defaults, load_region
from dynamic_dispatch import ConfigError, calculate_dynamic, settings


class DynamicTest(unittest.TestCase):
    def config(self, region='kanas'):
        return dict(region_id=region, **defaults(load_region(region)))

    def test_real_regions_replay_is_repeatable_and_routes_are_legal(self):
        for region in ('kanas','lhasa'):
            with self.subTest(region=region):
                data,_=create_bundle(self.config(region))
                model=dict(inputs=data,now_min=0,max_age_min=600)
                setting=settings(dict(enabled=True),len(data['orders']))
                again=copy.deepcopy(model)
                p=calculate_dynamic(model,setting)
                self.assertEqual(p,calculate_dynamic(again,setting))
                self.assertEqual(len(p['dynamic_events']),4)
                edges={e['edge_id']:e for e in model['feasible_graph']['edges']}
                orders={o['order_id']:o for o in model['inputs']['orders']}
                assigned=[]
                for route in p['vehicles']:
                    prior=0;loc=route['path_nodes'][0]
                    for leg in route['legs']:
                        self.assertGreaterEqual(leg['departure_min']+1e-8,prior)
                        self.assertEqual(leg['path_nodes'][0],loc)
                        for a,b,id in zip(leg['path_nodes'],leg['path_nodes'][1:],leg['road_ids']):
                            e=edges[id];pair=(e['from_node'],e['to_node'])
                            self.assertTrue((a,b)==pair or e['bidirectional'] and (b,a)==pair)
                        loc=leg['path_nodes'][-1];prior=leg['arrival_min']
                        if not leg['order_id'].startswith('pickup:'):
                            o=orders[leg['order_id']]
                            self.assertEqual(leg['path_nodes'][0],o['pickup_node'])
                            self.assertGreaterEqual(leg['departure_min'],o['ready_time_min'])
                    for stop in route['stops']:
                        self.assertLessEqual(stop['finish_min'],stop['due_min']+1e-8)
                        assigned.append(stop['order_id'])
                self.assertEqual(len(assigned),len(set(assigned)))
                self.assertEqual(set(orders),set(assigned)|set(p['unassigned_orders']))
                times=[0]+[e['at_min'] for e in p['dynamic_events']]
                self.assertTrue(all(4<=b-a<=12 for a,b in zip(times,times[1:])))
                for e in p['dynamic_events']:
                    self.assertTrue(set(e['locked_orders']).isdisjoint(r['order_id'] for r in e['reassigned']))
                self.assertTrue(any(e['vehicle_id'] for e in p['dynamic_events']))
                self.assertTrue(any(e['reassigned'] for e in p['dynamic_events']))
                baseline=p['comparison']['baseline_plan']
                self.assertEqual(p['dynamic_initial_routes'],baseline['dynamic_initial_routes'])
                self.assertEqual([(e['at_min'],e['order_id'],e['node_id']) for e in p['dynamic_events']],[(e['at_min'],e['order_id'],e['node_id']) for e in baseline['dynamic_events']])
                self.assertTrue(all(not e['reassigned'] for e in baseline['dynamic_events']))
                self.assertEqual(p['evaluation']['total_orders'],baseline['evaluation']['total_orders'])
                for result in (p,baseline):
                    stops=[s for r in result['vehicles'] for s in r['stops']]
                    self.assertEqual(len(stops)+len(result['unassigned_orders']),len(orders))
                    self.assertEqual(len(stops),len({s['order_id'] for s in stops}))
                    self.assertAlmostEqual(result['evaluation']['total_distance_km'],sum(r['distance_km'] for r in result['vehicles']),places=2)
                    for r in result['vehicles']:
                        for s in r['stops']:self.assertLessEqual(s['finish_min'],s['due_min']+1e-8)
                        for leg in r['legs']:
                            for a,b,id in zip(leg['path_nodes'],leg['path_nodes'][1:],leg['road_ids']):
                                e=edges[id];self.assertTrue((a,b)==(e['from_node'],e['to_node']) or e['bidirectional'] and (b,a)==(e['from_node'],e['to_node']))
                self.assertTrue(all(e['decision'] and e['decision']['feasible_insertions']>=1 for e in p['dynamic_events'] if e['vehicle_id']))

    def test_weight_and_gap_errors_name_the_exact_field(self):
        c=self.config();c['capacity_kg']=10
        with self.assertRaises(ConfigError) as error:create_bundle(c)
        self.assertEqual(error.exception.errors[0]['field'],'tasks.0.weight_kg')
        with self.assertRaises(ConfigError) as error:settings(dict(enabled=True,min_gap=20,max_gap=10),18)
        self.assertEqual(error.exception.errors[0]['field'],'dynamic.max_gap')

    def test_tight_deadlines_leave_pending_orders_unplayed(self):
        c=self.config();c.update(vehicle_count=1,deadline_min=15,speed_kmh=5)
        data,_=create_bundle(c)
        p=calculate_dynamic(dict(inputs=data,now_min=0,max_age_min=600),settings(dict(enabled=True),len(data['orders'])))
        self.assertTrue(p['unassigned_orders'])
        self.assertTrue(set(p['unassigned_orders']).isdisjoint(o for r in p['vehicles'] for o in r['orders']))

    def test_persisted_dynamic_workspace_has_events(self):
        with tempfile.TemporaryDirectory() as directory:
            store=backend.Store(directory)
            try:
                c=self.config();c['dynamic']=dict(enabled=True,count=2)
                s=store.action('/api/geo/simulate',c)['state']
                self.assertEqual(len(s['snowline']['plan']['dynamic_events']),2)
                self.assertEqual(len(s['orders']),20)
            finally:store.db.close()

if __name__=='__main__':unittest.main()
