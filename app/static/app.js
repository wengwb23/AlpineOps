'use strict';
const icons={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',truck:'M3 6h12v11H3z M15 10h4l3 4v3h-7 M5 17a2 2 0 1 0 4 0 M16 17a2 2 0 1 0 4 0',box:'M3 7l9-4 9 4v11l-9 4-9-4z M3 7l9 4 9-4 M12 11v11 M7 5l9 4',data:'M20 6c0 2-4 3-8 3S4 8 4 6s4-3 8-3 8 1 8 3z M4 6v12c0 2 4 3 8 3s8-1 8-3V6 M4 12c0 2 4 3 8 3s8-1 8-3',replay:'M3 11a9 9 0 1 1 2 7 M3 4v7h7 M12 7v5l3 2',chevron:'M9 5l7 7-7 7',down:'M6 9l6 6 6-6',upload:'M12 16V3 M7 8l5-5 5 5 M4 14v7h16v-7',download:'M12 3v13 M7 11l5 5 5-5 M4 17v4h16v-4',play:'M8 4l13 8-13 8z',pause:'M7 4v16 M17 4v16',route:'M5 5h10a4 4 0 0 1 0 8H9a4 4 0 0 0 0 8h10 M5 2v6 M19 18v6',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',alert:'M12 3l10 18H2z M12 9v5 M12 17v.5',check:'M5 12l4 4L20 5',battery:'M2 7h18v10H2z M22 10v4 M5 10h9v4H5z',wifi:'M3 8a15 15 0 0 1 18 0 M6 12a10 10 0 0 1 12 0 M9 16a5 5 0 0 1 6 0 M12 20v.01',search:'M10 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z M16 16l6 6',layers:'M12 3l10 6-10 6L2 9z M2 14l10 6 10-6',plus:'M12 5v14 M5 12h14',minus:'M5 12h14',expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',refresh:'M20 8a9 9 0 1 0 1 8 M20 2v6h-6',close:'M5 5l14 14 M19 5L5 19',image:'M3 3h18v18H3z M3 17l6-6 5 5 3-3 4 4 M8 7v.1',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2',globe:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2c-6 5-6 15 0 20 M12 2c6 5 6 15 0 20',info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v6 M12 7v.1',send:'M22 2L9 15 M22 2l-8 20-5-7-7-5z',leaf:'M20 3C4 1 1 14 8 18c7 4 14-5 12-15z M4 22L16 8',cloud:'M6 18a5 5 0 1 1 2-10 7 7 0 0 1 13 3 4 4 0 0 1-1 7z',settings:'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8 M9 3l-1 3-3 1-2 4 2 2v4l4 3 3-1 3 1 4-3v-4l2-2-2-4-3-1-1-3z'};
const I=(name,cls='')=>`<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]||icons.info}"/></svg>`;
const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=s=>document.querySelector(s);
let S=null,view='overview',zoom=1,layer='terrain',filter='',orderFilter='all',toastTimer=null,preview=null,replayIndex=0,replayTimer=null,demoRunning=false,demoCancel=false,importDraft=null;
let modalSession=0,importRequestSeq=0,mapReadSeq=0,mapPreviewSeq=0,stateEpoch=0,stateMutations=0,liveRefreshPending=false,importBusy=false;
const names={snowline:'调度中心',overview:'运行总览',maps:'地图与路网',fleet:'车辆管理',orders:'配送任务',data:'数据中心',replay:'事件回放'};
const nodeName=id=>(S?.nodes||[]).find(n=>n.id===id)?.name||id||'—';
const time=t=>t?new Date(t).toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Asia/Shanghai'}):'—';
const shortTime=t=>time(t).slice(0,5);
const statusTag=(status)=>{const map={driving:['行驶中',''],hold:['安全待命','warn'],idle:['待命','gray'],offline:['通信中断','red'],loaded:['配送中',''],pending:['待装车','warn'],delivered:['已送达','gray'],passable:['可通行',''],blocked:['已禁行','red'],unknown:['待核验','warn'],ready:['待保存','warn'],partial:['部分可行','warn'],infeasible:['不可行','red'],dispatched:['本地已记录','']};const a=map[status]||[status,'gray'];return `<span class="tag ${a[1]}"><span class="dot" style="background:currentColor;width:4px;height:4px"></span>${E(a[0])}</span>`;};
function toast(msg,error=false){clearTimeout(toastTimer);const t=$('#toast');t.textContent=msg;t.className=`visible ${error?'error':''}`;toastTimer=setTimeout(()=>t.className='',4200);}
async function api(path,data){
  const mutating=data!==undefined&&!path.endsWith('/preview');
  if(mutating){stateEpoch++;stateMutations++;}
  try{
    const r=await fetch(path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
    const v=await r.json();
    if(!r.ok||v.ok===false){const error=new Error(v.error||`请求失败 ${r.status}`);error.details=Array.isArray(v.errors)?v.errors:[];throw error;}
    if(v.state)S=v.state;return v;
  }finally{if(mutating)stateMutations--;}
}
async function act(path,data={},message){try{const v=await api(path,data);render();if(message)toast(message);return v;}catch(e){toast(e.message,true);return null;}}
function button(text,icon,action,cls=''){return `<button class="btn ${cls}" data-action="${E(action)}">${I(icon)}${text}</button>`;}
function modal(title,body,footer=''){modalSession++;const d=$('#modal');$('#modal-content').innerHTML=`<div class="modal-head"><h2>${title}</h2><button class="close-btn" aria-label="关闭" data-action="close">${I('close')}</button></div><div class="modal-body">${body}</div>${footer?`<div class="modal-footer">${footer}</div>`:''}`;if(!d.open)d.showModal();}
function closeModal(){modalSession++;importRequestSeq++;mapReadSeq++;mapPreviewSeq++;restoreRequestSeq++;if($('#modal').open)$('#modal').close();}
function render(){if(!S)return;const tabs=[['overview','grid'],['fleet','truck'],['orders','box'],['data','data'],['replay','replay']];$('#app').innerHTML=`<div class="shell"><aside class="sidebar"><div class="brand"><svg class="brandmark" viewBox="0 0 44 44" fill="none" aria-hidden="true"><path d="M3 33L16 10l8 13 5-8 12 18H3z" stroke="currentColor" stroke-width="1.8"/><path d="M11 33l9-16M24 33l5-10M15 14l5 3" stroke="currentColor" stroke-width="1.4"/></svg><div><b>山行</b><small>ALPINE OPS</small></div></div><div class="sidebar-label">WORKSPACE</div><nav class="nav" aria-label="主导航">${tabs.map(([v,i])=>`<button data-view="${v}" class="${view===v?'active':''}" aria-label="${names[v]}">${I(i)}<span>${names[v]}</span>${view===v?'<span class="arrow">›</span>':''}</button>`).join('')}</nav><div class="nav-divider"></div><div class="side-note">${I('leaf')}<br>让每一程山路<br>都有清晰的方向。</div><div class="sidebar-bottom"><div class="local-badge"><span class="dot"></span>本地工作空间</div><small>OFFLINE READY · v1.0</small></div></aside><main class="main"><header class="topbar"><div class="breadcrumbs">工作空间 <span>/</span> <strong>${names[view]}</strong></div><div class="topbar-right"><span class="demo-label">模拟数据 · 课程演示</span><span class="clock">${E(S.meta?.clock?.slice(0,10)||'2026-10-20')} &nbsp; ${time(S.meta?.clock)}</span><span class="avatar" title="本地操作员">OP</span></div></header><div class="content">${heading()}${view==='overview'?overview():view==='fleet'?fleetView():view==='orders'?ordersView():view==='data'?dataView():replayView()}<footer class="footline"><span>山行 ALPINE OPS &nbsp; / &nbsp; 景区无人车运行平台</span><span>本地存储 · 示意路网 · 所有时间为北京时间</span></footer></div></main></div>`;}
function heading(){const desc={snowline:'从 ODD 评估到风险加权调度，再到模拟反馈重规划。',overview:'车、路与任务，一目了然。',fleet:'查看车辆位置、运行状态与车载感知。',orders:'跟踪每一份物资，从出发到送达。',data:'统一接收定位、道路、气象与图像数据。',replay:'沿着时间线，追溯每一次道路变化与调度决策。'};let actions=view==='snowline'?snowlineHeadingActions():view==='overview'?button('导入数据','upload','import')+button(demoRunning?'停止演示':'运行闭环演示',demoRunning?'pause':'play',demoRunning?'stop-demo':'demo','primary'):view==='fleet'?button('上传图像','image','image-upload')+button('计算新方案','route','plan','primary'):view==='orders'?button('导出数据','download','export')+button('计算新方案','route','plan','primary'):view==='data'?button('导出数据','download','export')+button('导入数据','upload','import','primary'):button('刷新记录','refresh','refresh');return `<div class="page-heading"><div><div class="eyebrow">KANAS SCENIC AREA / DEMO</div><h1>${names[view]}</h1><p>${desc[view]}</p></div><div class="actions">${actions}</div></div>`;}
function stats(){const a=S.stats||{};return `<div class="stats"><div class="stat"><div class="stat-top">${I('truck')}在线车辆</div><div class="stat-number">${a.online_vehicles??0}<small>/ ${a.total_vehicles??0} 辆</small></div><div class="stat-foot"><span class="dot"></span>本地定位样例</div></div><div class="stat"><div class="stat-top">${I('box')}进行中任务</div><div class="stat-number">${a.active_orders??0}<small>单</small></div><div class="mini-bars" aria-hidden="true">${[9,15,12,20,17,24,21,28].map(h=>`<i style="height:${h}px"></i>`).join('')}</div></div><div class="stat ${a.open_events?'warn':''}"><div class="stat-top">${I('alert')}待处理告警</div><div class="stat-number">${a.open_events??0}<small>条</small></div><div class="stat-foot">${a.blocked_roads??0} 条路段禁行</div></div><div class="stat"><div class="stat-top">${I('check')}已完成配送</div><div class="stat-number">${a.delivered_orders??0}<small>/ ${(S.orders||[]).length} 单</small></div><div class="stat-foot">${(S.orders||[]).length?Math.round((a.delivered_orders||0)/S.orders.length*100):0}% 已送达</div></div></div>`;}
function overview(){return `${stats()}<div class="workspace"><section class="panel"><div class="panel-head"><div class="panel-title">${I('pin')}全域运行地图 <small>离线示意</small></div><div class="segmented" aria-label="地图图层"><button data-layer="terrain" class="${layer==='terrain'?'active':''}">地形</button><button data-layer="roads" class="${layer==='roads'?'active':''}">路网</button><button data-layer="weather" class="${layer==='weather'?'active':''}">环境</button></div></div>${mapHTML(S)}<div class="map-info"><span>● &nbsp; ${S.nodes.length} 个节点</span><span>— &nbsp; ${S.roads.length} 条路段</span><span>坐标：本地示意 / WGS84 样例</span><span class="right">${I('wifi')} 样例快照 ${shortTime(S.meta.clock)}</span></div></section><section class="panel fleet-panel"><div class="panel-head"><div class="panel-title">车队动态 <small>${S.vehicles.length} 辆</small></div><button class="text-button" data-view="fleet" aria-label="查看全部车辆">${I('chevron')}</button></div><div class="fleet-list">${S.vehicles.map(vehicleCard).join('')}</div><div class="fleet-footer"><span>数据来源：模拟车端</span><span>GPS / 北斗</span></div></section></div><div class="bottom-grid"><section class="panel"><div class="panel-head"><div class="panel-title">配送任务 <small>当前队列</small></div><button class="text-button" data-view="orders">全部任务 ${I('chevron')}</button></div>${orderTable(S.orders.slice(0,4))}</section><section class="panel"><div class="panel-head"><div class="panel-title">事件动态</div><button class="text-button" data-action="event-new">${I('plus')} 上报告警</button></div>${eventList(S.events.slice(0,3))}</section></div>`;}
function vehicleCard(v){return `<article class="vehicle-card" data-vehicle="${E(v.id)}" tabindex="0" role="button" aria-label="查看车辆 ${E(v.id)}"><div class="vehicle-title"><div class="v-icon">${I('truck')}</div><div class="v-name">${E(v.id)}<small>${E(v.name||'无人配送车')}</small></div>${statusTag(v.status)}</div><div class="vehicle-details"><div><span>电量</span><b>${Number(v.battery).toFixed(0)}%</b></div><div><span>速度</span><b>${v.speed_kmh??v.speed??0} <small>km/h</small></b></div><div><span>载重</span><b>${v.load_kg??0} <small>kg</small></b></div></div><div class="battery"><i style="width:${Math.max(0,Math.min(100,v.battery||0))}%;background:${v.battery<25?'#dba264':'#9bb67b'}"></i></div></article>`;}
function orderTable(orders,full=false){return `<div class="table-wrap"><table class="${full?'full-table':''}"><thead><tr><th>任务编号</th><th>配送目的地</th><th>执行车辆</th>${full?'<th>载重</th><th>配送时间窗</th><th>优先级</th>':''}<th>任务状态</th></tr></thead><tbody>${orders.map(o=>`<tr><td><strong>${E(o.id)}</strong></td><td>${E(o.destination||nodeName(o.node_id))}</td><td>${E(o.vehicle_id||'待分配')}</td>${full?`<td>${o.weight_kg} kg</td><td>${shortTime(o.window_start)} – ${shortTime(o.window_end)}</td><td>${o.priority==='high'?'<span class="tag warn">优先</span>':'常规'}</td>`:''}<td>${statusTag(o.status)}</td></tr>`).join('')}</tbody></table>${orders.length?'':'<div class="empty">没有匹配的任务</div>'}</div>`;}
function eventList(events){return events.length?`<div class="event-list">${events.map(e=>`<div class="event-item"><div class="event-dot ${e.severity!=='info'?'warn':''}">${I(e.severity==='info'?'check':'alert')}</div><div class="event-copy"><b>${E(e.title)}</b><p>${E(e.description||e.source||'本地事件')}</p></div><time>${shortTime(e.created_at)}</time></div>`).join('')}</div>`:'<div class="empty">当前没有告警事件</div>';}
function mapHTML(state){const nodes=state.nodes||[],roads=state.roads||[],veh=state.vehicles||[];const n=id=>nodes.find(x=>x.id===id);const points=r=>(r.geometry?.length?r.geometry:[n(r.from),n(r.to)].filter(Boolean).map(x=>[x.x,x.y])).map(p=>p.join(',')).join(' ');const contours=Array.from({length:14},(_,i)=>`<path d="M${-140+i*24} 0 Q${70+i*24} 125 ${-20+i*35} 260 T${20+i*40} 530 T${250+i*43} 800"/>`).join('');const contour2=Array.from({length:10},(_,i)=>`<path d="M${570+i*26} -50 Q${350+i*34} 160 ${690+i*35} 260 T${550+i*37} 560 T${920+i*28} 790"/>`).join('');const forests=Array.from({length:53},(_,i)=>{const x=(i*137+57)%990,y=(i*83+45)%650;return `<path d="M${x-3} ${y+5}l3-7 3 7z" fill="#b3c89d" opacity=".43"/>`;}).join('');let routePaths='';const plan=state.plans?.[0];const routeSets=plan?.routes||veh.map(v=>({nodes:v.route}));for(const rt of routeSets){for(let j=1;j<(rt.nodes||[]).length;j++){const a=rt.nodes[j-1],b=rt.nodes[j];const r=roads.find(r=>(r.from===a&&r.to===b)||(r.from===b&&r.to===a));if(r&&r.status==='passable')routePaths+=`<polyline points="${points(r)}" fill="none" stroke="#4e8272" stroke-width="4" stroke-dasharray="8 5" opacity=".85"/>`;}}
return `<div class="map-wrap"><svg class="map" viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice" role="img" aria-label="离线路网示意地图，显示车辆、道路与配送节点"><defs><pattern id="grid" width="65" height="65" patternUnits="userSpaceOnUse"><path d="M65 0H0V65" fill="none" stroke="#cbd7ba" stroke-width=".6" opacity=".25"/></pattern><filter id="shadow"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#254331" flood-opacity=".18"/></filter></defs><g class="map-zoom-group" style="transform:scale(${zoom})"><rect width="1000" height="700" fill="${layer==='roads'?'#f3f5ee':'#e9efdf'}"/><path d="M0 0H360Q300 150 355 225T280 390Q150 440 170 700H0Z" fill="#dce6ce"/><path d="M610 0Q710 100 630 190T720 350Q870 400 790 600L900 700H1000V0Z" fill="#dae5ce"/><g fill="none" stroke="#b8c9a2" stroke-width="1" opacity="${layer==='roads'?'.12':'.45'}">${contours}${contour2}</g><path d="M545 -60C580 85 426 96 461 215S590 319 490 410 587 575 551 760" stroke="#c2dad1" stroke-width="29" fill="none"/><path d="M545 -60C580 85 426 96 461 215S590 319 490 410 587 575 551 760" stroke="#d2e5db" stroke-width="21" fill="none"/><path d="M110 285C100 210 227 193 266 243s-6 133-85 127-67-43-71-85Z" fill="#c4dcd0"/><path d="M119 283C111 223 224 207 253 247s-8 110-73 111-62-36-61-75Z" fill="#cfe3d8"/><rect width="1000" height="700" fill="url(#grid)"/>${layer==='roads'?'':forests}<text x="190" y="293" text-anchor="middle" fill="#8eaca0" font-size="14" letter-spacing="4">喀纳斯湖</text><text x="765" y="132" fill="#a1b290" font-size="17" letter-spacing="6" transform="rotate(-13 765 132)">阿尔泰山麓</text><text x="665" y="590" fill="#a0b28c" font-size="14" letter-spacing="5">山地森林</text>${roads.map(r=>`<polyline points="${points(r)}" fill="none" stroke="#f7f8f0" stroke-width="12" stroke-linejoin="round"/><polyline points="${points(r)}" fill="none" stroke="${r.status==='blocked'?'#c9835f':r.status==='unknown'?'#ccb47c':'#a9be91'}" stroke-width="5" stroke-linejoin="round" ${r.status==='blocked'?'stroke-dasharray="7 5"':''}/>`).join('')}${routePaths}${roads.map(r=>{const geom=r.geometry?.length?r.geometry:[n(r.from),n(r.to)].filter(Boolean).map(x=>[x.x,x.y]);const p=geom[Math.floor(geom.length/2)]||[0,0];const mx=geom.length===2?(geom[0][0]+geom[1][0])/2:p[0],my=geom.length===2?(geom[0][1]+geom[1][1])/2:p[1];return `<polyline class="road-click ${selectedMapFeature?.kind==='road'&&selectedMapFeature.id===r.id?'search-match-road':''}" points="${points(r)}" data-road="${E(r.id)}"/><text x="${mx+10}" y="${my-10}" class="road-label">${E(r.id)}${r.status==='blocked'?' · 禁行':''}</text>${r.status==='blocked'?`<g transform="translate(${mx},${my})"><circle r="12" fill="#c77850" stroke="#fff" stroke-width="3"/><path d="M-4 -4l8 8 M4 -4l-8 8" stroke="white" stroke-width="2"/></g>`:''}`;}).join('')}${nodes.map(v=>`<g transform="translate(${v.x},${v.y})"><circle r="${v.type==='depot'?12:7}" fill="#f8faf2" stroke="#829e6d" stroke-width="2"/>${v.type==='depot'?'<path d="M-5 3v-6l5-3 5 3v6z" stroke="#6e8b5b" stroke-width="1.4" fill="none"/>':''}<text x="0" y="${v.type==='depot'?30:23}" text-anchor="middle" class="node-label">${E(v.name)}</text></g>`).join('')}${layer==='weather'?roads.map((r,i)=>{const p=r.geometry?.[1];if(!p)return '';const stale=Object.values(r.weather||{}).some(f=>!f.fresh);return `<g transform="translate(${p[0]},${p[1]-48})"><rect x="-35" y="-14" width="70" height="24" rx="5" fill="${stale?'#fbf0d9':'#fafff3'}" stroke="#d3ddc3"/><text text-anchor="middle" y="2" fill="#859768" font-size="10">${stale?'气象过期':`${r.weather?.temperature?.value??'—'} °C`}</text></g>`;}).join(''):''}${veh.map(v=>{let x=v.x,y=v.y;if(x==null||y==null){const a=n(v.node_id);x=a?.x||500;y=a?.y||350;}const color=v.status==='hold'?'#c28e4e':v.status==='offline'?'#a0a799':'#2b6f58';return `<g class="vehicle-marker" data-vehicle="${E(v.id)}" transform="translate(${x},${y})" filter="url(#shadow)"><circle r="25" fill="${color}" opacity=".1"/><rect x="-17" y="-17" width="34" height="34" rx="10" fill="${color}" stroke="#fff" stroke-width="3"/><path d="M-9-5H3v10H-9z M3-2h4l3 4v3H3 M-6 6v2 M6 6v2" stroke="white" fill="none" stroke-width="1.7"/><rect x="-28" y="-40" width="56" height="18" rx="4" fill="#fffffff2"/><text y="-27" text-anchor="middle" font-size="11" fill="#4b6b48" font-weight="600">${E(v.id)}</text></g>`;}).join('')}</g></svg><div class="map-label"><span class="dot"></span>喀纳斯景区 · 演示路网</div><div class="map-tools"><button data-action="zoom-in" aria-label="放大地图">${I('plus')}</button><button data-action="zoom-out" aria-label="缩小地图">${I('minus')}</button><button data-action="zoom-reset" aria-label="重置地图视图">${I('expand')}</button></div>${meta.source==='snowline_schematic'?'':'<div class="map-compass">N<span></span></div>'}<div class="map-scale"><b></b>示意图 · 非等比例</div><div class="map-legend"><span><i></i>可通行</span><span><i class="route"></i>规划路线</span><span><i class="closed"></i>禁行</span></div></div>`;}
function fleetView(){return `<div class="status-strip">${I('info')}定位、速度与电量来自所选工作区；点击车辆可查看采集时间、来源与感知图像。</div><div class="grid-cards">${S.vehicles.map(v=>`<section class="panel large-vehicle"><div style="display:flex;justify-content:space-between;align-items:center"><h3>${E(v.id)}</h3>${statusTag(v.status)}</div><p class="panel-sub">${E(v.name)}</p><div class="detail-kv"><div><small>当前路段</small><b>${E(v.road_id||v.node_id||'—')}</b></div><div><small>路段进度</small><b>${Math.round((v.progress||0)*100)}%</b></div><div><small>剩余电量</small><b>${v.battery}%</b></div><div><small>行驶速度</small><b>${v.speed_kmh} km/h</b></div><div><small>载重 / 上限</small><b>${v.load_kg} / ${v.capacity_kg} kg</b></div><div><small>通信状态</small><b>${v.online?'在线':'离线'}</b></div></div><p class="panel-sub">更新于 ${time(v.updated_at)}</p><button class="btn" data-vehicle="${E(v.id)}">${I('image')}查看车辆与感知</button></section>`).join('')}</div><section class="panel" style="margin-top:22px"><div class="panel-head"><div class="panel-title">全车队路线</div><span class="panel-sub">${E(S.plans?.[0]?.id||'初始路线样例')}</span></div>${mapHTML(S)}</section>`;}
function ordersView(){const list=S.orders.filter(o=>(orderFilter==='all'||o.status===orderFilter)&&[o.id,o.destination,o.vehicle_id].join(' ').toLowerCase().includes(filter.toLowerCase()));return `${stats()}<div class="filterbar"><div class="searchbox">${I('search')}<input id="order-search" aria-label="搜索任务" placeholder="搜索编号、目的地或车辆…" value="${E(filter)}"></div><select id="order-filter" aria-label="筛选任务状态">${[['all','全部状态'],['loaded','配送中'],['pending','待装车'],['delivered','已送达']].map(([v,t])=>`<option value="${v}" ${v===orderFilter?'selected':''}>${t}</option>`).join('')}</select><span class="panel-sub">共 ${list.length} 个任务</span></div><section class="panel">${orderTable(list,true)}</section><div class="note" style="margin-left:0;margin-right:0">路线规划为本地最短路演示。车辆载重、电量与时间窗在任务表中保留；首版不提供生产级车队优化或安全控制。</div>`;}
function baseDataView(){const imgs=S.images||[];return `<div class="data-layout"><section class="panel"><div class="panel-head"><div class="panel-title">数据接入</div><span class="tag gray">本地文件</span></div>${(S.sources||[]).map((s,i)=>`<div class="data-source"><div class="source-icon">${I(['pin','layers','cloud','image','globe'][i%5])}</div><div class="source-info"><b>${E(s.name)}</b><p>${E(s.description)}</p></div><span class="tag ${/live|connected/.test(s.status)?'':'gray'}">${E({simulated:'模拟',simulation:'模拟',ready:'已就绪',not_connected:'未接入',offline:'离线',pending:'待接入',local:'本地'}[s.status]||s.status)}</span></div>`).join('')}<div class="note">卫星遥感与 DEM 可作为后续图层接入。可在“地图与路网”导入本地底图和道路；此处不会自动连接外部卫星、定位或气象服务。</div></section><section class="panel"><div class="panel-head"><div class="panel-title">文件导入</div>${I('upload')}</div><div class="upload-zone">${I('data')}<div>让不同来源的数据，汇聚在一处</div><p>支持 JSON / CSV 结构化数据与 JPG / PNG / WebP 图像<br>按车辆、路段与采集时间关联，保存到本地数据库。</p><div class="actions" style="justify-content:center">${button('选择数据文件','upload','import','primary')}${button('上传图像','image','image-upload')}</div></div><div class="note">每个气象字段独立保留来源、采集时间和有效期。上传图像不会刷新旧气象；重复观测编号会被跳过。</div></section></div><section class="panel" style="margin-top:20px"><div class="panel-head"><div class="panel-title">道路条件与数据时效 <small>${S.stats.expired_fields} 项过期</small></div><span class="panel-sub">按模拟时钟 ${time(S.meta.clock)} 评估</span></div><div class="table-wrap"><table><thead><tr><th>路段</th><th>通行状态</th><th>温度 / 时效</th><th>雪深 / 时效</th><th>能见度 / 时效</th><th>操作</th></tr></thead><tbody>${S.roads.map(r=>`<tr><td><strong>${E(r.id)}</strong> · ${E(r.name)}</td><td>${statusTag(r.status)}</td>${['temperature','snow_depth','visibility'].map(k=>{const f=r.weather?.[k];return `<td>${f?`${E(f.value)} ${E(f.unit||'')} &nbsp; <span class="tag ${f.fresh?'':'warn'}">${f.fresh?'有效':'已过期'}</span>`:'—'}</td>`;}).join('')}<td><button class="text-button" data-road="${E(r.id)}">查看详情</button></td></tr>`).join('')}</tbody></table></div></section><section class="panel" style="margin-top:20px"><div class="panel-head"><div class="panel-title">图像与感知 <small>${imgs.length} 张</small></div><button class="text-button" data-action="image-upload">${I('plus')} 添加图像</button></div>${imgs.length?`<div class="image-grid">${imgs.map(im=>`<article class="image-tile" data-image="${E(im.id)}"><img src="${E(im.url||'scene.svg')}" alt="${E(im.name)}"><p>${E(im.vehicle_id)} · ${E(im.road_id||im.segment_id)}<br><span style="color:#a2ad96">${time(im.captured_at)} ${im.url?'本地采集图像':'模拟感知图像'}</span></p></article>`).join('')}</div>`:'<div class="empty">还没有图像，上传后可按车辆和路段追溯。</div>'}</section><div style="display:flex;justify-content:flex-end;margin-top:17px">${button('重置本地样例','refresh','reset','small')}</div>`;}
function replayView(){const h=[...(S.history||[])].reverse();const active=preview||S;return `<div class="status-strip">${I('replay')}历史回放为只读快照，不会下发方案或改变当前运行数据。</div><div class="replay-layout"><section class="panel"><div class="panel-head"><div class="panel-title">事件现场 <small>${preview?'历史快照':'当前状态'}</small></div><span class="panel-sub">${time(active.meta.clock)}</span></div>${mapHTML(active)}<div class="replay-controls">${button(replayTimer?'暂停':'播放记录',replayTimer?'pause':'play',replayTimer?'replay-pause':'replay-play','primary small')}${button('回到当前','refresh','replay-live','small')}<div class="progress-bar"><i style="width:${h.length?((replayIndex+1)/h.length*100):0}%"></i></div><span class="replay-status">${preview?`${replayIndex+1} / ${h.length}`:'当前'}</span></div></section><section class="panel"><div class="panel-head"><div class="panel-title">回放时间线</div><span class="panel-sub">${h.length} 条</span></div><div class="steps" style="max-height:430px;overflow:auto">${h.length?h.map((x,i)=>`<div class="step ${preview&&replayIndex===i?'active':''}" data-snapshot="${E(x.id)}" style="cursor:pointer"><div class="step-num">${i+1}</div><div><h3>${E(x.label)}</h3><p>${time(x.time)} · ${E(x.scenario||'数据变更')}</p></div></div>`).join(''):'<p class="help-text">运行演示或导入数据后生成记录。</p>'}</div></section></div><section class="panel" style="margin-top:20px"><div class="panel-head"><div class="panel-title">快照事件</div></div>${eventList((active.events||[]).slice(0,8))}</section>`;}
function vehicleModal(id,state=S,readonly=false){const v=state.vehicles.find(v=>v.id===id);if(!v)return;const imgs=state.images.filter(x=>x.vehicle_id===id),im=imgs[0];modal(`${E(id)} · ${E(v.name)}`,`<div style="display:flex;justify-content:space-between">${statusTag(v.status)}<span class="panel-sub">更新于 ${time(v.updated_at)}</span></div><div class="detail-kv"><div><small>当前路段 / 进度</small><b>${E(v.road_id||'节点')} / ${Math.round((v.progress||0)*100)}%</b></div><div><small>位置（WGS84 样例）</small><b>${Number(v.lon||0).toFixed(5)}, ${Number(v.lat||0).toFixed(5)}</b></div><div><small>电量 / 载重</small><b>${v.battery}% / ${v.load_kg} kg</b></div><div><small>当前路线</small><b style="font-size:11px">${(v.route||[]).map(E).join(' → ')||'待命'}</b></div></div>${v.status==='hold'?'<div class="notice">车辆停留在当前路段中途。演示规划会保留实际位置并请求人工处置，不会将车辆移动到路口。</div>':''}${im?`<div style="margin-top:18px"><p class="panel-sub">最新图像 · ${time(im.captured_at)} · ${E(im.road_id)}</p><div data-image="${E(im.id)}" style="cursor:pointer"><img class="modal-image" src="${E(im.url||'scene.svg')}" alt="${E(im.name)}"></div><p class="panel-sub">${im.url?'本地上传图像':'模拟场景 · 识别框来自示例结构化数据'}</p></div>`:'<div class="empty">暂无关联图像，可上传车载关键帧。</div>'}`,(readonly?'':button('上传图像','upload',`vehicle-upload:${id}`))+button('关闭','check','close','primary'));}
function roadModal(id,state=S,readonly=false){const r=state.roads.find(r=>r.id===id);if(!r)return;modal(`${E(id)} · ${E(r.name)}`,`<div style="display:flex;justify-content:space-between">${statusTag(r.status)}<span class="panel-sub">${E(r.from)} → ${E(r.to)} · ${r.length_km} km</span></div><p class="help-text" style="margin-top:18px">${E(r.reason||'当前无道路限制')}</p><div class="table-wrap"><table><thead><tr><th>字段</th><th>观测值</th><th>采集时间 / 来源</th><th>时效</th></tr></thead><tbody>${Object.entries(r.weather||{}).map(([k,f])=>`<tr><td>${{temperature:'温度',snow_depth:'雪深',visibility:'能见度'}[k]||E(k)}</td><td>${E(f.value)} ${E(f.unit)}</td><td>${time(f.measured_at)}<br>${E(f.source)}</td><td><span class="tag ${f.fresh?'':'warn'}">${f.fresh?'有效':'已过期'} / ${f.ttl_seconds}s</span></td></tr>`).join('')}</tbody></table></div><div class="note" style="margin:18px 0 0">新图像只更新图像与关联信息，不刷新这些观测的有效期。过期道路条件需补充观测后再评估。</div>`,readonly?button('关闭','check','close','primary'):r.status==='blocked'?button('确认清障恢复','check',`clear-road:${id}`,'primary'):button('上报障碍','alert',`block-road:${id}`,'orange'));}
function imageModal(id,state=S){const im=state.images.find(i=>i.id===id);if(!im)return;const dets=(state.detections||[]).filter(d=>d.image_id===id);const w=im.width||960,h=im.height||540;modal('图像与结构化识别结果',`<div style="position:relative"><img class="modal-image" style="width:100%;display:block" src="${E(im.url||'scene.svg')}" alt="${E(im.name)}">${dets.map(d=>{const b=d.bbox||[0,0,0,0];return `<div style="position:absolute;left:${b[0]/w*100}%;top:${b[1]/h*100}%;width:${b[2]/w*100}%;height:${b[3]/h*100}%;border:2px solid #e2b167"><span style="position:absolute;bottom:100%;left:-2px;background:#dfac61;color:white;font-size:9px;padding:3px 5px;white-space:nowrap">${E(d.category)} ${Math.round(d.confidence*100)}%</span></div>`;}).join('')}</div><p class="help-text" style="margin-top:14px">${E(im.id)} · ${E(im.vehicle_id)} · ${E(im.road_id||im.segment_id)}<br>拍摄 ${time(im.captured_at)} / 接收 ${time(im.received_at)}<br>${im.url?'来源：本地上传；平台未自动执行图像识别。':'来源：模拟场景与模拟识别数据。'}</p>${dets.length?`<div class="code-block">${E(JSON.stringify(dets.map(d=>({category:d.category,confidence:d.confidence,bbox:d.bbox,source:d.source})),null,2))}</div>`:'<div class="notice">暂无对应的结构化识别结果，可在数据中心导入 detections 数据。</div>'}`,button('关闭','check','close','primary'));}
function eventModal(road){modal('上报道路障碍',`<p class="help-text">将图像或现场观测关联到具体路段。上报后路段进入禁行状态，并记录事件来源。</p><div class="field-row"><div class="field"><label for="event-road">对应路段</label><select id="event-road">${S.roads.map(r=>`<option value="${E(r.id)}" ${r.id===(road||'R04')?'selected':''}>${E(r.id)} · ${E(r.name)}</option>`).join('')}</select></div><div class="field"><label for="event-vehicle">上报车辆</label><select id="event-vehicle">${S.vehicles.map(v=>`<option value="${E(v.id)}" ${v.id==='AV02'?'selected':''}>${E(v.id)}</option>`).join('')}</select></div></div><div class="field"><label for="event-description">异常描述</label><textarea id="event-description" rows="3" maxlength="500">道路发现落石，暂停通行，等待现场确认。</textarea></div>`,button('取消','close','close')+button('提交障碍事件','alert','event-submit','primary'));}
async function planModal(){const r=await act('/api/plan',{});if(!r)return;const p=S.plans[0];showPlan(p);}
function planStopsHTML(route){
  if(!route.stops?.length)return '';
  return `<div class="plan-stops">${route.stops.map((stop,i)=>`<div><b>第 ${i+1} 站 · ${E(nodeName(stop.node_id))}</b><span>预计 ${time(stop.arrival_at)} · 累计 ${E(stop.eta_minutes)} 分钟</span>${stop.late_order_ids?.length?`<span class="plan-stop-late">超时订单：${stop.late_order_ids.map(E).join('、')}</span>`:''}</div>`).join('')}</div>`;
}
function showPlan(p){if(!p)return toast('暂无调度方案',true);modal('调度方案 · '+E(p.id),`<div style="display:flex;justify-content:space-between">${statusTag(p.status)}<span class="panel-sub">${time(p.created_at)}</span></div><p class="help-text" style="margin-top:16px">${E(p.summary)}</p>${p.routes.map(r=>`<div class="plan-line"><b>${E(r.vehicle_id)}</b><div>${r.status==='hold'?`<span style="color:#b18a52">保留当前位置 · ${E(r.reason)}</span>`:`${r.nodes.map(E).join(' → ')}<br><small>${r.distance_km} km · 演示 ETA ${r.eta_minutes} 分钟</small>${planStopsHTML(r)}`}</div></div>`).join('')}<div class="notice" style="margin-top:18px">本地 Dijkstra 最短路演示；不执行车辆控制。禁行路段内车辆保持待命，电量与时间窗等约束仍需接入正式调度模块。</div>`,button('稍后处理','close','close')+(p.status!=='dispatched'&&p.solver_status!=='infeasible'?button('保存本地演示方案','send',`dispatch:${p.id}`,'primary'):''));}
function importModal(){importDraft=null;modal('导入结构化数据',`<p class="help-text">选择数据类型后导入 JSON 或 CSV。先校验整批记录，再写入本地数据库。</p><div class="field"><label for="import-kind">数据类型</label><select id="import-kind">${[['vehicles','车辆状态'],['telemetry','GPS 轨迹与定位'],['orders','配送订单'],['roads','道路通行状态'],['observations','气象与环境观测'],['detections','结构化识别结果'],['events','异常事件']].map(([v,t])=>`<option value="${v}">${t} (${v})</option>`).join('')}</select></div><div class="upload-zone" style="margin:0">${I('upload')}<div>JSON 数组 / {kind, records} / CSV 表头</div><p>可使用随 App 提供的 samples 示例文件。<br>CSV 中 bbox 字段请使用 JSON 数组文本。</p>${button('选择文件','upload','choose-import','primary')}</div><div id="import-preview"></div>`,button('取消','close','close')+'<button class="btn primary" id="import-confirm" data-action="import-submit" disabled>校验并导入</button>');}
function parseCSV(text){const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}else cell+=c;}if(quoted)throw new Error('CSV 引号未闭合');row.push(cell);if(row.some(x=>x.trim()))rows.push(row);if(rows.length<2)throw new Error('CSV 需要表头和数据行');const headers=rows.shift().map(x=>x.trim().replace(/^\uFEFF/,''));if(new Set(headers).size!==headers.length)throw new Error('CSV 表头存在重复字段');return rows.map((r,i)=>{if(r.length!==headers.length)throw new Error(`CSV 第 ${i+2} 行列数不一致`);return Object.fromEntries(headers.map((h,j)=>{let v=r[j].trim();if(v==='true')v=true;else if(v==='false')v=false;else if(/^[-+]?\d+(\.\d+)?$/.test(v)&&h!=='id'&&!h.endsWith('_id'))v=Number(v);else if((v.startsWith('[')&&v.endsWith(']'))||(v.startsWith('{')&&v.endsWith('}'))){try{v=JSON.parse(v);}catch{}}return [h,v];}));});}
async function importFile(file){
  if(importBusy)return toast('上一批数据仍在导入，请稍候',true);
  const requestSeq=++importRequestSeq,session=modalSession;
  const current=()=>requestSeq===importRequestSeq&&session===modalSession;
  const confirm=$('#import-confirm'),previewBox=$('#import-preview');
  if(confirm)confirm.disabled=true;
  importDraft=null;
  try{
    if(file.size>5*1024*1024)throw new Error('数据文件不能超过 5 MB');
    let kind=$('#import-kind').value;
    const txt=(await file.text()).replace(/^\uFEFF/,'');
    if(!current())return;
    let records;
    if(/\.csv$/i.test(file.name))records=parseCSV(txt);
    else{const o=JSON.parse(txt);if(Array.isArray(o))records=o;else{records=o.records;if(o.kind){if(!Array.from($('#import-kind').options).some(x=>x.value===o.kind))throw new Error('文件的数据类型不受支持');kind=o.kind;$('#import-kind').value=kind;}}}
    if(!Array.isArray(records)||!records.length)throw new Error('文件必须包含非空 records 数组');
    previewBox.innerHTML=`<p class="help-text" style="margin-top:15px">${E(file.name)} · ${records.length} 条记录 · 正在预检…</p>`;
    const checked=await api(kind==='telemetry'?'/api/telemetry/preview':'/api/import/preview',{kind,records});
    if(!current())return;
    const result=checked.preview||checked;
    importDraft={kind,records,checked:result};
    const imported=result.imported??records.length,skipped=result.skipped??0,ignored=result.ignored??0;
    previewBox.innerHTML=`<p class="help-text" style="margin-top:15px">${E(file.name)} · ${records.length} 条记录 · ${E(kind)}</p><div class="notice preview-success">整批预检通过：预计接收 ${imported} 条，跳过重复 ${skipped} 条${ignored?`，保留历史但不更新当前定位 ${ignored} 条`:''}。导入时仍会复核最新数据状态。</div>${(result.warnings||[]).slice(0,5).map(w=>`<div class="notice" style="margin-top:8px">${E(w)}</div>`).join('')}<pre class="code-block">${E(JSON.stringify(records.slice(0,2),null,2))}</pre>`;
    confirm.disabled=false;
  }catch(e){
    if(!current())return;
    importDraft=null;
    const detail=(e.details||[]).slice(0,5).map(x=>{
      if(typeof x==='string')return x;
      return [x.row!=null?`第 ${x.row} 行`:null,x.field||null,x.message||x.error||JSON.stringify(x)].filter(Boolean).join(' · ');
    });
    if(previewBox)previewBox.innerHTML=`<div class="notice" style="margin-top:15px">预检未通过：${E(e.message)}。请修正文件后重新选择。</div>${detail.map(x=>`<div class="notice" style="margin-top:6px">${E(x)}</div>`).join('')}${(e.details||[]).length>detail.length?`<p class="help-text">另有 ${(e.details||[]).length-detail.length} 条错误</p>`:''}`;
    toast(e.message,true);
  }
}
function uploadModal(vehicle){modal('上传车载图像',`<p class="help-text">图像按采集时间关联车辆与道路。上传过程不执行识别，也不会更新旧气象。</p><div class="field-row"><div class="field"><label for="image-vehicle">车辆编号</label><select id="image-vehicle">${S.vehicles.map(v=>`<option value="${E(v.id)}" ${v.id===vehicle?'selected':''}>${E(v.id)}</option>`).join('')}</select></div><div class="field"><label for="image-road">拍摄路段</label><select id="image-road">${S.roads.map(r=>`<option value="${E(r.id)}" ${r.id==='R04'?'selected':''}>${E(r.id)} · ${E(r.name)}</option>`).join('')}</select></div></div><div class="field"><label for="image-time">采集时间（北京时间）</label><input id="image-time" type="datetime-local" step="1" value="${E(S.meta.clock.slice(0,19))}"></div><div class="notice">支持 JPG / PNG / WebP，单张不超过 12 MB。文件仅保存在本机。</div>`,button('取消','close','close')+button('选择并上传图像','upload','choose-image','primary'));}
async function uploadImage(file){try{if(file.size>12*1024*1024)throw new Error('图像不能超过 12 MB');const vehicle_id=$('#image-vehicle').value,road_id=$('#image-road').value,t=$('#image-time').value;if(!t)throw new Error('请填写采集时间');const base64=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(new Error('无法读取文件'));r.readAsDataURL(file);});const dims=await new Promise((res,rej)=>{const im=new Image();im.onload=()=>res({width:im.naturalWidth,height:im.naturalHeight});im.onerror=()=>rej(new Error('无法解码图像'));im.src=base64;});await api('/api/images',{name:file.name,base64,vehicle_id,road_id,captured_at:t+'+08:00',...dims});closeModal();render();toast('图像已保存，气象字段时效保持独立');}catch(e){toast(e.message,true);}}
function demoModal(){modal('运行一次完整闭环',`<p class="help-text">使用当前本地数据，在约 8 秒内演示道路变化与调度过程，并留下可回放的记录。</p><div class="steps"><div class="step"><div class="step-num">1</div><div><h3>AV02 上报障碍</h3><p>R04 路段禁行，车辆保留在路段中途。</p></div></div><div class="step"><div class="step-num">2</div><div><h3>重新规划并下发</h3><p>可行车辆绕行；受困车辆安全待命。</p></div></div><div class="step"><div class="step-num">3</div><div><h3>模拟外部清障确认</h3><p>记录恢复依据，道路恢复通行。</p></div></div></div><div class="notice">演示会修改当前路段与车辆状态，不会连接或控制真实车辆。历史快照保存在本地，可在事件回放中查看。</div>`,button('取消','close','close')+button('开始演示','play','demo-start','primary'));}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function runDemo(){closeModal();demoRunning=true;demoCancel=false;try{await api('/api/scenario',{step:'obstacle'});render();toast('① 障碍上报：R04 禁行，AV02 保留当前位置');await delay(2200);if(demoCancel)return;await api('/api/plan',{});render();toast('② 已生成新路线，受困车辆保持待命');await delay(2200);if(demoCancel)return;const p=S.plans[0];if(p&&p.solver_status!=='infeasible')await api('/api/dispatch',{plan_id:p.id});render();toast('③ 本地演示方案已记录，未连接车端');await delay(2200);if(demoCancel)return;await api('/api/scenario',{step:'restore'});render();toast('④ 已记录模拟清障确认，闭环完成，可查看事件回放');}catch(e){toast(e.message,true);}finally{demoRunning=false;render();}}
async function loadSnapshot(id,index){try{preview=await api('/api/history/'+encodeURIComponent(id));if(preview.state)preview=preview.state;replayIndex=index;render();}catch(e){toast(e.message,true);stopReplay();}}
function stopReplay(){if(replayTimer)clearInterval(replayTimer);replayTimer=null;}
async function playReplay(){if(!S.history?.length)return toast('还没有回放记录');stopReplay();const history=[...S.history].reverse();let i=0;await loadSnapshot(history[i].id,i);replayTimer=setInterval(async()=>{i++;if(i>=history.length){stopReplay();render();toast('回放结束');return;}await loadSnapshot(history[i].id,i);},1600);render();}
async function legacyHandle(action){if(!action)return;if(action.startsWith('dispatch:')){const r=await act('/api/dispatch',{plan_id:action.slice(9)},'演示方案已保存在本地');if(r)closeModal();return;}if(action.startsWith('vehicle-upload:'))return uploadModal(action.slice(15));if(action.startsWith('block-road:'))return eventModal(action.slice(11));if(action.startsWith('clear-road:')){const id=action.slice(11);return modal('确认道路恢复',`<p class="help-text">路段 ${E(id)} 的恢复需要外部清障或现场核验依据。</p><div class="field"><label for="clear-reason">确认依据</label><textarea id="clear-reason" rows="3">模拟外部清障确认，现场已核验道路可通行。</textarea></div><div class="notice">此操作将解除禁行并记录确认依据。不会把旧气象字段标为最新。</div>`,button('取消','close','close')+button('确认恢复','check',`confirm-clear:${id}`,'primary'));}if(action.startsWith('confirm-clear:')){const description=$('#clear-reason').value.trim();if(!description)return toast('请填写恢复依据',true);const r=await act('/api/events',{type:'clearance',road_id:action.slice(14),confirmed:true,description},'道路已恢复，确认依据已记录');if(r)closeModal();return;}
switch(action){case'close':closeModal();break;case'zoom-in':zoom=Math.min(1.8,zoom+.2);render();break;case'zoom-out':zoom=Math.max(.8,zoom-.2);render();break;case'zoom-reset':zoom=1;render();break;case'plan':await planModal();break;case'event-new':eventModal();break;case'event-submit':{const description=$('#event-description').value.trim();if(!description)return toast('请填写异常描述',true);const r=await act('/api/events',{type:'obstacle',road_id:$('#event-road').value,vehicle_id:$('#event-vehicle').value,description},'障碍已记录，道路状态已更新');if(r)closeModal();break;}case'import':importModal();break;case'choose-import':$('#file-import').value='';$('#file-import').click();break;case'import-submit':{if(!importDraft)return;importDraft.kind=$('#import-kind').value;const r=await act('/api/import',importDraft);if(r){closeModal();toast(`已导入 ${r.imported??0} 条，跳过重复记录 ${r.skipped??0} 条`);}break;}case'image-upload':uploadModal('AV02');break;case'choose-image':$('#file-image').value='';$('#file-image').click();break;case'export':{try{const r=await fetch('/api/export');if(!r.ok)throw new Error('导出失败');const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`山行-数据快照-${S.meta.clock.slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);toast('已导出完整数据快照');}catch(e){toast(e.message,true);}break;}case'demo':demoModal();break;case'demo-start':runDemo();break;case'stop-demo':demoCancel=true;toast('演示已停止，已完成步骤保留在事件记录中');break;case'replay-play':playReplay();break;case'replay-pause':stopReplay();render();break;case'replay-live':stopReplay();preview=null;render();break;case'refresh':try{S=await api('/api/state');render();toast('数据已刷新');}catch(e){toast(e.message,true);}break;case'reset':modal('重置本地数据',`<p class="help-text">将当前内置演示工作区恢复为初始样例，并清除该工作区的历史回放。其他地图工作区仍保留。</p><div class="notice">此操作不可撤销。建议先在数据中心下载完整备份；已上传的原始图像文件会随其他工作区继续保留。</div>`,button('取消','close','close')+button('确认重置','refresh','reset-confirm','danger'));break;case'reset-confirm':{const r=await act('/api/reset',{confirmed:true},'已恢复初始模拟样例');if(r){preview=null;stopReplay();closeModal();}break;}}
}
document.addEventListener('click',e=>{const t=e.target.closest('[data-action],[data-view],[data-vehicle],[data-road],[data-image],[data-layer],[data-snapshot]');if(!t)return;if(t.dataset.action)return handle(t.dataset.action);if(t.dataset.view){stopReplay();view=t.dataset.view;render();window.scrollTo(0,0);return;}if(t.dataset.layer){layer=t.dataset.layer;render();return;}if(t.dataset.vehicle)return vehicleModal(t.dataset.vehicle,view==='replay'?(preview||S):S,view==='replay');if(t.dataset.road)return roadModal(t.dataset.road,view==='replay'?(preview||S):S,view==='replay');if(t.dataset.image)return imageModal(t.dataset.image,view==='replay'?(preview||S):S);if(t.dataset.snapshot){stopReplay();return loadSnapshot(t.dataset.snapshot,[...S.history].reverse().findIndex(x=>x.id===t.dataset.snapshot));}});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('.vehicle-card')){e.preventDefault();vehicleModal(e.target.dataset.vehicle);}});
document.addEventListener('change',e=>{if(e.target.id==='order-filter'){orderFilter=e.target.value;render();}if(e.target.id==='file-import'&&e.target.files[0])importFile(e.target.files[0]);if(e.target.id==='file-image'&&e.target.files[0])uploadImage(e.target.files[0]);});
document.addEventListener('input',e=>{if(e.target.id==='order-search'){filter=e.target.value;const pos=e.target.selectionStart;render();$('#order-search').focus();$('#order-search').setSelectionRange(pos,pos);}});
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();}});
(async()=>{try{S=await api('/api/state');render();}catch(e){$('#app').innerHTML=`<div class="error-screen"><h1>本地服务尚未就绪</h1><p>${E(e.message)}</p><p>请使用「山行.exe」或「启动山行.cmd」启动应用。</p><button class="btn" onclick="location.reload()">重新连接</button></div>`;}})();

// v1.1 — local map workspaces, georeferenced imagery and traceable telemetry.
let mapsCatalog=[],mapsLoaded=false,mapsLoading=false,mapDraft=null,mapPreview=null,mapPreviewKey='',mapEditMode=null,selectedVehicle=null;
let mapUndo=[],roadDraft=null,controlPoints=[],restorePreview=null,restoreRequestSeq=0;
let selectedMapFeature=null,controlPointIndex=null;
let advancedUI=false;
const uiDisclosures=new Map();
const uiAdvancedViews=new Set(['maps','data','replay']);
function uiDetails(key,title,body,open=false,cls=''){
  const scoped=(S?.map?.id||'app')+':'+key;
  const expanded=uiDisclosures.has(scoped)?uiDisclosures.get(scoped):open;
  return `<details class="ui-details ${cls}" data-ui-disclosure="${E(scoped)}" ${expanded?'open':''}><summary>${title}</summary><div class="ui-details-body">${body}</div></details>`;
}
function uiNavItem(v,icon){return `<button data-view="${v}" class="${view===v?'active':''}" aria-label="${names[v]}">${I(icon)}<span>${names[v]}</span>${view===v?'<span class="arrow">›</span>':''}</button>`;}
document.addEventListener('toggle',e=>{const d=e.target;if(d.isConnected&&d.dataset?.uiDisclosure)uiDisclosures.set(d.dataset.uiDisclosure,!!d.open);},true);

const mapCamera={cx:500,cy:350,z:1};
const mapLayers={base:true,roads:true,routes:true,vehicles:true,tracks:true,weather:false,labels:false};
const mapMeta=state=>state?.map||{id:'sample',name:'喀纳斯景区 · 演示路网',version:1,source:'simulation',bounds:{west:87.014,south:48.681,east:87.091,north:48.731}};
const isDemo=()=>S?.meta?.mode==='simulation'&&['sample','simulation'].includes(mapMeta(S).source||'simulation')&&S.vehicles.some(v=>v.id==='AV02')&&S.roads.some(r=>r.id==='R04');
const currentMode=()=>S?.meta?.mode==='live'?'live':'simulation';
const displayBattery=v=>v.battery_known===false?'未知':`${Number(v.battery||0).toFixed(0)}%`;
const cameraBox=()=>`${mapCamera.cx-500/mapCamera.z} ${mapCamera.cy-350/mapCamera.z} ${1000/mapCamera.z} ${700/mapCamera.z}`;
function mapPoint(lon,lat,state=S){const b=mapMeta(state).bounds;if(!b||b.east===b.west||b.north===b.south)return null;return [(lon-b.west)/(b.east-b.west)*1000,(b.north-lat)/(b.north-b.south)*700];}
function resetCamera(){selectedMapFeature=null;selectedVehicle=null;mapCamera.cx=500;mapCamera.cy=350;mapCamera.z=1;zoom=1;}
function updateCamera(){document.querySelectorAll('svg.map').forEach(svg=>svg.setAttribute('viewBox',cameraBox()));}
function adjustZoom(factor){mapCamera.z=Math.max(.65,Math.min(8,mapCamera.z*factor));updateCamera();}
function focusVehicle(id){const v=S.vehicles.find(x=>x.id===id);if(!v)return;let p=Number.isFinite(v.x)&&Number.isFinite(v.y)?[v.x,v.y]:mapPoint(v.lon,v.lat);if(!p)return toast('车辆缺少可定位坐标',true);mapCamera.cx=p[0];mapCamera.cy=p[1];mapCamera.z=Math.max(mapCamera.z,2);selectedVehicle=id;selectedMapFeature=null;mapLayers.vehicles=true;closeModal();if(view!=='maps'&&view!=='overview'&&view!=='fleet')view='overview';render();toast(`已定位 ${id}`);}
function modeLabel(){return currentMode()==='live'?'实时接入 · 本机 API':'模拟时钟 · 演示数据';}
function render(){
  if(!S)return;
  const simple=typeof FLOW!=='undefined';
  const main=simple?[['snowline','route']]:[['overview','grid'],['snowline','route'],['fleet','truck'],['orders','box']];
  const extra=[...(simple?[['overview','grid'],['fleet','truck'],['orders','box']]:[]),['maps','layers'],['data','data'],['replay','replay']];
  const expanded=advancedUI||uiAdvancedViews.has(view);
  $('#app').innerHTML=`<div class="shell"><aside class="sidebar"><div class="brand"><svg class="brandmark" viewBox="0 0 44 44" fill="none" aria-hidden="true"><path d="M3 33L16 10l8 13 5-8 12 18H3z" stroke="currentColor" stroke-width="1.8"/><path d="M11 33l9-16M24 33l5-10M15 14l5 3" stroke="currentColor" stroke-width="1.4"/></svg><div><b>山行</b><small>ALPINE OPS</small></div></div><nav class="nav" aria-label="主导航">${main.map(([v,i])=>uiNavItem(v,i)).join('')}</nav><button class="nav-more" data-action="ui-advanced" aria-expanded="${expanded}" aria-controls="advanced-nav">${I('settings')}<span>高级功能</span><span class="nav-more-state">${expanded?'收起':'展开'}</span></button><nav id="advanced-nav" class="nav advanced-nav" aria-label="高级功能" ${expanded?'':'hidden'}>${extra.map(([v,i])=>uiNavItem(v,i)).join('')}</nav><div class="sidebar-bottom"><div class="local-badge"><span class="dot"></span>本机工作区</div><small>v1.3.1</small></div></aside><main class="main"><header class="topbar"><div class="breadcrumbs">${E(mapMeta(S).name)}</div><div class="topbar-right">${S.snowline?'<span class="demo-label">模拟数据</span>':`<button class="demo-label mode-button ${currentMode()==='live'?'live':''}" data-action="mode-settings">${currentMode()==='live'?'实时接入':'模拟数据'}</button>`}<span class="clock">${time(S.meta?.clock)}</span></div></header><div class="content">${heading()}${view==='snowline'?snowlineView():view==='overview'?overview():view==='maps'?mapsView():view==='fleet'?fleetView():view==='orders'?ordersView():view==='data'?dataView():replayView()}</div></main></div>`;
  if(view==='maps'&&!mapsLoaded&&!mapsLoading)loadMaps();
}

function heading(){
  const desc={overview:'查看车辆、道路与任务。',snowline:'查看道路情况，分配配送任务。',maps:'导入底图并维护路网。',fleet:'查看车辆位置与状态。',orders:'查看配送进度。',data:'导入、备份和恢复数据。',replay:'查看历史记录。'};
  let primary='',more='';
  if(view==='snowline')primary=snowlineHeadingActions();
  else if(view==='overview'){
    primary=button('计算方案','route','plan','primary');
    more=button('导入数据','upload','import')+(isDemo()||demoRunning?button(demoRunning?'停止演示':'运行闭环演示',demoRunning?'pause':'play',demoRunning?'stop-demo':'demo'):'')+button('管理地图','layers','open-maps');
  }else if(view==='fleet'){primary=button('计算方案','route','plan','primary');more=button('导入定位','pin','telemetry-import');}
  else if(view==='orders'){primary=button('计算方案','route','plan','primary');more=button('导入订单','upload','orders-import')+button('导出数据','download','export');}
  else if(view==='maps')primary=button('导出地图','download','map-export')+button('导入底图 / 路网','upload','map-import','primary');
  else if(view==='data')primary=button('完整备份','download','backup')+button('恢复备份','refresh','restore-open')+button('导入数据','upload','import','primary');
  else primary=button('刷新记录','refresh','refresh');
  return `<div class="page-heading"><div><h1>${names[view]}</h1><p>${desc[view]}</p></div><div class="actions">${primary}${more?uiDetails('page-tools:'+view,'更多操作',`<div class="actions">${more}</div>`,false,'ui-action-menu'):''}</div></div>`;
}

function mapToolbar(){
  const layers=[['base','底图'],['roads','道路'],['routes','路线'],['vehicles','车辆'],['tracks','轨迹'],['weather','环境'],['labels','地点标注']].map(([k,t])=>`<label><input type="checkbox" data-map-layer="${k}" ${mapLayers[k]?'checked':''} aria-label="${t}">${t}</label>`).join('');
  return `<div class="map-layerbar">${button('查找','search','map-search','small')}${uiDetails('map-layers','图层',`<div class="map-layer-options">${layers}</div><p class="panel-sub">拖动平移 · 滚轮缩放</p>`,false,'ui-action-menu')}</div>`;
}

function mapFeatureLabel(feature,kind){
  const fallback=kind==='road'?'道路':({junction:'路口',depot:'配送站',delivery:'配送点',charging:'补能点'}[feature.type]||'地点');
  let name=String(feature.name||fallback).trim();
  if(/^路口\s*(?:\d+|边界)$/.test(name)||/^OSM\s+.*道路$/i.test(name))name=fallback;
  const chars=Array.from(name);return chars.length>8?chars.slice(0,8).join('')+'…':name;
}
function mapNodeHTML(n){
  const selected=selectedMapFeature?.kind==='node'&&selectedMapFeature.id===n.id;
  const radius=selected?7:n.type==='depot'?7:n.type==='junction'?3.5:5;
  return `<g class="map-node ${selected?'search-match-node':''}" data-node="${E(n.id)}" transform="translate(${n.x},${n.y})"><title>${E(n.name||'地点')} · ${E(n.id)}</title><rect class="map-node-hit" x="-12" y="-12" width="24" height="24" fill="transparent"/><circle r="${radius}" fill="${n.type==='depot'?'#2b6f58':'#fcfdf8'}" stroke="#6c8d61" stroke-width="1.5"/><text x="10" y="-10" class="node-label map-feature-label">${E(mapFeatureLabel(n,'node'))}</text></g>`;
}
function mapHTML(state){const nodes=state.nodes||[],roads=state.roads||[],veh=state.vehicles||[],meta=mapMeta(state),b=meta.background;const by=new Map(nodes.map(n=>[n.id,n]));const geom=r=>r.geometry?.length?r.geometry:[by.get(r.from),by.get(r.to)].filter(Boolean).map(n=>[n.x,n.y]);const points=r=>geom(r).map(p=>p.join(',')).join(' ');const plan=state.plans?.[0];const routeSets=plan?.routes||veh.map(v=>({nodes:v.route}));let routes='';if(mapLayers.routes)for(const rt of routeSets){if(rt.status==='hold')continue;for(let j=1;j<(rt.nodes||[]).length;j++){const a=rt.nodes[j-1],c=rt.nodes[j];const r=roads.find(r=>(r.from===a&&r.to===c)||(r.from===c&&r.to===a));if(r&&r.status==='passable')routes+=`<polyline points="${points(r)}" fill="none" stroke="#2a7866" stroke-width="4" stroke-dasharray="8 5" opacity=".9"/>`;}}
let tracks='';if(mapLayers.tracks){
  const groups=new Map();
  const chronological=[...(state.telemetry||[])].sort((a,b)=>{
    const ta=Date.parse(a.measured_at||''),tb=Date.parse(b.measured_at||'');
    return (Number.isFinite(ta)?ta:0)-(Number.isFinite(tb)?tb:0);
  });
  for(const t of chronological){
    const p=Number.isFinite(t.matched_x)&&Number.isFinite(t.matched_y)?[t.matched_x,t.matched_y]:Number.isFinite(t.x)&&Number.isFinite(t.y)?[t.x,t.y]:mapPoint(t.lon,t.lat,state);
    if(!p)continue;
    if(!groups.has(t.vehicle_id))groups.set(t.vehicle_id,[]);
    groups.get(t.vehicle_id).push({point:p,late:t.applied===false});
  }
  tracks=[...groups].map(([id,items])=>`${items.length>1?`<polyline points="${items.map(x=>x.point.join(',')).join(' ')}" fill="none" stroke="#bd8b53" stroke-width="3" opacity=".8"><title>${E(id)} · 按采集时间排列的轨迹</title></polyline>`:''}${items.filter(x=>x.late).map(x=>`<circle cx="${x.point[0]}" cy="${x.point[1]}" r="5" fill="#fff" stroke="#bd8b53" stroke-width="2" stroke-dasharray="2 2"><title>${E(id)} · 历史补传点，不改变车辆当前定位</title></circle>`).join('')}`).join('');
}
let tracePreview='';
if(view==='maps'&&state===S&&mapEditMode==='road-trace'&&roadDraft){
  const start=by.get(roadDraft.from),end=by.get(roadDraft.to);
  const middle=roadDraft.waypoints.map(p=>mapPoint(p[0],p[1],state)).filter(Boolean);
  const path=[start?[start.x,start.y]:null,...middle,end?[end.x,end.y]:null].filter(Boolean);
  tracePreview=`<polyline points="${path.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#2b6f58" stroke-width="4" stroke-dasharray="7 5"/>${middle.map((p,i)=>`<g transform="translate(${p[0]},${p[1]})"><circle r="9" fill="#2b6f58" stroke="#fff" stroke-width="2"/><text y="-15" text-anchor="middle" class="node-label">${i+1}</text></g>`).join('')}`;
}
const contour=Array.from({length:17},(_,i)=>`<path d="M${-170+i*58} -20Q${180+i*29} 130 ${70+i*48} 300T${160+i*50} 740"/>`).join('');const sample=['sample','simulation'].includes(meta.source||'simulation');const terrain=sample?`<path d="M0 0H360Q300 150 355 225T280 390Q150 440 170 700H0Z" fill="#dce6ce"/><path d="M610 0Q710 100 630 190T720 350Q870 400 790 600L900 700H1000V0Z" fill="#dae5ce"/><g fill="none" stroke="#b8c9a2" stroke-width="1" opacity=".4">${contour}</g><path d="M545 -60C580 85 426 96 461 215S590 319 490 410 587 575 551 760" stroke="#c6ded3" stroke-width="23" fill="none"/><path d="M110 285C100 210 227 193 266 243s-6 133-85 127-67-43-71-85Z" fill="#c9dfd3"/><text x="190" y="290" text-anchor="middle" fill="#8eaca0" font-size="14" letter-spacing="4">喀纳斯湖</text>`:'';
const editTip=mapEditMode==='node'?`<div class="map-edit-tip">点击底图选择新节点位置 <button data-action="map-cancel-node">取消</button></div>`:mapEditMode==='road-trace'?`<div class="map-edit-tip">点选弯道中间点（${roadDraft?.waypoints.length||0} 个） <button data-action="road-trace-remove">撤销点</button><button data-action="road-trace-finish">完成</button><button data-action="road-trace-cancel">返回表单</button></div>`:'';
return `<div class="map-wrap ${mapEditMode?'adding-node':''} ${mapLayers.labels?'map-labels-on':'map-labels-off'}"><svg class="map" viewBox="${cameraBox()}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${E(meta.name)}，可拖动和缩放"><defs><pattern id="grid" width="65" height="65" patternUnits="userSpaceOnUse"><path d="M65 0H0V65" fill="none" stroke="#cbd7ba" stroke-width=".6" opacity=".35"/></pattern><filter id="shadow"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#254331" flood-opacity=".2"/></filter><marker id="road-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#83996f"/></marker></defs><rect width="1000" height="700" fill="#eaf0e1"/>${mapLayers.base?(b?.url?`<image href="${E(b.url)}" x="0" y="0" width="1000" height="700" preserveAspectRatio="none"/>`:terrain):''}<rect width="1000" height="700" fill="url(#grid)" opacity="${b?.url?'.16':'.8'}"/>${mapLayers.roads&&selectedMapFeature?.kind==='road'?roads.filter(r=>r.id===selectedMapFeature.id).map(r=>`<polyline class="search-road-halo" points="${points(r)}" fill="none" stroke="#c58a36" stroke-width="18" stroke-opacity=".55" stroke-linejoin="round"/>`).join(''):''}${mapLayers.roads?roads.map(r=>`<polyline points="${points(r)}" fill="none" stroke="#fff" stroke-width="10" stroke-linejoin="round" opacity=".9"/><polyline points="${points(r)}" fill="none" stroke="${r.status==='blocked'?'#c47754':r.status==='unknown'?'#c7a96c':'#94ae7f'}" stroke-width="4.5" stroke-linejoin="round" ${r.status==='blocked'?'stroke-dasharray="7 5"':''} ${r.directed?'marker-mid="url(#road-arrow)" marker-end="url(#road-arrow)"':''}/>`).join(''):''}${routes}${tracks}${tracePreview}${mapLayers.roads?roads.map(r=>{const g=geom(r);if(!g.length)return '';const p=g[Math.floor(g.length/2)],q=g.length===2?[(g[0][0]+g[1][0])/2,(g[0][1]+g[1][1])/2]:p;return `<polyline class="road-click ${selectedMapFeature?.kind==='road'&&selectedMapFeature.id===r.id?'search-match-road':''}" points="${points(r)}" data-road="${E(r.id)}"><title>${E(r.name||'道路')} · ${E(r.id)}${r.status==='blocked'?' · 禁行':r.status==='unknown'?' · 待核验':''}</title></polyline><text x="${q[0]+8}" y="${q[1]-9}" class="road-label map-feature-label">${E(mapFeatureLabel(r,'road'))}${r.status==='blocked'?' · 禁行':''}</text>`;}).join(''):''}${nodes.map(mapNodeHTML).join('')}${mapLayers.weather?roads.map(r=>{const p=geom(r)[0];if(!p)return '';const fs=Object.values(r.weather||{});return `<g transform="translate(${p[0]},${p[1]-40})"><rect x="-37" y="-15" width="74" height="24" rx="5" fill="#fffaf0" stroke="#d3ddc3"/><text text-anchor="middle" y="1" fill="#859768" font-size="10">${!fs.length?'尚无观测':fs.some(f=>!f.fresh)?'气象过期':`${r.weather?.temperature?.value??'—'} °C`}</text></g>`;}).join(''):''}${mapLayers.vehicles?veh.map(v=>{let x=v.x,y=v.y;if(!Number.isFinite(x)||!Number.isFinite(y)){const a=by.get(v.node_id),p=mapPoint(v.lon,v.lat,state);x=a?.x??p?.[0];y=a?.y??p?.[1];}if(!Number.isFinite(x)||!Number.isFinite(y))return '';const color=v.online===false?'#8b9482':v.status==='hold'?'#bf8b47':'#2b6f58';return `<g class="vehicle-marker ${selectedVehicle===v.id?'selected':''}" data-vehicle="${E(v.id)}" transform="translate(${x},${y})" filter="url(#shadow)"><circle r="${selectedVehicle===v.id?33:25}" fill="${color}" opacity=".15"/><rect x="-17" y="-17" width="34" height="34" rx="10" fill="${color}" stroke="#fff" stroke-width="3"/><path d="M-9-5H3v10H-9z M3-2h4l3 4v3H3 M-6 6v2 M6 6v2" stroke="white" fill="none" stroke-width="1.7"/><rect x="-29" y="-40" width="58" height="18" rx="4" fill="#fffffff2"/><text y="-27" text-anchor="middle" font-size="11" fill="#4b6b48" font-weight="600">${E(v.id)}</text></g>`;}).join(''):''}</svg><div class="map-label"><span class="dot"></span>${E(meta.name)} <span class="map-version">v${meta.version||1}</span></div><div class="map-tools"><button data-action="zoom-in" aria-label="放大地图">${I('plus')}</button><button data-action="zoom-out" aria-label="缩小地图">${I('minus')}</button><button data-action="zoom-reset" aria-label="适合窗口">${I('expand')}</button></div>${meta.source==='snowline_schematic'?'':'<div class="map-compass">N<span></span></div>'}<div class="map-scale">${meta.source==='snowline_schematic'?'拓扑示意 · 无经纬度':b?.url?'本地底图 · WGS84 范围定位':sample?'示意路网 · 非实测地形':'WGS84 路网'}</div><div class="map-legend"><span><i></i>可通行</span><span><i class="route"></i>规划路线</span><span><i class="closed"></i>禁行</span><span><i style="background:#c7a96c"></i>待核验</span></div>${editTip}</div>`;}
async function loadMaps(){mapsLoading=true;try{const r=await api('/api/maps');mapsCatalog=r.maps||[];mapsLoaded=true;if(view==='maps')render();}catch(e){mapsLoaded=true;toast(e.message,true);}finally{mapsLoading=false;}}
function mapsView(){if(S.snowline)return snowlineMapView();const m=mapMeta(S),b=m.bounds||{};return `<div class="map-guide"><div><span>01</span><b>导入本地底图</b><small>图片可用控制点 · GeoTIFF 读取地理信息</small></div><i>→</i><div><span>02</span><b>标注节点与道路</b><small>节点可拖动，折线道路可点选</small></div><i>→</i><div><span>03</span><b>接入定位与任务</b><small>显示轨迹，再进行路线规划</small></div></div><div class="map-workspace"><section class="panel map-editor-panel"><div class="panel-head"><div class="panel-title">${I('layers')}${E(m.name)} <small>v${m.version||1}</small></div><div class="actions">${button(mapEditMode==='road-trace'?'返回道路表单':mapEditMode==='node'?'取消标注':'添加节点','pin',mapEditMode==='road-trace'?'road-trace-cancel':mapEditMode==='node'?'map-cancel-node':'map-add-node','small')}${mapEditMode==='road-trace'?'<button class="btn small" disabled>连接道路</button>':button('连接道路','route','map-add-road','small')}<button class="btn small" data-action="map-undo" ${canUndoMap()?'':'disabled'} title="撤销本工作区最近一次地图编辑">${I('replay')}撤销</button></div></div>${mapToolbar()}${mapHTML(S)}<div class="map-info"><span>${S.nodes.length} 个节点 · ${S.roads.length} 条道路</span><span>${E(m.crs||'EPSG:4326')}</span><span class="right">点击节点编辑或拖动位置，点击道路查看与修改条件</span></div>${!S.nodes.length?'<div class="note">底图已就绪。点击“添加节点”，在地图上标注配送站、配送点和路口，再用“连接道路”建立路网。图片本身不会自动生成可通行道路。</div>':''}</section><aside class="panel workspace-list"><div class="panel-head"><div class="panel-title">地图工作区</div><button class="text-button" data-action="maps-reload" aria-label="刷新工作区">${I('refresh')}</button></div><div class="workspace-items">${mapsCatalog.length?mapsCatalog.map(m=>`<button class="workspace-item ${m.active||m.id===mapMeta(S).id?'active':''}" data-action="map-switch:${E(m.id)}"><span class="workspace-thumb">${I('layers')}</span><span><b>${E(m.name)}</b><small>${m.node_count??0} 节点 · ${m.road_count??0} 道路 · v${m.version||1}</small></span>${m.active||m.id===mapMeta(S).id?'<span class="dot"></span>':I('chevron')}</button>`).join(''):'<div class="empty">正在读取本地工作区…</div>'}</div><div class="note">导入地图会新建工作区。车辆、订单、图像与事件随工作区保存；切换后可继续原来的工作。</div><div class="map-metadata"><small>当前范围（WGS84）</small><dl><dt>经度西 / 东</dt><dd>${b.west?.toFixed?.(6)??'—'} / ${b.east?.toFixed?.(6)??'—'}</dd><dt>纬度南 / 北</dt><dd>${b.south?.toFixed?.(6)??'—'} / ${b.north?.toFixed?.(6)??'—'}</dd></dl><span class="tag gray">${E(m.background?'本地影像底图':m.source==='simulation'?'内置模拟地图':'矢量路网')}</span></div></aside></div><section class="panel" style="margin-top:20px"><div class="panel-head"><div class="panel-title">节点与路段 <small>编辑后旧的未执行方案会失效</small></div></div><div class="map-graph-tables"><div class="table-wrap"><table><thead><tr><th>节点</th><th>类型</th><th>经纬度</th><th></th></tr></thead><tbody>${S.nodes.map(n=>`<tr><td><strong>${E(n.id)}</strong> · ${E(n.name)}</td><td>${E({junction:'路口',depot:'配送站',delivery:'配送点',charging:'补能点'}[n.type]||n.type)}</td><td>${Number(n.lon).toFixed(5)}, ${Number(n.lat).toFixed(5)}</td><td><button class="text-button" data-action="node-edit:${E(n.id)}">编辑</button> <button class="text-button danger-text" data-action="node-delete:${E(n.id)}">删除</button></td></tr>`).join('')}</tbody></table></div><div class="table-wrap"><table><thead><tr><th>路段</th><th>连接</th><th>长度 / 方向</th><th>状态</th><th></th></tr></thead><tbody>${S.roads.map(r=>`<tr><td><strong>${E(r.id)}</strong></td><td>${E(r.from)} ${r.directed?'→':'↔'} ${E(r.to)}</td><td>${r.length_km} km · ${r.directed?'单向':'双向'}</td><td>${statusTag(r.status)}</td><td><button class="text-button" data-action="road-edit:${E(r.id)}">编辑</button> <button class="text-button danger-text" data-action="road-delete:${E(r.id)}">删除</button></td></tr>`).join('')}</tbody></table></div></div></section>`;}
function mapImportModal(){
  mapReadSeq++;mapPreviewSeq++;
  mapDraft=null;mapPreview=null;mapPreviewKey='';controlPoints=[];controlPointIndex=null;
  modal('导入自己的地图',`<p class="help-text">选择图片 / GeoTIFF 作为底图，也可导入 GeoJSON 或一组“节点＋道路”CSV。文件仅保存在本机。</p><div class="field"><label for="map-name">地图名称</label><input id="map-name" maxlength="120" placeholder="例如：景区北线配送区"></div><div class="upload-zone" style="margin:0"><div id="map-file-name">PNG / JPG / WebP / TIF / GeoTIFF / GeoJSON / CSV</div><p>GeoTIFF 可读取自带地理信息；普通图片可用四至边界或地物点校准。<br>CSV 请一次选择 nodes.csv 和 roads.csv 两个文件。</p>${button('选择地图文件','upload','map-choose','primary')}</div><div id="map-calibration" class="map-calibration" hidden><p class="help-text">普通图片定位方式（二选一）</p><div class="map-placement-options"><label><input type="radio" name="map-placement" value="bounds" checked> 四至边界</label><label><input type="radio" name="map-placement" value="points"> 地物点校准</label></div><div id="control-point-editor" hidden><p class="help-text">在图片上点击至少 3 个分散的已知地物，逐点填写 WGS84 经纬度。建议增加第 4 点检查误差。可处理旋转与线性倾斜；透视照片须先校正。</p><p id="control-point-hint" class="control-point-hint" role="status" aria-live="polite"></p><div class="control-point-canvas"><img id="control-point-image" alt="点击添加地物控制点"><div id="control-point-markers"></div></div><div id="control-point-list"></div></div></div><details id="bounds-details" open><summary>地理范围 · WGS84 经纬度</summary><div class="field-row" style="margin-top:15px"><div class="field"><label for="map-west">西边界经度（west）</label><input id="map-west" type="number" step="any" placeholder="例如 87.01"></div><div class="field"><label for="map-east">东边界经度（east）</label><input id="map-east" type="number" step="any" placeholder="例如 87.10"></div></div><div class="field-row"><div class="field"><label for="map-south">南边界纬度（south）</label><input id="map-south" type="number" step="any" placeholder="例如 48.68"></div><div class="field"><label for="map-north">北边界纬度（north）</label><input id="map-north" type="number" step="any" placeholder="例如 48.74"></div></div><p class="panel-sub">范围必须与图片覆盖区域一致。普通图片按北朝上、边界矩形进行定位。</p></details><div id="map-preview"></div><label class="confirm-check"><input id="map-preserve" type="checkbox"> 新建地图工作区，保留当前工作区及其已有数据</label>`,button('取消','close','close')+'<button class="btn" id="map-preview-button" data-action="map-preview" disabled>预览与校验</button><button class="btn" id="map-attach-button" data-action="map-attach" disabled>加入当前底图</button><button class="btn primary" id="map-import-button" data-action="map-commit" disabled>导入为新工作区</button>');
}
function readFileData(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('无法读取本地文件'));r.readAsDataURL(file);});}
function imageDimensions(src){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve({width:img.naturalWidth,height:img.naturalHeight});img.onerror=()=>reject(new Error('浏览器无法显示此图片，无法点选控制点'));img.src=src;});}
function invalidateMapPreview(){mapPreviewSeq++;if($('#map-preview-button')){$('#map-preview-button').disabled=!mapDraft;$('#map-preview-button').textContent='预览与校验';}mapPreview=null;mapPreviewKey='';if($('#map-preview'))$('#map-preview').innerHTML='';if($('#map-import-button'))$('#map-import-button').disabled=true;if($('#map-attach-button'))$('#map-attach-button').disabled=true;}
function renderControlPoints(){
  if(!$('#control-point-list')||!mapDraft?.naturalWidth)return;
  const w=mapDraft.naturalWidth,h=mapDraft.naturalHeight;
  $('#control-point-markers').innerHTML=controlPoints.map((p,i)=>`<span class="control-point-marker ${controlPointIndex===i?'active':''}" style="left:${p.x/w*100}%;top:${p.y/h*100}%">${i+1}</span>`).join('');
  $('#control-point-list').innerHTML=controlPoints.map((p,i)=>`<div class="control-point-row ${controlPointIndex===i?'active':''}"><b>点 ${i+1}</b><span>像素 ${p.x}, ${p.y}</span><label>经度<input aria-label="控制点 ${i+1} 经度" type="number" step="any" data-control-index="${i}" data-control-field="lon" value="${E(p.lon??'')}" placeholder="例如 87.0123"></label><label>纬度<input aria-label="控制点 ${i+1} 纬度" type="number" step="any" data-control-index="${i}" data-control-field="lat" value="${E(p.lat??'')}" placeholder="例如 48.7123"></label><div class="control-point-actions"><button type="button" class="text-button" data-action="map-control-reposition:${i}">${controlPointIndex===i?'取消重选':'重新点选'}</button><button type="button" class="text-button danger-text" data-action="map-control-remove:${i}">移除</button></div></div>`).join('')||'<p class="help-text">点击图片中的已知地物，添加第一个控制点。</p>';
  const hint=$('#control-point-hint');if(hint)hint.textContent=controlPointIndex==null?`已选 ${controlPoints.length} / 20 点。点击图片添加；点错可用“重新点选”移动并保留经纬度。`:`正在重选点 ${controlPointIndex+1}：点击图片中的正确位置，经纬度将保留。`;
}
function placeControlPoint(x,y){
  if(!mapDraft?.naturalWidth||!Number.isFinite(x)||!Number.isFinite(y))return false;
  const point={x:Math.max(0,Math.min(mapDraft.naturalWidth,Math.round(x))),y:Math.max(0,Math.min(mapDraft.naturalHeight,Math.round(y)))};
  if(controlPointIndex!=null&&controlPoints[controlPointIndex]){
    Object.assign(controlPoints[controlPointIndex],point);controlPointIndex=null;
  }else{
    if(controlPoints.length>=20){toast('最多支持 20 个控制点；可重新点选已有点',true);return false;}
    controlPoints.push({...point,lon:'',lat:''});
  }
  renderControlPoints();invalidateMapPreview();return true;
}
async function chooseMapFiles(files){
  if(!files?.length)return;
  const requestSeq=++mapReadSeq,session=modalSession;
  const current=()=>requestSeq===mapReadSeq&&session===modalSession;
  const replacing=!!mapDraft;
  mapDraft=null;invalidateMapPreview();controlPoints=[];controlPointIndex=null;
  $('#map-preview-button').disabled=true;
  $('#map-file-name').textContent='正在读取所选文件…';
  if(replacing)for(const k of ['west','south','east','north'])$('#map-'+k).value='';
  try{
    if([...files].some(f=>f.size>50*1024*1024))throw new Error('每个地图文件不能超过 50 MB');
    let draft;
    if(files.length===2&&[...files].every(f=>/\.csv$/i.test(f.name))){
      const sets=await Promise.all([...files].map(async f=>({name:f.name,rows:parseCSV((await f.text()).replace(/^\uFEFF/,''))})));
      const ns=sets.find(s=>s.rows[0]&&'lon' in s.rows[0]&&'lat' in s.rows[0]),rs=sets.find(s=>s.rows[0]&&'from' in s.rows[0]&&'to' in s.rows[0]);
      if(!ns||!rs)throw new Error('需要一份含 id/lon/lat 的节点 CSV 和一份含 id/from/to 的道路 CSV');
      draft={kind:'network',data:{nodes:ns.rows,roads:rs.rows}};
    }else{
      if(files.length!==1)throw new Error('图片或 GeoJSON 一次只能选择一个文件');
      const f=files[0];
      if(/\.(json|geojson)$/i.test(f.name)){
        const data=JSON.parse((await f.text()).replace(/^\uFEFF/,''));draft={kind:data.type==='FeatureCollection'?'geojson':'network',data};
      }else if(/\.(png|jpe?g|webp|tiff?)$/i.test(f.name)){
        const base64=await readFileData(f),pointSelectable=/\.(png|jpe?g|webp)$/i.test(f.name);
        draft={kind:'raster',base64,pointSelectable};
        if(pointSelectable){const size=await imageDimensions(base64);draft.naturalWidth=size.width;draft.naturalHeight=size.height;}
      }else throw new Error('不支持此文件类型');
    }
    if(!current())return;
    mapDraft=draft;
    if(!$('#map-name').value&&files.length===1)$('#map-name').value=files[0].name.replace(/\.[^.]+$/,'');
    $('#map-file-name').textContent=[...files].map(f=>f.name).join(' + ');
    $('#bounds-details').hidden=draft.kind!=='raster';
    $('#map-calibration').hidden=!draft.pointSelectable;
    const boundsRadio=$('input[name="map-placement"][value="bounds"]');if(boundsRadio)boundsRadio.checked=true;
    $('#control-point-editor').hidden=true;
    if(draft.pointSelectable){$('#control-point-image').src=draft.base64;renderControlPoints();}
    $('#map-preview-button').disabled=false;
  }catch(e){if(!current())return;mapDraft=null;invalidateMapPreview();$('#map-file-name').textContent='文件读取失败，请重新选择';toast(e.message,true);}
}
function mapRequest(){
  if(!mapDraft)throw new Error('请先选择地图文件');
  const name=$('#map-name').value.trim();if(!name)throw new Error('请填写地图名称');
  if(mapDraft.kind!=='raster')return {format:mapDraft.kind,name,data:mapDraft.data};
  const request={name,base64:mapDraft.base64};
  const pointMode=mapDraft.pointSelectable&&$('input[name="map-placement"]:checked')?.value==='points';
  if(pointMode){
    if(controlPoints.length<3)throw new Error('请至少选择 3 个不共线的地物控制点');
    request.control_points=controlPoints.map((p,i)=>{
      if(String(p.lon??'').trim()===''||String(p.lat??'').trim()==='')throw new Error(`请填写控制点 ${i+1} 的经纬度`);
      const lon=Number(p.lon),lat=Number(p.lat);
      if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>90)throw new Error(`控制点 ${i+1} 的经纬度无效`);
      return {x:p.x,y:p.y,lon,lat};
    });
    return request;
  }
  const vals=['west','south','east','north'].map(k=>$('#map-'+k).value.trim());
  if(vals.some(Boolean)){
    if(!vals.every(Boolean))throw new Error('请填写完整的西、南、东、北边界');
    const bounds=Object.fromEntries(['west','south','east','north'].map((k,i)=>[k,Number(vals[i])]));
    if(Object.values(bounds).some(x=>!Number.isFinite(x)))throw new Error('地图边界必须为数字');
    request.bounds=bounds;
  }
  return request;
}
async function previewMap(){
  const requestSeq=++mapPreviewSeq,session=modalSession;
  const current=()=>requestSeq===mapPreviewSeq&&session===modalSession;
  try{
    const request=mapRequest();
    $('#map-preview-button').disabled=true;$('#map-preview-button').textContent='正在读取…';
    const r=await api(mapDraft.kind==='raster'?'/api/maps/raster/preview':'/api/maps/preview',request);
    if(!current())return;
    mapPreview=r.preview||r;mapPreviewKey=JSON.stringify(request);
    const p=mapPreview,c=p.calibration;
    const calibrationNote=c?`<div class="notice ${p.requires_calibration_review?'':'preview-success'}" style="margin-top:8px">控制点校准：${c.point_count} 点。${c.point_count<4?'三点仿射会精确拟合，建议增加第 4 点检查标注一致性。':`控制点拟合残差：均方根 ${Number(c.rms_error_m).toFixed(1)} 米、最大 ${Number(c.max_error_m).toFixed(1)} 米；这是控制点内部一致性，并非实际定位精度。`}</div>`:'';
    $('#map-preview').innerHTML=`${p.thumbnail?`<img class="map-preview-image" src="${E(p.thumbnail)}" alt="待导入地图预览">`:''}<div class="preview-facts"><span>${E(p.name||request.name)}</span><span>${p.width?`${p.original_width||p.width} × ${p.original_height||p.height} 像素`:`${p.node_count??p.nodes?.length??0} 节点 / ${p.road_count??p.roads?.length??0} 道路`}</span><span>${E(p.source_crs||p.crs||'EPSG:4326')}</span></div>${p.bounds?`<div class="preview-bounds">范围：${Number(p.bounds.west).toFixed(6)}, ${Number(p.bounds.south).toFixed(6)} → ${Number(p.bounds.east).toFixed(6)}, ${Number(p.bounds.north).toFixed(6)}</div>`:''}${calibrationNote}${(p.warnings||[]).map(w=>`<div class="notice" style="margin-top:8px">${E(w)}</div>`).join('')}${p.requires_bounds?'<div class="notice" style="margin-top:8px">图片已读取。请填写经纬度范围，再次预览校验后导入。</div>':p.requires_calibration_review?'<div class="notice" style="margin-top:8px">控制点拟合残差偏大，请调整控制点后重新预览。导入已暂停。</div>':'<div class="notice preview-success">校验通过，导入后可添加节点和道路；原工作区保留。</div>'}`;
    $('#map-import-button').disabled=!!p.requires_bounds||!!p.requires_calibration_review||!$('#map-preserve').checked;
    $('#map-attach-button').disabled=mapDraft.kind==='raster'||!!p.requires_bounds||!!p.requires_calibration_review||!mapMeta(S).background;
  }catch(e){if(!current())return;mapPreview=null;$('#map-import-button').disabled=true;$('#map-attach-button').disabled=true;$('#map-preview').innerHTML=`<div class="notice" style="margin-top:15px">${E(e.message)}</div>`;toast(e.message,true);}
  finally{if(current()){$('#map-preview-button').disabled=!mapDraft;$('#map-preview-button').textContent='预览与校验';}}
}
async function attachMap(){try{if(!mapDraft||mapDraft.kind==='raster'||!mapMeta(S).background)throw new Error('请先选择路网文件及当前底图');const request=mapRequest();if(!mapPreview||JSON.stringify(request)!==mapPreviewKey)throw new Error('路网设置已变化，请重新预览校验');const graph=graphPayload();for(const n of mapPreview.nodes||[]){if(graph.nodes.some(old=>old.id===n.id))throw new Error('节点编号已存在：'+n.id);graph.nodes.push({id:n.id,name:n.name,lon:n.lon,lat:n.lat,type:n.type});}for(const r of mapPreview.roads||[]){if(graph.roads.some(old=>old.id===r.id))throw new Error('道路编号已存在：'+r.id);graph.roads.push({id:r.id,name:r.name,from:r.from,to:r.to,length_km:r.length_km,directed:r.directed,status:r.status,reason:r.reason,coordinates:r.coordinates});}$('#map-attach-button').disabled=true;await persistGraph(graph,'路网已加入当前底图');}catch(e){toast(e.message,true);if($('#map-attach-button'))$('#map-attach-button').disabled=false;}}
async function commitMap(){try{const request=mapRequest();if(!mapPreview||mapPreview.requires_bounds||mapPreview.requires_calibration_review||JSON.stringify(request)!==mapPreviewKey)throw new Error('地图设置已变化或校准需复核，请重新预览校验');if(!$('#map-preserve').checked)throw new Error('请确认保留原工作区并新建地图');$('#map-import-button').disabled=true;const r=await api(mapDraft.kind==='raster'?'/api/maps/raster/import':'/api/maps/import',{...request,confirmed:true});if(!r.state)S=await api('/api/state');resetCamera();mapEditMode=null;roadDraft=null;mapUndo=[];preview=null;mapsLoaded=false;closeModal();view='maps';render();toast('地图已导入，原工作区可随时切回');}catch(e){toast(e.message,true);if($('#map-import-button'))$('#map-import-button').disabled=false;}}
function graphPayload(){return {nodes:S.nodes.map(n=>({id:n.id,name:n.name,lon:n.lon,lat:n.lat,type:n.type||'junction'})),roads:S.roads.map(r=>({id:r.id,name:r.name,from:r.from,to:r.to,length_km:r.length_km,directed:!!r.directed,status:r.operational_status||r.status,reason:r.operational_reason||r.reason,coordinates:r.coordinates})),expected_version:mapMeta(S).version||1};}
function canUndoMap(){const last=mapUndo[mapUndo.length-1];return !!last&&last.mapId===mapMeta(S).id&&last.afterVersion===mapMeta(S).version;}
async function persistGraph(payload,message){
  const before=graphPayload(),mapId=mapMeta(S).id;
  const response=await api('/api/maps/edit',payload);
  mapUndo.push({mapId,afterVersion:mapMeta(S).version,graph:before});
  if(mapUndo.length>20)mapUndo.shift();
  closeModal();mapEditMode=null;roadDraft=null;mapsLoaded=false;render();
  mapSaveFeedback(response,message);
  return response;
}
async function undoMap(){
  if(!canUndoMap())return toast('当前没有可撤销的地图编辑',true);
  const entry=mapUndo[mapUndo.length-1];
  try{
    const payload={...entry.graph,expected_version:mapMeta(S).version};
    const response=await api('/api/maps/edit',payload);
    mapUndo.pop();
    if(mapUndo.length)mapUndo[mapUndo.length-1].afterVersion=mapMeta(S).version;
    mapsLoaded=false;render();mapSaveFeedback(response,'已撤销最近一次地图编辑');
  }catch(e){toast(e.message,true);}
}
function nextId(prefix,list){let i=1;while(list.some(x=>x.id===prefix+String(i).padStart(3,'0')))i++;return prefix+String(i).padStart(3,'0');}
function nodeEditor(node,position){
  if(S.snowline)return toast('当前为无经纬度的拓扑示意，请使用雪线调度面板',true);
  const old=!!node,n=node||{id:nextId('N',S.nodes),name:'',type:'junction',lon:position?.lon,lat:position?.lat};
  const lon=position?.lon??n.lon,lat=position?.lat??n.lat;
  const linked=old?S.roads.filter(r=>r.from===n.id||r.to===n.id).length:0;
  modal(old?'编辑节点':'添加地图节点',`<p class="help-text">${old?`可修改名称、用途与位置，也可直接在地图上拖动节点。移动后 ${linked} 条相连道路的端点与长度会更新，原通行结论需重新核验。`:'节点用于连接道路。请根据底图选择真实的路口、配送点或补能位置。'}</p><div class="field-row"><div class="field"><label for="node-id">节点编号</label><input id="node-id" maxlength="60" value="${E(n.id)}" ${old?'readonly':''}></div><div class="field"><label for="node-type">节点类型</label><select id="node-type">${[['junction','路口'],['depot','配送站'],['delivery','配送点'],['charging','补能点']].map(([v,t])=>`<option value="${v}" ${n.type===v?'selected':''}>${t}</option>`).join('')}</select></div></div><div class="field"><label for="node-name">节点名称</label><input id="node-name" maxlength="120" value="${E(n.name)}" placeholder="例如：北门配送站"></div><div class="field-row"><div class="field"><label for="node-lon">经度（WGS84）</label><input id="node-lon" type="number" step="any" value="${Number.isFinite(lon)?Number(lon).toFixed(7):''}"></div><div class="field"><label for="node-lat">纬度（WGS84）</label><input id="node-lat" type="number" step="any" value="${Number.isFinite(lat)?Number(lat).toFixed(7):''}"></div></div>`,button('取消','close','close')+(old?button('删除节点','close',`node-delete:${n.id}`,'danger'):'')+button('保存节点','check',old?`node-save:${n.id}`:'node-save-new','primary'));
}
async function saveNode(oldId){
  try{
    const payload=graphPayload(),id=$('#node-id').value.trim(),name=$('#node-name').value.trim();
    if(!id||!name)throw new Error('请填写节点编号和名称');
    const lonText=$('#node-lon').value.trim(),latText=$('#node-lat').value.trim();
    if(!lonText||!latText)throw new Error('请填写节点经纬度');
    const node={id,name,type:$('#node-type').value,lon:Number(lonText),lat:Number(latText)};
    if(!Number.isFinite(node.lon)||!Number.isFinite(node.lat))throw new Error('请填写有效经纬度');
    if(oldId){
      const i=payload.nodes.findIndex(n=>n.id===oldId),prior=payload.nodes[i];
      if(i<0)throw new Error('节点已不存在，请刷新地图');
      payload.nodes[i]=node;
      if(Math.abs(prior.lon-node.lon)>1e-9||Math.abs(prior.lat-node.lat)>1e-9){
        for(const road of payload.roads){
          if(road.from!==oldId&&road.to!==oldId)continue;
          const from=payload.nodes.find(n=>n.id===road.from),to=payload.nodes.find(n=>n.id===road.to);
          const coordinates=(road.coordinates?.length?road.coordinates.map(p=>[...p]):[[from.lon,from.lat],[to.lon,to.lat]]);
          coordinates[0]=[from.lon,from.lat];coordinates[coordinates.length-1]=[to.lon,to.lat];
          road.coordinates=coordinates;delete road.length_km;
        }
      }
    }else{
      if(payload.nodes.some(n=>n.id===id))throw new Error('节点编号已存在');
      payload.nodes.push(node);
    }
    await persistGraph(payload,'节点已保存，地图版本已更新');
  }catch(e){toast(e.message,true);}
}
function nodeDeletePrompt(id){
  const node=S.nodes.find(n=>n.id===id);if(!node)return toast('节点已不存在',true);
  const linked=S.roads.filter(r=>r.from===id||r.to===id);
  modal('删除节点 · '+E(id),`<p class="help-text">删除 ${E(node.name)} 时会同时删除 ${linked.length} 条相连道路。涉及车辆当前位置、任务、图像或事件的数据会由服务端阻止删除。</p><div class="notice">此操作会生成新的地图版本；需要时可使用地图工具栏的“撤销”。</div>`,button('取消','close','close')+button('确认删除','close',`node-delete-confirm:${id}`,'danger'));
}
async function deleteNode(id){
  try{
    const payload=graphPayload();payload.nodes=payload.nodes.filter(n=>n.id!==id);payload.roads=payload.roads.filter(r=>r.from!==id&&r.to!==id);
    await persistGraph(payload,'节点及相连道路已删除');
  }catch(e){toast(e.message,true);}
}
function parseRoadWaypoints(raw){
  if(!raw.trim())return [];
  return raw.trim().split(/\r?\n/).map((line,i)=>{
    const fields=line.trim().split(/[,，\s]+/).filter(Boolean);
    if(fields.length!==2)throw new Error(`弯道点第 ${i+1} 行应为“经度, 纬度”`);
    const p=fields.map(Number);
    if(!p.every(Number.isFinite))throw new Error(`弯道点第 ${i+1} 行坐标无效`);
    return p;
  });
}
function roadEditor(id,draft=null){
  if(S.snowline)return toast('当前为雪线拓扑，路况请使用 L3 反馈更新',true);
  if(S.nodes.length<2)return toast('请先在地图上添加至少两个节点',true);
  if(!draft)roadDraft=null;
  const old=id?S.roads.find(r=>r.id===id):null;
  const r=draft||old||{id:nextId('R',S.roads),name:'',from:S.nodes[0].id,to:S.nodes[1].id,status:'unknown',directed:false};
  const waypoints=draft?.waypoints??old?.coordinates?.slice(1,-1)??[];
  const lengthValue=draft?.lengthText??r.length_km??'';
  modal(old?'编辑道路':'连接道路',`<p class="help-text">起终点使用已有节点；中间弯道点可在底图上依次点选，或每行输入一组经纬度。修改形状后若未重填里程，将按新折线重新估算，并重新核验道路通行状态。</p><div class="field-row"><div class="field"><label for="road-id">路段编号</label><input id="road-id" value="${E(r.id)}" maxlength="60" ${old?'readonly':''}></div><div class="field"><label for="road-name">路段名称</label><input id="road-name" value="${E(r.name)}" maxlength="120" placeholder="例如：北门连接道"></div></div><div class="field-row"><div class="field"><label for="road-from">起点</label><select id="road-from">${S.nodes.map(n=>`<option value="${E(n.id)}" ${n.id===r.from?'selected':''}>${E(n.id)} · ${E(n.name)}</option>`).join('')}</select></div><div class="field"><label for="road-to">终点</label><select id="road-to">${S.nodes.map(n=>`<option value="${E(n.id)}" ${n.id===r.to?'selected':''}>${E(n.id)} · ${E(n.name)}</option>`).join('')}</select></div></div><div class="field-row"><div class="field"><label for="road-direction">行驶方向</label><select id="road-direction"><option value="false" ${!r.directed?'selected':''}>双向通行</option><option value="true" ${r.directed?'selected':''}>单向：起点 → 终点</option></select></div><div class="field"><label for="road-status">通行状态</label><select id="road-status">${[['unknown','待核验'],['passable','人工确认可通行'],['blocked','禁行']].map(([v,t])=>`<option value="${v}" ${v===(r.operational_status||r.status)?'selected':''}>${t}</option>`).join('')}</select></div></div><div class="field"><label for="road-waypoints">弯道中间点（每行“经度, 纬度”）</label><textarea id="road-waypoints" rows="4" placeholder="例如 87.0241, 48.6932">${E(waypoints.map(p=>p.join(', ')).join('\n'))}</textarea></div><div class="field"><label for="road-length">道路长度（km，可选）</label><input id="road-length" type="number" min="0.001" step="any" value="${E(lengthValue)}" placeholder="留空则根据地理坐标估算"><small>调整形状而未修改此值时会自动重算；若有实测里程，请重新填写。</small></div>`,button('取消','close','close')+button('在地图上点选弯道','pin',`road-trace-start:${id||'new'}`)+(old?button('删除道路','close',`road-delete:${id}`,'danger'):'')+button('保存道路','check',old?`road-save:${r.id}`:'road-save-new','primary'));
}
function roadFormDraft(id){
  return {oldId:id,id:$('#road-id').value.trim(),name:$('#road-name').value.trim(),from:$('#road-from').value,to:$('#road-to').value,directed:$('#road-direction').value==='true',status:$('#road-status').value,lengthText:$('#road-length').value.trim(),waypoints:parseRoadWaypoints($('#road-waypoints').value)};
}
function startRoadTrace(id){
  try{
    roadDraft=roadFormDraft(id==='new'?null:id);
    if(roadDraft.from===roadDraft.to)throw new Error('道路起点与终点不能相同');
    mapEditMode='road-trace';closeModal();render();toast('沿道路依次点击中间弯道点，完成后确认道路信息');
  }catch(e){toast(e.message,true);}
}
async function saveRoad(oldId){
  try{
    const draft=roadFormDraft(oldId),payload=graphPayload(),{id,from,to}=draft;
    if(!id)throw new Error('请填写道路编号');
    if(from===to)throw new Error('道路起点与终点不能相同');
    const start=payload.nodes.find(n=>n.id===from),end=payload.nodes.find(n=>n.id===to);
    if(!start||!end)throw new Error('道路起终点不存在');
    const coordinates=[[start.lon,start.lat],...draft.waypoints,[end.lon,end.lat]];
    const road={id,name:draft.name||`${from}—${to}`,from,to,directed:draft.directed,status:draft.status,reason:'本地地图编辑 · 人工设置',coordinates};
    let old;
    if(oldId){
      const index=payload.roads.findIndex(r=>r.id===oldId);if(index<0)throw new Error('道路已不存在，请刷新地图');
      old=payload.roads[index];
      payload.roads[index]=road;
    }else{
      if(payload.roads.some(r=>r.id===id))throw new Error('道路编号已存在');
      payload.roads.push(road);
    }
    const oldCoordinates=old?.coordinates?.length?old.coordinates:[[S.nodes.find(n=>n.id===old?.from)?.lon,S.nodes.find(n=>n.id===old?.from)?.lat],[S.nodes.find(n=>n.id===old?.to)?.lon,S.nodes.find(n=>n.id===old?.to)?.lat]];
    const geometryChanged=!old||old.from!==from||old.to!==to||JSON.stringify(oldCoordinates)!==JSON.stringify(coordinates);
    if(draft.lengthText){
      const length=Number(draft.lengthText);if(!Number.isFinite(length)||length<=0)throw new Error('道路长度必须为正数');
      if(!geometryChanged||!old||Math.abs(length-old.length_km)>1e-9)road.length_km=length;
    }
    await persistGraph(payload,'道路已保存，旧未执行方案已失效');
  }catch(e){toast(e.message,true);}
}
function roadDeletePrompt(id){
  const road=S.roads.find(r=>r.id===id);if(!road)return toast('道路已不存在',true);
  modal('删除道路 · '+E(id),`<p class="help-text">将删除 ${E(road.name||id)}。若车辆、图像、事件或观测仍引用该路段，服务端会阻止删除。</p><div class="notice">删除会生成新的地图版本；需要时可使用地图工具栏的“撤销”。</div>`,button('取消','close','close')+button('确认删除','close',`road-delete-confirm:${id}`,'danger'));
}
async function deleteRoad(id){
  try{const payload=graphPayload();payload.roads=payload.roads.filter(r=>r.id!==id);await persistGraph(payload,'道路已删除');}
  catch(e){toast(e.message,true);}
}
function dataView(){return `${modePanel()}<div class="status-strip">${I('pin')}GPS 轨迹支持 JSON / CSV 导入，也可通过本机 API 上报。平台不会自动连接真实终端。<button class="text-button" style="margin-left:auto" data-action="telemetry-import">导入定位 ${I('chevron')}</button></div>${baseDataView()}`;}
function modePanel(){const live=currentMode()==='live';return `<section class="panel mode-panel"><div><b>${live?'实时接入模式':'模拟演示模式'}</b><p>${live?'按系统北京时间检查数据延迟与断连；仅显示实际导入或本机 API 上报的数据。':'使用工作区保存的模拟时钟；适合样例演示与离线联调。'}</p></div><button class="btn small" data-action="mode-settings">${I('settings')}时钟与数据模式</button></section>`;}
function modeModal(){modal('时钟与数据模式',`<p class="help-text">模式只决定时间和数据新鲜度的判断方式，不会建立外部服务连接。</p><div class="field"><label for="data-mode">工作模式</label><select id="data-mode"><option value="simulation" ${currentMode()==='simulation'?'selected':''}>模拟：保存的演示时钟</option><option value="live" ${currentMode()==='live'?'selected':''}>实时接入：系统时钟 + 本机 API</option></select></div><div class="notice">切到实时模式后，旧样例会显示为过期或离线。定位超过 30 秒标记陈旧，超过 120 秒标记断连；界面约每 3 秒刷新。</div>`,button('取消','close','close')+button('应用模式','check','mode-save','primary'));}
function fleetView(){return `<div class="status-strip">${I('info')}保留采集时间、接收时间、定位精度与来源；匹配失败的 GPS 位置不会被强行移到道路上。</div>${S.vehicles.length?`<div class="grid-cards">${S.vehicles.map(v=>`<section class="panel large-vehicle"><div style="display:flex;justify-content:space-between;align-items:center"><h3>${E(v.id)}</h3>${statusTag(v.status)}</div><p class="panel-sub">${E(v.name||'配送车辆')} · ${E(v.source||'工作区数据')}</p><div class="detail-kv"><div><small>所在路段 / 匹配</small><b>${E(v.road_id||v.node_id||'未匹配')}</b></div><div><small>定位精度</small><b>${v.position_accuracy_m!=null?`${Number(v.position_accuracy_m).toFixed(1)} m`:'未提供'}</b></div><div><small>剩余电量</small><b>${displayBattery(v)}</b></div><div><small>行驶速度</small><b>${v.speed_kmh??0} km/h</b></div><div><small>载重 / 上限</small><b>${v.capability_known===false?'待提供能力数据':`${v.load_kg??0} / ${v.capacity_kg??0} kg`}</b></div><div><small>数据时效</small><b>${v.position_stale?'定位陈旧':v.online?'在线':'离线'}</b></div></div><p class="panel-sub">采集 ${time(v.measured_at||v.updated_at)} · 接收 ${time(v.received_at||v.updated_at)}</p><div class="actions">${button('定位车辆','pin',`focus:${v.id}`,'small')}<button class="btn small" data-vehicle="${E(v.id)}">${I('image')}详情与感知</button></div></section>`).join('')}</div>`:'<section class="panel"><div class="empty">此工作区还没有车辆。<br>导入 GPS 轨迹可创建车辆，再补充电量、载重与任务数据。<br><br>'+button('导入定位','pin','telemetry-import','primary')+'</div></section>'}<section class="panel" style="margin-top:22px"><div class="panel-head"><div class="panel-title">车辆与轨迹</div><span class="panel-sub">${E(mapMeta(S).name)}</span></div>${mapToolbar()}${mapHTML(S)}</section>`;}
function vehicleModal(id,state=S,readonly=false){const v=state.vehicles.find(v=>v.id===id);if(!v)return;const im=(state.images||[]).find(x=>x.vehicle_id===id);modal(`${E(id)} · ${E(v.name||'配送车辆')}`,`<div style="display:flex;justify-content:space-between">${statusTag(v.status)}<span class="panel-sub">${E(v.source||'本地工作区数据')}</span></div><div class="detail-kv"><div><small>当前路段 / 进度</small><b>${E(v.road_id||v.node_id||'未匹配')} / ${Math.round((v.progress||0)*100)}%</b></div><div><small>原始 GPS（WGS84）</small><b>${Number.isFinite(v.gps_lon)&&Number.isFinite(v.gps_lat)?`${Number(v.gps_lon).toFixed(6)}, ${Number(v.gps_lat).toFixed(6)}`:'暂无原始 GPS'}</b></div><div><small>电量 / 载重</small><b>${displayBattery(v)} / ${v.load_kg??0} kg</b></div><div><small>定位精度 / 道路偏差</small><b>${v.position_accuracy_m!=null?`${v.position_accuracy_m} m`:'未提供'} / ${v.match_distance_m!=null?`${Number(v.match_distance_m).toFixed(1)} m`:'未匹配'}</b></div><div><small>采集 / 接收时间</small><b style="font-size:11px">${time(v.measured_at||v.updated_at)} / ${time(v.received_at||v.updated_at)}</b></div><div><small>当前路线</small><b style="font-size:11px">${(v.route||[]).map(E).join(' → ')||'待分配'}</b></div></div>${v.position_stale?'<div class="notice">定位数据已陈旧。请补充新的终端上报，旧坐标不会被视为当前定位。</div>':''}${v.status==='hold'?'<div class="notice" style="margin-top:10px">车辆保持当前位置，等待道路核验、数据补齐或人工处置。</div>':''}${im?`<div style="margin-top:18px"><p class="panel-sub">关联图像 · ${time(im.captured_at)} · ${E(im.road_id)}</p><div data-image="${E(im.id)}" style="cursor:pointer"><img class="modal-image" src="${E(im.url||'scene.svg')}" alt="${E(im.name)}"></div><p class="panel-sub">${im.url?'本地上传图像':'模拟场景 · 非真实推理'}</p></div>`:'<div class="empty">暂无关联图像。</div>'}`,(!readonly?button('定位车辆','pin',`focus:${id}`)+button('上传图像','upload',`vehicle-upload:${id}`):'')+button('关闭','check','close','primary'));}
async function downloadFile(path,name){try{const r=await fetch(path);if(!r.ok)throw new Error('下载失败');const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);toast('文件已生成，请查看下载目录');}catch(e){toast(e.message,true);}}
function restoreModal(){
  restoreRequestSeq++;restorePreview=null;
  modal('恢复完整备份',`<p class="help-text">选择山行生成的完整备份 ZIP。系统先检查内容并列出将恢复的工作区和数据，再由你确认；恢复前会自动保存当前数据的回滚副本。</p><div class="field"><label for="restore-file">备份 ZIP 文件</label><input id="restore-file" type="file" accept=".zip,application/zip"></div><div id="restore-preview" class="notice">等待选择备份文件。</div><label class="confirm-check"><input id="restore-confirm" type="checkbox" disabled> 我已核对备份内容，确认替换当前本地工作空间</label>`,button('取消','close','close')+'<button class="btn danger" id="restore-apply" data-action="restore-apply" disabled>确认恢复</button>');
}
async function previewRestore(file){
  const requestSeq=++restoreRequestSeq;
  restorePreview=null;$('#restore-confirm').checked=false;$('#restore-confirm').disabled=true;$('#restore-apply').disabled=true;
  const box=$('#restore-preview');if(!file){box.textContent='等待选择备份文件。';return;}
  try{
    if(!/\.zip$/i.test(file.name))throw new Error('请选择 ZIP 备份文件');
    box.textContent=`正在检查 ${file.name}…`;
    const response=await fetch('/api/restore/preview',{method:'POST',headers:{'Content-Type':'application/zip'},body:file});
    const result=await response.json();
    if(requestSeq!==restoreRequestSeq)return;
    if(!response.ok||result.ok===false)throw new Error(result.error||`预检失败 ${response.status}`);
    restorePreview=result.preview;
    if(!restorePreview?.token)throw new Error('备份预检未返回恢复令牌');
    const p=restorePreview;
    box.innerHTML=`<b>${E(file.name)} · 预检通过</b><div class="restore-summary"><span>当前地图：${E(p.active_map_name||'—')}</span><span>工作区：${p.map_count??0} 个</span><span>车辆：${p.vehicle_count??0} 辆</span><span>订单：${p.order_count??0} 单</span><span>附件：${p.upload_count??0} 个</span><span>总大小：${((p.total_bytes||0)/1024/1024).toFixed(1)} MB</span><span>备份版本：${E(p.app_version||'未标注')}</span></div>${(p.warnings||[]).map(w=>`<p>${E(w)}</p>`).join('')}`;
    $('#restore-confirm').disabled=false;
  }catch(e){if(requestSeq!==restoreRequestSeq)return;box.innerHTML=`<b>备份预检未通过</b><p>${E(e.message)}</p>`;toast(e.message,true);}
}
async function applyRestore(){
  if(!restorePreview?.token||!$('#restore-confirm').checked)return toast('请先预检并确认备份内容',true);
  $('#restore-apply').disabled=true;
  try{
    const r=await api('/api/restore/apply',{token:restorePreview.token,confirmed:true});
    if(!r.state)S=await api('/api/state');
    restorePreview=null;mapUndo=[];roadDraft=null;mapEditMode=null;mapsLoaded=false;preview=null;resetCamera();view='overview';
    closeModal();render();
    modal('备份已恢复',`<p class="help-text">本地工作空间已恢复。恢复前的当前数据已另存为回滚备份：</p><div class="code-block">${E(r.rollback_name||'请查看数据目录')}</div>`,button('完成','check','close','primary'));
  }catch(e){toast(e.message,true);if($('#restore-apply'))$('#restore-apply').disabled=false;}
}
async function handleMapEditorAction(action){
  if(action==='map-search'){mapSearchModal();return true;}
  for(const kind of ['node','road','vehicle']){const prefix=`map-find-${kind}:`;if(action.startsWith(prefix)){focusMapFeature(kind,action.slice(prefix.length));return true;}}
  if(action.startsWith('map-control-reposition:')){const i=Number(action.slice(23));if(!controlPoints[i])return true;controlPointIndex=controlPointIndex===i?null:i;renderControlPoints();return true;}
  if(action==='map-undo'){await undoMap();return true;}
  if(action==='restore-open'){restoreModal();return true;}
  if(action==='restore-apply'){await applyRestore();return true;}
  if(action.startsWith('map-control-remove:')){controlPoints.splice(Number(action.slice(19)),1);controlPointIndex=null;renderControlPoints();invalidateMapPreview();return true;}
  if(action.startsWith('node-delete-confirm:')){await deleteNode(action.slice(20));return true;}
  if(action.startsWith('node-delete:')){nodeDeletePrompt(action.slice(12));return true;}
  if(action.startsWith('road-delete-confirm:')){await deleteRoad(action.slice(20));return true;}
  if(action.startsWith('road-delete:')){roadDeletePrompt(action.slice(12));return true;}
  if(action.startsWith('road-trace-start:')){startRoadTrace(action.slice(17));return true;}
  if(action==='road-trace-remove'){if(roadDraft?.waypoints.length){roadDraft.waypoints.pop();render();}return true;}
  if(action==='road-trace-finish'||action==='road-trace-cancel'){
    if(roadDraft){const draft=roadDraft;mapEditMode=null;roadEditor(draft.oldId,draft);}
    return true;
  }
  return false;
}
async function handle(action){if(!action)return;if(action==='ui-advanced'){const expanded=advancedUI||uiAdvancedViews.has(view);advancedUI=!expanded;if(!advancedUI&&uiAdvancedViews.has(view))view='overview';render();return;}if(action==='import-submit')return commitImport();if(action==='retry-connection')return refreshLiveState(true);if(await handleMapEditorAction(action))return;if(action==='reset'&&mapMeta(S).id!=='MAP-LEGACY')return toast('重置仅适用于内置演示工作区；请先切换回演示地图',true);if(action.startsWith('focus:'))return focusVehicle(action.slice(6));if(action.startsWith('node-edit:'))return nodeEditor(S.nodes.find(n=>n.id===action.slice(10)));if(action.startsWith('road-edit:'))return roadEditor(action.slice(10));if(action.startsWith('node-save:'))return saveNode(action.slice(10));if(action.startsWith('road-save:'))return saveRoad(action.slice(10));if(action.startsWith('map-switch:')){try{await api('/api/maps/switch',{map_id:action.slice(11)});resetCamera();mapEditMode=null;roadDraft=null;mapUndo=[];preview=null;mapsLoaded=false;render();toast('已切换工作区，原数据已保留');}catch(e){toast(e.message,true);}return;}switch(action){case'open-maps':view='maps';render();return;case'map-import':mapImportModal();return;case'map-choose':$('#file-map').value='';$('#file-map').click();return;case'map-preview':await previewMap();return;case'map-commit':await commitMap();return;case'map-attach':await attachMap();return;case'maps-reload':mapsLoaded=false;await loadMaps();return;case'map-add-node':if(!mapMeta(S).bounds)return toast('当前地图缺少地理范围',true);mapEditMode='node';closeModal();render();toast('请在地图上点击节点位置');return;case'map-cancel-node':mapEditMode=null;render();return;case'map-add-road':roadEditor();return;case'node-save-new':await saveNode();return;case'road-save-new':await saveRoad();return;case'map-export':downloadFile('/api/export',`山行-地图工作区-${mapMeta(S).name}.json`);return;case'backup':downloadFile('/api/backup',`山行-完整备份-${S.meta.clock.slice(0,10)}.zip`);return;case'mode-settings':modeModal();return;case'mode-save':{const r=await act('/api/mode',{mode:$('#data-mode').value},'工作模式已更新');if(r)closeModal();return;}case'telemetry-import':importModal();$('#import-kind').value='telemetry';return;case'orders-import':importModal();$('#import-kind').value='orders';return;case'import-submit':if(importDraft&&$('#import-kind').value==='telemetry'){const r=await act('/api/telemetry',{records:importDraft.records});if(r){closeModal();toast(`定位已接入：${r.imported??r.accepted??importDraft.records.length} 条，重复 ${r.skipped??0} 条`);}return;}break;case'zoom-in':adjustZoom(1.25);return;case'zoom-out':adjustZoom(.8);return;case'zoom-reset':resetCamera();render();return;case'demo':if(!isDemo())return toast('闭环演示仅用于内置模拟工作区',true);break;case'event-new':if(!S.roads.length)return toast('请先在地图中连接道路',true);break;case'plan':if(!S.vehicles.length)return toast('请先导入车辆定位和任务',true);break;case'image-upload':if(!S.vehicles.length||!S.roads.length)return toast('请先添加车辆和路段，再关联图像',true);break;}return legacyHandle(action);}
let mapDrag=null,suppressMapClick=false;
function svgWorld(svg,x,y){const p=svg.createSVGPoint();p.x=x;p.y=y;return p.matrixTransform(svg.getScreenCTM().inverse());}
document.addEventListener('pointerdown',e=>{
  const svg=e.target.closest?.('svg.map');if(!svg||e.button!==0)return;
  const p=svgWorld(svg,e.clientX,e.clientY);
  const nodeElement=view==='maps'&&!mapEditMode?e.target.closest?.('[data-node]'):null;
  mapDrag={svg,clientX:e.clientX,clientY:e.clientY,cx:mapCamera.cx,cy:mapCamera.cy,p,moved:false,nodeElement,nodeId:nodeElement?.dataset.node};
  svg.setPointerCapture?.(e.pointerId);
});
document.addEventListener('pointermove',e=>{
  if(!mapDrag)return;
  const d=mapDrag;if(Math.hypot(e.clientX-d.clientX,e.clientY-d.clientY)>4)d.moved=true;
  if(!d.moved)return;
  if(d.nodeElement){
    const p=svgWorld(d.svg,e.clientX,e.clientY);
    d.nodeElement.setAttribute('transform',`translate(${p.x},${p.y})`);
    return;
  }
  const scale=d.svg.getBoundingClientRect(),viewW=1000/mapCamera.z,viewH=700/mapCamera.z;
  const ratio=Math.min(scale.width/viewW,scale.height/viewH);
  mapCamera.cx=d.cx-(e.clientX-d.clientX)/ratio;mapCamera.cy=d.cy-(e.clientY-d.clientY)/ratio;updateCamera();
});
document.addEventListener('pointerup',e=>{
  if(!mapDrag)return;
  const d=mapDrag;mapDrag=null;
  try{d.svg.releasePointerCapture?.(e.pointerId);}catch{}
  if(d.nodeElement&&d.moved){
    const node=S.nodes.find(n=>n.id===d.nodeId),p=svgWorld(d.svg,e.clientX,e.clientY),b=mapMeta(S).bounds;
    if(node)d.nodeElement.setAttribute('transform',`translate(${node.x},${node.y})`);
    suppressMapClick=true;setTimeout(()=>suppressMapClick=false,50);
    if(!node||!b||p.x<0||p.x>1000||p.y<0||p.y>700)return toast('请在底图范围内放置节点',true);
    return nodeEditor(node,{lon:b.west+p.x/1000*(b.east-b.west),lat:b.north-p.y/700*(b.north-b.south)});
  }
  if(d.moved){suppressMapClick=true;setTimeout(()=>suppressMapClick=false,50);return;}
  if(view!=='maps'||!['node','road-trace'].includes(mapEditMode))return;
  const p=svgWorld(d.svg,e.clientX,e.clientY),b=mapMeta(S).bounds;
  if(!b||p.x<0||p.x>1000||p.y<0||p.y>700)return toast('请在底图范围内选择位置',true);
  const lon=b.west+p.x/1000*(b.east-b.west),lat=b.north-p.y/700*(b.north-b.south);
  suppressMapClick=true;setTimeout(()=>suppressMapClick=false,50);
  if(mapEditMode==='node'){mapEditMode=null;return nodeEditor(null,{lon,lat});}
  if(roadDraft){roadDraft.waypoints.push([Number(lon.toFixed(7)),Number(lat.toFixed(7))]);render();}
});
document.addEventListener('pointercancel',()=>{if(mapDrag?.nodeElement){const n=S?.nodes.find(x=>x.id===mapDrag.nodeId);if(n)mapDrag.nodeElement.setAttribute('transform',`translate(${n.x},${n.y})`);}mapDrag=null;});
document.addEventListener('click',e=>{if(suppressMapClick&&e.target.closest?.('.map-wrap')){e.stopImmediatePropagation();e.preventDefault();}},true);
document.addEventListener('wheel',e=>{const svg=e.target.closest?.('svg.map');if(!svg)return;e.preventDefault();const p=svgWorld(svg,e.clientX,e.clientY),old=mapCamera.z;mapCamera.z=Math.max(.65,Math.min(8,old*(e.deltaY<0?1.13:1/1.13)));const f=old/mapCamera.z;mapCamera.cx=p.x+(mapCamera.cx-p.x)*f;mapCamera.cy=p.y+(mapCamera.cy-p.y)*f;updateCamera();},{passive:false});
document.addEventListener('click',e=>{const n=e.target.closest?.('[data-node]');if(!n||mapEditMode||suppressMapClick)return;if(view==='maps')nodeEditor(S.nodes.find(x=>x.id===n.dataset.node));});
document.addEventListener('click',e=>{
  const img=e.target.closest?.('#control-point-image');
  if(!img||!mapDraft?.pointSelectable||$('input[name="map-placement"]:checked')?.value!=='points')return;
  const rect=img.getBoundingClientRect();
  const x=Math.max(0,Math.min(mapDraft.naturalWidth,Math.round((e.clientX-rect.left)/rect.width*mapDraft.naturalWidth)));
  const y=Math.max(0,Math.min(mapDraft.naturalHeight,Math.round((e.clientY-rect.top)/rect.height*mapDraft.naturalHeight)));
  placeControlPoint(x,y);
});
document.addEventListener('change',e=>{
  if(e.target.id==='file-map')chooseMapFiles(e.target.files);
  if(e.target.id==='restore-file')previewRestore(e.target.files?.[0]);
  if(e.target.id==='restore-confirm')$('#restore-apply').disabled=!e.target.checked||!restorePreview;
  if(e.target.id==='import-kind'){importRequestSeq++;importDraft=null;$('#import-confirm').disabled=true;$('#import-preview').innerHTML='<div class="notice">数据类型已变化，请重新选择文件进行整批预检。</div>';}
  if(e.target.name==='map-placement'){controlPointIndex=null;renderControlPoints();$('#bounds-details').hidden=e.target.value==='points';$('#control-point-editor').hidden=e.target.value!=='points';invalidateMapPreview();}
  if(e.target.dataset.mapLayer){mapLayers[e.target.dataset.mapLayer]=e.target.checked;render();}
  if(e.target.id==='map-preserve'&&$('#map-import-button'))$('#map-import-button').disabled=!e.target.checked||!mapPreview||!!mapPreview.requires_bounds||!!mapPreview.requires_calibration_review;
});
document.addEventListener('input',e=>{
  if(e.target.dataset.controlIndex!=null){controlPoints[Number(e.target.dataset.controlIndex)][e.target.dataset.controlField]=e.target.value;invalidateMapPreview();}
  if(/^map-(name|west|south|east|north)$/.test(e.target.id))invalidateMapPreview();
});
function canRefreshLive(){
  return !!S&&currentMode()==='live'&&!document.hidden&&!$('#modal').open&&!replayTimer&&!mapDrag&&!mapEditMode&&!demoRunning&&!stateMutations&&!document.activeElement?.matches?.('input,textarea,select,[contenteditable="true"]');
}
function connectionStatus(failed){const box=$('#connection-status');if(box)box.hidden=!failed;}
async function refreshLiveState(force=false){
  if(liveRefreshPending||!canRefreshLive())return;
  const epoch=stateEpoch,mapId=mapMeta(S).id;
  liveRefreshPending=true;
  try{
    const next=await api('/api/state');
    if(epoch!==stateEpoch||mapId!==mapMeta(S).id||!canRefreshLive())return;
    S=next;render();connectionStatus(false);
  }catch(e){if(epoch===stateEpoch)connectionStatus(true);if(force)toast('本地服务暂时无法连接，请确认程序仍在运行',true);}
  finally{liveRefreshPending=false;}
}
async function commitImport(){
  if(importBusy)return;
  const draft=importDraft,session=modalSession;
  if(!draft||draft.kind!==$('#import-kind').value)return toast('文件或数据类型已变化，请重新预检',true);
  importBusy=true;$('#import-confirm').disabled=true;$('#import-kind').disabled=true;
  try{
    const r=await api(draft.kind==='telemetry'?'/api/telemetry':'/api/import',{kind:draft.kind,records:draft.records});
    if(session===modalSession)closeModal();render();toast(`已接收 ${r.imported??r.accepted??draft.records.length} 条，重复 ${r.skipped??0} 条`);
  }catch(e){toast(e.message,true);if(session===modalSession&&$('#import-confirm'))$('#import-confirm').disabled=false;}
  finally{importBusy=false;if(session===modalSession&&$('#import-kind'))$('#import-kind').disabled=false;}
}
setInterval(refreshLiveState,3000);

