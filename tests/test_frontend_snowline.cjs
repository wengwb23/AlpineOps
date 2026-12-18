const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const clone=x=>structuredClone(x),seed=JSON.parse(fs.readFileSync(path.join(__dirname,'frontend-state.json'),'utf8')),snow=JSON.parse(fs.readFileSync(path.join(__dirname,'snowline-state.json'),'utf8'));
const els=new Map(),calls=[];let response=async()=>({ok:true});
function el(key){if(!els.has(key))els.set(key,{innerHTML:'',textContent:'',value:'',checked:false,disabled:false,hidden:false,open:false,addEventListener(){},showModal(){this.open=true},close(){this.open=false}});return els.get(key);}
const ctx={document:{querySelector:el,querySelectorAll:()=>[],addEventListener(){}},fetch:async(url,options)=>{const body=options?.body?JSON.parse(options.body):undefined;calls.push({url,body});const v=url==='/api/state'?clone(seed):await response(url,body);return {ok:v.ok!==false,status:v.ok===false?400:200,json:async()=>clone(v)};},console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){}}};
vm.createContext(ctx);for(const file of ['app.js','snowline_ui.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/static',file),'utf8'),ctx);
const run=x=>vm.runInContext(x,ctx);ctx.snow=clone(snow);
(async()=>{
  await new Promise(setImmediate);run('view="snowline";render()');assert(el('#app').innerHTML.includes('开始一次配送模拟'));
  response=async()=>({ok:true,preview:{node_count:9,road_count:17,vehicle_count:3,order_count:8,feasible_edges:17,blocked_edges:0,warnings:['拓扑示意图']}});
  await run('handle("snow-sample")');await new Promise(setImmediate);assert.equal(el('#snow-import-confirm').disabled,false);
  response=async()=>({ok:true,state:clone(snow)});await run('handle("snow-import-confirm")');assert.equal(run('isSnowline()'),true);assert(el('#app').innerHTML.includes('道路可通行'));assert(el('#app').innerHTML.includes('完成服务 / 截止'));
  assert(el('#app').innerHTML.includes('>计算方案</button>'),'L2 must be enabled after import completes');
  assert(el('#app').innerHTML.includes('拓扑示意 · 无经纬度'));assert(!el('#app').innerHTML.includes('data-action="dispatch:'));
  const originalMap=run('S.map.id');const originalVersion=run('S.meta.version');await run('handle("plan")');
  const req=calls.findLast(x=>x.url==='/api/snowline/plan');assert(req);assert.equal(req.body.expected_map_id,originalMap);assert.equal(req.body.expected_version,originalVersion);assert(!calls.some(x=>x.url==='/api/plan'));
  run('view="maps";mapsLoaded=true;render()');assert(el('#app').innerHTML.includes('没有经纬度'));assert(!el('#app').innerHTML.includes('data-action="map-add-node"'));
  run('roadModal("E06")');assert(el('#modal-content').innerHTML.includes('snow-condition:E06'));
  await run('handle("snow-condition:E06")');assert(el('#modal-content').innerHTML.includes('value="E06" selected'));
  el('#snow-edge').value='E06';el('#snow-odd').value='OUTSIDE';el('#snow-risk').value='1';el('#snow-reason').value='模拟封闭';
  const changed=clone(snow);changed.snowline.plan=null;changed.plans=[];changed.meta.version++;
  response=async()=>({ok:true,state:clone(changed)});await run('handle("snow-condition-save")');
  const event=calls.findLast(x=>x.url==='/api/snowline/event');assert.equal(event.body.edge_id,'E06');assert.equal(event.body.odd_status,'OUTSIDE');assert.equal(run('S.snowline.plan'),null);assert(el('#app').innerHTML.includes('点击“计算方案”分配当前任务'));
  console.log('Snowline frontend: preview/import, three layers, baseline and service times, guarded planning, no GPS fabrication, L3 feedback and invalidation passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
