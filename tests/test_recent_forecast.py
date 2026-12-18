import copy,math,statistics,unittest
import json,tempfile,subprocess
from pathlib import Path
from test_snowline import backend
from recent_forecast import RecentBatchForecast
from demand_forecast import DemandForecast
from dynamic_dispatch import settings,calculate_dynamic,ConfigError
from geo_scenarios import create_bundle,defaults,load_region

class RecentForecastTest(unittest.TestCase):
 def nodes(self):return [dict(id='A',display_x=0,display_y=0),dict(id='B',display_x=100,display_y=100)]
 def records(self):return [dict(day=str(d),minute=5,destination_node='A') for d in range(1,15) for _ in range(4 if d%2 else 0)]
 def test_declared_empty_dates_and_hurdle_mean(self):
  f=RecentBatchForecast(self.nodes(),self.records(),observed_days=[str(d) for d in range(1,15)]);s=f.predict(0);component=s['components'][0]
  self.assertAlmostEqual(s['expected_orders'],component['event_probability']*component['mean_if_positive'],places=4)
  self.assertLess(s['event_probability'],1);self.assertAlmostEqual(sum(z['probability'] for z in s['zones']),1)
  with self.assertRaises(ValueError):RecentBatchForecast(self.nodes(),self.records(),observed_days=['1'])
 def test_recent_empty_observed_dates_remove_obsolete_peak(self):
  records=[dict(day=str(d),minute=5,destination_node='A') for d in range(1,8) for _ in range(8)];dates=[str(d) for d in range(1,22)]
  f=RecentBatchForecast(self.nodes(),records,window=7,observed_days=dates)
  self.assertEqual(f.predict(0)['expected_orders'],0)
  self.assertGreater(DemandForecast(self.nodes(),records).predict(0)['expected_orders'],0)
 def test_elapsed_no_record_and_observed_batch_are_not_replayed(self):
  f=RecentBatchForecast(self.nodes(),self.records(),observed_days=[str(d) for d in range(1,15)]);self.assertGreater(f.predict(0)['expected_orders'],0)
  self.assertEqual(f.predict(6)['expected_orders'],0)
  g=RecentBatchForecast(self.nodes(),self.records());g.observe('A',5)
  self.assertTrue(all(o['at_min']>5 for s in (g.predict(5),) for draw in g.sample_scenarios(5,100) for o in draw['orders']))
 def test_sampling_matches_mean_and_preserves_batches(self):
  f=RecentBatchForecast(self.nodes(),self.records(),observed_days=[str(d) for d in range(1,15)]);s=f.predict(0);draws=f.sample_scenarios(0,3000,max_orders=2)
  self.assertEqual(draws[:5],f.sample_scenarios(0,3000,max_orders=2)[:5]);self.assertAlmostEqual(statistics.mean(d['total_orders'] for d in draws),s['expected_orders'],delta=.15)
  for d in draws:self.assertEqual(d['total_orders'],len(d['orders'])+d['omitted_orders']);self.assertIn(d['total_orders'],(0,4))
 def test_runtime_uses_same_orders_and_keeps_locking(self):
  data,_=create_bundle(dict(region_id='kanas',**defaults(load_region('kanas'))));data['orders']=data['orders'][:4]
  cfg=settings(dict(enabled=True,count=3,seed=7,forecast=dict(enabled=True,model='recent',recent_window=14)),4)
  p=calculate_dynamic(dict(inputs=data,now_min=0,max_age_min=600),cfg);c=p['comparison']
  self.assertIn('近期加权',p['forecast']['model']);self.assertEqual(p['forecast']['initial']['model_version'],'recent-batch-v1')
  initial=c['predictive_plan']['forecast']['initial']
  self.assertEqual(initial['task_attribute_profile']['ranges']['weight_kg'],[5,12])
  for scenario in initial['scenarios']:
   for order in scenario['orders']:
    self.assertIn(order['task_attributes']['weight_kg'], (5,8,12))
    self.assertEqual(order['task_attributes']['service_time_min'],3)
  for plan in [p,c['baseline_plan'],c['response_plan'],c['predictive_plan']]:
   self.assertEqual(plan['evaluation']['total_orders'],7);self.assertEqual(plan['evaluation']['delivered']+plan['evaluation']['pending'],7)
   self.assertEqual([(e['at_min'],e['order_id']) for e in p['dynamic_events']],[(e['at_min'],e['order_id']) for e in plan['dynamic_events']])
 def test_old_adp_cannot_silently_use_new_prediction_distribution(self):
  with self.assertRaises(ConfigError):settings(dict(enabled=True,count=1,forecast=dict(enabled=True,model='recent',adp_enabled=True)),1)
  with self.assertRaises(ConfigError):settings(dict(enabled=True,count=1,forecast=dict(enabled=True,model='recent',recent_window=100)),1)
  with self.assertRaises(ConfigError):settings(dict(enabled=True,count=1,forecast=dict(enabled=True,time_semantics='unknown')),1)
 def test_live_frontend_and_persisted_new_model(self):
  with tempfile.TemporaryDirectory() as directory:
   store=backend.Store(directory)
   try:
    cfg=dict(region_id='kanas',**defaults(load_region('kanas')),dynamic=dict(enabled=True,count=8,seed=7,demand_profile='hotspots',forecast=dict(enabled=True,history_source='demo',model='recent',recent_window=28,horizon=15)))
    state=store.action('/api/geo/simulate',cfg)['state'];f=Path(directory)/'recent.json';f.write_text(json.dumps(state,ensure_ascii=False),encoding='utf-8')
    r=subprocess.run(['node',str(Path(__file__).with_name('test_frontend_recent.cjs')),str(f)],capture_output=True,text=True,encoding='utf-8');self.assertEqual(r.returncode,0,r.stdout+r.stderr)
   finally:store.db.close()
if __name__=='__main__':unittest.main()
