const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const root=path.join(__dirname,'../app/static'),seed=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),els=new Map(),storage=new Map(),calls=[];
function el(k){if(['#st-map','#geo-map','#op-svg','#st-route-layer'].includes(k))return null;if(!els.has(k))els.set(k,{innerHTML:'',textContent:'',value:'15',dataset:{},open:false,hidden:false,contains(){return false;},setAttribute(){},addEventListener(){},close(){this.open=false;},showModal(){this.open=true;}});return els.get(k);}
const ctx={console,performance,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,structuredClone,window:{addEventListener(){},scrollTo(){}},document:{querySelector:el,querySelectorAll:()=>[],addEventListener(){}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},fetch:async(url,options)=>{calls.push([url,options]);return {ok:true,json:async()=>structuredClone(url.startsWith('realmaps/')?JSON.parse(fs.readFileSync(path.join(root,url),'utf8')):url==='/api/state'?seed:{ok:true,state:seed})};}};
vm.createContext(ctx);
for(const f of ['app.js','snowline_ui.js','dispatch_visual.js','studio.js','realmaps.js','operations.js','map-clarity.js','simple-flow.js','playback-stage.js','dynamic-ui.js','mission-brief.js','lean-workflow.js','event-playback.js','location-picker.js','free-placement.js','value-showcase.js','forecast-ui.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx),html=()=>el('#app').innerHTML;
(async()=>{
 await new Promise(setImmediate);assert(html().includes('预测调度演示'));
 await run('handle("fc-demo")');const req=calls.find(([u])=>u==='/api/geo/simulate'),body=JSON.parse(req[1].body);assert.equal(run('stPlan().strategy'),'predictive');assert(body.dynamic.forecast.enabled);assert.equal(body.dynamic.count,8);assert.equal(body.dynamic.demand_profile,'hotspots');
 assert(html().includes('data-action="vx-mode:predictive"'));assert(html().includes('fc-live'));assert(run('stMapBase().includes("fc-overlay")'));
 await run('handle("vx-mode:predictive")');assert.equal(run('stPlan().strategy'),'predictive');assert(html().includes('从历史学习需求'));
 run('ST.minute=stPlan().dynamic_events[0].at_min;stDraw()');assert(el('#fc-title').textContent.includes('未来 15 分钟'));assert(el('#fc-overlay').innerHTML.includes('预测'));assert(el('#vx-decision').innerHTML.includes('预测插单等待成本变化'));
 run('FC.show=false;stDraw()');assert.equal(el('#fc-overlay').innerHTML,'');
 const minute=run('ST.minute');await run('handle("vx-mode:dynamic")');assert.equal(run('stPlan().strategy'),'dynamic');assert.equal(run('ST.minute'),minute);
 await run('handle("vx-results")');assert(el('#modal-content').innerHTML.includes('预测辅助调度'));assert(el('#modal-content').innerHTML.includes('消融对照'));assert(el('#modal-content').innerHTML.includes('对数损失'));
 let blob;ctx.Blob=Blob;ctx.URL={createObjectURL(b){blob=b;return 'blob:test';},revokeObjectURL(){}};ctx.document.createElement=()=>({click(){}});await run('handle("vx-export")');const result=JSON.parse(await blob.text());assert.equal(result.orders.length,26);assert(result.comparison.without_forecast);assert.equal(result.forecast.training_records,240);
 console.log('Forecast frontend: demo, three policies, online forecast, map overlay, decision, ablation and export passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