// Keep the overview aligned with the active map workspace and data provenance.
overview = function(){
  const meta=mapMeta(S),src=meta.source==='simulation'?'内置演示':'本地导入';
  return `${stats()}<div class="workspace"><section class="panel"><div class="panel-head"><div class="panel-title">${I('pin')}运行地图</div></div>${mapToolbar()}${mapHTML(S)}<div class="map-info"><span>● &nbsp; ${S.nodes.length} 个节点</span><span>— &nbsp; ${S.roads.length} 条路段</span><span>${E(src)} · ${E(meta.crs||'EPSG:4326')}</span><span class="right">${I('wifi')} ${currentMode()==='live'?'接入时钟':'演示时钟'} ${shortTime(S.meta.clock)}</span></div></section><section class="panel fleet-panel"><div class="panel-head"><div class="panel-title">车队动态 <small>${S.vehicles.length} 辆</small></div><button class="text-button" data-view="fleet" aria-label="查看全部车辆">${I('chevron')}</button></div><div class="fleet-list">${S.vehicles.length?S.vehicles.map(vehicleCard).join(''):'<div class="empty">尚无车辆定位记录</div>'}</div><div class="fleet-footer"><span>数据来源：${E(src)}</span><span>GPS / 北斗</span></div></section></div><div class="bottom-grid"><section class="panel"><div class="panel-head"><div class="panel-title">配送任务 <small>当前队列</small></div><button class="text-button" data-view="orders">全部任务 ${I('chevron')}</button></div>${orderTable(S.orders.slice(0,4))}</section><section class="panel"><div class="panel-head"><div class="panel-title">事件动态</div><button class="text-button" data-action="event-new">${I('plus')} 上报告警</button></div>${eventList(S.events.slice(0,3))}</section></div>`;
};
vehicleCard = function(v){return `<article class="vehicle-card" data-vehicle="${E(v.id)}" tabindex="0" role="button" aria-label="查看车辆 ${E(v.id)}"><div class="vehicle-title"><div class="v-icon">${I('truck')}</div><div class="v-name">${E(v.id)}<small>${E(v.name||'配送车辆')}</small></div>${statusTag(v.status)}</div><div class="vehicle-details"><div><span>电量</span><b>${displayBattery(v)}</b></div><div><span>速度</span><b>${v.speed_kmh??0} km/h</b></div><div><span>当前位置</span><b>${E(v.road_id||v.node_id||'未匹配')}</b></div></div><div class="battery"><i style="width:${v.battery_known===false?0:Math.max(0,Math.min(100,Number(v.battery||0)))}%"></i></div></article>`;};


