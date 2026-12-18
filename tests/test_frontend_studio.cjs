const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'studio-state.json'),'utf8'));
const els=new Map(),listeners={};
function el(k){if(k==='#st-map')return null;if(!els.has(k))els.set(k,{innerHTML:'',textContent:'',value:'',open:false,addEventListener(){},close(){},showModal(){}});return els.get(k);}
const ctx={document:{querySelector:el,querySelectorAll:()=>[],addEventListener(n,fn){(listeners[n]??=[]).push(fn)}},fetch:async()=>({ok:true,json:async()=>structuredClone(seed)}),console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,performance,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){},addEventListener(){}}};
vm.createContext(ctx);for(const f of ['app.js','snowline_ui.js','dispatch_visual.js','studio.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/static',f),'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
(async()=>{
 await new Promise(setImmediate);
 assert.equal(run('view'),'snowline');assert(el('#app').innerHTML.includes('山地车队 · 仿真演示台'));
 assert.equal(run('stRoutes().length'),12);
 assert(run('stVehicleBadge({vehicle_id:"G-01"},0).includes(">G-01</text>")'));
 assert(run('stVehicleBadge({vehicle_id:"G-02"},1).includes("st-car-label")'));
 for(const scale of [.2,1,3]){ctx.labelScale=scale;assert(run('(()=>{const labels=stLabelLayout(Array.from({length:12},(_,i)=>({id:"G-"+String(i+1).padStart(2,"0"),x:500,y:350})),labelScale);return labels.every((a,i)=>labels.every((b,j)=>i===j||a.box.x+a.box.w<=b.box.x||b.box.x+b.box.w<=a.box.x||a.box.y+a.box.h<=b.box.y||b.box.y+b.box.h<=a.box.y));})()'));}
 assert.equal(run(`stColor({vehicle_id:'S-01'},2)`),'#eea13d');
 assert.equal(run(`stColor({vehicle_id:'E-01'},4)`),'#ac65c6');
 const point=run('stInterpolate([[0,0],[10,0],[10,30]],.5)');assert.equal(point.x,10);assert.equal(point.y,10);
 run('ST.minute=stEnd();ST.mode="drive"');assert.equal(run('stCount()'),36);
 assert(run('stRoutes().every(r=>stStatus(r)==="已完成")'));
 for(const route of seed.snowline.plan.vehicles){ctx.route=route;const pos=run('stPosition(route,stEnd())');const node=seed.nodes.find(n=>n.id===route.path_nodes.at(-1));assert.equal(pos.x,node.x);assert.equal(pos.y,node.y);}
 run('ST.mode="solve";ST.frame=stTrace().length-1');assert.equal(run('stCount()'),0);
 run('S.snowline.plan.status="NO_FEASIBLE_ROUTE";ST.mode="drive"');assert.equal(run('stFeasible()'),false);
 run('S.snowline.plan=null;render()');assert(el('#app').innerHTML.includes('条件已更新，等待重新计算'));
 console.log('Studio frontend passed: primary entry, fleet palettes, polyline travel, completion, solver mode, infeasible guard, pending replan.');
})().catch(e=>{console.error(e);process.exitCode=1});
