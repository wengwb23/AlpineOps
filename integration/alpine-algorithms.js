'use strict';
// Add controls to the existing docks; leave map import and page layout intact.
const algControl=dvControl, algSnap=stDraw, algSummary=fcSummary, algTable=vxTable;
const algArrivals = {
 uniform:['均匀间隔','范围内各整数分钟等概率。'],
 exponential:['指数型间隔','短间隔更常见，偶尔出现较长空档。'],
 normal:['钟形间隔','大多接近区间中点，过短或过长的间隔较少。'],
 clustered:['成簇到达','约 75% 抽短间隔，约 25% 抽长间隔，模拟连着来单后歇一段。'],
 custom:['自定义权重','每次从下方列出的间隔中按权重抽取。']
};
const algDefaultWeights='4,6\n8,3\n12,1';

function algReadArrival(){
 const profile=$('#alg-arrival');
 if(profile)DYN.arrival_profile=profile.value;
 if(DYN.arrival_profile!=='custom')return true;
 const editor=$('#alg-arrival-weights');
 if(!editor)return true;
 DYN.arrival_weight_text=editor.value;
 const rows=editor.value.trim().split(/\r?\n/).filter(line=>line.trim());
 const weights=rows.map(line=>{
  const cols=line.trim().split(/[,，]/).map(value=>value.trim());
  return cols.length===2&&cols.every(Boolean)?cols.map(Number):[];
 });
 const low=Number($('#dv-min_gap')?.value ?? DYN.min_gap);
 const high=Number($('#dv-max_gap')?.value ?? DYN.max_gap);
 const seen=new Set();
 for(const [i,row] of weights.entries()){
  const [gap,weight]=row;
  if(!Number.isInteger(gap)||gap<low||gap>high||seen.has(gap)||!Number.isFinite(weight)||weight<.000001||weight>1000000){
   toast('自定义分布第 '+(i+1)+' 行无效：间隔须在设定范围内且不重复，权重须在 0.000001–1,000,000。',true);
   editor.focus?.();return false;
  }
  seen.add(gap);
 }
 if(!weights.length||weights.length>60){toast('请填写 1–60 行，每行格式为「分钟,权重」。',true);editor.focus?.();return false;}
 DYN.arrival_weights=weights;geoSave();return true;
}
function algSync(){
 const c=fcConfig(),adp=$('#adp-enabled');
 const allowed=c.model!=='recent'&&!c.adaptive_intensity&&c.enabled&&DYN.enabled;
 if(!allowed)c.adp_enabled=false;
 if(c.adp_enabled)c.adp_variant='deadline';
 if(adp){adp.disabled=!allowed;adp.checked=!!c.adp_enabled;}
 const adaptive=$('#alg-adaptive');
 if(adaptive)adaptive.disabled=c.model==='recent';
}
dvControl=function(){
 const c=fcConfig(), mode=DYN.arrival_profile||'uniform';
 let distribution='';
 const old=algControl().replace(/<label>本次新增需求分布<select id="fc-profile"[\s\S]*?<\/select><\/label>/,field=>{
  distribution=field.replace('本次新增需求分布','新增订单的收货点分布').replace('均匀随机','均匀分布（候选点等概率）').replace('时段热点（模拟规律）','时段热点（每 15 分钟切换）');
  return '';
 });
 const narrow=old.replace('</div></section>',`<label>到达间隔分布<select id="alg-arrival">
 ${Object.entries(algArrivals).map(([id,[label]])=>`<option value="${id}" ${mode===id?'selected':''}>${label}</option>`).join('')}</select></label>
 <p id="alg-arrival-hint">${algArrivals[mode]?.[1]||algArrivals.uniform[1]}</p>
 <div id="alg-arrival-custom" ${mode==='custom'?'':'hidden'}>
 <label>自定义到达间隔<textarea id="alg-arrival-weights" rows="4" spellcheck="false">${E(DYN.arrival_weight_text??(DYN.arrival_weights?.length?DYN.arrival_weights.map(row=>row.join(',')).join('\n'):algDefaultWeights))}</textarea></label>
 <small>每行填写「分钟,权重」。例如 4,6／8,3／12,1 三行分别表示 60%／30%／10%。分钟须在设定的间隔范围内。</small></div>
 ${distribution}
 <p><b>新增订单如何生成</b>　每次按所选分布抽取一个整数分钟间隔，累计得到下一单的出现时刻。收货点按上方分布从选区内的候选点抽取；热点模式每 15 分钟在两个区域之间切换，热点附近更容易来单，其他地点仍可能来单。每单重量从 5、8、12 kg 中抽取，服务时间为 3 分钟，完成时限从订单出现时起计。相同地图、设置与重复实验编号会生成相同订单；预测只参与派车比较。</p>
 <details><summary>混合车队与发车</summary>
 <label>小车载重（kg，0 为关闭）<input id="alg-small" type="number" min="0" max="500" value="${E(DYN.light_capacity_kg??0)}"></label>
 <label>暂缓发车上限（分钟，0 为关闭）<input id="alg-hold" type="number" min="0" max="10" step="1" value="${E(DYN.dispatch_hold_min??0)}"></label>
 </details></div></section>`);
 return narrow.replace('<label>预测未来多少分钟',`<label>预测方法<select id="alg-model"><option value="bayesian">贝叶斯预测</option><option value="recent" ${c.model==='recent'?'selected':''}>近期批次预测</option></select></label>
 <label><input id="alg-adaptive" type="checkbox" ${c.adaptive_intensity?'checked':''} ${c.model==='recent'?'disabled':''}> 根据上一时段修正来单强度</label><label>预测未来多少分钟`);
};
const algHandle=handle;
handle=async function(action){if(action==='geo-simulate'){algSync();if(DYN.enabled&&!algReadArrival())return;}return algHandle(action);};
document.addEventListener('change',e=>{
 const c=fcConfig(),target=e.target;
 if(target.id==='alg-model'){c.model=target.value;if(c.model==='recent')c.adaptive_intensity=false;const box=$('#alg-adaptive');if(box)box.checked=!!c.adaptive_intensity;}
 else if(target.id==='alg-adaptive')c.adaptive_intensity=target.checked;
 else if(target.id==='alg-arrival'){
  DYN.arrival_profile=target.value;
  const custom=$('#alg-arrival-custom'),hint=$('#alg-arrival-hint');
  if(custom)custom.hidden=target.value!=='custom';
  if(hint)hint.textContent=algArrivals[target.value]?.[1]||'';
 }
 else if(target.id==='alg-arrival-weights')DYN.arrival_weight_text=target.value;
 else if(target.id==='alg-small')DYN.light_capacity_kg=Number(target.value);
 else if(target.id==='alg-hold')DYN.dispatch_hold_min=Number(target.value);
 else if(!['fc-enabled','dv-enabled','adp-enabled'].includes(target.id))return;
 algSync();geoSave();
});
stDraw=function(){
 algSnap();
 const f=fcSnapshot(),title=$('#fc-title');
 if(f?.model_version==='recent-batch-v1'&&title)title.textContent=`近期批次预测：未来 ${f.horizon_min} 分钟预计 ${snowNum(f.expected_orders)} 笔任务`;
};
fcSummary=function(p){
 const profile=p?.forecast?.task_attribute_profile;
 return algSummary(p)+(profile?`<p>未来试算订单属性：${E(profile.source)}。</p>`:'');
};

