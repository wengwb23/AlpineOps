'use strict';
// One shared experiment, two independently replayable schedules.
const VX={root:null,mode:'dynamic',pauseEvents:true,last:null,before:false};
const vxOldPlan=stPlan,vxOldSnow=snowlineView,vxOldDraw=stDraw,vxOldHandle=handle;
function vxRoot(){const p=vxOldPlan();if(VX.root!==p){VX.root=p;VX.mode='dynamic';VX.last=null;VX.before=false;}return p;}
stPlan=function(){const p=vxRoot();return VX.mode==='append'&&p?.comparison?p.comparison.baseline_plan:p;};
flowStart=function(){const busy=ST.busy||RG.busy||OP.busy;return `<section class="flow-start"><p class="st-eyebrow">ALPINE OPS · 动态配送实验</p><h1>需求变了，车队如何应对？</h1><p>从任务到达、路线调整到送达结果，观察动态调度的作用。</p><div class="vx-start"><article><span>01 / 开始演示</span><h2>看一次完整调度</h2><p>喀纳斯真实路网，6 辆车、18 个初始任务，运行中出现 4 个临时订单。对比固定队列与动态重排。</p><button class="btn primary" data-action="vx-demo" ${busy?'disabled':''}>开始演示</button></article><article><span>02 / 自由实验</span><h2>用自己的场景验证</h2><p>自由设置配送站、收货点和车辆；开启动态需求即可自动生成公平对比。</p><button class="btn" data-action="flow-custom" ${busy?'disabled':''}>设置我的任务</button></article><article><span>03 / 查看结果</span><h2>看收益，也看局限</h2><p>比较完成订单、按时率、里程和响应时间。所有数字来自本次计算。</p>${vxRoot()?'<button class="btn" data-action="vx-results">查看当前结果</button><button class="btn" data-action="flow-resume">继续回放</button>':'<button class="btn" data-action="vx-demo" '+(busy?'disabled':'')+'>先运行一次演示</button>'}</article></div><button class="btn" data-action="flow-maps">打开其他地图或已保存方案</button></section>`;};
function vxNum(v,unit=''){return v===null||v===undefined?'—':snowNum(v)+unit;}
function vxTable(p){const c=p?.comparison;if(!c)return '<p>本次为静态配送，没有同条件动态对照。可运行首页演示，或在自定义任务中开启动态需求。</p>';
 const rows=[['按时送达率（全部订单）','on_time_rate','%',true],['计划送达订单','delivered',' 单',true],['待处理订单','pending',' 单',false],['配送总里程','total_distance_km',' km',false],['平均需求至送达（已分配）','mean_delivery_min',' 分钟',false],['临时订单等待出发（已分配）','mean_dynamic_response_min',' 分钟',false]];
 return `<div class="vx-table"><table><thead><tr><th>最终计划指标</th><th>固定队列追加</th><th>动态重排</th><th>动态相对基准</th></tr></thead><tbody>${rows.map(([label,k,unit,up])=>{const a=c.baseline[k],b=c.optimized[k],d=a===null||b===null?null:Number((b-a).toFixed(2));return `<tr><th>${label}</th><td>${vxNum(a,unit)}</td><td>${vxNum(b,unit)}</td><td class="${d===null||!d?'':(up?d>0:d<0)?'vx-gain':'vx-loss'}">${d===null?'不可比较':d===0?'持平':(d>0?'+':'')+snowNum(d)+(k==='on_time_rate'?' 个百分点':unit)}</td></tr>`;}).join('')}</tbody></table></div><details><summary>实验规则与指标口径</summary><p>${E(c.method)}</p><p>这些是计划仿真结果，不是实车测量；新增需求序列提前生成，按模拟时间逐次释放。</p></details>`;
}
function vxReport(p){return `<section class="vx-report"><h2>本次调度实验结果</h2><p>${E(S.snowline.inputs.road_network.scenario?.name||'配送仿真')} · ${S.vehicles.length} 辆车 · ${p?.evaluation?.total_orders||S.snowline.inputs.orders.length} 单${p?.dynamic_config?' · 随机种子 '+p.dynamic_config.seed:''}</p>${vxTable(p)}<div class="vx-actions"><button class="btn primary" data-action="vx-export">下载实验结果</button><button class="btn" data-action="vx-replay">回到起点重播</button><button class="btn" data-action="flow-home">返回开始</button></div></section>`;}
snowlineView=function(){let html=vxOldSnow();const root=vxRoot(),p=stPlan();if(FLOW.home||RG.open||ST.busy||!p||!html.includes('class="st-studio'))return html;
 const experiment=root.comparison;
 const controls=experiment?`<section class="vx-controls" aria-label="调度方案对比"><div><button class="btn ${VX.mode==='dynamic'?'primary':''}" data-action="vx-mode:dynamic" aria-pressed="${VX.mode==='dynamic'}">动态重排</button><button class="btn ${VX.mode==='append'?'primary':''}" data-action="vx-mode:append" aria-pressed="${VX.mode==='append'}">固定队列追加</button></div><p>当前回放：${VX.mode==='dynamic'?'动态重排未出发任务':'保留原队列，新增任务队尾追加'}。切换保留当前模拟时刻。</p><label><input id="vx-pause" type="checkbox" ${VX.pauseEvents?'checked':''}> 新需求出现时暂停讲解</label></section><section class="vx-decision" id="vx-decision" aria-live="polite"></section>`:'';
 html=html.replace('<div class="st-main-grid">',controls.replace('<section class="vx-decision" id="vx-decision" aria-live="polite"></section>','').replace('</label></section>','</label><button class="btn small" data-action="vx-results">查看本次结果</button></section>')+'<div class="st-main-grid">');
 if(experiment)html=html.replace('<div class="st-map-canvas">','<section class="vx-decision" id="vx-decision" aria-live="polite"></section><div class="st-map-canvas">');
 html=html.replace(/<p id="dv-event-current"[\s\S]*?<\/p>/,'');
 return html+`<section class="vx-results" id="vx-final" hidden>${vxReport(root)}</section>`;
};
stComparison=function(){return vxTable(vxRoot());};
function vxDecision(){const p=stPlan(),e=p?.dynamic_events?.filter(e=>e.at_min<=ST.minute+1e-9).at(-1);if(!e)return '<strong>等待临时需求</strong><p>播放后，新订单将按相同随机序列到达两种方案。</p>';
 const d=e.decision,order=S.snowline.inputs.orders.find(o=>o.order_id===e.order_id),previous=p.dynamic_events[p.dynamic_events.indexOf(e)-1]?.routes||p.dynamic_initial_routes||[],changed=(e.routes||[]).filter(r=>JSON.stringify(r.road_ids)!==JSON.stringify(previous.find(v=>v.vehicle_id===r.vehicle_id)?.road_ids)).map(r=>r.vehicle_id);
 return `<strong>第 ${e.at_min} 分钟 · ${E(nodeName(e.node_id))} 新增 ${E(e.order_id)}${order?' · '+snowNum(order.weight_kg)+' kg':''}</strong><p>${e.vehicle_id?'交给 '+E(e.vehicle_id):'暂未找到可行安排'}。${E(e.reason||'按本次调度规则重新安排。')}${d?.relocation?` 调整后，本单位于车辆队列第 ${d.insertion_position} 位。`:d?` 本次插入有 ${d.feasible_vehicles} 辆车、${d.feasible_insertions} 个可行位置，选择位置 ${d.insertion_position}，新增风险加权成本 ${snowNum(d.extra_risk_cost)}（非里程）。`:''}</p><p>保持已出发任务 ${e.locked_orders.length} 单；分配变化 ${e.reassigned.length} 单；路线变化：${E(changed.join('、')||'无')}；待处理 ${e.pending.length} 单。</p><div class="vx-actions"><button class="btn small" data-action="vx-route">${VX.before?'显示调整后路线':'查看事件前路线'}</button>${!ST.playing?'<button class="btn primary small" data-action="st-play">继续播放</button>':''}<small>${VX.before?'地图虚线为事件发生前的计划路线；车辆仍停留在当前时刻。':'地图显示当前时刻的调度路线。'}</small></div>`;
}
stDraw=function(){
 const p=stPlan();if(p?.comparison||vxRoot()?.comparison){if(VX.last!==null&&ST.playing&&VX.pauseEvents&&ST.minute>VX.last){const e=p.dynamic_events.find(e=>e.at_min>VX.last+1e-9&&e.at_min<=ST.minute+1e-9);if(e){ST.minute=e.at_min;ST.playing=false;VX.before=false;}}}
 vxOldDraw();
 const box=$('#vx-decision');if(box){const h=vxDecision();if(box.innerHTML!==h)box.innerHTML=h;}
 if(VX.before&&$('#st-route-layer')){const es=p.dynamic_events.filter(e=>e.at_min<=ST.minute),e=es.at(-1),routes=es.at(-2)?.routes||p.dynamic_initial_routes;if(e&&routes)$('#st-route-layer').innerHTML=routes.map(r=>`<polyline points="${stPath(r)}" fill="none" stroke="#263d33" stroke-width="3" stroke-dasharray="7 5"/>`).join('');}
 const end=$('#vx-final');if(end)end.hidden=ST.minute<stEnd();VX.last=ST.minute;
};
async function vxDemo(dynamicOptions={}){
 if(ST.busy||RG.busy||OP.busy)return;FLOW.home=false;RG.open=false;ST.busy=true;ST.playing=false;VX.mode='dynamic';render();
 try{const region=await geoFetch('realmaps/kanas.json'),center=region.nodes.reduce((a,b)=>Math.hypot(a.display_x-500,a.display_y-350)<Math.hypot(b.display_x-500,b.display_y-350)?a:b),selected=[],remaining=region.nodes.filter(n=>n.id!==center.id);
 for(let i=0;i<18&&remaining.length;i++){const refs=selected.length?selected:[center];let best=0,score=-1;remaining.forEach((n,j)=>{const d=Math.min(...refs.map(s=>(s.display_x-n.display_x)**2+(s.display_y-n.display_y)**2));if(d>score){score=d;best=j;}});selected.push(remaining.splice(best,1)[0]);}
 await api('/api/geo/simulate',{region_id:'kanas',depot_nodes:[center.id],tasks:selected.map(n=>({node_id:n.id,task_type:'supply'})),vehicle_count:6,speed_kmh:15,capacity_kg:150,deadline_min:360,dynamic:{enabled:true,count:4,min_gap:4,max_gap:12,seed:7,...dynamicOptions}});
 ST.busy=false;ST.signature='';stSync();ST.mode='drive';VX.pauseEvents=true;VX.last=0;ST.playing=true;view='snowline';render();toast('演示开始：临时需求出现时会暂停，说明调度原因。');
 }catch(e){ST.busy=false;FLOW.home=true;render();toast('演示未能生成：'+e.message,true);}
}
handle=async function(action){
 if(action==='vx-demo')return vxDemo();
 if(action==='vx-results'){ST.playing=false;epStopVoice();modal('本次实验结果',vxReport(vxRoot()));return;}
 if(action==='vx-export'){const p=vxRoot();const content={scenario:S.snowline.inputs.road_network.scenario,config:p.dynamic_config,comparison:p.comparison?{baseline:p.comparison.baseline,optimized:p.comparison.optimized,method:p.comparison.method}:null,events:p.dynamic_events,orders:S.snowline.inputs.orders};const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='AlpineOps-experiment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
 if(action==='vx-replay'){if($('#modal')?.open)closeModal();FLOW.home=false;RG.open=false;view='snowline';ST.minute=0;VX.last=0;VX.before=false;ST.routeKey='';ST.playing=true;render();return;}
 if(action==='vx-route'){VX.before=!VX.before;ST.playing=false;ST.routeKey='';stDraw();return;}
 if(action?.startsWith('vx-mode:')){const root=vxRoot();if(!root?.comparison)return;VX.mode=action.slice(8);VX.last=null;VX.before=false;ST.routeKey='';ST.cache=null;ST.playing=false;ST.minute=Math.min(ST.minute,stEnd());epStopVoice();render();return;}
 if(action==='st-play'){VX.before=false;ST.routeKey='';VX.last=ST.minute>=stEnd()?0:ST.minute;}
 if(action==='flow-home'&&$('#modal')?.open)closeModal();
 return vxOldHandle(action);
};
document.addEventListener('change',e=>{if(e.target.id==='vx-pause')VX.pauseEvents=e.target.checked;});
document.addEventListener('input',e=>{if(e.target.id==='st-seek'){if(ST.mode==='drive'&&ST.minute>=stEnd()-.011)ST.minute=stEnd();VX.last=ST.minute;VX.before=false;ST.routeKey='';stDraw();}});
if(S)render();
