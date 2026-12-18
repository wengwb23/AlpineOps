'use strict';
// Display grouping only. Every group is anchored at an original node.
function mcGroups(points,spacing){
 const groups=[];
 for(const p of points){
   const near=groups.find(g=>Math.hypot(p.x-g.anchor.x,p.y-g.anchor.y)<spacing);
   if(near)near.items.push(p);else groups.push({anchor:p,items:[p]});
 }
 return groups;
}
function mcScale(svg,z){const r=svg?.getBoundingClientRect();return r&&r.width&&r.height?Math.min(r.width/1000,r.height/700)*z:.7*z;}
function mcBadge(group,scale,style,action='',label=''){
 const {anchor,items}=group,n=items.length,k=1/Math.max(.1,scale);
 return `<g class="mc-point ${style}" transform="translate(${anchor.x},${anchor.y}) scale(${k})" ${action?`data-action="${E(action)}" role="button" tabindex="0" aria-label="${E(label)}"`:''}><circle r="${n>1?11:style==='mc-road'?3.5:8}"/><title>${E(label)}</title>${style==='mc-road'?'':`<text text-anchor="middle" y="3">${E(n>1?n:anchor.mark)}</text>`}</g>`;
}
let mcEditorGroups=[],mcEditorKey='';
function mcEditorMarkers(){
 if(!RG.data)return '';
 const scale=mcScale($('#geo-map'),RG.camera.z),tasks=new Map(RG.tasks.map((t,i)=>[t.node_id,i+1])),eligible=geoCandidatesSet(),points=RG.data.nodes.map(n=>({...n,x:n.display_x,y:n.display_y}));
 const depots=points.filter(n=>RG.depots.includes(n.id)).map(n=>({...n,mark:'站'+(RG.depots.indexOf(n.id)+1)}));
 const tagged=points.filter(n=>tasks.has(n.id)).map(n=>({...n,mark:tasks.get(n.id)}));
 mcEditorGroups=mcGroups([...depots,...tagged],26/scale);
 const highlights=mcEditorGroups.map((g,i)=>mcBadge(g,scale,g.items.length>1?'mc-cluster':RG.depots.includes(g.anchor.id)?'mc-depot':'mc-task',g.items.length>1?'mc-group:'+i:'geo-node:'+g.anchor.id,g.items.length>1?g.items.length+' 个配送站或任务点，展开选择':g.anchor.name)).join('');
 const roads=RG.camera.z>=1.8&&['depot','task'].includes(RG.tool)?mcGroups(points.filter(n=>!tasks.has(n.id)&&!RG.depots.includes(n.id)&&(RG.tool==='depot'||eligible.has(n.id))&&!mcEditorGroups.some(g=>Math.hypot(n.x-g.anchor.x,n.y-g.anchor.y)<19/scale)),16/scale).map(g=>mcBadge({anchor:g.anchor,items:[g.anchor]},scale,'mc-road','geo-node:'+g.anchor.id,g.anchor.name)).join(''):'';
 return roads+highlights;
}
geoMarkers=mcEditorMarkers;
const mcOldGeoCamera=geoUpdateCamera,mcOldGeoMap=geoMap;
geoMap=function(){mcEditorKey='';return mcOldGeoMap().replace('id="geo-map"','id="geo-map" class="mc-clean"');};
geoUpdateCamera=function(){
 mcOldGeoCamera();
 const svg=$('#geo-map'),layer=$('#geo-nodes');if(!svg||!layer)return;
 const key=RG.camera.z+'|'+mcScale(svg,RG.camera.z)+'|'+RG.tool;
 if(key!==mcEditorKey){mcEditorKey=key;layer.innerHTML=mcEditorMarkers();}
};
window.addEventListener('resize',geoUpdateCamera);
const mcOldSnow=snowlineView;
snowlineView=function(){return mcOldSnow().replace('橙色：模拟配送站 · 青色编号：模拟任务 · 灰点：可选道路节点','橙色：配送站 · 青色：任务 · 深色数字：聚合点。点击道路附近选点，放大可见普通节点。').replace('灰点连接为本次可路由路网。','放大后显示部分可选道路节点。').replace('颜色区分模拟车辆','车辆以颜色区分 · 深色数字为邻近位置数量');};
function mcStagePoints(delivered,svg){
 const z=svg?.id==='op-svg'?1:ST.camera.z,scale=mcScale(svg,z),depots=new Set(S.nodes.filter(n=>n.type==='depot').map(n=>n.id));
 const wanted=new Set(S.snowline.inputs.orders.filter(o=>!o.dynamic||o.ready_time_min<=ST.minute).map(o=>o.destination_node));
 const newest=stPlan()?.dynamic_events?.filter(e=>e.at_min<=ST.minute).at(-1)?.node_id;
 const points=S.nodes.filter(n=>wanted.has(n.id)||depots.has(n.id)).map(n=>({...n,mark:depots.has(n.id)?'站':delivered.has(n.id)?'✓':'•'}));
 return mcGroups(points,25/scale).map(g=>{
   const done=g.items.filter(n=>delivered.has(n.id)).length,hasDepot=g.items.some(n=>depots.has(n.id));
   const type=g.items.length>1?'mc-cluster':hasDepot?'mc-depot':done?'mc-done':'mc-task';
   return mcBadge(g,scale,type+(g.items.some(n=>n.id===newest)?' mc-new-demand':''),'',g.items.length>1?`${g.items.length} 个位置 · ${done} 个已送达点\n${g.items.map(n=>n.name).join('、')}`:g.anchor.name);
 }).join('');
}
const mcOldMapBase=stMapBase;
stMapBase=function(){
 const html=mcOldMapBase();
 return geoIsReal()?html.replace('id="st-map"','id="st-map" class="mc-clean"').replace(/<g id="st-nodes">[\s\S]*?<g id="st-delivered">/,'<g id="st-delivered">'):html;
};
function mcPointMenu(items){
 if(items.length===1)return geoPick(items[0].id);
 modal('选择具体道路节点',`<p>这些位置在当前比例尺下相邻。选择一项，仍使用它的真实坐标。</p><div class="mc-menu">${items.map(n=>`<button class="btn" data-action="mc-pick:${E(n.id)}">${E(n.name)} · ${n.lon.toFixed(5)}, ${n.lat.toFixed(5)}</button>`).join('')}</div>`);
}
const mcOldHandle=handle;
handle=async function(action){
 if(action?.startsWith('mc-group:')){if(RG.busy||!['depot','task'].includes(RG.tool))return;const g=mcEditorGroups[Number(action.slice(9))];if(g)return mcPointMenu(g.items);return;}
 if(action?.startsWith('mc-pick:')){closeModal();if(!RG.busy)geoPick(action.slice(8));return;}
 return mcOldHandle(action);
};
document.addEventListener('click',e=>{
 if(!RG.open||RG.busy||!RG.data||!['depot','task'].includes(RG.tool)||!e.target.closest('#geo-map')||e.target.closest('[data-action]'))return;
 const p=geoEventPoint(e),scale=mcScale($('#geo-map'),RG.camera.z);
 const close=RG.data.nodes.filter(n=>RG.tool==='depot'||geoCandidatesSet().has(n.id)).map(n=>[n,Math.hypot(n.display_x-p.x,n.display_y-p.y)]).filter(([,d])=>d*scale<=13).sort((a,b)=>a[1]-b[1]);
 if(close.length)mcPointMenu(close.map(([n])=>n));
});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('.mc-point[data-action]')){e.preventDefault();e.stopImmediatePropagation();handle(e.target.dataset.action);}},true);
function mcOpPoints(){
 const svg=$('#op-svg');if(!svg||!stPlan()||(!geoIsReal()&&typeof mbOrders!=='function'))return;
 const layer=svg.querySelector('#mc-op-points');if(!layer)return;
 const done=new Set(opRows(stPlan(),ST.minute).filter(r=>r.status==='已送达'&&(!OP.vehicle||r.stop?.vehicle===OP.vehicle)).map(r=>r.destination_node));
 layer.innerHTML=mcStagePoints(done,svg);
}
const mcOldRender=render;
render=function(){mcOldRender();mcOpPoints();};
window.addEventListener('resize',mcOpPoints);
