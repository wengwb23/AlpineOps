'use strict';
const RG={open:true,loading:true,started:false,id:'kanas',catalog:[],data:null,tool:'task',area:null,depots:[],tasks:[],taskType:'supply',count:18,vehicles:6,speed:15,capacity:150,deadline:360,busy:false,error:'',camera:{x:0,y:0,z:1},drag:null};
const RG_TYPES={supply:{label:'物资补给',weight:25},meal:{label:'餐饮配送',weight:8},emergency:{label:'应急物资',weight:5}};
function geoIsReal(){return !!S?.snowline?.inputs.road_network.real_geography;}
function geoNetwork(){return S?.snowline?.inputs.road_network;}
function geoNode(id){return RG.data?.nodes.find(n=>n.id===id);}
function geoSource(source){return `© <a href="${E(source.license_url)}" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · ODbL · ${E(source.retrieved_on)} 快照`;}
function geoDraft(){return {region_id:RG.id,depot_nodes:RG.depots,tasks:RG.tasks,vehicle_count:RG.vehicles,speed_kmh:RG.speed,capacity_kg:RG.capacity,deadline_min:RG.deadline,area:RG.area,generate_count:RG.count,task_type_default:RG.taskType};}
function geoCommitFields(mode){
 const fields={'geo-count':['count',1,40],'geo-vehicles':['vehicles',1,12],'geo-speed':['speed',5,30],'geo-capacity':['capacity',10,500],'geo-deadline':['deadline',15,600]};
 for(const [id,[field,min,max]] of Object.entries(fields)){if((mode==='generate'&&id!=='geo-count')||(mode==='run'&&id==='geo-count'))continue;const input=$('#'+id);if(!input)continue;const value=Number(input.value);const low=field==='vehicles'?Math.max(min,RG.depots.length):min;const label=input.getAttribute?.('aria-label')||id;if(input.value.trim()===''||!Number.isFinite(value)||value<low||value>max||(['count','vehicles'].includes(field)&&!Number.isInteger(value)))throw new Error(label+'：请输入 '+low+'–'+max+(['count','vehicles'].includes(field)?' 的整数':''));RG[field]=value;}
 const type=$('#geo-task-type');if(type&&RG_TYPES[type.value])RG.taskType=type.value;
 if(mode==='generate')return;
 document.querySelectorAll('[data-geo-weight]').forEach(input=>{const i=Number(input.dataset.geoWeight),weight=Number(input.value);if(!Number.isFinite(weight)||weight<.1||weight>500)throw new Error('第 '+(i+1)+' 单重量应为 0.1–500 kg');if(RG.tasks[i])RG.tasks[i].weight_kg=weight;});
}
function geoSave(){try{localStorage.setItem('alpine-geo-draft-v1',JSON.stringify(geoDraft()));}catch{}}
function geoReadDraft(){try{return JSON.parse(localStorage.getItem('alpine-geo-draft-v1')||'null');}catch{return null;}}
function geoDraftFromState(){if(!geoIsReal())return null;const n=geoNetwork(),m=S.snowline,a=n.simulation_assumptions;return {region_id:n.region_id,depot_nodes:n.nodes.filter(n=>n.type==='depot').map(n=>n.id),tasks:m.inputs.orders.map(o=>({node_id:o.destination_node,task_type:o.task_type||'supply',weight_kg:o.weight_kg})),vehicle_count:m.inputs.vehicle_profile.vehicles.length,speed_kmh:a.speed_kmh,capacity_kg:a.capacity_kg,deadline_min:a.deadline_min,area:n.selection_area,generate_count:m.inputs.orders.length,task_type_default:m.inputs.orders[0]?.task_type||'supply'};}
async function geoFetch(path){const r=await fetch(path);if(!r.ok)throw new Error('本地地图数据读取失败');return r.json();}
function geoDefaultDepot(){return RG.data.nodes.reduce((a,b)=>Math.hypot(a.display_x-500,a.display_y-350)<Math.hypot(b.display_x-500,b.display_y-350)?a:b).id;}
function geoCandidates(){return (RG.data?.nodes||[]).filter(n=>!RG.depots.includes(n.id)&&(!RG.area||(n.display_x>=RG.area.x1&&n.display_x<=RG.area.x2&&n.display_y>=RG.area.y1&&n.display_y<=RG.area.y2)));}
function geoGenerate(){
 const candidates=[...geoCandidates()],selected=[];const seeds=RG.depots.map(geoNode).filter(Boolean);
 for(let i=0;i<Math.min(RG.count,40);i++){
   if(!candidates.length)break;const ref=selected.length?selected:seeds;
   let best=0,score=-1;for(let j=0;j<candidates.length;j++){const n=candidates[j],distance=ref.length?Math.min(...ref.map(s=>(s.display_x-n.display_x)**2+(s.display_y-n.display_y)**2)):0;if(distance>score){best=j;score=distance;}}
   selected.push(candidates.splice(best,1)[0]);
 }
 RG.tasks=selected.map(n=>({node_id:n.id,task_type:RG.taskType,weight_kg:RG_TYPES[RG.taskType].weight}));geoSave();
}
async function geoLoad(id,restore=null){
 if(RG.busy)return;RG.loading=true;RG.error='';render();
 try{
   const data=await geoFetch('realmaps/'+id+'.json');if(typeof freeRestore==='function')freeRestore(data,restore?.custom_points);RG.data=data;RG.id=id;RG.area=null;RG.camera={x:0,y:0,z:1};RG.tool='task';RG.depots=[geoDefaultDepot()];
   if(restore&&restore.region_id===id){
     const ids=new Set(data.nodes.map(n=>n.id));RG.depots=(restore.depot_nodes||[]).filter(n=>ids.has(n)).slice(0,3);if(!RG.depots.length)RG.depots=[geoDefaultDepot()];
     const a=restore.area;RG.area=a&&['x1','y1','x2','y2'].every(k=>typeof a[k]==='number'&&Number.isFinite(a[k])&&a[k]>=0&&a[k]<=(k.startsWith('x')?1000:700))&&a.x1<a.x2&&a.y1<a.y2?a:null;
     RG.vehicles=Math.min(12,Math.max(RG.depots.length,Number(restore.vehicle_count)||6));RG.speed=Math.min(30,Math.max(5,Number(restore.speed_kmh)||15));RG.capacity=Math.min(500,Math.max(10,Number(restore.capacity_kg)||150));RG.deadline=Math.min(600,Math.max(15,Number(restore.deadline_min)||360));RG.count=Math.min(40,Math.max(1,Math.round(Number(restore.generate_count)||restore.tasks?.length||18)));RG.taskType=RG_TYPES[restore.task_type_default]?restore.task_type_default:RG_TYPES[restore.tasks?.[0]?.task_type]?restore.tasks[0].task_type:'supply';
     const allowed=new Set(geoCandidates().map(n=>n.id));RG.tasks=(Array.isArray(restore.tasks)?restore.tasks:[]).filter(t=>t&&allowed.has(t.node_id)&&RG_TYPES[t.task_type]).slice(0,40).map(t=>({...t,weight_kg:Number.isFinite(Number(t.weight_kg))&&Number(t.weight_kg)>=.1&&Number(t.weight_kg)<=500?Number(t.weight_kg):RG_TYPES[t.task_type].weight}));
   }else geoGenerate();
   RG.loading=false;geoSave();render();
 }catch(e){RG.loading=false;RG.error=e.message;render();}
}
async function geoBoot(){
 if(RG.started)return;RG.started=true;
 try{RG.catalog=await geoFetch('realmaps/catalog.json');const draft=geoReadDraft()||geoDraftFromState();await geoLoad(RG.catalog.some(r=>r.id===draft?.region_id)?draft.region_id:'kanas',draft);}
 catch(e){RG.loading=false;RG.error=e.message;render();}
}
function geoAreaSVG(){const a=RG.area;return a?`<rect x="${a.x1}" y="${a.y1}" width="${a.x2-a.x1}" height="${a.y2-a.y1}" fill="#219a9720" stroke="#219a97" stroke-width="2" stroke-dasharray="6 4" pointer-events="none"/>`:'';}
function geoMarkers(){
 const tasks=new Map(RG.tasks.map((t,i)=>[t.node_id,i+1]));return RG.data.nodes.map(n=>{
   const depot=RG.depots.indexOf(n.id),task=tasks.get(n.id),inside=geoCandidatesSet().has(n.id),color=depot>=0?'#d28b37':task?'#218f8b':inside?'#738f83':'#c8cec6';
   return `<g data-action="geo-node:${E(n.id)}" transform="translate(${n.display_x},${n.display_y})" class="geo-node" tabindex="0" role="button" aria-label="${E(n.name)}"><circle r="${depot>=0?10:task?7:3.2}" fill="${color}" stroke="${depot>=0||task?'white':'#f4f6ed'}" stroke-width="${depot>=0||task?2:1}"/>${depot>=0||task?`<text y="3" text-anchor="middle" font-size="${depot>=0?9:7}" fill="white" pointer-events="none">${depot>=0?'站'+(depot+1):task}</text>`:''}<title>${E(n.name)} · ${n.lon.toFixed(5)}, ${n.lat.toFixed(5)}（WGS84）</title></g>`;
 }).join('');
}
let geoCandidateCache=null;
function geoCandidatesSet(){if(!geoCandidateCache)geoCandidateCache=new Set(geoCandidates().map(n=>n.id));return geoCandidateCache;}
function geoMap(){
 geoCandidateCache=null;return `<svg id="geo-map" viewBox="0 0 1000 700" role="img" aria-label="真实路网选区地图，选择工具后点击节点设置配送站或任务点"><image href="${E(RG.data.background_url)}" width="1000" height="700"/><g>${RG.data.edges.map(e=>`<polyline points="${stPoints(e.display_geometry)}" fill="none" stroke="#6f9588" opacity=".32" stroke-width="1.4"><title>${E(e.name)}${e.bidirectional?' · 双向':' · 单向'} · ${snowNum(e.distance_km)} km</title></polyline>`).join('')}</g><g id="geo-area">${geoAreaSVG()}</g><g id="geo-nodes">${geoMarkers()}</g></svg>`;
}
function geoTaskList(){return RG.tasks.length?RG.tasks.map((t,i)=>{
 const n=geoNode(t.node_id);return `<div class="geo-task-row"><b>${i+1}</b><div><span title="${E(n?.name)}">${E(n?.name)}</span><div><select data-geo-task="${i}" aria-label="任务 ${i+1} 类型">${Object.entries(RG_TYPES).map(([id,s])=>`<option value="${id}" ${id===t.task_type?'selected':''}>${s.label}</option>`).join('')}</select><input data-geo-weight="${i}" type="number" min=".1" max="500" step=".1" value="${t.weight_kg??RG_TYPES[t.task_type].weight}" aria-label="任务 ${i+1} 重量"><small>kg</small></div></div><button data-action="geo-remove:${i}" aria-label="删除任务 ${i+1}">×</button></div>`;
 }).join(''):'<div class="geo-empty">点击地图中的道路节点添加任务，或点击“在选区内生成”。</div>';}
