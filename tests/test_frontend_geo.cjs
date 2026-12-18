const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'studio-state.json'),'utf8'));
const root=path.join(__dirname,'../app/static');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'realmaps/catalog.json'),'utf8'));
const data=JSON.parse(fs.readFileSync(path.join(root,'realmaps/kanas.json'),'utf8'));
const els=new Map(),storage=new Map(),listeners={};
function el(k){if(k==='#st-map'||k==='#geo-map')return null;if(!els.has(k))els.set(k,{innerHTML:'',textContent:'',value:'',open:false,addEventListener(){},close(){},showModal(){}});return els.get(k);}
const ctx={document:{querySelector:el,querySelectorAll:()=>[],addEventListener(n,fn){(listeners[n]??=[]).push(fn)}},fetch:async url=>({ok:true,json:async()=>structuredClone(url==='/api/state'?seed:url.endsWith('catalog.json')?catalog:data)}),localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},console,Intl,Date,JSON,String,Number,Math,Array,Set,Map,URL,performance,setTimeout,clearTimeout,setInterval:()=>0,clearInterval,window:{scrollTo(){},addEventListener(){}}};
vm.createContext(ctx);for(const f of ['app.js','snowline_ui.js','dispatch_visual.js','studio.js','realmaps.js','operations.js','map-clarity.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
(async()=>{
 await new Promise(setImmediate);await new Promise(setImmediate);
 assert.equal(run('RG.loading'),false);assert(run('RG.open'));assert(el('#app').innerHTML.includes('在真实地图上'));
 assert.equal(run('RG.tasks.length'),18);assert.equal(run('RG.depots.length'),1);
 assert(!run('geoMarkers()').includes('mc-road'));
 assert.equal(run('mcGroups([{x:0,y:0},{x:3,y:0},{x:30,y:0}],10).length'),2);
 assert.equal(run('mcGroups([{x:0,y:0},{x:3,y:0},{x:30,y:0}],2).length'),3);
 ctx.lhasa=JSON.parse(fs.readFileSync(path.join(root,'realmaps/lhasa.json'),'utf8'));
 assert(run('(()=>{const {data,tasks,depots}=RG;RG.data=lhasa;RG.depots=[lhasa.nodes[0].id];RG.tasks=lhasa.nodes.slice(1,41).map(n=>({node_id:n.id}));geoCandidateCache=null;const before=JSON.stringify(lhasa);const html=geoMarkers();const total=mcEditorGroups.reduce((n,g)=>n+g.items.length,0);Object.assign(RG,{data,tasks,depots});geoCandidateCache=null;return total===41&&html.includes("mc-cluster")&&!html.includes("mc-road")&&JSON.stringify(lhasa)===before;})()'));
 run('RG.area={x1:300,y1:200,x2:650,y2:580};RG.count=10;RG.taskType="emergency";geoGenerate()');
 assert.equal(run('RG.tasks.length'),10);assert(run('RG.tasks.every(t=>t.task_type==="emergency"&&t.weight_kg===5)'));
 assert(run('RG.tasks.every(t=>{const n=geoNode(t.node_id);return n.display_x>=300&&n.display_x<=650&&n.display_y>=200&&n.display_y<=580})'));
 run('RG.tool="depot";geoPick(RG.tasks[0].node_id)');assert.equal(run('RG.depots.length'),2);assert.equal(run('RG.tasks.length'),9);
 run('RG.tool="task";geoPick(RG.depots[0])');assert.equal(run('RG.tasks.length'),9,'cannot add a task at a depot');
 assert(storage.has('alpine-geo-draft-v1'));
 for(const [id,value] of Object.entries({'geo-count':'7','geo-vehicles':'6','geo-speed':'15','geo-capacity':'150','geo-deadline':'360','geo-task-type':'meal'}))el('#'+id).value=value;
 run('geoCommitFields();geoGenerate()');assert.equal(run('RG.tasks.length'),7);assert(run('RG.tasks.every(t=>t.task_type==="meal")'));
 el('#geo-count').value='';assert.throws(()=>run('geoCommitFields()'));
 // Imported real geography must not get the synthetic mountain image.
 run('S.snowline.inputs.road_network.real_geography=true;S.snowline.inputs.road_network.background_url="realmaps/kanas.svg"');
 assert(run('stMapBase()').includes('href="realmaps/kanas.svg"'));assert(!run('stMapBase()').includes('href="terrain-studio.svg"'));
 assert(el('#app').innerHTML.includes('OpenStreetMap contributors'));
 // Both the original resize callback and current camera must use the active map.
 const attrs={},svg={getBoundingClientRect:()=>({width:1400,height:700}),setAttribute(){}},terrain={setAttribute(k,v){attrs[k]=v;}};
 ctx.document.querySelector=k=>k==='#st-map'?svg:k==='#st-terrain'?terrain:el(k);
 for(const region of ['kanas','lhasa','kanas']){
   ctx.background='realmaps/'+region+'.svg';run('S.snowline.inputs.road_network.background_url=background;geoOriginalCamera()');
   assert.equal(attrs.href,ctx.background);assert.equal(attrs.x,'0');assert.equal(attrs.width,'1000');
   run('stUpdateCamera()');assert.equal(attrs.href,ctx.background);
 }
 run('S.snowline.inputs.road_network.real_geography=false;stUpdateCamera()');assert.equal(attrs.href,'terrain-wide.svg');assert.equal(attrs.x,'-500');assert.equal(attrs.width,'2000');
 run('S.snowline.inputs.road_network.real_geography=true;stUpdateCamera()');assert.equal(attrs.href,'realmaps/kanas.svg');assert.equal(attrs.x,'0');assert.equal(attrs.width,'1000');
 console.log('Real map frontend passed: load, source attribution, area task generation, mixed task parameters, depot selection, local drafts, input commit, genuine background.');
})().catch(e=>{console.error(e);process.exitCode=1});
