import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext,runInNewContext} from 'node:vm';
import {scenario,fleetScenario,scopeSummary,roleHasIssue,summary,throughput,scenarioMeta,evidence,metricSeries} from './src/model.mjs';
import {runtimeChartSeries,runtimeChartChoices,runtimeChartTracks,runtimeChartPlot,runtimePointLabel,runtimeUsageStats,runtimeUsageReadout} from './src/runtime.mjs';
import {layoutRoles,layoutFleet,recentRoleCall,easeOut,blendLayout,blendCamera,wheelCamera,zoomCameraAt,roleEdgeRoute,edgeArrowMarker,rolePositionKey,readRolePositions,movedRolePosition,resetRolePositions,layoutManualRoles,movedRoleEdgeRoute} from './src/layout.mjs';
for(const mode of Object.keys(scenarioMeta))for(const checkpoint of [0,1,2]){
  const data=scenario(mode,checkpoint),rs=new Set(data.roles.map(r=>r.id)),as=new Set(data.agents.map(a=>a.id)),ts=new Set(data.tasks.map(t=>t.id));
  assert.equal(rs.size,data.roles.length);assert.equal(as.size,data.agents.length);assert.equal(ts.size,data.tasks.length);
  for(const a of data.agents){assert(rs.has(a.role_id));assert(!a.parent_id||as.has(a.parent_id));const seen=new Set([a.id]);let p=a.parent_id;while(p){assert(!seen.has(p),'cycle in parent instances');seen.add(p);p=data.agents.find(x=>x.id===p).parent_id;}}
  for(const t of data.tasks){assert(rs.has(t.role));assert(t.depends.every(id=>ts.has(id)));assert(!t.evidence||evidence[t.evidence]);}
  for(const e of data.edges){assert(rs.has(e.from)&&rs.has(e.to));assert.notEqual(e.from,e.to);}
  for(const c of data.calls){assert(as.has(c.agent_id));assert(c.cache===null||c.cache<=c.input);}
  const s=summary(data);assert.equal(data.roles.reduce((n,r)=>n+summary(data,r.id).accepted,0),s.accepted);assert(Math.abs(data.roles.reduce((n,r)=>n+summary(data,r.id).cost,0)-s.cost)<1e-8);
  assert.equal(s.tasks,12);assert.equal(s.accepted,[2,6,7][checkpoint]);assert.equal(s.unknownCost,checkpoint===2?1:0);
  assert(s.accepted+s.submitted+s.blocked<=s.tasks);
  assert(throughput(data,1).tps>0&&throughput(data,5).tps>0);
  if(checkpoint===2){assert(Math.abs(s.cost-12.48)<1e-8);assert.equal(s.submitted,2);assert.equal(s.blocked,1);assert.equal(throughput(data,1).tps,56);assert.equal(throughput(data,5).tps,51.6);}
  if(mode==='single'){assert.equal(s.roles,1);assert.equal(s.instances,1);assert.equal(data.edges.length,0);}
  if(mode==='a2a'||mode==='swarm')assert(data.agents.every(a=>a.parent_id===null));
  for(const expanded of [null,...data.roles.map(r=>r.id)]){
    const sizes=Object.fromEntries(data.roles.map(r=>[r.id,{width:r.id===expanded?376:216,height:r.id===expanded?560:140}]));
    const graph=layoutRoles(data.roles,sizes),ps=Object.values(graph.positions);
    assert.equal(ps.length,data.roles.length);
    for(const p of ps){assert(p.x>=0&&p.y>=0&&p.x+p.width<=graph.width&&p.y+p.height<=graph.height);}
    ps.forEach((a,i)=>ps.slice(i+1).forEach(b=>assert(!(a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y),'expanded nodes must not overlap')));
  }
}
assert.equal(recentRoleCall(scenario(),'build').tps,80);
assert.equal(recentRoleCall(scenario(),'test').tps,50);
assert.equal(recentRoleCall(scenario(),'verify').tps,null,'latest unknown call must stay unknown');
assert.equal(recentRoleCall(scenario(),'deliver').tps,null);
const motionRoles=scenario().roles;
const collapsed=layoutRoles(motionRoles,Object.fromEntries(motionRoles.map(r=>[r.id,{width:216,height:140}])));
const expanded=layoutRoles(motionRoles,Object.fromEntries(motionRoles.map(r=>[r.id,{width:r.id==='build'?376:216,height:r.id==='build'?560:140}])));
assert.deepEqual(blendLayout(collapsed,expanded,0).positions,collapsed.positions);
assert.deepEqual(blendLayout(collapsed,expanded,1).positions,expanded.positions);
for(const t of [0,.25,.5,.75,1]){
  const ps=Object.values(blendLayout(collapsed,expanded,easeOut(t)).positions);
  ps.forEach((a,i)=>ps.slice(i+1).forEach(b=>assert(!(a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y),'nodes must not intersect during expansion')));
}
const interrupted=blendLayout(collapsed,expanded,easeOut(.4));
assert.deepEqual(blendLayout(interrupted,collapsed,0).positions,interrupted.positions,'interrupting motion must start at the displayed geometry');
assert.deepEqual(blendCamera({x:0,y:0,scale:1},{x:100,y:50,scale:2},.5),{x:50,y:25,scale:1.5});
const duplicate=scenario();duplicate.calls.push({...duplicate.calls[0]});assert(Math.abs(summary(duplicate).cost-12.48)<1e-8,'repeated call must not increase cost');
assert.throws(()=>scenario('unknown'));assert.throws(()=>scenario('mixed',3));
console.log('PASS: 15 scenario snapshots; role expansion layouts, IDs, progress, cost deduplication and recent-call TPS checked.');