function mapSaveFeedback(response,message){
 const important=(response.warnings||[]).filter(w=>/通行|气象|核验|占用|几何/.test(String(w)));
 if(important.length){modal('地图编辑已保存',`<p class="help-text">${E(message)}</p>${important.map(w=>`<div class="notice" style="margin-bottom:8px">${E(w)}</div>`).join('')}`,button('知道了','check','close','primary'));}
 else toast(message);
}


// Search is confined to the active map workspace.
function mapSearchEntries(query='',scope='all'){
  const tokens=String(query).trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const nodeNames=new Map(S.nodes.map(n=>[n.id,n.name||n.id]));
  const entries=[
    ...S.nodes.map(n=>({kind:'node',id:n.id,name:n.name||n.id,detail:{depot:'配送站',delivery:'配送点',junction:'路口',charging:'补能点'}[n.type]||'节点'})),
    ...S.roads.map(r=>({kind:'road',id:r.id,name:r.name||r.id,detail:`${r.from} ${r.directed?'→':'↔'} ${r.to} · ${r.length_km} km`,search:`${nodeNames.get(r.from)||r.from} ${nodeNames.get(r.to)||r.to}`})),
    ...S.vehicles.map(v=>({kind:'vehicle',id:v.id,name:v.name||v.id,detail:`车辆 · ${v.road_id||v.node_id||'暂无定位'}`}))
  ].filter(e=>(scope==='all'||scope===e.kind)&&tokens.every(t=>`${e.id} ${e.name} ${e.detail} ${e.search||''}`.toLocaleLowerCase().includes(t)));
  return {total:entries.length,items:entries.slice(0,40)};
}
function mapSearchModal(){
  if(mapEditMode)return toast('请先完成或取消当前地图标注',true);
  modal('查找地图中的位置',`<p class="help-text">按编号、名称或道路端点查找当前工作区。选择结果后定位并高亮。</p><div class="field-row"><div class="field" style="flex:1"><label for="map-search-query">名称或编号</label><input id="map-search-query" type="search" placeholder="例如：北门、R01、AV02" autocomplete="off"></div><div class="field"><label for="map-search-scope">查找范围</label><select id="map-search-scope"><option value="all">全部</option><option value="node">节点 / 地点</option><option value="road">道路</option><option value="vehicle">车辆</option></select></div></div><div id="map-search-results" class="map-search-results" aria-live="polite"></div>`,button('关闭','close','close'));
  renderMapSearch();$('#map-search-query')?.focus?.();
}
function renderMapSearch(){
  const box=$('#map-search-results');if(!box)return;
  const {items,total}=mapSearchEntries($('#map-search-query').value,$('#map-search-scope').value||'all');
  box.innerHTML=`<p class="help-text">找到 ${total} 项${total>40?'，显示前 40 项，请继续输入缩小范围':''}</p>${items.map(e=>`<button class="map-search-result" data-action="map-find-${e.kind}:${E(e.id)}">${I(e.kind==='vehicle'?'truck':e.kind==='road'?'route':'pin')}<span><b>${E(e.id)} · ${E(e.name)}</b><small>${E(e.detail)}</small></span><span class="map-search-go">定位 ${I('chevron')}</span></button>`).join('')||'<div class="empty">没有匹配的位置，请尝试编号或名称。</div>'}`;
}
function focusMapFeature(kind,id){
  if(mapEditMode)return toast('请先完成或取消当前地图标注',true);
  if(kind==='vehicle')return focusVehicle(id);
  const item=(kind==='node'?S.nodes:S.roads).find(x=>x.id===id);
  if(!item)return toast('该位置已不存在，请重新查找',true);
  const position=n=>Number.isFinite(n?.x)&&Number.isFinite(n?.y)?[n.x,n.y]:mapPoint(n?.lon,n?.lat);
  let points=kind==='node'?[position(item)]:item.geometry?.length?item.geometry:item.coordinates?.length?item.coordinates.map(p=>mapPoint(p[0],p[1])):[position(S.nodes.find(n=>n.id===item.from)),position(S.nodes.find(n=>n.id===item.to))];
  points=points.filter(p=>p?.length===2&&p.every(Number.isFinite));
  if(!points.length)return toast('该位置缺少有效地图坐标',true);
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const [x,y] of points){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  mapCamera.cx=(left+right)/2;mapCamera.cy=(top+bottom)/2;
  mapCamera.z=kind==='node'?Math.max(2.5,mapCamera.z):Math.max(.65,Math.min(6,.72*Math.min(1000/Math.max(1,right-left),700/Math.max(1,bottom-top))));
  mapLayers.roads=true;selectedVehicle=null;selectedMapFeature={kind,id};
  closeModal();if(!['maps','overview','fleet'].includes(view))view='maps';render();toast(`已定位 ${item.name||id}`);
}
document.addEventListener('input',e=>{if(e.target.id==='map-search-query')renderMapSearch();});
document.addEventListener('change',e=>{if(e.target.id==='map-search-scope')renderMapSearch();});
$('#modal').addEventListener('cancel',()=>{modalSession++;importRequestSeq++;mapReadSeq++;mapPreviewSeq++;restoreRequestSeq++;});


// Secondary overview tables remain available without filling the initial screen.
const uiDetailedOverview=overview;
overview=function(){const html=uiDetailedOverview();const start=html.indexOf('<div class="bottom-grid">');return start<0?html:html.slice(0,start)+uiDetails('overview-secondary','任务与事件',html.slice(start));};
