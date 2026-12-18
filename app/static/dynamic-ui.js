'use strict';
const DYN={enabled:false,count:4,dispatch_hold_min:0,light_capacity_kg:0,min_gap:4,max_gap:12,seed:7};
const DV_DEFAULT={...DYN};
function dvRules(){
 return {
 'geo-count':['生成任务数',1,40,true],
 'geo-vehicles':['车辆数量',Math.max(1,RG.depots.length),12,true,'vehicle_count'],
 'geo-capacity':['单车载重',10,500,false,'capacity_kg','kg'],
 'geo-speed':['模拟车速',5,30,false,'speed_kmh','km/h'],
 'geo-deadline':['完成时限',15,600,false,'deadline_min','分钟'],
 'op-vehicles':['车辆数量',Math.max(1,geoDraftFromState()?.depot_nodes.length||1),12,true,'vehicle_count'],
 'op-capacity':['单车载重',10,500,false,'capacity_kg','kg'],
 'op-speed':['模拟车速',5,30,false,'speed_kmh','km/h'],
 'op-deadline':['完成时限',15,600,false,'deadline_min','分钟'],
 'op-iterations':['求解迭代',0,1500,true],
 'op-seed':['求解种子',0,2147483647,true],
 'dv-count':['新增需求数',1,Math.max(1,Math.min(8,40-RG.tasks.length)),true,'dynamic.count'],
 'dv-min_gap':['最短到达间隔',1,30,true,'dynamic.min_gap','分钟'],
 'dv-max_gap':['最长到达间隔',Math.max(1,Math.min(30,Number($('#dv-min_gap')?.value)||DYN.min_gap)),60,true,'dynamic.max_gap','分钟'],
 'dv-light_capacity_kg':['小车载重',0,500,false,'dynamic.light_capacity_kg','kg'],
 'dv-dispatch_hold_min':['暂缓发车上限',0,10,true,'dynamic.dispatch_hold_min','分钟'],
 'dv-seed':['随机种子',0,2147483647,true,'dynamic.seed']};
}
function dvRule(el){
 const cap=id=>{const v=Number($(id)?.value);return v>=10&&v<=500?v:500;};
 if(el.dataset?.geoWeight!==undefined)return ['第 '+(Number(el.dataset.geoWeight)+1)+' 单重量',.1,cap('#geo-capacity'),false,'tasks.'+el.dataset.geoWeight+'.weight_kg','kg'];
 if(el.dataset?.opWeight!==undefined){const i=S.snowline.inputs.orders.filter(o=>!o.dynamic).findIndex(o=>o.order_id===el.dataset.opWeight);return [el.dataset.opWeight+' 重量',.1,cap('#op-capacity'),false,'tasks.'+i+'.weight_kg','kg'];}
 return dvRules()[el.id];
}
function dvRange(rule){return rule[1]+'–'+rule[2]+(rule[5]?' '+rule[5]:'')+(rule[3]?'（整数）':'');}
function dvMessage(el,rule){
 const n=Number(el.value);
 if(rule[4]?.startsWith('tasks.')&&rule[2]<500&&n>rule[2])return rule[0]+'超过单车载重 '+rule[2]+' kg，请修改重量或提高载重';
 return el.value.trim()===''||!Number.isFinite(n)||n<rule[1]||n>rule[2]||(rule[3]&&!Number.isInteger(n))?rule[0]+'：请输入 '+dvRange(rule):'';
}
function dvMark(el,message,focus=false){
 el.setAttribute('aria-invalid',message?'true':'false');
 const hint=el.nextElementSibling;
 if(hint?.classList.contains('dv-hint')){hint.textContent=message||'可选范围：'+dvRange(dvRule(el));hint.classList.toggle('dv-invalid',!!message);}
 if(focus){for(let parent=el.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;el.focus();el.scrollIntoView?.({block:'nearest'});}
}
function dvInputs(){return [...document.querySelectorAll('.geo-editor input[type=number], .op-panel input[type=number]')].filter(el=>dvRule(el));}
function dvHints(){
 if(!document.createElement)return;
 dvInputs().forEach((el,i)=>{
   const rule=dvRule(el);el.min=rule[1];el.max=rule[2];el.step=rule[3]?'1':'any';
   const hint=document.createElement('small');hint.className='dv-hint';hint.id='dv-hint-'+i;hint.setAttribute('aria-live','polite');el.after(hint);el.setAttribute('aria-describedby',hint.id);dvMark(el,dvMessage(el,rule));
 });
}
function dvValidate(mode){
 const geo=mode!=='op',cap=$('#'+(geo?'geo':'op')+'-capacity');
 for(const el of dvInputs()){
   if(geo?el.id.startsWith('op-')||el.dataset.opWeight!==undefined:!el.id.startsWith('op-')&&el.dataset.opWeight===undefined)continue;
   if(el.id.startsWith('dv-')&&!DYN.enabled)continue;
   if(mode==='generate'&&el.id!=='geo-count')continue;
   if(mode==='geo'&&el.id==='geo-count')continue;
   const rule=dvRule(el);let message=dvMessage(el,rule);
   if(!message&&mode!=='generate'&&cap&&rule[4]?.startsWith('tasks.')&&Number(el.value)>Number(cap.value))message=rule[0]+'超过单车载重 '+cap.value+' kg，请修改重量或提高载重';
   if(!message&&el.id==='dv-count'&&RG.tasks.length+Number(el.value)>40)message='初始任务与新增需求合计最多 40 单，请减少任务数';
   if(message){dvMark(el,message,true);toast(message,true);return false;}
 }
 return true;
}
function dvServerError(error){
 const detail=error.details?.[0];if(!detail)return;
 let field=dvInputs().find(el=>dvRule(el)[4]===detail.field);
 if(!field&&view!=='snowline'&&detail.field?.startsWith('tasks.')){OP.search='';OP.status='all';view='orders';render();field=dvInputs().find(el=>dvRule(el)[4]===detail.field);}
 if(field)dvMark(field,detail.message||error.message,true);
}
function dvPlanError(plan,focus=false){
 const c=plan?.constraint_check||{},hints=[];
 if(c.capacity_violations)hints.push(['capacity_kg','载重约束未通过：提高单车载重或车辆数量，或减少任务重量。']);
 if(c.time_window_violations||c.route_time_violations)hints.push(['deadline_min','时间约束未通过：延长完成时限，或缩小配送范围。']);
 if(!hints.length)hints.push(['','有任务未能分配；请检查配送站、任务点和可用车辆。']);
 if(focus){const el=dvInputs().find(e=>dvRule(e)[4]===hints[0][0]);if(el)dvMark(el,hints[0][1],true);}
 return {message:hints.map(h=>h[1]).join(' ')};
}
const dvOldDraft=geoDraft,dvOldFromState=geoDraftFromState,dvOldGeoLoad=geoLoad;
geoDraft=function(){return {...dvOldDraft(),dynamic:{...DYN}};};
geoDraftFromState=function(){
 const d=dvOldFromState(),p=stPlan();if(!d||!p?.dynamic_config)return d;
 const tasks=d.tasks.filter((_,i)=>!S.snowline.inputs.orders[i].dynamic);
 return {...d,tasks,generate_count:tasks.length,dynamic:{...p.dynamic_config}};
};
geoLoad=async function(id,restore=null){
 const previous={...DYN},prevId=RG.id;
 if(!RG.data&&restore?.dynamic)Object.assign(DYN,DV_DEFAULT,restore.dynamic);
 const result=await dvOldGeoLoad(id,restore);
 if(RG.id===id&&(id!==prevId||restore)){
   const saved=restore?restore.dynamic:FLOW.drafts.get(id)?.dynamic;
   Object.assign(DYN,DV_DEFAULT,saved||(id===prevId&&!restore?previous:{}));geoSave();render();
 }
 return result;
};
function dvControl(){
 const field=(key,label)=>`<label>${label}<input id="dv-${key}" type="number" value="${E(DYN[key])}"></label>`;
 return `<section class="dv-config"><label><input id="dv-enabled" type="checkbox" ${DYN.enabled?'checked':''}> 动态需求（DVRP）</label><p>运行途中随机出现新订单；已开始的任务继续，未出发任务重新分配。</p><div class="op-fields" id="dv-settings" ${DYN.enabled?'':'hidden'}>${field('count','新增需求数')}${field('min_gap','最短间隔（分钟）')}${field('max_gap','最长间隔（分钟）')}${field('seed','随机种子')}</div><details id="dv-dispatch-settings" ${DYN.enabled?'':'hidden'}><summary>发车策略</summary>${field('light_capacity_kg','小车载重（kg，0 为同型车队）')}${field('dispatch_hold_min','大载重车辆暂缓发车上限（分钟，0 为关闭）')}<p>轻单可以优先交给小车。派给大车时可短暂等候，时限不足则提前出发。</p></details></section>`;
}
const dvOldSnow=snowlineView,dvOldEnd=stEnd,dvOldDraw=stDraw,dvOldStatus=stStatus,dvOldComparison=stComparison;
const dvOldOpRows=opRows,dvOldOpParams=opParams;
opRows=function(p,t){return dvOldOpRows(p,t).filter(r=>!r.dynamic||r.ready_time_min<=t);};
opParams=function(){
 const html=dvOldOpParams();if(!stPlan()?.dynamic_events)return html;
 return html.replace(/<label>求解迭代<input id="op-iterations"[^>]*><\/label>/,'<input type="hidden" id="op-iterations" value="0">')
 .replace(/<label>随机种子<input id="op-seed"[^>]*><\/label>/,'<input type="hidden" id="op-seed" value="7"><p>动态到达间隔和随机种子可在任务配置中修改。</p>');
};
stComparison=function(){const p=stPlan();return p?.dynamic_events?`<div class="st-comparison"><b>动态重排结果</b><p>按到达事件重排；最终待处理 ${p.unassigned_orders.length} 单${p.unassigned_orders.length?'：'+p.unassigned_orders.map(E).join('、'):''}。动态场景不与静态里程直接比较。</p></div>`:dvOldComparison();};
stEnd=function(){return Math.max(dvOldEnd(),...(stPlan()?.dynamic_events||[]).map(e=>e.at_min));};
stStatus=function(r){
 if(stPlan()?.dynamic_events&&ST.mode==='drive'){
   const leg=r.legs.find(l=>l.order_id.startsWith('pickup:')&&l.departure_min<=ST.minute&&ST.minute<l.arrival_min);
   if(leg)return '前往配送站取货';
 }
 return dvOldStatus(r);
};
function dvEventsHTML(p){
 return `<section class="dv-events"><h2>动态调度事件</h2><details><summary>查看完整重排记录（${p.dynamic_events.length} 次）</summary><ol>${p.dynamic_events.map(e=>`<li>第 ${e.at_min} 分钟 · ${E(e.order_id)} · ${E(nodeName(e.node_id))} → ${E(e.vehicle_id||'待处理')}${e.reassigned.length?`<ul>${e.reassigned.map(r=>`<li>${E(r.order_id)}：${E(r.before||'待处理')} → ${E(r.after||'待处理')}</li>`).join('')}</ul>`:''}</li>`).join('')}</ol></details></section>`;
}
snowlineView=function(){
 let html=dvOldSnow();
 if(RG.open&&html.includes('class="geo-editor"'))return html.replace('</aside>',dvControl()+'</aside>').replace('</div><div class="geo-grid">','</div>'+(RG.error?'<p class="dv-error" role="alert">'+E(RG.error)+'</p>':'')+'<div class="geo-grid">');
 const p=stPlan();if(!p?.dynamic_events||!html.includes('class="st-studio"'))return html;
 return html.replace('class="st-studio"','class="st-studio dv-stage"')
  .replace(/<button[^>]+data-action="st-mode:solve"[^>]*>[^<]*<\/button>/,'')
  .replace('较基线风险成本改善','最终待处理').replace(/(<span>最终待处理<\/span>)<b>[\s\S]*?<\/b>/,`$1<b>${p.unassigned_orders.length}<small> 单</small></b>`)
  .replace('不含返仓 · 约束检查通过','包含取货行驶 · 已分配任务通过约束')
  .replace('查看优化曲线、方案对比与事件','查看动态结果与配送记录')
  .replace(/(<em id="st-completed">[^<]*<\/em>)<small>[^<]*<\/small>/,'$1<small id="dv-released"></small>')
  .replace('<div class="st-map-canvas">','<p id="dv-event-current" role="status">等待新需求出现</p><div class="st-map-canvas">')
  +dvEventsHTML(p);
};
stDraw=function(){
 dvOldDraw();const status=$('#dv-event-current'),p=stPlan();
 if(!status||!p?.dynamic_events)return;
 const elapsed=p.dynamic_events.filter(e=>e.at_min<=ST.minute),e=elapsed.at(-1);
 const released=$('#dv-released');if(released)released.textContent=' / '+S.snowline.inputs.orders.filter(o=>!o.dynamic||o.ready_time_min<=ST.minute).length+' 单已出现';
 const next=e?`第 ${e.at_min} 分钟：${e.order_id} 到达 ${nodeName(e.node_id)}，${e.vehicle_id?'分配给 '+e.vehicle_id:'暂未分配'}；另有 ${e.reassigned.length} 单改派或状态变化，${e.pending.length} 单待处理。`:'等待新需求出现';
 if(status.textContent!==next)status.textContent=next;
};
const dvOldRender=render;
render=function(){dvOldRender();dvHints();};
const dvOldHandle=handle;
handle=async function(action){
 if(action==='geo-simulate'){if(!dvValidate('geo'))return;if(DYN.enabled)for(const key of ['count','min_gap','max_gap','seed','dispatch_hold_min','light_capacity_kg']){const field=$('#dv-'+key);if(field)DYN[key]=Number(field.value);}}
 if(action==='geo-generate'&&!dvValidate('generate'))return;
 if(action==='op-run'&&!dvValidate('op'))return;
 return dvOldHandle(action);
};
document.addEventListener('input',e=>{const rule=dvRule(e.target);if(rule)dvMark(e.target,dvMessage(e.target,rule));if(e.target.id==='dv-min_gap'){const max=$('#dv-max_gap');if(max){const r=dvRule(max);max.min=r[1];dvMark(max,dvMessage(max,r));}}if(['geo-capacity','op-capacity'].includes(e.target.id)){for(const input of dvInputs()){const r=dvRule(input);if(r[4]?.startsWith('tasks.')){input.max=r[2];dvMark(input,dvMessage(input,r));}}}});
document.addEventListener('change',e=>{
 const el=e.target,rule=dvRule(el);
 if(rule&&dvMessage(el,rule)){dvMark(el,dvMessage(el,rule));e.stopImmediatePropagation();return;}
 if(el.id==='dv-enabled'){DYN.enabled=el.checked;$('#dv-settings').hidden=!DYN.enabled;const dispatch=$('#dv-dispatch-settings');if(dispatch)dispatch.hidden=!DYN.enabled;geoSave();}
 else if(el.id.startsWith('dv-')&&Object.hasOwn(DYN,el.id.slice(3))){DYN[el.id.slice(3)]=Number(el.value);geoSave();}
},true);
if(S)render();
