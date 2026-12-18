'use strict';
const OP={maps:[],busy:false,vehicle:'',search:'',status:'all',draft:null,key:'',params:{}};
function opMapChoices(){
 const saved=OP.maps.filter(m=>m.id!==S.map?.id);
 return `<section class="op-switch"><header><strong>切换地图环境</strong><span>当前：${E(mapMeta(S).name)}</span></header><div class="op-choices">${[['kanas','新疆 · 喀纳斯'],['lhasa','西藏 · 拉萨']].map(([id,title])=>`<button data-action="op-region:${id}" ${OP.busy?'disabled':''}><img src="realmaps/${id}.svg" alt=""><b>${title}</b><small>配置真实地图任务 →</small></button>`).join('')}${ST_SCENES.map(([id,name,v,o])=>`<button data-action="op-scene:${id}" ${OP.busy?'disabled':''}><img src="terrain-studio.svg" alt=""><b>${name}</b><small>${v} 车 · ${o} 单 · 运行 →</small></button>`).join('')}</div><details open><summary>已保存的地图与方案（${saved.length}）</summary><div class="op-saved">${saved.map(m=>`<button class="btn" data-action="op-saved:${E(m.id)}" ${OP.busy?'disabled':''}>${E(m.name)} · ${m.vehicle_count} 辆</button>`).join('')||'暂无其他已保存工作区'}</div></details></section>`;
}
function opRows(p,t){
 const stops=new Map();if(p.status==='SUCCESS')for(const r of p.vehicles)for(const s of r.stops)stops.set(s.order_id,{...s,vehicle:r.vehicle_id});
 return S.snowline.inputs.orders.map(o=>{const s=stops.get(o.order_id);return {...o,stop:s,status:!s?'未分配':s.finish_min<=t?'已送达':s.service_start_min<=t?'在站服务':'待送达'};});
}
function opMap(p,rows){
 const routes=p.status==='SUCCESS'?p.vehicles.filter(r=>r.orders.length&&(!OP.vehicle||r.vehicle_id===OP.vehicle)):[];
 const delivered=new Set(rows.filter(r=>r.status==='已送达'&&(!OP.vehicle||r.stop?.vehicle===OP.vehicle)).map(r=>r.destination_node));
 return stMapBase().replace('山地车队调度地图，可拖动平移、滚轮缩放，点击车辆查看任务','方案回放路线与车辆位置').replace('<g id="st-delivered"></g>',(geoIsReal()||typeof mbOrders==="function")&&typeof mcStagePoints==='function'?'<g id="mc-op-points"></g>':`<g>${S.nodes.filter(n=>delivered.has(n.id)).map(n=>`<circle cx="${n.x}" cy="${n.y}" r="7" fill="#21865c" stroke="white" stroke-width="2"/>`).join('')}</g>`).replace('<g id="st-route-layer"></g>',`<g>${routes.map(r=>`<polyline points="${stPath(r)}" fill="none" stroke="${stColor(r,p.vehicles.indexOf(r))}" stroke-width="4" opacity=".8"/>`).join('')}</g>`).replace('<g id="st-markers"></g>',`<g>${routes.map(r=>{const q=stPosition(r,ST.minute);return `<g transform="translate(${q.x},${q.y})"><circle r="8" fill="${stColor(r,p.vehicles.indexOf(r))}" stroke="white" stroke-width="2"/><text y="-13" text-anchor="middle" font-size="12" paint-order="stroke" stroke="white" stroke-width="3">${E(r.vehicle_id)}</text></g>`;}).join('')}</g>`);
}
function opField(id,title,v,min,max,step=1){return `<label>${title}<input id="op-${id}" data-op-param="${id}" type="number" value="${E(OP.params[id]??v)}" min="${min}" max="${max}" step="${step}"></label>`;}
function opParams(){
 const a=geoDraftFromState();
 return `<section class="op-panel"><h2>调整参数并重新求解</h2><p>${a?'修改后创建独立方案，采用默认通行条件，不继承手动封路；原工作区保留。':'重新计算当前工作区的调度方案。'}</p><div class="op-fields">${a?opField('vehicles','模拟车辆',a.vehicle_count,1,12)+opField('capacity','单车载重 kg',a.capacity_kg,10,500,.1)+opField('speed','车速 km/h',a.speed_kmh,5,30,.1)+opField('deadline','完成时限 min',a.deadline_min,15,600):''}${opField('iterations','求解迭代',700,0,1500)}${opField('seed','随机种子',7,0,2147483647)}</div><button class="btn primary" data-action="op-run" ${OP.busy?'disabled':''}>${OP.busy?'正在计算…':'应用并重新求解'}</button></section>`;
}
function opPage(kind){
 stSync();const p=stPlan(),m=S.snowline,key=S.map?.id+'|'+S.meta?.version;if(OP.key!==key){OP.key=key;OP.vehicle='';OP.draft=null;OP.params={};}
 if(!p)return `<section class="op-panel"><h2>当前工作区没有调度结果</h2><p>先在调度中心配置任务并运行仿真；运行后这里会显示本次方案的地图、车辆与任务进度。</p><button class="btn primary" data-action="geo-open">配置真实地图任务</button> <button class="btn" data-action="op-demo">查看合成场景</button></section>${opMapChoices()}`;
 const rows=opRows(p,ST.minute),done=rows.filter(r=>r.status==='已送达').length,profiles=new Map(m.inputs.vehicle_profile.vehicles.map(v=>[v.vehicle_id,v]));
 const map=`<section class="op-panel op-map"><header><h2>方案回放地图</h2><span>${E(mapMeta(S).name)}</span></header>${opMap(p,rows)}${geoIsReal()?geoSource(geoNetwork().source):'合成场景 · 模拟位置'}<label class="op-time">模拟第 ${snowNum(ST.minute)} 分钟 <input id="op-minute" aria-label="模拟回放时间" type="range" min="${m.now_min}" max="${Math.max(m.now_min+1,stEnd())}" step=".1" value="${ST.minute}"></label></section>`;
 const kpis=`<div class="op-kpis">${[['已模拟送达',done+' / '+rows.length],['计划用车',p.objective.vehicles_used+' 辆'],['计划里程',snowNum(p.objective.total_distance_km)+' km'],['方案状态',p.status==='SUCCESS'?'可行':'不可行']].map(([l,v])=>`<div><small>${l}</small><b>${v}</b></div>`).join('')}</div>`;
 const fleet=`<section class="op-panel"><h2>车辆分配与载重</h2><label>地图车辆 <select id="op-vehicle"><option value="">全部车辆</option>${p.vehicles.map(r=>`<option ${r.vehicle_id===OP.vehicle?'selected':''}>${E(r.vehicle_id)}</option>`).join('')}</select></label>${p.vehicles.filter(r=>!OP.vehicle||r.vehicle_id===OP.vehicle).map(r=>{const cap=profiles.get(r.vehicle_id)?.capacity_kg||0,delivered=rows.filter(o=>o.stop?.vehicle===r.vehicle_id&&o.status==='已送达').length;return `<div class="op-vehicle"><b>${E(r.vehicle_id)}</b> · ${delivered}/${r.orders.length} 单已模拟送达 · ${snowNum(r.distance_km)} km <progress max="${cap||1}" value="${Math.min(cap,r.load_kg)}"></progress><small>${snowNum(r.load_kg)} / ${cap} kg · ${r.constraint_violations.length?'存在约束冲突':r.orders.length?'已分配':'空闲'}</small></div>`;}).join('')}</section>`;
 const shown=rows.filter(r=>(OP.status==='all'||r.status===OP.status)&&[r.order_id,nodeName(r.destination_node),r.stop?.vehicle,r.task_label].join(' ').toLowerCase().includes(OP.search.toLowerCase()));
 const orders=`<section class="op-panel"><h2>任务明细</h2><div class="op-fields"><label>查找任务<input id="op-search" value="${E(OP.search)}" placeholder="编号、地点、车辆或类型"></label><label>回放状态<select id="op-status">${[['all','全部'],...['已送达','在站服务','待送达','未分配'].map(s=>[s,s])].map(([v,l])=>`<option value="${v}" ${v===OP.status?'selected':''}>${l}</option>`).join('')}</select></label></div><div class="op-table"><table><thead><tr><th>任务 / 地点</th><th>类型与重量</th><th>车辆 / 状态</th><th>完成 / 截止（分）</th></tr></thead><tbody>${shown.map(r=>`<tr><td>${E(r.order_id)} · ${E(nodeName(r.destination_node))}</td><td>${geoIsReal()&&!r.dynamic?`<select data-op-type="${E(r.order_id)}" aria-label="${E(r.order_id)} 类型">${Object.entries(RG_TYPES).map(([id,t])=>`<option value="${id}" ${id===(OP.draft?.[r.order_id]?.task_type||r.task_type)?'selected':''}>${t.label}</option>`).join('')}</select> <input data-op-weight="${E(r.order_id)}" aria-label="${E(r.order_id)} 重量" type="number" min=".1" max="500" step=".1" value="${E(OP.draft?.[r.order_id]?.weight_kg??r.weight_kg)}"> kg`:`${E(r.task_label||'配送')} · ${r.weight_kg} kg`}</td><td>${E(r.stop?.vehicle||'—')} · ${r.status}</td><td>${r.stop?.finish_min??'—'} / ${r.due_time_min}</td></tr>`).join('')||'<tr><td colspan="4">没有匹配任务</td></tr>'}</tbody></table></div></section>`;
 return `<p class="op-caption">查看同一调度方案的模拟回放。送达进度随时间轴变化，不是实车状态。<button class="btn" data-action="op-replay">打开完整播放</button></p>${kpis}${kind==='overview'?opMapChoices():''}<div class="op-grid">${map.replace('id="st-map"','id="op-svg"')}${kind==='overview'? `<section class="op-panel"><h2>结果与下一步</h2>${stComparison()}<p>未分配或未通过约束：${p.unassigned_orders.length} 单 · ${m.feasible_graph.blocked_edges.length} 条路段受限</p><button class="btn" data-view="fleet">查看车辆负载</button> <button class="btn" data-view="orders">查看任务进度</button></section>`:kind==='fleet'?fleet:opParams()}</div>${kind==='orders'?orders:opParams()}`;
}
const opOldSnow=snowlineView,opOldHandle=handle,opOldHeading=heading,opOldFleet=fleetView,opOldOrders=ordersView,opOldOverview=overview;
snowlineView=function(){return opMapChoices()+opOldSnow();};
overview=()=>currentMode()==='live'&&!S.snowline?opOldOverview():opPage('overview');
fleetView=()=>!S.snowline?opOldFleet():opPage('fleet');
ordersView=()=>!S.snowline?opOldOrders():opPage('orders');
heading=function(){return ['overview','fleet','orders'].includes(view)?`<h1 class="op-heading">${names[view]}</h1>`:opOldHeading();};
async function opLoadMaps(){try{OP.maps=(await api('/api/maps')).maps||[];render();}catch{}}
handle=async function(action){
 if(!action?.startsWith('op-')){const result=await opOldHandle(action);if(/^(geo-simulate|st-load|st-disruption|map-switch)/.test(action||''))opLoadMaps();return result;}
 if(OP.busy||RG.busy||ST.busy)return;
 if(action==='op-replay'||action==='op-demo'){ST.mode='drive';ST.playing=false;RG.open=false;view='snowline';render();window.scrollTo(0,0);return;}
 if(action.startsWith('op-region:')){RG.open=true;ST.playing=false;view='snowline';window.scrollTo(0,0);if(!RG.started){await geoBoot();}if(RG.id!==action.slice(10))await geoLoad(action.slice(10));else render();return;}
 if(action.startsWith('op-scene:')){RG.open=false;view='snowline';await stRun('/api/studio/scenario',{scenario:action.slice(9)});opLoadMaps();return;}
 if(action.startsWith('op-saved:')){OP.busy=true;ST.playing=false;render();try{await api('/api/maps/switch',{map_id:action.slice(9)});RG.open=false;ST.mode='drive';view=stPlan()?'snowline':'overview';resetCamera();window.scrollTo(0,0);}catch(e){toast(e.message,true);}finally{OP.busy=false;render();opLoadMaps();}return;}
 if(action==='op-run'){
   const read=id=>{const input=$('#op-'+id);if(!input||!input.value||!input.checkValidity())throw new Error('请检查配置数值：'+id);return Number(input.value);};
   try{
     const iterations=read('iterations'),seed=read('seed'),a=geoDraftFromState();
     let path='/api/snowline/plan',body={expected_map_id:S.map.id,expected_version:S.meta.version,iterations,seed};
     if(a){path='/api/geo/simulate';body={...a,iterations,seed,vehicle_count:read('vehicles'),capacity_kg:read('capacity'),speed_kmh:read('speed'),deadline_min:read('deadline'),tasks:a.tasks.map((t,i)=>({...t,...OP.draft?.[S.snowline.inputs.orders[i].order_id]}))};}
     OP.busy=true;render();await api(path,body);toast(stPlan()?.status==='SUCCESS'?'已更新方案':'新方案不可行，请查看约束与任务状态',stPlan()?.status!=='SUCCESS');opLoadMaps();
   }catch(e){OP.busy=false;render();if(typeof dvServerError==='function')dvServerError(e);toast(e.message,true);return;}
   OP.busy=false;render();
 }
};
document.addEventListener('change',e=>{
 const t=e.target,id=t.id;
 if(id==='op-minute'){ST.minute=Number(t.value);render();$('#op-minute')?.focus();}if(id==='op-vehicle'){OP.vehicle=t.value;render();}if(id==='op-status'){OP.status=t.value;render();}if(id==='op-search'){OP.search=t.value;render();}
 const key=t.dataset?.opWeight||t.dataset?.opType;if(key){OP.draft??=Object.create(null);const row=OP.draft[key]??={};if(t.dataset.opWeight){if(!t.value||!t.checkValidity()){t.value=row.weight_kg??S.snowline.inputs.orders.find(o=>o.order_id===key).weight_kg;return toast('重量应为 0.1–500 kg',true);}row.weight_kg=Number(t.value);}else row.task_type=t.value;}
});
opLoadMaps();
document.addEventListener('input',e=>{const key=e.target.dataset?.opParam;if(key)OP.params[key]=e.target.value;});
