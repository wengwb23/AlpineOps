import sys,copy,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
from geo_scenarios import create_bundle,defaults,load_region
from dynamic_dispatch import calculate_dynamic,settings,ConfigError

class HistoricalReplayTest(unittest.TestCase):
 def test_real_release_sequence_is_not_replaced_by_random_orders(self):
  data,_=create_bundle(dict(region_id='kanas',**defaults(load_region('kanas'))));orders=copy.deepcopy(data['orders'][:3]);start=480
  for i,o in enumerate(orders):o.update(ready_time_min=start+5*i,due_time_min=start+600+5*i)
  data['orders']=orders[:1]
  cfg=settings(dict(enabled=True,count=1),1)
  p=calculate_dynamic(dict(inputs=data,now_min=start,max_age_min=600),cfg,replay_orders=orders[1:],replay_start_min=start)
  self.assertEqual(len(data['orders']),3)
  self.assertEqual([e['order_id'] for e in p['dynamic_events']],[o['order_id'] for o in orders[1:]])
  self.assertEqual([e['at_min'] for e in p['dynamic_events']],[485,490])
  self.assertEqual(p['dynamic_initial_routes'],p['comparison']['baseline_plan']['dynamic_initial_routes'])
  self.assertFalse(any(o['order_id'].startswith('D') for o in data['orders']))

if __name__=='__main__':unittest.main()
