'use strict';
const FLOW={home:true,drafts:new Map()};
['overview','fleet','orders'].forEach(v=>uiAdvancedViews.add(v));
const flowMapChoices=opMapChoices,flowPreviousSnow=snowlineView,flowPreviousHandle=handle;
opMapChoices=()=>''; // One map selector, opened on demand.
function flowStart(){
 const busy=ST.busy||RG.busy||OP.busy;
 return `<section class="flow-start"><p class="st-eyebrow">ALPINE OPS · 配送仿真</p><h1 tabindex="-1">开始一次配送仿真</h1><p>直接观看示例，或在真实地图上设置配送任务。</p><div class="flow-start-grid"><article><h2>看示例</h2><p>打开山谷配送场景，自动计算并播放 6 辆车的配送过程。</p><button class="btn primary" data-action="flow-demo" ${busy?'disabled':''}>播放示例</button></article><article><h2>自定义配送</h2><p>在喀纳斯或拉萨选择任务区域、配送站与任务点。</p><button class="btn" data-action="flow-custom" ${busy?'disabled':''}>配置配送任务</button></article></div><div class="flow-secondary">${stPlan()?'<button class="btn" data-action="flow-resume">继续当前方案</button>':''}<button class="btn" data-action="flow-maps">切换地图 / 打开已保存方案</button></div></section>`;
}
function flowFold(html,start,end,key,title){
 const a=html.indexOf(start);if(a<0)return html;
 const b=html.indexOf(end,a+start.length);if(b<0)return html;
 return html.slice(0,a)+uiDetails(key,title,html.slice(a,b),false,'flow-fold')+html.slice(b);
}
const flowGeoLoad=geoLoad;
geoLoad=async function(id,restore=null){
 if(RG.data&&id!==RG.id)FLOW.drafts.set(RG.id,structuredClone(geoDraft()));
 return flowGeoLoad(id,restore||FLOW.drafts.get(id)||null);
};
snowlineView=function(){
 if(FLOW.home)return flowStart();
 const busy=ST.busy||RG.busy||OP.busy;
 const toolbar=`<div class="flow-bar"><button class="btn" data-action="flow-home" ${busy?'disabled':''}>← 返回开始</button><strong>${RG.open?'自定义配送':'配送方案'}</strong><button class="btn flow-switch" data-action="flow-maps" ${busy?'disabled':''}>切换地图</button></div>`;
 let html=flowPreviousSnow().replace(/<div class="geo-nav">[\s\S]*?<\/div>/,'');
 if(RG.open){
   html=html.replace(/<button class="btn" data-action="geo-back">[^<]*<\/button>/,'')
     .replace(/<button class="btn primary geo-run"[^>]*>[\s\S]*?<\/button>/,'')
     .replace('运行仿真 →','计算并播放 →')
     .replace('① 设置范围与业务点','② 在地图上设置配送站与任务点')
     .replace('② 配置模拟任务','③ 选择任务并生成')
     .replace('③ 车辆与运行假设','车辆与运行假设')
     .replace('在选区内生成','替换为这批任务');
   html=flowFold(html,'<div class="geo-task-summary">','<div class="geo-vehicle-settings">','flow-tasks','逐项调整任务类型与重量');
   const start=html.indexOf('<div class="geo-vehicle-settings">');
   if(start>=0){const end=html.indexOf('</aside>',start);if(end>=0)html=html.slice(0,start)+uiDetails('flow-params','车辆与时限（可选）',html.slice(start,end),false,'flow-fold')+html.slice(end);}
   html=html.replace('<div class="geo-regions">','<h2 class="flow-step">① 选择地图</h2><div class="geo-regions">');
 }else{
   html=html.replace(/<div><select id="st-scene"[\s\S]*?<\/button><\/div>/,'')
     .replace('山地车队 · 仿真演示台','配送方案回放')
     .replaceAll('演示模式','专注演示')
     .replace(/<div class="st-header-actions">([\s\S]*?)<\/div>/,(_,body)=>uiDetails('flow-tools','更多工具',body,false,'flow-fold'));
   html=flowFold(html,'<div class="st-disruption">','</aside>','flow-disruption','模拟道路变化（可选）');
   html=flowFold(html,'<div class="st-map-options">','<div class="st-playback"','flow-layers','地图图层与对照路线');
   html=flowFold(html,'<div class="st-bottom-grid">','<details class="st-advanced">','flow-analysis','查看优化曲线、方案对比与事件');
   if(stPlan())html+=`<div class="flow-secondary"><button class="btn" data-view="overview">查看运行总览</button><button class="btn" data-action="${geoIsReal()?'flow-edit':'flow-custom'}">${geoIsReal()?'以此方案配置新任务':'配置真实地图任务'}</button></div>`;
 }
 return toolbar+(busy?'<p class="flow-notice" role="status">正在计算或载入，请稍候。完成后会显示配送方案。</p>':'')+html;
};
if(S)render();
handle=async function(action){
 const busy=RG.busy||ST.busy||OP.busy;
 if(action?.startsWith('flow-')&&busy)return;
 if(action==='flow-maps'){
   modal('切换地图', '<p>真实地图进入任务配置；合成场景直接播放；已保存方案会打开原结果。</p>'+flowMapChoices());
   return;
 }
 if(action==='flow-home'){FLOW.home=true;ST.playing=false;view='snowline';render();window.scrollTo(0,0);return;}
 if(action==='flow-demo'){FLOW.home=false;return flowPreviousHandle('op-scene:valley');}
 if(action==='flow-custom'){FLOW.home=false;const result=await flowPreviousHandle('geo-open');window.scrollTo(0,0);return result;}
 if(action==='flow-resume'){FLOW.home=false;return flowPreviousHandle('op-replay');}
 if(action==='flow-edit'){
   const draft=geoDraftFromState();if(!draft)return;
   FLOW.home=false;RG.open=true;ST.playing=false;view='snowline';
   if(!RG.started)await geoBoot();
   await geoLoad(draft.region_id,draft);window.scrollTo(0,0);return;
 }
 if(/^(op-region:|op-scene:|op-saved:)/.test(action||'')){
   if(busy)return;
   if($('#modal')?.open)closeModal();
   FLOW.home=false;
 }
 if(['geo-open','geo-back','op-replay','op-demo','geo-simulate'].includes(action))FLOW.home=false;
 return flowPreviousHandle(action);
};
