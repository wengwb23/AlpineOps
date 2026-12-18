import copy,unittest
import tempfile,json,subprocess
from pathlib import Path
from unittest.mock import patch
from test_snowline import backend
from adp_value import FEATURES,fit,predict,validate
from dynamic_dispatch import calculate_dynamic,settings,ConfigError
from geo_scenarios import create_bundle,defaults,load_region

class ADPTest(unittest.TestCase):
 def zero_model(self):return fit([dict(x=[1.]+[i/30]*10,target=0.) for i in range(30)],{})
 def test_invalid_model_and_configuration_are_rejected(self):
  m=self.zero_model();m['weights'][1]=float('nan')
  with self.assertRaises(ValueError):validate(m)
  for f in [dict(enabled=True,horizon=30,adp_enabled=True),dict(enabled=False,adp_enabled=True),dict(enabled=True,adp_enabled='yes')]:
   with self.assertRaises(ConfigError):settings(dict(enabled=True,count=1,forecast=f),1)
 def test_fitting_uses_training_samples_and_supports_constant_value(self):
  samples=[dict(x=[1.]+[i/30]*10,target=17.) for i in range(40)];frozen=copy.deepcopy(samples);m=fit(samples,{})
  self.assertAlmostEqual(predict(m,samples[0]['x']),17.,places=7);self.assertEqual(samples,frozen)
 def test_zero_continuation_reduces_to_same_wait_policy_and_locks(self):
  data,_=create_bundle(dict(region_id='kanas',**defaults(load_region('kanas'))));data['orders']=data['orders'][:3]
  cfg=settings(dict(enabled=True,count=3,seed=7,forecast=dict(enabled=True)),3)
  a=calculate_dynamic(dict(inputs=copy.deepcopy(data),now_min=0,max_age_min=600),cfg,'response')
  with patch('dynamic_dispatch.load_adp',side_effect=AssertionError('must use supplied frozen model')):
   b=calculate_dynamic(dict(inputs=copy.deepcopy(data),now_min=0,max_age_min=600),cfg,'adp',adp_model=self.zero_model())
  self.assertEqual(a['evaluation'],b['evaluation']);self.assertEqual(a['dynamic_initial_routes'],b['dynamic_initial_routes'])
  self.assertEqual([e['locked_orders'] for e in a['dynamic_events']],[e['locked_orders'] for e in b['dynamic_events']])
  self.assertTrue(any(e['decision'] and 'estimated_future_change_min' in e['decision'] for e in b['dynamic_events']))
 def test_persisted_adp_plan_and_frontend(self):
  with tempfile.TemporaryDirectory() as directory:
   store=backend.Store(directory)
   try:
    config=dict(region_id='kanas',**defaults(load_region('kanas')),dynamic=dict(enabled=True,count=8,seed=7,demand_profile='hotspots',forecast=dict(enabled=True,history_source='demo',horizon=15,adp_enabled=True,adp_variant='deadline'),light_capacity_kg=10,dispatch_hold_min=3))
    state=store.action('/api/geo/simulate',config)['state']
    summary=state['snowline']
    comparison=summary['plan']['comparison']
    self.assertEqual(comparison['adp_plan']['adp']['variant'],'deadline')
    self.assertEqual(comparison['adp_plan']['adp']['training_samples'],300)
    self.assertEqual({v['capacity_kg'] for v in summary['inputs']['vehicle_profile']['vehicles']},{10,150})
    self.assertEqual(summary['plan']['dynamic_config']['dispatch_hold_min'],3)
    config_adp=comparison['adp_plan']['dynamic_config']['forecast']
    self.assertEqual(config_adp,comparison['predictive_plan']['dynamic_config']['forecast'])
    self.assertEqual((config_adp['horizon'],config_adp['scenarios'],config_adp['attribute_mode']),(15,16,'observed'))
    self.assertEqual([(e['order_id'],e['at_min']) for e in comparison['adp_plan']['dynamic_events']],
                     [(e['order_id'],e['at_min']) for e in comparison['predictive_plan']['dynamic_events']])
    fixture=Path(directory)/'adp.json';fixture.write_text(json.dumps(state,ensure_ascii=False),encoding='utf-8')
    r=subprocess.run(['node',str(Path(__file__).with_name('test_frontend_adp.cjs')),str(fixture)],capture_output=True,text=True,encoding='utf-8')
    self.assertEqual(r.returncode,0,r.stdout+r.stderr)
   finally:store.db.close()
if __name__=='__main__':unittest.main()
