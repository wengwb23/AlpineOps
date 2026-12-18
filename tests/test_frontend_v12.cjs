const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'frontend-state.json'),'utf8'));
const clone=x=>structuredClone(x);
const els=new Map(),calls=[];
let response=async()=>({ok:true});
function element(key){
  if(!els.has(key))els.set(key,{innerHTML:'',textContent:'',value:'',checked:false,disabled:false,hidden:false,open:false,addEventListener(){},showModal(){this.open=true},close(){this.open=false}});
  return els.get(key);
}
const ctx={document:{querySelector:element,querySelectorAll:()=>[],addEventListener(){}},fetch:async(url,options)=>{
  const body=options?.headers?.['Content-Type']==='application/zip'?options.body:options?.body?JSON.parse(options.body):undefined;
  calls.push({url,body,headers:options?.headers});
  const value=url==='/api/state'?{...clone(seed),ok:true}:await response(url,body);
  return {ok:value.ok!==false,status:value.ok===false?400:200,json:async()=>clone(value)};
},console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){}}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','app','static','app.js'),'utf8'),ctx);
const run=expr=>vm.runInContext(expr,ctx);

(async()=>{
  await new Promise(setImmediate);
  const custom={...clone(seed),map:{id:'MAP-CORRECT',name:'测试园区',version:1,bounds:{west:120,south:30,east:121,north:31},crs:'EPSG:4326',source:'local_raster',background:{url:'/uploads/map.png'}},nodes:[
    {id:'A',name:'站点 A',type:'junction',lon:120.1,lat:30.1,x:100,y:630},
    {id:'B',name:'站点 B',type:'junction',lon:120.9,lat:30.9,x:900,y:70}
  ],roads:[{id:'R1',name:'主路',from:'A',to:'B',length_km:120,directed:false,status:'passable',coordinates:[[120.1,30.1],[120.9,30.9]]}],vehicles:[],orders:[],images:[],events:[],observations:[],plans:[],telemetry:[]};
  ctx.custom=custom;
  run('S=custom;view="overview";mapsLoaded=true');

  // Moving a mapped node must move the connected geometry and recalculate its length.
  element('#node-id').value='A';element('#node-name').value='站点 A';element('#node-type').value='junction';
  element('#node-lon').value='120.2';element('#node-lat').value='30.2';
  response=async(url,body)=>url==='/api/maps/edit'?{ok:true,state:{...clone(custom),map:{...custom.map,version:2},nodes:body.nodes,roads:body.roads},warnings:[]}:{ok:true,maps:[]};
  await run('saveNode("A")');
  const moved=calls.findLast(x=>x.url==='/api/maps/edit').body;
  assert.equal(moved.expected_version,1);
  assert.equal(moved.roads[0].coordinates[0][0],120.2);
  assert(!('length_km' in moved.roads[0]),'connected road length must be recalculated');
  assert.equal(run('canUndoMap()'),true);

  response=async(url,body)=>url==='/api/maps/edit'?{ok:true,state:{...clone(custom),map:{...custom.map,version:3},nodes:body.nodes,roads:body.roads},warnings:[]}:{ok:true,maps:[]};
  await run('undoMap()');
  const undone=calls.findLast(x=>x.url==='/api/maps/edit').body;
  assert.equal(undone.expected_version,2);
  assert.equal(undone.nodes[0].lon,120.1);

  // A hand-drawn bend is submitted as a road polyline, not a straight segment.
  run('S=custom;mapUndo=[]');
  Object.assign(element('#road-id'),{value:'R1'});Object.assign(element('#road-name'),{value:'主路'});
  Object.assign(element('#road-from'),{value:'A'});Object.assign(element('#road-to'),{value:'B'});
  Object.assign(element('#road-direction'),{value:'false'});Object.assign(element('#road-status'),{value:'passable'});
  Object.assign(element('#road-waypoints'),{value:'120.4, 30.6'});Object.assign(element('#road-length'),{value:'120'});
  response=async(url,body)=>url==='/api/maps/edit'?{ok:true,state:{...clone(custom),map:{...custom.map,version:2},nodes:body.nodes,roads:body.roads},warnings:[]}:{ok:true,maps:[]};
  await run('saveRoad("R1")');
  const curved=calls.findLast(x=>x.url==='/api/maps/edit').body.roads[0];
  assert.equal(curved.coordinates.length,3);
  assert.equal(curved.coordinates[1][0],120.4);
  assert(!('length_km' in curved),'old length must not silently survive a shape change');

  // Control-point mode is exclusive of four-boundary mode and respects review gating.
  run('S=custom;mapDraft={kind:"raster",base64:"data:image/png;base64,AA==",pointSelectable:true,naturalWidth:1000,naturalHeight:700};controlPoints=[{x:0,y:0,lon:"120",lat:"31"},{x:1000,y:0,lon:"121",lat:"31"},{x:0,y:700,lon:"120",lat:"30"}]');
  element('#map-name').value='园区底图';element('input[name="map-placement"]:checked').value='points';element('#map-preserve').checked=true;
  for(const k of ['west','south','east','north'])element('#map-'+k).value='';
  const mapRequest=run('mapRequest()');
  assert.equal(mapRequest.control_points.length,3);
  assert(!('bounds' in mapRequest));
  response=async(url)=>url==='/api/maps/raster/preview'?{ok:true,preview:{name:'园区底图',bounds:custom.map.bounds,thumbnail:'data:image/png;base64,AA==',calibration:{point_count:3,rms_error_m:0,max_error_m:0},requires_calibration_review:true,warnings:[]}}:{ok:true,maps:[]};
  await run('previewMap()');
  assert.equal(element('#map-import-button').disabled,true);
  assert(element('#map-preview').innerHTML.includes('导入已暂停'));

  // Import performs a server-side dry run before enabling the final action.
  element('#import-kind').value='orders';
  const jsonFile={name:'orders.json',size:100,text:async()=>JSON.stringify([{id:'O1',node_id:'B'}])};ctx.jsonFile=jsonFile;
  response=async(url)=>url==='/api/import/preview'?{ok:true,preview:{imported:1,skipped:0}}:{ok:true};
  await run('importFile(jsonFile)');
  assert(calls.some(x=>x.url==='/api/import/preview'));
  assert.equal(element('#import-confirm').disabled,false);
  response=async(url)=>url==='/api/import/preview'?{ok:false,error:'数据无效',errors:[{row:1,message:'缺少截止时间'}]}:{ok:true};
  await run('importFile(jsonFile)');
  assert.equal(element('#import-confirm').disabled,true);
  assert(element('#import-preview').innerHTML.includes('缺少截止时间'));

  // Restore preview uploads ZIP bytes and the apply step uses its single-use token.
  ctx.zipFile={name:'backup.zip'};element('#restore-confirm').checked=false;
  response=async(url)=>url==='/api/restore/preview'?{ok:true,preview:{token:'token-1',active_map_name:'园区',map_count:2,vehicle_count:1,order_count:3,upload_count:0,total_bytes:2000,app_version:'1.2',warnings:[]}}:{ok:true};
  await run('previewRestore(zipFile)');
  const restoreCall=calls.findLast(x=>x.url==='/api/restore/preview');
  assert.strictEqual(restoreCall.body,ctx.zipFile);
  assert.equal(restoreCall.headers['Content-Type'],'application/zip');
  assert.equal(element('#restore-confirm').disabled,false);
  element('#restore-confirm').checked=true;
  response=async(url,body)=>url==='/api/restore/apply'?{ok:true,state:clone(custom),rollback_name:'rollback-1.zip'}:{ok:true};
  await run('applyRestore()');
  assert.equal(calls.findLast(x=>x.url==='/api/restore/apply').body.token,'token-1');
  assert(element('#modal-content').innerHTML.includes('rollback-1.zip'));

  // A slow preview of an older selection must not replace the newest ZIP token.
  ctx.zipA={name:'old.zip'};ctx.zipB={name:'new.zip'};
  let finishOld,finishNew;
  const oldResponse=new Promise(resolve=>{finishOld=resolve});
  const newResponse=new Promise(resolve=>{finishNew=resolve});
  response=async(url,body)=>url==='/api/restore/preview'?(body.name==='old.zip'?oldResponse:newResponse):{ok:true};
  const oldPreview=run('previewRestore(zipA)');
  const newPreview=run('previewRestore(zipB)');
  finishNew({ok:true,preview:{token:'token-new',active_map_name:'新地图'}});
  await newPreview;
  finishOld({ok:false,error:'旧文件错误'});
  await oldPreview;
  assert.equal(run('restorePreview.token'),'token-new');
  assert(element('#restore-preview').innerHTML.includes('new.zip'));
  assert.equal(element('#restore-confirm').disabled,false);
  console.log('Frontend v1.2: map correction, undo, curved road, control points, preflight and restore flow passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
