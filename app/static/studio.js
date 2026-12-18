'use strict';
// Presentation state is separate from business state: scrubbing never changes orders or vehicle telemetry.
const ST={signature:'',scene:'summit',mode:'drive',playing:false,minute:0,frame:0,speed:1,selected:'all',compare:false,labels:false,terrain:true,busy:false,presentation:false,camera:{x:0,y:0,z:1},drag:null,last:0,clock:0,routeKey:'',cache:null};
const ST_COLORS=['#13a1b3','#2887c8','#4864d8','#5e4cbe','#eea13d','#df8034','#ca622f','#a84639','#ac65c6','#8956b5','#c35d9f','#965578'];
const ST_SCENES=[['valley','山谷日常配送',6,18,'常规补给 · 熟悉操作'],['ridge','雪岭多站协同',9,27,'山口封闭 · 风险择路'],['summit','全域高峰调度',12,36,'三站协同 · 推荐演示']];
function stColor(r,i){const group={W:0,S:4,E:8}[r.vehicle_id.split('-')[0]];return ST_COLORS[group===undefined?i%12:group+(Math.max(0,Number(r.vehicle_id.split('-')[1])-1)%4)];}
function stPlan(){return S?.snowline?.plan;}
function stTrace(){return stPlan()?.optimization_trace||[];}
function stEnd(){return Math.max(1,...(stPlan()?.vehicles||[]).flatMap(r=>r.stops.map(s=>s.finish_min)));}
function stRoutes(){return ST.mode==='solve'?(stTrace()[ST.frame]?.vehicles||stPlan()?.vehicles||[]):stPlan()?.vehicles||[];}
function stFeasible(){return ST.mode==='solve'?(stTrace()[ST.frame]?.feasible??stPlan()?.status==='SUCCESS'):stPlan()?.status==='SUCCESS';}
function stSync(){
 const signature=JSON.stringify([S?.map?.id,S?.meta?.version]);if(signature===ST.signature)return;
 ST.signature=signature;ST.minute=S?.snowline?.now_min||0;ST.frame=0;ST.playing=false;ST.selected='all';ST.routeKey='';ST.cache=null;ST.camera={x:0,y:0,z:1};
 ST.scene=S?.snowline?.inputs.road_network.scenario?.id||ST.scene;
}
function stCache(){
 if(ST.cache)return ST.cache;
 const nodes=new Map((S.nodes||[]).map(n=>[n.id,n])),roads=new Map((S.roads||[]).map(r=>[r.id,r]));
 ST.cache={nodes,roads};return ST.cache;
}
function stLine(r){return r.geometry?.length?r.geometry:[stCache().nodes.get(r.from),stCache().nodes.get(r.to)].filter(Boolean).map(n=>[n.x,n.y]);}
function stPoints(points){return points.map(p=>p.join(',')).join(' ');}
function stPath(r){let pts=[];for(let i=0;i<r.road_ids.length;i++){const edge=stCache().roads.get(r.road_ids[i]);if(!edge)continue;let geom=stLine(edge);if(edge.from!==r.path_nodes[i])geom=[...geom].reverse();pts.push(...(pts.length?geom.slice(1):geom));}return stPoints(pts);}
function stInterpolate(points,k){
 const lengths=points.slice(1).map((p,i)=>Math.hypot(p[0]-points[i][0],p[1]-points[i][1]));let left=lengths.reduce((a,b)=>a+b,0)*Math.max(0,Math.min(1,k));
 for(let i=0;i<lengths.length;i++){if(left<=lengths[i]||i===lengths.length-1){const f=lengths[i]?left/lengths[i]:0;return {x:points[i][0]+(points[i+1][0]-points[i][0])*f,y:points[i][1]+(points[i+1][1]-points[i][1])*f};}left-=lengths[i];}return points[0]?{x:points[0][0],y:points[0][1]}:{x:0,y:0};
}
function stPosition(r,t){
 let current=stCache().nodes.get(r.path_nodes[0])||{x:0,y:0};
 for(const leg of r.legs||[]){
   if(t<leg.departure_min)return current;
   if(t>=leg.arrival_min){current=stCache().nodes.get(leg.path_nodes.at(-1))||current;continue;}
   let elapsed=t-leg.departure_min;
   for(let i=0;i<leg.road_ids.length;i++){
     const edge=stCache().roads.get(leg.road_ids[i]);if(!edge)continue;const duration=edge.travel_time_min;
     if(elapsed<=duration){let pts=stLine(edge);if(edge.from!==leg.path_nodes[i])pts=[...pts].reverse();return stInterpolate(pts,duration?elapsed/duration:1);}elapsed-=duration;
   }
 }return current;
}
function stStatus(r){
 if(!r.orders.length)return '空闲';if(ST.mode==='solve')return '方案候选';
 const next=r.stops.find(s=>s.finish_min>ST.minute);if(!next)return '已完成';
 const leg=r.legs?.find(l=>l.order_id===next.order_id);if(leg&&ST.minute<leg.departure_min)return '待出发';
 if(ST.minute>=next.arrival_min)return ST.minute<next.service_start_min?'等待时间窗':'配送服务';return '行驶中';
}
function stTime(minute){const all=8*60+minute;return `${String(Math.floor(all/60)).padStart(2,'0')}:${String(Math.floor(all%60)).padStart(2,'0')}`;}
function stCount(){return ST.mode==='drive'&&stFeasible()?stRoutes().reduce((n,r)=>n+r.stops.filter(s=>s.finish_min<=ST.minute).length,0):0;}
function stIntro(){return `<section class="st-welcome"><div class="st-welcome-copy"><span class="st-eyebrow">ALPINE OPS / MOUNTAIN SIMULATION</span><h1>把每一程山路，<br>变成可解释的调度。</h1><p>从三个配送站出发，穿越湖岸、森林和雪岭。观察车队如何分单、择路，并在封路后重新规划。</p><div class="st-pills"><span>49 个节点</span><span>83 条道路</span><span>最多 12 辆车</span></div></div><div class="st-scene-preview"><img src="terrain-studio.svg" alt="合成山地地形预览"><span>合成地形 · 海拔约 900–3,400 m</span></div></section><div class="st-section-title"><h2>选择一个演示场景</h2><p>点击后自动计算并播放，可随时暂停探索。</p></div><div class="st-scenarios">${ST_SCENES.map(([id,name,v,o,desc],i)=>`<button class="st-scene ${id==='summit'?'recommended':''}" data-action="st-load:${id}" ${ST.busy?'disabled':''}><span class="st-scene-number">0${i+1}</span><small>${id==='summit'?'推荐演示':'仿真场景'}</small><h3>${name}</h3><p>${desc}</p><div><b>${v}</b> 辆车 <b>${o}</b> 个订单</div><span class="st-scene-go">${ST.busy?'正在计算…':'运行场景 →'}</span></button>`).join('')}</div><p class="st-footnote">地形、道路、车辆与订单均为合成仿真。路线使用实际调度结果，车辆动画遵循通行与服务时间。${button('导入已有数据','upload','snow-import','small')}</p>`;}
function stMapBase(){
 const selectedOrders=new Set(S.snowline.inputs.orders.map(o=>o.destination_node));
 return `<svg id="st-map" viewBox="0 0 1000 700" role="img" aria-label="山地车队调度地图，可拖动平移、滚轮缩放，点击车辆查看任务"><defs><filter id="st-shadow"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity=".23"/></filter></defs><rect width="1000" height="700" fill="#d7dfc4"/><image id="st-terrain" href="terrain-studio.svg" width="1000" height="700" style="display:${ST.terrain?'':'none'}"/><g id="st-roads">${S.roads.map(r=>`<polyline points="${stPoints(stLine(r))}" fill="none" stroke="#faf8ed" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${stPoints(stLine(r))}" fill="none" stroke="${r.status==='passable'?'#899281':'#d35643'}" stroke-width="${r.status==='passable'?2.2:4}" ${r.status==='passable'?'':'stroke-dasharray="5 5"'}><title>${E(r.id)} · ${snowNum(r.length_km)} km · ${E(r.reason)}</title></polyline>`).join('')}</g><g id="st-route-layer"></g><g id="st-nodes">${S.nodes.map(n=>{const depot=n.type==='depot';return `<g transform="translate(${n.x},${n.y})"><circle r="${depot?13:selectedOrders.has(n.id)?6:3}" fill="${depot?'#203f38':selectedOrders.has(n.id)?'#fff7df':'#e4ead6'}" stroke="${depot?'#fff':'#7b8973'}" stroke-width="${depot?3:1.5}"/>${depot?'<path d="M-6 4v-7l6-4 6 4v7z" fill="none" stroke="white" stroke-width="1.5"/>':''}<text class="${depot?'st-depot-label':'st-place-label'}" x="0" y="${depot?29:-11}" text-anchor="middle" style="display:${depot||ST.labels?'':'none'}">${E(n.name)}</text><title>${E(n.name)}</title></g>`;}).join('')}</g><g id="st-delivered"></g><g id="st-markers"></g><g id="st-blocked-signs">${S.roads.filter(r=>r.status!=='passable').map(r=>{const p=stInterpolate(stLine(r),.5);return `<g transform="translate(${p.x},${p.y})"><circle r="9" fill="#d35643" stroke="white" stroke-width="2"/><path d="M-4 0h8" stroke="white" stroke-width="2"/><title>${E(r.id)} 禁行</title></g>`;}).join('')}</g></svg>`;
}
function stFleet(){return stRoutes().map((r,i)=>{
 const status=stStatus(r),done=ST.mode==='drive'?r.stops.filter(s=>s.finish_min<=ST.minute).length:0,ratio=r.orders.length?done/r.orders.length*100:0;
 const next=r.stops.find(s=>s.finish_min>ST.minute),capacity=S.snowline.inputs.vehicle_profile.vehicles.find(v=>v.vehicle_id===r.vehicle_id)?.capacity_kg;
 return `<button class="st-vehicle ${ST.selected===r.vehicle_id?'selected':''}" data-action="st-select:${E(r.vehicle_id)}" aria-pressed="${ST.selected===r.vehicle_id}"><div><i style="background:${stColor(r,i)}"></i><strong>${E(r.vehicle_id)}</strong><span class="st-status ${status==='已完成'?'complete':''}">${status}</span></div><div class="st-vehicle-meta"><span>${done} / ${r.orders.length} 单</span><span>${snowNum(r.distance_km)} km</span><span>${snowNum(r.load_kg)} / ${capacity??'—'} kg</span></div><div class="st-progress-track"><span style="width:${ratio}%;background:${stColor(r,i)}"></span></div>${ST.selected===r.vehicle_id?`<p>${ST.mode==='drive'&&next?'下一站：'+E(nodeName(next.node_id)):'路线：'+r.stops.map(s=>E(nodeName(s.node_id))).join(' → ')}</p>`:''}</button>`;
 }).join('');}
