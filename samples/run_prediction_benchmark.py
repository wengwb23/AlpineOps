import copy,json,statistics,sys,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
from geo_scenarios import create_bundle,defaults,load_region
from dynamic_dispatch import calculate_dynamic,settings

data,_=create_bundle(dict(region_id='kanas',**defaults(load_region('kanas'))))
rows=[];started=time.perf_counter()
for profile in ('uniform','hotspots'):
    for seed in range(20,40):
        cfg=settings(dict(enabled=True,count=8,seed=seed,demand_profile=profile,forecast=dict(enabled=True)),18)
        p=calculate_dynamic(dict(inputs=copy.deepcopy(data),now_min=0,max_age_min=600),cfg)
        rows.append(dict(profile=profile,seed=seed,reactive=p['evaluation'],predictive=p['comparison']['predictive'],without_forecast=p['comparison']['response'],forecast=p['forecast']['evaluation']))
    print(profile,'completed',flush=True)
summary={}
for profile in ('uniform','hotspots'):
    selected=[r for r in rows if r['profile']==profile];summary[profile]={}
    for policy in ('reactive','predictive','without_forecast'):
        summary[profile][policy]={k:round(statistics.mean(r[policy][k] for r in selected),4) for k in ('delivered','pending','on_time_rate','total_distance_km','mean_delivery_min','mean_dynamic_response_min')}
    summary[profile]['forecast']={k:round(statistics.mean(r['forecast'][k] for r in selected),4) for k in ('top_zone_hit_rate','mean_log_loss','uniform_log_loss','count_mae')}
    summary[profile]['predictive_response_better_runs']=sum(r['predictive']['mean_dynamic_response_min']<r['reactive']['mean_dynamic_response_min'] for r in selected)
report=dict(model_version='bayesian-v2',scenario_count=4,description='独立模拟历史训练；20–39 种子用于多次验证。每场景18初始订单、8新增需求、6辆车，喀纳斯固定地图。预测目标为送达等待，动态基准目标为风险加权里程，另列相同等待目标去预测项的消融对照。',seeds=list(range(20,40)),profiles=summary,runs=rows,elapsed_seconds=round(time.perf_counter()-started,3))
Path(__file__).with_name('prediction-benchmark.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary,ensure_ascii=False),flush=True)
