'use strict';
let pbWide=false,pbPlan=null,pbExtent=null,pbActive=null;
function pbBounds(points){
 let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
 for(const [x,y] of points){if(!Number.isFinite(x)||!Number.isFinite(y))continue;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 return left===Infinity?null:{left,right,top,bottom};
}
function pbFit(b,aspect){
 const w=Math.max(100,(b.right-b.left)*1.24),h=Math.max(100,(b.bottom-b.top)*1.24);
 const width=Math.max(w,h*aspect),height=width/aspect;
 return {cx:(b.left+b.right)/2,cy:(b.top+b.bottom)/2,width,height};
}
function pbRouteBounds(p){
 if(pbPlan===p)return pbExtent;
 const cache=stCache(),pts=[],seen=new Set();
 for(const r of [...p.vehicles,...(p.dynamic_initial_routes||[]),...(p.dynamic_events||[]).flatMap(e=>e.routes||[])]){
   if(r.orders?!r.orders.length:!r.road_ids.length)continue;
   for(const id of r.road_ids){if(seen.has(id))continue;seen.add(id);const road=cache.roads.get(id);if(road)for(const pt of stLine(road))pts.push(pt);}
   for(const id of r.path_nodes){const n=cache.nodes.get(id);if(n)pts.push([n.x,n.y]);}
 }
 pbPlan=p;return pbExtent=pbBounds(pts);
}
function pbMarkerScale(svg){
 const m=svg?.getScreenCTM?.(),scale=m?Math.hypot(m.a,m.b):0;
 return scale>0?.8/scale:1;
}
const pbOldCamera=stUpdateCamera;
stUpdateCamera=function(){
 pbOldCamera();
 const svg=$('#st-map'),p=stPlan();
 if(!svg||!p)return;
 if(pbActive!==p){pbActive=p;pbWide=false;}
 const r=svg.getBoundingClientRect();if(!r.width||!r.height)return;
 const full={left:0,right:1000,top:0,bottom:700};
 const b=!pbWide&&ST.mode==='drive'&&p.status==='SUCCESS'?pbRouteBounds(p)||full:full;
 const f=pbFit(b,r.width/r.height),z=ST.camera.z;
 const w=f.width/z,h=f.height/z;
 const dx=ST.camera.x-500+500/z,dy=ST.camera.y-350+350/z;
 svg.setAttribute('viewBox',`${f.cx+dx-w/2} ${f.cy+dy-h/2} ${w} ${h}`);
 if(view==='snowline')stDraw();
};
const pbOldScale=mcScale;
mcScale=function(svg,z){
 if(svg?.id==='st-map'){const m=svg.getScreenCTM?.();if(m&&m.a)return Math.hypot(m.a,m.b);}
 return pbOldScale(svg,z);
};
const pbOldSnow=snowlineView;
snowlineView=function(){
 const p=stPlan();if(pbActive!==p){pbActive=p;pbWide=false;}
 const html=pbOldSnow();
 if(!html.includes('class="st-studio"'))return html;
 return html.replace('<div class="st-map-heading">',`<div class="st-map-heading"><button class="btn pb-fit" data-action="pb-fit" ${ST.mode==='solve'?'disabled':''}>${pbWide?'聚焦车辆路线':'查看完整路网'}</button>`);
};
const pbOldHandle=handle;
handle=async function(action){
 if(action==='pb-fit'){pbWide=!pbWide;ST.camera={x:0,y:0,z:1};render();return;}
 return pbOldHandle(action);
};
window.addEventListener('resize',()=>stUpdateCamera());