vxTable=function(p){
 const html=algTable(p),cfg=p?.dynamic_config;
 if(!cfg||!p.dynamic_events)return html;
 const mode=cfg.demand_profile==='hotspots'?'每 15 分钟切换热点':'候选点等概率';
 return html+`<details><summary>本次新增订单的生成规则</summary><p>共 ${p.dynamic_events.length} 笔；间隔 ${E(cfg.min_gap)}–${E(cfg.max_gap)} 分钟；地点：${mode}；到达间隔分布：${E(algArrivals[cfg.arrival_profile||'uniform']?.[0]||'均匀间隔')}；重复实验编号：${E(cfg.seed)}。</p></details>`;
};
const adpOldControl=dvControl,adpOldPlan=stPlan,adpOldView=snowlineView,adpOldDecision=vxDecision,adpOldTable=vxTable,adpOldHandle=handle;
dvControl=function(){const c=fcConfig();return adpOldControl().replace('启用预测辅助调度</label>',`启用预测辅助调度</label><label><input id="adp-enabled" type="checkbox" ${c.adp_enabled?'checked':''} ${DYN.enabled&&c.enabled&&c.model!=='recent'&&!c.adaptive_intensity?'':'disabled'}> 同时比较载重与时限感知 ADP</label><small>开启后，贝叶斯在线试算和 ADP 共享 15 分钟窗口、16 组情景和对齐的订单属性。</small>`);};
stPlan=function(){return VX.mode==='adp'&&vxRoot()?.comparison?.adp_plan?vxRoot().comparison.adp_plan:adpOldPlan();};
snowlineView=function(){let h=adpOldView();if(!vxRoot()?.comparison?.adp_plan||FLOW.home||RG.open)return h;h=h.replace('<section class="vx-controls" aria-label="调度方案对比"><div>',`<section class="vx-controls" aria-label="调度方案对比"><div><button class="btn ${VX.mode==='adp'?'primary':''}" data-action="vx-mode:adp" aria-pressed="${VX.mode==='adp'}">ADP 后续成本</button>`);if(VX.mode==='adp')h=h.replace('当前回放：保留原队列，新增任务队尾追加','当前回放：用学习到的后续成本比较当前插入位置');return h;};
vxDecision=function(){const h=adpOldDecision(),e=stPlan()?.dynamic_events?.filter(e=>e.at_min<=ST.minute).at(-1),d=e?.decision;return stPlan()?.strategy==='adp'&&Number.isFinite(d?.estimated_future_change_min)&&Number.isFinite(d?.lookahead_score_min)?h+`<p>ADP估计的后续成本变化：${snowNum(d.estimated_future_change_min)} 分钟；当前插入评分：${snowNum(d.lookahead_score_min)} 分钟。</p>`:h;};
vxTable=function(p){const h=adpOldTable(p),c=p?.comparison;if(!c?.adp)return h;return h+`<details open><summary>ADP 与相同目标对照</summary><p>不使用后续估计：等待出发 ${vxNum(c.response.mean_dynamic_response_min,' 分钟')}；在线情景试运行：${vxNum(c.predictive.mean_dynamic_response_min,' 分钟')}；ADP：${vxNum(c.adp.mean_dynamic_response_min,' 分钟')}。</p><p>ADP计划送达 ${c.adp.delivered} 单、待处理 ${c.adp.pending} 单。模型使用 ${c.adp_plan.adp.training_samples} 个训练状态，推断阶段保持参数冻结。</p></details>`;};
handle=async function(action){if(action==='vx-export'&&vxRoot()?.comparison?.adp){const p=vxRoot(),c=p.comparison,result={scenario:S.snowline.inputs.road_network.scenario,config:p.dynamic_config,comparison:{baseline:c.baseline,reactive:c.optimized,predictive:c.predictive,without_forecast:c.response,uniform_prior:c.uniform_prior,adp:c.adp},adp_model:c.adp_plan.adp,forecast:p.forecast,events:p.dynamic_events,adp_events:c.adp_plan.dynamic_events,orders:S.snowline.inputs.orders};const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='AlpineOps-ADP-experiment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}if(action==='vx-mode:adp'){if(!vxRoot()?.comparison?.adp_plan){toast('请在需求预测设置中勾选ADP后重新运行');return;}return adpOldHandle(action);}return adpOldHandle(action);};
document.addEventListener('change',e=>{if(e.target.id==='adp-enabled'){const c=fcConfig();c.adp_enabled=e.target.checked;if(c.adp_enabled){c.adp_variant="deadline";c.horizon=15;const field=$('#fc-horizon');if(field)field.value=15;}geoSave();}});
document.addEventListener('change',e=>{const c=fcConfig();if(e.target.id==='fc-enabled'){const field=$('#adp-enabled');if(field)field.disabled=!e.target.checked||!DYN.enabled;if(!e.target.checked){c.adp_enabled=false;if(field)field.checked=false;geoSave();}}else if(e.target.id==='fc-horizon'&&c.adp_enabled&&Number(e.target.value)!==15){c.horizon=15;e.target.value=15;geoSave();toast('当前ADP模型使用15分钟窗口；如需其他窗口，请先关闭ADP对照。');}});
document.addEventListener('change',e=>{if(['fc-enabled','dv-enabled','adp-enabled'].includes(e.target.id))algSync();});
if(S)render();