function stChart(){
 const trace=stTrace();if(!trace.length)return '<p>重新计算可生成求解记录。</p>';
 const a=Math.min(...trace.map(f=>f.score)),b=Math.max(...trace.map(f=>f.score)),end=Math.max(1,trace.at(-1).iteration),index=ST.mode==='solve'?ST.frame:trace.length-1,visible=trace.slice(0,index+1),point=f=>[38+f.iteration/end*602,98-(f.score-a)/Math.max(b-a,1)*66],f=trace[index],p=point(f);
 return `<svg viewBox="0 0 670 125" role="img" aria-label="真实最优综合目标收敛记录"><path d="M38 15V98H640" stroke="#d4ded9" fill="none"/><polyline points="${visible.map(f=>point(f).join(',')).join(' ')}" fill="none" stroke="#26978d" stroke-width="2.5"/><circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#e3a34b"/><text x="38" y="12">${snowNum(b)}</text><text x="38" y="117">0</text><text x="580" y="117">${end} 次迭代</text><text x="650" y="28" text-anchor="end">当前最优 ${snowNum(f.score)}</text></svg>`;
}
function stComparison(){const p=stPlan(),prev=S.snowline.previous_plan,first=prev?.objective||p.baseline,last=p.objective,label=prev?'封路前旧方案':'距离插入基线';return `<div class="st-comparison"><div class="st-subtitle"><h3>${prev?'封路前后对比':'优化结果对比'}</h3><span>${label} / 当前方案</span></div>${[['风险加权成本','risk_weighted_cost',''],['总里程','total_distance_km',' km'],['使用车辆','vehicles_used',' 辆']].map(([name,key,unit])=>{const base=first[key],now=last[key],width=base||now?Math.min(100,now/Math.max(base,now)*100):0;return `<div class="st-compare-row"><span>${name}</span><div><i style="width:${base||now?Math.min(100,base/Math.max(base,now)*100):0}%;background:#c9d4ce"></i><i style="width:${width}%;background:#299b8e"></i></div><b>${snowNum(base)} → ${snowNum(now)}${unit}</b></div>`;}).join('')}<p>${prev?'旧方案已失效，仅用于比较；封路后代价可能增加。':'相同路况下比较；启发式算法不保证全局最优。改善为 0 时如实显示。'}</p></div>`;}
function stEvents(){const p=stPlan(),events=[{t:0,title:'三站任务就绪',text:`${S.snowline.inputs.orders.length} 个订单 · ${S.vehicles.length} 辆车`}];
 if(S.snowline.disruption_edge)events.push({t:0,title:'落石封路 · 已重新规划',text:`${S.snowline.disruption_edge} 禁行，演示时钟复位；出发前重新分配。`});
 if(ST.mode==='drive')for(const r of p.vehicles)for(const stop of r.stops)if(stop.finish_min<=ST.minute)events.push({t:stop.finish_min,title:`${r.vehicle_id} 完成 ${stop.order_id}`,text:nodeName(stop.node_id)});
 events.sort((a,b)=>b.t-a.t);const pinned=events.filter(e=>e.title.includes('落石封路'));return [...pinned,...events.filter(e=>!e.title.includes('落石封路'))].slice(0,5).map(e=>`<div class="st-event"><time>${stTime(e.t)}</time><div><b>${E(e.title)}</b><p>${E(e.text)}</p></div></div>`).join('');}
