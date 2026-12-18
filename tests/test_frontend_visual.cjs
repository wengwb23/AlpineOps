const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'snowline-state.json'),'utf8'));
const els=new Map(),listeners={},intervals=[];
function el(k){if(!els.has(k))els.set(k,{innerHTML:'',outerHTML:'',textContent:'',value:'',open:false,addEventListener(){},close(){},showModal(){}});return els.get(k);}
const ctx={document:{querySelector:el,querySelectorAll:()=>[],addEventListener(n,fn){(listeners[n]??=[]).push(fn)}},fetch:async()=>({ok:true,json:async()=>structuredClone(seed)}),console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,setTimeout,clearTimeout,setInterval:fn=>{intervals.push(fn);return intervals.length},clearInterval,window:{scrollTo(){}}};
vm.createContext(ctx);
for(const f of ['app.js','snowline_ui.js','dispatch_visual.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/static',f),'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
(async()=>{
 await new Promise(setImmediate);
 run(`view='snowline';const p=S.snowline.plan;p.optimization_trace=[{iteration:0,score:100,feasible:true,vehicles:p.vehicles},{iteration:10,score:90,feasible:true,vehicles:p.vehicles}];p.completed_iterations=10;render()`);
 assert(el('#app').innerHTML.includes('调度优化 · 动态演示'));
 await run(`handle('dv-play')`);assert(run('DV.playing'));
 intervals.at(-1)();assert.equal(run('DV.frame'),1);assert.equal(run('DV.playing'),false);
 await run(`handle('dv-reset')`);assert.equal(run('DV.frame'),0);
 run('DV.frame=1;S=JSON.parse(JSON.stringify(S));render()');assert.equal(run('DV.frame'),1,'polling must preserve playback');
 await run(`handle('dv-mode:drive')`);assert.equal(run('DV.mode'),'drive');
 listeners.input.forEach(fn=>fn({target:{id:'dv-seek',value:'5',dataset:{}}}));assert.equal(run('DV.minute'),5);
 // Explicit route with a wait interval: position must remain at destination while waiting.
 run(`const a=S.nodes[0],b=S.nodes[1];S.snowline.feasible_graph.edges.push({edge_id:'TEST',travel_time_min:2});const r={path_nodes:[a.id,b.id],legs:[{departure_min:0,arrival_min:2,path_nodes:[a.id,b.id],road_ids:['TEST']}]};globalThis.testRoute=r;globalThis.targetPoint=b;`);
 assert.equal(run('dvPoint(testRoute,8).x'),run('targetPoint.x'));
 assert(Number.isFinite(run('dvPoint(testRoute,1).x')));
 run(`S.snowline.plan.status='NO_FEASIBLE_ROUTE';DV.mode='drive'`);
 assert(run('dvMap(S.snowline.plan)').includes('候选行程不播放'));
 console.log('Visual frontend passed: render, play, pause at end, reset, polling stability, seek, timed position, infeasible guard.');
})().catch(e=>{console.error(e);process.exitCode=1});