const html=readFileSync(new URL('./src/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('./src/app.js',import.meta.url),'utf8');
assert(!/id="scenario"|id="replay|playback-bar/.test(html),'the product must not expose demo mode or replay controls');
assert(!/stopReplay|setInterval|scenario-caption/.test(app),'removed controls must not leave active handlers');

const series=metricSeries(scenario());
assert.deepEqual(series.map(b=>b.tps),[36,45,55,66,56]);
assert.deepEqual(series.map(b=>b.knownCost),[1.82,0,1.4,.85,0]);
assert.equal(series.at(-1).unpriced,1);
assert(Math.abs(series.reduce((n,b)=>n+b.knownCost,0)-4.07)<1e-8);
assert.deepEqual(metricSeries(duplicate),series,'duplicate calls must not inflate the time chart');
function luminance(hex){const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;}
function contrast(a,b){const [lo,hi]=[luminance(a),luminance(b)].sort((a,b)=>a-b);return (hi+.05)/(lo+.05);}
const colors=[...app.matchAll(/accent:'(#[0-9A-F]{6})',line:'(#[0-9A-F]{6})'/g)];
assert.equal(colors.length,6);
for(const [,accent,line] of colors){assert(contrast(accent,'#F4F1EB')>=4.5,'role badge text needs adequate contrast');assert(contrast(line,'#111112')>=4.5,'flow line needs adequate contrast');}
assert(contrast('#282724','#F4F1EB')>=7,'primary node text needs strong contrast');
assert(!html.includes('canvas-hint')&&!html.includes('project-name'),'remove nonessential visible annotations');

const all=metricSeries(scenario(),{minutes:null});
assert.equal(all.length,22);assert.equal(all[0].time,'14:09');
assert.equal(all.filter(b=>b.tps!==null).length,5,'missing TPS history stays unknown');
assert(Math.abs(all.reduce((n,b)=>n+b.knownCost,0)-12.48)<1e-8);
assert.equal(metricSeries(scenario(),{minutes:15}).length,15);
const custom=metricSeries(scenario(),{start:'14:26',end:'14:28'});
assert.deepEqual(custom.map(b=>b.tps),[36,45,55]);
assert(Math.abs(custom.reduce((n,b)=>n+b.knownCost,0)-3.22)<1e-8);
assert.equal(metricSeries(scenario(),{start:'14:30',end:'14:30'}).length,1);
assert.deepEqual(metricSeries(scenario(),{start:'14:30',end:'14:29'}),[]);
assert.deepEqual(metricSeries(duplicate,{minutes:null}),all);
console.log('PASS: preset/custom time ranges, single-minute view, unknown TPS history and all-run cost checked.');

const fleet=fleetScenario();
assert.equal(fleet.machines.length,3);assert.equal(fleet.clusters.length,3);
assert.equal(fleet.roles.length,7);assert.equal(summary(fleet).tasks,13);
for(const role of fleet.roles){assert(fleet.machines.some(m=>m.id===role.machine_id));assert(fleet.clusters.some(c=>c.id===role.cluster_id&&c.machine_id===role.machine_id));}
for(const agent of fleet.agents){const role=fleet.roles.find(r=>r.id===agent.role_id);assert.equal(agent.machine_id,role.machine_id);assert.equal(agent.cluster_id,role.cluster_id);}
for(const call of fleet.calls){assert.equal(call.machine_id,fleet.agents.find(a=>a.id===call.agent_id).machine_id);}
assert.equal(fleet.roles.filter(r=>r.kind==='lead').length,2,'same role identity can exist in independent clusters');
assert.equal(fleet.machines.reduce((n,m)=>n+scopeSummary(fleet,{machineId:m.id}).tasks,0),summary(fleet).tasks);
assert(Math.abs(fleet.machines.reduce((n,m)=>n+scopeSummary(fleet,{machineId:m.id}).cost,0)-summary(fleet).cost)<1e-8);
assert.equal(scopeSummary(fleet,{machineId:'machine-windows'}).blocked,1);
assert.equal(scopeSummary(fleet,{clusterId:'quality-cluster'}).instances,2);
const machineOf=id=>fleet.roles.find(r=>r.id===id).machine_id;
assert(fleet.edges.filter(e=>machineOf(e.from)!==machineOf(e.to)).length>=4);
for(const expandedId of [null,...fleet.roles.map(r=>r.id)]){
  const sizes=Object.fromEntries(fleet.roles.map(r=>[r.id,{width:r.id===expandedId?376:216,height:r.id===expandedId?560:154}]));
  const layout=layoutFleet(fleet,sizes),ps=Object.values(layout.positions);
  for(const role of fleet.roles){const p=layout.positions[role.id],m=layout.machines[role.machine_id],c=layout.clusters[role.cluster_id];assert(p.x>=c.x&&p.y>=c.y+36&&p.x+p.width<=c.x+c.width&&p.y+p.height<=c.y+c.height);assert(c.x>=m.x&&c.y>=m.y&&c.x+c.width<=m.x+m.width&&c.y+c.height<=m.y+m.height);}
  ps.forEach((a,i)=>ps.slice(i+1).forEach(b=>assert(!(a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y))));
}
const multi=structuredClone(fleet);multi.clusters.push({id:'extra-cluster',machine_id:'machine-mac',name:'另一运行'});multi.roles.push({...multi.roles[0],id:'extra-lead',cluster_id:'extra-cluster'});
const extraLayout=layoutFleet(multi,Object.fromEntries(multi.roles.map(r=>[r.id,{width:216,height:154}])));
assert(extraLayout.clusters['extra-cluster'].y>extraLayout.clusters['build-cluster'].y+extraLayout.clusters['build-cluster'].height);
const unknownLayout=layoutRoles([{id:'new-runtime-role'}],{'new-runtime-role':{width:216,height:154}});assert(unknownLayout.positions['new-runtime-role'],'layout must not rely on fixture role names');
console.log('PASS: multi-machine scopes, repeated role identities, cross-machine edges, group containment and multiple clusters per machine.');

for(const state of ['blocked','failed','error'])assert(roleHasIssue({state}));
for(const state of ['running','completed','queued','waiting'])assert(!roleHasIssue({state}));
const empty=structuredClone(fleet);empty.machines.push({id:'empty-host'});empty.clusters.push({id:'empty-cluster',machine_id:'empty-host'});
const emptyLayout=layoutFleet(empty,Object.fromEntries(empty.roles.map(r=>[r.id,{width:216,height:154}])));
assert(emptyLayout.clusters['empty-cluster'].height>=40);
assert(emptyLayout.machines['empty-host'].y+emptyLayout.machines['empty-host'].height<=emptyLayout.height);
const before=layoutFleet(fleet,Object.fromEntries(fleet.roles.map(r=>[r.id,{width:216,height:154}])));
const after=layoutFleet(fleet,Object.fromEntries(fleet.roles.map(r=>[r.id,{width:r.id==='build'?376:216,height:r.id==='build'?560:154}])));
const halfway=blendLayout(before,after,.5);
assert.equal(halfway.machines['machine-mac'].width,(before.machines['machine-mac'].width+after.machines['machine-mac'].width)/2);
assert.deepEqual(blendLayout(before,after,1),after);
console.log('PASS: failed/error alerts, empty hosts/clusters and animated machine bounds.');

assert(contrast('#F3F0E9','#232324')>=7,'machine headings need strong contrast');
assert(contrast('#B8B2A9','#232324')>=4.5,'machine metadata must remain readable');
assert(contrast('#735C39','#EEE7DD')>=4.5,'cost numbers need readable contrast');

for(const [,accent] of colors)assert(contrast('#FCFAF6',accent)>=4.5,'filled role badges need readable light text');
assert(contrast('#087269','#D9F2EC')>=4.5,'turquoise success labels need readable contrast');
assert(contrast('#129B8E','#F4F1EB')>=3,'successful progress segments need clear contrast');

// Direct wheel motion uses displayed values and viewport units.
const initialCamera={x:120,y:-30,scale:.8},anchor={x:83,y:260,width:640,height:480};
const wheel=(deltaX,deltaY,deltaMode=0,ctrlKey=false)=>wheelCamera(initialCamera,{deltaX,deltaY,deltaMode,ctrlKey},anchor);
assert.deepEqual(wheel(7,-9),{x:113,y:-21,scale:.8});
assert.deepEqual(wheel(1,-2,1),wheel(16,-32));
assert.deepEqual(wheel(1,-1,2),wheel(640,-480));
assert.strictEqual(wheel(0,0),initialCamera);
assert.deepEqual(wheel(0,-1,1,true),wheel(0,-16,0,true));
const pinched=wheel(0,-16,0,true);
assert(pinched.scale>initialCamera.scale);
for(const [axis,position] of [['x',anchor.x],['y',anchor.y]]){
  assert(Math.abs((position-pinched[axis])/pinched.scale-(position-initialCamera[axis])/initialCamera.scale)<1e-9);
}
assert.equal(zoomCameraAt(initialCamera,1e3,anchor.x,anchor.y).scale,1.7);
assert.equal(zoomCameraAt(initialCamera,1e-3,anchor.x,anchor.y).scale,.15);

// Exercise the registered handlers with pointer, focus, click, wheel, and polling in order.
const slice=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to,app.indexOf(from)+1));
const pointerCode=slice("const viewport=$('viewport');",'function toggleSearch(');
const cameraCode=slice('function applyCamera(){','function moveCamera(');
const roleCode=slice('function openRole(','function showEdge(');
const layoutCode=slice('function performLayout(){','function paintLayout(');
const runtimeCode=slice('function applyRuntimeObservation(){','async function refreshRuntime');
const chartCode=slice('function updateRuntimeChartReadout(index){','function updateChartReadout(index=');
const clickCode=slice("document.addEventListener('click',event=>{\n  const taskSummary", "document.addEventListener('toggle'");
const fitCode=app.match(/^function fitView\(\)\{[^\n]+/m)?.[0];
assert.ok(pointerCode&&cameraCode&&roleCode&&layoutCode&&runtimeCode&&chartCode&&clickCode&&fitCode);
const cssSource=readFileSync(new URL('./src/style.css',import.meta.url),'utf8');
assert.match(cssSource,/html,body,\.viewport\s*\{\s*overscroll-behavior:none/);
assert.match(cssSource,/\.node-inline\s*\{\s*overscroll-behavior:contain/);

const selectedRole={id:'role-a',machine_id:'machine-a',cluster_id:'cluster-a',peer:'worker-03',name:'worker-03'};
const tinyFleet={mode:'runtime',sourceId:'source-a',meta:{code:'run-a'},roles:[selectedRole],tasks:[],
  machines:[{id:'machine-a'}],clusters:[{id:'cluster-a',machine_id:'machine-a',run_id:'run-a'}]};
const boxes={'role-a':{width:216,height:154}},baseLayout=layoutFleet(tinyFleet,boxes);
const ownEvents=new EventTarget(),viewEvents=new EventTarget(),winEvents=new EventTarget(),timers=new Map();
const cssClasses={add(){},remove(){}};
let held=null,seq=0,relayouts=0,reveals=0,rendered=0,nodeRenders=0,stored='',cameraMoves=0;
const wheelWorld={style:{},dataset:{cameraAnimating:'true'}};
const wheelElements={world:wheelWorld,'zoom-value':{},'edge-lens':{},edges:{replaceChildren(){}},'edge-labels':{replaceChildren(){}}};
Object.assign(viewEvents,{clientWidth:anchor.width,clientHeight:anchor.height,classList:cssClasses,
  getBoundingClientRect:()=>({left:11,top:23}),hasPointerCapture:id=>held===id,
  setPointerCapture:id=>{held=id;},releasePointerCapture:()=>{held=null;}});
wheelElements.viewport=viewEvents;
const roleNode={dataset:{roleId:selectedRole.id},style:{},classList:cssClasses,
  getBoundingClientRect:()=>({width:boxes['role-a'].width*ctx.camera.scale,height:boxes['role-a'].height*ctx.camera.scale})};
const head={closest:()=>roleNode};
const roleButton={dataset:{openRole:selectedRole.id},classList:{contains:name=>name==='node-trigger'},hasAttribute:()=>false,
  matches:s=>s===':focus-visible',closest:query=>query==='button'||query==='.node-trigger'?roleButton:
    query==='#viewport'?viewEvents:query==='.node-head'?head:null};
const captureCalls=[], paintCalls=[], delegatedCopies=[], fittedLayouts=[];
let pageWheelOptions;
const registerOwnEvent=ownEvents.addEventListener.bind(ownEvents);
ownEvents.addEventListener=(type,listener,options)=>{
  if(type==='wheel')pageWheelOptions=options;
  registerOwnEvent(type,listener,options);
};
const ctx=createContext({document:Object.assign(ownEvents,{querySelectorAll:selector=>selector==='.flow-node'?[roleNode]:[]}),window:winEvents,
  $:id=>wheelElements[id],ResizeObserver:class{observe(){}},
  setTimeout:fn=>{const id=++seq;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
  data:tinyFleet,graph:baseLayout,autoLayout:baseLayout,camera:{...initialCamera},cameraTarget:null,cameraFrame:null,
  pending:null,savedCamera:null,layoutFrame:null,layoutAnimation:null,drag:null,rendering:false,ignoreClick:false,selected:null,renameRole:null,
  fleetKey:null,altiumFleetKey:null,altiumObservation:null,workflowDefinition:[],observation:{snapshot:{source_id:'source-a',at:'fixture'}},liveMode:true,showTasks:false,
  metricsOpen:false,chartSelection:null,liveSeries:[],liveChartPoints:[],liveChartPin:null,liveChartScope:'all',chartMachine:'vasp',
  runtimeChartSeries,runtimeChartChoices,runtimeChartTracks,runtimeChartPlot,runtimePointLabel,runtimeUsageStats,runtimeUsageReadout,bindChartPoints(){},h:String,
  openTasks:new Set(),openEvidence:new Set(),manualPositions:new Map(),positionsKey:'test-only',
  localStorage:{setItem:(_key,value)=>{stored=value;}},
  wheelCamera,rolePositionKey,movedRolePosition,layoutManualRoles,resetRolePositions,layoutFleet,
  announce(){},roleName:id=>id,scheduleLayout:()=>relayouts++,revealRole:()=>reveals++,
  cancelAnimationFrame:id=>captureCalls.push(id),
  renderNodes:()=>nodeRenders++,render:()=>rendered++,updateRuntime(){},runtimeFleet:()=>tinyFleet,
  openRuntimeTechnical:()=>false,copyIdentity:button=>delegatedCopies.push(button),
  paintLayout:(layout,sizing)=>{ctx.graph=layout;paintCalls.push({layout,sizing});},
  animateLayout:layout=>{ctx.graph=layout;},
  moveCamera:()=>cameraMoves++,fittedCamera:(layout,overview)=>{fittedLayouts.push({layout,overview});return ctx.camera; },
});
runInContext([cameraCode,roleCode,layoutCode,runtimeCode,chartCode,pointerCode,clickCode,fitCode].join('\n'),ctx);
assert.equal(pageWheelOptions.passive,false);
assert.ok(!pageWheelOptions.capture,'dashboard Ctrl+wheel fallback bubbles after the viewport');
function dispatchTestEvent(target,eventTarget,type,options={}){
  const event=new Event(type,{cancelable:true});
  Object.assign(event,{button:0,pointerId:7,clientX:anchor.x+11,clientY:anchor.y+23,detail:1,...options});
  Object.defineProperty(event,'target',{value:eventTarget});
  target.dispatchEvent(event);
  return event;
}
function finishPointer(){for(const [id,fn] of [...timers]){timers.delete(id);fn();}}

// Pointer focus cannot reveal or repaint the node before its first click.
dispatchTestEvent(ownEvents,roleButton,'pointerdown');
dispatchTestEvent(viewEvents,roleButton,'pointerdown');
dispatchTestEvent(viewEvents,roleButton,'focusin');
runInContext('applyRuntimeObservation();performLayout()',ctx);
assert.equal(reveals,0);assert.equal(rendered,0);assert.equal(cameraMoves,0);
dispatchTestEvent(ownEvents,roleButton,'pointerup');
dispatchTestEvent(ownEvents,roleButton,'click');
assert.equal(ctx.selected,selectedRole.id);
assert.equal(nodeRenders,1);
finishPointer();
assert.equal(rendered,1);
dispatchTestEvent(viewEvents,roleButton,'focusin');
assert.equal(reveals,1,'keyboard focus reveals a role');

// Short details pan. Scrollable details stay native across their boundary.
const detail=(scrollable,native)=>({isContentEditable:native==='editable',closest:query=>
  query.split(',').includes(native)?{}:query==='.node-inline'?{scrollTop:200,scrollHeight:300,clientHeight:scrollable?100:300,scrollWidth:120,clientWidth:120}:null});
function pick(target,ctrlKey,inViewport=true){
  const event=dispatchTestEvent(inViewport?viewEvents:ownEvents,target,'wheel',{deltaX:0,deltaY:-16,deltaMode:0,ctrlKey});
  if(inViewport)ownEvents.dispatchEvent(event);
  return event;
}
ctx.camera={...initialCamera};ctx.cameraFrame=17;ctx.cameraTarget={x:999,y:999,scale:1.6};ctx.pending='reveal';
assert.equal(pick(detail(true),false).defaultPrevented,false);
assert.deepEqual(ctx.camera,initialCamera);
assert.equal(ctx.pending,null);assert.equal(ctx.cameraFrame,null);
assert.deepEqual(captureCalls,[17]);
ctx.cameraFrame=18;ctx.cameraTarget={x:55,y:77,scale:1};ctx.savedCamera={x:24,y:90,scale:.65};
assert.equal(pick(detail(true),true).defaultPrevented,true);
assert.deepEqual(ctx.camera,pinched);
assert.equal(ctx.cameraFrame,null);assert.equal(ctx.cameraTarget,null);assert.equal(ctx.pending,null);
assert.equal(wheelWorld.dataset.cameraAnimating,'false');assert.deepEqual(captureCalls,[17,18]);
assert.equal(ctx.savedCamera,null);
for(const native of ['input','select','textarea','editable','.canvas-top','.canvas-search','.zoom-controls','.edge-lens']){
  assert.equal(pick(detail(true,native),false).defaultPrevented,false);
  assert.equal(pick(detail(true,native),true).defaultPrevented,true);
  assert.deepEqual(ctx.camera,pinched);
}
for(const native of ['.header-actions','#metrics-dock','#runtime-technical-dialog','#workflow-dialog']){
  assert.equal(pick(detail(true,native),false,false).defaultPrevented,false);
  assert.equal(pick(detail(true,native),true,false).defaultPrevented,true);
  assert.deepEqual(ctx.camera,pinched);
}
ctx.camera={...initialCamera};
assert.equal(pick({closest:()=>null},true).defaultPrevented,true);
assert.deepEqual(ctx.camera,pinched);
const emptyGraph=ctx.graph;ctx.graph=null;
assert.equal(pick(detail(false),true).defaultPrevented,true);
assert.deepEqual(ctx.camera,pinched);
ctx.graph=emptyGraph;
assert.equal(pick(detail(false),false).defaultPrevented,true);
assert.equal(ctx.camera.y,pinched.y+16);
const panned={...ctx.camera};
runInContext('performLayout()',ctx);
assert.deepEqual(ctx.camera,panned);assert.equal(cameraMoves,0);

// A header drag follows the pointer at the displayed scale and suppresses its click.
ctx.camera={x:12,y:-30,scale:.5};
const origin=ctx.graph.positions[selectedRole.id];
dispatchTestEvent(ownEvents,roleButton,'pointerdown');
dispatchTestEvent(viewEvents,roleButton,'pointerdown');
dispatchTestEvent(viewEvents,roleButton,'pointermove',{clientX:anchor.x+31,clientY:anchor.y+33});
assert.deepEqual(ctx.camera,{x:12,y:-30,scale:.5});
assert.equal(paintCalls.length,1);assert.equal(held,7);
const moved=movedRolePosition(origin,20,10,.5);
assert.deepEqual(ctx.manualPositions.get(rolePositionKey(tinyFleet,selectedRole)),moved);
assert.equal(ctx.graph.positions[selectedRole.id].x,moved.x);
dispatchTestEvent(ownEvents,roleButton,'pointerup');
assert.equal(dispatchTestEvent(ownEvents,roleButton,'click').defaultPrevented,true);
assert.equal(nodeRenders,1);
const restored=readRolePositions(stored);
assert.deepEqual(restored.get(rolePositionKey(tinyFleet,selectedRole)),moved);
assert.notEqual(rolePositionKey({...tinyFleet,sourceId:'other-source'},selectedRole),rolePositionKey(tinyFleet,selectedRole));
assert.notEqual(rolePositionKey(tinyFleet,{...selectedRole,run_id:'other-run'}),rolePositionKey(tinyFleet,selectedRole));
assert.notEqual(rolePositionKey(tinyFleet,{...selectedRole,machine_id:'other-machine'}),rolePositionKey(tinyFleet,selectedRole));
finishPointer();
runInContext('fitView()',ctx);
assert.equal(cameraMoves,1);
assert.deepEqual(ctx.manualPositions.get(rolePositionKey(tinyFleet,selectedRole)),moved);
assert.deepEqual(layoutManualRoles(tinyFleet,baseLayout,restored).positions[selectedRole.id],{...origin,...moved});
assert.equal(dispatchTestEvent(ownEvents,roleButton,'click',{detail:0}).defaultPrevented,false);
assert.equal(ctx.selected,null,'keyboard click still toggles the original role once');
assert.equal(nodeRenders,2);
const copyButton={dataset:{copyTask:'0',copyKind:'task'},closest:selector=>selector==='#viewport'?viewEvents:selector.startsWith('button')?copyButton:null};
dispatchTestEvent(ownEvents,copyButton,'pointerdown');
dispatchTestEvent(viewEvents,copyButton,'pointerdown');
assert.equal(ctx.drag,null);
dispatchTestEvent(ownEvents,copyButton,'pointerup');
assert.equal(dispatchTestEvent(ownEvents,copyButton,'click',{detail:0}).defaultPrevented,false);
finishPointer();
assert.deepEqual(delegatedCopies,[copyButton]);
assert.equal(nodeRenders,2);
const otherKey=rolePositionKey({...tinyFleet,sourceId:'other-source'},selectedRole);
const otherRun=rolePositionKey(tinyFleet,{...selectedRole,run_id:'other-run'});
const retiredRole=rolePositionKey(tinyFleet,{...selectedRole,id:'retired'});
ctx.manualPositions.set(otherKey,{x:123,y:456});
ctx.manualPositions.set(otherRun,{x:230,y:450});
ctx.manualPositions.set(retiredRole,{x:900,y:800});
const resetButton={id:'reset-layout',dataset:{},hasAttribute:()=>false,closest:query=>query==='button'?resetButton:null};
dispatchTestEvent(ownEvents,resetButton,'click',{detail:0});
assert.equal(ctx.pending,'fit-all');
runInContext('performLayout()',ctx);
assert.equal(cameraMoves,2);
assert.equal(fittedLayouts.at(-1).overview,true);
assert.deepEqual(fittedLayouts.at(-1).layout.positions,baseLayout.positions);
assert.deepEqual([...ctx.manualPositions],[[otherKey,{x:123,y:456}],[otherRun,{x:230,y:450}]]);
assert.deepEqual(layoutManualRoles(tinyFleet,baseLayout,readRolePositions(stored)).positions,baseLayout.positions);

const copySource=slice('async function copyIdentity(', "for(const type of ['pointerover','focusin'])");
const copyWrites=[],feedback=[];
const clipboard={async writeText(value){copyWrites.push(value);}},copyTarget={matches:()=>true};
const copyContext={navigator:{clipboard},button:copyTarget,identityValue:()=> '11111111-1111-4111-8111-111111111111',
  announce:value=>feedback.push(value),showIdentity:(_button,value)=>feedback.push(value)};
await runInNewContext(copySource+'\ncopyIdentity(button)',copyContext);
assert.deepEqual(copyWrites,['11111111-1111-4111-8111-111111111111']);
assert.equal(feedback.length,2);
clipboard.writeText=async()=>{throw Error('fixture denied');};
await runInNewContext(copySource+'\ncopyIdentity(button)',copyContext);
assert.equal(feedback.length,4);assert.notEqual(feedback[1],feedback[3]);
console.log('PASS: first pointer click, keyboard focus, deferred polling, dashboard Ctrl+wheel routing, free drag/fit/reset, and direct clipboard feedback.');

const range={value:'15'};
const chartKey={};
const chartHost={clientWidth:320,innerHTML:'',set textContent(value){this.innerHTML=value;}};
Object.assign(wheelElements,{'time-chart':chartHost,'chart-range':range,'chart-tps':{closest:()=>chartKey},
  'chart-time':{},'chart-reset':{},'runtime-chart-legend':{dataset:{},querySelectorAll:()=>[]},'chart-cost':{closest:()=>({})}});
const sampledCall={peer:'worker-03',reference:'window fixture',
  started_at:'2026-11-26T11:50:58Z',finished_at:'2026-11-26T11:51:01Z',
  attribution:{basis:'new_session',tokens:{output_tokens:3},elapsed_ms:3000}};
const firstSnapshot={source_id:tinyFleet.sourceId,at:'2026-11-26T12:06:00Z',invocations:[sampledCall]};
Object.assign(ctx,{data:{...tinyFleet,calls:[sampledCall],snapshot:firstSnapshot},
  fleetKey:JSON.stringify({...firstSnapshot,at:null}),metricsOpen:true});
runInContext('renderRuntimeChart()',ctx);
assert.equal(ctx.liveSeries.length,1);
assert.match(chartHost.innerHTML,/data-chart-point="0"/);
assert.match(wheelElements['chart-time'].textContent,/^1\/1/);
const chooseScope=id=>{
  const option={dataset:{chartScope:id},hasAttribute:()=>false,closest:query=>query==='button'?option:null};
  dispatchTestEvent(ownEvents,option,'click',{detail:0});
};
assert.match(wheelElements['runtime-chart-legend'].innerHTML,/worker-03/);
chooseScope('worker-03');
assert.equal(ctx.liveChartScope,'worker-03');
assert.match(chartHost.innerHTML,/stroke="#C9A4EF"/);
chooseScope('all');
assert.equal(ctx.liveChartScope,'all');
const chartPoint={dataset:{chartPoint:'0'},hasAttribute:()=>false,closest:query=>query==='button'?chartPoint:null};
ctx.updateChartReadout=()=>runInContext('updateRuntimeChartReadout(chartSelection)',ctx);
dispatchTestEvent(ownEvents,chartPoint,'click');
assert.equal(ctx.liveChartPin,'all:'+sampledCall.reference);

const chartGraph=ctx.graph;
const chartCamera={...ctx.camera};
const initialMarkup=chartHost.innerHTML;
ctx.observation={status:'live',snapshot:{...firstSnapshot,at:'2026-11-26T12:06:01Z'}};
runInContext('applyRuntimeObservation()',ctx);
assert.equal(chartHost.innerHTML,initialMarkup);
assert.equal(ctx.liveChartPin,'all:'+sampledCall.reference);

dispatchTestEvent(ownEvents,chartPoint,'pointerdown');
ctx.observation={status:'live',snapshot:{...firstSnapshot,at:'2026-11-26T12:06:05Z'}};
runInContext('applyRuntimeObservation()',ctx);
assert.equal(chartHost.innerHTML,initialMarkup);
dispatchTestEvent(ownEvents,chartPoint,'pointerup');
finishPointer();
assert.equal(ctx.liveSeries.length,0);
assert.doesNotMatch(chartHost.innerHTML,/data-chart-point=/);
assert.match(wheelElements['chart-time'].textContent,/^0\/0/);
assert.equal(wheelElements['chart-tps'].textContent,'未知');
assert.equal(wheelElements['chart-cost'].textContent,'未知');
assert.equal(wheelElements['chart-reset'].hidden,true);
assert.equal(ctx.chartSelection,null);
assert.equal(ctx.liveChartPin,null);
assert.strictEqual(ctx.graph,chartGraph);
assert.deepEqual(ctx.camera,chartCamera);
assert.equal(rendered,1);
assert.equal(nodeRenders,2);
assert.equal(cameraMoves,2);

range.value='all';
runInContext('renderRuntimeChart()',ctx);
const allPoints=ctx.liveSeries;
ctx.observation={status:'live',snapshot:{...firstSnapshot,at:'2026-11-26T12:06:10Z'}};
runInContext('applyRuntimeObservation()',ctx);
assert.strictEqual(ctx.liveSeries,allPoints);
assert.equal(ctx.liveSeries.length,1);
assert.equal(ctx.data.snapshot.at,'2026-11-26T12:06:10Z');
console.log('PASS: timestamp-only poll expires a pinned 15-minute chart point without touching the active click target, role cards, or camera.');

// Ports clear the measured rectangles and arrows point to the arrival boundary.
const boxA={x:22,y:80,width:216,height:154},boxB={x:22,y:285,width:376,height:310};
const machineA={x:0,y:40,width:480,height:700},machineB={x:608,y:40,width:320,height:700};
const dispatch=roleEdgeRoute(boxA,boxB,machineA,machineA);
assert.deepEqual(dispatch.start,{x:130,y:238});assert.deepEqual(dispatch.end,{x:210,y:281});
const upward=roleEdgeRoute(boxB,boxA,machineA,machineA);
assert.deepEqual(upward.start,dispatch.end);assert.deepEqual(upward.end,dispatch.start);
const returned=roleEdgeRoute(boxB,boxA,machineA,machineA,{feedback:true});
assert.deepEqual(returned.start,{x:402,y:440});assert.deepEqual(returned.end,{x:242,y:157});
assert.match(returned.path,/Q458,157 .* L242,157$/);
const boxC={...boxB,x:630,width:216};
const cross1=roleEdgeRoute(boxA,boxC,machineA,machineB);
const cross2=roleEdgeRoute(boxC,boxA,machineB,machineA,{bottom:790});
assert.deepEqual(cross1.end,{x:626,y:440});assert.deepEqual(cross2.end,{x:242,y:157});
assert.match(cross1.path,/ L626,440$/);assert.match(cross2.path,/ L242,157$/);
const freeBox={...boxA,x:-70,y:245};
const shifted=layoutManualRoles(tinyFleet,baseLayout,new Map([[rolePositionKey(tinyFleet,selectedRole),freeBox]]));
assert.ok(shifted.machines['machine-a'].x<freeBox.x);
const movedArrow=movedRoleEdgeRoute(freeBox,boxC,[freeBox,boxC],false);
const movedBack=movedRoleEdgeRoute(boxC,freeBox,[freeBox,boxC],true);
for(const route of [movedArrow,movedBack])assert.ok(route.path.endsWith(` L${route.end.x},${route.end.y}`));
assert.deepEqual(movedArrow.start,movedBack.end);
assert.deepEqual(movedArrow.end,movedBack.start);
assert.notEqual(movedArrow.path,movedBack.path);
assert.match(edgeArrowMarker('test'),/markerUnits="userSpaceOnUse" markerWidth="7".*refX="7" refY="3" orient="auto"/);
console.log('PASS: wheel direction and units, pointer-anchor invariance, clamping, and measured role arrow ports.');