function stPlayback(){const solve=ST.mode==='solve',end=solve?Math.max(0,stTrace().length-1):stEnd(),value=solve?ST.frame:ST.minute;
 return `<button id="st-play" class="st-play" data-action="st-play" aria-label="${ST.playing?'暂停演示':'播放演示'}">${I(ST.playing?'pause':'play')}</button><button class="st-reset" data-action="st-reset" title="回到起点">${I('replay')}</button><div class="st-time"><b id="st-clock">${solve?'优化记录':stTime(ST.minute)}</b><small id="st-time-detail">${solve?'第 '+(stTrace()[ST.frame]?.iteration??0)+' 次迭代':'模拟时钟 / 08:00 出发'}</small></div><div class="st-scrubber"><input id="st-seek" aria-label="演示进度" type="range" min="0" max="${end}" step="${solve?1:.01}" value="${value}"><div><span>${solve?'初始方案':'08:00'}</span><span>${solve?'约束校验完成':stTime(stEnd())}</span></div></div><label class="st-speed-label">倍速 <select id="st-speed" aria-label="播放速度">${[1,4,10].map(n=>`<option value="${n}" ${ST.speed===n?'selected':''}>${n}×</option>`).join('')}</select></label>`;
}
function stView(){
 stSync();if(!isSnowline())return stIntro();
 if(!stPlan())return `<section class="panel" style="padding:24px;margin-bottom:20px"><h2>条件已更新，等待重新计算</h2><p>当前订单和工作区已保留。重新计算后可继续观看演示。</p>${button('按当前条件重新计算','route','st-recompute','primary')}${button('继续更新道路','alert','snow-condition')}</section>`+stIntro();
 const p=stPlan(),m=S.snowline,scenario=m.inputs.road_network.scenario,percent=p.baseline.risk_weighted_cost?(p.baseline.risk_weighted_cost-p.objective.risk_weighted_cost)/p.baseline.risk_weighted_cost*100:0;
 const caption=scenario?.name||'自定义调度场景';
 return `<section class="st-studio"><header class="st-header"><div><span class="st-eyebrow">ALPINE OPS / SIMULATION STUDIO</span><h1>山地车队 · 仿真演示台</h1></div><div class="st-header-actions"><button class="btn" data-action="st-presentation">${I('expand')}${ST.presentation?'退出演示模式':'演示模式'}</button>${button('导出结果','download','snow-export','small')}</div></header><div class="st-scenario-bar"><div><span class="st-live-dot"></span><b>${E(caption)}</b><span>合成地形 / 仿真数据</span></div><div><select id="st-scene" aria-label="选择演示场景">${ST_SCENES.map(([id,name,v,o])=>`<option value="${id}" ${ST.scene===id?'selected':''}>${name} · ${v} 车 / ${o} 单</option>`).join('')}</select><button class="btn" data-action="st-load-selected" ${ST.busy?'disabled':''}>${ST.busy?'计算中…':'载入并播放'}</button></div></div><div class="st-kpis"><div><span>任务完成</span><b><em id="st-completed">${stCount()}</em><small> / ${m.inputs.orders.length} 单</small></b><p id="st-complete-note">按实际服务完成时间推进</p></div><div><span>参与配送</span><b>${p.objective.vehicles_used}<small> 辆 / 3 个配送站</small></b><p>${S.nodes.length} 节点 · ${S.roads.length} 路段 · ${m.feasible_graph.blocked_edges.length} 条禁行</p></div><div><span>计划总里程</span><b>${snowNum(p.objective.total_distance_km)}<small> km</small></b><p>不含返仓 · ${p.status==='SUCCESS'?'约束检查通过':'方案不可行'}</p></div><div><span>较基线风险成本改善</span><b>${snowNum(percent)}<small> %</small></b><p>真实求解结果 · 用时 ${m.solve_ms??'—'} ms</p></div></div><div class="st-main-grid"><section class="st-map-panel"><div class="st-map-heading"><div class="st-mode-tabs" role="group" aria-label="演示内容"><button class="${ST.mode==='drive'?'active':''}" data-action="st-mode:drive">车队运行</button><button class="${ST.mode==='solve'?'active':''}" data-action="st-mode:solve">优化过程</button></div><span id="st-map-hint">${ST.mode==='drive'?'点击车队查看路线 · 拖动平移 / 滚轮缩放':'求解结束后的真实迭代记录回放'}</span></div><div class="st-map-canvas">${stMapBase()}<div class="st-map-badge"><span>合成山地</span><b>湖岸 · 林区 · 龙脊雪山</b><small>非真实地图 / 无 GPS</small></div><div class="st-map-controls"><button data-action="st-zoom-in" aria-label="放大地图">＋</button><button data-action="st-zoom-out" aria-label="缩小地图">−</button><button data-action="st-fit" aria-label="重置地图视角">${I('expand')}</button></div><div class="st-map-legend"><span><i style="background:#21a3bb"></i>西谷车队</span><span><i style="background:#e18d3d"></i>南麓车队</span><span><i style="background:#b364bc"></i>东岭车队</span><span><i style="background:#d35643"></i>禁行</span><span><i style="background:#2d9570"></i>已送达</span></div>${p.status!=='SUCCESS'?'<div class="st-map-warning">方案不可行，已停止播放。请检查约束并调整订单或车辆。</div>':''}</div><div class="st-map-options"><label><input id="st-compare" type="checkbox" ${ST.compare?'checked':''}> ${m.previous_plan?'对照封路前旧方案（已失效）':'对照基线路线'}</label><label><input id="st-labels" type="checkbox" ${ST.labels?'checked':''}> 地点名称</label><label><input id="st-terrain-toggle" type="checkbox" ${ST.terrain?'checked':''}> 地形底图</label><button class="st-link" data-action="st-select:all">显示全部车辆</button></div><div class="st-playback" id="st-playback">${stPlayback()}</div></section><aside class="st-sidebar-panel"><div class="st-fleet-header"><div><h2>车队任务</h2><p>点击车辆，高亮路线与下一站</p></div><span>${p.objective.vehicles_used} 辆</span></div><div class="st-fleet" id="st-fleet">${stFleet()}</div><div class="st-disruption"><b>让道路条件发生变化</b><p>模拟落石封路，观察出发前重规划。车辆时钟会回到起点。</p><button class="btn" data-action="st-disruption" ${ST.busy?'disabled':''}>${I('alert')}${ST.busy?'重新计算中…':'模拟封路并重规划'}</button></div></aside></div><div class="st-bottom-grid"><section class="st-card"><div class="st-subtitle"><h3>优化收敛</h3><span>历史最优综合目标 · 越低越好</span></div><div id="st-chart">${stChart()}</div><p class="st-muted">每 10 次迭代采样，保留全部最优改进；曲线平坦表示未发现更优解。</p>${stComparison()}</section><section class="st-card"><div class="st-subtitle"><h3>演示事件</h3><span>随模拟时钟更新</span></div><div id="st-events">${stEvents()}</div></section></div><details class="st-advanced"><summary>参数、订单与校验明细</summary><div class="st-advanced-actions">${button('更新道路','alert','snow-condition')}${button('新增订单','box','snow-order')}${button('车辆故障 / 恢复','truck','snow-vehicle')}${button('按当前条件重新计算','route','st-recompute','primary')}</div>${dvPreviousPlanHTML(p)}</details><p class="st-footnote">山地环境为程序合成；海拔影响道路风险和通行时间。播放为计划仿真，不改变业务订单状态。启发式求解不保证全局最优。</p></section>`;
}
function stUpdateCamera(){const svg=$('#st-map');if(svg){const box=svg.getBoundingClientRect(),w=Math.max(1000,box.height?700*box.width/box.height:1000);svg.setAttribute('viewBox',`${ST.camera.x+(1000-w)/2/ST.camera.z} ${ST.camera.y} ${w/ST.camera.z} ${700/ST.camera.z}`);const terrain=$('#st-terrain');if(terrain){const real=typeof geoIsReal==='function'&&geoIsReal();terrain.setAttribute('href',real?geoNetwork().background_url:'terrain-wide.svg');terrain.setAttribute('x',real?'0':'-500');terrain.setAttribute('width',real?'1000':'2000');terrain.setAttribute('height','700');}}}
function stZoom(factor){const z=Math.max(1,Math.min(4,ST.camera.z*factor));ST.camera.x+=500/ST.camera.z-500/z;ST.camera.y+=350/ST.camera.z-350/z;ST.camera.z=z;stUpdateCamera();}
function stVehicleBadge(r,i){
 const id=E(r.vehicle_id),width=Math.max(58,r.vehicle_id.length*9+16);
 return `<g data-vehicle-id="${id}" data-action="st-select:${id}" class="st-car" role="button" tabindex="0" aria-label="查看车辆 ${id}"><title>${id}</title><circle r="14" fill="${stColor(r,i)}" opacity=".18"/><rect x="-10" y="-7" width="20" height="14" rx="4" fill="${stColor(r,i)}" stroke="white" stroke-width="2" filter="url(#st-shadow)"/><path d="M-5-3h7v6h-7z M2-1h3l2 2v2H2" fill="none" stroke="white" stroke-width="1"/><path class="st-car-leader" fill="none" stroke="#29483c" stroke-width="1.2"/><g class="st-car-label" transform="translate(0,-30)"><rect x="${-width/2}" y="-10" width="${width}" height="20" rx="5" fill="white" stroke="#29483c" stroke-width="1"/><text y="5" text-anchor="middle" font-size="14" font-weight="750" fill="#193e2e">${id}</text></g></g>`;
}
function stLabelLayout(rows,scale){
 const placed=[],gap=4*scale,overlap=(a,b)=>a.x<b.x+b.w+gap&&a.x+a.w+gap>b.x&&a.y<b.y+b.h+gap&&a.y+a.h+gap>b.y;
 return rows.map(row=>{
   const width=Math.max(58,row.id.length*9+16),candidates=[];
   for(let tier=0;tier<rows.length+2;tier++)for(const dx of [0,width+8,-width-8])for(const sign of [-1,1])candidates.push({dx,dy:sign*(30+tier*26)});
   const pick=candidates.find(c=>{const box={x:row.x+(c.dx-width/2)*scale,y:row.y+(c.dy-10)*scale,w:width*scale,h:20*scale};return !placed.some(b=>overlap(box,b))&&!rows.some(v=>overlap(box,{x:v.x-12*scale,y:v.y-9*scale,w:24*scale,h:18*scale}));})||candidates.at(-1);
   const box={x:row.x+(pick.dx-width/2)*scale,y:row.y+(pick.dy-10)*scale,w:width*scale,h:20*scale};placed.push(box);return {...row,...pick,box};
 });
}
function stDraw(){
 if(view!=='snowline'||!stPlan()||!$('#st-map'))return;
 const p=stPlan(),routes=stRoutes(),event=p.dynamic_events?.filter(e=>e.at_min<=ST.minute).at(-1),mapRoutes=event?.routes||p.dynamic_initial_routes||routes,key=[ST.signature,ST.mode,ST.frame,ST.selected,ST.compare,event?.at_min].join('|');
 if(key!==ST.routeKey){ST.routeKey=key;const old=ST.compare?(S.snowline.previous_plan?.vehicles||p.baseline_vehicles||[]):[];
   $('#st-route-layer').innerHTML=old.map(r=>`<polyline points="${stPath(r)}" fill="none" stroke="#3e4b52" stroke-width="2" stroke-dasharray="6 5" opacity=".48"/>`).join('')+(stFeasible()?mapRoutes.map((r,i)=>`<polyline points="${stPath(r)}" fill="none" stroke="${stColor(r,i)}" stroke-width="${ST.selected===r.vehicle_id?4:2.3}" opacity="${ST.selected==='all'?.56:ST.selected===r.vehicle_id?.95:.07}" stroke-linecap="round" stroke-linejoin="round"/>`).join(''):'');
 }
 const occupied=new Map(),markerScale=typeof pbMarkerScale==='function'?pbMarkerScale($('#st-map')):1;
 const markerLayer=$('#st-markers'),markerKey=ST.signature+'|'+routes.map(r=>r.vehicle_id+':'+r.orders.length).join(',')+'|'+stFeasible();
 if(markerLayer.dataset.key!==markerKey){markerLayer.dataset.key=markerKey;markerLayer.innerHTML=stFeasible()?routes.filter(r=>r.orders.length).map((r,i)=>stVehicleBadge(r,routes.indexOf(r))).join(''):'';}
 const markerNodes=new Map(Array.from(markerLayer.children).map(el=>[el.dataset.vehicleId,el]));
 const labelRows=[];
 routes.forEach((r,i)=>{
   if(!r.orders.length)return;let pos=ST.mode==='drive'?stPosition(r,ST.minute):stCache().nodes.get(r.path_nodes[0]);if(!pos)return;
   // Fan out coincident parked vehicles; motion follows the exact road polyline.
   const place=`${Math.round(pos.x/9)},${Math.round(pos.y/9)}`,count=occupied.get(place)||0;occupied.set(place,count+1);const offset=count?{x:Math.cos(count*2.4)*count*5,y:Math.sin(count*2.4)*count*5}:{x:0,y:0};
   const active=ST.selected==='all'||ST.selected===r.vehicle_id;
   labelRows.push({id:r.vehicle_id,x:pos.x+offset.x*markerScale,y:pos.y+offset.y*markerScale});
   const marker=markerNodes.get(r.vehicle_id);if(marker){marker.classList?.toggle('mc-show-label',ST.selected===r.vehicle_id);marker.setAttribute('transform',`translate(${pos.x+offset.x*markerScale},${pos.y+offset.y*markerScale}) scale(${markerScale})`);marker.setAttribute('opacity',active?'1':'.22');marker.querySelector('circle').setAttribute('r',ST.selected===r.vehicle_id?'19':'14');marker.querySelector('title').textContent=r.vehicle_id+' · '+stStatus(r);}
 });
 for(const label of stLabelLayout(labelRows,markerScale)){const marker=markerNodes.get(label.id);marker?.querySelector('.st-car-label')?.setAttribute('transform',`translate(${label.dx},${label.dy})`);marker?.querySelector('.st-car-leader')?.setAttribute('d',`M0 0L${label.dx} ${label.dy+(label.dy<0?10:-10)}`);}
 const delivered=new Set(ST.mode==='drive'&&stFeasible()?routes.flatMap(r=>r.stops.filter(s=>s.finish_min<=ST.minute).map(s=>s.node_id)):[]);
 $('#st-delivered').innerHTML=typeof mcStagePoints==="function"&&(geoIsReal()||typeof mbOrders==="function")?mcStagePoints(delivered,$('#st-map')):[...delivered].map(id=>{const n=stCache().nodes.get(id);return n?`<g transform="translate(${n.x},${n.y})"><circle r="7" fill="#298d68" stroke="white" stroke-width="2"/><path d="M-3 0l2 2 4-4" fill="none" stroke="white" stroke-width="1.5"/></g>`:'';}).join('');
 $('#st-completed').textContent=stCount();$('#st-complete-note').textContent=ST.mode==='solve'?'方案求解回放 / 尚未执行':ST.minute>=stEnd()?'演示已结束，可重播或切换场景':'按服务完成时间推进 / '+stStatusSummary();
 if(document.activeElement?.id!=='st-seek')$('#st-seek').value=ST.mode==='solve'?ST.frame:ST.minute;
 $('#st-clock').textContent=ST.mode==='solve'?'优化记录':stTime(ST.minute);$('#st-time-detail').textContent=ST.mode==='solve'?`第 ${stTrace()[ST.frame]?.iteration??0} / ${p.completed_iterations??p.iterations} 次迭代`:`模拟第 ${snowNum(ST.minute)} 分钟`;
 const play=$('#st-play'),label=ST.playing?'暂停演示':ST.minute>=stEnd()&&ST.mode==='drive'?'重新播放':'播放演示';
 if(play.getAttribute('aria-label')!==label){play.innerHTML=I(ST.playing?'pause':'play');play.setAttribute('aria-label',label);}
}
function stStatusSummary(){return `${stRoutes().filter(r=>stStatus(r)==='行驶中').length} 辆行驶中`;}
function stUpdatePanels(){if(!$('#st-fleet'))return;const scroll=$('#st-fleet').scrollTop,focus=document.activeElement,focusedAction=$('#st-fleet').contains(focus)?focus.dataset.action:null;$('#st-fleet').innerHTML=stFleet();$('#st-fleet').scrollTop=scroll;if(focusedAction)Array.from($('#st-fleet').children).find(el=>el.dataset.action===focusedAction)?.focus({preventScroll:true});$('#st-events').innerHTML=stEvents();if(ST.mode==='solve')$('#st-chart').innerHTML=stChart();}
const stOriginalRender=render,stOriginalHeading=heading,stOriginalHandle=handle;
heading=function(){return view==='snowline'?'':stOriginalHeading();};
snowlineView=stView;
render=function(){stOriginalRender();document.body?.classList.toggle('st-presenting',ST.presentation&&view==='snowline');if(view==='snowline'){ST.routeKey='';stDraw();stUpdateCamera();}};
async function stRun(endpoint,body){
 if(ST.busy)return;ST.busy=true;ST.playing=false;render();
 try{await api(endpoint,body);ST.busy=false;view='snowline';ST.mode='drive';ST.signature='';stSync();ST.playing=stPlan()?.status==='SUCCESS';render();toast(endpoint.includes('disruption')?'已封闭繁忙路段并完成出发前重规划；模拟时钟已复位':'场景已计算，正在播放车队运行');}
 catch(e){ST.busy=false;render();toast('运行失败：'+e.message,true);}
}
handle=async function(action){
 if(!action?.startsWith('st-')){ST.playing=false;return stOriginalHandle(action);}
 if(action.startsWith('st-load:'))return stRun('/api/studio/scenario',{scenario:action.slice(8)});
 if(action==='st-load-selected')return stRun('/api/studio/scenario',{scenario:$('#st-scene').value});
 if(action==='st-presentation'){ST.presentation=!ST.presentation;render();window.scrollTo(0,0);return;}
 if(action==='st-recompute'&&isSnowline())return stRun('/api/snowline/plan',{expected_map_id:S.map.id,expected_version:S.meta.version});
 if(!stPlan())return;
 if(action==='st-disruption')return stRun('/api/studio/disruption',{expected_map_id:S.map.id,expected_version:S.meta.version});
 if(action.startsWith('st-mode:')){ST.mode=action.slice(8);ST.playing=false;ST.routeKey='';render();return;}
 if(action==='st-play'){if(!stFeasible())return toast('当前方案不可行，不能播放',true);if(ST.mode==='drive'&&ST.minute>=stEnd())ST.minute=0;if(ST.mode==='solve'&&ST.frame>=stTrace().length-1)ST.frame=0;ST.playing=!ST.playing;}
 if(action==='st-reset'){ST.minute=0;ST.frame=0;ST.playing=false;}
 if(action.startsWith('st-select:')){const id=action.slice(10);ST.selected=ST.selected===id?'all':id;ST.routeKey='';stUpdatePanels();}
 if(action==='st-zoom-in')stZoom(1.25);if(action==='st-zoom-out')stZoom(.8);
 if(action==='st-fit'){ST.camera={x:0,y:0,z:1};stUpdateCamera();}
 stDraw();stUpdatePanels();
};
document.addEventListener('input',e=>{if(e.target.id!=='st-seek')return;ST.playing=false;if(ST.mode==='solve')ST.frame=Math.max(0,Math.min(stTrace().length-1,Number(e.target.value)));else ST.minute=Math.max(0,Math.min(stEnd(),Number(e.target.value)));stDraw();stUpdatePanels();});
document.addEventListener('change',e=>{const id=e.target.id;if(id==='st-speed')ST.speed=Number(e.target.value);if(id==='st-compare'){ST.compare=e.target.checked;ST.routeKey='';stDraw();}if(id==='st-labels'){ST.labels=e.target.checked;document.querySelectorAll('.st-place-label').forEach(el=>el.style.display=ST.labels?'':'none');}if(id==='st-terrain-toggle'){ST.terrain=e.target.checked;$('#st-terrain').style.display=ST.terrain?'':'none';}});
document.addEventListener('keydown',e=>{if(view!=='snowline'||e.target.matches('input,textarea,select,button')||$('#modal').open)return;if(e.code==='Space'){e.preventDefault();handle('st-play');}if(e.key==='Escape'&&ST.presentation){ST.presentation=false;render();}if(e.key==='Enter'&&e.target.matches('.st-car'))handle(e.target.dataset.action);});
document.addEventListener('wheel',e=>{if(!e.target.closest('#st-map'))return;e.preventDefault();stZoom(e.deltaY<0?1.08:1/1.08);},{passive:false});
document.addEventListener('pointerdown',e=>{const svg=e.target.closest('#st-map');if(!svg||e.target.closest('[data-action]'))return;const box=svg.getBoundingClientRect(),m=svg.getScreenCTM?.(),px=m?Math.hypot(m.a,m.b):0;ST.drag={x:e.clientX,y:e.clientY,camX:ST.camera.x,camY:ST.camera.y,scale:px>0?1/px:Math.max(1000/box.width,700/box.height)/ST.camera.z};svg.setPointerCapture?.(e.pointerId);});
document.addEventListener('pointermove',e=>{if(!ST.drag)return;const scale=ST.drag.scale;ST.camera.x=Math.max(-350,Math.min(950,ST.drag.camX-(e.clientX-ST.drag.x)*scale));ST.camera.y=Math.max(-250,Math.min(650,ST.drag.camY-(e.clientY-ST.drag.y)*scale));stUpdateCamera();});
document.addEventListener('pointerup',()=>ST.drag=null);
window.addEventListener('resize',()=>stUpdateCamera());
setInterval(()=>{
 const now=performance.now(),dt=ST.last?Math.min(.15,(now-ST.last)/1000):.05;ST.last=now;
 if(!ST.playing||view!=='snowline'||document.hidden||!stPlan()||!stFeasible())return;
 if(ST.mode==='drive'){ST.minute=Math.min(stEnd(),ST.minute+dt*ST.speed*2);if(ST.minute>=stEnd()){ST.playing=false;stUpdatePanels();}}
 else {ST.clock+=dt*ST.speed*3;if(ST.clock>=1){ST.frame=Math.min(stTrace().length-1,ST.frame+Math.floor(ST.clock));ST.clock%=1;if(ST.frame>=stTrace().length-1)ST.playing=false;}}
 stDraw();if(now-(ST.panelLast||0)>500){ST.panelLast=now;stUpdatePanels();}
},50);
// The simulation is the primary entry point; existing data remains in its workspace.
view='snowline';
