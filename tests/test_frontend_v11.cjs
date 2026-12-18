const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const initial=JSON.parse(fs.readFileSync(path.join(__dirname,'frontend-state.json'),'utf8'));
const clone=x=>structuredClone(x);
const els=new Map();let handler=async()=>({ok:true,...clone(initial)}),calls=[];
function element(key){if(!els.has(key))els.set(key,{innerHTML:'',textContent:'',value:'',checked:false,disabled:false,open:false,addEventListener(){},showModal(){this.open=true},close(){this.open=false}});return els.get(key);}
const ctx={document:{querySelector:element,querySelectorAll:()=>[],addEventListener(){}},fetch:async(path,options)=>{
  const body=options?.body?JSON.parse(options.body):undefined;calls.push({path,body});
  const data=path==='/api/state'?{...clone(initial),ok:true}:await handler(path,body);
  return {ok:true,status:200,json:async()=>clone(data)};
},console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){}}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','app','static','app.js'),'utf8'),ctx);
const run=expr=>vm.runInContext(expr,ctx);
(async()=>{
  await new Promise(setImmediate);
  run('mapsLoaded=true');
  for(const name of ['overview','maps','fleet','orders','data','replay']){
    run(`view='${name}';render()`);
    assert(element('#app').innerHTML.includes('山行'),name);
    assert(!element('#app').innerHTML.includes('undefined'),name);
  }
  assert(element('#app').innerHTML.includes('事件回放'));
  const custom={...clone(initial),map:{id:'MAP-TEST',name:'园区地图',version:1,bounds:{west:120,south:30,east:121,north:31},crs:'EPSG:4326',source:'local_raster',background:{url:'/uploads/map.png'}},nodes:[],roads:[],vehicles:[],orders:[],events:[],plans:[],images:[],telemetry:[
    {vehicle_id:'GPS01',lon:120.5,lat:30.5,x:20,y:20,matched_x:20,matched_y:20,measured_at:'2026-10-20T09:42:00+08:00',applied:true},
    {vehicle_id:'GPS01',lon:120.4,lat:30.4,x:10,y:10,matched_x:10,matched_y:10,measured_at:'2026-10-20T09:41:00+08:00',applied:true}
  ]};
  ctx.custom=custom;
  const map=run('mapHTML(custom)');
  assert(map.includes('href="/uploads/map.png"'));
  assert(map.includes('points="10,10 20,20"'),'track must use matched coordinates in time order');
  assert(!map.includes('喀纳斯湖'),'custom raster should not include hard-coded demo terrain');

  // Preview and commit a Mercator GeoTIFF. Auto-derived bounds must not be
  // sent back as manual bounds because that disables reprojection in backend.
  run('S=custom;view="maps";mapsLoaded=true;mapDraft={kind:"raster",base64:"data:image/tiff;base64,AA=="}');
  element('#map-name').value='园区影像';
  for(const k of ['west','south','east','north'])element('#map-'+k).value='';
  element('#map-preserve').checked=true;
  const preview={name:'园区影像',source_crs:'EPSG:3857',width:200,height:100,bounds:{west:120,south:30,east:121,north:31},requires_bounds:false,warnings:[],thumbnail:'data:image/png;base64,AA=='};
  handler=async(path,body)=>path==='/api/maps/raster/preview'?{ok:true,preview}:path==='/api/maps/raster/import'?{ok:true,state:custom}:{ok:true,maps:[]};
  await run('previewMap()');
  assert.equal(element('#map-west').value,'');
  assert.equal(element('#map-import-button').disabled,false);
  await run('commitMap()');
  const imported=calls.findLast(c=>c.path==='/api/maps/raster/import');
  assert(imported);
  assert(!('bounds' in imported.body),'GeoTIFF import must preserve automatic georeference');

  // Attach a validated road network to the already loaded raster workspace.
  const graph={nodes:[{id:'A',name:'站点 A',lon:120.2,lat:30.2,type:'depot'},{id:'B',name:'站点 B',lon:120.8,lat:30.8,type:'delivery'}],roads:[{id:'R1',name:'连接路',from:'A',to:'B',status:'passable',directed:false,length_km:85,coordinates:[[120.2,30.2],[120.8,30.8]]}]};
  ctx.graph=graph;
  run('mapDraft={kind:"network",data:graph};mapPreview={...graph,node_count:2,road_count:1};');
  element('#map-name').value='园区路网';
  run('mapPreviewKey=JSON.stringify(mapRequest())');
  handler=async(path)=>path==='/api/maps/edit'?{ok:true,state:{...custom,nodes:graph.nodes,roads:graph.roads,map:{...custom.map,version:2}},warnings:['道路通行结论需重新核验']}:{ok:true,maps:[]};
  await run('attachMap()');
  const attached=calls.findLast(c=>c.path==='/api/maps/edit');
  assert.equal(attached.body.expected_version,1);
  assert.equal(attached.body.nodes.length,2);
  assert.equal(attached.body.roads[0].id,'R1');
  assert(element('#modal-content').innerHTML.includes('重新核验'));
  console.log('Frontend v1.1: six views, raster auto-georeference import, matched trace, network attachment and warning feedback passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
