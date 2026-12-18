'use strict';
const PICK={candidate:null,query:'',history:[],signature:'',notice:'点击地图或搜索道路名称，先预览位置，再确认添加。'};
function pickSync(){
 const id=RG.data?.region?.id;if(id!==PICK.signature){PICK.signature=id;PICK.candidate=null;PICK.history=[];PICK.query='';}
}
function pickSaveUndo(){PICK.history.push({depots:[...RG.depots],tasks:structuredClone(RG.tasks),vehicles:RG.vehicles,area:RG.area?{...RG.area}:null});if(PICK.history.length>20)PICK.history.shift();}
function pickCandidates(point,scale){
 return RG.data.nodes.filter(n=>RG.tool==='depot'||geoCandidatesSet().has(n.id)||RG.tasks.some(t=>t.node_id===n.id))
 .map(n=>({node:n,distance:Math.hypot(n.display_x-point.x,n.display_y-point.y)*scale}))
 .filter(n=>n.distance<=36).sort((a,b)=>a.distance-b.distance||a.node.id.localeCompare(b.node.id)).slice(0,8);
}
function pickPanel(){
 const n=geoNode(PICK.candidate),depot=n&&RG.depots.includes(n.id),task=n&&RG.tasks.some(t=>t.node_id===n.id);
 return `<section class="pick-panel"><div class="pick-tools"><button class="btn ${RG.tool==='depot'?'primary':''}" data-action="pick-tool:depot" aria-pressed="${RG.tool==='depot'}">设置配送站</button><button class="btn ${RG.tool==='task'?'primary':''}" data-action="pick-tool:task" aria-pressed="${RG.tool==='task'}">添加收货点</button><button class="btn" data-action="pick-undo" ${PICK.history.length?'':'disabled'}>撤销选点操作</button></div><label>搜索道路或地点<input id="pick-query" value="${E(PICK.query)}" placeholder="输入道路名称或节点编号" autocomplete="off"></label><div id="pick-results"></div><p id="pick-status" role="status">${E(PICK.notice)}</p><div id="pick-preview">${n?`<strong>${E(n.name)}</strong><p>${n.lon.toFixed(6)}, ${n.lat.toFixed(6)} · WGS84${depot?' · 当前配送站':task?' · 当前收货点':''}</p><button class="btn primary" data-action="pick-confirm">${RG.tool==='depot'?depot?'移除此配送站':'设为配送站':task?'移除此收货点':'添加为收货点'}</button>${RG.tool==='depot'&&!depot?'<small>新增配送站，最多 3 个；可在下方替换已有站。</small>':''}`:''}</div><details><summary>已选位置：${RG.depots.length} 个配送站，${RG.tasks.length} 个收货点</summary><div class="pick-chosen">${RG.depots.map((id,i)=>`<div><b>配送站 ${i+1}：${E(geoNode(id)?.name)}</b><button class="btn" data-action="pick-view:${E(id)}">定位</button>${n&&!depot?`<button class="btn" data-action="pick-replace:${E(id)}">替换为预览位置</button>`:''}</div>`).join('')}${RG.tasks.map((t,i)=>`<div><span>收货点 ${i+1}：${E(geoNode(t.node_id)?.name)}</span><button class="btn" data-action="pick-view:${E(t.node_id)}">定位</button><button class="btn" data-action="pick-remove:${E(t.node_id)}">移除</button></div>`).join('')}</div></details></section>`;
}
function pickRefresh(){geoRefresh();pickSearch();}
function pickSearch(){
 const list=$('#pick-results');if(!list||!RG.data)return;
 const q=PICK.query.trim().toLowerCase();
 const found=q?RG.data.nodes.filter(n=>(n.name+' '+n.id).toLowerCase().includes(q)).slice(0,8):[];
 list.innerHTML=q?(found.length?found.map(n=>`<button class="btn" data-action="pick-view:${E(n.id)}">${E(n.name)} · ${n.lon.toFixed(5)}, ${n.lat.toFixed(5)}</button>`).join(''):'<p>没有找到匹配节点。可以点击地图上的道路附近选点。</p>'):'';
}
function pickPreview(id,focusMap=false){
 const n=geoNode(id);if(!n)return;
 pickSync();
 PICK.candidate=id;
 if(focusMap){const z=Math.max(2,RG.camera.z);RG.camera={z,x:n.display_x-500/z,y:n.display_y-350/z};}
 PICK.notice='已预览 '+n.name+'，请点击确认按钮保存；当前选点尚未改变任务。';
 pickRefresh();$('#pick-preview')?.scrollIntoView?.({block:'nearest'});
}
const pickOldView=snowlineView,pickOldMarkers=geoMarkers,pickOldHandle=handle,pickOldRender=render,pickOldCamera=geoUpdateCamera;
snowlineView=function(){
 const html=pickOldView();if(!RG.open||FLOW.home||!RG.data||RG.loading)return html;
 pickSync();
 return html.replace(/<div class="geo-map-toolbar">[\s\S]*?<\/div><\/div>/,`<div class="geo-map-toolbar"><strong>地图选点</strong><div><button class="btn" data-action="geo-tool:pan">平移地图</button><button class="btn" data-action="geo-tool:area">圈选收货范围</button></div></div>`)
 .replace('<div class="geo-map-wrap">',pickPanel()+'<div class="geo-map-wrap">')
 .replace(/<div class="geo-map-note">[\s\S]*?<\/div>/,'');
};
geoMarkers=function(){
 const html=pickOldMarkers(),n=geoNode(PICK.candidate);if(!n)return html;
 const scale=mcScale($('#geo-map'),RG.camera.z);
 return html+`<g class="pick-cross" transform="translate(${n.display_x},${n.display_y}) scale(${1/scale})" pointer-events="none"><circle r="14"/><path d="M-20 0H20M0-20V20"/></g>`;
};
geoUpdateCamera=function(){
 pickOldCamera();const layer=$('#geo-nodes');if(!$('#geo-map')||!layer)return;
 layer.querySelector('.pick-cross')?.remove();
 const n=geoNode(PICK.candidate);if(!n)return;
 const scale=mcScale($('#geo-map'),RG.camera.z);
 layer.insertAdjacentHTML('beforeend',`<g class="pick-cross" transform="translate(${n.display_x},${n.display_y}) scale(${1/scale})" pointer-events="none"><circle r="14"/><path d="M-20 0H20M0-20V20"/></g>`);
};
geoPick=function(id){if(!RG.busy&&['depot','task'].includes(RG.tool))pickPreview(id);else toast('先选择“设置配送站”或“添加收货点”');};
function pickCommit(replace=null){
 const id=PICK.candidate,n=geoNode(id);if(!n)return;
 if(replace){
   if(!RG.depots.includes(replace)||RG.depots.includes(id))return;
   pickSaveUndo();RG.depots=RG.depots.map(d=>d===replace?id:d);RG.tasks=RG.tasks.filter(t=>t.node_id!==id);
 }else if(RG.tool==='depot'){
   if(RG.depots.includes(id)){if(RG.depots.length===1){PICK.notice='至少需要一个配送站。请先预览新位置，再选择“替换为预览位置”。';pickRefresh();return;}pickSaveUndo();RG.depots=RG.depots.filter(d=>d!==id);}
   else {if(RG.depots.length>=3){PICK.notice='最多 3 个配送站，请在已选位置中替换一个站，或先移除一个站。';pickRefresh();return;}pickSaveUndo();RG.depots.push(id);RG.tasks=RG.tasks.filter(t=>t.node_id!==id);RG.vehicles=Math.max(RG.vehicles,RG.depots.length);}
 }else if(RG.tool==='task'){
   if(RG.depots.includes(id)){PICK.notice='配送站不能同时作为收货点，请选择其他位置。';pickRefresh();return;}
   if(!geoCandidatesSet().has(id)){PICK.notice='该位置不在收货选区内，请清除选区或选择框内位置。';pickRefresh();return;}
   const i=RG.tasks.findIndex(t=>t.node_id===id);
   if(i<0&&RG.tasks.length>=40){PICK.notice='最多 40 个任务，请先移除不需要的收货点。';pickRefresh();return;}
   pickSaveUndo();if(i>=0)RG.tasks.splice(i,1);else RG.tasks.push({node_id:id,task_type:RG.taskType,weight_kg:RG_TYPES[RG.taskType].weight});
 }else return;
 PICK.notice='已更新 '+n.name+'。当前 '+RG.depots.length+' 个配送站、'+RG.tasks.length+' 个收货点，可继续选点或计算。';
 geoSave();pickRefresh();
}
handle=async function(action){
 if(action?.startsWith('pick-')){
   if(RG.busy||RG.loading||!RG.data)return;
   if(action.startsWith('pick-tool:')){RG.tool=action.slice(10);PICK.notice='当前操作：'+(RG.tool==='depot'?'设置配送站':'添加收货点')+'。点击道路附近，预览后确认。';pickRefresh();return;}
   if(action.startsWith('pick-view:')){if(!['depot','task'].includes(RG.tool))RG.tool='task';pickPreview(action.slice(10),true);return;}
   if(action==='pick-confirm'){pickCommit();return;}
   if(action.startsWith('pick-replace:')){pickCommit(action.slice(13));return;}
   if(action==='pick-undo'){const prev=PICK.history.pop();if(prev){Object.assign(RG,prev);PICK.notice='已撤销上一次选点操作。';geoSave();pickRefresh();}return;}
   if(action.startsWith('pick-remove:')){const id=action.slice(12);if(RG.tasks.some(t=>t.node_id===id)){pickSaveUndo();RG.tasks=RG.tasks.filter(t=>t.node_id!==id);PICK.notice='已移除该收货点，可撤销。';geoSave();pickRefresh();}return;}
 }
 if(['geo-generate','geo-clear-area','geo-clear-tasks','geo-simulate','geo-tool:area'].includes(action)||action?.startsWith('geo-remove:'))PICK.history=[];
 const result=await pickOldHandle(action);
 if(action==='geo-tool:area'||action==='geo-generate'||action?.startsWith('geo-remove:'))pickRefresh();
 return result;
};
render=function(){pickOldRender();if(RG.open)pickSearch();};
document.addEventListener('input',e=>{if(e.target.id==='pick-query'){PICK.query=e.target.value;pickSearch();}});
document.addEventListener('change',e=>{if(e.target.dataset?.geoTask!==undefined||e.target.dataset?.geoWeight!==undefined)PICK.history=[];});
document.addEventListener('click',e=>{
 if(!RG.open||RG.busy||RG.loading||!RG.data||!['depot','task'].includes(RG.tool)||!e.target.closest?.('#geo-map')||e.target.closest('[data-action]'))return;
 e.stopImmediatePropagation();
 if(typeof freeNew==='function'){freeNew(geoEventPoint(e));return;}
 const list=pickCandidates(geoEventPoint(e),mcScale($('#geo-map'),RG.camera.z));
 if(!list.length){PICK.candidate=null;PICK.notice='附近没有可选道路节点，请靠近道路点击、放大地图或搜索道路名称。';pickRefresh();return;}
 pickPreview(list[0].node.id);
},true);
