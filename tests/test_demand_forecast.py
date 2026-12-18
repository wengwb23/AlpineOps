import copy,json,subprocess,tempfile,unittest
from pathlib import Path
from test_snowline import backend
from geo_scenarios import create_bundle,defaults,load_region
from dynamic_dispatch import calculate_dynamic,settings,ConfigError
from demand_forecast import DemandForecast


class ForecastTest(unittest.TestCase):
    def config(self,source='demo'):
        return dict(region_id='kanas',**defaults(load_region('kanas')),dynamic=dict(enabled=True,count=8,seed=7,demand_profile='hotspots',forecast=dict(enabled=True,history_source=source,horizon=15)))

    def test_historical_learning_and_online_update(self):
        nodes=[dict(id='A',display_x=0,display_y=0),dict(id='B',display_x=100,display_y=100)]
        records=[dict(day=str(i//10),minute=5,destination_node='A' if i%10<9 else 'B') for i in range(100)]
        learner=DemandForecast(nodes,records)
        before=learner.predict(0);self.assertEqual(before['observed_orders'],0)
        self.assertEqual(before['zones'][0]['node_ids'],['A']);self.assertGreater(before['zones'][0]['probability'],.85)
        before=learner.predict(7);learner.observe('B',7);after=learner.predict(7)
        self.assertEqual(after['observed_orders'],1);self.assertLess(after['zones'][0]['probability'],before['zones'][0]['probability'])
        self.assertAlmostEqual(sum(z['probability'] for z in after['zones']),1)
        self.assertGreater(after['expected_orders'],before['expected_orders'])

    def test_posterior_formula_and_no_arrival_exposure(self):
        nodes=[dict(id='A',display_x=0,display_y=0)]
        learner=DemandForecast(nodes,[dict(day='past',minute=2,destination_node='A')])
        shape,rate,alpha=learner.posterior(0)
        self.assertEqual((shape,rate),(2,30));self.assertEqual(alpha['1-1'],2)
        at_zero=learner.predict(0);self.assertAlmostEqual(at_zero['expected_orders'],1)
        learner.advance(5);self.assertEqual(learner.posterior(0)[:2],(2,35))
        learner.observe('A',5);self.assertEqual(learner.posterior(0)[:2],(3,35))
        learner.advance(17);self.assertEqual(learner.exposure[0],15);self.assertEqual(learner.exposure[1],2)
        with self.assertRaises(ValueError):learner.predict(1)

    def test_joint_sampling_is_repeatable_and_matches_predictive_moments(self):
        nodes=[dict(id='A',display_x=0,display_y=0),dict(id='B',display_x=100,display_y=100)]
        learner=DemandForecast(nodes,[dict(day='past',minute=2,destination_node='A')])
        snapshot=learner.predict(0)
        a=learner.sample_scenarios(0,4);self.assertEqual(a,learner.sample_scenarios(0,4))
        draws=learner.sample_scenarios(0,3000,max_orders=1)
        counts=[s['total_orders'] for s in draws];mean=sum(counts)/len(counts)
        self.assertAlmostEqual(mean,snapshot['expected_orders'],delta=.08)
        variance=sum((x-mean)**2 for x in counts)/len(counts)
        self.assertAlmostEqual(variance,snapshot['count_variance'],delta=.2)
        for scenario in draws:
            self.assertEqual(len(scenario['orders'])+scenario['omitted_orders'],scenario['total_orders'])
            self.assertTrue(all(0<=o['at_min']<=15 and o['node_id'] in ('A','B') for o in scenario['orders']))

    def test_three_schedules_are_legal_and_use_identical_orders(self):
        c=self.config();data,_=create_bundle(c);model=dict(inputs=data,now_min=0,max_age_min=600)
        plan=calculate_dynamic(model,settings(c['dynamic'],18));edges={e['edge_id']:e for e in model['feasible_graph']['edges']}
        orders={o['order_id']:o for o in data['orders']};sequence=[(e['at_min'],e['order_id'],e['node_id']) for e in plan['dynamic_events']]
        self.assertEqual(len(orders),26)
        for p in (plan,plan['comparison']['baseline_plan'],plan['comparison']['predictive_plan'],plan['comparison']['response_plan']):
            self.assertEqual(sequence,[(e['at_min'],e['order_id'],e['node_id']) for e in p['dynamic_events']])
            self.assertEqual(p['dynamic_initial_routes'],plan['dynamic_initial_routes'])
            served=[]
            for route in p['vehicles']:
                for s in route['stops']:served.append(s['order_id']);self.assertLessEqual(s['finish_min'],s['due_min']+1e-8)
                for leg in route['legs']:
                    for a,b,rid in zip(leg['path_nodes'],leg['path_nodes'][1:],leg['road_ids']):
                        e=edges[rid];self.assertTrue((a,b)==(e['from_node'],e['to_node']) or e['bidirectional'] and (b,a)==(e['from_node'],e['to_node']))
                self.assertNotIn('__forecast__',route['orders'])
            self.assertEqual(len(served),len(set(served)));self.assertEqual(set(served)|set(p['unassigned_orders']),set(orders))
            for i,e in enumerate(p['dynamic_events']):
                self.assertEqual(e['forecast']['observed_orders'],i+1)
                self.assertTrue(set(e['locked_orders']).isdisjoint(r['order_id'] for r in e['reassigned']))
        self.assertEqual(plan['forecast']['initial']['observed_orders'],0)
        self.assertEqual(plan['forecast']['training_records'],240)

    def test_initial_forecast_does_not_depend_on_future_seed(self):
        c=self.config();data,_=create_bundle(c);nodes=[n['id'] for n in data['road_network']['nodes'] if n['type']!='depot']
        forecasts=[]
        for seed in (12,71):
            raw=copy.deepcopy(c['dynamic']);raw['seed']=seed;raw['forecast'].update(history_source='upload',history=[dict(day='past',minute=5,destination_node=nodes[0])])
            plan=calculate_dynamic(dict(inputs=copy.deepcopy(data),now_min=0,max_age_min=600),settings(raw,18))
            forecasts.append(plan['forecast']['initial'])
        self.assertEqual(*forecasts)

    def test_bad_history_names_parameter(self):
        raw=self.config()['dynamic'];raw['forecast'].update(history_source='upload',history=[dict(day='past',minute=True,destination_node='bad')])
        with self.assertRaises(ConfigError) as err:settings(raw,18)
        self.assertEqual(err.exception.errors[0]['field'],'dynamic.forecast.history')
        raw['forecast']['history'][0]['minute']=1
        with self.assertRaises(ConfigError):
            data,_=create_bundle(self.config());calculate_dynamic(dict(inputs=data,now_min=0,max_age_min=600),settings(raw,18))

    def test_lhasa_forecast_completes(self):
        data,_=create_bundle(dict(region_id='lhasa',**defaults(load_region('lhasa'))))
        plan=calculate_dynamic(dict(inputs=data,now_min=0,max_age_min=600),settings(self.config()['dynamic'],18))
        self.assertEqual(plan['comparison']['predictive']['total_orders'],26)
        self.assertEqual(plan['comparison']['predictive']['delivered']+plan['comparison']['predictive']['pending'],26)
        self.assertEqual(plan['comparison']['predictive_plan']['forecast']['initial']['observed_orders'],0)

    def test_orders_outside_prediction_window_are_not_scored_as_hits(self):
        c=self.config();c['dynamic']['forecast']['horizon']=1;c['dynamic']['count']=2
        data,_=create_bundle(c);plan=calculate_dynamic(dict(inputs=data,now_min=0,max_age_min=600),settings(c['dynamic'],18))
        self.assertEqual(plan['forecast']['evaluation']['scored_orders'],0)
        self.assertIsNone(plan['forecast']['evaluation']['mean_log_loss'])
        self.assertTrue(all(not e['prediction_test']['scored'] for e in plan['dynamic_events']))

    def test_ablation_routes_do_not_use_history(self):
        c=self.config();c['dynamic']['count']=2;data,_=create_bundle(c)
        config=settings(c['dynamic'],18);first=calculate_dynamic(dict(inputs=copy.deepcopy(data),now_min=0,max_age_min=600),config,'response')
        config['forecast'].update(history_source='upload',history=[dict(day='past',minute=5,destination_node=next(n['id'] for n in data['road_network']['nodes'] if n['type']!='depot'))])
        second=calculate_dynamic(dict(inputs=copy.deepcopy(data),now_min=0,max_age_min=600),config,'response')
        self.assertEqual(first['vehicles'],second['vehicles'])

    def test_persistence_and_frontend(self):
        with tempfile.TemporaryDirectory() as directory:
            store=backend.Store(directory)
            try:
                state=store.action('/api/geo/simulate',self.config())['state'];p=state['snowline']['plan']
                fixture=Path(directory)/'prediction.json';fixture.write_text(json.dumps(state,ensure_ascii=False),encoding='utf-8')
                result=subprocess.run(['node',str(Path(__file__).with_name('test_frontend_forecast.cjs')),str(fixture)],capture_output=True,text=True,encoding='utf-8')
                self.assertEqual(result.returncode,0,result.stdout+result.stderr)
                state2=store.action('/api/geo/simulate',self.config('previous'))['state']
                self.assertEqual(state2['snowline']['plan']['forecast']['training_records'],p['forecast']['training_records']+8)
                self.assertEqual(state2['snowline']['plan']['forecast']['source'],'累积运行历史（模拟订单）')
            finally:store.db.close()

if __name__=='__main__':unittest.main()
