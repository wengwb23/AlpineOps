'use strict';
function freeProject(p,region){const m=region.projection;return {...p,display_x:m.offset_x+(p.lon*Math.PI/180-m.mercator_left)*m.scale,display_y:m.offset_y+(m.mercator_top-Math.log(Math.tan(Math.PI/4+p.lat*Math.PI/360)))*m.scale,custom:true,type:'junction'};}
function freeRestore(region,points){
 for(const p of points||[]){if(!p||!/^USER-\d+$/.test(p.id)||!Number.isFinite(p.lon)||!Number.isFinite(p.lat)||region.nodes.some(n=>n.id===p.id))continue;region.nodes.push(freeProject(p,region));}
}
function freeNew(point){
 const m=RG.data.projection,b=RG.data.region.bounds;
 const lon=(m.mercator_left+(point.x-m.offset_x)/m.scale)*180/Math.PI;
 const lat=(2*Math.atan(Math.exp(m.mercator_top-(point.y-m.offset_y)/m.scale))-Math.PI/2)*180/Math.PI;
 if(lon<b[0]||lon>b[2]||lat<b[1]||lat>b[3]){PICK.notice='请在已下载的真实地图范围内放置，当前点击超出范围。';pickRefresh();return;}
 if(RG.data.nodes.filter(n=>n.custom).length>=60){PICK.notice='最多保留 60 个自定义位置，请切换区域后重新配置。';pickRefresh();return;}
 let index=1;while(RG.data.nodes.some(n=>n.id==='USER-'+index))index++;
 const p=freeProject({id:'USER-'+index,name:'自定义位置 '+index,lon,lat},RG.data);
 RG.data.nodes.push(p);geoCandidateCache=null;pickPreview(p.id);
 PICK.notice='这是您刚刚放置的位置，确认后保存。系统将以模拟接驳段接入最近道路，距离计入配送里程和时间。';pickRefresh();
}
const freeOldDraft=geoDraft,freeOldState=geoDraftFromState;
geoDraft=function(){return {...freeOldDraft(),custom_points:(RG.data?.nodes||[]).filter(n=>n.custom).map(({id,name,lon,lat})=>({id,name,lon,lat}))};};
geoDraftFromState=function(){const d=freeOldState();return d?{...d,custom_points:geoNetwork()?.custom_points||[]}:d;};
const freeOldSnow=snowlineView;
snowlineView=function(){
 let html=freeOldSnow();if(!RG.open||FLOW.home||!RG.data)return html;
 html=html.replace('点击地图或搜索道路名称，先预览位置，再确认添加。','在地图任意位置点击放点，预览后确认；也可搜索已有道路节点。')
 .replace('当前选点尚未改变任务。','当前选点尚未改变任务。')
 .replace('点击道路附近，预览后确认。','在地图任意位置放点，预览后确认。');
 const n=geoNode(PICK.candidate);
 if(n?.custom)html=html.replace('<strong>'+E(n.name)+'</strong>',`<label>自定义名称<input id="free-name" maxlength="70" value="${E(n.name)}"></label><small>${freeAccessHint(n)}保留点击坐标，虚线为模拟接驳，不表示真实道路通行。</small>`);
 return html;
};
const freeOldHandle=handle;
handle=async function(action){
 if(action==='pick-confirm'||action?.startsWith('pick-replace:')){const n=geoNode(PICK.candidate),field=$('#free-name');if(n?.custom&&field){const name=field.value.trim();if(!name||name.length>70){toast('请填写 1–70 字的位置名称',true);field.focus();return;}n.name=name;}}
 return freeOldHandle(action);
};
const freeOldMarkers=geoMarkers;
function freeNearest(n){
 let best=null;
 for(const edge of RG.data.edges){if(edge.simulated_access)continue;for(let i=1;i<edge.display_geometry.length;i++){
 const a=edge.display_geometry[i-1],b=edge.display_geometry[i],dx=b[0]-a[0],dy=b[1]-a[1],v=dx*dx+dy*dy;
 const t=v?Math.max(0,Math.min(1,((n.display_x-a[0])*dx+(n.display_y-a[1])*dy)/v)):0;
 const x=a[0]+t*dx,y=a[1]+t*dy,d=(n.display_x-x)**2+(n.display_y-y)**2;
 if(!best||d<best.d)best={d,x,y};
 }}return best;
}
function freeAccessHint(n){
 const q=freeNearest(n);if(!q)return '当前没有可接入道路。';
 const m=RG.data.projection,lon=m.mercator_left+(q.x-m.offset_x)/m.scale,lat=2*Math.atan(Math.exp(m.mercator_top-(q.y-m.offset_y)/m.scale))-Math.PI/2;
 const a=n.lat*Math.PI/180,b=n.lon*Math.PI/180,h=Math.sin((lat-a)/2)**2+Math.cos(a)*Math.cos(lat)*Math.sin((lon-b)/2)**2;
 const km=6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
 return `距最近道路约 ${km.toFixed(2)} km，接驳里程和时间计入配送。${km>2?'接驳较长，仍可使用此位置；请留意配送时限。':''}`;
}
geoMarkers=function(){
 let html=freeOldMarkers(),n=geoNode(PICK.candidate);
 if(!n?.custom)return html;
 const best=freeNearest(n);
 if(best)html=`<path d="M${n.display_x} ${n.display_y}L${best.x} ${best.y}" stroke="#34483d" stroke-width="2" stroke-dasharray="5 4" fill="none" pointer-events="none"><title>拟接入最近道路的模拟接驳段</title></path>`+html;
 return html;
};
const freeOldCamera=geoUpdateCamera;
geoUpdateCamera=function(){freeOldCamera();const layer=$('#geo-nodes');if($('#geo-map')&&layer)layer.innerHTML=geoMarkers();};
const freeOldBase=stMapBase,freeOldLegend=mbLegend;
stMapBase=function(){const html=freeOldBase();if(!geoIsReal())return html;const paths=S.roads.filter(r=>r.simulated_access).map(r=>`<polyline points="${stPoints(r.geometry)}" fill="none" stroke="#263d33" stroke-width="2" stroke-dasharray="5 4"><title>模拟接驳段，非真实道路</title></polyline>`).join('');return html.replace('<g id="st-markers">',paths+'<g id="st-markers">');};
mbLegend=function(){const html=freeOldLegend();return geoNetwork()?.custom_points?.length?html.replace('</div>','<span>虚线：模拟接驳，非真实道路</span></div>'):html;};
