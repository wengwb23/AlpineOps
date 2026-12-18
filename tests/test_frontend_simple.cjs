const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const clone=x=>structuredClone(x),seed=JSON.parse(fs.readFileSync(path.join(__dirname,'frontend-state.json'),'utf8')),snow=JSON.parse(fs.readFileSync(path.join(__dirname,'snowline-state.json'),'utf8'));
const elements=new Map(),listeners={};
function el(key){if(!elements.has(key))elements.set(key,{innerHTML:'',textContent:'',value:'',checked:false,open:false,hidden:false,addEventListener(){},showModal(){this.open=true},close(){this.open=false}});return elements.get(key);}
const ctx={document:{querySelector:el,querySelectorAll:()=>[],addEventListener(type,fn){(listeners[type]??=[]).push(fn)}},fetch:async url=>({ok:true,json:async()=>url==='/api/state'?clone(seed):{ok:true,maps:[]}}),console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){}}};
vm.createContext(ctx);for(const file of ['app.js','snowline_ui.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/static',file),'utf8'),ctx);
const run=x=>vm.runInContext(x,ctx),html=()=>el('#app').innerHTML;
ctx.snow=clone(snow);
(async()=>{
  await new Promise(setImmediate);
  const primary=html().split('aria-label="主导航">')[1].split('</nav>')[0];
  assert.equal((primary.match(/data-view=/g)||[]).length,4);
  assert(primary.includes('调度中心'));assert(!primary.includes('data-view="maps"'));
  assert(html().includes('aria-label="高级功能" hidden'));
  assert(!html().includes('让每一程山路'));assert(!html().includes('footline'));
  await run('handle("ui-advanced")');assert(!html().includes('aria-label="高级功能" hidden'));
  run('view="data";render()');assert(html().includes('恢复备份'));
  await run('handle("ui-advanced")');assert.equal(run('view'),'overview');assert(html().includes('aria-label="高级功能" hidden'));

  run('S=snow;view="snowline";render()');assert(html().includes('道路可通行'));assert(html().includes('约束检查通过'));
  const comparison=html().match(/<details[^>]+data-ui-disclosure="[^"]+:snow-baseline"[^>]*>/)[0];assert(!comparison.includes(' open'));
  const roadDetails=html().match(/<details[^>]+data-ui-disclosure="[^"]+:snow-road-details"[^>]*>/)[0];assert(!roadDetails.includes(' open'));
  assert(html().includes('车辆故障 / 恢复'));assert(html().includes('时钟 +10 分钟'));assert(html().includes('导入 Snowline ZIP'));
  assert(!html().includes('L1 ·'));assert(!html().includes('L2 ·'));assert(!html().includes('L3 ·'));
  assert(!html().includes('V2</b> · 0 单'),'unused vehicles should not fill the result list');
  const layer=run('mapToolbar()');assert(layer.includes('>图层</summary>'));assert(!layer.match(/<details[^>]* open/));assert(layer.includes('data-map-layer="tracks"'));
  const key=run('S.map.id')+':snow-baseline';
  for(const fn of listeners.toggle)fn({target:{isConnected:true,dataset:{uiDisclosure:key},open:true}});
  run('render()');assert(html().match(/data-ui-disclosure="[^"]+:snow-baseline" open/));

  run('S.snowline.feasible_graph.blocked_edges=[{edge_id:"E-X",status:"UNKNOWN",from_node:"A",to_node:"B",reason:"过期",risk:null}];S.snowline.plan.status="NO_FEASIBLE_ROUTE";S.snowline.plan.fallback_request={status:"FALLBACK_REQUESTED",reason:"车辆不可用"};S.snowline.plan.unassigned_orders=["O001"];S.vehicles[0].online=false;S.vehicles[0].status="hold";render()');
  assert(html().includes('1 条阻断，其中 1 条未知'));assert(html().includes('2 / 3 辆可用'));
  const error=html().indexOf('方案不可行，尚未安全分配'),firstDetails=html().indexOf('data-ui-disclosure="'+run('S.map.id')+':snow-route:');
  assert(error>=0&&error<firstDetails);assert(html().includes('车辆不可用'));assert(html().includes('候选里程'));
  console.log('Simplified UI: four primary pages, advanced access, closed details, retained expansion, layer tools and visible critical failures passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
