'use strict';
function mbOrders(){return (S?.snowline?.inputs.orders||[]).filter(o=>!o.dynamic||o.ready_time_min<=ST.minute);}
function mbWeight(orders){return orders.reduce((sum,o)=>sum+o.weight_kg,0);}
function mbKind(o){return o.task_label||'模拟补给物资';}
function mbBrief(orders){
 const by=new Map();
 for(const o of orders){if(!by.has(o.pickup_node))by.set(o.pickup_node,[]);by.get(o.pickup_node).push(o);}
 const destinations=new Set(orders.map(o=>o.destination_node));
 const kinds=[...new Set(orders.map(mbKind))].join('、')||'暂无物资';
 return `<p><strong>${E([...by.keys()].map(nodeName).join('、')||'暂无发货站')}</strong> → ${destinations.size} 个收货点 · <strong>${snowNum(mbWeight(orders))} kg</strong> · ${orders.length} 单</p><p class="mb-kind">运送：${E(kinds)}${stPlan()?.dynamic_events?' · 随需求到达更新':''}</p>${by.size>1?`<ul class="mb-sources">${[...by].map(([id,rows])=>`<li>${E(nodeName(id))}：${snowNum(mbWeight(rows))} kg / ${rows.length} 单</li>`).join('')}</ul>`:''}`;
}
function mbTable(orders){
 return `<div class="mb-table"><table><thead><tr><th>订单</th><th>从哪里发货</th><th>送到哪里</th><th>运送物资</th><th>重量</th></tr></thead><tbody>${orders.map(o=>`<tr><td>${E(o.order_id)}</td><td>${E(nodeName(o.pickup_node))}</td><td>${E(nodeName(o.destination_node))}</td><td>${E(mbKind(o))}</td><td>${snowNum(o.weight_kg)} kg</td></tr>`).join('')}</tbody></table></div>`;
}
function mbShape(kind){
 return {depot:'<rect x="-6" y="-6" width="12" height="12"/>',demand:'<path d="M0 -7 7 6 -7 6Z"/>',done:'<circle r="7"/><path class="mb-check" d="m-3 0 2 2 4-4"/>',junction:'<circle r="2"/>',new:'<path d="M0 -8 8 0 0 8 -8 0Z"/>',route:'<path class="mb-line" d="M-8 0H8"/>',closed:'<path class="mb-line mb-dash" d="M-8 0H8"/>'}[kind];
}
function mbLegend(){
 const items=[['depot','配送站（发货）'],['demand','待送达'],['done','已模拟送达'],...(!geoIsReal()?[['junction','普通路网节点']]:[]),['route','车辆路线'],['closed','禁行或待核验']];
 if(stPlan()?.dynamic_events)items.push(['new','最近新增需求（尚未送达）']);
 return `<div class="mb-legend" aria-label="地图图例">${items.map(([kind,label])=>`<span><svg class="mb-symbol" viewBox="-10 -10 20 20" aria-hidden="true">${mbShape(kind)}</svg>${label}</span>`).join('')}</div>`;
}
const mbOldSnow=snowlineView;
snowlineView=function(){
 const html=mbOldSnow();if(!html.includes('class="st-studio')||!stPlan())return html;
 const orders=mbOrders(),caption=S.snowline.inputs.road_network.scenario?.name||mapMeta(S).name;
 return html.replace('<div class="st-main-grid">',`<section class="mb-brief" aria-label="本次配送说明"><h2>本次配送：${E(caption)}</h2><div id="mb-summary">${mbBrief(orders)}</div><details><summary>查看每单从哪里送到哪里</summary><div id="mb-orders">${mbTable(orders)}</div></details></section><div class="st-main-grid">`)
 .replace(/<button[^>]*data-action="st-mode:solve"[^>]*>[^<]*<\/button>/,'')
 .replace(/<div class="st-map-legend">[\s\S]*?<\/div>/,'')
 .replace('<div class="st-map-canvas">',mbLegend()+'<div class="st-map-canvas">');
};
const mbOldBase=stMapBase;
stMapBase=function(){
 const html=mbOldBase();
 return html.replace(/<g id="st-nodes">[\s\S]*?<g id="st-delivered">/,'<g id="st-delivered">');
};
mcStagePoints=function(_delivered,svg){
 const scale=mcScale(svg,svg?.id==='op-svg'?1:ST.camera.z);
 const orders=mbOrders(),by=new Map();
 for(const o of orders){if(!by.has(o.destination_node))by.set(o.destination_node,[]);by.get(o.destination_node).push(o);}
 const p=stPlan(),completed=new Set(p?.status==='SUCCESS'&&(svg?.id==='op-svg'||ST.mode==='drive')?p.vehicles.flatMap(r=>r.stops.filter(s=>s.finish_min<=ST.minute).map(s=>s.order_id)):[]);
 const delivered=new Set([...by].filter(([,rows])=>rows.every(o=>completed.has(o.order_id))).map(([id])=>id));
 const nodes=S.nodes,depots=nodes.filter(n=>n.type==='depot');
 const points=nodes.filter(n=>by.has(n.id)).map(n=>({...n,mark:delivered.has(n.id)?'✓':'•'}));
 const recent=stPlan()?.dynamic_events?.filter(e=>e.at_min<=ST.minute).at(-1)?.node_id;
 const junctions=geoIsReal()?'':nodes.filter(n=>n.type!=='depot'&&!by.has(n.id)).map(n=>`<g class="mb-symbol" transform="translate(${n.x},${n.y}) scale(${1/scale})">${mbShape('junction')}<title>${E(n.name)} · 无本次配送需求</title></g>`).join('');
 const demand=points.map(n=>{
   const kind=delivered.has(n.id)?'done':n.id===recent?'new':'demand';
   const desc=`${n.name} · ${snowNum(mbWeight(by.get(n.id)))} kg · ${[...new Set(by.get(n.id).map(o=>nodeName(o.pickup_node)))].join('、')}发货`;
   return `<g class="mb-symbol mb-point-${kind}" transform="translate(${n.x},${n.y}) scale(${1/scale})">${mbShape(kind)}<title>${E(desc)}</title></g>`;
 }).join('');
 const sources=depots.map(n=>`<g class="mb-source mb-symbol" transform="translate(${n.x},${n.y}) scale(${1/scale})">${mbShape('depot')}<text class="mb-place" text-anchor="middle" y="22">${E(n.name)}</text><title>${E(n.name)} · 发货 ${snowNum(mbWeight(orders.filter(o=>o.pickup_node===n.id)))} kg</title></g>`).join('');
 const labels=ST.labels?points.map(n=>`<text class="mb-place" transform="translate(${n.x},${n.y}) scale(${1/scale})" text-anchor="middle" y="-13">${E(n.name)}</text>`).join(''):'';
 return junctions+demand+labels+sources;
};
const mbOldDraw=stDraw;
stDraw=function(){
 mbOldDraw();const box=$('#mb-summary'),p=stPlan();if(!box||!p?.dynamic_events)return;
 const orders=mbOrders(),key=String(orders.length);
 if(box.dataset.key!==key){box.dataset.key=key;box.innerHTML=mbBrief(orders);$('#mb-orders').innerHTML=mbTable(orders);}
};
const mbOldOpMap=opMap;
opMap=function(p,rows){return mbLegend().replace('class="mb-legend"','class="mb-legend mb-inline"')+mbOldOpMap(p,rows);};
