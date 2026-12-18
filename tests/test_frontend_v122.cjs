const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const clone=x=>structuredClone(x),seed=JSON.parse(fs.readFileSync(path.join(__dirname,'frontend-state.json'),'utf8'));
const els=new Map();let response=async()=>({ok:true});
function element(key){if(!els.has(key))els.set(key,{innerHTML:'',textContent:'',value:'',checked:false,disabled:false,hidden:false,open:false,listeners:{},focus(){},addEventListener(type,fn){this.listeners[type]=fn},showModal(){this.open=true},close(){this.open=false}});return els.get(key);}
const ctx={document:{querySelector:element,querySelectorAll:()=>[],addEventListener(){}},fetch:async(url,options)=>{
  const value=url==='/api/state'?clone(seed):await response(url,options?.body?JSON.parse(options.body):undefined);
  return {ok:value.ok!==false,status:value.ok===false?400:200,json:async()=>clone(value)};
},console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){}}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/static/app.js'),'utf8'),ctx);
const run=expr=>vm.runInContext(expr,ctx);

(async()=>{
  await new Promise(setImmediate);
  ctx.custom={...clone(seed),map:{id:'FIND',name:'园区',version:1,bounds:{west:120,south:30,east:121,north:31}},
    nodes:[{id:'A',name:'北门',type:'depot',lon:120.1,lat:30.1,x:100,y:630},{id:'B',name:'配送站',type:'delivery',lon:120.8,lat:30.8,x:800,y:140}],
    roads:[{id:'R:01',name:'林间路',from:'A',to:'B',length_km:2,directed:false,status:'passable',geometry:[[100,630],[300,50],[800,140]]}],
    vehicles:[{id:'AV01',name:'北门车辆',x:200,y:300,node_id:'A'}],plans:[],telemetry:[]};
  run('S=custom;view="maps";mapsLoaded=true');
  assert.equal(run('mapSearchEntries("北门").total'),3);
  assert.equal(run('mapSearchEntries("北门","node").total'),1);
  assert.equal(run('mapSearchEntries("r:01 林间").items[0].id'),'R:01');
  assert.equal(run('mapSearchEntries("no match").total'),0);
  run('mapLayers.roads=false;focusMapFeature("road","R:01")');
  assert.equal(run('mapLayers.roads'),true);
  assert.equal(run('mapCamera.cx'),450);assert.equal(run('mapCamera.cy'),340);
  assert(run('mapCamera.z')<=.72*700/580+.001);
  assert(run('mapHTML(S)').includes('road-click search-match-road'));
  run('focusMapFeature("node","A")');assert.equal(run('mapCamera.cx'),100);assert(run('mapHTML(S)').includes('map-node search-match-node'));
  run('mapLayers.vehicles=false;focusMapFeature("vehicle","AV01")');assert.equal(run('mapLayers.vehicles'),true);assert.equal(run('selectedVehicle'),'AV01');
  const camera=run('JSON.stringify(mapCamera)');run('focusMapFeature("road","missing")');assert.equal(run('JSON.stringify(mapCamera)'),camera);
  run('resetCamera()');assert.equal(run('selectedMapFeature'),null);assert.equal(run('selectedVehicle'),null);
  run('S.nodes[0].name="<img src=x onerror=alert(1)>"');element('#map-search-query').value='A';element('#map-search-scope').value='node';run('renderMapSearch()');
  assert(element('#map-search-results').innerHTML.includes('&lt;img'));assert(!element('#map-search-results').innerHTML.includes('<img'));

  // Relocating a point retains its coordinates even at the 20-point limit.
  run('mapDraft={kind:"raster",pointSelectable:true,naturalWidth:1000,naturalHeight:700,base64:"data:image/png;base64,AA=="};controlPoints=Array.from({length:20},(_,i)=>({x:i*10,y:i*10,lon:"120.1",lat:"30.2"}));controlPointIndex=null');
  assert.equal(run('placeControlPoint(300,400)'),false);
  await run('handleMapEditorAction("map-control-reposition:7")');assert.equal(run('controlPointIndex'),7);
  run('mapPreview={name:"old"};placeControlPoint(1001,-1)');
  assert.equal(run('controlPoints[7].x'),1000);assert.equal(run('controlPoints[7].y'),0);
  assert.equal(run('controlPoints[7].lon'),'120.1');assert.equal(run('controlPoints[7].lat'),'30.2');
  assert.equal(run('controlPoints.length'),20);assert.equal(run('controlPointIndex'),null);assert.equal(run('mapPreview'),null);
  await run('handleMapEditorAction("map-control-reposition:19")');await run('handleMapEditorAction("map-control-remove:0")');assert.equal(run('controlPointIndex'),null);

  // Native Escape invalidates outstanding previews, like clicking Cancel.
  run('mapDraft={kind:"network",data:{nodes:[],roads:[]}}');element('#map-name').value='cancelled';
  let finish;response=()=>new Promise(resolve=>finish=resolve);
  const pending=run('previewMap()');element('#modal').listeners.cancel();
  finish({ok:true,preview:{name:'cancelled',warnings:[]}});await pending;
  assert.equal(run('mapPreview'),null);assert.equal(element('#map-import-button').disabled,true);
  console.log('Frontend v1.2.2: scoped map search, polyline framing, layer visibility, safe labels, point relocation and native Escape passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
