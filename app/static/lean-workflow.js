'use strict';
const LW={fleetPress:false,release:null};
const lwOldSnow=snowlineView,lwOldHandle=handle,lwOldRender=render,lwOldDraw=stDraw;
function lwRemoveButton(html,action){
 return html.replace(new RegExp('<button\\b[^>]*data-action="'+action+'"[^>]*>[\\s\\S]*?<\\/button>','g'),'');
}
snowlineView=function(){
 if(ST.busy&&!RG.open)return '<section class="flow-start" role="status"><h1>正在计算配送方案…</h1><p>计算完成后将自动打开车辆回放。</p></section>';
 let html=lwOldSnow();
 if(FLOW.home)return html.replace('切换地图 / 打开已保存方案','打开其他场景或已保存方案');
 if(RG.open){
   html=lwRemoveButton(html,'flow-maps');
   if(!RG.area)html=lwRemoveButton(html,'geo-clear-area');
   html=lwRemoveButton(html,'geo-clear-tasks');
   html=html.replace(/<button data-action="geo-region:([^"]+)"[^>]*>/g,(tag,id)=>RG.loading||id===RG.id?tag.replace(/\sdisabled(?=[ >])/g,'').replace(/>$/,' disabled>'):tag);
   if(RG.data&&!RG.loading){
     html=html.replace('<div class="geo-heading-actions">',`<div class="geo-heading-actions"><small class="lw-ready">${RG.tasks.length?`已设置 ${RG.tasks.length} 单，可直接计算`:'先在地图上添加任务点'} </small>`);
     if(!RG.tasks.length)html=html.replace(/(<button class="btn primary" data-action="geo-simulate")(?![^>]*disabled)/,'$1 disabled');
   }
   return html;
 }
 if(!html.includes('class="st-studio'))return html;
 html=lwRemoveButton(html,'st-mode:drive');
 html=lwRemoveButton(html,'st-reset');
 html=lwRemoveButton(html,'st-presentation');
 html=html.replace(/<div class="st-mode-tabs"[^>]*><\/div>/,'');
 html=html.replace(/<details class="ui-details flow-fold" data-ui-disclosure="[^"]*:flow-tools"[^>]*>[\s\S]*?<\/details>/,'');
 return html.replace('<div class="st-scenario-bar">','<div class="st-scenario-bar lw-scenario">')
 .replace('<section class="mb-brief"','<section class="mb-brief lw-brief"')
 +uiDetails('lw-more','更多：车辆、方案分析与导出','<div id="lw-more-content"></div>',false,'lw-more');
};
function lwArrange(){
 if(!document.createElement)return;
 const more=$('#lw-more-content'),stage=$('.st-studio');if(!more||!stage)return;
 const sections=[stage.querySelector('.st-sidebar-panel'),...stage.querySelectorAll('.flow-fold'),stage.querySelector('.st-advanced'),$('.dv-events'),$('.flow-secondary')];
 for(const part of sections){
   if(!part||part.closest('#lw-more-content'))continue;
   if(part.matches('details.flow-fold:not(:has(.st-disruption))')){
     const title=part.querySelector('summary'),body=part.querySelector('.ui-details-body');
     if(!title||!body)continue;
     const heading=document.createElement('h3');heading.textContent=title.textContent;
     more.append(heading,body);part.remove();
   }else if(!part.matches('details:has(.st-disruption)')||!stage.classList.contains('dv-stage'))more.append(part);
 }
 if(!more.querySelector('[data-action="snow-export"]')){
   const exportButton=document.createElement('button');exportButton.className='btn';exportButton.dataset.action='snow-export';exportButton.textContent='导出本次配送结果';more.append(exportButton);
 }
}
render=function(){lwOldRender();lwArrange();};
stDraw=function(){
 lwOldDraw();
 if(view!=='snowline'||!$('#st-map'))return;
 const out=$('[data-action="st-zoom-out"]'),inside=$('[data-action="st-zoom-in"]'),play=$('#st-play');
 if(out)out.disabled=ST.camera.z<=1;
 if(inside)inside.disabled=ST.camera.z>=4;
 if(play)play.disabled=!stFeasible();
};
document.addEventListener('pointerdown',e=>{if(e.target.closest?.('#st-fleet')){clearTimeout(LW.release);LW.fleetPress=true;}},true);
function lwRelease(){clearTimeout(LW.release);LW.release=setTimeout(()=>{LW.fleetPress=false;},0);}
document.addEventListener('pointerup',lwRelease,true);
document.addEventListener('pointercancel',lwRelease,true);
const lwOldPanels=stUpdatePanels;
stUpdatePanels=function(){if(!LW.fleetPress)lwOldPanels();};
handle=async function(action){
 if(action==='geo-retry'&&!RG.catalog.length){RG.started=false;RG.loading=true;await geoBoot();return;}
 if(action?.startsWith('geo-region:')&&(RG.loading||RG.id===action.slice(11)))return;
 if(action?.startsWith('st-select:')){
   LW.fleetPress=false;
   const result=await lwOldHandle(action);
   $('#st-map')?.scrollIntoView?.({block:'nearest'});
   toast(ST.selected==='all'?'已显示全部车辆路线':'已高亮 '+ST.selected+' 的路线');
   return result;
 }
 if(action==='st-fit'){
   const result=await lwOldHandle(action);toast('已还原地图取景');return result;
 }
 if(action==='flow-demo'){
   const before=S;
   const result=await lwOldHandle(action);
   if(S===before){FLOW.home=true;render();}
   return result;
 }
 return lwOldHandle(action);
};
if(S)render();
