'use strict';
const rfOldControl=dvControl,rfOldHandle=handle,rfOldDraw=stDraw;
function rfSync(){
 const c=fcConfig(),adp=$('#adp-enabled'),prior=$('#rf-bayesian-prior');
 if(c.model==='recent')c.adaptive_intensity=false;
 if(prior)prior.hidden=c.model==='recent';
 const unavailable=c.model==='recent'||c.adaptive_intensity;
 if(unavailable)c.adp_enabled=false;
 if(c.adp_enabled)c.adp_variant="deadline";
 if(adp){
  if(unavailable)adp.checked=false;
  adp.disabled=unavailable||!DYN.enabled||!c.enabled;
 }
}
dvControl=function(){const c=fcConfig();if(!c.model)c.model='recent';if(!c.recent_window)c.recent_window=28;rfSync();let h=rfOldControl();h=h.replace('<summary>需求预测与学习（可选）</summary>',`<summary>需求预测与学习（可选）</summary><label>预测方法<select id="rf-model"><option value="recent" ${c.model==='recent'?'selected':''}>近期批次预测</option><option value="bayesian" ${c.model==='bayesian'?'selected':''}>原贝叶斯预测 · 保留对照</option></select></label><label>近期记录日期<select id="rf-window">${[7,14,28].map(n=>`<option value="${n}" ${c.recent_window===n?'selected':''}>最近 ${n} 个记录日期</option>`).join('')}</select></label><p>近期模型先估计是否出现接单记录，再估计有记录时的数量。接单时刻表示任务对骑手可用，不等同客户下单时间；未声明覆盖的日期不作为零需求补入。</p>`);if(c.model==='recent'||c.adaptive_intensity)h=h.replace('id="adp-enabled"','id="adp-enabled" disabled');return h;};
handle=async function(action){if(action==='fc-demo'){await vxDemo({count:8,demand_profile:'hotspots',forecast:{enabled:true,model:'recent',recent_window:28,horizon:15,history_source:'demo',adp_enabled:false}});if(!FLOW.home&&vxRoot()?.comparison?.predictive_plan){VX.mode='predictive';ST.routeKey='';ST.minute=0;VX.last=0;render();toast('近期批次预测开始：按历史记录估计后续接单任务。');}return;}if(action==='geo-simulate')rfSync();return rfOldHandle(action);};
stDraw=function(){rfOldDraw();const f=fcSnapshot(),title=$('#fc-title');if(f?.model_version==='recent-batch-v1'&&title)title.textContent=`近期批次预测：未来 ${f.horizon_min} 分钟有接单记录的概率 ${(f.event_probability*100).toFixed(1)}%，预计 ${snowNum(f.expected_orders)} 笔任务`;};
const rfControl=dvControl;
dvControl=function(){const c=fcConfig();return rfControl().replace('<details><summary>贝叶斯先验设置</summary>',`<details id="rf-bayesian-prior" ${c.model==='recent'?'hidden':''}><summary>贝叶斯预测设置</summary><label><input type="checkbox" id="rf-adaptive" ${c.adaptive_intensity?'checked':''}> 根据上一时段来单情况修正预测</label><small>开启后使用在线试算。内置 ADP 对照使用固定强度。</small>`).replace('id="fc-history"','id="rf-history"').replace('下载当前地图的历史数据模板</button>','下载当前地图的历史数据模板</button><p><a href="real-validation/recent/index.html" target="_blank" rel="noopener">查看新旧预测与多车试验结果</a></p>');};
const rfSummary=fcSummary;
fcSummary=function(p){
 const forecast=p?.forecast, profile=forecast?.task_attribute_profile, a=profile?.representative;
 const coverage=forecast?.target?`<p>${E(forecast.target)}。${E(forecast.coverage)}。</p>`:'';
 const attributes=a?`<p>未来试算订单：${E(profile.source)}。代表值为 ${snowNum(a.weight_kg)} kg、服务 ${snowNum(a.service_time_min)} 分钟、接单后 ${snowNum(a.deadline_min)} 分钟内送达。</p>`:'';
 const intensity=forecast?.initial?.model_version==='bayesian-adaptive-v1'?'<p>已启用来单强度修正。</p>':'';
 return rfSummary(p)+coverage+attributes+intensity;
};
document.addEventListener('change',async e=>{const c=fcConfig();if(e.target.id==='rf-model'){c.model=e.target.value;rfSync();geoSave();}else if(e.target.id==='rf-adaptive'){c.adaptive_intensity=e.target.checked;rfSync();geoSave();}else if(e.target.id==='rf-window'){c.recent_window=Number(e.target.value);geoSave();}else if(['fc-enabled','adp-enabled'].includes(e.target.id)){rfSync();geoSave();}else if(e.target.id==='rf-history'){const file=e.target.files?.[0];if(!file)return;try{if(file.size>2*1024*1024)throw new Error('历史文件最大2 MB');const payload=JSON.parse(await file.text()),rows=Array.isArray(payload)?payload:payload.records,days=Array.isArray(payload)?null:payload.observed_days;if(!Array.isArray(rows)||!rows.length||rows.length>5000)throw new Error('历史记录需要为1–5000条数组');if(days!==null&&(!Array.isArray(days)||days.length>1000||days.some(d=>typeof d!=='string'||!d.trim())))throw new Error('observed_days须为覆盖日期数组');const allowed=new Set(geoCandidates().map(n=>n.id));rows.forEach((r,i)=>{if(!r||typeof r.day!=='string'||!r.day.trim()||!Number.isFinite(r.minute)||r.minute<0||r.minute>=1440||!allowed.has(r.destination_node)||(days&&!days.includes(r.day)))throw new Error('历史第'+(i+1)+'条日期、时刻、节点或覆盖信息无效');});const semantics=Array.isArray(payload)?'task_accept':(payload.time_semantics||'task_accept');if(!['task_accept','request_created','synthetic'].includes(semantics))throw new Error('时间含义请选择task_accept、request_created或synthetic');c.history=rows;c.observed_days=days;c.time_semantics=semantics;c.history_source='upload';geoSave();render();toast('已导入'+rows.length+'条接单任务记录'+(days?'及覆盖日期':'；按有记录日期估计'));}catch(error){toast(error.message,true);}}});
if(S)render();
