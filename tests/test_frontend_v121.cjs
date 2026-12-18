const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const clone=x=>structuredClone(x),seed=JSON.parse(fs.readFileSync(path.join(__dirname,'frontend-state.json'),'utf8'));
const els=new Map(),listeners={},calls=[];
let response=async()=>({ok:true});
function element(key){if(!els.has(key))els.set(key,{innerHTML:'',textContent:'',value:'',checked:false,disabled:false,hidden:false,open:false,options:[],addEventListener(){},showModal(){this.open=true},close(){this.open=false}});return els.get(key);}
const document={hidden:false,activeElement:null,querySelector:element,querySelectorAll:()=>[],addEventListener(type,fn){(listeners[type]??=[]).push(fn)}};
const ctx={document,fetch:async(url,options)=>{
  const body=options?.body?JSON.parse(options.body):undefined;calls.push({url,body});
  const value=await response(url,body);
  return {ok:value.ok!==false,status:value.ok===false?400:200,json:async()=>clone(value)};
},console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){}}};
response=async url=>url==='/api/state'?clone(seed):{ok:true};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/static/app.js'),'utf8'),ctx);
const run=expr=>vm.runInContext(expr,ctx);
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const change=target=>(listeners.change||[]).forEach(fn=>fn({target:{dataset:{},...target}}));
const file=(name,id)=>({name,size:10,text:async()=>JSON.stringify([{id}])});

(async()=>{
  await new Promise(setImmediate);
  element('#import-kind').value='orders';
  const slow=deferred();ctx.oldFile={name:'old.json',size:10,text:()=>slow.promise};ctx.newFile=file('new.json','NEW');
  response=async()=>({ok:true,preview:{imported:1}});
  const oldRun=run('importFile(oldFile)');await run('importFile(newFile)');
  slow.resolve(JSON.stringify([{id:'OLD'}]));await oldRun;
  assert.equal(run('importDraft.records[0].id'),'NEW');

  const pending=deferred();response=()=>pending.promise;
  const typeRun=run('importFile(newFile)');await new Promise(setImmediate);
  element('#import-kind').value='vehicles';change({id:'import-kind',value:'vehicles'});
  pending.resolve({ok:true,preview:{imported:1}});await typeRun;
  assert.equal(run('importDraft'),null);assert.equal(element('#import-confirm').disabled,true);
  const beforeSubmit=calls.length;await run('commitImport()');assert.equal(calls.length,beforeSubmit);

  element('#import-kind').value='orders';run('importDraft={kind:"orders",records:[{id:"CHECKED"}]}');
  const commit=deferred();response=()=>commit.promise;
  const commitRun=run('commitImport()');const submitted=calls.length;await run('commitImport()');
  assert.equal(calls.length,submitted);assert.equal(calls.at(-1).body.kind,'orders');
  commit.resolve({ok:true,imported:1,state:clone(seed)});await commitRun;

  const mapRead=deferred();ctx.mapOld=[{name:'old.geojson',size:10,text:()=>mapRead.promise}];
  ctx.mapNew=[{name:'new.geojson',size:10,text:async()=>JSON.stringify({nodes:[{id:'NEW'}],roads:[]})}];
  const oldMap=run('chooseMapFiles(mapOld)');await run('chooseMapFiles(mapNew)');
  mapRead.resolve(JSON.stringify({nodes:[{id:'OLD'}],roads:[]}));await oldMap;
  assert.equal(run('mapDraft.data.nodes[0].id'),'NEW');

  element('#map-name').value='old';const previewOld=deferred();response=()=>previewOld.promise;
  const previewRun=run('previewMap()');element('#map-name').value='new';run('invalidateMapPreview()');
  response=async()=>({ok:true,preview:{name:'new',warnings:[]}});await run('previewMap()');
  previewOld.resolve({ok:true,preview:{name:'old',requires_bounds:true}});await previewRun;
  assert.equal(run('mapPreview.name'),'new');assert(element('#map-preview').innerHTML.includes('new'));

  // Polls must not replace state after a mutation or interrupt active input.
  run('S.meta.mode="live";mapsLoaded=true');element('#modal').open=false;
  document.activeElement={matches:()=>true};const beforeFocus=calls.length;await run('refreshLiveState()');assert.equal(calls.length,beforeFocus);
  document.activeElement=null;const poll=deferred();response=()=>poll.promise;
  const pollRun=run('refreshLiveState()');const beforeOverlap=calls.length;await run('refreshLiveState()');assert.equal(calls.length,beforeOverlap);
  response=async()=>({ok:true});await run('api("/api/maps/switch",{map_id:"new"})');run('S.meta.scenario="new-state"');
  poll.resolve({...clone(seed),meta:{...seed.meta,mode:'live',scenario:'old-state'}});await pollRun;
  assert.equal(run('S.meta.scenario'),'new-state');
  response=async()=>{throw new Error('offline')};await run('refreshLiveState()');assert.equal(element('#connection-status').hidden,false);
  response=async()=>({...clone(seed),meta:{...seed.meta,mode:'live'}});await run('refreshLiveState()');assert.equal(element('#connection-status').hidden,true);
  console.log('Frontend v1.2.1: stale imports, type changes, map selection/preview, focused input, polling overlap and stale-state protection passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