function geoEditor(){
 if(!RG.started)geoBoot();
 const bar=`<div class="geo-heading"><div><span class="st-eyebrow">ALPINE OPS / REAL MAP LAB</span><h1>在真实地图上，设计一次配送。</h1><p>选一个区域，圈出任务范围，设置配送站和车辆，再运行仿真。</p></div><div class="geo-heading-actions"><button class="btn" data-action="geo-back">${stPlan()?'返回演示':'合成场景演示'} →</button>${RG.data&&!RG.loading?`<button class="btn primary" data-action="geo-simulate" ${RG.busy?'disabled':''}>${RG.busy?'正在计算…':'运行仿真 →'}</button>`:''}</div></div>`;
 if(RG.loading||!RG.data)return bar+`<section class="panel geo-loading">${RG.error?E(RG.error):'正在载入离线真实地图…'}${RG.error?button('重新读取','refresh','geo-retry'):''}</section>`;
 const d=RG.data;return `<section class="geo-editor">${bar}<div class="geo-regions">${RG.catalog.map(r=>`<button data-action="geo-region:${r.id}" class="geo-region ${r.id===RG.id?'active':''}" ${RG.busy?'disabled':''}><img src="${E(r.background_url)}" alt="${E(r.name)} 实际地图缩略图"><div><small>${r.id==='kanas'?'XINJIANG / KANAS':'TIBET / LHASA'}</small><strong>${E(r.name)}</strong><span>${E(r.subtitle)} · ${r.stats.routable_nodes} 节点 / ${r.stats.routable_edges} 路段</span></div><b>${r.id===RG.id?'已选':'选择'}</b></button>`).join('')}</div><div class="geo-grid"><section class="geo-map-panel"><div class="geo-map-toolbar"><span>① 设置范围与业务点</span><div>${[['area','圈选范围'],['depot','配送站'],['task','任务点'],['pan','平移']].map(([tool,name])=>`<button data-action="geo-tool:${tool}" class="${RG.tool===tool?'active':''}" aria-pressed="${RG.tool===tool}">${name}</button>`).join('')}</div></div><div class="geo-map-wrap">${geoMap()}<div class="geo-map-note"><b>${{area:'按住地图空白处拖出矩形',depot:'点击真实道路节点设置 / 取消配送站',task:'点击真实道路节点添加 / 移除任务',pan:'拖动地图平移，滚轮缩放'}[RG.tool]}</b><small>橙色：模拟配送站 · 青色编号：模拟任务 · 灰点：可选道路节点</small></div><div class="geo-zoom"><button data-action="geo-zoom-in" aria-label="放大选区地图">＋</button><button data-action="geo-zoom-out" aria-label="缩小选区地图">−</button><button data-action="geo-fit" aria-label="还原选区地图">⌖</button></div><div class="geo-attribution">${geoSource(d.source)}</div></div><div class="geo-selection"><span>${RG.area?'已圈选 '+geoCandidates().length+' 个可用收货节点':'未圈选：使用完整数据区域'} · ${RG.depots.length} 个配送站 · ${RG.tasks.length} 个任务</span><button data-action="geo-clear-area">清除选区</button></div><p class="geo-map-help">圈选仅限定收货点，路线可经框外道路绕行；道路范围限于已下载区域。背景包含不可选步道和其他道路，灰点连接为本次可路由路网。</p><details class="geo-source-details"><summary>真实数据来源与覆盖范围</summary><p>${E(d.region.name)} · 下载日期 ${E(d.source.retrieved_on)} · ${E(d.source.coordinate_system)}</p><p>原始快照含 ${d.stats.downloaded_osm_nodes} 个 OSM 节点、${d.stats.downloaded_osm_ways} 条 OSM way；配送路网保留最大强连通分量，移除 ${d.stats.omitted_disconnected_nodes} 个不连通节点。已按 access 等标签过滤 ${d.stats.excluded_access_ways} 条受限道路。</p><p>保留真实道路折线与单行方向；未接入 DEM、实测坡度、车速或实时封路。真实道路也不代表无人车已获准运行。</p><a href="${E(d.source.download_url)}" target="_blank" rel="noreferrer">官方原始数据接口</a> · <a href="${E(d.source.license_url)}" target="_blank" rel="noreferrer">许可与署名</a> · <a href="realmaps/${RG.id}.json" download>下载处理后的路网</a></details></section><aside class="geo-config"><div class="geo-config-title"><h2>② 配置模拟任务</h2><span>草稿保存在本机</span></div><div class="geo-form"><label>新任务类型<select id="geo-task-type" aria-label="新任务类型">${Object.entries(RG_TYPES).map(([id,s])=>`<option value="${id}" ${RG.taskType===id?'selected':''}>${s.label}</option>`).join('')}</select></label><label>生成数量<input id="geo-count" aria-label="生成数量" type="number" min="1" max="40" value="${RG.count}"></label><button class="btn" data-action="geo-generate">在选区内生成</button></div><div class="geo-task-summary">${RG.tasks.length} 个任务 · 可逐项修改类型和重量<button data-action="geo-clear-tasks">清空任务</button></div><div class="geo-task-list" id="geo-task-list">${geoTaskList()}</div><div class="geo-vehicle-settings"><h3>③ 车辆与运行假设</h3><div><label>模拟车辆（1–12）<input id="geo-vehicles" aria-label="模拟车辆数量" type="number" min="1" max="12" value="${RG.vehicles}"></label><label>单车载重 kg<input id="geo-capacity" aria-label="单车载重 kg" type="number" min="10" max="500" value="${RG.capacity}"></label><label>模拟车速 km/h<input id="geo-speed" aria-label="模拟车速 km/h" type="number" min="5" max="30" value="${RG.speed}"></label><label>完成时限 min<input id="geo-deadline" aria-label="完成时限 min" type="number" min="15" max="600" value="${RG.deadline}"></label></div><p>车辆、订单、车速与通行状态均为仿真设置。全部可选道路暂按可通行模拟，风险代理值统一 0.1，不代表实际道路风险。</p><button class="btn primary geo-run" data-action="geo-simulate" ${RG.busy?'disabled':''}>${I('play')}${RG.busy?'正在真实路网中计算…':'运行自定义仿真'}</button>${RG.error?`<p class="geo-error">${E(RG.error)}</p>`:''}</div></aside></div></section>`;
}
function geoRefresh(){geoCandidateCache=null;render();geoUpdateCamera();}
function geoUpdateCamera(){const svg=$('#geo-map');if(svg)svg.setAttribute('viewBox',`${RG.camera.x} ${RG.camera.y} ${1000/RG.camera.z} ${700/RG.camera.z}`);}
function geoZoom(factor){const z=Math.max(1,Math.min(6,RG.camera.z*factor));RG.camera.x+=500/RG.camera.z-500/z;RG.camera.y+=350/RG.camera.z-350/z;RG.camera.z=z;geoUpdateCamera();}
function geoPick(id){
 if(!geoNode(id))return;
 if(RG.tool==='depot'){
   if(RG.depots.includes(id)){if(RG.depots.length===1)return toast('至少保留一个模拟配送站',true);RG.depots=RG.depots.filter(d=>d!==id);}
   else{if(RG.depots.length>=3)return toast('最多设置 3 个配送站',true);RG.depots.push(id);RG.tasks=RG.tasks.filter(t=>t.node_id!==id);RG.vehicles=Math.max(RG.vehicles,RG.depots.length);}
 }else if(RG.tool==='task'){
   if(RG.depots.includes(id))return toast('任务点不能与配送站重合',true);
   if(!geoCandidatesSet().has(id))return toast('请选择圈选范围内的任务点',true);
   const index=RG.tasks.findIndex(t=>t.node_id===id);if(index>=0)RG.tasks.splice(index,1);else {if(RG.tasks.length>=40)return toast('最多 40 个模拟任务',true);RG.tasks.push({node_id:id,task_type:RG.taskType,weight_kg:RG_TYPES[RG.taskType].weight});}
 }else return toast('请先选择“配送站”或“任务点”工具');
 geoSave();geoRefresh();
}
async function geoSimulate(){
 if(RG.busy)return;try{geoCommitFields('run');}catch(e){return toast(e.message,true);}if(!RG.tasks.length)return toast('请先添加至少一个任务',true);
 RG.busy=true;RG.error='';ST.playing=false;geoSave();render();
 try{await api('/api/geo/simulate',geoDraft());RG.busy=false;const plan=stPlan();if(plan?.status!=='SUCCESS'&&typeof dvPlanError==='function'){RG.error=dvPlanError(plan).message;render();dvPlanError(plan,true);toast(RG.error,true);return;}RG.open=false;ST.mode='drive';ST.signature='';stSync();ST.playing=plan?.status==='SUCCESS';render();window.scrollTo(0,0);toast(plan?.dynamic_events?'动态回放已生成；最终待处理 '+plan.unassigned_orders.length+' 单':plan?.status==='SUCCESS'?'已在真实路网中生成模拟调度，可播放行程':'当前配置不可行，请调整车辆、载重或时间限制',plan?.status!=='SUCCESS');}
 catch(e){RG.busy=false;RG.error=e.message;render();if(typeof dvServerError==='function')dvServerError(e);toast(e.message,true);}
}
const geoOriginalSnowView=snowlineView,geoOriginalHandle=handle,geoOriginalMapBase=stMapBase,geoOriginalCamera=stUpdateCamera,geoOriginalRender=render;
function geoNavigation(){return `<div class="geo-nav"><button class="${RG.open?'active':''}" data-action="geo-open">真实地图建模</button><button class="${!RG.open?'active':''}" data-action="geo-back">${geoIsReal()?'当前仿真演示':'合成场景演示'}</button><span>真实地理数据 + 用户定义任务</span></div>`;}
snowlineView=function(){
 if(RG.open)return geoNavigation()+geoEditor();
 let html=geoOriginalSnowView();
 if(geoIsReal()){
   const n=geoNetwork(),count=n.nodes.filter(n=>n.type==='depot').length;
   html=html.replace('合成地形 / 仿真数据','OSM 真实路网 / 模拟任务').replace('合成山地','真实地理底图').replace('湖岸 · 林区 · 龙脊雪山','OpenStreetMap · WGS84').replace('非真实地图 / 无 GPS','地图快照 / 非实时路况').replace('3 个配送站',count+' 个模拟配送站').replace('山地环境为程序合成；海拔影响道路风险和通行时间。播放为计划仿真，不改变业务订单状态。启发式求解不保证全局最优。','道路坐标与方向来自 OSM；订单、车辆、车速、通行与风险为模拟参数。未获取实时路况和 DEM。').replace('<select id="st-scene" aria-label="选择演示场景">','<select id="st-scene" aria-label="选择演示场景"><option value="geo-current" selected disabled>当前：'+E(n.scenario.name)+'</option>');
   html=html.replace(/<div class="st-map-legend">[\s\S]*?<\/div>/,`<div class="st-map-legend"><span>颜色区分模拟车辆</span><span>道路方向遵循 OSM</span><span>绿色：已模拟送达</span></div><div class="geo-stage-attribution">${geoSource(n.source)}</div>`);
 }
 return geoNavigation()+html;
};
stMapBase=function(){let html=geoOriginalMapBase();if(geoIsReal()){const n=geoNetwork(),a=n.selection_area;html=html.replace(/<image id="st-terrain"[^>]*\/>/,`<image id="st-terrain" href="${E(n.background_url)}" width="1000" height="700" style="display:${ST.terrain?'':'none'}"/>`).replace('fill="#d7dfc4"','fill="#f2f3eb"');if(a)html=html.replace('<g id="st-route-layer">',`<rect x="${a.x1}" y="${a.y1}" width="${a.x2-a.x1}" height="${a.y2-a.y1}" fill="#219a970b" stroke="#219a97" stroke-dasharray="6 5" stroke-width="1.5"/><g id="st-route-layer">`);}return html;};
stUpdateCamera=function(){return geoOriginalCamera();};
render=function(){geoOriginalRender();if(view==='snowline'&&RG.open){document.body?.classList.remove('st-presenting');geoUpdateCamera();}};
handle=async function(action){
 if(action==='st-load-selected'&&$('#st-scene')?.value==='geo-current'){RG.open=true;ST.playing=false;geoRefresh();return;}
 if(!action?.startsWith('geo-'))return geoOriginalHandle(action);
 if(action==='geo-open'){RG.open=true;ST.playing=false;view='snowline';geoRefresh();return;}
 if(action==='geo-back'){RG.open=false;render();window.scrollTo(0,0);return;}
 if(action==='geo-retry')return geoLoad(RG.id);
 if(action.startsWith('geo-region:'))return geoLoad(action.slice(11));
 if(!RG.data||RG.busy)return;
 if(action.startsWith('geo-tool:')){RG.tool=action.slice(9);geoRefresh();return;}
 if(action.startsWith('geo-node:'))return geoPick(action.slice(9));
 if(action.startsWith('geo-remove:')){RG.tasks.splice(Number(action.slice(11)),1);geoSave();geoRefresh();return;}
 if(action==='geo-generate'){try{geoCommitFields('generate');}catch(e){return toast(e.message,true);}geoGenerate();geoRefresh();toast(`已在当前范围生成 ${RG.tasks.length} 个模拟任务`);}
 if(action==='geo-clear-tasks'){RG.tasks=[];geoSave();geoRefresh();}
 if(action==='geo-clear-area'){RG.area=null;geoSave();geoRefresh();}
 if(action==='geo-zoom-in')geoZoom(1.3);if(action==='geo-zoom-out')geoZoom(1/1.3);
 if(action==='geo-fit'){RG.camera={x:0,y:0,z:1};geoUpdateCamera();}
 if(action==='geo-simulate')return geoSimulate();
};
document.addEventListener('change',e=>{
 const id=e.target.id,bindings={'geo-count':['count',1,40],'geo-vehicles':['vehicles',1,12],'geo-speed':['speed',5,30],'geo-capacity':['capacity',10,500],'geo-deadline':['deadline',15,600]};
 if(bindings[id]){const [field,min,max]=bindings[id],value=Number(e.target.value);if(!Number.isFinite(value)||value<min||value>max||(['count','vehicles'].includes(field)&&!Number.isInteger(value))){e.target.value=RG[field];return toast('请填写有效的配置数值',true);}RG[field]=value;geoSave();}
 if(id==='geo-task-type')RG.taskType=e.target.value;
 if(e.target.dataset.geoTask!==undefined){const i=Number(e.target.dataset.geoTask),kind=e.target.value;if(RG.tasks[i]&&RG_TYPES[kind]){RG.tasks[i].task_type=kind;RG.tasks[i].weight_kg=RG_TYPES[kind].weight;geoSave();geoRefresh();}}
 if(e.target.dataset.geoWeight!==undefined){const i=Number(e.target.dataset.geoWeight),weight=Number(e.target.value);if(!Number.isFinite(weight)||weight<.1||weight>500){e.target.value=RG.tasks[i].weight_kg;return toast('任务重量应为 0.1–500 kg',true);}RG.tasks[i].weight_kg=weight;geoSave();}
});
function geoEventPoint(e){const svg=$('#geo-map');if(!svg)return null;const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());}
document.addEventListener('pointerdown',e=>{
 const svg=e.target.closest('#geo-map');if(!svg||!RG.open||RG.busy||e.target.closest('[data-action]'))return;
 if(RG.tool!=='area'&&RG.tool!=='pan')return;const p=geoEventPoint(e);RG.drag={x:p.x,y:p.y,clientX:e.clientX,clientY:e.clientY,camera:{...RG.camera},scale:1/svg.getScreenCTM().a};svg.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove',e=>{
 if(!RG.drag)return;const p=geoEventPoint(e);
 if(RG.tool==='pan'){RG.camera.x=RG.drag.camera.x-(e.clientX-RG.drag.clientX)*RG.drag.scale;RG.camera.y=RG.drag.camera.y-(e.clientY-RG.drag.clientY)*RG.drag.scale;geoUpdateCamera();return;}
 const clampX=x=>Math.max(0,Math.min(1000,x)),clampY=y=>Math.max(0,Math.min(700,y));RG.area={x1:clampX(Math.min(RG.drag.x,p.x)),y1:clampY(Math.min(RG.drag.y,p.y)),x2:clampX(Math.max(RG.drag.x,p.x)),y2:clampY(Math.max(RG.drag.y,p.y))};$('#geo-area').innerHTML=geoAreaSVG();
});
document.addEventListener('pointerup',()=>{if(!RG.drag)return;RG.drag=null;if(RG.tool==='area'){if(!RG.area||RG.area.x2-RG.area.x1<5||RG.area.y2-RG.area.y1<5){RG.area=null;}else RG.tasks=RG.tasks.filter(t=>{const n=geoNode(t.node_id);return n.display_x>=RG.area.x1&&n.display_x<=RG.area.x2&&n.display_y>=RG.area.y1&&n.display_y<=RG.area.y2;});geoSave();geoRefresh();}});
document.addEventListener('wheel',e=>{if(!RG.open||!e.target.closest('#geo-map'))return;e.preventDefault();geoZoom(e.deltaY<0?1.08:1/1.08);},{passive:false});
document.addEventListener('keydown',e=>{if(RG.open&&e.key==='Enter'&&e.target.matches('.geo-node'))handle(e.target.dataset.action);});
