import copy
import tempfile
import unittest
from test_snowline import backend
import snowline
from studio_scenarios import bundle,CATALOG

class StudioScenarioTest(unittest.TestCase):
    def test_all_scenarios_are_feasible_and_have_geometric_paths(self):
        for spec in CATALOG:
            with self.subTest(scene=spec['id']):
                data=snowline.validate_bundle(bundle(spec['id']))
                self.assertEqual(len(data['orders']),spec['orders'])
                self.assertEqual(len(data['vehicle_profile']['vehicles']),spec['vehicles'])
                model=dict(inputs=data,now_min=0,max_age_min=600)
                p=snowline.calculate_plan(model)
                self.assertEqual(p['status'],'SUCCESS')
                self.assertEqual(p['objective']['vehicles_used'],spec['vehicles'])
                self.assertEqual(sum(len(r['orders']) for r in p['vehicles']),spec['orders'])
                self.assertTrue(all(len(e['display_geometry'])==9 for e in data['road_network']['edges']))
                self.assertTrue(all(not r['constraint_violations'] for r in p['vehicles']))

    def test_scenario_is_deterministic_and_invalid_name_is_rejected(self):
        self.assertEqual(bundle('summit'),bundle('summit'))
        with self.assertRaises(ValueError):bundle('../outside')

    def test_store_disruption_audits_old_and_new_routes(self):
        with tempfile.TemporaryDirectory() as directory:
            store=backend.Store(directory)
            initial_map=store.get()['map']['id']
            response=store.action('/api/studio/scenario',dict(scenario='summit'))
            state=response['state'];self.assertNotEqual(state['map']['id'],initial_map)
            previous=copy.deepcopy(state['snowline']['plan'])
            updated=store.action('/api/studio/disruption',dict(expected_map_id=state['map']['id'],expected_version=state['meta']['version']))['state']
            m=updated['snowline'];rid=m['disruption_edge']
            self.assertEqual(m['previous_plan'],previous)
            self.assertTrue(any(rid in r['road_ids'] for r in previous['vehicles']))
            self.assertEqual(m['plan']['status'],'SUCCESS')
            self.assertTrue(all(rid not in r['road_ids'] for r in m['plan']['vehicles']))
            self.assertTrue(any(len(r['geometry'])==9 for r in updated['roads']))
            self.assertTrue(all(n['lon'] is None for n in updated['nodes']))
            with self.assertRaises(backend.ApiError):store.action('/api/studio/disruption',dict(expected_map_id=state['map']['id'],expected_version=state['meta']['version']))
            store.db.close()

if __name__=='__main__':unittest.main()
