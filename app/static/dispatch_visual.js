'use strict';
// Playback of recorded solver states; never fabricates intermediate improvements.
const DV={key:null,mode:'solve',frame:0,minute:0,playing:false,speed:1,selected:'all',timer:null};
const dvColors=['#167d9a','#d16b32','#7854b5','#39834b','#b34668','#8a7423'];
function dvSync(p){const key=JSON.stringify([S.map?.id,S.meta?.version,p.now_min,p.seed,p.iterations,p.objective]);if(DV.key!==key){DV.key=key;DV.frame=0;DV.minute=p.now_min;DV.playing=false;DV.selected='all';}}
function dvTrace(p){return p.optimization_trace||[];}
function dvEnd(p){return Math.max(p.now_min+1,...p.vehicles.flatMap(r=>r.stops.map(s=>s.finish_min)));}
function dvRoutes(p){return DV.mode==='solve'?(dvTrace(p)[DV.frame]?.vehicles||p.vehicles):p.vehicles;}
function dvPoint(r,t){
  const nodes=new Map(S.nodes.map(n=>[n.id,n]));let current=nodes.get(r.path_nodes[0]);
  for(const leg of r.legs||[]){
    if(t<leg.departure_min)return current;
    if(t>=leg.arrival_min){current=nodes.get(leg.path_nodes.at(-1));continue;}
    let elapsed=t-leg.departure_min;
    for(let i=0;i<leg.road_ids.length;i++){
      const e=S.snowline.feasible_graph.edges.find(e=>e.edge_id===leg.road_ids[i]);
      const duration=e?.travel_time_min||0,a=nodes.get(leg.path_nodes[i]),b=nodes.get(leg.path_nodes[i+1]);
      if(elapsed<=duration&&a&&b){const k=duration?elapsed/duration:1;return {x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k};}elapsed-=duration;
    }
  }return current;
}
function dvChart(trace){
  if(!trace.length)return '<p>此历史方案没有迭代记录，请重新计算方案。</p>';
  const lo=Math.min(...trace.map(f=>f.score)),hi=Math.max(...trace.map(f=>f.score)),end=Math.max(1,trace.at(-1).iteration);
  const pts=trace.map(f=>`${45+f.iteration/end*650},${135-(f.score-lo)/Math.max(hi-lo,1)*105}`).join(' '),f=trace[DV.frame];
  return `<svg viewBox="0 0 740 175" role="img" aria-label="最优综合目标收敛曲线"><path d="M45 20V135H695" fill="none" stroke="#bacac5"/><polyline points="${pts}" fill="none" stroke="#167d9a" stroke-width="3"/><line x1="${45+f.iteration/end*650}" x2="${45+f.iteration/end*650}" y1="20" y2="135" stroke="#d16b32" stroke-dasharray="4 4"/><text x="45" y="16">${snowNum(hi)}</text><text x="45" y="155">0 次</text><text x="610" y="155">${end} 次迭代</text><text x="380" y="172" text-anchor="middle">综合目标 = 风险成本 + 车辆成本 + 未分配及约束惩罚；越低越好</text></svg>`;
}
function dvMap(p){
 const routes=dvRoutes(p),by=new Map(S.nodes.map(n=>[n.id,n])),frame=dvTrace(p)[DV.frame];
 const feasible=DV.mode==='solve'?(frame?.feasible??p.status==='SUCCESS'):p.status==='SUCCESS';
 const paths=feasible?routes.map((r,i)=>{
   const visible=DV.selected==='all'||DV.selected===r.vehicle_id,points=r.path_nodes.map(id=>by.get(id)).filter(Boolean).map(n=>`${n.x},${n.y}`).join(' ');
   const pt=DV.mode==='drive'?dvPoint(r,DV.minute):by.get(r.path_nodes[0]);
   return `<g opacity="${visible?1:.12}"><polyline points="${points}" fill="none" stroke="${dvColors[i%dvColors.length]}" stroke-width="${6+i%3*2}" stroke-opacity=".72" stroke-linejoin="round"/>${pt&&r.orders.length?`<g transform="translate(${pt.x},${pt.y})"><circle r="14" fill="${dvColors[i%dvColors.length]}" stroke="white" stroke-width="3"/><text y="-23" text-anchor="middle" font-size="14" fill="${dvColors[i%dvColors.length]}">${E(r.vehicle_id)}</text></g>`:''}</g>`;
 }).join(''):'';
 return `<svg class="dv-map" viewBox="0 0 1000 700" role="img" aria-label="按车辆颜色显示的调度路线及模拟位置"><rect width="1000" height="700" fill="#f0f5f2"/>${S.roads.map(r=>{const a=by.get(r.from),b=by.get(r.to);return a&&b?`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${r.status==='passable'?'#ccd8d1':'#c25c4b'}" stroke-width="5" ${r.status==='passable'?'':'stroke-dasharray="8 5"'}/>`:'';}).join('')}${S.nodes.map(n=>`<g transform="translate(${n.x},${n.y})"><circle r="7" fill="white" stroke="#718e81" stroke-width="2"/><text y="25" text-anchor="middle" font-size="14" fill="#355b4a">${E(n.name||n.id)}</text></g>`).join('')}${paths}${!feasible?'<text x="500" y="50" text-anchor="middle" fill="#b5473c">当前方案存在约束冲突，候选行程不播放</text>':''}</svg>`;
}
function dvHTML(p){
 dvSync(p);const trace=dvTrace(p),f=trace[DV.frame],driving=DV.mode==='drive',max=driving?dvEnd(p):Math.max(0,trace.length-1),value=driving?DV.minute:DV.frame;
 const diff=p.baseline.risk_weighted_cost-p.objective.risk_weighted_cost,percent=p.baseline.risk_weighted_cost?diff/p.baseline.risk_weighted_cost*100:0;
 return `<section class="panel dv-panel"><div class="panel-head"><div><div class="panel-title">调度优化 · 动态演示</div><p class="help-text">真实求解记录回放 · 模拟行程 · 非实时车辆定位</p></div><span class="tag">${p.status==='SUCCESS'?'约束通过':'待人工处理'}</span></div><div class="dv-controls"><button class="btn ${!driving?'primary':''}" data-action="dv-mode:solve">优化过程</button><button class="btn ${driving?'primary':''}" data-action="dv-mode:drive" ${p.status!=='SUCCESS'?'disabled':''}>车辆行程</button><button class="btn" data-action="dv-play" ${!driving&&!trace.length?'disabled':''}>${DV.playing?'暂停':'播放'}</button><button class="btn" data-action="dv-reset">回到起点</button><label>速度 <select id="dv-speed"><option value="1" ${DV.speed===1?'selected':''}>1×</option><option value="4" ${DV.speed===4?'selected':''}>4×</option><option value="10" ${DV.speed===10?'selected':''}>10×</option></select></label><label>车辆 <select id="dv-vehicle"><option value="all">全部</option>${p.vehicles.map(r=>`<option value="${E(r.vehicle_id)}" ${DV.selected===r.vehicle_id?'selected':''}>${E(r.vehicle_id)}</option>`).join('')}</select></label></div><div class="dv-timeline"><input id="dv-seek" type="range" aria-label="回放进度" min="${driving?p.now_min:0}" max="${max}" step="${driving?.1:1}" value="${value}"><b>${driving?`模拟第 ${snowNum(DV.minute)} 分钟`:`第 ${f?.iteration??0} / ${p.completed_iterations??p.iterations} 次迭代`}</b></div><div class="dv-grid"><div>${dvMap(p)}</div><div class="dv-side"><div class="dv-metrics"><div>相对基线风险成本改善<strong>${snowNum(percent)}%</strong></div><div>最终里程<strong>${snowNum(p.objective.total_distance_km)} km</strong></div><div>当前最优综合目标<strong>${snowNum(f?.score)}</strong></div></div>${dvChart(trace)}<div class="dv-vehicles">${dvRoutes(p).map((r,i)=>{const completed=driving?r.stops.filter(s=>s.finish_min<=DV.minute).length:0;const stop=driving?r.stops.find(s=>s.finish_min>DV.minute):null;const status=driving?(completed===r.orders.length?'已完成':stop&&DV.minute>=stop.arrival_min?(DV.minute<stop.service_start_min?'等待时间窗':'服务中'):'行驶 / 待出发'):'最优方案';return `<div><i style="background:${dvColors[i%dvColors.length]}"></i><b>${E(r.vehicle_id)}</b><span>${status} · ${driving?completed+'/':''}${r.orders.length} 单 · ${snowNum(r.distance_km)} km</span></div>`;}).join('')}</div><p class="help-text">每 10 次迭代采样，并保留每次最优改进。退火可接受较差候选，曲线显示历史最优。路线不含返仓。</p></div></div></section>`;
}
const dvPreviousPlanHTML=snowPlanHTML;
snowPlanHTML=function(p){return dvHTML(p)+dvPreviousPlanHTML(p);};
const dvPreviousHandle=handle;
handle=async function(action){
 if(!action.startsWith('dv-')){DV.playing=false;if(action==='snow-plan'||action==='plan')DV.key=null;return dvPreviousHandle(action);}
 const p=S?.snowline?.plan;if(!p)return;
 if(action.startsWith('dv-mode:')){DV.mode=action.slice(8);DV.playing=false;}
 if(action==='dv-reset'){DV.frame=0;DV.minute=p.now_min;DV.playing=false;}
 if(action==='dv-play'){
   if(DV.mode==='solve'&&DV.frame>=dvTrace(p).length-1)DV.frame=0;
   if(DV.mode==='drive'&&DV.minute>=dvEnd(p))DV.minute=p.now_min;
   DV.playing=!DV.playing;
 }dvRefresh();
};
function dvRefresh(){const panel=document.querySelector('.dv-panel'),p=S?.snowline?.plan;if(panel&&p)panel.outerHTML=dvHTML(p);}
document.addEventListener('input',e=>{if(e.target.id==='dv-seek'){DV.playing=false;if(DV.mode==='solve')DV.frame=Number(e.target.value);else DV.minute=Number(e.target.value);dvRefresh();}});
document.addEventListener('change',e=>{if(e.target.id==='dv-speed')DV.speed=Number(e.target.value);if(e.target.id==='dv-vehicle')DV.selected=e.target.value;if(e.target.id.startsWith('dv-'))dvRefresh();});
DV.timer=setInterval(()=>{
 const p=S?.snowline?.plan;if(!DV.playing||!p||view!=='snowline')return;
 if(DV.mode==='solve'){DV.frame=Math.min(dvTrace(p).length-1,DV.frame+DV.speed);if(DV.frame>=dvTrace(p).length-1)DV.playing=false;}
 else {DV.minute=Math.min(dvEnd(p),DV.minute+.4*DV.speed);if(DV.minute>=dvEnd(p))DV.playing=false;}
 dvRefresh();
},100);
