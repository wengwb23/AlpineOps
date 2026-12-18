'use strict';
const EP={plan:null,state:null,events:[],minute:null,playing:false,voice:false,utterance:null,pending:null};
function epTime(minute){
 const seconds=Math.round((8*60+minute)*60);
 return [Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
function epEvents(plan,state){
 if(!plan)return [];
 const orders=new Map((state.snowline?.inputs.orders||[]).map(o=>[o.order_id,o]));
 const names=new Map((state.nodes||[]).map(n=>[n.id,n.name]));
 const events=[];
 if(plan.status==='SUCCESS')for(const route of plan.vehicles)for(const stop of route.stops){
   if(!Number.isFinite(stop.finish_min))continue;
   const o=orders.get(stop.order_id),name=names.get(stop.node_id)||stop.node_id;
   const load=o?`（${mbKind(o)} ${snowNum(o.weight_kg)} kg）`:'';
   events.push({t:stop.finish_min,type:'送达',text:`${route.vehicle_id} 已将 ${stop.order_id} 送达 ${name}${load}`});
 }
 for(const event of plan.dynamic_events||[]){
   if(!Number.isFinite(event.at_min))continue;
   const who=event.vehicle_id?'分配给 '+event.vehicle_id:'暂未分配';
   const changed=event.reassigned?.length||0;
   events.push({t:event.at_min,type:'新需求',text:`${names.get(event.node_id)||event.node_id} 新增 ${event.order_id}，${who}${changed?'；另有 '+changed+' 单的分配变化':''}`});
 }
 return events.sort((a,b)=>a.t-b.t||Number(b.type==='新需求')-Number(a.type==='新需求'));
}
function epVoiceAvailable(){return !!(window.speechSynthesis&&window.SpeechSynthesisUtterance);}
function epStopVoice(){
 EP.pending=null;
 if(!EP.utterance)return;
 EP.utterance=null;window.speechSynthesis?.cancel();
}
function epSpeak(events,count=events.length){
 if(!EP.voice||!epVoiceAvailable()||!events.length)return;
 const e=events.at(-1);
 if(EP.utterance){EP.pending={event:e,count:count+(EP.pending?.count||0)};return;}
 const time=epTime(e.t).split(':').map(Number);
 const utterance=new window.SpeechSynthesisUtterance(`${time[0]}点${time[1]}分${time[2]}秒，${count>1?'刚发生 '+count+' 条事件。最新：':''}${e.text}`);
 utterance.lang='zh-CN';EP.utterance=utterance;
 utterance.onend=utterance.onerror=()=>{
   if(EP.utterance!==utterance)return;
   EP.utterance=null;const next=EP.pending;EP.pending=null;if(next)epSpeak([next.event],next.count);
 };
 try{window.speechSynthesis.speak(utterance);}catch{EP.utterance=null;}
}
function epMarkup(){
 return `<section class="ep-panel" aria-label="配送事件播报"><div class="ep-head"><strong>事件播报</strong>${epVoiceAvailable()?'<button class="btn small" id="ep-voice" data-action="ep-voice" aria-pressed="false">开启语音</button>':''}</div><p id="ep-current" role="status">等待首个配送事件</p><details><summary id="ep-count">已发生事件（0）</summary><ol id="ep-history"></ol></details></section>`;
}
function epRefresh(){
 const p=stPlan(),box=$('#ep-current');
 if(view!=='snowline'||!box||!p||ST.mode!=='drive'){epStopVoice();EP.minute=null;EP.playing=false;return;}
 if(EP.plan!==p||EP.state!==S){epStopVoice();EP.plan=p;EP.state=S;EP.events=epEvents(p,S);EP.minute=null;EP.playing=false;}
 const now=ST.minute,playing=ST.playing;
 const occurred=EP.events.filter(e=>e.t<=now+1e-9);
 const latest=occurred.at(-1);
 const text=latest?`${epTime(latest.t)} · ${latest.type} · ${latest.text}`:'等待首个配送事件';
 if(box.textContent!==text)box.textContent=text;
 const count=$('#ep-count'),list=$('#ep-history');
 if(count&&list&&list.dataset.count!==String(occurred.length)){
   list.dataset.count=String(occurred.length);
   count.textContent=`已发生事件（${occurred.length}）`;
   list.innerHTML=occurred.length?[...occurred].reverse().map(e=>`<li><time>${epTime(e.t)}</time> <b>${E(e.type)}</b> ${E(e.text)}</li>`).join(''):'<li>还没有已发生的事件</li>';
 }
 const button=$('#ep-voice');
 if(button){const title=EP.voice?'关闭语音':'开启语音';if(button.textContent!==title){button.textContent=title;button.setAttribute('aria-pressed',String(EP.voice));}}
 const reachedEnd=!playing&&EP.playing&&now>=stEnd()&&now>EP.minute;
 if(EP.playing&&!playing&&!reachedEnd)epStopVoice();
 if((playing&&EP.playing||reachedEnd)&&EP.minute!==null&&now>EP.minute&&now-EP.minute<=Math.max(1,ST.speed*.5)){
   epSpeak(occurred.filter(e=>e.t>EP.minute+1e-9));
 }
 EP.minute=now;EP.playing=playing;
}
const epOldSnow=snowlineView,epOldDraw=stDraw,epOldRender=render,epOldHandle=handle;
snowlineView=function(){
 const html=epOldSnow();return html.includes('class="st-map-canvas"')?html.replace('<div class="st-map-canvas">',epMarkup()+'<div class="st-map-canvas">'):html;
};
stDraw=function(){epOldDraw();epRefresh();};
render=function(){epOldRender();epRefresh();};
handle=async function(action){
 if(action==='ep-voice'){
   if(!epVoiceAvailable())return;
   EP.voice=!EP.voice;if(!EP.voice)epStopVoice();
   epRefresh();return;
 }
 return epOldHandle(action);
};
if(S)render();
document.addEventListener('input',e=>{if(e.target.id==='st-seek'){epStopVoice();EP.minute=null;EP.playing=false;}},true);
